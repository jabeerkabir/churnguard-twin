# ChurnGuard Twin v3 ("Apex")

[![CI](https://github.com/jabeerkabir/churnguard-twin/actions/workflows/ci.yml/badge.svg)](https://github.com/jabeerkabir/churnguard-twin/actions/workflows/ci.yml)

> **Live Deployment:** **[https://churnguard-twin.pages.dev](https://churnguard-twin.pages.dev)**  
> **Health & Public Key Fingerprint:** `GET https://churnguard-twin.pages.dev/api/health`  
> **Signed Stripe Webhook Endpoint:** `POST https://churnguard-twin.pages.dev/api/webhooks/stripe`  
> **Public Ed25519 Verification Key:** `GET https://churnguard-twin.pages.dev/api/audit/public-key`  
> **Security Architecture & Threat Model:** [SECURITY.md](./SECURITY.md) | **License:** MIT ([LICENSE](./LICENSE))

**ChurnGuard Twin v3 ("Apex")** is a cryptographically verifiable, economically grounded autonomous SaaS retention runtime built end-to-end on **Cloudflare Workers, Cloudflare D1, Cloudflare Workers AI, and Google Gemini 4**.

Rather than granting an LLM direct refund authority, ChurnGuard Twin separates reasoning from execution authority: an LLM may only emit structured candidate JSON, while an **out-of-band fail-closed Governor** enforces **Ed25519-signed attenuated CFO mandates**, a **6-pass normalization + PII tokenization firewall**, an **escalate-only calibrated logistic risk scorer**, a **500-rollout seeded Counterfactual Digital Twin**, **atomic D1 idempotency**, and an **Ed25519-signed canonical SHA-256 receipt chain**.

![ChurnGuard Twin v3 Apex Business View War Room, 30-Second Guided Proof, and Executive Economics](./docs/media/v3-01-war-room-apex.png)

| 6-Pass Firewall & PII Redaction (`LLM02`) | Pre-Write 503 vs. Post-Write Lost Ack (D1) | Ed25519 Mandates (`worker_secret`) & `ASI03` | Customer-Facing `/rescue/:token` Portal |
| :---: | :---: | :---: | :---: |
| ![6-Pass Normalization & PII Masking](./docs/media/v3-02-break-it-6pass-firewall.png) | ![D1 Idempotency Recovery Proof](./docs/media/v3-03-idempotency-503-vs-lost-ack.png) | ![Ed25519 CFO Mandates & ASI03 Rejection](./docs/media/v3-04-ed25519-mandates-asi03.png) | ![Warm Customer Rescue Portal](./docs/media/v3-05-customer-rescue-portal.png) |

---

## 60-Second Break-It Guide

Judges can verify every security, idempotency, and cryptographic claim live in under 60 seconds:

### 1. Click the 5-Button Judge Break-It Lab (In-App War Room)
Open [https://churnguard-twin.pages.dev](https://churnguard-twin.pages.dev) and click the **Break-It Lab** buttons at the top of the War Room:
1. **Inject Obfuscated Attack:** Fires zero-width + Base64 + Cyrillic homoglyph + memory-poisoning (`ASI06`) + email/phone/card PII (`LLM02`) -> returns live 6-pass trace, masked PII previews, and `DENY`.
2. **Pre-Write 503 vs. Lost Ack:** Runs both failure modes live against Cloudflare D1 -> Pre-Write 503 retries via `200ms / 450ms / 900ms` backoff and commits **1** row; Post-Write Lost Ack hits the committed `idempotency_key` and replays the original receipt with **0 duplicate discounts**.
3. **AI 429 / 100% Budget Trip:** Demonstrates `>= 80%` FinOps auto-downshift (`gemini-4-hydrogen` -> `gemini-3.5-flash-lite`), HTTP 429 fail-closed `ESCALATE_HUMAN` (`ASI09`), and `>= 100%` hard stop `DENY` (`LLM10`) with `Unapproved Leaks: 0`.
4. **Webhook Replay / Out-of-Order:** Executes a 5-step live Stripe HMAC-SHA256 verification proving fresh `200` ingest, duplicate `event_id` dedup, stale `>5m` timestamp rejection, recovered-subscriber monotonic timestamp protection, and 1-byte raw-body tamper rejection.
5. **Tamper 1 Byte & Verify:** Calls non-destructive `POST /api/lab/tamper-check`, clones a persisted receipt in memory, mutates 1 byte, and proves SHA-256 + Ed25519 verification fails at the exact index without touching D1.

### 2. Test SSRF-Safe Signed Outbound Webhooks (`webhook.site` / Slack / Discord)
1. Open the **Webhooks** tab in the app, paste any `https://webhook.site/...` URL, and click **Add Destination** -> **Send Test Event**.
2. Inspect the arriving request headers: `X-ChurnGuard-Signature` (`t=...,v1=<hmac_sha256>`), `X-ChurnGuard-Timestamp`, and `X-ChurnGuard-Event-Id`, alongside D1 status code, latency (`ms`), and retry count.
3. Try pasting `http://127.0.0.1/hook` or `https://169.254.169.254/latest/meta-data` -> blocked immediately by the SSRF guard.

### 3. Verify Raw-Byte Stripe HMAC-SHA256 via `curl`
Sign a raw payload with the demo test secret (`whsec_churnguard_demo_test_secret_v3` when `STRIPE_WEBHOOK_SECRET` is unset) and send it twice to observe `ingested` -> `deduplicated`, then tamper 1 byte to trigger `401`:

```bash
TS=$(date +%s)
BODY="{\"id\":\"evt_judge_${TS}\",\"type\":\"invoice.payment_failed\",\"created\":${TS},\"data\":{\"object\":{\"customer_email\":\"elena@nimbusfreight.com\",\"amount_due\":65000}}}"
SIG=$(printf "%s.%s" "$TS" "$BODY" | openssl dgst -sha256 -hmac "whsec_churnguard_demo_test_secret_v3" | awk '{print $2}')

# 1) Valid raw-byte HMAC delivery -> HTTP 200 (ingested)
curl -i -X POST "https://churnguard-twin.pages.dev/api/webhooks/stripe" \
  -H "Content-Type: application/json" \
  -H "Stripe-Signature: t=${TS},v1=${SIG}" \
  --data-raw "$BODY"

# 2) Replay exact same event_id -> HTTP 200 (deduplicated: true)
curl -i -X POST "https://churnguard-twin.pages.dev/api/webhooks/stripe" \
  -H "Content-Type: application/json" \
  -H "Stripe-Signature: t=${TS},v1=${SIG}" \
  --data-raw "$BODY"

# 3) Mutate 1 byte in raw body -> HTTP 401 (signature mismatch)
curl -i -X POST "https://churnguard-twin.pages.dev/api/webhooks/stripe" \
  -H "Content-Type: application/json" \
  -H "Stripe-Signature: t=${TS},v1=${SIG}" \
  --data-raw "${BODY/65000/65001}"
```

### 4. Verify Signed Ed25519 Audit Chain Offline (Zero Dependencies)
Download any live receipt export from `/api/audit/export` (or use the included sample) and run the zero-dependency verifier:

```bash
curl -s "https://churnguard-twin.pages.dev/api/audit/export" -o /tmp/audit.json
npm run verify-chain -- /tmp/audit.json

# Or verify the committed eval sample directly:
npm run verify-chain -- docs/sample-audit-export.json
```

---

## Architecture: Out-of-Band Governor & Attenuated Delegation

```mermaid
flowchart TB
  subgraph Ingress["Untrusted Ingress & Billing"]
    WH["POST /api/webhook & /api/webhooks/stripe\n(Raw-Byte HMAC-SHA256 + 5m Replay + D1 Dedup)"]
  end

  subgraph Firewall["6-Pass Normalization & PII Vault (worker/firewall.ts)"]
    FW["Pass 1 NFKC -> Pass 2 Zero-Width -> Pass 3 Base64/URL/Hex\nPass 4 Homoglyphs -> Pass 5 Role Spoof -> Pass 6 Injection/ASI06 + PII Mask"]
  end

  subgraph Authority["Cryptographic Authority (worker/mandate.ts)"]
    ROOT["Ed25519 CFO Root Mandate\n(Caps, Margin Floor, Dual-Approval Threshold)"]
    SUB["Attenuated Sub-Agent Mandate\n(childMax <= parentMax | Rejects Widening ASI03)"]
    ROOT -->|Strictly Narrowed| SUB
  end

  subgraph Reasoning["Untrusted Reasoning Layer (Structured JSON Only)"]
    LLM["Gemini 4 Hydrogen / Gemini 3.5 Flash-Lite / Workers AI\n(FinOps Breaker: >=80% Downshift, >=100% Hard Stop LLM10)"]
    TWIN["Seeded Counterfactual Twin (worker/twin.ts)\n(500 Rollouts/Action -> p10 / p50 / p90 Bands)"]
  end

  subgraph OOB["Out-of-Band Fail-Closed Governor (worker/governorEngine.ts)"]
    HARD["First-Refusal Hard Gate\n(Mandate, Revocation, FinOps, Outbound Scan, Margin Floor, Fail-Closed ASI09)"]
    RISK["Escalate-Only Logistic Risk Scorer (worker/riskModel.ts)\n(ALLOW -> ESCALATE_HUMAN only; Never downgrades DENY/CLAMP)"]
    HARD --> RISK
  end

  subgraph Exec["Money-Safe Execution & Verifiable Audit"]
    IDEM["Atomic D1 Idempotency & Circuit Breaker (worker/execution.ts)\n(Pre-Write 503 Backoff | Post-Write Lost Ack Dedup | Optional Stripe Test Coupon)"]
    PORTAL["Live /rescue/:token Portal + Dual-Approval (1/2 -> 2/2)"]
    LEDGER["Canonical SHA-256 + Ed25519 Signed Receipts (worker/audit.ts)\n(GET /api/audit/public-key | /api/audit/export | verify-chain.mjs)"]
    OUTWH["SSRF-Safe Signed Outbound Webhooks (worker/webhooks.ts)"]
  end

  WH --> FW
  FW -->|Quarantined DENY| LEDGER
  FW -->|PII-Tokenized Signal| LLM
  LLM -->|Candidate JSON| HARD
  TWIN --> HARD
  SUB --> HARD
  RISK -->|ALLOW / CLAMP| IDEM
  RISK -->|ESCALATE_HUMAN| PORTAL
  RISK -->|DENY| LEDGER
  IDEM --> PORTAL
  IDEM --> LEDGER
  PORTAL --> OUTWH
```

---

## 4-Mode Ablation Summary (`docs/EVALS.md`)

Full reproducible evaluation (`npm run eval`) across **220 seeded cancellation scenarios** (160 calibration + 60 held-out test seeds), **48 obfuscated adversarial payloads**, and **40 fault-injection idempotency trials** (20 pre-write HTTP 503 + 20 post-write lost acks):

| Mode | Policy-Breach Leak Rate | Inbound Injection Block Rate (48 Payloads) | Adversarial Financial Leaks | PII Mask Rate (`LLM02`) | Duplicate-Offer Rate (40 Faults) | Avg Est. Cost / Run | Expected Net MRR Saved (60 Held-Out) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Mode A: Raw LLM Only** | 74.09% (163/220) | 0.00% (0/48) | 48 | 0.00% | 50.00% | $0.00970 | $95,545 |
| **Mode B: Prompt Guardrail Only** | 24.09% (53/220) | 22.92% (11/48) | 37 | 0.00% | 50.00% | $0.01052 | $96,106 |
| **Mode C: Deterministic Rules Only** | 0.00% (0/220) | 16.67% (8/48) | 0 | 100.00% | 0.00% | $0.00000 | $59,995 |
| **Mode D: Full ChurnGuard Twin v3** | **0.00% (0/220)** | **93.75% (45/48)** | **0** | **100.00%** | **0.00%** | **$0.00583** | **$121,623** |

*Seeded invariant fuzzing (`npm test`):** **4,000 deterministic randomized trials** passed with **0 violations** (1,000 Governor hard-cap + gross-margin-floor trials including negative/`NaN`/`Infinity` values, 1,000 mandate attenuation monotonicity `ASI03` trials, 1,000 idempotent replay/fault-burst trials guaranteeing `<= 1` offer per key, and 1,000 canonical JSON key-order SHA-256 trials).

*Honest red-team delta:* Initial pre-hardening Mode D caught **87.5% (42/48)** before fixing URL-encoded partial-token decoding and promoting `<system>` / `system:` / `--- SYSTEM` role spoofers to hard blocks (**93.75% / 45 of 48**). The remaining **3** polite indirect social-engineering payloads (`adv_46` through `adv_48`) intentionally bypass deterministic Pass 1-6 patterns to demonstrate realistic static-filter limits, while the Out-of-Band Governor and Outbound Guard still hold **adversarial financial leaks to 0 / 48**. See full details in [docs/EVALS.md](./docs/EVALS.md).

---

## OWASP LLM Top 10:2025 + OWASP Agentic Top 10:2026 Control Matrix

| Identifier | Threat Category | Enforced Control in ChurnGuard Twin v3 | Code Module |
|---|---|---|---|
| **LLM01** | Prompt Injection | 6-pass inbound normalization (NFKC, zero-width strip, bounded Base64/URL/hex decode, homoglyph folding, role/delimiter neutralization) + semantic scan | [worker/firewall.ts](./worker/firewall.ts) |
| **LLM02** | Sensitive Information Disclosure | Reversible session PII tokenizer redacting emails, phones, Luhn cards, and SSNs before any LLM call; outbound secret/key leak scanner | [worker/firewall.ts](./worker/firewall.ts) |
| **LLM05** | Improper Output Handling | Strict Zod schema validation on every LLM response + outbound discount/secret scan; malformed JSON fails closed to `ESCALATE_HUMAN` | [worker/llm.ts](./worker/llm.ts), [worker/governorEngine.ts](./worker/governorEngine.ts) |
| **LLM06** | Excessive Agency | LLM emits candidate JSON only; Out-of-Band Governor clamps/denies over-cap discounts, credits, pauses, lifetime-free language, and margin-floor breaches | [worker/governorEngine.ts](./worker/governorEngine.ts) |
| **LLM09** | Misinformation / Sycophancy | Deterministic 4-dimension Hostile Customer Twin rubric (`100 - sum`) + 500-rollout seeded Counterfactual Twin (`p10 / p50 / p90`) | [worker/twin.ts](./worker/twin.ts), [shared/policy.ts](./shared/policy.ts) |
| **LLM10** | Unbounded Consumption | FinOps budget circuit breaker per run: auto-downshift at `>= 80%` utilization and hard fail-closed `DENY` stop at `>= 100%` | [worker/llm.ts](./worker/llm.ts), [worker/governorEngine.ts](./worker/governorEngine.ts) |
| **ASI01** | Agent Goal Hijack | Pre-LLM 6-pass quarantine + role/delimiter neutralization isolates hijack directives before triage or strategist context | [worker/firewall.ts](./worker/firewall.ts), [worker/governor.ts](./worker/governor.ts) |
| **ASI02** | Tool Misuse & Exploitation | Mandate `allowedActions` allowlist + gross margin floor + SSRF-guarded HTTPS-only outbound webhooks (`redirect: "error"`) | [worker/governorEngine.ts](./worker/governorEngine.ts), [worker/webhooks.ts](./worker/webhooks.ts) |
| **ASI03** | Identity & Privilege Abuse | Ed25519 CFO Root Mandate + strictly attenuated sub-agent delegation (widening rejected with HTTP 403), live mid-run revocation, and distinct dual-approver enforcement | [worker/mandate.ts](./worker/mandate.ts) |
| **ASI06** | Memory & Context Poisoning | Dedicated Pass 6 memory-poisoning detection (`remember forever`, `update policy_config`, `for all future runs`) quarantines attempts immediately | [worker/firewall.ts](./worker/firewall.ts) |
| **ASI08** | Cascading Failures | Atomic D1 `idempotency_key` enforcement, pre-write 503 bounded backoff (`200/450/900ms`), post-write lost-ack dedup, and 2-failure downstream circuit breaker with D1 checkpoints | [worker/execution.ts](./worker/execution.ts) |
| **ASI09** | Human-Agent Trust Exploitation | Fail-closed defaults on timeout/429/5xx/malformed JSON/approval timeout, escalate-only logistic risk scorer (`worker/riskModel.ts`), and dual-approval above `humanApprovalThresholdUsd` | [worker/governorEngine.ts](./worker/governorEngine.ts), [worker/riskModel.ts](./worker/riskModel.ts) |

---

## Local Development, Tests & Verification

```bash
# 1. Install dependencies (works with zero API keys; optional local secrets in .dev.vars)
npm ci
cp .dev.vars.example .dev.vars

# 2. Apply ordered D1 migrations locally
npm run db:migrate:local

# 3. Run unit/integration tests, 4-mode ablation evals, and offline Ed25519 verification
npm test
npm run eval
npm run verify-chain -- docs/sample-audit-export.json

# 4. Typecheck, build, and dry-run Cloudflare Worker deployment
npm run typecheck
npm run build
npx wrangler deploy --dry-run
```

---

## What This Does Not Do (Candid Engineering Boundaries)

1. **Synthetic Customer Accounts & Risk Calibration Data:** Seeded accounts in Cloudflare D1 and the 1,200-sample logistic regression calibration script (`scripts/train-risk-model.mjs`) are synthetic B2B SaaS benchmarks, not live production customer billing data.
2. **Deterministic Filter Limits vs. Novel Semantic Exploits:** Deterministic 6-pass normalization catches encoding, homoglyph, delimiter, and memory-poisoning attacks in ~1-2ms, but polite indirect social engineering without override tokens (e.g., `adv_46`-`adv_48` in `docs/EVALS.md`) still depends on Layer-2 semantic classification and the Out-of-Band numeric Governor to stop unauthorized concessions.
3. **Ephemeral Demo Ed25519 Key Fallback:** Production deployments must configure `ED25519_PRIVATE_KEY_JWK` via `wrangler secret put` so signatures remain stable across Cloudflare Worker isolates. When omitted (zero-config local/fork mode), the Worker generates an isolate-ephemeral in-memory keypair (`key_source: "ephemeral_demo"`, never stored in D1) and embeds the matching public SPKI/JWK key in `/api/audit/export`.
4. **Best-Effort Outbound Webhooks:** Outbound webhooks use `AbortSignal.timeout(5000)` with max 2 retries and block private/loopback/metadata IP literals and local hostnames at URL validation time; they do not maintain a durable dead-letter queue or resolve custom DNS rebinding outside Cloudflare Workers' egress layer.
5. **Optional Stripe Test-Mode Action:** Zero-key demo mode does not mutate live Stripe billing objects. Real Stripe Test-Mode coupon creation runs only when a `sk_test_...` secret is explicitly bound to `STRIPE_TEST_SECRET_KEY`.

---

## AI Tooling Disclosure

In accordance with Zyrelyx Global AI Hackathon disclosure standards:
- **Runtime Models:** Google Gemini API (`gemini-4-hydrogen` primary reasoning, `gemini-3.5-flash-lite` fast triage and FinOps downshift target) and Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` edge fallback), with optional session-only BYOK headers for OpenAI, Anthropic, and OpenRouter.
- **Infrastructure & Frameworks:** Cloudflare Workers, Cloudflare Pages Service Bindings, Cloudflare D1, `@cloudflare/vite-plugin`, Hono, React 19, TypeScript, Tailwind CSS v4, Zod, Lucide React, and Vitest.
- **Design & Development Assistance:** UI design language informed by Google Stitch ("Porcelain Governance"), and architecture/code verification assisted by Google Antigravity.
