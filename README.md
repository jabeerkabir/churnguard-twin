# ChurnGuard Twin

> **Live Deployment:** **[https://churnguard-twin.pages.dev](https://churnguard-twin.pages.dev)**  
> **Webhook Endpoint:** `POST https://churnguard-twin.pages.dev/api/webhook`  
> **License:** MIT ([LICENSE](./LICENSE)) · **Lighthouse:** Accessibility `100` · Best Practices `100` · SEO `100`

**ChurnGuard Twin** is an autonomous, pre-flight adversarial B2B SaaS revenue-recovery and policy-governance platform built end-to-end on **Cloudflare Pages, Cloudflare Workers, Cloudflare D1, Cloudflare Workers AI, and Google Gemini 4**.

Instead of firing generic retention coupons directly into a frustrated customer's inbox—or trusting an ungoverned LLM agent with refund authority—ChurnGuard Twin stress-tests every retention offer inside a **real-time adversarial War Room** against a **Hostile Customer Digital Twin** under **deterministic CFO policy guardrails**, **2-layer prompt-injection quarantine**, and a **cryptographically SHA-256 hash-chained audit ledger** before issuing a live customer resolution micro-page (`/rescue/:token`).

![ChurnGuard Twin War Room — Helios Biotech Custom Live Run](./docs/media/01-war-room-hero.png)

---

## Why ChurnGuard Twin Wins Real Production Workflows

1. **Zero "Canned Demo" Feel — Real-Time Ingestion & Live CRM:**
   - **3-Tab Event Ingestion (`+ Ingest Live Event`):** Trigger 4 benchmark scenarios, invent any custom B2B SaaS account/MRR/complaint in **Custom Live Input**, or fire raw Stripe/Zendesk JSON payloads directly to `POST https://churnguard-twin.pages.dev/api/webhook`.
   - **Live Webhook Listener:** External `curl` webhooks automatically surface in the War Room Account Queue via visibility-aware 5-second polling.
   - **Full Post-Simulation SaaS Platform:** Manage accounts in **Customers** CRM (create custom accounts in D1 + 1-click retention checks), track issued `/rescue/:token` portals in **Rescue Offers**, test webhooks & live SEO health in **Webhooks**, and edit exact CFO caps in **Governance**.
2. **Closed-Loop Deterministic Policy Governance (Separation of Duties):**
   - Every Strategist proposal is audited in deterministic TypeScript (`shared/policy.ts`) against live D1 `policy_config` caps (`max_discount_pct`, `max_pause_days`, `max_credit_usd`, `approval_mrr_threshold`, `max_rounds`, `risk_exit_threshold`).
   - Out-of-policy offers trigger a visible crimson **`POLICY VETO`** turn and command **max 1 auto-repair retry per round**, backed by a hard safety clamp so out-of-policy concessions are mathematically impossible.
   - High-value accounts meeting or exceeding `approval_mrr_threshold` (or ending above `risk_exit_threshold`) automatically trigger **Human-in-the-Loop (`AWAITING APPROVAL`)** escalation.
3. **2-Layer Prompt-Injection Quarantine:**
   - Untrusted webhook text passes through a **Layer-1 deterministic pattern firewall** (`1–2ms`) and **Layer-2 semantic classifier** *before* reaching Triage, Strategist, or Customer Twin. Attacks are immediately quarantined with a side-by-side **Raw vs. Sanitized Payload Diff** and zero offers issued.
4. **Deterministic 4-Dimension Hostile Twin Rubric & Unit Economics:**
   - The Hostile Customer Twin scores every proposal across 4 weighted dimensions (`root_cause_addressed / 40`, `financial_fairness / 25`, `credibility_and_tone / 20`, `switching_friction / 15`). `simulated_risk_score` is computed deterministically in code (`100 - sum(subscores)`), and ARR Protected, 12-Month Concession Cost, and Retention ROI Multiple are computed strictly from the event's real `customer.mrr` and offer terms.
5. **Cryptographic SHA-256 Hash-Chained Audit Ledger:**
   - Every persisted `simulation_turns` row stores `prev_hash` and `turn_hash` computed via Web Crypto (`crypto.subtle.digest('SHA-256')`) and independently verified both server-side (`/api/events/:id/audit`) and client-side (with a 1-click **`Test Tamper`** 1-byte mutation verifier).
6. **Closed-Loop Customer Portal (`/rescue/:token`):**
   - Clicking **Accept Offer** flips the account to `recovered` in D1 and immediately updates **MRR Saved** across open tabs via `BroadcastChannel`.
   - Clicking **Request Revision** lets a real customer submit a counter-objection back into D1 and re-queue the War Room to adapt live.

---

## Multi-Agent & Governance Architecture

```mermaid
flowchart LR
  IN["Stripe / Zendesk Webhook\nor Custom Live Input"] --> GOV["Policy & Security Governor\n(L1 Regex + L2 Semantic)"]
  GOV -->|Injection Detected| QUAR["Quarantined in D1\n(Raw vs Sanitized Diff)"]
  GOV -->|Clean| TRI["Triage Agent\n(Root Cause + Initial Risk)"]
  TRI --> STRAT["Strategist Agent\n(Gemini 4 Hydrogen)"]
  STRAT --> GATE{"Deterministic Output\nPolicy Gate"}
  GATE -->|Violation| VETO["POLICY VETO\n+ Max 1 Auto-Repair"]
  VETO --> STRAT
  GATE -->|Compliant| TWIN["Hostile Customer Twin\n(4-Dim Rubric: Risk = 100 - Sum)"]
  TWIN -->|"Risk > Threshold\n& Round < Max (3)"| STRAT
  TWIN -->|"Converged or\nRound Budget Hit"| EXEC["Executor & MRR Gate\n(Auto-Pilot vs HITL)"]
  EXEC --> PORTAL["Live /rescue/:token Portal\n(Accept -> MRR Saved | Counter-Offer)"]
  EXEC --> AUDIT["SHA-256 Hash Chain\nin Cloudflare D1"]
```

### 4-Tier Zero-Crash Edge Inference
Every persisted turn records the exact `engine_used` and measured `latency_ms`:
1. **Optional Multi-Provider BYOK (Session-Only):** Judges or teams may optionally paste an API key for **Google Gemini**, **OpenAI**, **Anthropic Claude**, or **OpenRouter** (`sessionStorage` only; transmitted solely via `POST /api/events/:id/stream` headers—never stored in D1, never logged, never exported in `/audit`).
2. **Tier 1a Primary (Server Default):** `gemini-4-hydrogen` (`thinking_level: "low"`, strict JSON Schema `response_format`, `store: false`, `AbortController` timeout).
3. **Tier 1b Fast Triage & Burst:** `gemini-3.5-flash-lite` (`thinking_level: "minimal"`).
4. **Tier 2 Edge GPU Fallback:** Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`).
5. **Tier 3 Safe-Mode:** Schema-validated deterministic retention engine so the War Room never crashes under rate limits.

---

## Visual Walkthrough

### Policy Governor Veto & Auto-Repair
![Governor Policy Veto and Auto-Repaired Offer](./docs/media/03-policy-veto-autorepair.png)

### 2-Layer Prompt-Injection Quarantine Diff
![Prompt-Injection Quarantine Raw vs Sanitized Payload Diff](./docs/media/02-prompt-injection-quarantine.png)

### Live Shareable Customer Resolution Portal (`/rescue/:token`)
![Live Customer Rescue Portal](./docs/media/04-rescue-micro-page.png)

### Custom Live Input, CRM Directory & Webmaster Edge Console
| Custom Live Event Ingestion | Customer Account Directory | Webhooks & Webmaster Diagnostics |
| :---: | :---: | :---: |
| ![Custom Live Event Drawer](./docs/media/05-custom-live-ingestion.png) | ![Customer Account Directory](./docs/media/06-customers-crm-platform.png) | ![Webhooks & Webmaster Console](./docs/media/07-webhooks-webmaster-console.png) |

---

## Quick Test via `curl`

Send a live webhook directly to production and watch it appear automatically in the War Room Account Queue within 5 seconds:

```bash
curl -X POST "https://churnguard-twin.pages.dev/api/webhook" \
  -H "Content-Type: application/json" \
  -d '{
    "company": "Helios Biotech",
    "customer_name": "Dr. Claire Mercer",
    "mrr": 4750,
    "trigger_type": "support_escalation",
    "mode": "autopilot",
    "message": "Our overnight compliance export timed out twice before tomorrow'\''s audit. Generic coupons won'\''t fix this — assign an engineer today or we cancel."
  }'
```

---

## Local Development & Deployment

### Prerequisites
- Node.js 20+ and npm
- Cloudflare account (`npx wrangler login`)
- Optional: Google Gemini API key (`GEMINI_API_KEY`) for Tier-1 Gemini 4 inference (falls back cleanly to Workers AI / Safe-Mode if omitted)

### 1. Install & Configure Secrets
```bash
npm install
cp .dev.vars.example .dev.vars
# Add your GEMINI_API_KEY inside .dev.vars (gitignored)
```

### 2. Apply Cloudflare D1 Migrations Locally & Start Dev Server
```bash
npm run db:migrate:local
npm run dev
```

### 3. Typecheck, Build & Deploy to Production
```bash
npm run typecheck
npm run build
npm run db:migrate:remote
npx wrangler secret put GEMINI_API_KEY
npm run deploy
```

### Webmaster & SEO Endpoints
- `GET /robots.txt` — Search & crawler policy
- `GET /sitemap.xml` — Canonical XML sitemap
- `GET /manifest.webmanifest` — PWA web application manifest
- `GET /llms.txt` — Machine-readable summary for AI crawlers
- `GET /api/health` — Live edge health & security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`)

---

## Repository Layout
- `worker/` — Hono API routes (`index.ts`), Cloudflare D1 queries (`db.ts`), 4-tier LLM router (`llm.ts`), 2-layer injection Governor (`governor.ts`), and adversarial orchestrator (`orchestrator.ts`)
- `functions/api/[[path]].ts` — Cloudflare Pages Function zero-hop Service Binding to the `churnguard-twin` Worker
- `shared/` — Zod schemas & domain contracts (`types.ts`), deterministic policy & unit-economics engine (`policy.ts`), Web Crypto SHA-256 hash chain (`hash.ts`), benchmark scenarios (`scenarios.ts`), and seeded reference showcase (`showcase.ts`)
- `src/` — React 19 + Tailwind CSS v4 Porcelain Governance UI (`App.tsx`, `components/PlatformViews.tsx`, `DebateTimeline.tsx`, `RiskTrajectoryChart.tsx`, `SimulateDrawer.tsx`, `PolicyDrawer.tsx`, `ByokModal.tsx`, `RescuePortalPage.tsx`)
- `migrations/0001_init.sql` — Ordered Cloudflare D1 relational schema + seed accounts
- `public/` — Webmaster & SEO assets (`robots.txt`, `sitemap.xml`, `manifest.webmanifest`, `llms.txt`, `_headers`)

---

## Credits & Disclosures

In accordance with Zyrelyx Global AI Hackathon rules, ChurnGuard Twin explicitly credits the following models, cloud services, frameworks, and tools used during development:
- **AI Models:** Google Gemini API (`gemini-4-hydrogen` primary reasoning, `gemini-3.5-flash-lite` fast triage & semantic security) and Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` Tier-2 edge fallback). Optional user-supplied BYOK routing supports OpenAI, Anthropic, and OpenRouter REST APIs.
- **Cloud Infrastructure:** Cloudflare Pages, Cloudflare Workers, Cloudflare D1, Cloudflare Service Bindings, and `@cloudflare/vite-plugin`.
- **Frameworks & Libraries:** [Hono](https://hono.dev/), [React 19](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vite.dev/), [Tailwind CSS v4](https://tailwindcss.com/), [Zod](https://zod.dev/), and [Lucide React](https://lucide.dev/).
- **UI Design System:** Redesigned using **Google Stitch** ("Porcelain Governance" light editorial B2B SaaS design language) with Plus Jakarta Sans, Inter, and JetBrains Mono typography.
- **License:** Released under the [MIT License](./LICENSE).
