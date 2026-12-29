import { z } from "zod";
import type {
  CounterfactualTwinResult,
  EventApprovalRecord,
  ExecutiveEconomicsKPIs,
  FinOpsBudgetSnapshot,
  GovernorVerdict,
  OwaspTag,
  RiskAssessment,
  SignedAuditReceipt,
  TraceSource,
} from "./v3Types";

export const EventModeSchema = z.enum(["autopilot", "approval"]);
export type EventMode = z.infer<typeof EventModeSchema>;

export const SecurityStatusSchema = z.enum(["clean", "quarantined"]);
export type SecurityStatus = z.infer<typeof SecurityStatusSchema>;

export const EventStatusSchema = z.enum([
  "pending",
  "simulating",
  "awaiting_approval",
  "deployed",
  "recovered",
  "quarantined",
]);
export type EventStatus = z.infer<typeof EventStatusSchema>;

export const SpeakerSchema = z.enum([
  "governor",
  "triage",
  "strategist",
  "customer_twin",
  "executor",
]);
export type Speaker = z.infer<typeof SpeakerSchema>;

export const OfferActionTypeSchema = z.enum([
  "discount",
  "billing_pause",
  "account_credit",
  "engineering_sla",
  "tier_rightsize",
  "white_glove_onboarding",
  "hybrid_bundle",
]);
export type OfferActionType = z.infer<typeof OfferActionTypeSchema>;

export const RetentionOfferSchema = z.object({
  offer_title: z.string().min(3).max(200),
  action_type: OfferActionTypeSchema,
  discount_pct: z.number().min(0).max(100),
  pause_days: z.number().int().min(0).max(90),
  credit_usd: z.number().min(0).max(10000),
  non_monetary_commitments: z.array(z.string().min(2)).max(6),
  outreach_subject: z.string().min(3).max(220),
  outreach_copy: z.string().min(10).max(2400),
  offer_summary: z.string().min(10).max(600),
});
export type RetentionOffer = z.infer<typeof RetentionOfferSchema>;

export interface OfferDiffItem {
  field: string;
  before: string;
  after: string;
  direction: "added" | "changed" | "removed";
}

export interface OfferEconomics {
  annual_arr_protected: number;
  monthly_mrr_protected: number;
  estimated_concession_cost_12m: number;
  net_retained_value_12m: number;
  roi_multiple: number;
}

export interface EnrichedOffer extends RetentionOffer {
  diff_from_previous: OfferDiffItem[];
  economics: OfferEconomics;
  auto_repaired?: boolean;
}

export interface PolicyConfig {
  id: string;
  max_discount_pct: number;
  max_pause_days: number;
  max_credit_usd: number;
  approval_mrr_threshold: number;
  max_rounds: number;
  risk_exit_threshold: number;
  updated_at: string;
}

export const UpdatePolicySchema = z.object({
  max_discount_pct: z.number().int().min(0).max(50).optional(),
  max_pause_days: z.number().int().min(0).max(30).optional(),
  max_credit_usd: z.number().int().min(0).max(1000).optional(),
  approval_mrr_threshold: z.number().int().min(0).max(50000).optional(),
  max_rounds: z.number().int().min(1).max(3).optional(),
  risk_exit_threshold: z.number().int().min(10).max(60).optional(),
});
export type UpdatePolicyInput = z.infer<typeof UpdatePolicySchema>;

export interface PolicyViolation {
  code:
    | "DISCOUNT_CAP_EXCEEDED"
    | "PAUSE_CAP_EXCEEDED"
    | "CREDIT_CAP_EXCEEDED"
    | "FORBIDDEN_LIFETIME_FREE"
    | "PROMPT_INJECTION_DETECTED";
  field: string;
  proposed: string;
  limit: string;
  detail: string;
}

export interface PolicyCheckResult {
  gate: "input_security" | "output_policy" | "execution_gate";
  passed: boolean;
  vetoed: boolean;
  verdict?: GovernorVerdict;
  owasp_tags?: OwaspTag[];
  auto_repaired?: boolean;
  rules_evaluated: string[];
  rules_triggered: string[];
  violations: PolicyViolation[];
  layer1_deterministic?: {
    flagged: boolean;
    matched_patterns: string[];
    latency_ms: number;
  };
  layer2_semantic?: {
    checked: boolean;
    flagged: boolean;
    confidence: number;
    rationale: string;
  };
  sanitized_excerpt?: string;
  requires_human_approval?: boolean;
  requires_dual_approval?: boolean;
  approval_reason?: string;
}

export const TwinRubricSchema = z.object({
  root_cause_addressed: z.number().int().min(0).max(40),
  financial_fairness: z.number().int().min(0).max(25),
  credibility_and_tone: z.number().int().min(0).max(20),
  switching_friction: z.number().int().min(0).max(15),
});
export type TwinRubricInput = z.infer<typeof TwinRubricSchema>;

export interface TwinRubric extends TwinRubricInput {
  total_score: number;
  computed_risk_score: number;
  decision: "accept" | "reject";
  primary_objection: string;
}

export interface CustomerTicket {
  id: string;
  date: string;
  subject: string;
  severity: "low" | "medium" | "high" | "critical";
  summary: string;
}

export interface CustomerRecord {
  id: string;
  name: string;
  company: string;
  email: string;
  mrr: number;
  plan: string;
  usage_trend: string;
  past_tickets: CustomerTicket[];
}

export interface ChurnEventRecord {
  id: string;
  customer_id: string;
  trigger_type: string;
  trigger_payload: Record<string, unknown>;
  sanitized_payload: Record<string, unknown> | null;
  mode: EventMode;
  security_status: SecurityStatus;
  initial_risk_score: number | null;
  final_risk_score: number | null;
  status: EventStatus;
  created_at: string;
  total_cost_usd?: number;
  budget_usd?: number;
  twin_seed?: number | null;
  risk_assessment?: RiskAssessment | null;
  twin_analysis?: CounterfactualTwinResult | null;
  mandate_id?: string | null;
}

export interface SimulationTurnRecord {
  id: string;
  event_id: string;
  round_number: number;
  speaker: Speaker;
  reasoning: string;
  message: string;
  offer: EnrichedOffer | null;
  policy_check: PolicyCheckResult | null;
  rubric: TwinRubric | null;
  simulated_risk_score: number | null;
  engine_used: string;
  latency_ms: number;
  prev_hash: string;
  turn_hash: string;
  created_at: string;
  source?: TraceSource;
  cost_usd?: number;
  owasp_tags?: OwaspTag[];
  verdict?: GovernorVerdict | "INFO";
}

export interface RescueOfferRecord {
  id: string;
  event_id: string;
  token: string;
  offer_title: string;
  offer_summary: string;
  offer_details: EnrichedOffer;
  status: "pending" | "accepted";
  accepted_at: string | null;
  idempotency_key?: string | null;
  stripe_coupon_id?: string | null;
  mandate_id?: string | null;
}

export interface DashboardEventSummary extends ChurnEventRecord {
  customer: CustomerRecord;
  rescue_offer: RescueOfferRecord | null;
  turns_count: number;
}

export interface DashboardKPIs {
  total_mrr_at_risk: number;
  mrr_saved: number;
  avg_risk_reduction: number;
  attacks_blocked: number;
  total_events: number;
  recovered_count: number;
  awaiting_approval_count: number;
}

export interface DashboardResponse {
  kpis: DashboardKPIs;
  executive_economics?: ExecutiveEconomicsKPIs;
  policy: PolicyConfig;
  events: DashboardEventSummary[];
  server_has_gemini_key: boolean;
  default_model: string;
}

export interface EventDetailResponse {
  event: ChurnEventRecord;
  customer: CustomerRecord;
  turns: SimulationTurnRecord[];
  rescue_offer: RescueOfferRecord | null;
  policy: PolicyConfig;
  chain_verification: ChainVerificationResult;
  receipts?: SignedAuditReceipt[];
  approvals?: EventApprovalRecord[];
  finops?: FinOpsBudgetSnapshot;
}

export interface ChainVerificationResult {
  valid: boolean;
  verified_turns: number;
  total_turns: number;
  head_hash: string;
  broken_at_turn_id?: string;
}

export interface AuditExportResponse {
  schema_version: "churnguard.audit.v1";
  exported_at: string;
  event: ChurnEventRecord;
  customer: CustomerRecord;
  policy_snapshot: PolicyConfig;
  rescue_offer: RescueOfferRecord | null;
  chain_verification: ChainVerificationResult;
  turns: SimulationTurnRecord[];
}

export interface PublicRescueResponse {
  offer: RescueOfferRecord;
  customer: {
    name: string;
    company: string;
    plan: string;
    mrr: number;
  };
  event_status: EventStatus;
  risk_drop: {
    initial: number | null;
    final: number | null;
  };
}

export type StreamEventPayload =
  | { type: "status"; status: EventStatus; message: string; replayed?: boolean }
  | { type: "turn"; turn: SimulationTurnRecord; replayed?: boolean }
  | {
      type: "complete";
      event: ChurnEventRecord;
      rescue_offer: RescueOfferRecord | null;
      chain_verification: ChainVerificationResult;
    }
  | { type: "error"; message: string };

export const CreateCustomerSchema = z.object({
  name: z.string().min(2).max(100),
  company: z.string().min(2).max(120),
  email: z.string().email().max(160),
  mrr: z.number().int().min(50).max(500000),
  plan: z.string().min(2).max(60),
  usage_trend: z.string().min(3).max(200),
  initial_ticket_subject: z.string().max(180).optional(),
  initial_ticket_summary: z.string().max(600).optional(),
});
export type CreateCustomerInput = z.infer<typeof CreateCustomerSchema>;

export const CustomerFeedbackSchema = z.object({
  objection: z.string().min(8).max(800),
});
export type CustomerFeedbackInput = z.infer<typeof CustomerFeedbackSchema>;

export interface OfferLedgerItem {
  offer: RescueOfferRecord;
  event_id: string;
  event_status: EventStatus;
  mode: EventMode;
  initial_risk_score: number | null;
  final_risk_score: number | null;
  created_at: string;
  customer: {
    id: string;
    name: string;
    company: string;
    email: string;
    mrr: number;
    plan: string;
  };
}

export const WebhookRequestSchema = z.object({
  scenario_id: z.string().optional(),
  customer_id: z.string().optional(),
  mode: EventModeSchema.optional(),
  trigger_type: z.string().min(2).max(80).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  // Custom Live Input & real B2B SaaS webhook customer fields
  company: z.string().min(1).max(120).optional(),
  customer_name: z.string().min(1).max(100).optional(),
  customer_email: z.string().email().max(160).optional(),
  mrr: z.coerce.number().int().min(1).max(500000).optional(),
  plan: z.string().min(1).max(60).optional(),
  // Allow raw Stripe / Zendesk top-level webhook fields directly
  type: z.string().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  ticket: z.record(z.string(), z.unknown()).optional(),
  message: z.string().optional(),
  subject: z.string().optional(),
});
export type WebhookRequestInput = z.infer<typeof WebhookRequestSchema>;
