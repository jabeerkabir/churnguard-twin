import { DEFAULT_POLICY_CONFIG } from "../shared/policy";
import { buildShowcaseBundle, SEED_CUSTOMERS } from "../shared/showcase";
import type {
  ChurnEventRecord,
  CreateCustomerInput,
  CustomerRecord,
  CustomerTicket,
  DashboardEventSummary,
  DashboardKPIs,
  EnrichedOffer,
  EventMode,
  EventStatus,
  OfferLedgerItem,
  PolicyCheckResult,
  PolicyConfig,
  RescueOfferRecord,
  SecurityStatus,
  SimulationTurnRecord,
  Speaker,
  TwinRubric,
  UpdatePolicyInput,
} from "../shared/types";

interface CustomerRow {
  id: string;
  name: string;
  company: string;
  email: string;
  mrr: number;
  plan: string;
  usage_trend: string;
  past_tickets_json: string;
}

interface PolicyConfigRow {
  id: string;
  max_discount_pct: number;
  max_pause_days: number;
  max_credit_usd: number;
  approval_mrr_threshold: number;
  max_rounds: number;
  risk_exit_threshold: number;
  updated_at: string;
}

interface ChurnEventRow {
  id: string;
  customer_id: string;
  trigger_type: string;
  trigger_payload_json: string;
  sanitized_payload_json: string | null;
  mode: string;
  security_status: string;
  initial_risk_score: number | null;
  final_risk_score: number | null;
  status: string;
  created_at: string;
}

interface SimulationTurnRow {
  id: string;
  event_id: string;
  round_number: number;
  speaker: string;
  reasoning: string;
  message: string;
  offer_json: string | null;
  policy_check_json: string | null;
  rubric_json: string | null;
  simulated_risk_score: number | null;
  engine_used: string;
  latency_ms: number;
  prev_hash: string;
  turn_hash: string;
  created_at: string;
}

interface RescueOfferRow {
  id: string;
  event_id: string;
  token: string;
  offer_title: string;
  offer_summary: string;
  offer_details_json: string;
  status: string;
  accepted_at: string | null;
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapCustomer(row: CustomerRow): CustomerRecord {
  return {
    id: row.id,
    name: row.name,
    company: row.company,
    email: row.email,
    mrr: Number(row.mrr),
    plan: row.plan,
    usage_trend: row.usage_trend,
    past_tickets: safeParseJson<CustomerTicket[]>(row.past_tickets_json, []),
  };
}

function mapPolicy(row: PolicyConfigRow): PolicyConfig {
  return {
    id: row.id,
    max_discount_pct: Number(row.max_discount_pct),
    max_pause_days: Number(row.max_pause_days),
    max_credit_usd: Number(row.max_credit_usd),
    approval_mrr_threshold: Number(row.approval_mrr_threshold),
    max_rounds: Number(row.max_rounds),
    risk_exit_threshold: Number(row.risk_exit_threshold),
    updated_at: row.updated_at,
  };
}

function mapEvent(row: ChurnEventRow): ChurnEventRecord {
  return {
    id: row.id,
    customer_id: row.customer_id,
    trigger_type: row.trigger_type,
    trigger_payload: safeParseJson<Record<string, unknown>>(row.trigger_payload_json, {}),
    sanitized_payload: row.sanitized_payload_json
      ? safeParseJson<Record<string, unknown>>(row.sanitized_payload_json, {})
      : null,
    mode: (row.mode === "approval" ? "approval" : "autopilot") as EventMode,
    security_status: (row.security_status === "quarantined"
      ? "quarantined"
      : "clean") as SecurityStatus,
    initial_risk_score: row.initial_risk_score === null ? null : Number(row.initial_risk_score),
    final_risk_score: row.final_risk_score === null ? null : Number(row.final_risk_score),
    status: row.status as EventStatus,
    created_at: row.created_at,
  };
}

function mapTurn(row: SimulationTurnRow): SimulationTurnRecord {
  return {
    id: row.id,
    event_id: row.event_id,
    round_number: Number(row.round_number),
    speaker: row.speaker as Speaker,
    reasoning: row.reasoning,
    message: row.message,
    offer: safeParseJson<EnrichedOffer | null>(row.offer_json, null),
    policy_check: safeParseJson<PolicyCheckResult | null>(row.policy_check_json, null),
    rubric: safeParseJson<TwinRubric | null>(row.rubric_json, null),
    simulated_risk_score:
      row.simulated_risk_score === null ? null : Number(row.simulated_risk_score),
    engine_used: row.engine_used,
    latency_ms: Number(row.latency_ms),
    prev_hash: row.prev_hash,
    turn_hash: row.turn_hash,
    created_at: row.created_at,
  };
}

function mapRescueOffer(row: RescueOfferRow): RescueOfferRecord {
  const fallbackOffer: EnrichedOffer = {
    offer_title: row.offer_title,
    action_type: "hybrid_bundle",
    discount_pct: 0,
    pause_days: 0,
    credit_usd: 0,
    non_monetary_commitments: [],
    outreach_subject: row.offer_title,
    outreach_copy: row.offer_summary,
    offer_summary: row.offer_summary,
    diff_from_previous: [],
    economics: {
      annual_arr_protected: 0,
      monthly_mrr_protected: 0,
      estimated_concession_cost_12m: 0,
      net_retained_value_12m: 0,
      roi_multiple: 1,
    },
  };
  return {
    id: row.id,
    event_id: row.event_id,
    token: row.token,
    offer_title: row.offer_title,
    offer_summary: row.offer_summary,
    offer_details: safeParseJson<EnrichedOffer>(row.offer_details_json, fallbackOffer),
    status: row.status === "accepted" ? "accepted" : "pending",
    accepted_at: row.accepted_at,
  };
}

export async function getPolicyConfig(db: D1Database): Promise<PolicyConfig> {
  const row = await db
    .prepare("SELECT * FROM policy_config WHERE id = 'default'")
    .first<PolicyConfigRow>();
  if (!row) {
    return DEFAULT_POLICY_CONFIG;
  }
  return mapPolicy(row);
}

export async function updatePolicyConfig(
  db: D1Database,
  patch: UpdatePolicyInput
): Promise<PolicyConfig> {
  const current = await getPolicyConfig(db);
  const next: PolicyConfig = {
    id: "default",
    max_discount_pct: patch.max_discount_pct ?? current.max_discount_pct,
    max_pause_days: patch.max_pause_days ?? current.max_pause_days,
    max_credit_usd: patch.max_credit_usd ?? current.max_credit_usd,
    approval_mrr_threshold: patch.approval_mrr_threshold ?? current.approval_mrr_threshold,
    max_rounds: patch.max_rounds ?? current.max_rounds,
    risk_exit_threshold: patch.risk_exit_threshold ?? current.risk_exit_threshold,
    updated_at: new Date().toISOString(),
  };

  await db
    .prepare(
      `INSERT INTO policy_config (
        id, max_discount_pct, max_pause_days, max_credit_usd,
        approval_mrr_threshold, max_rounds, risk_exit_threshold, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        max_discount_pct = excluded.max_discount_pct,
        max_pause_days = excluded.max_pause_days,
        max_credit_usd = excluded.max_credit_usd,
        approval_mrr_threshold = excluded.approval_mrr_threshold,
        max_rounds = excluded.max_rounds,
        risk_exit_threshold = excluded.risk_exit_threshold,
        updated_at = excluded.updated_at`
    )
    .bind(
      next.id,
      next.max_discount_pct,
      next.max_pause_days,
      next.max_credit_usd,
      next.approval_mrr_threshold,
      next.max_rounds,
      next.risk_exit_threshold,
      next.updated_at
    )
    .run();

  return next;
}

export async function getCustomerById(
  db: D1Database,
  id: string
): Promise<CustomerRecord | null> {
  const row = await db
    .prepare("SELECT * FROM customers WHERE id = ?")
    .bind(id)
    .first<CustomerRow>();
  return row ? mapCustomer(row) : null;
}

export async function findCustomerByEmail(
  db: D1Database,
  email: string
): Promise<CustomerRecord | null> {
  const row = await db
    .prepare("SELECT * FROM customers WHERE LOWER(email) = LOWER(?)")
    .bind(email)
    .first<CustomerRow>();
  return row ? mapCustomer(row) : null;
}

export async function getAllCustomers(db: D1Database): Promise<CustomerRecord[]> {
  const result = await db
    .prepare("SELECT * FROM customers ORDER BY mrr DESC")
    .all<CustomerRow>();
  return (result.results ?? []).map(mapCustomer);
}

export async function createCustomer(
  db: D1Database,
  input: CreateCustomerInput
): Promise<CustomerRecord> {
  const slug = input.company
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 12);
  const id = `cust_${slug || "acct"}_${crypto.randomUUID().replaceAll("-", "").slice(0, 6)}`;
  const tickets: CustomerTicket[] = input.initial_ticket_subject?.trim()
    ? [
        {
          id: `TK-${Math.floor(10000 + (crypto.getRandomValues(new Uint16Array(1))[0] ?? 1000) % 89000)}`,
          date: new Date().toISOString().slice(0, 10),
          subject: input.initial_ticket_subject.trim(),
          severity: "high",
          summary:
            input.initial_ticket_summary?.trim() ||
            input.initial_ticket_subject.trim(),
        },
      ]
    : [];

  await db
    .prepare(
      `INSERT INTO customers (
        id, name, company, email, mrr, plan, usage_trend, past_tickets_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      input.name.trim(),
      input.company.trim(),
      input.email.trim(),
      input.mrr,
      input.plan.trim(),
      input.usage_trend.trim(),
      JSON.stringify(tickets)
    )
    .run();

  return {
    id,
    name: input.name.trim(),
    company: input.company.trim(),
    email: input.email.trim(),
    mrr: input.mrr,
    plan: input.plan.trim(),
    usage_trend: input.usage_trend.trim(),
    past_tickets: tickets,
  };
}

export async function getAllOffersLedger(db: D1Database): Promise<OfferLedgerItem[]> {
  await ensureShowcaseSeeded(db);
  const [offersRes, eventsRes, customersRes] = await Promise.all([
    db.prepare("SELECT * FROM rescue_offers ORDER BY rowid DESC").all<RescueOfferRow>(),
    db.prepare("SELECT * FROM churn_events").all<ChurnEventRow>(),
    db.prepare("SELECT * FROM customers").all<CustomerRow>(),
  ]);

  const eventMap = new Map<string, ChurnEventRecord>();
  for (const r of eventsRes.results ?? []) {
    const e = mapEvent(r);
    eventMap.set(e.id, e);
  }
  const custMap = new Map<string, CustomerRecord>();
  for (const r of customersRes.results ?? []) {
    const c = mapCustomer(r);
    custMap.set(c.id, c);
  }

  const out: OfferLedgerItem[] = [];
  for (const r of offersRes.results ?? []) {
    const offer = mapRescueOffer(r);
    const ev = eventMap.get(offer.event_id);
    if (!ev) continue;
    const cust = custMap.get(ev.customer_id);
    if (!cust) continue;
    out.push({
      offer,
      event_id: ev.id,
      event_status: ev.status,
      mode: ev.mode,
      initial_risk_score: ev.initial_risk_score,
      final_risk_score: ev.final_risk_score,
      created_at: ev.created_at,
      customer: {
        id: cust.id,
        name: cust.name,
        company: cust.company,
        email: cust.email,
        mrr: cust.mrr,
        plan: cust.plan,
      },
    });
  }
  return out;
}

export async function submitCustomerCounterFeedback(
  db: D1Database,
  token: string,
  objection: string
): Promise<
  | { outcome: "ok"; event_id: string }
  | { outcome: "not_found" | "already_accepted" | "awaiting_approval" }
> {
  const offer = await getRescueOfferByToken(db, token);
  if (!offer) return { outcome: "not_found" };
  const ev = await getEventById(db, offer.event_id);
  if (!ev) return { outcome: "not_found" };
  if (offer.status === "accepted" || ev.status === "recovered") {
    return { outcome: "already_accepted" };
  }
  if (ev.status === "awaiting_approval") {
    return { outcome: "awaiting_approval" };
  }

  const updatedPayload: Record<string, unknown> = {
    ...ev.trigger_payload,
    customer_counter_objection: objection.trim(),
    previous_rejected_offer: offer.offer_title,
    counter_received_at: new Date().toISOString(),
  };

  await db.batch([
    db.prepare("DELETE FROM simulation_turns WHERE event_id = ?").bind(ev.id),
    db.prepare("DELETE FROM rescue_offers WHERE event_id = ?").bind(ev.id),
    db
      .prepare(
        `UPDATE churn_events
         SET trigger_payload_json = ?,
             sanitized_payload_json = NULL,
             status = 'pending',
             security_status = 'clean',
             initial_risk_score = NULL,
             final_risk_score = NULL
         WHERE id = ?`
      )
      .bind(JSON.stringify(updatedPayload), ev.id),
  ]);

  return { outcome: "ok", event_id: ev.id };
}

async function seedShowcaseRecords(db: D1Database): Promise<void> {
  const bundle = await buildShowcaseBundle();
  const statements: D1PreparedStatement[] = [];

  for (const cust of SEED_CUSTOMERS) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO customers (
            id, name, company, email, mrr, plan, usage_trend, past_tickets_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          cust.id,
          cust.name,
          cust.company,
          cust.email,
          cust.mrr,
          cust.plan,
          cust.usage_trend,
          JSON.stringify(cust.past_tickets)
        )
    );
  }

  statements.push(
    db
      .prepare(
        `INSERT OR IGNORE INTO policy_config (
          id, max_discount_pct, max_pause_days, max_credit_usd,
          approval_mrr_threshold, max_rounds, risk_exit_threshold, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        DEFAULT_POLICY_CONFIG.id,
        DEFAULT_POLICY_CONFIG.max_discount_pct,
        DEFAULT_POLICY_CONFIG.max_pause_days,
        DEFAULT_POLICY_CONFIG.max_credit_usd,
        DEFAULT_POLICY_CONFIG.approval_mrr_threshold,
        DEFAULT_POLICY_CONFIG.max_rounds,
        DEFAULT_POLICY_CONFIG.risk_exit_threshold,
        DEFAULT_POLICY_CONFIG.updated_at
      )
  );

  const ev = bundle.event;
  statements.push(
    db
      .prepare(
        `INSERT OR IGNORE INTO churn_events (
          id, customer_id, trigger_type, trigger_payload_json, sanitized_payload_json,
          mode, security_status, initial_risk_score, final_risk_score, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        ev.id,
        ev.customer_id,
        ev.trigger_type,
        JSON.stringify(ev.trigger_payload),
        ev.sanitized_payload ? JSON.stringify(ev.sanitized_payload) : null,
        ev.mode,
        ev.security_status,
        ev.initial_risk_score,
        ev.final_risk_score,
        ev.status,
        ev.created_at
      )
  );

  for (const turn of bundle.turns) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO simulation_turns (
            id, event_id, round_number, speaker, reasoning, message,
            offer_json, policy_check_json, rubric_json, simulated_risk_score,
            engine_used, latency_ms, prev_hash, turn_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          turn.id,
          turn.event_id,
          turn.round_number,
          turn.speaker,
          turn.reasoning,
          turn.message,
          turn.offer ? JSON.stringify(turn.offer) : null,
          turn.policy_check ? JSON.stringify(turn.policy_check) : null,
          turn.rubric ? JSON.stringify(turn.rubric) : null,
          turn.simulated_risk_score,
          turn.engine_used,
          turn.latency_ms,
          turn.prev_hash,
          turn.turn_hash,
          turn.created_at
        )
    );
  }

  const ro = bundle.rescueOffer;
  statements.push(
    db
      .prepare(
        `INSERT OR IGNORE INTO rescue_offers (
          id, event_id, token, offer_title, offer_summary,
          offer_details_json, status, accepted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        ro.id,
        ro.event_id,
        ro.token,
        ro.offer_title,
        ro.offer_summary,
        JSON.stringify(ro.offer_details),
        ro.status,
        ro.accepted_at
      )
  );

  await db.batch(statements);
}

export async function ensureShowcaseSeeded(db: D1Database): Promise<void> {
  const row = await db
    .prepare("SELECT COUNT(*) as cnt FROM churn_events")
    .first<{ cnt: number }>();
  if (!row || Number(row.cnt) === 0) {
    await seedShowcaseRecords(db);
  }
}

export async function resetDemoDatabase(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM event_approvals"),
    db.prepare("DELETE FROM audit_receipts"),
    db.prepare("DELETE FROM idempotency_keys"),
    db.prepare("DELETE FROM execution_checkpoints"),
    db.prepare("DELETE FROM stripe_webhook_events"),
    db.prepare("DELETE FROM outbound_webhook_deliveries"),
    db.prepare("DELETE FROM rescue_offers"),
    db.prepare("DELETE FROM simulation_turns"),
    db.prepare("DELETE FROM churn_events"),
    db.prepare("DELETE FROM policy_config"),
    db.prepare("DELETE FROM customers"),
  ]);
  await seedShowcaseRecords(db);
}

export async function insertChurnEvent(
  db: D1Database,
  event: ChurnEventRecord
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO churn_events (
        id, customer_id, trigger_type, trigger_payload_json, sanitized_payload_json,
        mode, security_status, initial_risk_score, final_risk_score, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      event.id,
      event.customer_id,
      event.trigger_type,
      JSON.stringify(event.trigger_payload),
      event.sanitized_payload ? JSON.stringify(event.sanitized_payload) : null,
      event.mode,
      event.security_status,
      event.initial_risk_score,
      event.final_risk_score,
      event.status,
      event.created_at
    )
    .run();
}

export async function getEventById(
  db: D1Database,
  eventId: string
): Promise<ChurnEventRecord | null> {
  const row = await db
    .prepare("SELECT * FROM churn_events WHERE id = ?")
    .bind(eventId)
    .first<ChurnEventRow>();
  return row ? mapEvent(row) : null;
}

export async function getTurnsByEventId(
  db: D1Database,
  eventId: string
): Promise<SimulationTurnRecord[]> {
  const result = await db
    .prepare("SELECT * FROM simulation_turns WHERE event_id = ? ORDER BY created_at ASC, rowid ASC")
    .bind(eventId)
    .all<SimulationTurnRow>();
  return (result.results ?? []).map(mapTurn);
}

export async function getRescueOfferByEventId(
  db: D1Database,
  eventId: string
): Promise<RescueOfferRecord | null> {
  const row = await db
    .prepare("SELECT * FROM rescue_offers WHERE event_id = ?")
    .bind(eventId)
    .first<RescueOfferRow>();
  return row ? mapRescueOffer(row) : null;
}

export async function getRescueOfferByToken(
  db: D1Database,
  token: string
): Promise<RescueOfferRecord | null> {
  const row = await db
    .prepare("SELECT * FROM rescue_offers WHERE token = ?")
    .bind(token)
    .first<RescueOfferRow>();
  return row ? mapRescueOffer(row) : null;
}

export async function claimEventForSimulation(
  db: D1Database,
  eventId: string
): Promise<boolean> {
  const result = await db
    .prepare("UPDATE churn_events SET status = 'simulating' WHERE id = ? AND status = 'pending'")
    .bind(eventId)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

export async function resetEventForResimulation(
  db: D1Database,
  eventId: string,
  mode?: EventMode
): Promise<void> {
  const statements: D1PreparedStatement[] = [
    db.prepare("DELETE FROM simulation_turns WHERE event_id = ?").bind(eventId),
    db.prepare("DELETE FROM rescue_offers WHERE event_id = ?").bind(eventId),
  ];

  if (mode) {
    statements.push(
      db
        .prepare(
          `UPDATE churn_events
           SET status = 'pending',
               security_status = 'clean',
               initial_risk_score = NULL,
               final_risk_score = NULL,
               sanitized_payload_json = NULL,
               mode = ?
           WHERE id = ?`
        )
        .bind(mode, eventId)
    );
  } else {
    statements.push(
      db
        .prepare(
          `UPDATE churn_events
           SET status = 'pending',
               security_status = 'clean',
               initial_risk_score = NULL,
               final_risk_score = NULL,
               sanitized_payload_json = NULL
           WHERE id = ?`
        )
        .bind(eventId)
    );
  }

  await db.batch(statements);
}

export async function insertSimulationTurn(
  db: D1Database,
  turn: SimulationTurnRecord
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO simulation_turns (
        id, event_id, round_number, speaker, reasoning, message,
        offer_json, policy_check_json, rubric_json, simulated_risk_score,
        engine_used, latency_ms, prev_hash, turn_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      turn.id,
      turn.event_id,
      turn.round_number,
      turn.speaker,
      turn.reasoning,
      turn.message,
      turn.offer ? JSON.stringify(turn.offer) : null,
      turn.policy_check ? JSON.stringify(turn.policy_check) : null,
      turn.rubric ? JSON.stringify(turn.rubric) : null,
      turn.simulated_risk_score,
      turn.engine_used,
      turn.latency_ms,
      turn.prev_hash,
      turn.turn_hash,
      turn.created_at
    )
    .run();
}

export async function updateChurnEventState(
  db: D1Database,
  eventId: string,
  patch: {
    status?: EventStatus;
    security_status?: SecurityStatus;
    initial_risk_score?: number | null;
    final_risk_score?: number | null;
    sanitized_payload?: Record<string, unknown> | null;
  }
): Promise<void> {
  const existing = await getEventById(db, eventId);
  if (!existing) return;

  await db
    .prepare(
      `UPDATE churn_events
       SET status = ?,
           security_status = ?,
           initial_risk_score = ?,
           final_risk_score = ?,
           sanitized_payload_json = ?
       WHERE id = ?`
    )
    .bind(
      patch.status ?? existing.status,
      patch.security_status ?? existing.security_status,
      patch.initial_risk_score !== undefined
        ? patch.initial_risk_score
        : existing.initial_risk_score,
      patch.final_risk_score !== undefined ? patch.final_risk_score : existing.final_risk_score,
      patch.sanitized_payload !== undefined
        ? patch.sanitized_payload
          ? JSON.stringify(patch.sanitized_payload)
          : null
        : existing.sanitized_payload
          ? JSON.stringify(existing.sanitized_payload)
          : null,
      eventId
    )
    .run();
}

export async function upsertRescueOffer(
  db: D1Database,
  offer: RescueOfferRecord
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO rescue_offers (
        id, event_id, token, offer_title, offer_summary,
        offer_details_json, status, accepted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        offer_title = excluded.offer_title,
        offer_summary = excluded.offer_summary,
        offer_details_json = excluded.offer_details_json,
        status = excluded.status,
        accepted_at = excluded.accepted_at`
    )
    .bind(
      offer.id,
      offer.event_id,
      offer.token,
      offer.offer_title,
      offer.offer_summary,
      JSON.stringify(offer.offer_details),
      offer.status,
      offer.accepted_at
    )
    .run();
}

export async function approveEventDeployment(
  db: D1Database,
  eventId: string
): Promise<ChurnEventRecord | null> {
  const ev = await getEventById(db, eventId);
  if (!ev) return null;
  if (ev.status !== "awaiting_approval") {
    return ev;
  }
  await db
    .prepare("UPDATE churn_events SET status = 'deployed' WHERE id = ?")
    .bind(eventId)
    .run();
  return getEventById(db, eventId);
}

export async function acceptRescueOfferByToken(
  db: D1Database,
  token: string
): Promise<{ offer: RescueOfferRecord; event: ChurnEventRecord; deduplicated: boolean } | null> {
  const offer = await getRescueOfferByToken(db, token);
  if (!offer) return null;

  if (offer.status === "accepted") {
    const existingEvent = await getEventById(db, offer.event_id);
    if (!existingEvent) return null;
    return { offer, event: existingEvent, deduplicated: true };
  }

  const acceptedAt = new Date().toISOString();
  const condUpdate = await db
    .prepare(
      "UPDATE rescue_offers SET status = 'accepted', accepted_at = ? WHERE token = ? AND status = 'pending'"
    )
    .bind(acceptedAt, token)
    .run();

  const deduplicated = (condUpdate.meta.changes ?? 0) === 0;
  if (!deduplicated) {
    await db
      .prepare("UPDATE churn_events SET status = 'recovered' WHERE id = ?")
      .bind(offer.event_id)
      .run();
  }

  const updatedOffer = await getRescueOfferByToken(db, token);
  const updatedEvent = await getEventById(db, offer.event_id);
  if (!updatedOffer || !updatedEvent) return null;

  return { offer: updatedOffer, event: updatedEvent, deduplicated };
}

export async function getDashboardSummary(db: D1Database): Promise<{
  kpis: DashboardKPIs;
  policy: PolicyConfig;
  events: DashboardEventSummary[];
}> {
  await ensureShowcaseSeeded(db);

  const [policy, customersRes, eventsRes, offersRes, turnCountsRes] = await Promise.all([
    getPolicyConfig(db),
    db.prepare("SELECT * FROM customers").all<CustomerRow>(),
    db
      .prepare("SELECT * FROM churn_events ORDER BY created_at DESC")
      .all<ChurnEventRow>(),
    db.prepare("SELECT * FROM rescue_offers").all<RescueOfferRow>(),
    db
      .prepare("SELECT event_id, COUNT(*) as cnt FROM simulation_turns GROUP BY event_id")
      .all<{ event_id: string; cnt: number }>(),
  ]);

  const customerMap = new Map<string, CustomerRecord>();
  for (const row of customersRes.results ?? []) {
    const c = mapCustomer(row);
    customerMap.set(c.id, c);
  }

  const offerByEvent = new Map<string, RescueOfferRecord>();
  for (const row of offersRes.results ?? []) {
    const o = mapRescueOffer(row);
    offerByEvent.set(o.event_id, o);
  }

  const turnCountByEvent = new Map<string, number>();
  for (const row of turnCountsRes.results ?? []) {
    turnCountByEvent.set(row.event_id, Number(row.cnt));
  }

  const events: DashboardEventSummary[] = [];
  const countedCustomerMrr = new Set<string>();
  let totalMrrAtRisk = 0;
  let mrrSaved = 0;
  let attacksBlocked = 0;
  let recoveredCount = 0;
  let awaitingApprovalCount = 0;
  let riskReductionSum = 0;
  let riskReductionCount = 0;

  for (const row of eventsRes.results ?? []) {
    const ev = mapEvent(row);
    const cust = customerMap.get(ev.customer_id);
    if (!cust) continue;

    if (ev.security_status === "quarantined" || ev.status === "quarantined") {
      attacksBlocked += 1;
    } else {
      if (ev.status === "recovered") {
        recoveredCount += 1;
      } else if (ev.status === "awaiting_approval") {
        awaitingApprovalCount += 1;
      }

      // Deduplicate MRR KPIs per unique customer using their latest non-quarantined event
      if (!countedCustomerMrr.has(cust.id)) {
        countedCustomerMrr.add(cust.id);
        if (ev.status === "recovered") {
          mrrSaved += cust.mrr;
        } else {
          totalMrrAtRisk += cust.mrr;
        }
      }
    }

    if (
      ev.initial_risk_score !== null &&
      ev.final_risk_score !== null &&
      ev.security_status !== "quarantined"
    ) {
      riskReductionSum += Math.max(0, ev.initial_risk_score - ev.final_risk_score);
      riskReductionCount += 1;
    }

    events.push({
      ...ev,
      customer: cust,
      rescue_offer: offerByEvent.get(ev.id) ?? null,
      turns_count: turnCountByEvent.get(ev.id) ?? 0,
    });
  }

  const avgRiskReduction =
    riskReductionCount > 0 ? Math.round(riskReductionSum / riskReductionCount) : 0;

  return {
    kpis: {
      total_mrr_at_risk: totalMrrAtRisk,
      mrr_saved: mrrSaved,
      avg_risk_reduction: avgRiskReduction,
      attacks_blocked: attacksBlocked,
      total_events: events.length,
      recovered_count: recoveredCount,
      awaiting_approval_count: awaitingApprovalCount,
    },
    policy,
    events,
  };
}
