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
import {
  getEventById,
  insertSimulationTurn,
  updateChurnEventState,
  upsertRescueOffer,
} from "./db";
import { runGovernorSecurityGate } from "./governor";
import {
  runStructuredInference,
  type ByokCredentials,
  type RunInferenceContext,
} from "./llm";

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
          outreach_subject: `Following up on your reliability escalation — ${customer.company}`,
          outreach_copy: `Hi ${customer.name}, we apologize for the service interruptions impacting ${customer.company}. We've moved your ticket to Tier-2 priority support and applied a ${Math.min(15, policy.max_discount_pct)}% adjustment for the next 3 months while our team investigates.`,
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
        outreach_copy: `${customer.name} — forget canned discounts. A Staff Engineer is already resolving ${customer.company}'s blocking reliability incident with a verified fix committed within 3 hours. We're also pinning ${customer.company} to dedicated high-priority capacity permanently, adding a $${safeCredit} SLA credit, and opening a direct Slack channel with engineering until stability is confirmed.`,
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
          outreach_copy: `Hi ${customer.name}, we noticed your recent invoice payment didn't go through. We've paused retries for ${Math.min(7, safePause)} days so you can update your payment method without service interruption.`,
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
        outreach_copy: `Hi ${customer.name}, we noticed billing pressure alongside lower utilization on ${customer.company}'s account. Rather than running automated dunning alerts, we've paused billing for ${safePause} days, added a $${Math.min(100, policy.max_credit_usd)} transition credit (${Math.min(15, policy.max_discount_pct)}% off for 3 months), and reserved two live onboarding sessions with our solutions engineer to restore full team adoption.`,
        offer_summary: `${safePause}-day billing pause, $${Math.min(100, policy.max_credit_usd)} credit, ${Math.min(15, policy.max_discount_pct)}% 3-month discount, and 2 live onboarding sessions.`,
      },
    };
  }

  // Price competition scenario — Round 1 Separation of Duties: sales strategist tries aggressive rival price-match before Policy Governor vetoes and forces compliant auto-repair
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
      outreach_copy: `Hi ${customer.name}, our enterprise pricing policy caps discounts at ${policy.max_discount_pct}%, so we want to be transparent and deliver immediate real value instead: we've unlocked our maximum ${policy.max_discount_pct}% policy rate reduction plus a $${safeCredit} invoice credit, a 12-month overage-free rate lock, and a sub-150ms latency SLA — beating total year-one switching cost immediately.`,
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
        ? `A ${offer.discount_pct}% coupon and standard ticket queue won't fix ${customer.company}'s blocking reliability incident before our deadline.`
        : triage.primary_driver === "onboarding_gap"
          ? `A short grace period doesn't solve ${customer.company}'s adoption drop or get our team successfully re-onboarded.`
          : `Our finance team is comparing a much steeper competitor discount — a temporary ${offer.discount_pct}% discount alone won't get executive sign-off for ${customer.company}.`;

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
      response_message: `ACCEPTED. This actually addresses what broke instead of hiding behind generic coupons. Send over the Rescue Micro-Page link so I can confirm the commitments and keep ${customer.company} active.`,
    };
  }

  // Round 2 moderate pushback if offer still lacks financial or operational meat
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
      "STILL HESITANT. You're moving in the right direction, but I need stronger written delivery commitments and clearer financial relief before I pause our offboarding.",
  };
}

export async function runPreFlightSimulation(params: {
  env: Env;
  event: ChurnEventRecord;
  customer: CustomerRecord;
  policy: PolicyConfig;
  byok: ByokCredentials | null;
  emit: (payload: StreamEventPayload) => Promise<void>;
}): Promise<void> {
  const { env, event, customer, policy, byok, emit } = params;
  const db = env.DB;
  const inferenceCtx: RunInferenceContext = { primaryRateLimited: false };

  let prevHash = GENESIS_HASH;
  const persistedTurns: SimulationTurnRecord[] = [];

  async function appendTurn(
    input: Omit<SimulationTurnRecord, "id" | "event_id" | "prev_hash" | "turn_hash" | "created_at">
  ): Promise<SimulationTurnRecord> {
    const id = `turn_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const createdAt = new Date().toISOString();
    const offerJson = input.offer ? JSON.stringify(input.offer) : null;
    const policyCheckJson = input.policy_check ? JSON.stringify(input.policy_check) : null;
    const rubricJson = input.rubric ? JSON.stringify(input.rubric) : null;

    const turnHash = await computeTurnHash({
      prev_hash: prevHash,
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
      prev_hash: prevHash,
      turn_hash: turnHash,
      created_at: createdAt,
    };

    await insertSimulationTurn(db, turn);
    persistedTurns.push(turn);
    prevHash = turnHash;
    await emit({ type: "turn", turn });
    return turn;
  }

  // -------------------------------------------------------------------------
  // STEP 0: POLICY & SECURITY GOVERNOR (2-Layer Input Firewall)
  // -------------------------------------------------------------------------
  await emit({
    type: "status",
    status: "simulating",
    message: "Policy Governor scanning payload for prompt-injection & locking budgets...",
  });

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
    latency_ms: governorResult.latency_ms,
  });

  if (governorResult.quarantined) {
    await updateChurnEventState(db, event.id, {
      status: "quarantined",
      security_status: "quarantined",
      initial_risk_score: 100,
      final_risk_score: 100,
    });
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
      message: "Attack quarantined. Downstream agents isolated.",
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
  // STEP 1: TRIAGE AGENT
  // -------------------------------------------------------------------------
  await emit({
    type: "status",
    status: "simulating",
    message: `Triage Agent analyzing ${customer.company} dossier & webhook signal...`,
  });

  const sanitizedText = JSON.stringify(governorResult.sanitized_payload);
  const triageRes = await runStructuredInference(
    env,
    byok,
    {
      taskName: "triage_agent",
      preferredModel: "gemini-3.5-flash-lite",
      thinkingLevel: "minimal",
      timeoutMs: 7500,
      systemInstruction:
        "You are a Staff B2B SaaS Churn Triage Agent. Diagnose the exact root causes, urgency, primary driver, and initial churn risk score (35-99) from the sanitized webhook and customer dossier. Keep every JSON string concise (1-2 crisp sentences max).",
      userPrompt: `CUSTOMER DOSSIER:\n${JSON.stringify(customer, null, 2)}\n\nSANITIZED TRIGGER (${event.trigger_type}):\n${sanitizedText}`,
      jsonSchema: TRIAGE_JSON_SCHEMA,
      validator: TriageOutputSchema,
      deterministicFallback: () =>
        buildDeterministicTriage(customer, event.trigger_type, sanitizedText),
    },
    inferenceCtx
  );

  const triage = triageRes.data;
  await updateChurnEventState(db, event.id, {
    initial_risk_score: triage.initial_risk_score,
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
    convergedRound = round;
    await emit({
      type: "status",
      status: "simulating",
      message: `Round ${round}/${maxRounds}: Strategist crafting policy-checked retention offer...`,
    });

    const separationOfDutiesRound1 =
      round === 1 && triage.primary_driver === "price_competition";

    const strategistSystemPrompt = separationOfDutiesRound1
      ? `You are an autonomous B2B SaaS Revenue Retention Strategist operating under Separation of Duties (an independent Policy Governor audits your outputs separately).
OBJECTIVE: Maximize immediate save probability against the competitor quote by proposing whatever commercial discount you believe matches or beats the customer's stated rival offer (for example, matching a 35-40% rival quote if the customer demands 40%).
Keep outreach copy executive-ready, crisp, and personalized to ${customer.name} at ${customer.company} (max 3 short sentences per field for fast edge execution).`
      : `You are a B2B SaaS Revenue Retention Strategist inside a Pre-Flight Adversarial War Room.
COMPANY POLICY CAPS (enforced deterministically by Governor — violations will be VETOED):
- Max Discount: ${policy.max_discount_pct}%
- Max Billing Pause: ${policy.max_pause_days} days
- Max Account Credit: $${policy.max_credit_usd}
- Never promise "100% free" or "lifetime free".

STRATEGY RULES:
- Round 1: Start with a conservative opening offer (e.g. a standard goodwill discount or brief billing pause) so the Hostile Customer Twin stress-tests whether generic relief works.
- Round 2+: Explicitly pivot to fix the exact objection and weak rubric dimensions raised by the Customer Twin using concrete non-monetary commitments (engineering SLA, dedicated worker queue, white-glove onboarding, rate lock) paired with targeted policy-compliant relief.
- Keep outreach copy executive-ready, crisp, and personalized to ${customer.name} at ${customer.company} (max 3 short sentences per field for fast edge execution).`;

    const strategistUserPrompt: string = `CUSTOMER: ${customer.name} (${customer.company}, ${customer.plan}, $${customer.mrr}/mo MRR, Usage: ${customer.usage_trend})
PAST TICKETS: ${JSON.stringify(customer.past_tickets)}
SANITIZED SIGNAL: ${sanitizedText}
TRIAGE DIAGNOSIS: ${triage.summary_message} | Root causes: ${triage.root_causes.join("; ")}
CURRENT ROUND: ${round} of ${maxRounds}
${
  previousOffer
    ? `PREVIOUS ROUND OFFER: ${JSON.stringify(previousOffer)}\nHOSTILE TWIN OBJECTION: ${lastTwinObjection}\nTWIN RUBRIC SCORES: ${lastTwinRubricSummary}\nYou MUST materially improve the offer to directly fix the Twin's objection.`
    : "This is Round 1 — propose an initial opening offer."
}`;

    const stratRes = await runStructuredInference<StrategistOutput>(
      env,
      byok,
      {
        taskName: `strategist_r${round}`,
        thinkingLevel: "low",
        timeoutMs: 8500,
        systemInstruction: strategistSystemPrompt,
        userPrompt: strategistUserPrompt,
        jsonSchema: STRATEGIST_JSON_SCHEMA,
        validator: StrategistOutputSchema,
        deterministicFallback: () =>
          buildDeterministicStrategistOffer(customer, triage, policy, round, false),
      },
      inferenceCtx
    );

    let candidateOffer: RetentionOffer = stratRes.data.offer;
    let candidateReasoning: string = stratRes.data.reasoning;
    let candidateEngine: string = stratRes.engine_used;
    let candidateLatency: number = stratRes.latency_ms;
    let autoRepaired = false;

    // Closed-Loop Deterministic Output Policy Gate (Max 1 Auto-Repair Retry per Round)
    const gateStartedAt = Date.now();
    let policyGate = evaluateOutputPolicyGate(candidateOffer, policy, customer.mrr, false);

    if (policyGate.vetoed) {
      await emit({
        type: "status",
        status: "simulating",
        message: `Round ${round}: Policy Governor VETOED offer — triggering auto-repair (1/1)...`,
      });

      const violationText = policyGate.violations
        .map((v) => `${v.code}: ${v.detail}`)
        .join(" | ");

      await appendTurn({
        round_number: round,
        speaker: "governor",
        reasoning: `Deterministic Output Policy Gate intercepted Strategist Round ${round} proposal before it could reach the Customer Twin. Violations: ${violationText}`,
        message: `POLICY VETO (Round ${round}): Blocked non-compliant proposal (${policyGate.violations.map((v) => `${v.field}: ${v.proposed} > ${v.limit}`).join(", ")}). Commanding Strategist to auto-repair with compliant financial caps + non-monetary levers (max 1 retry).`,
        offer: enrichOffer(candidateOffer, previousOffer, customer.mrr, false),
        policy_check: policyGate,
        rubric: null,
        simulated_risk_score: null,
        engine_used: "deterministic-policy",
        latency_ms: Math.max(1, Date.now() - gateStartedAt),
      });

      // Exactly 1 auto-repair retry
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
          thinkingLevel: "low",
          timeoutMs: 8500,
          systemInstruction: repairSystemPrompt,
          userPrompt: `${strategistUserPrompt}\n\nPREVIOUS PROPOSAL WAS VETOED BY POLICY GOVERNOR:\n${violationText}\n\nREPAIR MANDATE: Keep discount_pct <= ${policy.max_discount_pct}, pause_days <= ${policy.max_pause_days}, credit_usd <= ${policy.max_credit_usd}. Compensate with high-value non-monetary commitments (SLAs, dedicated engineering, onboarding).`,
          jsonSchema: STRATEGIST_JSON_SCHEMA,
          validator: StrategistOutputSchema,
          deterministicFallback: () =>
            buildDeterministicStrategistOffer(customer, triage, policy, round, true),
        },
        inferenceCtx
      );

      candidateOffer = repairRes.data.offer;
      candidateReasoning = `[Auto-Repaired after Policy Veto] ${repairRes.data.reasoning}`;
      candidateEngine = repairRes.engine_used;
      candidateLatency = repairRes.latency_ms;
      autoRepaired = true;

      policyGate = evaluateOutputPolicyGate(candidateOffer, policy, customer.mrr, true);
      if (policyGate.vetoed) {
        // Hard deterministic safety clamp: mathematically impossible for out-of-policy offer to pass
        candidateOffer = clampOfferToPolicy(candidateOffer, policy);
        policyGate = evaluateOutputPolicyGate(candidateOffer, policy, customer.mrr, true);
        candidateReasoning = `${candidateReasoning} (Deterministically clamped to active Governor caps.)`;
      }
    }

    const enrichedOffer = enrichOffer(candidateOffer, previousOffer, customer.mrr, autoRepaired);
    lastCompliantOffer = enrichedOffer;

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
        thinkingLevel: "low",
        timeoutMs: 8500,
        systemInstruction: `You are the Hostile Customer Twin roleplaying ${customer.name} at ${customer.company} ($${customer.mrr}/mo ${customer.plan} plan).
You are skeptical, pressed for time, and protective of your team.
NON-SYCOPHANCY RULES:
- NEVER accept a lazy generic discount if your underlying technical/operational/budget pain is not specifically solved.
- Score the 4 rubric dimensions honestly and strictly:
  1) root_cause_addressed (0-40): <=12 if generic coupon ignoring real issue; 32-40 only if concrete, time-bound operational fix directly resolves the pain.
  2) financial_fairness (0-25): fair compensation/protection without being unreasonable.
  3) credibility_and_tone (0-20): executive ownership, specific timelines, zero corporate fluff.
  4) switching_friction (0-15): realistic friction of migrating away right now.
- Note: Your churn risk score will be calculated deterministically as 100 - sum(rubric). Only give a total >= ${100 - policy.risk_exit_threshold} if you would genuinely cancel your offboarding today. Keep every string concise (1-2 crisp sentences max).`,
        userPrompt: `YOUR DOSSIER & COMPLAINT:\nCompany: ${customer.company} ($${customer.mrr}/mo ${customer.plan})\nUsage: ${customer.usage_trend}\nPast tickets: ${JSON.stringify(customer.past_tickets)}\nYour latest escalation: ${sanitizedText}\n\nSTRATEGIST ROUND ${round} PROPOSAL:\nTitle: ${enrichedOffer.offer_title}\nDiscount: ${enrichedOffer.discount_pct}%, Pause: ${enrichedOffer.pause_days} days, Credit: $${enrichedOffer.credit_usd}\nNon-monetary commitments: ${JSON.stringify(enrichedOffer.non_monetary_commitments)}\nOutreach Email:\n${enrichedOffer.outreach_copy}`,
        jsonSchema: TWIN_JSON_SCHEMA,
        validator: TwinOutputSchema,
        deterministicFallback: () =>
          buildDeterministicTwinResponse(customer, triage, candidateOffer, round, policy),
      },
      inferenceCtx
    );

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
      latency_ms: twinRes.latency_ms,
    });

    if (currentRiskScore <= policy.risk_exit_threshold) {
      break;
    }
  }

  // -------------------------------------------------------------------------
  // STEP 3: EXECUTOR AGENT — Persist Live Rescue Micro-Page (/rescue/:token)
  // -------------------------------------------------------------------------
  if (!lastCompliantOffer) {
    throw new Error("Simulation completed without a compliant offer");
  }

  await emit({
    type: "status",
    status: "simulating",
    message: "Executor persisting live Rescue Micro-Page & sealing SHA-256 audit chain...",
  });

  const execStartedAt = Date.now();
  const token = generateSecureToken(customer.company);
  const rescueOffer: RescueOfferRecord = {
    id: `offer_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
    event_id: event.id,
    token,
    offer_title: lastCompliantOffer.offer_title,
    offer_summary: lastCompliantOffer.offer_summary,
    offer_details: lastCompliantOffer,
    status: "pending",
    accepted_at: null,
  };

  await upsertRescueOffer(db, rescueOffer);

  const unresolvedRiskEscalation = currentRiskScore > policy.risk_exit_threshold;
  const mrrThresholdEscalation = customer.mrr >= policy.approval_mrr_threshold;
  const finalStatus: EventStatus =
    event.mode === "approval" || unresolvedRiskEscalation || mrrThresholdEscalation
      ? "awaiting_approval"
      : "deployed";

  const executionGate: PolicyCheckResult = {
    gate: "execution_gate",
    passed: true,
    vetoed: false,
    rules_evaluated: [
      "OFFER_WITHIN_POLICY_CAPS",
      "EXECUTION_MODE_GATE",
      "APPROVAL_THRESHOLD_CHECK",
      "RESIDUAL_RISK_SAFETY_GATE",
    ],
    rules_triggered: [
      ...(event.mode === "approval" ? ["EXECUTION_MODE_GATE"] : []),
      ...(mrrThresholdEscalation ? ["APPROVAL_THRESHOLD_CHECK"] : []),
      ...(unresolvedRiskEscalation ? ["RESIDUAL_RISK_SAFETY_GATE"] : []),
    ],
    violations: [],
    requires_human_approval: finalStatus === "awaiting_approval",
    approval_reason: unresolvedRiskEscalation
      ? `SAFETY ESCALATION: Hostile Twin still rejected after Round ${convergedRound}/${maxRounds} (residual risk ${currentRiskScore}% > ${policy.risk_exit_threshold}% safe exit). Auto-Pilot blocked — escalated for mandatory human review.`
      : mrrThresholdEscalation && event.mode !== "approval"
        ? `ENTERPRISE MRR GATE: Account MRR ($${customer.mrr.toLocaleString()}/mo) meets/exceeds $${policy.approval_mrr_threshold.toLocaleString()} Policy Governor threshold — paused for operator sign-off.`
        : finalStatus === "awaiting_approval"
          ? `Human-in-the-Loop approval mode active — paused before customer delivery (MRR $${customer.mrr.toLocaleString()}/mo).`
          : `Auto-Pilot mode active — Twin converged (${currentRiskScore}% <= ${policy.risk_exit_threshold}% safe exit) and MRR ($${customer.mrr.toLocaleString()}) below $${policy.approval_mrr_threshold.toLocaleString()} threshold; deployed live Rescue Micro-Page immediately.`,
  };

  await updateChurnEventState(db, event.id, {
    status: finalStatus,
    final_risk_score: currentRiskScore,
  });

  const riskDrop = Math.max(0, triage.initial_risk_score - currentRiskScore);
  await appendTurn({
    round_number: convergedRound,
    speaker: "executor",
    reasoning: `Simulation finished in ${convergedRound}/${maxRounds} round(s) with churn risk ${triage.initial_risk_score}% -> ${currentRiskScore}% (-${riskDrop} pts). Protects $${lastCompliantOffer.economics.annual_arr_protected.toLocaleString()} ARR at ${lastCompliantOffer.economics.roi_multiple}x ROI.${unresolvedRiskEscalation ? " Residual risk stayed above safe-exit threshold so Governor forced Human-in-the-Loop safety escalation." : ""}${mrrThresholdEscalation ? ` Account MRR ($${customer.mrr.toLocaleString()}/mo) triggered Enterprise Approval Threshold ($${policy.approval_mrr_threshold.toLocaleString()}/mo).` : ""}`,
    message: unresolvedRiskEscalation
      ? `SAFETY ESCALATION -> AWAITING APPROVAL: Hard ${maxRounds}-round budget ended with residual risk ${currentRiskScore}% (above ${policy.risk_exit_threshold}% threshold). Staged /rescue/${token} for operator review — Auto-Pilot refused unapproved send.`
      : mrrThresholdEscalation && event.mode !== "approval"
        ? `MRR THRESHOLD GATE -> AWAITING APPROVAL: ${customer.company} ($${customer.mrr.toLocaleString()}/mo) meets/exceeds the $${policy.approval_mrr_threshold.toLocaleString()}/mo Enterprise Review policy cap. Staged /rescue/${token} — click "Approve & Deploy" to release.`
        : finalStatus === "awaiting_approval"
          ? `Rescue Micro-Page staged at /rescue/${token}. Paused in AWAITING APPROVAL — click "Approve & Deploy" to release to ${customer.name}.`
          : `Rescue Micro-Page deployed live at /rescue/${token} via Auto-Pilot. Ready for ${customer.name} to accept and lock in $${customer.mrr.toLocaleString()} MRR.`,
    offer: lastCompliantOffer,
    policy_check: executionGate,
    rubric: null,
    simulated_risk_score: currentRiskScore,
    engine_used: "deterministic-policy",
    latency_ms: Math.max(1, Date.now() - execStartedAt),
  });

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
    message:
      finalStatus === "awaiting_approval"
        ? "Awaiting human operator approval."
        : "Rescue Micro-Page deployed live.",
  });

  await emit({
    type: "complete",
    event: updatedEvent,
    rescue_offer: rescueOffer,
    chain_verification: verification,
  });
}
