import {
  bytesToHex,
  constantTimeEqualHex,
  sha256CanonicalHex,
} from "../shared/canonical";
import type { ChurnEventRecord } from "../shared/types";
import {
  createCustomer,
  findCustomerByEmail,
  getCustomerById,
  insertChurnEvent,
} from "./db";
import { updateEventV3Metadata } from "./dbV3";
import { PiiTokenizerVault } from "./firewall";

export const STRIPE_REPLAY_TOLERANCE_SEC = 300;
export const DEMO_STRIPE_WEBHOOK_SECRET = "whsec_churnguard_demo_test_secret_v3";

export interface ParsedStripeSignature {
  timestamp: number;
  v1Signatures: string[];
}

export interface StripeVerificationResult {
  valid: boolean;
  timestamp: number | null;
  replayRejected: boolean;
  reason?: string;
}

export function parseStripeSignatureHeader(header: string | null): ParsedStripeSignature | null {
  if (!header) return null;
  const parts = header
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  let timestamp: number | null = null;
  const v1Signatures: string[] = [];

  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = part.slice(eqIdx + 1).trim();
    if (k === "t") {
      const parsed = Number.parseInt(v, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        timestamp = parsed;
      }
    } else if (k === "v1" && /^[0-9a-fA-F]{64}$/.test(v)) {
      v1Signatures.push(v.toLowerCase());
    }
  }

  if (timestamp === null || v1Signatures.length === 0) {
    return null;
  }

  return { timestamp, v1Signatures };
}

/**
 * Computes Stripe v1 HMAC-SHA256 signature strictly over raw request bytes:
 * HMAC_SHA256(secret, UTF8("${timestamp}.") || rawBodyBytes)
 */
export async function computeStripeSignatureV1(
  secret: string,
  timestampSec: number,
  rawBodyBytes: Uint8Array
): Promise<string> {
  const encoder = new TextEncoder();
  const prefix = encoder.encode(`${timestampSec}.`);
  const signedPayload = new Uint8Array(prefix.length + rawBodyBytes.length);
  signedPayload.set(prefix, 0);
  signedPayload.set(rawBodyBytes, prefix.length);

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, signedPayload);
  return bytesToHex(new Uint8Array(sigBuf));
}

export async function signStripePayloadForTest(
  rawBody: string | Uint8Array,
  secret: string,
  timestampSec = Math.floor(Date.now() / 1000)
): Promise<string> {
  const bytes =
    typeof rawBody === "string" ? new TextEncoder().encode(rawBody) : rawBody;
  const v1 = await computeStripeSignatureV1(secret, timestampSec, bytes);
  return `t=${timestampSec},v1=${v1}`;
}

/**
 * Verifies Stripe-Signature header over raw request bytes with constant-time XOR comparison
 * and 5-minute replay tolerance.
 */
// Invariant: Stripe HMAC-SHA256 MUST verify raw request bytes via constant-time XOR comparison BEFORE JSON.parse() to prevent canonicalization/timing bypasses.
export async function verifyStripeWebhookSignature(params: {
  rawBodyBytes: Uint8Array;
  signatureHeader: string | null;
  secret: string;
  nowSec?: number;
  toleranceSec?: number;
}): Promise<StripeVerificationResult> {
  const parsed = parseStripeSignatureHeader(params.signatureHeader);
  if (!parsed) {
    return {
      valid: false,
      timestamp: null,
      replayRejected: false,
      reason: "Missing or malformed Stripe-Signature header (expected t=...,v1=...)",
    };
  }

  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSec ?? STRIPE_REPLAY_TOLERANCE_SEC;
  const ageSec = Math.abs(nowSec - parsed.timestamp);
  if (ageSec > tolerance) {
    return {
      valid: false,
      timestamp: parsed.timestamp,
      replayRejected: true,
      reason: `Stripe webhook timestamp outside ${tolerance}s replay window (delta=${ageSec}s).`,
    };
  }

  const expectedHex = await computeStripeSignatureV1(
    params.secret,
    parsed.timestamp,
    params.rawBodyBytes
  );

  const matched = parsed.v1Signatures.some((candidate) =>
    constantTimeEqualHex(candidate, expectedHex)
  );
  if (!matched) {
    return {
      valid: false,
      timestamp: parsed.timestamp,
      replayRejected: false,
      reason: "Stripe HMAC-SHA256 v1 signature mismatch on raw request bytes.",
    };
  }

  return {
    valid: true,
    timestamp: parsed.timestamp,
    replayRejected: false,
  };
}

export interface StripeInboundPayload {
  id: string;
  type: string;
  created: number;
  data?: {
    object?: Record<string, unknown>;
  };
}

export interface ProcessStripeWebhookResult {
  httpStatus: number;
  ok: boolean;
  deduplicated?: boolean;
  ignoredOutOfOrder?: boolean;
  replayRejected?: boolean;
  stripeEventId?: string;
  eventRecordId?: string;
  message: string;
}

/**
 * End-to-end raw-byte Stripe webhook ingestion:
 * 1) Raw-byte HMAC-SHA256 verification + 5-min replay window
 * 2) D1 event_id atomic deduplication
 * 3) Monotonic event timestamp ordering (delayed stale event cannot overwrite RECOVERED subscriber)
 */
export async function processSignedStripeWebhook(params: {
  db: D1Database;
  rawBodyBytes: Uint8Array;
  signatureHeader: string | null;
  secret: string;
  nowSec?: number;
}): Promise<ProcessStripeWebhookResult> {
  const sigCheck = await verifyStripeWebhookSignature({
    rawBodyBytes: params.rawBodyBytes,
    signatureHeader: params.signatureHeader,
    secret: params.secret,
    nowSec: params.nowSec,
  });

  if (!sigCheck.valid) {
    return {
      httpStatus: sigCheck.replayRejected ? 400 : 401,
      ok: false,
      replayRejected: sigCheck.replayRejected,
      message: sigCheck.reason ?? "Invalid Stripe signature",
    };
  }

  let parsed: StripeInboundPayload;
  try {
    const text = new TextDecoder().decode(params.rawBodyBytes);
    parsed = JSON.parse(text) as StripeInboundPayload;
  } catch {
    return {
      httpStatus: 400,
      ok: false,
      message: "Invalid JSON body after signature verification",
    };
  }

  if (
    !parsed ||
    typeof parsed.id !== "string" ||
    parsed.id.trim().length < 3 ||
    typeof parsed.type !== "string" ||
    typeof parsed.created !== "number"
  ) {
    return {
      httpStatus: 400,
      ok: false,
      message: "Stripe event missing required id, type, or numeric created timestamp.",
    };
  }

  const obj = parsed.data?.object ?? {};
  const email =
    typeof obj.customer_email === "string"
      ? obj.customer_email.trim()
      : typeof obj.receipt_email === "string"
        ? obj.receipt_email.trim()
        : null;
  const amountDueCents =
    typeof obj.amount_due === "number"
      ? obj.amount_due
      : typeof obj.amount === "number"
        ? obj.amount
        : 65000;
  const mrr = Math.max(50, Math.min(500000, Math.round(amountDueCents / 100)));

  let customer = email ? await findCustomerByEmail(params.db, email) : null;
  if (!customer && email) {
    const companyRaw =
      typeof obj.customer_name === "string" && obj.customer_name.trim()
        ? obj.customer_name.trim()
        : email.split("@")[1]?.split(".")[0] ?? "Stripe Account";
    customer = await createCustomer(params.db, {
      name:
        typeof obj.customer_name === "string" && obj.customer_name.trim()
          ? obj.customer_name.trim()
          : "Billing Owner",
      company: companyRaw,
      email,
      mrr,
      plan: mrr >= 2000 ? "Enterprise" : mrr >= 1000 ? "Scale" : "Growth",
      usage_trend: `Stripe ${parsed.type} webhook ingested`,
    });
  }
  if (!customer) {
    customer = await getCustomerById(params.db, "cust_nimbus");
  }
  if (!customer) {
    return {
      httpStatus: 500,
      ok: false,
      message: "No customer record available in D1",
    };
  }

  const payloadHash = await sha256CanonicalHex(parsed);

  // Atomic event_id deduplication in D1
  const dedupInsert = await params.db
    .prepare(
      `INSERT OR IGNORE INTO stripe_webhook_events (
        event_id, event_type, stripe_created_ts, customer_id, event_record_id, status, payload_hash, processed_at
      ) VALUES (?, ?, ?, ?, NULL, 'processing', ?, ?)`
    )
    .bind(
      parsed.id,
      parsed.type,
      parsed.created,
      customer.id,
      payloadHash,
      new Date().toISOString()
    )
    .run();

  if ((dedupInsert.meta.changes ?? 0) === 0) {
    const existing = await params.db
      .prepare("SELECT event_record_id FROM stripe_webhook_events WHERE event_id = ?")
      .bind(parsed.id)
      .first<{ event_record_id: string | null }>();
    return {
      httpStatus: 200,
      ok: true,
      deduplicated: true,
      stripeEventId: parsed.id,
      eventRecordId: existing?.event_record_id ?? undefined,
      message: `Duplicate Stripe event '${parsed.id}' deduplicated via D1 primary key.`,
    };
  }

  // Invariant: Monotonic event timestamp ordering ensures delayed stale Stripe deliveries can never overwrite a RECOVERED subscriber.
  // Monotonic timestamp & RECOVERED state protection:
  // A delayed older event CANNOT overwrite a recovered subscriber or a newer Stripe event!
  const latestCustomerEvent = await params.db
    .prepare(
      `SELECT id, status, last_stripe_event_ts, created_at
       FROM churn_events
       WHERE customer_id = ?
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(customer.id)
    .first<{
      id: string;
      status: string;
      last_stripe_event_ts: number | null;
      created_at: string;
    }>();

  const latestStripeTs = await params.db
    .prepare(
      `SELECT MAX(stripe_created_ts) as max_ts
       FROM stripe_webhook_events
       WHERE customer_id = ? AND event_id != ?`
    )
    .bind(customer.id, parsed.id)
    .first<{ max_ts: number | null }>();

  const newestKnownTs = Math.max(
    Number(latestCustomerEvent?.last_stripe_event_ts ?? 0),
    Number(latestStripeTs?.max_ts ?? 0),
    latestCustomerEvent?.status === "recovered"
      ? Math.floor(Date.parse(latestCustomerEvent.created_at) / 1000)
      : 0
  );

  if (
    latestCustomerEvent &&
    (latestCustomerEvent.status === "recovered" && parsed.created <= newestKnownTs) ||
    (newestKnownTs > 0 && parsed.created < newestKnownTs)
  ) {
    await params.db
      .prepare("UPDATE stripe_webhook_events SET status = 'ignored_stale' WHERE event_id = ?")
      .bind(parsed.id)
      .run();

    return {
      httpStatus: 200,
      ok: true,
      ignoredOutOfOrder: true,
      stripeEventId: parsed.id,
      eventRecordId: latestCustomerEvent?.id,
      message: `Stale out-of-order Stripe event (created=${parsed.created} <= latest=${newestKnownTs}) ignored; protected subscriber status (${latestCustomerEvent?.status ?? "active"}).`,
    };
  }

  const eventId = `evt_st_${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;
  // Invariant: Tokenize PII before persisting Stripe webhook trigger_payload into D1.
  const rawStripeEventPayload = {
    source: "stripe_verified",
    stripe_event_id: parsed.id,
    type: parsed.type,
    created: parsed.created,
    data: parsed.data ?? {},
    message:
      typeof obj.failure_message === "string"
        ? obj.failure_message
        : `Verified Stripe event ${parsed.type} for ${customer.company} ($${mrr}/mo).`,
  };
  const redactedStripePayload = new PiiTokenizerVault().tokenizeUnknown(
    rawStripeEventPayload
  ) as Record<string, unknown>;

  const newEvent: ChurnEventRecord = {
    id: eventId,
    customer_id: customer.id,
    trigger_type: parsed.type.replaceAll(".", "_"),
    trigger_payload: redactedStripePayload,
    sanitized_payload: null,
    mode: "autopilot",
    security_status: "clean",
    initial_risk_score: null,
    final_risk_score: null,
    status: "pending",
    created_at: new Date().toISOString(),
  };

  await insertChurnEvent(params.db, newEvent);
  await updateEventV3Metadata(params.db, eventId, {
    last_stripe_event_ts: parsed.created,
  });
  await params.db
    .prepare(
      "UPDATE stripe_webhook_events SET event_record_id = ?, status = 'ingested' WHERE event_id = ?"
    )
    .bind(eventId, parsed.id)
    .run();

  return {
    httpStatus: 200,
    ok: true,
    stripeEventId: parsed.id,
    eventRecordId: eventId,
    message: `Verified raw-byte Stripe event '${parsed.id}' (${parsed.type}) ingested as ${eventId}.`,
  };
}
