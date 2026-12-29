-- ChurnGuard Twin v3 ("Apex") -- Strictly Additive D1 Migration
-- Preserves all 0001_init.sql tables and data while adding cryptographic mandates,
-- signed receipts, atomic idempotency, checkpoints, Stripe dedup, and outbound webhooks.

-- 1. Ed25519 CFO Root & Attenuated Sub-Agent Mandates
CREATE TABLE IF NOT EXISTS mandates (
  id TEXT PRIMARY KEY,
  parent_mandate_id TEXT REFERENCES mandates(id),
  subject TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('cfo_root', 'retention_subagent')),
  max_discount_pct REAL NOT NULL,
  max_credit_usd REAL NOT NULL,
  max_pause_days INTEGER NOT NULL DEFAULT 14,
  min_gross_margin_floor REAL NOT NULL DEFAULT 0.60,
  allowed_actions_json TEXT NOT NULL,
  human_approval_threshold_usd REAL NOT NULL DEFAULT 400,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_reason TEXT,
  issuer_key_id TEXT NOT NULL,
  signature_b64 TEXT NOT NULL,
  payload_json TEXT NOT NULL
);

-- 2. Dual-Approval Escalation Records (ASI03 separation of approvers)
CREATE TABLE IF NOT EXISTS event_approvals (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES churn_events(id) ON DELETE CASCADE,
  approver_id TEXT NOT NULL,
  approver_role TEXT NOT NULL,
  stage INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(event_id, approver_id)
);

-- 3. Canonical Ed25519-Signed Hash-Chained Audit Receipts
CREATE TABLE IF NOT EXISTS audit_receipts (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  step TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('deterministic', 'fast_model', 'reasoning_model', 'fallback')),
  latency_ms INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  verdict TEXT NOT NULL,
  owasp_tags_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  receipt_hash TEXT NOT NULL,
  signature_b64 TEXT NOT NULL,
  key_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 4. Atomic Idempotency Keys (offer issuance, rescue accept, webhook dispatch)
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  resource_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'committed', 'failed')),
  response_json TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 5. Execution Checkpoints & Circuit Breaker State
CREATE TABLE IF NOT EXISTS execution_checkpoints (
  run_id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  state_json TEXT NOT NULL,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  circuit_open_until TEXT,
  updated_at TEXT NOT NULL
);

-- 6. Real Inbound Stripe Webhook Deduplication & Monotonic Timestamp Tracking
CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  stripe_created_ts INTEGER NOT NULL,
  customer_id TEXT,
  event_record_id TEXT,
  status TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processed_at TEXT NOT NULL
);

-- 7. SSRF-Safe Signed Outbound Webhooks & Delivery Logs
CREATE TABLE IF NOT EXISTS outbound_webhooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  events_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbound_webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES outbound_webhooks(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  event_id TEXT NOT NULL,
  delivery_event_id TEXT NOT NULL,
  status_code INTEGER,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 1,
  ok INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL
);

-- Additive columns on existing tables (all nullable or defaulted for 100% compatibility)
ALTER TABLE rescue_offers ADD COLUMN idempotency_key TEXT;
ALTER TABLE rescue_offers ADD COLUMN stripe_coupon_id TEXT;
ALTER TABLE rescue_offers ADD COLUMN mandate_id TEXT;

ALTER TABLE churn_events ADD COLUMN last_stripe_event_ts INTEGER;
ALTER TABLE churn_events ADD COLUMN total_cost_usd REAL NOT NULL DEFAULT 0;
ALTER TABLE churn_events ADD COLUMN budget_usd REAL NOT NULL DEFAULT 0.05;
ALTER TABLE churn_events ADD COLUMN twin_seed INTEGER;
ALTER TABLE churn_events ADD COLUMN risk_assessment_json TEXT;
ALTER TABLE churn_events ADD COLUMN twin_analysis_json TEXT;
ALTER TABLE churn_events ADD COLUMN mandate_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_rescue_offers_idempotency_key
  ON rescue_offers(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_receipts_event_seq
  ON audit_receipts(event_id, seq ASC);
CREATE INDEX IF NOT EXISTS idx_audit_receipts_created
  ON audit_receipts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stripe_events_customer_ts
  ON stripe_webhook_events(customer_id, stripe_created_ts DESC);
CREATE INDEX IF NOT EXISTS idx_outbound_deliveries_webhook
  ON outbound_webhook_deliveries(webhook_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_approvals_event
  ON event_approvals(event_id, stage ASC);
