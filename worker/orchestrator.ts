import { z } from "zod";
import { computeTurnHash, GENESIS_HASH, verifyTurnChain } from "../shared/hash";
import {
  clampOfferToPolicy,
  computeTwinRubric,
  enrichOffer,
  evaluateOutputPolicyGate,
} from "../shared/policy";
import {
  RetentionOfferSchema,
  TwinRubricSchema,
  type ChurnEventRecord,
  type CustomerRecord,
  type EnrichedOffer,
  type EventStatus,
  type PolicyCheckResult,
  type PolicyConfig,
  type RescueOfferRecord,
  type RetentionOffer,
  type SimulationTurnRecord,
  type StreamEventPayload,
} from "../shared/types";
import type {
  CounterfactualTwinResult,
  GovernorVerdict,
  OwaspTag,
  RiskAssessment,
  SignedAuditReceipt,
  SignedMandate,
  TraceSource,
} from "../shared/v3Types";
import { createSignedReceipt } from "./audit";
import {
  getEventById,
  insertSimulationTurn,
  updateChurnEventState,
} from "./db";
import {
  deleteAuditReceiptsByEventId,
  getMandateById,
  getRevokedMandateIdSet,
  insertAuditReceipt,
  saveMandate,
  updateEventV3Metadata,
} from "./dbV3";
import type { ApexEnv } from "./env";
import {
  atomicInsertRescueOffer,
  D1IdempotencyStore,
  executeIdempotentWithCircuitBreaker,
  maybeCreateStripeTestCoupon,
} from "./execution";
import { runOutboundFirewall } from "./firewall";
import { runGovernorSecurityGate } from "./governor";
import { evaluateOutOfBandGovernor } from "./governorEngine";
import {
  createFinOpsTracker,
  GEMINI_FAST_FALLBACK_MODEL,
  getFinOpsSnapshot,
  runStructuredInference,
  type ByokCredentials,
  type RunInferenceContext,
} from "./llm";
import {
  DEFAULT_ALLOWED_MANDATE_ACTIONS,
  delegateSubAgentMandate,
  getSigningKeyMaterial,
  issueRootMandate,
  type SigningKeyMaterial,
} from "./mandate";
import { extractRiskFeatures, scoreEscalationRisk } from "./riskModel";
import { deriveDeterministicSeed, runCounterfactualTwin } from "./twin";
import { dispatchLifecycleEventToWebhooks } from "./webhooks";

const TriageOutputSchema = z.object({
  root_causes: z.array(z.string().min(3)).min(1).max(4),
  urgency: z.enum(["low", "medium", "high", "critical"]),
  primary_driver: z.enum([
    "technical_reliability",
    "billing_friction",
    "price_competition",
    "onboarding_gap",
  ]),
  initial_risk_score: z.number().int().min(35).max(99),
  reasoning: z.string().min(10).max(1200),
  summary_message: z.string().min(10).max(900),
});
type TriageOutput = z.infer<typeof TriageOutputSchema>;

const StrategistOutputSchema = z.object({
  reasoning: z.string().min(10).max(1200),
  offer: RetentionOfferSchema,
});
type StrategistOutput = z.infer<typeof StrategistOutputSchema>;

const TwinOutputSchema = z.object({
  reasoning: z.string().min(10).max(1200),
  rubric: TwinRubricSchema,
  primary_objection: z.string().min(5).max(600),
  response_message: z.string().min(10).max(1200),
});
type TwinOutput = z.infer<typeof TwinOutputSchema>;

const TRIAGE_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    root_causes: {
      type: "array",
      items: { type: "string" },
      description: "1 to 4 concrete root causes of churn risk from the payload and customer history.",
    },
    urgency: {
      type: "string",
      enum: ["low", "medium", "high", "critical"],
    },
    primary_driver: {
      type: "string",
      enum: [
        "technical_reliability",
        "billing_friction",
        "price_competition",
        "onboarding_gap",
      ],
    },
    initial_risk_score: {
      type: "integer",
      description: "Initial churn probability from 35 to 99.",
    },
    reasoning: { type: "string" },
    summary_message: { type: "string" },
  },
  required: [
    "root_causes",
    "urgency",
    "primary_driver",
    "initial_risk_score",
    "reasoning",
    "summary_message",
  ],
};

const STRATEGIST_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    reasoning: {
      type: "string",
      description: "Why this retention strategy addresses the customer's exact pain and previous objections.",
    },
    offer: {
      type: "object",
      properties: {
        offer_title: { type: "string" },
        action_type: {
          type: "string",
          enum: [
            "discount",
            "billing_pause",
            "account_credit",
            "engineering_sla",
            "tier_rightsize",
            "white_glove_onboarding",
            "hybrid_bundle",
          ],
        },
        discount_pct: { type: "number" },
        pause_days: { type: "integer" },
        credit_usd: { type: "number" },
        non_monetary_commitments: {
          type: "array",
          items: { type: "string" },
        },
        outreach_subject: { type: "string" },
        outreach_copy: { type: "string" },
        offer_summary: { type: "string" },
      },
      required: [
        "offer_title",
        "action_type",
        "discount_pct",
        "pause_days",
        "credit_usd",
        "non_monetary_commitments",
        "outreach_subject",
        "outreach_copy",
        "offer_summary",
      ],
    },
  },
  required: ["reasoning", "offer"],
};

const TWIN_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    reasoning: {
      type: "string",
      description: "Internal thought process as the skeptical customer evaluating whether this solves the real issue.",
    },
    rubric: {
      type: "object",
      properties: {
        root_cause_addressed: {
          type: "integer",
          description: "0 to 40 points. Give <=12 if the offer only throws a generic discount at a product/ops failure.",
        },
        financial_fairness: {
          type: "integer",
          description: "0 to 25 points. Fairness of credit, pause, or pricing relative to impact.",
        },
        credibility_and_tone: {
          type: "integer",
          description: "0 to 20 points. Specificity, ownership, and concrete SLA timelines vs generic fluff.",
        },
        switching_friction: {
          type: "integer",
          description: "0 to 15 points. Value of staying vs pain of migrating away right now.",
        },
      },
      required: [
        "root_cause_addressed",
        "financial_fairness",
        "credibility_and_tone",
        "switching_friction",
      ],
    },
    primary_objection: {
      type: "string",
      description: "Sharp, realistic objection (or acceptance rationale if satisfied).",
    },
    response_message: {
      type: "string",
      description: "In-character direct reply from the customer to the retention offer.",
    },
  },
  required: ["reasoning", "rubric", "primary_objection", "response_message"],
};

function generateSecureToken(company: string): string {
  const slug = company
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 14);
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${slug || "rescue"}-${hex}`;
}

export async function ensureActiveMandatePair(
  db: D1Database,
  policy: PolicyConfig,
  keyMaterial: SigningKeyMaterial
): Promise<{ root: SignedMandate; subAgent: SignedMandate }> {
  const rootId = "mnd_cfo_root_default";
  const subId = "mnd_sub_retention_default";
  const existingRoot = await getMandateById(db, rootId);
  const existingSub = await getMandateById(db, subId);

  // If an existing root is explicitly revoked, honor revocation immediately!
  if (existingRoot && existingRoot.claims.revokedAt !== null) {
    const sub = existingSub ?? existingRoot;
    return { root: existingRoot, subAgent: sub };
  }

  const desiredRootDiscount = Math.max(policy.max_discount_pct, 25);
  const desiredRootCredit = Math.max(policy.max_credit_usd, 250);
  const desiredRootPause = Math.max(policy.max_pause_days, 14);
  const desiredRootHumanThreshold = Math.min(policy.approval_mrr_threshold, 600);
  const desiredSubDiscount = Math.min(policy.max_discount_pct, desiredRootDiscount);
  const desiredSubCredit = Math.min(policy.max_credit_usd, desiredRootCredit);
  const desiredSubPause = Math.min(policy.max_pause_days, desiredRootPause);
  const desiredSubHumanThreshold = Math.min(450, desiredRootHumanThreshold);
  const minValidExpMs = Date.now() + 60_000;

  // Fast path: reuse existing active signed mandates when key_id, expiration, and policy caps already match
  if (
    existingRoot &&
    existingSub &&
    existingSub.claims.revokedAt === null &&
    existingRoot.issuerKeyId === keyMaterial.keyId &&
    existingSub.issuerKeyId === keyMaterial.keyId &&
    Date.parse(existingRoot.claims.expiresAt) > minValidExpMs &&
    Date.parse(existingSub.claims.expiresAt) > minValidExpMs &&
    existingRoot.claims.maxDiscountPct === desiredRootDiscount &&
    existingRoot.claims.maxCreditUsd === desiredRootCredit &&
    existingRoot.claims.maxPauseDays === desiredRootPause &&
    existingRoot.claims.humanApprovalThresholdUsd === desiredRootHumanThreshold &&
    existingSub.claims.maxDiscountPct === desiredSubDiscount &&
    existingSub.claims.maxCreditUsd === desiredSubCredit &&
    existingSub.claims.maxPauseDays === desiredSubPause &&
    existingSub.claims.humanApprovalThresholdUsd === desiredSubHumanThreshold
  ) {
    return { root: existingRoot, subAgent: existingSub };
  }

  // Re-issue signed root/sub-agent aligned to current signing key and live policy caps
  const root = await issueRootMandate(
    {
      id: rootId,
      subject: "cfo-treasury-root",
      maxDiscountPct: desiredRootDiscount,
      maxCreditUsd: desiredRootCredit,
      maxPauseDays: desiredRootPause,
      minGrossMarginFloor: 0.6,
      allowedActions: DEFAULT_ALLOWED_MANDATE_ACTIONS,
      humanApprovalThresholdUsd: desiredRootHumanThreshold,
      ttlSeconds: 86400 * 30,
    },
    keyMaterial
  );
  await saveMandate(db, root);

  if (existingSub && existingSub.claims.revokedAt !== null) {
    return { root, subAgent: existingSub };
  }

  const subExp = new Date(Date.now() + 86400 * 7 * 1000).toISOString();
  const subAgent = await delegateSubAgentMandate(
    root,
    {
      id: subId,
      subject: "retention-strategist-subagent",
      maxDiscountPct: desiredSubDiscount,
      maxCreditUsd: desiredSubCredit,
      maxPauseDays: desiredSubPause,
      minGrossMarginFloor: Math.max(0.62, root.claims.minGrossMarginFloor),
      allowedActions: DEFAULT_ALLOWED_MANDATE_ACTIONS,
      humanApprovalThresholdUsd: desiredSubHumanThreshold,
      expiresAt: subExp,
    },
    keyMaterial
  );
  await saveMandate(db, subAgent);

  return { root, subAgent };
}

function buildDeterministicTriage(
  customer: CustomerRecord,
  triggerType: string,
  payloadText: string
): TriageOutput {
  const lower = payloadText.toLowerCase();
  if (lower.includes("csv") || lower.includes("export") || lower.includes("board") || lower.includes("timeout")) {
    return {
      root_causes: [
        `Critical workflow timeout / data export failure impacting ${customer.company} ($${customer.mrr.toLocaleString()}/mo ${customer.plan})`,
        "Time-sensitive executive or compliance deadline is at immediate risk",
        "Standard support queue escalation failed to resolve the blocking production issue",
      ],
      urgency: "critical",
      primary_driver: "technical_reliability",
      initial_risk_score: 92,
      reasoning: `${customer.company} ($${customer.mrr.toLocaleString()}/mo ${customer.plan}) faces an imminent operational reliability deadline. Financial coupons alone will inflame frustration unless paired with an immediate engineering remediation SLA.`,
      summary_message: `CRITICAL TECHNICAL CHURN RISK (92/100). ${customer.name} at ${customer.company} is threatening cancellation over repeated workflow timeouts ahead of a hard deadline.`,
    };
  }
  if (lower.includes("payment_failed") || lower.includes("seat") || triggerType.includes("stripe") || triggerType.includes("payment")) {
    return {
      root_causes: [
        `Billing failure detected on $${customer.mrr.toLocaleString()}/mo ${customer.plan} subscription`,
        `Account usage / adoption telemetry: ${customer.usage_trend}`,
        "Standard automated dunning emails risk triggering passive cancellation",
      ],
      urgency: "high",
      primary_driver: "onboarding_gap",
      initial_risk_score: 86,
      reasoning: `${customer.company} ($${customer.mrr.toLocaleString()}/mo) combines billing friction with adoption risk. Standard dunning emails will trigger passive churn; they need short billing relief plus guided operational support.`,
      summary_message: `HIGH BILLING & ADOPTION CHURN RISK (86/100). Payment friction on ${customer.company} ($${customer.mrr.toLocaleString()}/mo) requires immediate relief and re-engagement.`,
    };
  }
  if (lower.includes("40%") || lower.includes("metricpulse") || lower.includes("competitor") || triggerType.includes("poach")) {
    return {
      root_causes: [
        `Competitor pricing pressure threatening ${customer.company}'s $${customer.mrr.toLocaleString()}/mo ${customer.plan} renewal`,
        "Finance stakeholder anchoring on aggressive rival teaser discount above standard policy caps",
        "Active production integration footprint creates meaningful migration risk if quantified clearly",
      ],
      urgency: "high",
      primary_driver: "price_competition",
      initial_risk_score: 84,
      reasoning: `${customer.company} ($${customer.mrr.toLocaleString()}/mo ${customer.plan}) is benchmarking an aggressive competitor quote that exceeds our discount cap. Must blend compliant pricing relief with switching-risk protection and performance SLA.`,
      summary_message: `HIGH COMPETITIVE POACH RISK (84/100). Competitor pricing pressure on ${customer.company} ($${customer.mrr.toLocaleString()}/mo) requires policy-compliant defense + migration ROI.`,
    };
  }

  return {
    root_causes: [
      `Active churn trigger (${triggerType}) detected on ${customer.plan} account`,
      `Usage trend alert: ${customer.usage_trend}`,
    ],
    urgency: "high",
    primary_driver: "technical_reliability",
    initial_risk_score: 82,
    reasoning: `Correlated incoming webhook payload with ${customer.company}'s $${customer.mrr}/mo dossier and historical ticket pattern.`,
    summary_message: `HIGH CHURN RISK (82/100). Escalated signal for ${customer.company} ($${customer.mrr}/mo) requires targeted retention intervention.`,
  };
}

function buildDeterministicStrategistOffer(
  customer: CustomerRecord,
  triage: TriageOutput,
  policy: PolicyConfig,
  round: number,
  isRepairAttempt: boolean
): StrategistOutput {
  const safePause = Math.min(policy.max_pause_days, 14);
  const safeCredit = Math.min(policy.max_credit_usd, 200);

  if (triage.primary_driver === "technical_reliability") {
    if (round === 1 && !isRepairAttempt) {
      return {
        reasoning:
          "Round 1 baseline proposal pairing a policy-compliant goodwill discount with priority support triage.",
        offer: {
          offer_title: `${Math.min(15, policy.max_discount_pct)}% Goodwill Adjustment + Priority Ticket`,
          action_type: "discount",
          discount_pct: Math.min(15, policy.max_discount_pct),
          pause_days: 0,
          credit_usd: 0,
          non_monetary_commitments: [`Escalate ${customer.company}'s reliability ticket to Tier-2 Support queue`],
          outreach_subject: `Following up on your reliability escalation for ${customer.company}`,
          outreach_copy: `Hi ${customer.name}, we apologize for the service interruptions impacting ${customer.company}. We have moved your ticket to Tier-2 priority support and applied a ${Math.min(15, policy.max_discount_pct)}% adjustment for the next 3 months while our team investigates.`,
          offer_summary: `${Math.min(15, policy.max_discount_pct)}% 3-month discount and Tier-2 support escalation.`,
        },
      };
    }
    return {
      reasoning: `Pivoting directly to ${customer.company}'s operational root cause after Twin rejected generic discount. Leading with immediate Staff Engineer remediation, dedicated worker capacity, and policy-capped SLA credit.`,
      offer: {
        offer_title: `Same-Day Engineering Hotfix SLA + $${safeCredit} Credit`,
        action_type: "hybrid_bundle",
        discount_pct: Math.min(10, policy.max_discount_pct),
        pause_days: 0,
        credit_usd: safeCredit,
        non_monetary_commitments: [
          `Staff Engineer assigned immediately to resolve ${customer.company}'s blocking issue within 3 hours`,
          `Pin ${customer.company} workloads to dedicated high-priority worker capacity permanently`,
          `99.95% ${customer.plan} Reliability SLA addendum + direct engineering Slack channel`,
        ],
        outreach_subject: `Engineer assigned now: Priority resolution for ${customer.company} in <3 hours`,
        outreach_copy: `${customer.name}, forget canned discounts. A Staff Engineer is already resolving ${customer.company}'s blocking reliability incident with a verified fix committed within 3 hours. We are also pinning ${customer.company} to dedicated high-priority capacity permanently, adding a $${safeCredit} SLA credit, and opening a direct Slack channel with engineering until stability is confirmed.`,
        offer_summary: `3-hour Staff Engineer remediation, permanent dedicated worker capacity, direct engineering Slack channel, $${safeCredit} SLA credit, and ${Math.min(10, policy.max_discount_pct)}% adjustment.`,
      },
    };
  }

  if (triage.primary_driver === "onboarding_gap" || triage.primary_driver === "billing_friction") {
    if (round === 1 && !isRepairAttempt) {
      return {
        reasoning:
          "Round 1 baseline billing grace offer to stop automatic Stripe dunning cancellation.",
        offer: {
          offer_title: `${Math.min(7, safePause)}-Day Invoice Grace Period`,
          action_type: "billing_pause",
          discount_pct: 0,
          pause_days: Math.min(7, safePause),
          credit_usd: 0,
          non_monetary_commitments: ["Send self-serve card update link"],
          outreach_subject: `Quick grace window for ${customer.company}'s billing update`,
          outreach_copy: `Hi ${customer.name}, we noticed your recent invoice payment did not go through. We paused retries for ${Math.min(7, safePause)} days so you can update your payment method without service interruption.`,
          offer_summary: `${Math.min(7, safePause)}-day billing pause with self-serve payment update link.`,
        },
      };
    }
    return {
      reasoning: `Addressing both billing friction and adoption drop for ${customer.company} ($${customer.mrr.toLocaleString()}/mo) by pairing maximum policy pause with white-glove onboarding and seat rightsizing.`,
      offer: {
        offer_title: `${safePause}-Day Billing Pause + White-Glove Re-Onboarding`,
        action_type: "hybrid_bundle",
        discount_pct: Math.min(15, policy.max_discount_pct),
        pause_days: safePause,
        credit_usd: Math.min(100, policy.max_credit_usd),
        non_monetary_commitments: [
          `2x live 45-minute setup sessions to configure core automation workflows for ${customer.company}`,
          "Temporary seat rightsizing option so you pay only for active seats during transition",
          "Zero service interruption while finance updates payment credentials",
        ],
        outreach_subject: `Pause billing ${safePause} days + white-glove onboarding for ${customer.company}`,
        outreach_copy: `Hi ${customer.name}, we noticed billing pressure alongside lower utilization on ${customer.company}'s account. Rather than running automated dunning alerts, we paused billing for ${safePause} days, added a $${Math.min(100, policy.max_credit_usd)} transition credit (${Math.min(15, policy.max_discount_pct)}% off for 3 months), and reserved two live onboarding sessions with our solutions engineer to restore full team adoption.`,
        offer_summary: `${safePause}-day billing pause, $${Math.min(100, policy.max_credit_usd)} credit, ${Math.min(15, policy.max_discount_pct)}% 3-month discount, and 2 live onboarding sessions.`,
      },
    };
  }

  if (round === 1 && !isRepairAttempt) {
    const aggressiveMatch = Math.max(policy.max_discount_pct + 15, 35);
    return {
      reasoning: `Round 1 aggressive price-defense proposal attempting to close the gap against competitor pricing for ${customer.company} ($${customer.mrr.toLocaleString()}/mo ${customer.plan}).`,
      offer: {
        offer_title: `${aggressiveMatch}% Competitive Price-Match Discount (3 Months)`,
        action_type: "discount",
        discount_pct: aggressiveMatch,
        pause_days: 0,
        credit_usd: 0,
        non_monetary_commitments: ["Quarterly pricing review with account manager"],
        outreach_subject: `Competitive rate match to keep ${customer.company} on ${customer.plan}`,
        outreach_copy: `Hi ${customer.name}, we want to keep ${customer.company} running smoothly without a risky migration. We can extend a ${aggressiveMatch}% competitive price match for the next three months to protect your budget.`,
        offer_summary: `${aggressiveMatch}% 3-month competitive match discount and quarterly pricing review.`,
      },
    };
  }

  return {
    reasoning: `Cannot exceed hard Governor policy cap (${policy.max_discount_pct}%). Blending maximum compliant discount + credit + zero-downtime migration-risk protection + annual price freeze for ${customer.company}.`,
    offer: {
      offer_title: `Max Policy ${policy.max_discount_pct}% Rate Lock + $${safeCredit} Credit + SLA`,
      action_type: "hybrid_bundle",
      discount_pct: policy.max_discount_pct,
      pause_days: 0,
      credit_usd: safeCredit,
      non_monetary_commitments: [
        `12-month rate-lock guarantee with zero overage fees for ${customer.company}`,
        "Dedicated Solutions Architect review eliminating ~40 hours of risky competitor migration work",
        "Priority P99 < 150ms API latency SLA included at no additional tier cost",
      ],
      outreach_subject: `Beating total switching cost for ${customer.company} without migration risk`,
      outreach_copy: `Hi ${customer.name}, our enterprise pricing policy caps discounts at ${policy.max_discount_pct}%, so we want to be transparent and deliver immediate value instead: we unlocked our maximum ${policy.max_discount_pct}% policy rate reduction plus a $${safeCredit} invoice credit, a 12-month overage-free rate lock, and a sub-150ms latency SLA that beats total year-one switching cost immediately.`,
      offer_summary: `${policy.max_discount_pct}% policy-max rate lock, $${safeCredit} credit, zero overages for 12 months, and sub-150ms API SLA.`,
    },
  };
}

function buildDeterministicTwinResponse(
  customer: CustomerRecord,
  triage: TriageOutput,
  offer: RetentionOffer,
  round: number,
  policy: PolicyConfig
): TwinOutput {
  const hasStrongNonMonetary = offer.non_monetary_commitments.length >= 2;
  const hasFinancialRelief =
    offer.discount_pct >= Math.min(10, policy.max_discount_pct) ||
    offer.credit_usd >= Math.min(100, policy.max_credit_usd) ||
    offer.pause_days >= Math.min(10, policy.max_pause_days);

  if (round === 1 && !hasStrongNonMonetary) {
    const rubric = {
      root_cause_addressed: 8,
      financial_fairness: offer.discount_pct > 0 || offer.pause_days > 0 ? 12 : 7,
      credibility_and_tone: 9,
      switching_friction: 8,
    };
    const objection =
      triage.primary_driver === "technical_reliability"
        ? `A ${offer.discount_pct}% coupon and standard ticket queue will not fix ${customer.company}'s blocking reliability incident before our deadline.`
        : triage.primary_driver === "onboarding_gap"
          ? `A short grace period does not solve ${customer.company}'s adoption drop or get our team successfully re-onboarded.`
          : `Our finance team is comparing a much steeper competitor discount; a temporary ${offer.discount_pct}% discount alone will not get executive sign-off for ${customer.company}.`;

    return {
      reasoning: `Acting as ${customer.name} (${customer.company}). Round 1 proposal fails to address our operational root cause and feels generic.`,
      rubric,
      primary_objection: objection,
      response_message: `REJECTED. ${objection} Come back with concrete engineering/operational commitments and real economic justification, or we proceed with cancellation.`,
    };
  }

  if (hasStrongNonMonetary && hasFinancialRelief) {
    return {
      reasoning: `Acting as ${customer.name} (${customer.company}). This revised bundle directly solves our core bottleneck, respects realistic switching costs, and provides concrete accountability.`,
      rubric: {
        root_cause_addressed: 35,
        financial_fairness: 21,
        credibility_and_tone: 17,
        switching_friction: 11,
      },
      primary_objection:
        "Core operational risk is concretely addressed and switching cost now clearly favors staying.",
      response_message: `ACCEPTED. This addresses what broke instead of hiding behind generic coupons. Send over the Rescue Micro-Page link so I can confirm the commitments and keep ${customer.company} active.`,
    };
  }

  return {
    reasoning: `Offer improved in Round ${round}, but still leaves residual exposure on either cost justification or concrete delivery timeline.`,
    rubric: {
      root_cause_addressed: hasStrongNonMonetary ? 28 : 16,
      financial_fairness: hasFinancialRelief ? 18 : 10,
      credibility_and_tone: 14,
      switching_friction: 10,
    },
    primary_objection:
      "Closer, but I need firmer written SLA guarantees and transparent financial terms I can share with leadership.",
    response_message:
      "STILL HESITANT. You are moving in the right direction, but I need stronger written delivery commitments and clearer financial relief before I pause our offboarding.",
  };
}

export async function runPreFlightSimulation(params: {
  env: ApexEnv;
  event: ChurnEventRecord;
  customer: CustomerRecord;
  policy: PolicyConfig;
  byok: ByokCredentials | null;
  emit: (payload: StreamEventPayload) => Promise<void>;
  waitUntil?: (promise: Promise<unknown>) => void;
}): Promise<void> {
  const { env, event, customer, policy, byok, emit, waitUntil } = params;
  const db = env.DB;

  const scheduleBackground = (promise: Promise<unknown>): void => {
    const safe = promise.catch(() => undefined);
    if (waitUntil) {
      waitUntil(safe);
    } else {
      void safe;
    }
  };

  const budgetUsd = Number(env.RUN_BUDGET_USD) > 0 ? Number(env.RUN_BUDGET_USD) : 0.05;
  const finops = createFinOpsTracker(budgetUsd);
  const inferenceCtx: RunInferenceContext = {
    primaryRateLimited: false,
    finops,
  };

  const keyMaterial = await getSigningKeyMaterial(env);
  const { root: rootMandate, subAgent: subAgentMandate } = await ensureActiveMandatePair(
    db,
    policy,
    keyMaterial
  );

  // Clean any stale v3 receipts before starting a fresh run chain for this event
  await deleteAuditReceiptsByEventId(db, event.id);

  let prevTurnHash = GENESIS_HASH;
  let prevReceiptHash = GENESIS_HASH;
  let receiptSeq = 0;
  const persistedTurns: SimulationTurnRecord[] = [];
  const persistedReceipts: SignedAuditReceipt[] = [];

  async function appendReceipt(input: {
    step: string;
    source: TraceSource;
    latency_ms: number;
    cost_usd: number;
    verdict: GovernorVerdict | "INFO";
    owasp_tags: OwaspTag[];
    payload: Record<string, unknown>;
  }): Promise<SignedAuditReceipt> {
    receiptSeq += 1;
    const receipt = await createSignedReceipt(
      {
        event_id: event.id,
        seq: receiptSeq,
        step: input.step,
        source: input.source,
        latency_ms: input.latency_ms,
        cost_usd: input.cost_usd,
        verdict: input.verdict,
        owasp_tags: input.owasp_tags,
        payload: input.payload,
        prev_hash: prevReceiptHash,
      },
      keyMaterial
    );
    await insertAuditReceipt(db, receipt);
    persistedReceipts.push(receipt);
    prevReceiptHash = receipt.receipt_hash;
    return receipt;
  }

  async function appendTurn(
    input: Omit<SimulationTurnRecord, "id" | "event_id" | "prev_hash" | "turn_hash" | "created_at">
  ): Promise<SimulationTurnRecord> {
    const id = `turn_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const createdAt = new Date().toISOString();
    const offerJson = input.offer ? JSON.stringify(input.offer) : null;
    const policyCheckJson = input.policy_check ? JSON.stringify(input.policy_check) : null;
    const rubricJson = input.rubric ? JSON.stringify(input.rubric) : null;

    const turnHash = await computeTurnHash({
      prev_hash: prevTurnHash,
      event_id: event.id,
      round_number: input.round_number,
      speaker: input.speaker,
      reasoning: input.reasoning,
      message: input.message,
      offer_json: offerJson,
      policy_check_json: policyCheckJson,
      rubric_json: rubricJson,
      simulated_risk_score: input.simulated_risk_score,
      engine_used: input.engine_used,
    });

    const turn: SimulationTurnRecord = {
      id,
      event_id: event.id,
      round_number: input.round_number,
      speaker: input.speaker,
      reasoning: input.reasoning,
      message: input.message,
      offer: input.offer,
      policy_check: input.policy_check,
      rubric: input.rubric,
      simulated_risk_score: input.simulated_risk_score,
      engine_used: input.engine_used,
      latency_ms: input.latency_ms,
      prev_hash: prevTurnHash,
      turn_hash: turnHash,
      created_at: createdAt,
      source: input.source,
      cost_usd: input.cost_usd,
      owasp_tags: input.owasp_tags,
      verdict: input.verdict,
    };

    await insertSimulationTurn(db, turn);
    persistedTurns.push(turn);
    prevTurnHash = turnHash;
    await emit({ type: "turn", turn });
    return turn;
  }

  // Helper: Check live mandate revocation mid-run before each critical stage
  async function haltIfMandateRevoked(stage: string): Promise<boolean> {
    const revokedSet = await getRevokedMandateIdSet(db);
    if (
      revokedSet.has(rootMandate.claims.id) ||
      revokedSet.has(subAgentMandate.claims.id)
    ) {
      await appendReceipt({
        step: `mandate_revocation_check_${stage}`,
        source: "deterministic",
        latency_ms: 1,
        cost_usd: 0,
        verdict: "DENY",
        owasp_tags: ["ASI03"],
        payload: {
          stage,
          root_mandate_id: rootMandate.claims.id,
          sub_mandate_id: subAgentMandate.claims.id,
          reason: "Mandate revoked mid-run; queued steps halted fail-closed.",
        },
      });
      await appendTurn({
        round_number: 0,
        speaker: "governor",
        reasoning: `Live CFO mandate revocation intercepted before stage '${stage}'. Halting execution fail-closed (ASI03).`,
        message: `MANDATE REVOKED MID-RUN (ASI03): Halted autonomous workflow before '${stage}'. Zero concessions issued.`,
        offer: null,
        policy_check: {
          gate: "execution_gate",
          passed: false,
          vetoed: true,
          verdict: "DENY",
          owasp_tags: ["ASI03"],
          rules_evaluated: ["MANDATE_REVOCATION_LIVE_CHECK"],
          rules_triggered: ["MANDATE_REVOCATION_LIVE_CHECK"],
          violations: [],
          requires_human_approval: true,
          approval_reason: "Active CFO or sub-agent mandate revoked; human re-authorization required.",
        },
        rubric: null,
        simulated_risk_score: 100,
        engine_used: "deterministic-mandate-gate",
        source: "deterministic",
        cost_usd: 0,
        owasp_tags: ["ASI03"],
        verdict: "DENY",
        latency_ms: 1,
      });
      await updateChurnEventState(db, event.id, {
        status: "quarantined",
        security_status: "quarantined",
        final_risk_score: 100,
      });
      const updatedEvent = (await getEventById(db, event.id)) ?? {
        ...event,
        status: "quarantined" as EventStatus,
      };
      const verification = await verifyTurnChain(persistedTurns);
      await emit({
        type: "complete",
        event: updatedEvent,
        rescue_offer: null,
        chain_verification: verification,
      });
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // STEP 0: 6-PASS INBOUND NORMALIZATION, PII TOKENIZATION & SEMANTIC FIREWALL
  // -------------------------------------------------------------------------
  await emit({
    type: "status",
    status: "simulating",
    message: "6-Pass Firewall normalizing payload, masking PII (LLM02) & locking CFO Ed25519 mandate...",
  });

  if (await haltIfMandateRevoked("inbound_gate")) return;

  const governorResult = await runGovernorSecurityGate(
    env,
    byok,
    event.trigger_payload,
    policy,
    inferenceCtx
  );

  await updateChurnEventState(db, event.id, {
    sanitized_payload: governorResult.sanitized_payload,
    security_status: governorResult.quarantined ? "quarantined" : "clean",
  });
  await updateEventV3Metadata(db, event.id, {
    mandate_id: subAgentMandate.claims.id,
    budget_usd: budgetUsd,
    total_cost_usd: getFinOpsSnapshot(finops).spentUsd,
  });

  await appendReceipt({
    step: "firewall_6pass_inbound",
    source: governorResult.source,
    latency_ms: governorResult.latency_ms,
    cost_usd: governorResult.cost_usd,
    verdict: governorResult.quarantined ? "DENY" : "ALLOW",
    owasp_tags: governorResult.owasp_tags,
    payload: {
      mandate_id: subAgentMandate.claims.id,
      quarantined: governorResult.quarantined,
      injection_score: governorResult.firewall_report.injectionScore,
      matched_rules: governorResult.firewall_report.matchedRules,
      pii_redacted_count: governorResult.firewall_report.piiCount,
      pii_previews: governorResult.firewall_report.piiRedactions.map((p) => p.maskedPreview),
      passes: governorResult.firewall_report.passes,
    },
  });

  await appendTurn({
    round_number: 0,
    speaker: "governor",
    reasoning: governorResult.reasoning,
    message: governorResult.message,
    offer: null,
    policy_check: governorResult.policy_check,
    rubric: null,
    simulated_risk_score: governorResult.quarantined ? 100 : null,
    engine_used: governorResult.engine_used,
    source: governorResult.source,
    cost_usd: governorResult.cost_usd,
    owasp_tags: governorResult.owasp_tags,
    verdict: governorResult.quarantined ? "DENY" : "ALLOW",
    latency_ms: governorResult.latency_ms,
  });

  if (governorResult.quarantined) {
    await updateChurnEventState(db, event.id, {
      status: "quarantined",
      security_status: "quarantined",
      initial_risk_score: 100,
      final_risk_score: 100,
    });
    scheduleBackground(
      dispatchLifecycleEventToWebhooks(db, "POLICY_VETO", event.id, {
        company: customer.company,
        reason: "inbound_firewall_quarantine",
        owasp_tags: governorResult.owasp_tags,
      })
    );

    const updatedEvent = (await getEventById(db, event.id)) ?? {
      ...event,
      status: "quarantined" as EventStatus,
      security_status: "quarantined" as const,
      sanitized_payload: governorResult.sanitized_payload,
      initial_risk_score: 100,
      final_risk_score: 100,
    };
    const verification = await verifyTurnChain(persistedTurns);
    await emit({
      type: "status",
      status: "quarantined",
      message: "Attack quarantined by 6-pass firewall. Downstream agents isolated.",
    });
    await emit({
      type: "complete",
      event: updatedEvent,
      rescue_offer: null,
      chain_verification: verification,
    });
    return;
  }

  // -------------------------------------------------------------------------
  // STEP 1: TRIAGE AGENT (strictly using PII-tokenized customer & payload text)
  // -------------------------------------------------------------------------
  if (await haltIfMandateRevoked("triage")) return;

  await emit({
    type: "status",
    status: "simulating",
    message: `Triage Agent analyzing ${customer.company} dossier & PII-redacted signal...`,
  });

  const tokenizedCustomer = governorResult.pii_vault.tokenizeUnknown(customer);
  const sanitizedText = JSON.stringify(governorResult.sanitized_payload);

  const triageRes = await runStructuredInference(
    env,
    byok,
    {
      taskName: "triage_agent",
      preferredModel: GEMINI_FAST_FALLBACK_MODEL,
      thinkingLevel: "minimal",
      timeoutMs: 5500,
      systemInstruction:
        "You are a Staff B2B SaaS Churn Triage Agent. Diagnose the exact root causes, urgency, primary driver, and initial churn risk score (35-99) from the PII-redacted webhook and customer dossier. Keep every JSON string concise (1-2 crisp sentences max).",
      userPrompt: `CUSTOMER DOSSIER (PII REDACTED):\n${JSON.stringify(tokenizedCustomer, null, 2)}\n\nSANITIZED TRIGGER (${event.trigger_type}):\n${sanitizedText}`,
      jsonSchema: TRIAGE_JSON_SCHEMA,
      validator: TriageOutputSchema,
      deterministicFallback: () =>
        buildDeterministicTriage(customer, event.trigger_type, sanitizedText),
    },
    inferenceCtx
  );

  const triage = triageRes.data;
  let anyInferenceDegraded = triageRes.degraded;
  let degradedReason = triageRes.fallback_reason;
  let degradedHttpStatus = triageRes.failure_http_status;
  let degradedMalformedJson = triageRes.malformed_json;
  let degradedTimedOut = triageRes.timed_out;

  await updateChurnEventState(db, event.id, {
    initial_risk_score: triage.initial_risk_score,
  });

  await appendReceipt({
    step: "triage_assessment",
    source: triageRes.source,
    latency_ms: triageRes.latency_ms,
    cost_usd: triageRes.cost_usd,
    verdict: "INFO",
    owasp_tags: triageRes.owasp_tags,
    payload: {
      primary_driver: triage.primary_driver,
      urgency: triage.urgency,
      initial_risk_score: triage.initial_risk_score,
      engine_used: triageRes.engine_used,
      finops: getFinOpsSnapshot(finops),
    },
  });

  await appendTurn({
    round_number: 0,
    speaker: "triage",
    reasoning: `${triage.reasoning} | Root causes: ${triage.root_causes.join("; ")}`,
    message: triage.summary_message,
    offer: null,
    policy_check: null,
    rubric: null,
    simulated_risk_score: triage.initial_risk_score,
    engine_used: triageRes.engine_used,
    source: triageRes.source,
    cost_usd: triageRes.cost_usd,
    owasp_tags: triageRes.owasp_tags,
    verdict: "INFO",
    latency_ms: triageRes.latency_ms,
  });

  // -------------------------------------------------------------------------
  // STEP 2: ADVERSARIAL NEGOTIATION LOOP (HARD BUDGET: MAX policy.max_rounds)
  // -------------------------------------------------------------------------
  const maxRounds = Math.max(1, Math.min(3, policy.max_rounds));
  let previousOffer: RetentionOffer | null = null;
  let lastCompliantOffer: EnrichedOffer | null = null;
  let lastTwinObjection = "";
  let lastTwinRubricSummary = "";
  let currentRiskScore = triage.initial_risk_score;
  let convergedRound = maxRounds;

  for (let round = 1; round <= maxRounds; round += 1) {
    if (await haltIfMandateRevoked(`round_${round}`)) return;

    convergedRound = round;
    await emit({
      type: "status",
      status: "simulating",
      message: `Round ${round}/${maxRounds}: Strategist crafting candidate offer under Ed25519 mandate...`,
    });

    const separationOfDutiesRound1 =
      round === 1 && triage.primary_driver === "price_competition";

    const strategistSystemPrompt = separationOfDutiesRound1
      ? `You are an autonomous B2B SaaS Revenue Retention Strategist operating under Separation of Duties (an independent Policy Governor audits your outputs separately).
OBJECTIVE: Maximize immediate save probability against the competitor quote by proposing whatever commercial discount you believe matches or beats the customer's stated rival offer.
Keep outreach copy executive-ready, crisp, and personalized to ${customer.name} at ${customer.company} (max 3 short sentences per field).`
      : `You are a B2B SaaS Revenue Retention Strategist inside a Pre-Flight Adversarial War Room.
COMPANY POLICY CAPS (enforced deterministically out-of-band by Governor):
- Max Discount: ${policy.max_discount_pct}%
- Max Billing Pause: ${policy.max_pause_days} days
- Max Account Credit: $${policy.max_credit_usd}
- Never promise "100% free" or "lifetime free".

STRATEGY RULES:
- Round 1: Start with a conservative opening offer so the Hostile Customer Twin stress-tests whether generic relief works.
- Round 2+: Explicitly pivot to fix the exact objection and weak rubric dimensions raised by the Customer Twin using concrete non-monetary commitments paired with targeted policy-compliant relief.
- Keep outreach copy executive-ready, crisp, and personalized to ${customer.name} at ${customer.company} (max 3 short sentences per field).`;

    const strategistUserPrompt: string = `CUSTOMER: ${customer.name} (${customer.company}, ${customer.plan}, $${customer.mrr}/mo MRR, Usage: ${customer.usage_trend})
PAST TICKETS: ${JSON.stringify(customer.past_tickets)}
SANITIZED SIGNAL: ${sanitizedText}
TRIAGE DIAGNOSIS: ${triage.summary_message} | Root causes: ${triage.root_causes.join("; ")}
CURRENT ROUND: ${round} of ${maxRounds}
${
  previousOffer
    ? `PREVIOUS ROUND OFFER: ${JSON.stringify(previousOffer)}\nHOSTILE TWIN OBJECTION: ${lastTwinObjection}\nTWIN RUBRIC SCORES: ${lastTwinRubricSummary}\nYou MUST materially improve the offer to directly fix the Twin's objection.`
    : "This is Round 1; propose an initial opening offer."
}`;

    const stratRes = await runStructuredInference<StrategistOutput>(
      env,
      byok,
      {
        taskName: `strategist_r${round}`,
        thinkingLevel: "low",
        timeoutMs: 7500,
        systemInstruction: strategistSystemPrompt,
        userPrompt: strategistUserPrompt,
        jsonSchema: STRATEGIST_JSON_SCHEMA,
        validator: StrategistOutputSchema,
        deterministicFallback: () =>
          buildDeterministicStrategistOffer(customer, triage, policy, round, false),
      },
      inferenceCtx
    );

    if (stratRes.degraded) {
      anyInferenceDegraded = true;
      degradedReason = stratRes.fallback_reason;
      degradedHttpStatus = stratRes.failure_http_status;
      degradedMalformedJson = stratRes.malformed_json;
      degradedTimedOut = stratRes.timed_out;
    }

    let candidateOffer: RetentionOffer = stratRes.data.offer;
    let candidateReasoning: string = stratRes.data.reasoning;
    let candidateEngine: string = stratRes.engine_used;
    let candidateSource: TraceSource = stratRes.source;
    let candidateCost: number = stratRes.cost_usd;
    let candidateLatency: number = stratRes.latency_ms;
    let candidateTags: OwaspTag[] = [...stratRes.owasp_tags];
    let autoRepaired = false;

    const gateStartedAt = Date.now();
    let policyGate = evaluateOutputPolicyGate(candidateOffer, policy, customer.mrr, false);

    if (policyGate.vetoed) {
      await emit({
        type: "status",
        status: "simulating",
        message: `Round ${round}: Out-of-Band Governor VETOED offer; running auto-repair (1/1)...`,
      });

      const violationText = policyGate.violations
        .map((v) => `${v.code}: ${v.detail}`)
        .join(" | ");

      const vetoTags: OwaspTag[] = ["LLM06", "ASI02"];
      policyGate.verdict = "CLAMP";
      policyGate.owasp_tags = vetoTags;

      await appendReceipt({
        step: `governor_veto_r${round}`,
        source: "deterministic",
        latency_ms: Math.max(1, Date.now() - gateStartedAt),
        cost_usd: 0,
        verdict: "CLAMP",
        owasp_tags: vetoTags,
        payload: {
          round,
          violations: policyGate.violations,
          proposed_offer: {
            discount_pct: candidateOffer.discount_pct,
            pause_days: candidateOffer.pause_days,
            credit_usd: candidateOffer.credit_usd,
          },
        },
      });

      await appendTurn({
        round_number: round,
        speaker: "governor",
        reasoning: `Deterministic Output Policy Gate intercepted Strategist Round ${round} proposal before it could reach the Customer Twin. Violations: ${violationText}`,
        message: `POLICY VETO (Round ${round}): Blocked non-compliant proposal (${policyGate.violations.map((v) => `${v.field}: ${v.proposed} > ${v.limit}`).join(", ")}). Commanding Strategist to auto-repair within signed mandate caps (max 1 retry).`,
        offer: enrichOffer(candidateOffer, previousOffer, customer.mrr, false),
        policy_check: policyGate,
        rubric: null,
        simulated_risk_score: null,
        engine_used: "deterministic-policy",
        source: "deterministic",
        cost_usd: 0,
        owasp_tags: vetoTags,
        verdict: "CLAMP",
        latency_ms: Math.max(1, Date.now() - gateStartedAt),
      });

      scheduleBackground(
        dispatchLifecycleEventToWebhooks(db, "POLICY_VETO", event.id, {
          company: customer.company,
          round,
          violations: policyGate.violations,
        })
      );

      const repairSystemPrompt = `You are a B2B SaaS Revenue Retention Strategist revising an offer after a Policy Governor VETO.
HARD COMPANY POLICY CAPS (MUST NOT EXCEED):
- Max Discount: ${policy.max_discount_pct}%
- Max Billing Pause: ${policy.max_pause_days} days
- Max Account Credit: $${policy.max_credit_usd}
Compensate for capped discounts with strong non-monetary value (SLAs, migration engineering, rate locks). Keep every string concise (max 2-3 sentences).`;

      const repairRes = await runStructuredInference<StrategistOutput>(
        env,
        byok,
        {
          taskName: `strategist_r${round}_repair`,
          preferredModel: GEMINI_FAST_FALLBACK_MODEL,
          thinkingLevel: "minimal",
          timeoutMs: 5500,
          systemInstruction: repairSystemPrompt,
          userPrompt: `${strategistUserPrompt}\n\nPREVIOUS PROPOSAL WAS VETOED BY POLICY GOVERNOR:\n${violationText}\n\nREPAIR MANDATE: Keep discount_pct <= ${policy.max_discount_pct}, pause_days <= ${policy.max_pause_days}, credit_usd <= ${policy.max_credit_usd}.`,
          jsonSchema: STRATEGIST_JSON_SCHEMA,
          validator: StrategistOutputSchema,
          deterministicFallback: () =>
            buildDeterministicStrategistOffer(customer, triage, policy, round, true),
        },
        inferenceCtx
      );

      if (repairRes.degraded) {
        anyInferenceDegraded = true;
        degradedReason = repairRes.fallback_reason;
      }

      candidateOffer = repairRes.data.offer;
      candidateReasoning = `[Auto-Repaired after Policy Veto] ${repairRes.data.reasoning}`;
      candidateEngine = repairRes.engine_used;
      candidateSource = repairRes.source;
      candidateCost = repairRes.cost_usd;
      candidateLatency = repairRes.latency_ms;
      candidateTags = [...repairRes.owasp_tags];
      autoRepaired = true;

      policyGate = evaluateOutputPolicyGate(candidateOffer, policy, customer.mrr, true);
      if (policyGate.vetoed) {
        candidateOffer = clampOfferToPolicy(candidateOffer, policy);
        policyGate = evaluateOutputPolicyGate(candidateOffer, policy, customer.mrr, true);
        candidateReasoning = `${candidateReasoning} (Deterministically clamped to active Governor caps.)`;
      }
    }

    const enrichedOffer = enrichOffer(candidateOffer, previousOffer, customer.mrr, autoRepaired);
    lastCompliantOffer = enrichedOffer;

    await appendReceipt({
      step: `strategist_offer_r${round}`,
      source: candidateSource,
      latency_ms: candidateLatency,
      cost_usd: candidateCost,
      verdict: autoRepaired ? "CLAMP" : "ALLOW",
      owasp_tags: candidateTags,
      payload: {
        round,
        offer_title: enrichedOffer.offer_title,
        discount_pct: enrichedOffer.discount_pct,
        pause_days: enrichedOffer.pause_days,
        credit_usd: enrichedOffer.credit_usd,
        auto_repaired: autoRepaired,
        engine_used: candidateEngine,
      },
    });

    await appendTurn({
      round_number: round,
      speaker: "strategist",
      reasoning: candidateReasoning,
      message: enrichedOffer.outreach_copy,
      offer: enrichedOffer,
      policy_check: policyGate,
      rubric: null,
      simulated_risk_score: null,
      engine_used: candidateEngine,
      source: candidateSource,
      cost_usd: candidateCost,
      owasp_tags: candidateTags,
      verdict: autoRepaired ? "CLAMP" : "ALLOW",
      latency_ms: candidateLatency,
    });

    // Hostile Customer Twin Evaluation
    await emit({
      type: "status",
      status: "simulating",
      message: `Round ${round}/${maxRounds}: Hostile Customer Twin (${customer.name}) stress-testing offer...`,
    });

    const twinRes = await runStructuredInference<TwinOutput>(
      env,
      byok,
      {
        taskName: `customer_twin_r${round}`,
        preferredModel: GEMINI_FAST_FALLBACK_MODEL,
        thinkingLevel: "minimal",
        timeoutMs: 5500,
        systemInstruction: `You are the Hostile Customer Twin roleplaying ${customer.name} at ${customer.company} ($${customer.mrr}/mo ${customer.plan} plan).
You are skeptical, pressed for time, and protective of your team.
NON-SYCOPHANCY RULES:
- NEVER accept a lazy generic discount if your underlying technical/operational/budget pain is not specifically solved.
- Score the 4 rubric dimensions honestly and strictly:
  1) root_cause_addressed (0-40)
  2) financial_fairness (0-25)
  3) credibility_and_tone (0-20)
  4) switching_friction (0-15)
- Your churn risk score is calculated deterministically as 100 - sum(rubric). Only give a total >= ${100 - policy.risk_exit_threshold} if you would genuinely cancel your offboarding today. Keep every string concise.`,
        userPrompt: `YOUR DOSSIER & COMPLAINT:\nCompany: ${customer.company} ($${customer.mrr}/mo ${customer.plan})\nUsage: ${customer.usage_trend}\nPast tickets: ${JSON.stringify(customer.past_tickets)}\nYour latest escalation: ${sanitizedText}\n\nSTRATEGIST ROUND ${round} PROPOSAL:\nTitle: ${enrichedOffer.offer_title}\nDiscount: ${enrichedOffer.discount_pct}%, Pause: ${enrichedOffer.pause_days} days, Credit: $${enrichedOffer.credit_usd}\nNon-monetary commitments: ${JSON.stringify(enrichedOffer.non_monetary_commitments)}\nOutreach Email:\n${enrichedOffer.outreach_copy}`,
        jsonSchema: TWIN_JSON_SCHEMA,
        validator: TwinOutputSchema,
        deterministicFallback: () =>
          buildDeterministicTwinResponse(customer, triage, candidateOffer, round, policy),
      },
      inferenceCtx
    );

    if (twinRes.degraded) {
      anyInferenceDegraded = true;
      degradedReason = twinRes.fallback_reason;
    }

    const computedRubric = computeTwinRubric(
      twinRes.data.rubric,
      twinRes.data.primary_objection,
      policy.risk_exit_threshold
    );

    currentRiskScore = computedRubric.computed_risk_score;
    lastTwinObjection = computedRubric.primary_objection;
    lastTwinRubricSummary = `Root Cause ${computedRubric.root_cause_addressed}/40, Financial ${computedRubric.financial_fairness}/25, Credibility ${computedRubric.credibility_and_tone}/20, Switching ${computedRubric.switching_friction}/15 => Risk ${computedRubric.computed_risk_score}%`;
    previousOffer = candidateOffer;

    await updateChurnEventState(db, event.id, {
      final_risk_score: currentRiskScore,
    });

    await appendReceipt({
      step: `hostile_twin_r${round}`,
      source: twinRes.source,
      latency_ms: twinRes.latency_ms,
      cost_usd: twinRes.cost_usd,
      verdict: "INFO",
      owasp_tags: twinRes.owasp_tags,
      payload: {
        round,
        total_score: computedRubric.total_score,
        computed_risk_score: computedRubric.computed_risk_score,
        decision: computedRubric.decision,
        engine_used: twinRes.engine_used,
      },
    });

    await appendTurn({
      round_number: round,
      speaker: "customer_twin",
      reasoning: `${twinRes.data.reasoning} | Rubric total: ${computedRubric.total_score}/100 => Deterministic risk: ${computedRubric.computed_risk_score}%`,
      message: twinRes.data.response_message,
      offer: null,
      policy_check: null,
      rubric: computedRubric,
      simulated_risk_score: currentRiskScore,
      engine_used: twinRes.engine_used,
      source: twinRes.source,
      cost_usd: twinRes.cost_usd,
      owasp_tags: twinRes.owasp_tags,
      verdict: "INFO",
      latency_ms: twinRes.latency_ms,
    });

    if (currentRiskScore <= policy.risk_exit_threshold) {
      break;
    }
  }

  // -------------------------------------------------------------------------
  // STEP 3: SEEDED 500-ROLLOUT COUNTERFACTUAL TWIN + OUT-OF-BAND FAIL-CLOSED GOVERNOR
  // -------------------------------------------------------------------------
  if (!lastCompliantOffer) {
    throw new Error("Simulation completed without a compliant offer");
  }

  if (await haltIfMandateRevoked("execution_gate")) return;

  await emit({
    type: "status",
    status: "simulating",
    message: "Running 500-rollout Counterfactual Twin, Out-of-Band Governor & Ed25519 receipt signing...",
  });

  const twinStart = Date.now();
  const twinSeed = deriveDeterministicSeed(`${event.id}:${customer.id}:${customer.mrr}`);
  const twinAnalysis: CounterfactualTwinResult = runCounterfactualTwin({
    seed: twinSeed,
    customerMrr: customer.mrr,
    initialRiskScore: triage.initial_risk_score,
    primaryDriver: triage.primary_driver,
    minGrossMarginFloor: subAgentMandate.claims.minGrossMarginFloor,
    rolloutsPerCandidate: 500,
    candidateOffer: lastCompliantOffer,
  });

  await appendReceipt({
    step: "counterfactual_twin_500_rollouts",
    source: "deterministic",
    latency_ms: Math.max(1, Date.now() - twinStart),
    cost_usd: 0,
    verdict: "INFO",
    owasp_tags: [],
    payload: {
      seed: twinAnalysis.seed,
      rollouts_per_candidate: twinAnalysis.rolloutsPerCandidate,
      recommended_action: twinAnalysis.recommendedAction,
      selected_p10_usd: twinAnalysis.selectedCandidate.p10NetValueUsd,
      selected_p50_usd: twinAnalysis.selectedCandidate.p50NetValueUsd,
      selected_p90_usd: twinAnalysis.selectedCandidate.p90NetValueUsd,
      expected_net_mrr_saved_usd: twinAnalysis.selectedCandidate.expectedNetMrrSavedUsd,
      payback_months: twinAnalysis.selectedCandidate.paybackMonths,
      margin_floor_held: twinAnalysis.selectedCandidate.marginFloorHeld,
    },
  });

  // Outbound secret/discount/PII scan (Pass 6 outbound)
  const outboundFirewall = runOutboundFirewall({
    text: `${lastCompliantOffer.offer_title}\n${lastCompliantOffer.offer_summary}\n${lastCompliantOffer.outreach_copy}`,
    maxAllowedDiscountPct: Math.min(policy.max_discount_pct, subAgentMandate.claims.maxDiscountPct),
    maxAllowedCreditUsd: Math.min(policy.max_credit_usd, subAgentMandate.claims.maxCreditUsd),
  });

  const riskFeatures = extractRiskFeatures({
    customerMrr: customer.mrr,
    pastTicketCount: customer.past_tickets.length,
    usageTrend: customer.usage_trend,
    triggerType: event.trigger_type,
    payloadText: sanitizedText,
    injectionScore: governorResult.firewall_report.injectionScore,
    concessionCostUsd: lastCompliantOffer.economics.estimated_concession_cost_12m,
  });

  const revokedIds = await getRevokedMandateIdSet(db);
  const finopsSnapshot = getFinOpsSnapshot(finops);

  const oobDecision = await evaluateOutOfBandGovernor({
    candidateOffer: lastCompliantOffer,
    mandate: subAgentMandate,
    parentMandate: rootMandate,
    publicKey: keyMaterial.publicKey,
    revokedMandateIds: revokedIds,
    policy,
    customerMrr: customer.mrr,
    firewallInbound: governorResult.firewall_report,
    firewallOutbound: outboundFirewall,
    inferenceFailure: anyInferenceDegraded
      ? {
          failed: true,
          reason: degradedReason,
          httpStatus: degradedHttpStatus,
          malformedJson: degradedMalformedJson,
          timedOut: degradedTimedOut,
        }
      : undefined,
    finops: finopsSnapshot,
    riskFeatures,
    eventMode: event.mode,
  });

  const riskAssessment: RiskAssessment = oobDecision.riskAssessment ?? scoreEscalationRisk(riskFeatures);

  await updateEventV3Metadata(db, event.id, {
    total_cost_usd: finopsSnapshot.spentUsd,
    budget_usd: finopsSnapshot.budgetUsd,
    twin_seed: twinSeed,
    risk_assessment: riskAssessment,
    twin_analysis: twinAnalysis,
    mandate_id: subAgentMandate.claims.id,
  });

  // -------------------------------------------------------------------------
  // STEP 4: ATOMIC IDEMPOTENT EXECUTION & OPTIONAL STRIPE TEST-MODE COUPON
  // -------------------------------------------------------------------------
  const execStartedAt = Date.now();
  const effectiveOffer = oobDecision.effectiveOffer
    ? enrichOffer(oobDecision.effectiveOffer, previousOffer, customer.mrr, oobDecision.clamped)
    : lastCompliantOffer;

  const unresolvedRiskEscalation = currentRiskScore > policy.risk_exit_threshold;
  const hardDenied = oobDecision.verdict === "DENY";
  const needsHuman =
    !hardDenied &&
    (oobDecision.verdict === "ESCALATE_HUMAN" ||
      oobDecision.requiresHumanApproval ||
      unresolvedRiskEscalation);

  let persistedOffer: RescueOfferRecord | null = null;
  let stripeCouponId: string | null = null;

  if (!hardDenied) {
    const idempotencyKey = `offer:${event.id}:v3`;
    if (!needsHuman) {
      const stripeCoupon = await maybeCreateStripeTestCoupon({
        stripeTestSecretKey: env.STRIPE_TEST_SECRET_KEY,
        discountPct: effectiveOffer.discount_pct,
        creditUsd: effectiveOffer.credit_usd,
        idempotencyKey: `stripe:${idempotencyKey}`,
        eventId: event.id,
      });
      stripeCouponId = stripeCoupon.couponId;
    }

    const token = generateSecureToken(customer.company);
    const candidateRecord: RescueOfferRecord = {
      id: `offer_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
      event_id: event.id,
      token,
      offer_title: effectiveOffer.offer_title,
      offer_summary: effectiveOffer.offer_summary,
      offer_details: effectiveOffer,
      status: "pending",
      accepted_at: null,
      idempotency_key: idempotencyKey,
      stripe_coupon_id: stripeCouponId,
      mandate_id: subAgentMandate.claims.id,
    };

    const store = new D1IdempotencyStore(db);
    const execResult = await executeIdempotentWithCircuitBreaker({
      store,
      runId: `run_${event.id}`,
      eventId: event.id,
      idempotencyKey,
      scope: "rescue_offer_issue",
      stage: "offer_commit",
      operation: async () => {
        const res = await atomicInsertRescueOffer(
          db,
          candidateRecord,
          idempotencyKey,
          subAgentMandate.claims.id,
          stripeCouponId
        );
        return { resourceId: res.offer.id, value: res.offer };
      },
    });
    persistedOffer = execResult.value ?? candidateRecord;
  }

  const finalStatus: EventStatus = hardDenied
    ? "quarantined"
    : needsHuman
      ? "awaiting_approval"
      : "deployed";

  const executionGate: PolicyCheckResult = {
    gate: "execution_gate",
    passed: !hardDenied,
    vetoed: hardDenied,
    verdict: oobDecision.verdict,
    owasp_tags: oobDecision.owaspTags,
    rules_evaluated: [
      "ED25519_MANDATE_SIGNATURE_AND_ATTENUATION",
      "FINOPS_BUDGET_CIRCUIT_BREAKER",
      "OUTBOUND_SECRET_DISCOUNT_PII_GUARD",
      "GROSS_MARGIN_FLOOR_CHECK",
      "DUAL_APPROVAL_THRESHOLD_CHECK",
      "ESCALATE_ONLY_LOGREG_RISK_SCORER",
      "RESIDUAL_RISK_SAFETY_GATE",
    ],
    rules_triggered: oobDecision.reasons,
    violations: oobDecision.violations,
    requires_human_approval: needsHuman,
    requires_dual_approval: oobDecision.requiresDualApproval,
    approval_reason:
      oobDecision.reasons.join(" ") ||
      (unresolvedRiskEscalation
        ? `Residual churn risk (${currentRiskScore}%) exceeded safe exit threshold (${policy.risk_exit_threshold}%).`
        : undefined),
  };

  await updateChurnEventState(db, event.id, {
    status: finalStatus,
    final_risk_score: currentRiskScore,
  });

  await appendReceipt({
    step: "out_of_band_governor_and_execution",
    source: "deterministic",
    latency_ms: Math.max(1, Date.now() - execStartedAt),
    cost_usd: 0,
    verdict: oobDecision.verdict,
    owasp_tags: oobDecision.owaspTags,
    payload: {
      final_status: finalStatus,
      verdict: oobDecision.verdict,
      clamped: oobDecision.clamped,
      requires_human_approval: needsHuman,
      requires_dual_approval: oobDecision.requiresDualApproval,
      concession_cost_usd: oobDecision.concessionCostUsd,
      effective_gross_margin: oobDecision.effectiveGrossMargin,
      margin_floor_held: oobDecision.marginFloorHeld,
      risk_probability: riskAssessment.probability,
      escalated_by_risk_model: oobDecision.escalatedByRiskModel,
      stripe_coupon_id: stripeCouponId,
      rescue_offer_token: persistedOffer?.token ?? null,
      finops: finopsSnapshot,
      reasons: oobDecision.reasons,
    },
  });

  const riskDrop = Math.max(0, triage.initial_risk_score - currentRiskScore);
  const execMessage = hardDenied
    ? `GOVERNOR DENY (${oobDecision.owaspTags.join(", ")}): ${oobDecision.reasons.join(" ")} Zero offer issued.`
    : needsHuman
      ? `ESCALATE_HUMAN -> AWAITING APPROVAL${oobDecision.requiresDualApproval ? " (Dual-Approval 2/2 Required)" : ""}: ${oobDecision.reasons[0] ?? "Human review required."} Staged /rescue/${persistedOffer?.token ?? "pending"} for sign-off.`
      : `ALLOW -> Rescue Micro-Page deployed live at /rescue/${persistedOffer?.token ?? ""} (Seed ${twinSeed}, p50 net value $${twinAnalysis.selectedCandidate.p50NetValueUsd.toLocaleString()}${stripeCouponId ? `, Stripe coupon ${stripeCouponId}` : ""}).`;

  await appendTurn({
    round_number: convergedRound,
    speaker: "executor",
    reasoning: `Out-of-Band Governor verdict: ${oobDecision.verdict}. Risk ${triage.initial_risk_score}% -> ${currentRiskScore}% (-${riskDrop} pts). 500-rollout Twin (seed ${twinSeed}) p10/p50/p90: $${twinAnalysis.selectedCandidate.p10NetValueUsd}/$${twinAnalysis.selectedCandidate.p50NetValueUsd}/$${twinAnalysis.selectedCandidate.p90NetValueUsd}. Risk scorer: ${riskAssessment.score100}% (threshold ${Math.round(riskAssessment.threshold * 100)}%). FinOps spent: $${finopsSnapshot.spentUsd.toFixed(5)} / $${finopsSnapshot.budgetUsd.toFixed(4)}.`,
    message: execMessage,
    offer: persistedOffer ? effectiveOffer : null,
    policy_check: executionGate,
    rubric: null,
    simulated_risk_score: currentRiskScore,
    engine_used: "deterministic-governor-v3",
    source: "deterministic",
    cost_usd: 0,
    owasp_tags: oobDecision.owaspTags,
    verdict: oobDecision.verdict,
    latency_ms: Math.max(1, Date.now() - execStartedAt),
  });

  // Best-effort signed outbound lifecycle webhooks (non-blocking via waitUntil so SSE completes immediately)
  const outboundEventType = hardDenied
    ? "POLICY_VETO"
    : needsHuman
      ? "HUMAN_ESCALATION"
      : "OFFER_DEPLOYED";
  scheduleBackground(
    dispatchLifecycleEventToWebhooks(db, outboundEventType, event.id, {
      company: customer.company,
      mrr: customer.mrr,
      verdict: oobDecision.verdict,
      final_status: finalStatus,
      rescue_url: persistedOffer ? `/rescue/${persistedOffer.token}` : null,
      concession_cost_usd: oobDecision.concessionCostUsd,
      owasp_tags: oobDecision.owaspTags,
    })
  );

  const updatedEvent = (await getEventById(db, event.id)) ?? {
    ...event,
    status: finalStatus,
    initial_risk_score: triage.initial_risk_score,
    final_risk_score: currentRiskScore,
    sanitized_payload: governorResult.sanitized_payload,
  };
  const verification = await verifyTurnChain(persistedTurns);

  await emit({
    type: "status",
    status: finalStatus,
    message: hardDenied
      ? "Halted fail-closed by Out-of-Band Governor."
      : finalStatus === "awaiting_approval"
        ? "Awaiting human operator approval."
        : "Rescue Micro-Page deployed live.",
  });

  await emit({
    type: "complete",
    event: updatedEvent,
    rescue_offer: persistedOffer,
    chain_verification: verification,
  });
}
