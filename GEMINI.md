# ChurnGuard Twin — Workspace Engineering Rules (`GEMINI.md`)

These rules are mandatory for every file and phase in this repository.

## 1. Strict 100% Cloudflare Architecture
- **Runtime & Static Hosting:** Single-deploy Cloudflare Workers with Static Assets via `@cloudflare/vite-plugin` (`not_found_handling: "single-page-application"`, `run_worker_first: ["/api/*"]`).
- **Backend API:** Hono (`hono`) inside `worker/index.ts`.
- **Database:** Cloudflare D1 (`DB` binding) with ordered SQL migrations in `migrations/`.
- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS + `lucide-react`.
- **Forbidden Dependencies:** NO Supabase, NO LangChain, NO Express, NO local SQLite packages, NO Node-only filesystem APIs inside `worker/`.
- **Binding Types:** Keep `worker-configuration.d.ts` in sync via `npx wrangler types`. Never duplicate `Env` bindings manually.
- **Observability:** Keep `observability.enabled: true` and `observability.traces.enabled: true` in `wrangler.jsonc`. Emit structured JSON logs only (`console.log(JSON.stringify({...}))`), and never log user secrets or API keys.

## 2. Strict TypeScript & Data Contracts
- `strict: true` everywhere (`tsconfig.app.json` and `tsconfig.worker.json`). Zero `any` casts and zero `@ts-ignore`.
- Shared request/response/domain contracts live in `shared/` and are validated at runtime with Zod on every webhook payload and every LLM output.
- Use Web Crypto (`crypto.randomUUID()`, `crypto.subtle.digest('SHA-256')`) — never `Math.random()` for tokens, IDs, or hashes.

## 3. Multi-Agent, Gemini 4 & Governance Invariants
- **Primary Model:** `gemini-4-hydrogen` via native `fetch()` with structured JSON schema output (`response_format`), `store: false`, and `generation_config.thinking_level: "low"` (or `"medium"` max) so each turn returns quickly within the 12s `AbortController` timeout. Never use deprecated `gemini-2.5-*`, `gemini-2.0-*`, or `gemini-1.5-*` models.
- **3-Tier Zero-Crash Inference:**
  1. Primary: Google Gemini (`gemini-4-hydrogen`) using optional BYOK header `X-User-Gemini-Key` if provided, otherwise server `env.GEMINI_API_KEY`.
  2. Tier-2 Fallback: Cloudflare Workers AI (`env.AI`).
  3. Tier-3 Fallback: Schema-validated deterministic retention engine.
  - Every `simulation_turns` record MUST record which inference engine executed (`engine_used`).
- **Closed-Loop Governance:**
  - Layer 1 (Deterministic) + Layer 2 (Semantic) prompt-injection defense runs FIRST before triage/negotiation; detected attacks quarantine the event immediately.
  - Deterministic Output Policy Gate validates every Strategist offer against active `policy_config` caps (`max_discount_pct`, `max_pause_days`, `max_credit_usd`). Policy violations trigger a visible `POLICY_VETO` and **max 1 auto-repair retry per round**.
  - Hostile Customer Twin outputs a 4-dimension rubric; `simulated_risk_score` is computed deterministically in code (`100 - sum(subscores)`), never trusted blindly from raw LLM output.
  - Hard negotiation budget: max 3 rounds; early exit when `simulated_risk_score <= 25`.
- **Tamper-Evident Audit Chain:** Every persisted `simulation_turns` row stores `prev_hash` and `turn_hash` computed via SHA-256 over canonical turn fields and verified in `/api/events/:id/audit`.

## 4. Secrets & BYOK Security
- Local secrets live ONLY in `.dev.vars` (gitignored). `.dev.vars.example` contains placeholders only.
- Production secrets are uploaded via `npx wrangler secret put GEMINI_API_KEY`.
- Optional BYOK keys live ONLY in browser `sessionStorage` and are sent solely via `POST /api/events/:id/stream` header `X-User-Gemini-Key` (never query strings, never `EventSource`, never stored in D1, never logged, never included in `/audit` exports).

## 5. Mandatory Verification Gate
After EVERY phase:
1. Run `npm run typecheck` — must pass with 0 errors.
2. Run `npm run build` — must succeed cleanly for both client and Worker bundles.
3. Verify D1 migrations and live endpoints before advancing to the next phase.
