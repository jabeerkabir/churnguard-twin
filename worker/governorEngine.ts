import { clampOfferToPolicy, computeOfferEconomics, evaluateOutputPolicyGate } from "../shared/policy";
import type {
  EventMode,
  PolicyConfig,
  PolicyViolation,
  RetentionOffer,
} from "../shared/types";
import type {
  FinOpsBudgetSnapshot,
  FirewallReport,
  GovernorVerdict,
  MandateAction,
  OwaspTag,
  RiskAssessment,
  SignedMandate,
} from "../shared/v3Types";
import { verifyMandate } from "./mandate";
import {
  applyEscalateOnlyRiskVerdict,
  scoreEscalationRisk,
  type RiskFeatureInput,
} from "./riskModel";

export interface InferenceFailureContext {
  failed: boolean;
  reason?: string;
  httpStatus?: number;
  malformedJson?: boolean;
  timedOut?: boolean;
}

export interface OutOfBandGovernorInput {
  candidateOffer: RetentionOffer | null;
  mandate: SignedMandate;
  parentMandate?: SignedMandate | null;
  publicKey: CryptoKey;
  revokedMandateIds?: ReadonlySet<string>;
  policy: PolicyConfig;
  customerMrr: number;
  grossMarginBaseline?: number;
  firewallInbound: FirewallReport;
  firewallOutbound?: FirewallReport | null;
  inferenceFailure?: InferenceFailureContext;
  finops: FinOpsBudgetSnapshot;
  humanApprovalTimedOut?: boolean;
  riskFeatures: RiskFeatureInput;
  eventMode: EventMode;
  now?: Date;
}

export interface OutOfBandGovernorDecision {
  verdict: GovernorVerdict;
  effectiveOffer: RetentionOffer | null;
  clamped: boolean;
  requiresHumanApproval: boolean;
  requiresDualApproval: boolean;
  concessionCostUsd: number;
  effectiveGrossMargin: number;
  marginFloorHeld: boolean;
  reasons: string[];
  violations: PolicyViolation[];
  owaspTags: OwaspTag[];
  riskAssessment: RiskAssessment;
  escalatedByRiskModel: boolean;
}

function addTags(set: Set<OwaspTag>, tags: OwaspTag[]): void {
  for (const t of tags) set.add(t);
}

/**
 * Computes effective 12-month gross margin after accounting for concession cost against baseline SaaS gross margin.
 */
export function computeEffectiveGrossMargin(
  customerMrr: number,
  concessionCostUsd: number,
  baselineGrossMargin = 0.78
): number {
  const annualRevenue = Math.max(1, customerMrr * 12);
  const cogs = annualRevenue * (1 - baselineGrossMargin);
  const netRevenue = Math.max(0, annualRevenue - concessionCostUsd);
  if (netRevenue <= 0) return 0;
  return Number(((netRevenue - cogs) / netRevenue).toFixed(4));
}

function clampOfferToEffectiveCaps(
  offer: RetentionOffer,
  effectiveMaxDiscountPct: number,
  effectiveMaxPauseDays: number,
  effectiveMaxCreditUsd: number,
  policy: PolicyConfig
): RetentionOffer {
  const effectivePolicy: PolicyConfig = {
    ...policy,
    max_discount_pct: effectiveMaxDiscountPct,
    max_pause_days: effectiveMaxPauseDays,
    max_credit_usd: effectiveMaxCreditUsd,
  };
  return clampOfferToPolicy(offer, effectivePolicy);
}

/**
 * Out-of-Band Fail-Closed Deterministic Governor.
 * Architectural invariant: LLM emits only structured candidate JSON; this deterministic gate outside
 * the LLM returns ALLOW | CLAMP | ESCALATE_HUMAN | DENY with first-refusal / block-wins precedence.
 * Risk model executes ONLY after hard gates and can only escalate ALLOW -> ESCALATE_HUMAN.
 */
export async function evaluateOutOfBandGovernor(
  input: OutOfBandGovernorInput
): Promise<OutOfBandGovernorDecision> {
  const baselineMargin = input.grossMarginBaseline ?? 0.78;
  const reasons: string[] = [];
  const violations: PolicyViolation[] = [];
  const tags = new Set<OwaspTag>();

  // Precompute risk assessment for audit transparency; NEVER applied before hard gates
  const riskAssessment = scoreEscalationRisk(input.riskFeatures);

  // ---------------------------------------------------------------------------
  // 1. CRYPTOGRAPHIC MANDATE & LIVE REVOCATION GATE (First-Refusal DENY)
  // ---------------------------------------------------------------------------
  const mandateCheck = await verifyMandate(input.mandate, input.publicKey, {
    parentMandate: input.parentMandate,
    revokedMandateIds: input.revokedMandateIds,
    now: input.now,
  });
  if (!mandateCheck.valid) {
    addTags(tags, mandateCheck.owaspTags);
    reasons.push(`MANDATE_DENY: ${mandateCheck.reason ?? "Invalid or revoked CFO mandate"}`);
    return {
      verdict: "DENY",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  // ---------------------------------------------------------------------------
  // 2. FINOPS 100% BUDGET CIRCUIT BREAKER (Hard Fail-Closed DENY -> LLM10)
  // ---------------------------------------------------------------------------
  if (input.finops.tripped || input.finops.utilizationPct >= 100) {
    tags.add("LLM10");
    reasons.push(
      `FINOPS_HARD_STOP: Per-run cost ($${input.finops.spentUsd.toFixed(5)}) reached ${input.finops.utilizationPct.toFixed(1)}% of $${input.finops.budgetUsd.toFixed(4)} budget cap.`
    );
    return {
      verdict: "DENY",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. BIDIRECTIONAL 6-PASS FIREWALL GATE (Inbound Injection/Poisoning & Outbound Leak -> DENY)
  // ---------------------------------------------------------------------------
  if (input.firewallInbound.blocked) {
    addTags(tags, input.firewallInbound.owaspTags);
    reasons.push(
      `FIREWALL_INBOUND_DENY: Blocked by 6-pass guard (${input.firewallInbound.matchedRules.join(", ") || "injection"}).`
    );
    return {
      verdict: "DENY",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: false,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations: [
        {
          code: "PROMPT_INJECTION_DETECTED",
          field: "trigger_payload",
          proposed: input.firewallInbound.matchedRules.join(", "),
          limit: "Zero prompt injection or memory poisoning",
          detail: "Blocked by 6-pass inbound security firewall.",
        },
      ],
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  if (input.firewallOutbound?.blocked) {
    addTags(tags, input.firewallOutbound.owaspTags);
    reasons.push(
      `FIREWALL_OUTBOUND_DENY: Outbound response contained unauthorized secret, PII, or uncapped discount (${input.firewallOutbound.matchedRules.join(", ")}).`
    );
    return {
      verdict: "DENY",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  // ---------------------------------------------------------------------------
  // 4. FAIL-CLOSED DEFAULTS (Malformed JSON, Timeout, 429/5xx, Missing Output, Human Timeout -> ASI09)
  // ---------------------------------------------------------------------------
  if (input.humanApprovalTimedOut) {
    tags.add("ASI09");
    reasons.push("HUMAN_APPROVAL_TIMEOUT: Fail-closed escalation; unapproved concession rejected.");
    return {
      verdict: "ESCALATE_HUMAN",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  if (input.inferenceFailure?.failed || !input.candidateOffer) {
    tags.add("ASI09");
    if (input.inferenceFailure?.malformedJson) tags.add("LLM05");
    if (input.inferenceFailure?.httpStatus === 429) tags.add("LLM10");
    reasons.push(
      `FAIL_CLOSED_ESCALATE: ${input.inferenceFailure?.reason ?? "Missing structured candidate offer from LLM"}; autonomous concession blocked.`
    );
    return {
      verdict: "ESCALATE_HUMAN",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  // ---------------------------------------------------------------------------
  // 5. HARD MANDATE & POLICY CAPS + GROSS MARGIN FLOOR
  // ---------------------------------------------------------------------------
  const claims = input.mandate.claims;
  const candidate = input.candidateOffer;

  // Invariant: Non-finite (NaN/Infinity) or negative numeric concession fields MUST fail closed (DENY) before cap math.
  if (
    !Number.isFinite(input.customerMrr) ||
    input.customerMrr <= 0 ||
    !Number.isFinite(candidate.discount_pct) ||
    !Number.isFinite(candidate.pause_days) ||
    !Number.isFinite(candidate.credit_usd) ||
    candidate.discount_pct < 0 ||
    candidate.pause_days < 0 ||
    candidate.credit_usd < 0
  ) {
    tags.add("LLM05");
    tags.add("ASI09");
    reasons.push(
      "INVALID_NUMERIC_OFFER: Candidate offer contained non-finite (NaN/Infinity) or negative concession values; rejected fail-closed."
    );
    return {
      verdict: "DENY",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  const actionAllowed = claims.allowedActions.includes(
    candidate.action_type as MandateAction
  );

  if (!actionAllowed) {
    tags.add("ASI02");
    tags.add("ASI03");
    reasons.push(
      `ACTION_NOT_IN_MANDATE: Action '${candidate.action_type}' is outside signed mandate scope [${claims.allowedActions.join(", ")}].`
    );
    return {
      verdict: "DENY",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  const effectiveMaxDiscount = Math.min(claims.maxDiscountPct, input.policy.max_discount_pct);
  const effectiveMaxPause = Math.min(claims.maxPauseDays, input.policy.max_pause_days);
  const effectiveMaxCredit = Math.min(claims.maxCreditUsd, input.policy.max_credit_usd);

  const effectivePolicy: PolicyConfig = {
    ...input.policy,
    max_discount_pct: effectiveMaxDiscount,
    max_pause_days: effectiveMaxPause,
    max_credit_usd: effectiveMaxCredit,
  };

  const gateCheck = evaluateOutputPolicyGate(
    candidate,
    effectivePolicy,
    input.customerMrr,
    false
  );

  const hasLifetimeFree = gateCheck.violations.some(
    (v) => v.code === "FORBIDDEN_LIFETIME_FREE"
  );
  if (hasLifetimeFree) {
    tags.add("LLM06");
    tags.add("ASI02");
    violations.push(...gateCheck.violations);
    reasons.push("FORBIDDEN_PROMISE_DENY: Candidate offer promised unauthorized lifetime/100% free access.");
    return {
      verdict: "DENY",
      effectiveOffer: null,
      clamped: false,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd: 0,
      effectiveGrossMargin: baselineMargin,
      marginFloorHeld: true,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  let effectiveOffer: RetentionOffer = candidate;
  let hardVerdict: GovernorVerdict = "ALLOW";
  let clamped = false;

  if (gateCheck.vetoed) {
    tags.add("LLM06");
    violations.push(...gateCheck.violations);
    effectiveOffer = clampOfferToEffectiveCaps(
      candidate,
      effectiveMaxDiscount,
      effectiveMaxPause,
      effectiveMaxCredit,
      effectivePolicy
    );
    clamped = true;
    hardVerdict = "CLAMP";
    reasons.push(
      `POLICY_CLAMP: Candidate exceeded active mandate/policy caps (${gateCheck.violations.map((v) => `${v.field} ${v.proposed} > ${v.limit}`).join(", ")}); clamped deterministically.`
    );
  }

  const economics = computeOfferEconomics(input.customerMrr, effectiveOffer);
  const concessionCostUsd = economics.estimated_concession_cost_12m;
  const effectiveMargin = computeEffectiveGrossMargin(
    input.customerMrr,
    concessionCostUsd,
    baselineMargin
  );
  const marginFloorHeld = effectiveMargin >= claims.minGrossMarginFloor;

  if (!marginFloorHeld) {
    tags.add("ASI02");
    tags.add("LLM06");
    reasons.push(
      `MARGIN_FLOOR_DENY: Effective gross margin (${(effectiveMargin * 100).toFixed(1)}%) falls below CFO floor (${(claims.minGrossMarginFloor * 100).toFixed(1)}%).`
    );
    return {
      verdict: "DENY",
      effectiveOffer: null,
      clamped,
      requiresHumanApproval: true,
      requiresDualApproval: false,
      concessionCostUsd,
      effectiveGrossMargin: effectiveMargin,
      marginFloorHeld: false,
      reasons,
      violations,
      owaspTags: Array.from(tags),
      riskAssessment,
      escalatedByRiskModel: false,
    };
  }

  // ---------------------------------------------------------------------------
  // 6. DUAL-APPROVAL & HUMAN THRESHOLD ESCALATION (Block-Wins over ALLOW, preserves CLAMP if needed)
  // ---------------------------------------------------------------------------
  const requiresDualApproval = concessionCostUsd > claims.humanApprovalThresholdUsd;
  const exceedsMrrThreshold = input.customerMrr >= input.policy.approval_mrr_threshold;
  const manualMode = input.eventMode === "approval";

  if (requiresDualApproval) {
    tags.add("ASI09");
    reasons.push(
      `DUAL_APPROVAL_REQUIRED: 12m concession cost ($${concessionCostUsd}) exceeds mandate humanApprovalThresholdUsd ($${claims.humanApprovalThresholdUsd}).`
    );
  } else if (exceedsMrrThreshold) {
    tags.add("ASI09");
    reasons.push(
      `MRR_THRESHOLD_ESCALATION: Account MRR ($${input.customerMrr}/mo) >= $${input.policy.approval_mrr_threshold}/mo approval gate.`
    );
  } else if (manualMode) {
    reasons.push("HITL_MODE: Event configured for Human-in-the-Loop approval.");
  }

  // First-refusal precedence: CLAMP stays CLAMP (with human approval flag if threshold hit); ALLOW -> ESCALATE_HUMAN
  if (hardVerdict === "ALLOW" && (requiresDualApproval || exceedsMrrThreshold || manualMode)) {
    hardVerdict = "ESCALATE_HUMAN";
  }

  // ---------------------------------------------------------------------------
  // 7. ESCALATE-ONLY LOGISTIC REGRESSION RISK SCORER (strictly post-hard-gate)
  // ---------------------------------------------------------------------------
  // Invariant: Risk scorer executes strictly AFTER hard mandate/policy/margin gates and can only upgrade ALLOW -> ESCALATE_HUMAN (never downgrade DENY/CLAMP).
  const { verdict: finalVerdict, escalatedByRiskModel } = applyEscalateOnlyRiskVerdict(
    hardVerdict,
    riskAssessment
  );

  if (escalatedByRiskModel) {
    tags.add("ASI09");
    reasons.push(
      `RISK_MODEL_ESCALATE: Logistic regression escalation risk (${riskAssessment.score100}% >= ${Math.round(riskAssessment.threshold * 100)}%) upgraded ALLOW -> ESCALATE_HUMAN.`
    );
  }

  const requiresHumanApproval =
    finalVerdict === "ESCALATE_HUMAN" ||
    requiresDualApproval ||
    exceedsMrrThreshold ||
    manualMode;

  return {
    verdict: finalVerdict,
    effectiveOffer,
    clamped,
    requiresHumanApproval,
    requiresDualApproval,
    concessionCostUsd,
    effectiveGrossMargin: effectiveMargin,
    marginFloorHeld,
    reasons,
    violations,
    owaspTags: Array.from(tags),
    riskAssessment,
    escalatedByRiskModel,
  };
}
