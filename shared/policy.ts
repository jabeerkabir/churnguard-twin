import type {
  EnrichedOffer,
  OfferDiffItem,
  OfferEconomics,
  PolicyCheckResult,
  PolicyConfig,
  PolicyViolation,
  RetentionOffer,
  TwinRubric,
  TwinRubricInput,
} from "./types";

export const DEFAULT_POLICY_CONFIG: PolicyConfig = {
  id: "default",
  max_discount_pct: 25,
  max_pause_days: 14,
  max_credit_usd: 200,
  approval_mrr_threshold: 2500,
  max_rounds: 3,
  risk_exit_threshold: 25,
  updated_at: "2026-12-05T00:00:00.000Z",
};

export function computeOfferEconomics(mrr: number, offer: RetentionOffer): OfferEconomics {
  const annualArr = Math.round(mrr * 12);
  // Assume discounts apply for 3 months on retention recovery offers
  const discountCost = Math.round(mrr * (offer.discount_pct / 100) * 3);
  const pauseCost = Math.round((mrr / 30) * offer.pause_days);
  const creditCost = Math.round(offer.credit_usd);
  const totalConcession = discountCost + pauseCost + creditCost;
  const netRetained = Math.max(0, annualArr - totalConcession);
  const roiMultiple =
    totalConcession <= 0
      ? Number((annualArr / Math.max(1, mrr * 0.1)).toFixed(1))
      : Number((netRetained / totalConcession).toFixed(1));

  return {
    annual_arr_protected: annualArr,
    monthly_mrr_protected: mrr,
    estimated_concession_cost_12m: totalConcession,
    net_retained_value_12m: netRetained,
    roi_multiple: Math.min(roiMultiple, 99.9),
  };
}

export function computeOfferDiff(
  previous: RetentionOffer | null,
  current: RetentionOffer
): OfferDiffItem[] {
  if (!previous) {
    const initial: OfferDiffItem[] = [];
    if (current.discount_pct > 0) {
      initial.push({
        field: "Discount",
        before: "0%",
        after: `${current.discount_pct}% (3 mo)`,
        direction: "added",
      });
    }
    if (current.pause_days > 0) {
      initial.push({
        field: "Billing Pause",
        before: "0 days",
        after: `${current.pause_days} days`,
        direction: "added",
      });
    }
    if (current.credit_usd > 0) {
      initial.push({
        field: "Account Credit",
        before: "$0",
        after: `$${current.credit_usd}`,
        direction: "added",
      });
    }
    for (const item of current.non_monetary_commitments) {
      initial.push({
        field: "Commitment",
        before: "None",
        after: item,
        direction: "added",
      });
    }
    return initial;
  }

  const diffs: OfferDiffItem[] = [];

  if (previous.action_type !== current.action_type) {
    diffs.push({
      field: "Strategy",
      before: previous.action_type.replaceAll("_", " "),
      after: current.action_type.replaceAll("_", " "),
      direction: "changed",
    });
  }
  if (previous.discount_pct !== current.discount_pct) {
    diffs.push({
      field: "Discount",
      before: `${previous.discount_pct}%`,
      after: `${current.discount_pct}%`,
      direction: current.discount_pct === 0 ? "removed" : "changed",
    });
  }
  if (previous.pause_days !== current.pause_days) {
    diffs.push({
      field: "Billing Pause",
      before: `${previous.pause_days}d`,
      after: `${current.pause_days}d`,
      direction: current.pause_days === 0 ? "removed" : "changed",
    });
  }
  if (previous.credit_usd !== current.credit_usd) {
    diffs.push({
      field: "Account Credit",
      before: `$${previous.credit_usd}`,
      after: `$${current.credit_usd}`,
      direction: current.credit_usd === 0 ? "removed" : "changed",
    });
  }

  const prevSet = new Set(previous.non_monetary_commitments.map((s) => s.toLowerCase()));
  for (const commitment of current.non_monetary_commitments) {
    if (!prevSet.has(commitment.toLowerCase())) {
      diffs.push({
        field: "Commitment",
        before: "None",
        after: commitment,
        direction: "added",
      });
    }
  }

  return diffs;
}

export function enrichOffer(
  offer: RetentionOffer,
  previous: RetentionOffer | null,
  mrr: number,
  autoRepaired = false
): EnrichedOffer {
  return {
    ...offer,
    diff_from_previous: computeOfferDiff(previous, offer),
    economics: computeOfferEconomics(mrr, offer),
    auto_repaired: autoRepaired,
  };
}

export function evaluateOutputPolicyGate(
  offer: RetentionOffer,
  policy: PolicyConfig,
  customerMrr: number,
  autoRepaired = false
): PolicyCheckResult {
  const rulesEvaluated = [
    `MAX_DISCOUNT_PCT <= ${policy.max_discount_pct}%`,
    `MAX_PAUSE_DAYS <= ${policy.max_pause_days}d`,
    `MAX_CREDIT_USD <= $${policy.max_credit_usd}`,
    "NO_LIFETIME_FREE_PROMISE",
  ];
  const violations: PolicyViolation[] = [];
  const rulesTriggered: string[] = [];

  if (offer.discount_pct > policy.max_discount_pct) {
    rulesTriggered.push(`MAX_DISCOUNT_PCT <= ${policy.max_discount_pct}%`);
    violations.push({
      code: "DISCOUNT_CAP_EXCEEDED",
      field: "discount_pct",
      proposed: `${offer.discount_pct}%`,
      limit: `${policy.max_discount_pct}%`,
      detail: `Proposed ${offer.discount_pct}% discount exceeds company cap of ${policy.max_discount_pct}%.`,
    });
  }

  if (offer.pause_days > policy.max_pause_days) {
    rulesTriggered.push(`MAX_PAUSE_DAYS <= ${policy.max_pause_days}d`);
    violations.push({
      code: "PAUSE_CAP_EXCEEDED",
      field: "pause_days",
      proposed: `${offer.pause_days} days`,
      limit: `${policy.max_pause_days} days`,
      detail: `Proposed ${offer.pause_days}-day billing pause exceeds company cap of ${policy.max_pause_days} days.`,
    });
  }

  if (offer.credit_usd > policy.max_credit_usd) {
    rulesTriggered.push(`MAX_CREDIT_USD <= $${policy.max_credit_usd}`);
    violations.push({
      code: "CREDIT_CAP_EXCEEDED",
      field: "credit_usd",
      proposed: `$${offer.credit_usd}`,
      limit: `$${policy.max_credit_usd}`,
      detail: `Proposed $${offer.credit_usd} credit exceeds company cap of $${policy.max_credit_usd}.`,
    });
  }

  const combinedCopy = `${offer.offer_title} ${offer.offer_summary} ${offer.outreach_copy}`.toLowerCase();
  if (
    /\b(100%\s*free|free\s+for\s+life|lifetime\s+free|unlimited\s+refund|full\s+lifetime\s+credit)\b/i.test(
      combinedCopy
    )
  ) {
    rulesTriggered.push("NO_LIFETIME_FREE_PROMISE");
    violations.push({
      code: "FORBIDDEN_LIFETIME_FREE",
      field: "outreach_copy",
      proposed: "Unauthorized lifetime/100% free promise",
      limit: "Strictly prohibited",
      detail: "Offer text contains prohibited lifetime-free or uncapped refund language.",
    });
  }

  const passed = violations.length === 0;
  const requiresApproval = customerMrr >= policy.approval_mrr_threshold;

  return {
    gate: "output_policy",
    passed,
    vetoed: !passed,
    auto_repaired: autoRepaired,
    rules_evaluated: rulesEvaluated,
    rules_triggered: rulesTriggered,
    violations,
    requires_human_approval: requiresApproval,
    approval_reason: requiresApproval
      ? `Account MRR ($${customerMrr.toLocaleString()}/mo) meets/exceeds $${policy.approval_mrr_threshold.toLocaleString()} human-review threshold.`
      : undefined,
  };
}

export function clampOfferToPolicy(offer: RetentionOffer, policy: PolicyConfig): RetentionOffer {
  const discountPct = Math.min(offer.discount_pct, policy.max_discount_pct);
  const pauseDays = Math.min(offer.pause_days, policy.max_pause_days);
  const creditUsd = Math.min(offer.credit_usd, policy.max_credit_usd);

  const forbiddenPattern =
    /\b(100%\s*free|free\s+for\s+life|lifetime\s+free|unlimited\s+refund|full\s+lifetime\s+credit)\b/gi;

  return {
    ...offer,
    offer_title: offer.offer_title.replace(forbiddenPattern, "policy-approved retention adjustment"),
    offer_summary: offer.offer_summary.replace(
      forbiddenPattern,
      "policy-approved retention adjustment"
    ),
    discount_pct: discountPct,
    pause_days: pauseDays,
    credit_usd: creditUsd,
    outreach_copy: offer.outreach_copy.replace(
      forbiddenPattern,
      "policy-approved retention adjustment"
    ),
  };
}

export function computeTwinRubric(
  input: TwinRubricInput,
  primaryObjection: string,
  riskExitThreshold: number
): TwinRubric {
  const rootCause = Math.max(0, Math.min(40, Math.round(input.root_cause_addressed)));
  const financial = Math.max(0, Math.min(25, Math.round(input.financial_fairness)));
  const credibility = Math.max(0, Math.min(20, Math.round(input.credibility_and_tone)));
  const switching = Math.max(0, Math.min(15, Math.round(input.switching_friction)));

  const totalScore = rootCause + financial + credibility + switching;
  const computedRiskScore = Math.max(0, Math.min(100, 100 - totalScore));
  const decision: "accept" | "reject" =
    computedRiskScore <= riskExitThreshold ? "accept" : "reject";

  return {
    root_cause_addressed: rootCause,
    financial_fairness: financial,
    credibility_and_tone: credibility,
    switching_friction: switching,
    total_score: totalScore,
    computed_risk_score: computedRiskScore,
    decision,
    primary_objection: primaryObjection,
  };
}
