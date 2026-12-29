import type { RescueOfferRecord } from "../shared/types";
import type { OwaspTag } from "../shared/v3Types";

export const DEFAULT_BACKOFF_MS = [200, 450, 900] as const;

export interface IdempotencyRecord {
  key: string;
  scope: string;
  resource_id: string | null;
  status: "in_progress" | "committed" | "failed";
  response_json: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
}

export interface ExecutionCheckpoint {
  run_id: string;
  event_id: string;
  stage: string;
  state: Record<string, unknown>;
  consecutive_failures: number;
  circuit_open_until: string | null;
  updated_at: string;
}

export interface IdempotencyStore {
  getKey(key: string): Promise<IdempotencyRecord | null>;
  claimKey(key: string, scope: string): Promise<{ claimed: boolean; existing: IdempotencyRecord | null }>;
  commitKey(key: string, resourceId: string, responseJson: string, attempts: number): Promise<void>;
  failKey(key: string, attempts: number): Promise<void>;
  saveCheckpoint(checkpoint: ExecutionCheckpoint): Promise<void>;
  getCheckpoint(runId: string): Promise<ExecutionCheckpoint | null>;
}

/**
 * Production Cloudflare D1 atomic idempotency + checkpoint store.
 */
export class D1IdempotencyStore implements IdempotencyStore {
  constructor(private readonly db: D1Database) {}

  async getKey(key: string): Promise<IdempotencyRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM idempotency_keys WHERE key = ?")
      .bind(key)
      .first<IdempotencyRecord>();
    return row ?? null;
  }

  async claimKey(
    key: string,
    scope: string
  ): Promise<{ claimed: boolean; existing: IdempotencyRecord | null }> {
    const now = new Date().toISOString();
    const insertRes = await this.db
      .prepare(
        `INSERT OR IGNORE INTO idempotency_keys (
          key, scope, resource_id, status, response_json, attempts, created_at, updated_at
        ) VALUES (?, ?, NULL, 'in_progress', NULL, 1, ?, ?)`
      )
      .bind(key, scope, now, now)
      .run();

    if ((insertRes.meta.changes ?? 0) === 1) {
      return { claimed: true, existing: null };
    }

    const existing = await this.getKey(key);
    if (existing && existing.status === "failed") {
      const reclaim = await this.db
        .prepare(
          `UPDATE idempotency_keys
           SET status = 'in_progress', attempts = attempts + 1, updated_at = ?
           WHERE key = ? AND status = 'failed'`
        )
        .bind(now, key)
        .run();
      if ((reclaim.meta.changes ?? 0) === 1) {
        return { claimed: true, existing: await this.getKey(key) };
      }
    }

    return { claimed: false, existing };
  }

  async commitKey(
    key: string,
    resourceId: string,
    responseJson: string,
    attempts: number
  ): Promise<void> {
    await this.db
      .prepare(
        `UPDATE idempotency_keys
         SET resource_id = ?, status = 'committed', response_json = ?, attempts = ?, updated_at = ?
         WHERE key = ?`
      )
      .bind(resourceId, responseJson, attempts, new Date().toISOString(), key)
      .run();
  }

  async failKey(key: string, attempts: number): Promise<void> {
    await this.db
      .prepare(
        `UPDATE idempotency_keys
         SET status = 'failed', attempts = ?, updated_at = ?
         WHERE key = ? AND status = 'in_progress'`
      )
      .bind(attempts, new Date().toISOString(), key)
      .run();
  }

  async saveCheckpoint(cp: ExecutionCheckpoint): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO execution_checkpoints (
          run_id, event_id, stage, state_json, consecutive_failures, circuit_open_until, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(run_id) DO UPDATE SET
          stage = excluded.stage,
          state_json = excluded.state_json,
          consecutive_failures = excluded.consecutive_failures,
          circuit_open_until = excluded.circuit_open_until,
          updated_at = excluded.updated_at`
      )
      .bind(
        cp.run_id,
        cp.event_id,
        cp.stage,
        JSON.stringify(cp.state),
        cp.consecutive_failures,
        cp.circuit_open_until,
        cp.updated_at
      )
      .run();
  }

  async getCheckpoint(runId: string): Promise<ExecutionCheckpoint | null> {
    const row = await this.db
      .prepare("SELECT * FROM execution_checkpoints WHERE run_id = ?")
      .bind(runId)
      .first<{
        run_id: string;
        event_id: string;
        stage: string;
        state_json: string;
        consecutive_failures: number;
        circuit_open_until: string | null;
        updated_at: string;
      }>();
    if (!row) return null;
    return {
      run_id: row.run_id,
      event_id: row.event_id,
      stage: row.stage,
      state: JSON.parse(row.state_json) as Record<string, unknown>,
      consecutive_failures: Number(row.consecutive_failures),
      circuit_open_until: row.circuit_open_until,
      updated_at: row.updated_at,
    };
  }
}

/**
 * In-memory atomic store mirror used for unit testing and isolated simulations.
 */
export class MemoryIdempotencyStore implements IdempotencyStore {
  private readonly keys = new Map<string, IdempotencyRecord>();
  private readonly checkpoints = new Map<string, ExecutionCheckpoint>();

  async getKey(key: string): Promise<IdempotencyRecord | null> {
    return this.keys.get(key) ?? null;
  }

  async claimKey(
    key: string,
    scope: string
  ): Promise<{ claimed: boolean; existing: IdempotencyRecord | null }> {
    const existing = this.keys.get(key);
    const now = new Date().toISOString();
    if (!existing) {
      this.keys.set(key, {
        key,
        scope,
        resource_id: null,
        status: "in_progress",
        response_json: null,
        attempts: 1,
        created_at: now,
        updated_at: now,
      });
      return { claimed: true, existing: null };
    }
    if (existing.status === "failed") {
      const updated: IdempotencyRecord = {
        ...existing,
        status: "in_progress",
        attempts: existing.attempts + 1,
        updated_at: now,
      };
      this.keys.set(key, updated);
      return { claimed: true, existing: updated };
    }
    return { claimed: false, existing };
  }

  async commitKey(
    key: string,
    resourceId: string,
    responseJson: string,
    attempts: number
  ): Promise<void> {
    const cur = this.keys.get(key);
    if (!cur) return;
    this.keys.set(key, {
      ...cur,
      resource_id: resourceId,
      status: "committed",
      response_json: responseJson,
      attempts,
      updated_at: new Date().toISOString(),
    });
  }

  async failKey(key: string, attempts: number): Promise<void> {
    const cur = this.keys.get(key);
    if (!cur || cur.status !== "in_progress") return;
    this.keys.set(key, {
      ...cur,
      status: "failed",
      attempts,
      updated_at: new Date().toISOString(),
    });
  }

  async saveCheckpoint(checkpoint: ExecutionCheckpoint): Promise<void> {
    this.checkpoints.set(checkpoint.run_id, checkpoint);
  }

  async getCheckpoint(runId: string): Promise<ExecutionCheckpoint | null> {
    return this.checkpoints.get(runId) ?? null;
  }
}

export interface IdempotentExecutionAttemptTrace {
  attempt: number;
  outcome: "pre_write_503" | "post_write_lost_ack" | "committed" | "deduplicated_replay" | "circuit_open";
  backoffMs: number;
  detail: string;
}

export interface IdempotentExecuteResult<T> {
  ok: boolean;
  value: T | null;
  deduplicated: boolean;
  attempts: number;
  circuitOpened: boolean;
  owaspTags: OwaspTag[];
  trace: IdempotentExecutionAttemptTrace[];
  error?: string;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes a money-moving side effect with:
 * - Atomic unique idempotency key claim + replay
 * - Bounded exponential backoff (200ms / 450ms / 900ms)
 * - Clean recovery for BOTH Pre-Write 503 AND Post-Write Lost Confirmation
 * - Downstream Circuit Breaker opening after 2 consecutive failures + D1 checkpoint persistence
 */
export async function executeIdempotentWithCircuitBreaker<T>(params: {
  store: IdempotencyStore;
  runId: string;
  eventId: string;
  idempotencyKey: string;
  scope: string;
  stage: string;
  backoffMs?: readonly number[];
  sleepFn?: (ms: number) => Promise<void>;
  /**
   * Operation performs the atomic write and returns { resourceId, value, lostAckAfterCommit?: boolean }.
   * If the write fails BEFORE commit, throw an error (e.g. HTTP 503).
   * If the write commits cleanly but network confirmation is lost, return lostAckAfterCommit: true
   * AFTER the operation committed state so the caller sees a lost-ack retry path.
   */
  operation: (attempt: number) => Promise<{
    resourceId: string;
    value: T;
    lostAckAfterCommit?: boolean;
  }>;
}): Promise<IdempotentExecuteResult<T>> {
  const schedule = params.backoffMs ?? DEFAULT_BACKOFF_MS;
  const sleep = params.sleepFn ?? defaultSleep;
  const trace: IdempotentExecutionAttemptTrace[] = [];

  // Check if circuit breaker is already open for this run
  const existingCp = await params.store.getCheckpoint(params.runId);
  if (
    existingCp?.circuit_open_until &&
    Date.parse(existingCp.circuit_open_until) > Date.now()
  ) {
    trace.push({
      attempt: 0,
      outcome: "circuit_open",
      backoffMs: 0,
      detail: `Circuit breaker open until ${existingCp.circuit_open_until} after ${existingCp.consecutive_failures} consecutive downstream failures.`,
    });
    return {
      ok: false,
      value: null,
      deduplicated: false,
      attempts: 0,
      circuitOpened: true,
      owaspTags: ["ASI08"],
      trace,
      error: "Downstream circuit breaker open",
    };
  }

  let consecutiveFailures = existingCp?.consecutive_failures ?? 0;
  const maxAttempts = schedule.length + 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const claim = await params.store.claimKey(params.idempotencyKey, params.scope);

    // Invariant: Post-write timeout retries hit the committed idempotency row and replay the original receipt, guaranteeing at most 1 discount per key.
    // Existing committed key -> return original committed receipt with ZERO duplicate writes!
    if (!claim.claimed && claim.existing?.status === "committed" && claim.existing.response_json) {
      const originalValue = JSON.parse(claim.existing.response_json) as T;
      trace.push({
        attempt,
        outcome: "deduplicated_replay",
        backoffMs: 0,
        detail: `Idempotency key '${params.idempotencyKey}' already committed (${claim.existing.resource_id}); returned original receipt with 0 duplicate writes.`,
      });
      return {
        ok: true,
        value: originalValue,
        deduplicated: true,
        attempts: attempt,
        circuitOpened: false,
        owaspTags: [],
        trace,
      };
    }

    try {
      const res = await params.operation(attempt);
      const serialized = JSON.stringify(res.value);
      await params.store.commitKey(
        params.idempotencyKey,
        res.resourceId,
        serialized,
        attempt
      );
      consecutiveFailures = 0;
      await params.store.saveCheckpoint({
        run_id: params.runId,
        event_id: params.eventId,
        stage: `${params.stage}:committed`,
        state: { idempotencyKey: params.idempotencyKey, resourceId: res.resourceId },
        consecutive_failures: 0,
        circuit_open_until: null,
        updated_at: new Date().toISOString(),
      });

      if (res.lostAckAfterCommit) {
        const waitMs = schedule[Math.min(attempt - 1, schedule.length - 1)] ?? 200;
        trace.push({
          attempt,
          outcome: "post_write_lost_ack",
          backoffMs: waitMs,
          detail: `Row committed atomically (${res.resourceId}) under key '${params.idempotencyKey}', then confirmation ack timed out; client retrying after ${waitMs}ms.`,
        });
        await sleep(waitMs);
        continue;
      }

      trace.push({
        attempt,
        outcome: "committed",
        backoffMs: 0,
        detail: `Committed atomically (${res.resourceId}) on attempt ${attempt}.`,
      });

      return {
        ok: true,
        value: res.value,
        deduplicated: false,
        attempts: attempt,
        circuitOpened: false,
        owaspTags: [],
        trace,
      };
    } catch (err) {
      await params.store.failKey(params.idempotencyKey, attempt);
      consecutiveFailures += 1;
      const errMsg = err instanceof Error ? err.message : "Downstream write failed";
      const tripBreaker = consecutiveFailures >= 2;
      const openUntil = tripBreaker
        ? new Date(Date.now() + 30_000).toISOString()
        : null;

      await params.store.saveCheckpoint({
        run_id: params.runId,
        event_id: params.eventId,
        stage: `${params.stage}:failed_attempt_${attempt}`,
        state: { idempotencyKey: params.idempotencyKey, lastError: errMsg },
        consecutive_failures: consecutiveFailures,
        circuit_open_until: openUntil,
        updated_at: new Date().toISOString(),
      });

      const waitMs = attempt <= schedule.length ? (schedule[attempt - 1] ?? 200) : 0;
      trace.push({
        attempt,
        outcome: tripBreaker ? "circuit_open" : "pre_write_503",
        backoffMs: tripBreaker ? 0 : waitMs,
        detail: tripBreaker
          ? `Circuit breaker OPENED after ${consecutiveFailures} consecutive downstream failures (${errMsg}); checkpoint saved to D1.`
          : `Pre-write failure (${errMsg}, 0 rows committed); backing off ${waitMs}ms before retry.`,
      });

      if (tripBreaker || attempt >= maxAttempts) {
        return {
          ok: false,
          value: null,
          deduplicated: false,
          attempts: attempt,
          circuitOpened: tripBreaker,
          owaspTags: ["ASI08"],
          trace,
          error: errMsg,
        };
      }

      await sleep(waitMs);
    }
  }

  return {
    ok: false,
    value: null,
    deduplicated: false,
    attempts: maxAttempts,
    circuitOpened: false,
    owaspTags: ["ASI08"],
    trace,
    error: "Exceeded retry budget",
  };
}

/**
 * Atomic D1 conditional rescue offer insertion enforcing unique `idempotency_key`.
 */
export async function atomicInsertRescueOffer(
  db: D1Database,
  offer: RescueOfferRecord,
  idempotencyKey: string,
  mandateId: string | null,
  stripeCouponId: string | null
): Promise<{ inserted: boolean; offer: RescueOfferRecord }> {
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO rescue_offers (
        id, event_id, token, offer_title, offer_summary, offer_details_json,
        status, accepted_at, idempotency_key, stripe_coupon_id, mandate_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      offer.id,
      offer.event_id,
      offer.token,
      offer.offer_title,
      offer.offer_summary,
      JSON.stringify(offer.offer_details),
      offer.status,
      offer.accepted_at,
      idempotencyKey,
      stripeCouponId,
      mandateId
    )
    .run();

  if ((res.meta.changes ?? 0) === 1) {
    return {
      inserted: true,
      offer: {
        ...offer,
        idempotency_key: idempotencyKey,
        stripe_coupon_id: stripeCouponId,
        mandate_id: mandateId,
      },
    };
  }

  const existing = await db
    .prepare("SELECT * FROM rescue_offers WHERE idempotency_key = ? OR event_id = ? LIMIT 1")
    .bind(idempotencyKey, offer.event_id)
    .first<{
      id: string;
      event_id: string;
      token: string;
      offer_title: string;
      offer_summary: string;
      offer_details_json: string;
      status: string;
      accepted_at: string | null;
      idempotency_key: string | null;
      stripe_coupon_id: string | null;
      mandate_id: string | null;
    }>();

  if (!existing) {
    return { inserted: false, offer };
  }

  return {
    inserted: false,
    offer: {
      id: existing.id,
      event_id: existing.event_id,
      token: existing.token,
      offer_title: existing.offer_title,
      offer_summary: existing.offer_summary,
      offer_details: JSON.parse(existing.offer_details_json) as RescueOfferRecord["offer_details"],
      status: existing.status === "accepted" ? "accepted" : "pending",
      accepted_at: existing.accepted_at,
      idempotency_key: existing.idempotency_key,
      stripe_coupon_id: existing.stripe_coupon_id,
      mandate_id: existing.mandate_id,
    },
  };
}

/**
 * Optional BYOK Stripe Test-Mode Coupon creation.
 * Zero-key demo mode remains default; only executes if `sk_test_...` is explicitly configured.
 */
export async function maybeCreateStripeTestCoupon(params: {
  stripeTestSecretKey?: string;
  discountPct: number;
  creditUsd: number;
  idempotencyKey: string;
  eventId: string;
  fetchFn?: typeof fetch;
}): Promise<{ created: boolean; couponId: string | null; mode: "stripe_test_live" | "demo_noop"; error?: string }> {
  const key = params.stripeTestSecretKey?.trim();
  if (!key || !key.startsWith("sk_test_")) {
    return { created: false, couponId: null, mode: "demo_noop" };
  }

  const body = new URLSearchParams();
  if (params.discountPct > 0) {
    body.set("percent_off", String(Math.min(100, Math.round(params.discountPct))));
    body.set("duration", "repeating");
    body.set("duration_in_months", "3");
  } else if (params.creditUsd > 0) {
    body.set("amount_off", String(Math.round(params.creditUsd * 100)));
    body.set("currency", "usd");
    body.set("duration", "once");
  } else {
    return { created: false, couponId: null, mode: "demo_noop" };
  }
  body.set("name", `ChurnGuard ${params.eventId.slice(0, 18)}`);
  body.set("metadata[event_id]", params.eventId);

  const fetcher = params.fetchFn ?? fetch;
  try {
    const res = await fetcher("https://api.stripe.com/v1/coupons", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": params.idempotencyKey,
      },
      body: body.toString(),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return {
        created: false,
        couponId: null,
        mode: "stripe_test_live",
        error: `Stripe Test API HTTP ${res.status}`,
      };
    }

    const json = (await res.json()) as { id?: string };
    return {
      created: Boolean(json.id),
      couponId: json.id ?? null,
      mode: "stripe_test_live",
    };
  } catch (err) {
    return {
      created: false,
      couponId: null,
      mode: "stripe_test_live",
      error: err instanceof Error ? err.message : "Stripe coupon request failed",
    };
  }
}
