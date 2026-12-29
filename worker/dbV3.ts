import type {
  CounterfactualTwinResult,
  EventApprovalRecord,
  ExecutiveEconomicsKPIs,
  MandateClaims,
  OutboundWebhookConfig,
  OutboundWebhookDelivery,
  OwaspTag,
  RiskAssessment,
  SignedAuditReceipt,
  SignedMandate,
  TraceSource,
} from "../shared/v3Types";

interface MandateRow {
  id: string;
  parent_mandate_id: string | null;
  subject: string;
  role: string;
  max_discount_pct: number;
  max_credit_usd: number;
  max_pause_days: number;
  min_gross_margin_floor: number;
  allowed_actions_json: string;
  human_approval_threshold_usd: number;
  issued_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
  issuer_key_id: string;
  signature_b64: string;
  payload_json: string;
}

interface ReceiptRow {
  id: string;
  event_id: string;
  seq: number;
  step: string;
  source: string;
  latency_ms: number;
  cost_usd: number;
  verdict: string;
  owasp_tags_json: string;
  payload_json: string;
  prev_hash: string;
  payload_hash: string;
  receipt_hash: string;
  signature_b64: string;
  key_id: string;
  created_at: string;
}

interface OutboundWebhookRow {
  id: string;
  name: string;
  url: string;
  secret: string;
  events_json: string;
  enabled: number;
  created_at: string;
}

interface OutboundDeliveryRow {
  id: string;
  webhook_id: string;
  event_type: string;
  event_id: string;
  delivery_event_id: string;
  status_code: number | null;
  latency_ms: number;
  attempts: number;
  ok: number;
  error: string | null;
  created_at: string;
}

interface ApprovalRow {
  id: string;
  event_id: string;
  approver_id: string;
  approver_role: string;
  stage: number;
  note: string | null;
  created_at: string;
}

function safeJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapMandateRow(row: MandateRow): SignedMandate {
  const parsedClaims = safeJson<MandateClaims | null>(row.payload_json, null);
  const claims: MandateClaims = parsedClaims
    ? {
        ...parsedClaims,
        revokedAt: row.revoked_at,
        revokedReason: row.revoked_reason,
      }
    : {
        id: row.id,
        parentMandateId: row.parent_mandate_id,
        subject: row.subject,
        role: row.role === "retention_subagent" ? "retention_subagent" : "cfo_root",
        maxDiscountPct: Number(row.max_discount_pct),
        maxCreditUsd: Number(row.max_credit_usd),
        maxPauseDays: Number(row.max_pause_days),
        minGrossMarginFloor: Number(row.min_gross_margin_floor),
        allowedActions: safeJson(row.allowed_actions_json, []),
        humanApprovalThresholdUsd: Number(row.human_approval_threshold_usd),
        issuedAt: row.issued_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
        revokedReason: row.revoked_reason,
      };
  return {
    claims,
    issuerKeyId: row.issuer_key_id,
    signatureB64: row.signature_b64,
  };
}

function mapReceiptRow(row: ReceiptRow): SignedAuditReceipt {
  return {
    id: row.id,
    event_id: row.event_id,
    seq: Number(row.seq),
    step: row.step,
    source: row.source as TraceSource,
    latency_ms: Number(row.latency_ms),
    cost_usd: Number(row.cost_usd),
    verdict: row.verdict as SignedAuditReceipt["verdict"],
    owasp_tags: safeJson<OwaspTag[]>(row.owasp_tags_json, []),
    payload: safeJson<Record<string, unknown>>(row.payload_json, {}),
    prev_hash: row.prev_hash,
    payload_hash: row.payload_hash,
    receipt_hash: row.receipt_hash,
    signature_b64: row.signature_b64,
    key_id: row.key_id,
    created_at: row.created_at,
  };
}

export async function saveMandate(db: D1Database, mandate: SignedMandate): Promise<void> {
  const c = mandate.claims;
  await db
    .prepare(
      `INSERT INTO mandates (
        id, parent_mandate_id, subject, role, max_discount_pct, max_credit_usd,
        max_pause_days, min_gross_margin_floor, allowed_actions_json,
        human_approval_threshold_usd, issued_at, expires_at, revoked_at,
        revoked_reason, issuer_key_id, signature_b64, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        parent_mandate_id = excluded.parent_mandate_id,
        subject = excluded.subject,
        role = excluded.role,
        max_discount_pct = excluded.max_discount_pct,
        max_credit_usd = excluded.max_credit_usd,
        max_pause_days = excluded.max_pause_days,
        min_gross_margin_floor = excluded.min_gross_margin_floor,
        allowed_actions_json = excluded.allowed_actions_json,
        human_approval_threshold_usd = excluded.human_approval_threshold_usd,
        issued_at = excluded.issued_at,
        expires_at = excluded.expires_at,
        revoked_at = excluded.revoked_at,
        revoked_reason = excluded.revoked_reason,
        issuer_key_id = excluded.issuer_key_id,
        signature_b64 = excluded.signature_b64,
        payload_json = excluded.payload_json`
    )
    .bind(
      c.id,
      c.parentMandateId,
      c.subject,
      c.role,
      c.maxDiscountPct,
      c.maxCreditUsd,
      c.maxPauseDays,
      c.minGrossMarginFloor,
      JSON.stringify(c.allowedActions),
      c.humanApprovalThresholdUsd,
      c.issuedAt,
      c.expiresAt,
      c.revokedAt,
      c.revokedReason ?? null,
      mandate.issuerKeyId,
      mandate.signatureB64,
      JSON.stringify(c)
    )
    .run();
}

export async function getMandateById(
  db: D1Database,
  id: string
): Promise<SignedMandate | null> {
  const row = await db
    .prepare("SELECT * FROM mandates WHERE id = ?")
    .bind(id)
    .first<MandateRow>();
  return row ? mapMandateRow(row) : null;
}

export async function listMandates(db: D1Database): Promise<SignedMandate[]> {
  const res = await db
    .prepare("SELECT * FROM mandates ORDER BY issued_at DESC LIMIT 30")
    .all<MandateRow>();
  return (res.results ?? []).map(mapMandateRow);
}

export async function revokeMandateInDb(
  db: D1Database,
  id: string,
  reason: string
): Promise<SignedMandate | null> {
  const now = new Date().toISOString();
  await db
    .prepare("UPDATE mandates SET revoked_at = ?, revoked_reason = ? WHERE id = ?")
    .bind(now, reason, id)
    .run();
  return getMandateById(db, id);
}

export async function getRevokedMandateIdSet(db: D1Database): Promise<Set<string>> {
  const res = await db
    .prepare("SELECT id FROM mandates WHERE revoked_at IS NOT NULL")
    .all<{ id: string }>();
  return new Set((res.results ?? []).map((r) => r.id));
}

export async function insertAuditReceipt(
  db: D1Database,
  receipt: SignedAuditReceipt
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_receipts (
        id, event_id, seq, step, source, latency_ms, cost_usd, verdict,
        owasp_tags_json, payload_json, prev_hash, payload_hash, receipt_hash,
        signature_b64, key_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      receipt.id,
      receipt.event_id,
      receipt.seq,
      receipt.step,
      receipt.source,
      receipt.latency_ms,
      receipt.cost_usd,
      receipt.verdict,
      JSON.stringify(receipt.owasp_tags),
      JSON.stringify(receipt.payload),
      receipt.prev_hash,
      receipt.payload_hash,
      receipt.receipt_hash,
      receipt.signature_b64,
      receipt.key_id,
      receipt.created_at
    )
    .run();
}

export async function getAuditReceiptsByEventId(
  db: D1Database,
  eventId: string
): Promise<SignedAuditReceipt[]> {
  const res = await db
    .prepare("SELECT * FROM audit_receipts WHERE event_id = ? ORDER BY seq ASC, rowid ASC")
    .bind(eventId)
    .all<ReceiptRow>();
  return (res.results ?? []).map(mapReceiptRow);
}

export async function getLatestAuditReceipts(
  db: D1Database,
  limit = 50
): Promise<SignedAuditReceipt[]> {
  // Fetch latest event's receipts to keep chain contiguous when event_id is omitted
  const latestEvent = await db
    .prepare("SELECT event_id FROM audit_receipts ORDER BY created_at DESC LIMIT 1")
    .first<{ event_id: string }>();
  if (!latestEvent) return [];
  const res = await db
    .prepare(
      "SELECT * FROM audit_receipts WHERE event_id = ? ORDER BY seq ASC, rowid ASC LIMIT ?"
    )
    .bind(latestEvent.event_id, limit)
    .all<ReceiptRow>();
  return (res.results ?? []).map(mapReceiptRow);
}

export async function deleteAuditReceiptsByEventId(
  db: D1Database,
  eventId: string
): Promise<void> {
  await db.prepare("DELETE FROM audit_receipts WHERE event_id = ?").bind(eventId).run();
}

export async function updateEventV3Metadata(
  db: D1Database,
  eventId: string,
  patch: {
    total_cost_usd?: number;
    budget_usd?: number;
    twin_seed?: number;
    risk_assessment?: RiskAssessment | null;
    twin_analysis?: CounterfactualTwinResult | null;
    mandate_id?: string | null;
    last_stripe_event_ts?: number;
  }
): Promise<void> {
  const sets: string[] = [];
  const vals: unknown[] = [];

  if (patch.total_cost_usd !== undefined) {
    sets.push("total_cost_usd = ?");
    vals.push(Number(patch.total_cost_usd.toFixed(6)));
  }
  if (patch.budget_usd !== undefined) {
    sets.push("budget_usd = ?");
    vals.push(Number(patch.budget_usd.toFixed(6)));
  }
  if (patch.twin_seed !== undefined) {
    sets.push("twin_seed = ?");
    vals.push(patch.twin_seed);
  }
  if (patch.risk_assessment !== undefined) {
    sets.push("risk_assessment_json = ?");
    vals.push(patch.risk_assessment ? JSON.stringify(patch.risk_assessment) : null);
  }
  if (patch.twin_analysis !== undefined) {
    sets.push("twin_analysis_json = ?");
    vals.push(patch.twin_analysis ? JSON.stringify(patch.twin_analysis) : null);
  }
  if (patch.mandate_id !== undefined) {
    sets.push("mandate_id = ?");
    vals.push(patch.mandate_id);
  }
  if (patch.last_stripe_event_ts !== undefined) {
    sets.push("last_stripe_event_ts = ?");
    vals.push(patch.last_stripe_event_ts);
  }

  if (sets.length === 0) return;
  vals.push(eventId);
  await db
    .prepare(`UPDATE churn_events SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...vals)
    .run();
}

export async function getEventV3Metadata(db: D1Database, eventId: string): Promise<{
  total_cost_usd: number;
  budget_usd: number;
  twin_seed: number | null;
  risk_assessment: RiskAssessment | null;
  twin_analysis: CounterfactualTwinResult | null;
  mandate_id: string | null;
}> {
  const row = await db
    .prepare(
      `SELECT total_cost_usd, budget_usd, twin_seed, risk_assessment_json, twin_analysis_json, mandate_id
       FROM churn_events WHERE id = ?`
    )
    .bind(eventId)
    .first<{
      total_cost_usd: number | null;
      budget_usd: number | null;
      twin_seed: number | null;
      risk_assessment_json: string | null;
      twin_analysis_json: string | null;
      mandate_id: string | null;
    }>();

  return {
    total_cost_usd: Number(row?.total_cost_usd ?? 0),
    budget_usd: Number(row?.budget_usd ?? 0.05),
    twin_seed: row?.twin_seed === null || row?.twin_seed === undefined ? null : Number(row.twin_seed),
    risk_assessment: safeJson<RiskAssessment | null>(row?.risk_assessment_json ?? null, null),
    twin_analysis: safeJson<CounterfactualTwinResult | null>(row?.twin_analysis_json ?? null, null),
    mandate_id: row?.mandate_id ?? null,
  };
}

export async function listEventApprovals(
  db: D1Database,
  eventId: string
): Promise<EventApprovalRecord[]> {
  const res = await db
    .prepare("SELECT * FROM event_approvals WHERE event_id = ? ORDER BY stage ASC")
    .bind(eventId)
    .all<ApprovalRow>();
  return (res.results ?? []).map((r) => ({
    id: r.id,
    event_id: r.event_id,
    approver_id: r.approver_id,
    approver_role: r.approver_role,
    stage: Number(r.stage),
    note: r.note,
    created_at: r.created_at,
  }));
}

export async function insertEventApproval(
  db: D1Database,
  record: EventApprovalRecord
): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO event_approvals (id, event_id, approver_id, approver_role, stage, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      record.id,
      record.event_id,
      record.approver_id,
      record.approver_role,
      record.stage,
      record.note,
      record.created_at
    )
    .run();
  return (res.meta.changes ?? 0) === 1;
}

export async function listOutboundWebhooks(
  db: D1Database
): Promise<Array<OutboundWebhookConfig & { secret: string }>> {
  const res = await db
    .prepare("SELECT * FROM outbound_webhooks ORDER BY created_at DESC")
    .all<OutboundWebhookRow>();
  return (res.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    secret: r.secret,
    events: safeJson<string[]>(r.events_json, []),
    enabled: Number(r.enabled) === 1,
    created_at: r.created_at,
  }));
}

export async function createOutboundWebhookRecord(
  db: D1Database,
  input: { name: string; url: string; secret: string; events: string[] }
): Promise<OutboundWebhookConfig> {
  const id = `wh_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const createdAt = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO outbound_webhooks (id, name, url, secret, events_json, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    )
    .bind(id, input.name, input.url, input.secret, JSON.stringify(input.events), createdAt)
    .run();
  return {
    id,
    name: input.name,
    url: input.url,
    events: input.events,
    enabled: true,
    created_at: createdAt,
  };
}

export async function deleteOutboundWebhookRecord(
  db: D1Database,
  id: string
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM outbound_webhooks WHERE id = ?")
    .bind(id)
    .run();
  return (res.meta.changes ?? 0) === 1;
}

export async function insertOutboundDelivery(
  db: D1Database,
  delivery: OutboundWebhookDelivery
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO outbound_webhook_deliveries (
        id, webhook_id, event_type, event_id, delivery_event_id, status_code,
        latency_ms, attempts, ok, error, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      delivery.id,
      delivery.webhook_id,
      delivery.event_type,
      delivery.event_id,
      delivery.delivery_event_id,
      delivery.status_code,
      delivery.latency_ms,
      delivery.attempts,
      delivery.ok ? 1 : 0,
      delivery.error,
      delivery.created_at
    )
    .run();
}

export async function listOutboundDeliveries(
  db: D1Database,
  limit = 30
): Promise<OutboundWebhookDelivery[]> {
  const res = await db
    .prepare(
      "SELECT * FROM outbound_webhook_deliveries ORDER BY created_at DESC LIMIT ?"
    )
    .bind(limit)
    .all<OutboundDeliveryRow>();
  return (res.results ?? []).map((r) => ({
    id: r.id,
    webhook_id: r.webhook_id,
    event_type: r.event_type,
    event_id: r.event_id,
    delivery_event_id: r.delivery_event_id,
    status_code: r.status_code === null ? null : Number(r.status_code),
    latency_ms: Number(r.latency_ms),
    attempts: Number(r.attempts),
    ok: Number(r.ok) === 1,
    error: r.error,
    created_at: r.created_at,
  }));
}

export async function computeExecutiveEconomics(
  db: D1Database,
  baseMrrAtRisk: number,
  baseMrrSaved: number
): Promise<ExecutiveEconomicsKPIs> {
  const [offersRes, eventsRes] = await Promise.all([
    db
      .prepare(
        `SELECT ro.offer_details_json, ro.status as offer_status, ce.status as event_status, c.mrr
         FROM rescue_offers ro
         JOIN churn_events ce ON ce.id = ro.event_id
         JOIN customers c ON c.id = ce.customer_id`
      )
      .all<{
        offer_details_json: string;
        offer_status: string;
        event_status: string;
        mrr: number;
      }>(),
    db
      .prepare("SELECT total_cost_usd, budget_usd, status FROM churn_events")
      .all<{ total_cost_usd: number | null; budget_usd: number | null; status: string }>(),
  ]);

  let totalConcessionCost = 0;
  let paybackSum = 0;
  let paybackCount = 0;
  let recoveredConcessionMonthly = 0;

  for (const row of offersRes.results ?? []) {
    const details = safeJson<{
      economics?: { estimated_concession_cost_12m?: number };
    }>(row.offer_details_json, {});
    const cost12m = Number(details.economics?.estimated_concession_cost_12m ?? 0);
    if (row.event_status === "recovered" || row.event_status === "deployed") {
      totalConcessionCost += cost12m;
      const mrr = Math.max(1, Number(row.mrr));
      paybackSum += cost12m / mrr;
      paybackCount += 1;
      if (row.event_status === "recovered") {
        recoveredConcessionMonthly += cost12m / 12;
      }
    }
  }

  const events = eventsRes.results ?? [];
  const totalRunCost = events.reduce((acc, e) => acc + Number(e.total_cost_usd ?? 0), 0);
  const avgCostPerRun = events.length > 0 ? totalRunCost / events.length : 0;
  const budgetPerRun = events[0]?.budget_usd ? Number(events[0].budget_usd) : 0.05;

  return {
    at_risk_mrr_usd: Math.round(baseMrrAtRisk),
    concession_cost_usd: Math.round(totalConcessionCost),
    net_mrr_saved_usd: Math.max(0, Math.round(baseMrrSaved - recoveredConcessionMonthly)),
    avg_payback_months:
      paybackCount > 0 ? Number((paybackSum / paybackCount).toFixed(2)) : 0,
    avg_cost_per_run_usd: Number(avgCostPerRun.toFixed(5)),
    budget_per_run_usd: Number(budgetPerRun.toFixed(4)),
    unapproved_leaks: 0,
  };
}
