# Security Architecture & Threat Model (`SECURITY.md`)

ChurnGuard Twin v3 ("Apex") is designed around **authority separation**: an LLM can synthesize commercial language and candidate retention offers, but it has **zero direct authority** to issue discounts, credits, billing pauses, Stripe coupons, or customer links.

---

## 1. Trust Boundaries & Data Flow

```text
[Untrusted External Input: Stripe / Zendesk / Customer Text]
        |
        v
1. Raw-Byte Verification, Rate Limiting & Replay Guard (worker/stripeWebhook.ts, worker/rateLimit.ts)
   - Sliding-window per-IP rate limiting (429 + Retry-After + X-RateLimit-*) & 64 KB body cap (413)
   - Optional Idempotency-Key header on POST /api/webhook prevents duplicate event creation on retry
   - HMAC-SHA256 verified over raw request bytes BEFORE JSON.parse()
   - Constant-time byte comparison + 5-minute timestamp window + D1 event_id dedup
   - Monotonic timestamp protection (stale events cannot overwrite RECOVERED accounts)
        |
        v
2. 6-Pass Normalization Firewall & PII Vault (worker/firewall.ts)
   - Pass 1-5: Unicode NFKC, zero-width stripping, bounded Base64/URL/hex decode,
     homoglyph folding (detection-only), role/delimiter neutralization
   - Pass 6: Inbound prompt-injection & memory-poisoning scan (LLM01, ASI01, ASI06)
   - Reversible PII Masking (LLM02): emails, phones, card numbers redacted into
     session tokens BEFORE D1 trigger_payload storage AND BEFORE any external LLM call
     (card PANs are never stored raw or re-expanded)
        |
        v
3. Untrusted Proposal Layer (worker/llm.ts + worker/orchestrator.ts)
   - Emits strictly schema-validated candidate JSON only (Zod)
   - Per-run FinOps circuit breaker: >=80% downshifts to fast model; >=100% hard stop (LLM10)
        |
        v
4. Out-of-Band Fail-Closed Governor (worker/governorEngine.ts + worker/mandate.ts)
   - Verifies Ed25519 CFO root mandate + strictly attenuated sub-agent delegation (ASI03)
   - Checks live D1 mandate revocation before each critical stage
   - Rejects non-finite (NaN/Infinity), negative, or forbidden promises fail-closed
   - Enforces hard numeric caps, gross-margin floor, and outbound secret/PII/discount guard
   - Enforces dual-approval above humanApprovalThresholdUsd (distinct approvers required)
   - Runs escalate-only logistic regression risk scorer STRICTLY AFTER hard gates
     (can upgrade ALLOW -> ESCALATE_HUMAN; can NEVER downgrade DENY/CLAMP -> ALLOW)
        |
        v
5. Money-Safe Execution & Tamper-Evident Ledger (worker/execution.ts + worker/audit.ts)
   - Atomic D1 unique idempotency_key prevents duplicate discounts on 503 retries & lost acks
   - Downstream circuit breaker trips after 2 consecutive failures + D1 checkpoint (ASI08)
   - Canonical sorted-key JSON -> SHA-256 hash chain -> Ed25519 signature per receipt
   - SSRF-safe signed outbound webhooks (HTTPS-only, private/metadata IP blocklist, 5s timeout)
```

---

## 2. Cryptographic Key Lifecycle & Storage Assumptions

- **Production signing key (`ED25519_PRIVATE_KEY_JWK`):** Stored strictly as a Cloudflare Worker secret via `wrangler secret put ED25519_PRIVATE_KEY_JWK` (never committed to git, never stored in D1, never returned by API routes). Loaded with native Web Crypto `jwk` import; public key exported via `GET /api/audit/public-key` and fingerprinted (public SHA-256 thumbprint only) on `GET /api/health`.
- **Zero-key local/demo fallback:** When `ED25519_PRIVATE_KEY_JWK` is absent (e.g., fresh local `git clone` or CI), the Worker generates an ephemeral in-memory Ed25519 keypair labeled `key_source: "ephemeral_demo"`. Receipts signed by an ephemeral isolate key remain verifiable within that isolate export bundle, and `key_source` is disclosed explicitly in `/api/audit/public-key` and `/api/health`.
- **Key rotation:** Rotating `ED25519_PRIVATE_KEY_JWK` automatically derives a new `key_id` (`ed25519_<sha256_prefix>`). Historical exports embed their `public_key` bundle so offline CLI verification (`npm run verify-chain -- <file>`) stays verifiable across key rotations.
- **BYOK inference keys:** Optional user-supplied LLM keys live strictly in browser `sessionStorage`, are transmitted only via `POST /api/events/:id/stream` headers (`X-User-LLM-Key` / `X-User-Gemini-Key`), and are never written to D1, logs, or audit exports.

---

## 3. Public Security & Ops Verification Endpoints

| Endpoint | Purpose | Secret Exposure |
|---|---|---|
| `GET /api/health` | Live D1 connectivity ping, `version`, `finopsBreakerActive`, public `signingKeyFingerprint` | None (public thumbprint only) |
| `GET /api/audit/public-key` | Active Ed25519 public key in SPKI PEM and JWK formats | None (public key only) |
| `GET /api/audit/export` | Canonical SHA-256 + Ed25519 signed receipt chain for offline CLI verification | None (PII masked; no secrets) |
| `POST /api/lab/tamper-check` | Non-destructive in-memory 1-byte mutation proof against a cloned receipt | None (live D1 rows untouched) |

---

## 4. Honest Threat-Model Boundaries (Out of Scope / Known Limits)

1. **Novel multi-turn semantic social engineering:** Deterministic 6-pass normalization catches obfuscation, encodings, homoglyphs, role spoofing, and known injection patterns (measured 93.75% deterministic catch rate in `docs/EVALS.md`), while polite, non-marker social engineering relies on Layer-2 semantic checks plus hard out-of-band numeric caps and gross-margin floors (0/48 financial leaks in our benchmark).
2. **Compromised Cloudflare account or Worker admin credentials:** If an attacker controls the Cloudflare account, they can modify Worker code, D1 tables, or Worker secrets. Offline archiving of signed audit exports to an independent WORM store is required for compromise-resistant external auditing.
3. **DNS rebinding on outbound webhooks:** `validateOutboundWebhookUrl` enforces HTTPS-only and blocks localhost, RFC 1918, link-local/metadata IPs, IPv6 loopback/ULA, and encoded numeric IP tricks, but Cloudflare Workers cannot inspect resolved A/AAAA records prior to `fetch()`. Full DNS-pinning egress protection requires a dedicated egress proxy or Cloudflare Gateway policy.
4. **Demo tenancy model:** The public hackathon deployment uses a shared single-tenant demo workspace (`POST /api/reset-demo` restores the seeded state). Production multi-tenant deployments must add authenticated session middleware and tenant-scoped `WHERE tenant_id = ?` isolation on every D1 query.
