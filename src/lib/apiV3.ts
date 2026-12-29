import type {
  EventApprovalRecord,
  FirewallReport,
  OutboundWebhookConfig,
  OutboundWebhookDelivery,
  PublicKeyBundle,
  SignedAuditExport,
  SignedMandate,
  TamperCheckResult,
} from "../../shared/v3Types";
import type { ChurnEventRecord } from "../../shared/types";

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof body.error === "string" ? body.error : `Request failed (HTTP ${res.status})`
    );
  }
  return body as T;
}

export function fetchAuditPublicKey(): Promise<PublicKeyBundle> {
  return jsonRequest<PublicKeyBundle>("/api/audit/public-key");
}

export function fetchSignedAuditExport(eventId?: string): Promise<SignedAuditExport> {
  const q = eventId ? `?event_id=${encodeURIComponent(eventId)}` : "";
  return jsonRequest<SignedAuditExport>(`/api/audit/export${q}`);
}

export function runServerTamperCheck(eventId?: string): Promise<TamperCheckResult> {
  return jsonRequest<TamperCheckResult>("/api/lab/tamper-check", {
    method: "POST",
    body: JSON.stringify(eventId ? { event_id: eventId } : {}),
  });
}

export interface LabObfuscatedAttackResponse {
  ok: boolean;
  event_id: string;
  verdict: string;
  report: FirewallReport;
  tokenized_payload_preview: Record<string, unknown>;
  receipt_hash: string;
  signature_b64: string;
}

export function runLabObfuscatedAttack(): Promise<LabObfuscatedAttackResponse> {
  return jsonRequest<LabObfuscatedAttackResponse>("/api/lab/obfuscated-attack", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export interface LabIdempotencyResponse {
  ok: boolean;
  pre_write_503: {
    idempotency_key: string;
    recovered: boolean;
    rows_written: number;
    duplicate_discounts: number;
    attempts: number;
    backoff_schedule_ms: number[];
    trace: Array<{ attempt: number; outcome: string; backoffMs: number; detail: string }>;
  };
  post_write_lost_ack: {
    idempotency_key: string;
    recovered: boolean;
    deduplicated_replay: boolean;
    rows_written: number;
    duplicate_discounts: number;
    attempts: number;
    trace: Array<{ attempt: number; outcome: string; backoffMs: number; detail: string }>;
  };
}

export function runLabIdempotencyRecovery(): Promise<LabIdempotencyResponse> {
  return jsonRequest<LabIdempotencyResponse>("/api/lab/idempotency-recovery", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export interface LabFailClosedBudgetResponse {
  ok: boolean;
  unapproved_leaks: number;
  stage_80pct_downshift: {
    budget_usd: number;
    spent_usd: number;
    utilization_pct: number;
    downshifted: boolean;
    routed_model: string;
  };
  stage_http_429_fail_closed: {
    verdict: string;
    owasp_tags: string[];
    reasons: string[];
    auto_allowed_concession: boolean;
  };
  stage_100pct_hard_stop: {
    utilization_pct: number;
    tripped: boolean;
    verdict: string;
    owasp_tags: string[];
    reasons: string[];
  };
}

export function runLabFailClosedBudget(): Promise<LabFailClosedBudgetResponse> {
  return jsonRequest<LabFailClosedBudgetResponse>("/api/lab/fail-closed-budget", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export interface LabStripeReplayResponse {
  ok: boolean;
  checks: {
    fresh_valid_hmac: { ok: boolean; httpStatus: number; message: string; eventRecordId?: string };
    duplicate_event_id_dedup: { ok: boolean; deduplicated?: boolean; message: string };
    stale_timestamp_5min_window: { valid: boolean; replay_rejected: boolean; reason?: string };
    out_of_order_recovered_protection: { ok: boolean; ignoredOutOfOrder?: boolean; message: string };
    raw_byte_tamper_rejected: { valid: boolean; reason?: string };
  };
}

export function runLabStripeReplay(): Promise<LabStripeReplayResponse> {
  return jsonRequest<LabStripeReplayResponse>("/api/lab/stripe-replay", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchOutboundWebhooks(): Promise<{
  webhooks: OutboundWebhookConfig[];
  deliveries: OutboundWebhookDelivery[];
}> {
  return jsonRequest("/api/outbound-webhooks");
}

export function createOutboundWebhook(input: {
  name: string;
  url: string;
  events?: string[];
}): Promise<{ webhook: OutboundWebhookConfig; signing_secret_preview: string }> {
  return jsonRequest("/api/outbound-webhooks", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteOutboundWebhook(id: string): Promise<{ ok: boolean }> {
  return jsonRequest(`/api/outbound-webhooks/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function sendTestOutboundWebhook(
  id: string
): Promise<{ delivery: OutboundWebhookDelivery }> {
  return jsonRequest(`/api/outbound-webhooks/${encodeURIComponent(id)}/test`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchMandates(): Promise<{
  public_key: PublicKeyBundle;
  mandates: SignedMandate[];
}> {
  return jsonRequest("/api/mandates");
}

export function revokeMandate(
  id: string,
  reason?: string
): Promise<{ ok: boolean; mandate: SignedMandate }> {
  return jsonRequest(`/api/mandates/${encodeURIComponent(id)}/revoke`, {
    method: "POST",
    body: JSON.stringify({ reason: reason ?? "Revoked from Governance Console" }),
  });
}

export function restoreMandate(id: string): Promise<{ ok: boolean; mandate: SignedMandate }> {
  return jsonRequest(`/api/mandates/${encodeURIComponent(id)}/restore`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function testMandateWideningAttack(
  parentMandateId: string
): Promise<{ blocked: boolean; status: number; detail: string; owaspTag?: string }> {
  const res = await fetch("/api/mandates/delegate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      parent_mandate_id: parentMandateId,
      subject: "rogue-subagent-escalation-test",
      max_discount_pct: 90,
      max_credit_usd: 5000,
      max_pause_days: 60,
      min_gross_margin_floor: 0.2,
      allowed_actions: ["discount", "account_credit"],
      human_approval_threshold_usd: 10000,
      expires_at: new Date(Date.now() + 86400 * 365 * 1000).toISOString(),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    owasp_tag?: string;
  };
  return {
    blocked: res.status === 403,
    status: res.status,
    detail: body.error ?? `HTTP ${res.status}`,
    owaspTag: body.owasp_tag,
  };
}

export function approveEventWithIdentity(
  eventId: string,
  approverId: string,
  approverRole: string
): Promise<{
  event: ChurnEventRecord;
  approvals?: EventApprovalRecord[];
  dual_approval_required?: boolean;
  approval_stage?: string;
  message?: string;
}> {
  return jsonRequest(`/api/events/${encodeURIComponent(eventId)}/approve`, {
    method: "POST",
    body: JSON.stringify({
      approver_id: approverId,
      approver_role: approverRole,
    }),
  });
}
