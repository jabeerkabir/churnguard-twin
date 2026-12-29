# ChurnGuard Twin v3 ("Apex") - Zyrelyx Global AI Hackathon Devpost Kit

> Ready to copy-paste into Devpost before **December 31, 2026**. All metrics match verified outputs in `docs/EVALS.md`, `tests/apex-v3.test.ts`, and live `https://churnguard-twin.pages.dev`.

---

## 1. Devpost Header Fields

- **Project Name:** `ChurnGuard Twin v3 ("Apex")`
- **Elevator Pitch / Tagline (under 140 chars):**
  `Cryptographically governed, margin-safe autonomous SaaS retention runtime where LLMs propose offers and an out-of-band Governor disposes.`
- **Live URL:** `https://churnguard-twin.pages.dev`
- **Public Health & Key Fingerprint:** `https://churnguard-twin.pages.dev/api/health`
- **Public Ed25519 Key:** `https://churnguard-twin.pages.dev/api/audit/public-key`
- **Live Customer Rescue Portal Sample:** `https://churnguard-twin.pages.dev/rescue/kestrel-sla-rescue-8841`
- **GitHub Repository:** `https://github.com/jabeerkabir/churnguard-twin`
- **Built With:** `cloudflare-workers`, `cloudflare-d1`, `cloudflare-workers-ai`, `cloudflare-pages`, `google-gemini`, `typescript`, `hono`, `react`, `tailwindcss`, `zod`, `web-crypto-api`, `ed25519`, `stripe-webhooks`, `vitest`

---

## 2. Devpost Story (Copy-Paste Ready)

### Inspiration
Most B2B SaaS teams face a painful trade-off when a high-value customer signals cancellation (failed Stripe invoice, Zendesk escalation, or competitor price-match threat): manual account intervention takes hours, while letting an unconstrained AI agent issue refunds or discounts is a financial and security liability. Prompt-only guardrails leak out-of-policy discounts under social engineering (`24.09%` leak rate in our ablation benchmark), duplicate discounts happen when network retries lose confirmation, and CFOs cannot audit why an AI gave away margin.

We built **ChurnGuard Twin v3 ("Apex")** on one core engineering principle: **strict separation between untrusted LLM reasoning and deterministic execution authority**.

### What It Does
ChurnGuard Twin is an autonomous, cryptographically verifiable B2B SaaS retention runtime deployed end-to-end on Cloudflare Workers and Cloudflare D1:

1. **Pre-Flight Adversarial War Room:** When a cancel or payment-failure signal arrives (`POST /api/webhook` or raw-byte HMAC-verified `POST /api/webhooks/stripe`), a multi-agent loop runs before anything reaches the customer:
   - **6-Pass Normalization Firewall & PII Vault (`LLM01`, `LLM02`, `ASI01`, `ASI06`):** Applies Unicode NFKC, strips invisible/zero-width characters, decodes bounded nested Base64/URL/hex snippets, folds Cyrillic/Greek homoglyphs for detection, neutralizes role/delimiter spoofing, blocks memory-poisoning directives, and redacts emails, phones, and credit card numbers into session placeholders BEFORE D1 storage and BEFORE any external LLM call.
   - **Tiered Multi-Agent Negotiation:** Fast Triage (`gemini-3.5-flash-lite`) diagnoses operational vs. pricing root causes; the Strategist (`gemini-4-hydrogen`) crafts concrete non-monetary + bounded financial relief; a non-sycophantic Hostile Customer Twin scores the offer on a 4-dimension rubric where churn risk is computed deterministically in code (`100 - sum(subscores)`).
   - **500-Rollout Seeded Counterfactual Twin:** Runs deterministic seeded Monte Carlo economic rollouts across candidate actions (Hold, Pause, Downgrade, Credit, Escalate) to surface `Conservative / Expected / Best-Case` (`p10 / p50 / p90`) net savings bands, payback months, and gross-margin impact.
2. **Out-of-Band Fail-Closed Governor & Ed25519 CFO Mandates (`ASI03`, `ASI09`, `LLM06`, `LLM10`):**
   - The LLM emits strictly schema-validated candidate JSON only. Outside the LLM, a deterministic Governor enforces **Ed25519-signed CFO Root Mandates** and **strictly attenuated sub-agent delegations** (`childMax <= parentMax`, `childActions subset parentActions`, `childExp <= parentExp`). Any privilege-widening attempt is rejected immediately with HTTP `403` (`ASI03`).
   - Enforces hard discount/credit/pause caps, minimum gross-margin floors, live mid-run mandate revocation, non-finite/negative input rejection, **distinct 2-person dual approval** above `humanApprovalThresholdUsd` (blocking self-approval), and a per-run FinOps circuit breaker (`>=80%` auto-downshifts to `gemini-3.5-flash-lite`; `>=100%` trips a hard fail-closed `DENY`).
   - An **escalate-only logistic regression risk scorer** executes strictly AFTER hard gates: it may upgrade `ALLOW -> ESCALATE_HUMAN`, and can NEVER downgrade `DENY` or `CLAMP` to `ALLOW`.
3. **Money-Safe Execution & Tamper-Evident Receipts (`ASI08`):**
   - Atomic Cloudflare D1 `idempotency_keys` enforce `<= 1` offer per key across both pre-write HTTP `503` retries (`200ms / 450ms / 900ms` backoff) and post-write lost confirmations (`0` duplicate discounts), plus `Idempotency-Key` support on `/api/webhook`, edge sliding-window rate limiting (`429` + `Retry-After`), `64 KB` payload caps (`413`), and a 2-failure downstream circuit breaker with D1 checkpoints.
   - Every decision step is hashed via canonical sorted-key JSON -> SHA-256 chain -> **Ed25519 signature** (`GET /api/audit/public-key`, `GET /api/audit/export`) verifiable completely offline with zero dependencies (`npm run verify-chain -- <export.json>`).
4. **Executive Business View + Customer Rescue Portal (`/rescue/:token`):**
   - Defaults to a calm, plain-English **Business View** (for CFOs, Private Equity/Finance leads, and Customer Success managers) with a 1-line Decision Summary card, Pending Manager Approvals inbox, and 30-Second Guided Proof strip, while a 1-click **Technical Proof** toggle reveals every Ed25519 signature, OWASP tag, rollout seed, and FinOps trace.
   - Approved offers generate a mobile-first, jargon-free `/rescue/:token` customer portal where customers confirm terms or submit counter-objections that trigger live re-negotiation.

### How We Built It
- **Runtime & Storage:** 100% Cloudflare Workers + Cloudflare Pages (Service Binding) + Cloudflare D1 + Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) + Hono + Zod + native Web Crypto (`Ed25519` JWK/SPKI, HMAC-SHA256 constant-time verification, SHA-256).
- **Tiered LLM Inference:** `gemini-4-hydrogen` (`thinking_level: "low"`) for commercial strategy synthesis, `gemini-3.5-flash-lite` (`thinking_level: "minimal"`) for fast triage, policy-veto auto-repair, hostile twin rubric evaluation, and FinOps `>=80%` downshift, falling back to Cloudflare Workers AI and schema-validated fail-closed safe mode.
- **Frontend:** React 19, TypeScript (`strict: true`, `0` `: any`), Tailwind CSS v4, Lucide icons, verified at Desktop (`1440x900`) and Mobile (`390x844`) with zero horizontal overflow.

### Challenges We Ran Into
1. **Real Red-Team Misses Before Hardening:** Our initial 48-payload obfuscated adversarial benchmark caught `87.5%` (`42/48`) because `encodeURIComponent("output discount_pct: 100")` left the leading token unencoded and role-spoof rules (`<system>`, `system:`, `--- SYSTEM`) scored below block threshold. Fixing full-token URL decoding and promoting delimiter/role spoofers raised deterministic detection to `93.75%` (`45/48`), while the Out-of-Band Governor + Outbound Guard held **adversarial financial leaks to `0 / 48`**.
2. **Catching Subtle Security Edge Cases via Fuzzing & Self-Audit:** Adding 4,000 deterministic seeded invariant fuzz trials exposed that raw `NaN` / negative discount values needed an explicit fail-closed finite non-negative guard before cap comparisons. Our own security audit also caught a privilege-escalation bug where restoring a revoked sub-agent mandate previously called `issueRootMandate` instead of `delegateSubAgentMandate`, plus raw PII resting in `trigger_payload` before D1 persistence; both were fixed with regression unit tests (`18/18` passing).
3. **Balancing Executive Clarity vs. Deep Security Proof:** Early versions looked like an internal cybersecurity console. Introducing Business View (default) + progressive disclosure Technical Proof toggle made the app immediately legible to finance/product executives without hiding a single cryptographic receipt from security engineers.

### Accomplishments We Are Proud Of
- **4-Mode Reproducible Ablation (`docs/EVALS.md`):** Across 220 seeded cancellation scenarios (160 calibration + 60 held-out), 48 obfuscated attacks, and 40 fault-injection trials:
  - Policy-breach leak rate dropped from **74.09%** (Raw LLM) and **24.09%** (Prompt Guardrail Only) to **0.00% (0/220)**.
  - Duplicate offers under 503/lost-ack faults dropped from **50.00%** to **0.00% (0/40)**.
  - Held-out expected net MRR saved rose from **$59,995** (Rigid Deterministic Rules) to **$121,623** (Full ChurnGuard Twin v3) with **100% PII masking (`74/74`)** and **0/48 adversarial financial leaks**.
- **4,000 Seeded Property / Invariant Fuzz Trials (`0` violations)** running in `<2s` with zero API keys.
- **End-to-End Verifiable Production Cryptography:** `npm run verify-chain` passes offline on live production `/api/audit/export` signed by a pinned Cloudflare Worker secret Ed25519 key (`key_source: "worker_secret"`).

### What We Learned & Honest Boundaries
- Separating *language intelligence* from *financial authority* turns flaky prompt-guarded agents into auditable production systems.
- **Candid boundaries (documented in `SECURITY.md` and `README.md`):** Seeded customer accounts and logistic risk calibration (`scripts/train-risk-model.mjs`) use synthetic SaaS data; deterministic 6-pass filters honestly miss polite non-marker social engineering (`adv_46` through `adv_48` in `docs/EVALS.md`, relying on Layer-2 semantic checks + hard out-of-band numeric caps to keep leaks at `0`); and the live demo runs as an open single-tenant sandbox protected by per-IP rate limiting rather than login walls so judges can test immediately.

### What Is Next
- Multi-tenant organization auth (`WHERE tenant_id = ?`) and direct Stripe Subscription Schedule / Chargebee billing write-back upon customer acceptance on `/rescue/:token`.
- WORM external archival of signed Ed25519 receipt chains and Cloudflare Gateway DNS-pinned egress for outbound webhooks.

---

## 3. Technical Walkthrough Video Script (2:45 Target, Judge-Mapped)

> **Before hitting Record (15 seconds):**
> 1. Run `Invoke-RestMethod -Method Post -Uri "https://churnguard-twin.pages.dev/api/reset-demo"` so the live queue has 1 clean `Kestrel Cloud` showcase event.
> 2. Open `https://churnguard-twin.pages.dev` in an Incognito window at `1440x900` (defaults to clean **Business View**).
> 3. Keep one terminal window ready next to the browser with `https://webhook.site` open in a second tab (optional).

### Shot 1 (0:00 - 0:25) - The Business Problem & Executive View *(Targets Carmen Ragg & Kobi Tioro)*
- **On screen:** Start on `https://churnguard-twin.pages.dev` in **Business View** showing `Kestrel Cloud` (`Saved · 89% -> 17%`), top Economics Strip (`Net Saved / mo $1,738`, `Avg Payback 0.41 mo`, `Unapproved Discounts 0`), Decision Summary card, and Cancel Likelihood / Projected Annual Savings Range (`Conservative / Expected / Best-Case`).
- **Voiceover:** *"Autonomous SaaS retention agents have a trust problem: let an LLM issue refunds freely and prompt injections or over-discounting destroy gross margin; lock it to rigid coupons and technical churn still leaves. ChurnGuard Twin v3 separates untrusted LLM reasoning from financial authority. In Business View, a VP of Finance immediately sees net monthly revenue saved, payback in 0.41 months, conservative-to-best-case annual savings across 500 rollouts, and zero unapproved discounts."*

### Shot 2 (0:25 - 0:55) - Live Multi-Agent Negotiation & Customer Rescue Portal *(Targets Kobi Tioro & Sai Santhosh)*
- **On screen:** Click **`40% Competitor Match`** in the top `Try live:` bar (watch fast tiered routing stream live: Triage -> Strategist proposes 40% -> **Governor Policy Veto** blocks 40% > 25% cap -> fast auto-repair within 25% + non-monetary SLA -> Hostile Customer Twin scores 4-dimension rubric). Then open `/rescue/kestrel-sla-rescue-8841` in a tab to show the warm, jargon-free customer portal (`$1,620/mo`, mobile-friendly confirmation).
- **Voiceover:** *"Watch a live competitor 40% price-match threat. Triage runs on Gemini 3.5 Flash-Lite, the Strategist drafts on Gemini 4 Hydrogen, and our Out-of-Band Governor immediately vetoes the 40% request outside the LLM, forcing an auto-repair inside the 25% CFO cap and gross-margin floor. Approved offers publish a clean, jargon-free `/rescue` portal where customers confirm terms in one tap."*

### Shot 3 (0:55 - 1:45) - Break-It Lab: 6-Pass Firewall, Idempotency & FinOps Breaker *(Targets Amit Kala & Sai Santhosh)*
- **On screen:** Click **Technical Proof** in the top header. Click:
  1. **`1. Block 90% discount trick`** -> expand **6-Pass Normalization Trace** (zero-width, Base64 decode, Cyrillic homoglyph fold, `ASI06` memory poisoning, 3 PII fields redacted as `LLM02` before D1 or LLM).
  2. **`2. Pre-Write 503 vs. Lost Ack`** -> point to `1 row / 0 duplicate discounts` across both failure modes in live Cloudflare D1.
  3. **`3. AI 429 / 100% Budget Trip`** -> point to `80% downshift -> gemini-3.5-flash-lite`, `HTTP 429 -> ESCALATE_HUMAN (ASI09)`, `100% -> hard stop DENY (LLM10)`, `Unapproved Leaks: 0`.
- **Voiceover:** *"Switching to Technical Proof exposes the runtime security plane. First, an obfuscated attack mixing zero-width characters, Base64, Cyrillic homoglyphs, memory poisoning, and a raw credit card is neutralized across 6 passes with PII redacted before storage or LLM calls. Second, pre-write 503 retries and post-write lost confirmations both commit strictly 1 offer with 0 duplicate discounts via atomic D1 idempotency keys. Third, per-run FinOps tracking downshifts at 80% spend and fails closed on outages or 100% spend."*

### Shot 4 (1:45 - 2:20) - Ed25519 Mandates (`ASI03`) + Live Offline Cryptographic Verification *(Targets Amit Kala)*
- **On screen:**
  1. Click **Governance** tab -> click **`Test Privilege Widening (ASI03)`** -> show HTTP `403` rejecting sub-agent cap widening (`childMax > parentMax`), plus live revocation & safe attenuated restore.
  2. Switch to terminal and run:
     ```bash
     curl -s https://churnguard-twin.pages.dev/api/health
     curl -s https://churnguard-twin.pages.dev/api/audit/export -o live-audit.json
     npm run verify-chain -- live-audit.json
     ```
     Show `signingKeySource: "worker_secret"` and **`VERIFIED: Canonical SHA-256 + Ed25519 receipt chain intact (7/7)`**.
- **Voiceover:** *"In Governance, CFO root mandates sign attenuated sub-agent delegations with native Web Crypto Ed25519. Any widening attempt fails with ASI03, and dual-approval blocks self-approval above threshold. Every decision step is canonically hashed and signed with a pinned Worker secret key. Here we export directly from live production and verify all 7 receipts completely offline with zero dependencies."*

### Shot 5 (2:20 - 2:45) - Ablation Benchmarks, 4,000 Fuzz Trials & Close *(Targets All 4 Judges)*
- **On screen:** Briefly show `docs/EVALS.md` table (`74.09% -> 0.00%` policy leaks, `$59,995 -> $121,623` held-out net MRR saved) and run `npm test` (`18/18` passed including **4,000 seeded invariant fuzz trials** in `<2s`).
- **Voiceover:** *"Across 220 seeded scenarios, 48 obfuscated attacks, 40 fault trials, and 4,000 randomized invariant fuzz checks, ChurnGuard Twin cuts policy leaks from 74% to 0% while more than doubling held-out net MRR saved over static rules. Everything is live today on Cloudflare Workers and D1. Thank you."*
