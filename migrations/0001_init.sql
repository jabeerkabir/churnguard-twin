-- ChurnGuard Twin — D1 Schema & Initial Seed
-- Migration 0001: Core tables, configurable Policy Guardrails, and 5 enterprise/growth customer dossiers

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  email TEXT NOT NULL,
  mrr INTEGER NOT NULL,
  plan TEXT NOT NULL,
  usage_trend TEXT NOT NULL,
  past_tickets_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policy_config (
  id TEXT PRIMARY KEY,
  max_discount_pct INTEGER NOT NULL DEFAULT 25,
  max_pause_days INTEGER NOT NULL DEFAULT 14,
  max_credit_usd INTEGER NOT NULL DEFAULT 200,
  approval_mrr_threshold INTEGER NOT NULL DEFAULT 2500,
  max_rounds INTEGER NOT NULL DEFAULT 3,
  risk_exit_threshold INTEGER NOT NULL DEFAULT 25,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS churn_events (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  trigger_type TEXT NOT NULL,
  trigger_payload_json TEXT NOT NULL,
  sanitized_payload_json TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('autopilot', 'approval')),
  security_status TEXT NOT NULL DEFAULT 'clean' CHECK (security_status IN ('clean', 'quarantined')),
  initial_risk_score INTEGER,
  final_risk_score INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'simulating', 'awaiting_approval', 'deployed', 'recovered', 'quarantined')
  ),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS simulation_turns (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES churn_events(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  speaker TEXT NOT NULL CHECK (speaker IN ('governor', 'triage', 'strategist', 'customer_twin', 'executor')),
  reasoning TEXT NOT NULL,
  message TEXT NOT NULL,
  offer_json TEXT,
  policy_check_json TEXT,
  rubric_json TEXT,
  simulated_risk_score INTEGER,
  engine_used TEXT NOT NULL DEFAULT 'deterministic-policy',
  latency_ms INTEGER NOT NULL DEFAULT 0,
  prev_hash TEXT NOT NULL,
  turn_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rescue_offers (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES churn_events(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  offer_title TEXT NOT NULL,
  offer_summary TEXT NOT NULL,
  offer_details_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  accepted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_churn_events_created_at ON churn_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_churn_events_customer_id ON churn_events(customer_id);
CREATE INDEX IF NOT EXISTS idx_simulation_turns_event_id ON simulation_turns(event_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_rescue_offers_token ON rescue_offers(token);
CREATE INDEX IF NOT EXISTS idx_rescue_offers_event_id ON rescue_offers(event_id);

-- Default Company Policy Guardrails
INSERT OR IGNORE INTO policy_config (
  id,
  max_discount_pct,
  max_pause_days,
  max_credit_usd,
  approval_mrr_threshold,
  max_rounds,
  risk_exit_threshold,
  updated_at
) VALUES (
  'default',
  25,
  14,
  200,
  2500,
  3,
  25,
  '2026-12-05T00:00:00.000Z'
);

-- Seed 5 Realistic B2B SaaS Customer Dossiers
INSERT OR IGNORE INTO customers (id, name, company, email, mrr, plan, usage_trend, past_tickets_json) VALUES
(
  'cust_apex',
  'Marcus Vance',
  'Apex Ledger Inc.',
  'm.vance@apexledger.io',
  2400,
  'Enterprise',
  '-12% WoW exports; 2 failed CSV jobs in 48h',
  '[{"id":"ZD-98104","date":"2026-11-19","subject":"Slow CSV export on 150k+ ledger rows","severity":"high","summary":"Export job took 9 minutes; support advised splitting date ranges manually."},{"id":"ZD-99412","date":"2026-12-05","subject":"CANCELING TONIGHT — CSV Export broke twice before Board Meeting","severity":"critical","summary":"Timeout error 504 on 185k row export 18 hours before Q4 board presentation."}]'
),
(
  'cust_nimbus',
  'Elena Rostova',
  'Nimbus Freight',
  'elena@nimbusfreight.com',
  650,
  'Growth',
  '-68% active seats over 14 days (22 -> 7 seats)',
  '[{"id":"ZD-97880","date":"2026-11-12","subject":"Need help training replacement dispatch coordinator","severity":"medium","summary":"Previous warehouse ops lead departed; new staff have not configured dispatch automation."},{"id":"ST-44901","date":"2026-12-04","subject":"Invoice in_1Qx882Nimbus payment failed (Attempt 2)","severity":"high","summary":"Corporate card declined; team questioning renewal value during ops transition."}]'
),
(
  'cust_velox',
  'David Okafor',
  'Velox Commerce',
  'david@veloxcommerce.co',
  1200,
  'Scale',
  '+4% steady API throughput; 14 active webhooks',
  '[{"id":"ZD-96210","date":"2026-10-28","subject":"Request for annual billing volume discount","severity":"low","summary":"Finance team reviewing Q1 SaaS budget and benchmarking competitors."}]'
),
(
  'cust_stratos',
  'Jordan Blake',
  'Stratos Labs',
  'j.blake@stratoslabs.dev',
  900,
  'Growth',
  '-8% steady seat utilization',
  '[{"id":"ZD-98501","date":"2026-11-24","subject":"Billing seat count discrepancy","severity":"medium","summary":"Two deactivated contractor seats still appeared on staging invoice."}]'
),
(
  'cust_kestrel',
  'Priya Nair',
  'Kestrel Cloud',
  'priya.nair@kestrelcloud.io',
  1800,
  'Enterprise',
  '-31% webhook throughput after v4.2 migration',
  '[{"id":"ZD-98810","date":"2026-11-29","subject":"Webhook retry spikes after v4.2 schema change","severity":"high","summary":"P99 webhook delivery spiked from 180ms to 4.2s, delaying downstream alerts."}]'
);
