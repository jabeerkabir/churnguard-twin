import { z } from "zod";

/**
 * OWASP LLM Top 10:2025 & OWASP Agentic Top 10:2026 Tag Definitions
 */
export const OwaspTagSchema = z.enum([
  "LLM01",
  "LLM02",
  "LLM05",
  "LLM06",
  "LLM09",
  "LLM10",
  "ASI01",
  "ASI02",
  "ASI03",
  "ASI06",
  "ASI08",
  "ASI09",
]);
export type OwaspTag = z.infer<typeof OwaspTagSchema>;

export const GovernorVerdictSchema = z.enum([
  "ALLOW",
  "CLAMP",
  "ESCALATE_HUMAN",
  "DENY",
]);
export type GovernorVerdict = z.infer<typeof GovernorVerdictSchema>;

export const TraceSourceSchema = z.enum([
  "deterministic",
  "fast_model",
  "reasoning_model",
  "fallback",
]);
export type TraceSource = z.infer<typeof TraceSourceSchema>;

export const MandateActionSchema = z.enum([
  "hold",
  "pause",
  "downgrade",
  "modest_credit",
  "discount",
  "billing_pause",
  "account_credit",
  "engineering_sla",
  "tier_rightsize",
  "white_glove_onboarding",
  "hybrid_bundle",
  "escalate",
]);
export type MandateAction = z.infer<typeof MandateActionSchema>;

export const MandateClaimsSchema = z.object({
  id: z.string().min(3),
  parentMandateId: z.string().nullable(),
  subject: z.string().min(2),
  role: z.enum(["cfo_root", "retention_subagent"]),
  maxDiscountPct: z.number().min(0).max(100),
  maxCreditUsd: z.number().min(0).max(50000),
  maxPauseDays: z.number().int().min(0).max(90),
  minGrossMarginFloor: z.number().min(0).max(0.99),
  allowedActions: z.array(MandateActionSchema).min(1),
  humanApprovalThresholdUsd: z.number().min(0).max(100000),
  issuedAt: z.string(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  revokedReason: z.string().nullable().optional(),
});
export type MandateClaims = z.infer<typeof MandateClaimsSchema>;

export interface SignedMandate {
  claims: MandateClaims;
  issuerKeyId: string;
  signatureB64: string;
}

export interface RiskFeatureContribution {
  feature:
    | "tenure_months"
    | "failed_payments"
    | "sentiment_delta"
    | "injection_score"
    | "requested_concession_ratio";
  label: string;
  rawValue: number;
  standardizedValue: number;
  weight: number;
  contribution: number;
}

export interface RiskAssessment {
  probability: number;
  score100: number;
  threshold: number;
  escalateRecommended: boolean;
  bias: number;
  logit: number;
  modelVersion: string;
  contributions: RiskFeatureContribution[];
}

export interface TwinActionOutcome {
  action: "hold" | "pause" | "downgrade" | "modest_credit" | "escalate" | "candidate_offer";
  label: string;
  discountPct: number;
  pauseDays: number;
  creditUsd: number;
  rollouts: number;
  saveProbability: number;
  expectedNetMrrSavedUsd: number;
  concessionCostUsd: number;
  paybackMonths: number;
  marginFloorHeld: boolean;
  effectiveGrossMargin: number;
  p10NetValueUsd: number;
  p50NetValueUsd: number;
  p90NetValueUsd: number;
}

export interface CounterfactualTwinResult {
  seed: number;
  rolloutsPerCandidate: number;
  grossMarginBaseline: number;
  minGrossMarginFloor: number;
  recommendedAction: TwinActionOutcome["action"];
  selectedCandidate: TwinActionOutcome;
  candidates: TwinActionOutcome[];
}

export interface FinOpsBudgetSnapshot {
  budgetUsd: number;
  spentUsd: number;
  utilizationPct: number;
  downshifted: boolean;
  tripped: boolean;
  totalInputTokens: number;
  totalOutputTokens: number;
}

export interface FirewallPassTrace {
  pass: number;
  name: string;
  changed: boolean;
  findings: string[];
}

export interface PiiRedactionRecord {
  placeholder: string;
  category: "email" | "phone" | "card" | "ssn";
  maskedPreview: string;
}

export interface FirewallReport {
  blocked: boolean;
  direction: "inbound" | "outbound";
  injectionScore: number;
  memoryPoisoningDetected: boolean;
  secretLeakDetected: boolean;
  unauthorizedDiscountDetected: boolean;
  owaspTags: OwaspTag[];
  matchedRules: string[];
  decodedSnippets: string[];
  piiCount: number;
  piiRedactions: PiiRedactionRecord[];
  passes: FirewallPassTrace[];
  normalizedInspectionText: string;
  sanitizedForLlm: string;
  latencyMs: number;
}

export interface SignedAuditReceipt {
  id: string;
  event_id: string;
  seq: number;
  step: string;
  source: TraceSource;
  latency_ms: number;
  cost_usd: number;
  verdict: GovernorVerdict | "INFO";
  owasp_tags: OwaspTag[];
  payload: Record<string, unknown>;
  prev_hash: string;
  payload_hash: string;
  receipt_hash: string;
  signature_b64: string;
  key_id: string;
  created_at: string;
}

export interface PublicKeyBundle {
  key_id: string;
  algorithm: "Ed25519";
  key_source: "worker_secret" | "ephemeral_demo";
  spki_pem: string;
  jwk: JsonWebKey;
  lifecycle_note: string;
}

export interface SignedAuditExport {
  schema_version: "churnguard.apex.audit.v3";
  exported_at: string;
  public_key: PublicKeyBundle;
  event_id: string | null;
  receipt_count: number;
  chain_valid: boolean;
  receipts: SignedAuditReceipt[];
}

export interface TamperCheckResult {
  non_destructive: true;
  event_id: string;
  receipt_count: number;
  original_verified: boolean;
  tampered_index: number;
  tampered_receipt_id: string;
  tampered_field: string;
  mutation_preview: string;
  tampered_verified: boolean;
  first_failed_index: number | null;
  failure_reason: string;
  hash_mismatch: boolean;
  signature_valid_after_tamper: boolean;
}

export interface ExecutiveEconomicsKPIs {
  at_risk_mrr_usd: number;
  concession_cost_usd: number;
  net_mrr_saved_usd: number;
  avg_payback_months: number;
  avg_cost_per_run_usd: number;
  budget_per_run_usd: number;
  unapproved_leaks: number;
}

export interface OutboundWebhookConfig {
  id: string;
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
  created_at: string;
}

export interface OutboundWebhookDelivery {
  id: string;
  webhook_id: string;
  event_type: string;
  event_id: string;
  delivery_event_id: string;
  status_code: number | null;
  latency_ms: number;
  attempts: number;
  ok: boolean;
  error: string | null;
  created_at: string;
}

export interface EventApprovalRecord {
  id: string;
  event_id: string;
  approver_id: string;
  approver_role: string;
  stage: number;
  note: string | null;
  created_at: string;
}

export const OutboundWebhookEventSchema = z.enum([
  "OFFER_DEPLOYED",
  "POLICY_VETO",
  "HUMAN_ESCALATION",
  "REVENUE_RECOVERED",
  "TEST_EVENT",
]);
export type OutboundWebhookEventType = z.infer<typeof OutboundWebhookEventSchema>;

export const CreateOutboundWebhookSchema = z.object({
  name: z.string().min(2).max(80),
  url: z.string().url().max(500),
  secret: z.string().min(8).max(160).optional(),
  events: z.array(OutboundWebhookEventSchema).min(1).optional(),
});
export type CreateOutboundWebhookInput = z.infer<typeof CreateOutboundWebhookSchema>;
