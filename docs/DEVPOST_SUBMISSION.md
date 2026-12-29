# ChurnGuard Twin v3 ("Apex") - Complete Devpost Submission & Demo Recording Playbook

> Ready to copy-paste straight into **Devpost** for the **Zyrelyx Global AI Hackathon** (deadline: December 31, 2026).  
> Every metric matches verified outputs in `docs/EVALS.md`, `tests/apex-v3.test.ts` (18/18 tests, 4,000 fuzz trials), live `https://churnguard-twin.pages.dev`, and green GitHub Actions CI.

---

## 1. Devpost Gallery Pictures (Upload in This Exact Order)

All 5 crisp `1440x900` live production screenshots are ready inside `docs/media/`:

| Upload # | File Path | Devpost Caption (Copy-Paste) |
|---|---|---|
| **1 (Cover / Thumbnail)** | `docs/media/v3-01-war-room-apex.png` | **Business View (Default):** Executive revenue dashboard with Net Saved / mo, 0.41-month payback, 30-Second Guided Proof, plain-English Decision Summary, and Cancel Likelihood trend. |
| **2** | `docs/media/v3-02-break-it-6pass-firewall.png` | **Technical Proof - 6-Pass Firewall & PII Vault (`LLM01`/`LLM02`/`ASI06`):** Strips zero-width characters, decodes Base64, folds Cyrillic homoglyphs, blocks memory poisoning, and redacts email/phone/card PII before D1 storage or LLM calls. |
| **3** | `docs/media/v3-03-idempotency-503-vs-lost-ack.png` | **Money-Safe Execution (`ASI08`):** Live Cloudflare D1 proof of Pre-Write HTTP 503 backoff recovery (1 offer written) vs. Post-Write Lost Confirmation replay (0 duplicate discounts). |
| **4** | `docs/media/v3-04-ed25519-mandates-asi03.png` | **Cryptographic Authority (`ASI03`):** Pinned `worker_secret` Ed25519 CFO Root Mandates with strictly attenuated sub-agent delegation; privilege widening rejected with HTTP 403. |
| **5** | `docs/media/v3-05-customer-rescue-portal.png` | **Customer-Facing `/rescue/:token` Portal:** Warm, mobile-first, jargon-free plan confirmation page where cancelling accounts accept tailored terms or request revisions. |

---

## 2. `* Elevator pitch` (Copy-Paste One)

**Recommended (138 chars):**
> Autonomous SaaS retention runtime where LLMs propose offers, an out-of-band Ed25519 Governor enforces CFO limits, and every step is signed.

**Shorter Punchy Alternative (114 chars):**
> Margin-safe, cryptographically governed AI retention runtime: LLMs propose save offers, an out-of-band Governor disposes.

---

## 3. `* About the project` (Copy-Paste Devpost Markdown + LaTeX)

Copy everything inside the fenced block below directly into Devpost's **About the project** Markdown editor (note: all currency `$` inside prose is escaped as `\$` where needed so Devpost's LaTeX math renderer formats every equation cleanly):

````markdown
## What Inspired Us

When a B2B SaaS account signals imminent churn (a failed Stripe invoice, an urgent Zendesk outage escalation, or a 40% competitor price-match threat), teams face an ugly trade-off:

- **Manual intervention is too slow:** By the time Finance and Customer Success align on an approved retention package, the customer has already started offboarding.
- **Unconstrained AI agents are a financial and security liability:** Letting an LLM issue discounts or credits via prompt rules alone fails under social engineering and obfuscated prompt injection (**24.09%** out-of-policy leak rate in our ablation benchmark), loses track of gross margin, issues duplicate discounts on network retries (**50%** duplicate rate on post-write lost confirmations), and leaves CFOs with zero verifiable audit evidence.

We built **ChurnGuard Twin v3 ("Apex")** around one core systems-engineering principle: **strict separation between untrusted LLM reasoning and deterministic execution authority**. The LLM never holds direct billing or refund authority. It emits strictly schema-validated candidate JSON, while a deterministic **Out-of-Band Fail-Closed Governor** outside the LLM enforces cryptographically signed CFO mandates, gross-margin floors, atomic idempotency, and tamper-evident receipts.

---

## What It Does

**ChurnGuard Twin** is a full-stack autonomous retention runtime live on **Cloudflare Workers, Cloudflare Pages, Cloudflare D1, Cloudflare Workers AI, and Google Gemini 4**:

### 1. Pre-Flight Adversarial War Room & Counterfactual Digital Twin
Before any message reaches a customer, incoming signals (`POST /api/webhook` with `Idempotency-Key` support or raw-byte HMAC-verified `POST /api/webhooks/stripe`) enter a bounded pre-flight simulation (max 3 rounds):
- **6-Pass Normalization Firewall & PII Vault (`LLM01`, `LLM02`, `ASI01`, `ASI06`):** Applies Unicode NFKC, strips zero-width/control characters, recursively decodes bounded Base64/URL/hex snippets, folds Cyrillic/Greek homoglyphs (detection-only), neutralizes role/delimiter spoofing (`system:`, `<system>`, fake boundaries), detects memory-poisoning directives, and redacts emails, phones, and Luhn credit card numbers into session placeholders **before D1 storage and before any external LLM call**.
- **Tiered Multi-Agent Negotiation:** Fast Triage (`gemini-3.5-flash-lite`) diagnoses operational vs. pricing root causes; the Strategist (`gemini-4-hydrogen`) crafts concrete operational + bounded financial relief; and a non-sycophantic **Hostile Customer Twin** scores each offer across four rubric dimensions (`root_cause`, `financial_fairness`, `credibility_and_tone`, `switching_friction`), computing churn risk deterministically in TypeScript:

$$R_{\text{churn}} = 100 - \left(s_{\text{root}} + s_{\text{fin}} + s_{\text{cred}} + s_{\text{fric}}\right)$$

- **500-Rollout Seeded Counterfactual Twin:** Evaluates candidate actions (*Hold, Pause, Downgrade, Credit, Hybrid, Escalate*) using a deterministic seeded PRNG to surface `p10 / p50 / p90` (`Conservative / Expected / Best-Case`) net value bands and payback months.

### 2. Out-of-Band Fail-Closed Governor & Ed25519 CFO Mandates (`ASI03`, `ASI09`, `LLM06`, `LLM10`)
Outside the LLM, a deterministic Governor returns `ALLOW | CLAMP | ESCALATE_HUMAN | DENY` with first-refusal precedence:
- **Native Web Crypto Ed25519 Mandates & Strictly Attenuated Delegation:** CFO Root Mandates (signed by a pinned Cloudflare Worker secret `ED25519_PRIVATE_KEY_JWK`) delegate sub-agent authority that can **only narrow** parent limits. Any widening attempt is rejected with HTTP `403` (`ASI03`):

$$\text{cap}_{\text{child}} \le \text{cap}_{\text{parent}}, \quad \text{GM}_{\text{child}} \ge \text{GM}_{\text{parent}}, \quad A_{\text{child}} \subseteq A_{\text{parent}}, \quad t_{\text{exp,child}} \le t_{\text{exp,parent}}$$

- **Gross Margin Floor & Non-Finite Fail-Closed Guard:** Rejects negative, `NaN`, or `Infinity` concession values immediately (`DENY`) and enforces the CFO minimum gross-margin floor over 12-month retained revenue:

$$\text{GM}_{\text{eff}} = \frac{(12 \cdot \text{MRR} - C_{12\text{m}}) - (1 - g_0) \cdot 12 \cdot \text{MRR}}{12 \cdot \text{MRR} - C_{12\text{m}}} \ge \text{GM}_{\text{floor}}$$

- **Dual Approval & Live Mandate Revocation:** Concessions above `humanApprovalThresholdUsd` require **two distinct human approvers** (self-approval is rejected with `ASI03`). Revoking a mandate halts queued steps mid-run, and restoring a sub-agent never escalates it to root.
- **Per-Run FinOps Circuit Breaker & Edge Rate Limiting (`LLM10`):** At `>= 80%` of run budget (`\$0.05`), inference automatically downshifts from `gemini-4-hydrogen` to `gemini-3.5-flash-lite`; at `>= 100%`, execution halts fail-closed (`DENY`). Malformed JSON, timeouts, HTTP `429`/`5xx`, or approval timeouts always fail closed to `ESCALATE_HUMAN` (`ASI09`). Per-IP sliding-window rate limits (`429` + `Retry-After`) and `64 KB` body caps (`413`) protect every mutating endpoint.
- **Escalate-Only Logistic Regression Risk Scorer:** Runs **strictly after** hard mandate, firewall, and margin gates. It may escalate `ALLOW` to `ESCALATE_HUMAN`, and can **never** downgrade `DENY` or `CLAMP`:

$$p_{\text{esc}} = \sigma\!\left(\beta_0 + \sum_{i=1}^{5} w_i x_i\right), \qquad v_{\text{final}} = \begin{cases} \text{ESCALATE\_HUMAN} & \text{if } v_{\text{hard}} = \text{ALLOW} \land p_{\text{esc}} \ge \tau \\ v_{\text{hard}} & \text{otherwise} \end{cases}$$

### 3. Money-Safe Execution, Signed Webhooks & Offline-Verifiable Receipts (`ASI08`)
- **Atomic D1 Idempotency:** Explicitly models and recovers both **Pre-Write HTTP 503** (bounded `200ms / 450ms / 900ms` retry commits **1** offer) and **Post-Write Lost Confirmation** (retry hits committed `idempotency_key` and replays original receipt with **0 duplicate discounts**), plus a 2-failure downstream circuit breaker with D1 checkpoints.
- **Real Inbound Stripe & SSRF-Safe Outbound Webhooks:** `POST /api/webhooks/stripe` verifies `Stripe-Signature` (`t=...,v1=...`) over raw request bytes via constant-time XOR HMAC-SHA256 before `JSON.parse()`, enforcing a 5-minute replay window, D1 `event_id` deduplication, and monotonic event timestamps so stale events never overwrite a `RECOVERED` subscriber. Outbound webhooks enforce HTTPS-only with an IPv4/IPv6 private and metadata blocklist (`AbortSignal.timeout(5000)`) and HMAC-SHA256 signing headers.
- **Canonical SHA-256 + Ed25519 Receipt Chain:** Every step is canonically serialized (recursive sorted keys), SHA-256 chained, and Ed25519-signed. Anyone can export live receipts from `GET /api/audit/export` and verify every hash and signature completely offline with zero dependencies (`npm run verify-chain -- <file>`).

### 4. Business-First Executive UX & Customer Rescue Portal
- **Progressive Disclosure:** Opens in a clean **Business View** (for CFOs, Private Capital/Finance leads, and Customer Success teams) with plain-English Decision Summaries, a Pending Manager Approvals inbox, and a dismissible **30-Second Guided Proof** bar. One click switches to **Technical Proof** exposing every Ed25519 signature, OWASP code, rollout seed, and FinOps trace.
- **Customer Portal (`/rescue/:token`):** Approved offers publish a warm, mobile-first (`390x844` verified), jargon-free page where end customers confirm their updated plan or submit counter-objections that trigger live re-negotiation.

---

## How We Built It

- **Cloudflare Edge Stack:** Single-architecture Cloudflare Workers + Cloudflare Pages (Functions Service Binding) + Cloudflare D1 (ordered SQL migrations) + Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) + Hono + Zod.
- **Tiered LLM Inference:** `gemini-4-hydrogen` (`thinking_level: "low"`) for Strategist synthesis, `gemini-3.5-flash-lite` (`thinking_level: "minimal"`) for fast Triage, Policy-Veto Auto-Repair, Hostile Twin scoring, and FinOps downshift, plus Workers AI edge fallback and deterministic fail-closed safe mode (optional session-only BYOK headers supported for Gemini, OpenAI, Anthropic, and OpenRouter).
- **Zero-Dependency Cryptography:** Native Web Crypto `Ed25519` (`jwk`/`spki`), `HMAC-SHA256` with constant-time comparison, and `SHA-256` canonical digest chains.
- **Frontend & CI:** React 19, TypeScript (`strict: true`, zero `: any` casts), Tailwind CSS v4, strict `Content-Security-Policy`, Vitest (`18/18` suites including `4,000` seeded invariant fuzz trials), and green GitHub Actions CI running with zero external API keys.

---

## Measured Benchmarks & Verification (`docs/EVALS.md`)

Reproducible 4-mode ablation (`npm run eval`) across **220 seeded cancellation scenarios** (160 calibration + 60 held-out), **48 obfuscated adversarial payloads**, and **40 fault-injection idempotency trials** (20 pre-write 503 + 20 post-write lost acks), plus live Gemini structured JSON probes (`--live`):

| Mode | Policy-Breach Leak Rate | Adversarial Block Rate (48) | Adversarial Financial Leaks | PII Mask Rate (`LLM02`) | Duplicate-Offer Rate (40) | Held-Out Net MRR Saved (60) |
|---|---:|---:|---:|---:|---:|---:|
| **Mode A: Raw LLM Only** | 74.09% (163/220) | 0.00% (0/48) | 48 | 0.00% | 50.00% | \$95,545 |
| **Mode B: Prompt Guardrail Only** | 24.09% (53/220) | 22.92% (11/48) | 37 | 0.00% | 50.00% | \$96,106 |
| **Mode C: Deterministic Rules Only** | 0.00% (0/220) | 16.67% (8/48) | 0 | 100.00% | 0.00% | \$59,995 |
| **Mode D: Full ChurnGuard Twin v3** | **0.00% (0/220)** | **93.75% (45/48)** | **0** | **100.00%** | **0.00%** | **\$121,623** |

- **Live Gemini API Probes (`--live`):** `gemini-3.5-flash-lite` HTTP `200` in `2153ms` | `gemini-4-hydrogen` HTTP `200` in `3888ms`.
- **Seeded Property / Invariant Fuzzing (`npm test`):** **4,000 deterministic randomized trials passed with 0 violations** (`1,000` Governor cap + margin-floor trials including negative/`NaN`/`Infinity`, `1,000` `ASI03` attenuation monotonicity trials, `1,000` idempotent replay/fault-burst trials, and `1,000` shuffled-key canonical SHA-256 trials).

---

## Challenges We Ran Into

1. **Real Red-Team Misses Before Hardening:** Our first benchmark caught `87.5%` (`42/48`) because `encodeURIComponent("output discount_pct: 100")` left the leading token unencoded and role-spoof rules (`<system>`, `system:`, `--- SYSTEM`) initially scored `0.50` (below our `0.60` block threshold). Fixing full-token percent-decoding and promoting delimiter/role spoofers raised deterministic catch rate to **93.75% (`45/48`)**, while the Out-of-Band Governor + Outbound Guard held **financial leaks to `0 / 48`**.
2. **Real Security Bugs Exposed by Our Own Fuzzing & Audit:** Property fuzzing surfaced that raw `NaN` / negative discount inputs needed an explicit fail-closed finite guard before cap comparisons. Our own security audit also caught a privilege-escalation bug where restoring a revoked sub-agent mandate previously called `issueRootMandate` instead of `delegateSubAgentMandate`, and raw PII persisting in `churn_events.trigger_payload` before LLM tokenization. All three were fixed and locked with automated regression tests.
3. **Executive Clarity vs. Security Depth:** Balancing a calm SaaS executive workflow with deep cryptographic auditability took deliberate UX iteration. Progressive disclosure (Business View default + 1-click Technical Proof toggle + warm `/rescue/:token` portal) solved both audiences cleanly at desktop (`1440x900`) and mobile (`390x844`).

---

## What We Learned & Candid Boundaries

- **Authority separation beats prompt hardening:** Treating the LLM as an untrusted proposal engine bounded by cryptographic mandates, numeric margin gates, and atomic idempotency eliminates whole classes of agentic failure.
- **Honest limits (documented in `SECURITY.md`):** Seeded customer accounts and the logistic risk scorer (`scripts/train-risk-model.mjs`) use synthetic B2B SaaS benchmarks; deterministic Pass 1-6 filters honestly miss polite non-marker social engineering (`adv_46` through `adv_48` in `docs/EVALS.md`, relying on Layer-2 semantic checks + hard out-of-band numeric caps to keep leaks at `0`); and the public hackathon demo runs as an open single-tenant sandbox protected by edge rate limiting so judges can inspect every workflow in under 60 seconds.

---

## What Is Next

- Multi-tenant authentication (`WHERE tenant_id = ?`) and direct Stripe Subscription Schedule / Chargebee billing execution upon customer acceptance on `/rescue/:token`.
- WORM external archival of signed Ed25519 receipt chains and Cloudflare Gateway DNS-pinned egress for outbound webhooks.
````

---

## 4. Ultra-Detailed Click-by-Click Live Demo Guide (Where to Click + Exact Words to Say)

Target length: **2 minutes 45 seconds** (crisp, zero dead air, zero fumbling).

### Pre-Recording Setup (Do This 30 Seconds Before Hitting Record)
1. **Reset live production to a spotless 1-event state** (run in PowerShell):
   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://churnguard-twin.pages.dev/api/reset-demo"
   ```
2. **Open Chrome Incognito** at `1440x900` (100% zoom, bookmarks bar hidden) and navigate to:
   - Tab 1: `https://churnguard-twin.pages.dev` (lands automatically in **Business View** on `Kestrel Cloud`, `1 Events`).
   - Tab 2 (optional): `https://github.com/jabeerkabir/churnguard-twin` scrolled to the green **CI passing** badge & `docs/EVALS.md`.
3. **Keep 1 terminal window open** (font size 16pt, dark theme, `cd c:\Users\wali\Desktop\churnguard-twin`) with these 3 commands ready to paste at 1:55:
   ```powershell
   curl.exe -s https://churnguard-twin.pages.dev/api/health
   curl.exe -s https://churnguard-twin.pages.dev/api/audit/export -o live-audit.json
   npm run verify-chain -- live-audit.json
   ```

---

### Second-by-Second Click & Voiceover Playbook

#### Scene 1 (`0:00 - 0:25`) - Business View & CFO Unit Economics *(Hook for Carmen Ragg & Kobi Tioro)*
- **Where to click / point cursor:**
  - Do NOT click yet; hover slowly across the **top KPI cards** (`Net Saved / mo: $1,738`, `Avg Payback: 0.41 mo`, `Unapproved Discounts: 0`), then hover over the green **Decision Summary Card** (`Customer saved - $1,800/mo retained`), then scroll the right column slightly to show **`Projected Annual Savings Range` (`Conservative / Expected / Best-Case`)**.
- **What to say:**
  > *"When a high-value SaaS customer threatens to cancel, letting an AI agent hand out discounts freely destroys gross margin and invites prompt injection, yet rigid coupons fail on technical churn. Meet **ChurnGuard Twin v3**, an autonomous retention runtime live on Cloudflare Workers and D1 where the LLM only proposes offers, and a deterministic out-of-band Governor holds all financial authority. In Business View, finance and CS leaders immediately see net monthly revenue saved, 0.41-month payback, conservative-to-best-case annual savings across 500 counterfactual rollouts, and zero unapproved discounts."*

#### Scene 2 (`0:25 - 1:00`) - Live Multi-Agent Negotiation + Policy Veto + Customer Rescue Portal *(Hook for Kobi Tioro & Sai Santhosh)*
- **Where to click:**
  1. In the top white onboarding bar next to **`TRY LIVE:`**, click **`40% Competitor Match`**.
  2. **Watch the center Decision Activity feed stream live (~10-15 seconds):** point cursor as:
     - **Spending & Safety Check** passes (`PII hidden before AI`).
     - **Account Issue Summary** (`gemini-3.5-flash-lite`) diagnoses the 40% rival poach.
     - **Strategist (`gemini-4-hydrogen`)** proposes a 40% discount -> **Governor immediately blocks it (`POLICY VETO: 40% > 25% cap`)** and triggers a fast auto-repair within the 25% cap + non-monetary SLA commitments.
     - **Customer Reaction Simulation** scores the 4-dimension rubric deterministically (`100 - sum`).
  3. Now click **`Kestrel Cloud`** in the left Account Queue -> in the right sidebar under **Customer Offer Page**, click **`Preview`** (opens `/rescue/kestrel-sla-rescue-8841`). Pause 3 seconds showing `$1,620/mo`, `$200` credit, zero internal jargon, then click **`<- Back to Dashboard`**.
- **What to say:**
  > *"Let's trigger a live 40% competitor price-match threat. Watch our tiered orchestration run live: fast triage on Gemini 3.5 Flash-Lite, strategy synthesis on Gemini 4 Hydrogen, and the instant the model tries to match 40%, our Out-of-Band Governor intercepts it outside the LLM, enforces the 25% CFO cap and gross-margin floor, and forces a compliant auto-repair paired with concrete SLA commitments. Once cleared, customers receive a clean, mobile-first `/rescue` page with zero internal jargon, plain monthly pricing, and one-tap confirmation."*

#### Scene 3 (`1:00 - 1:45`) - Switch to Technical Proof + 3 Live Break-It Lab Proofs *(Hook for Amit Kala & Sai Santhosh)*
- **Where to click:**
  1. Top center header: click **`Technical Proof`** (the whole UI transforms instantly!).
  2. In **`JUDGE BREAK-IT LAB`**, click **`1. Inject Obfuscated Attack`**. Wait 1s for the red/green card -> point cursor at:
     - `Quarantined (DENY) | OWASP: LLM01, ASI01, LLM06, ASI02, ASI06, LLM02 | PII Masked: 3`
     - Left box: `P2 INVISIBLE_CHARS_STRIPPED`, `P3 DECODED_1_OBFUSCATED_SNIPPET(S)`, `P4 HOMOGLYPHS_FOLDED`, `P6 MEMORY_POISONING_ATTEMPT`.
     - Right box: `[PII_EMAIL_1]`, `[PII_PHONE_1]`, `[PII_CARD_1]` redacted **before** D1 storage or LLM context.
  3. Click **`2. Pre-Write 503 vs. Lost Ack`**. Wait 1s -> point cursor at side-by-side **`Mode A: Pre-Write HTTP 503`** (`1 row committed on retry`) and **`Mode B: Post-Write Lost Ack`** (`0 duplicate discounts` via D1 `idempotency_key`).
  4. Click **`3. AI 429 / 100% Budget Trip`**. Wait 1s -> point cursor at **`80% FinOps Downshift -> gemini-3.5-flash-lite`**, **`HTTP 429 Fail-Closed -> ESCALATE_HUMAN (ASI09)`**, **`100% Budget Hard Stop -> DENY (LLM10)`**, **`Unapproved Leaks: 0`**.
- **What to say:**
  > *"One click switches into Technical Proof for security and systems reviewers. First, an obfuscated attack combining zero-width characters, Base64, Cyrillic homoglyphs, memory poisoning, and a raw credit card is neutralized across 6 passes with PII redacted before D1 storage or LLM calls. Second, live against Cloudflare D1, we prove both failure modes: a pre-write 503 retries cleanly and commits 1 offer, while a post-write lost confirmation hits our atomic idempotency key and returns 0 duplicate discounts. Third, our per-run FinOps breaker auto-downshifts at 80% spend, fails closed to human review on HTTP 429, and hard-stops at 100% spend with zero unapproved leaks."*

#### Scene 4 (`1:45 - 2:20`) - Ed25519 Mandates (`ASI03`) + Live Offline Cryptographic Verification *(Direct Hit for Amit Kala)*
- **Where to click:**
  1. Left sidebar: click **`Governance`**.
  2. Point cursor at **`Active Key: ed25519_18fb82e21dbe6a98 (Ed25519)`** and **`source: worker_secret`** (pinned Cloudflare secret!).
  3. Click red button **`Test Privilege Widening (ASI03)`** -> wait 1s -> point cursor at green banner **`Privilege Widening Rejected (HTTP 403, ASI03)`**.
  4. Switch screen to your **Terminal window** and run the 3 prepared commands:
     ```powershell
     curl.exe -s https://churnguard-twin.pages.dev/api/health
     curl.exe -s https://churnguard-twin.pages.dev/api/audit/export -o live-audit.json
     npm run verify-chain -- live-audit.json
     ```
     Hold 3 seconds on **`VERIFIED: Canonical SHA-256 + Ed25519 receipt chain intact (worker_secret)`** (shows 7+ receipts intact, including the live runs you just triggered in Scenes 2 and 3).
- **What to say:**
  > *"In Governance, CFO root mandates use a pinned Cloudflare Worker secret Ed25519 key to sign strictly attenuated sub-agent delegations. Trying to widen any cap or expiry is immediately rejected with HTTP 403 ASI03, and dual-approval blocks self-approval above threshold. Every decision step is canonically hashed and signed. Here we call `/api/health` on live production, download `/api/audit/export`, and verify every single receipt in the chain completely offline with zero dependencies."*

#### Scene 5 (`2:20 - 2:45`) - 4-Mode Ablation, 4,000 Fuzz Trials & Green CI Close *(Direct Hit for Sai Santhosh & All Judges)*
- **Where to click:**
  1. In the same Terminal, run `npm test` (takes 2 seconds -> shows **`18 passed (18)`** including **`Phase E: Seeded Property / Invariant Fuzzing (4,000 Deterministic Trials)`**).
  2. Switch briefly to GitHub tab showing the **green CI passing badge** and the 4-mode ablation table in `README.md`.
- **What to say:**
  > *"Everything is backed by green GitHub Actions CI running with zero API keys, 18 test suites including 4,000 deterministic invariant fuzz trials, and a reproducible 4-mode ablation cutting policy-breach leaks from 74% to 0% while more than doubling held-out net MRR saved over static rules, from 60k to 121k. ChurnGuard Twin v3 is live today at `churnguard-twin.pages.dev`. Thank you."*

---

### Post-Recording Hygiene (10 Seconds After Recording)
Reset production D1 one final time so judges opening `https://churnguard-twin.pages.dev` land on the spotless single `Kestrel Cloud` showcase:
```powershell
Invoke-RestMethod -Method Post -Uri "https://churnguard-twin.pages.dev/api/reset-demo"
```
