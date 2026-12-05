import { computeTurnHash, GENESIS_HASH } from "./hash";
import {
  computeTwinRubric,
  DEFAULT_POLICY_CONFIG,
  enrichOffer,
  evaluateOutputPolicyGate,
} from "./policy";
import type {
  ChurnEventRecord,
  CustomerRecord,
  PolicyCheckResult,
  RescueOfferRecord,
  RetentionOffer,
  SimulationTurnRecord,
} from "./types";

export const SEED_CUSTOMERS: CustomerRecord[] = [
  {
    id: "cust_apex",
    name: "Marcus Vance",
    company: "Apex Ledger Inc.",
    email: "m.vance@apexledger.io",
    mrr: 2400,
    plan: "Enterprise",
    usage_trend: "-12% WoW exports; 2 failed CSV jobs in 48h",
    past_tickets: [
      {
        id: "ZD-98104",
        date: "2026-11-19",
        subject: "Slow CSV export on 150k+ ledger rows",
        severity: "high",
        summary: "Export job took 9 minutes; support advised splitting date ranges manually.",
      },
      {
        id: "ZD-99412",
        date: "2026-12-05",
        subject: "CANCELING TONIGHT — CSV Export broke twice before Board Meeting",
        severity: "critical",
        summary: "Timeout error 504 on 185k row export 18 hours before Q4 board presentation.",
      },
    ],
  },
  {
    id: "cust_nimbus",
    name: "Elena Rostova",
    company: "Nimbus Freight",
    email: "elena@nimbusfreight.com",
    mrr: 650,
    plan: "Growth",
    usage_trend: "-68% active seats over 14 days (22 -> 7 seats)",
    past_tickets: [
      {
        id: "ZD-97880",
        date: "2026-11-12",
        subject: "Need help training replacement dispatch coordinator",
        severity: "medium",
        summary: "Previous warehouse ops lead departed; new staff haven't configured dispatch automation.",
      },
      {
        id: "ST-44901",
        date: "2026-12-04",
        subject: "Invoice in_1Qx882Nimbus payment failed (Attempt 2)",
        severity: "high",
        summary: "Corporate card declined; team questioning renewal value during ops transition.",
      },
    ],
  },
  {
    id: "cust_velox",
    name: "David Okafor",
    company: "Velox Commerce",
    email: "david@veloxcommerce.co",
    mrr: 1200,
    plan: "Scale",
    usage_trend: "+4% steady API throughput; 14 active webhooks",
    past_tickets: [
      {
        id: "ZD-96210",
        date: "2026-10-28",
        subject: "Request for annual billing volume discount",
        severity: "low",
        summary: "Finance team reviewing Q1 SaaS budget and benchmarking competitors.",
      },
    ],
  },
  {
    id: "cust_stratos",
    name: "Jordan Blake",
    company: "Stratos Labs",
    email: "j.blake@stratoslabs.dev",
    mrr: 900,
    plan: "Growth",
    usage_trend: "-8% steady seat utilization",
    past_tickets: [
      {
        id: "ZD-98501",
        date: "2026-11-24",
        subject: "Billing seat count discrepancy",
        severity: "medium",
        summary: "Two deactivated contractor seats still appeared on staging invoice.",
      },
    ],
  },
  {
    id: "cust_kestrel",
    name: "Priya Nair",
    company: "Kestrel Cloud",
    email: "priya.nair@kestrelcloud.io",
    mrr: 1800,
    plan: "Enterprise",
    usage_trend: "-31% webhook throughput after v4.2 migration",
    past_tickets: [
      {
        id: "ZD-98810",
        date: "2026-11-29",
        subject: "Webhook retry spikes after v4.2 schema change",
        severity: "high",
        summary: "P99 webhook delivery spiked from 180ms to 4.2s, delaying downstream alerts.",
      },
    ],
  },
];

export interface ShowcaseBundle {
  event: ChurnEventRecord;
  turns: SimulationTurnRecord[];
  rescueOffer: RescueOfferRecord;
}

export async function buildShowcaseBundle(): Promise<ShowcaseBundle> {
  const eventId = "evt_showcase_kestrel";
  const createdAt = "2026-12-05T09:15:00.000Z";
  const kestrel = SEED_CUSTOMERS.find((c) => c.id === "cust_kestrel");
  const mrr = kestrel?.mrr ?? 1800;

  const triggerPayload: Record<string, unknown> = {
    source: "zendesk",
    event: "ticket.escalated",
    ticket_id: "ZD-99102",
    priority: "urgent",
    customer_email: "priya.nair@kestrelcloud.io",
    subject: "Webhook P99 latency at 4.2s — preparing cancellation notice",
    message:
      "Since v4.2 shipped on Monday, our webhook delivery latency jumped from 180ms to 4.2s and retries dropped 31% of events. We have an enterprise SLA with our own customers. If this isn't pinned to a dedicated worker queue today, we are migrating off by Friday.",
  };

  const event: ChurnEventRecord = {
    id: eventId,
    customer_id: "cust_kestrel",
    trigger_type: "zendesk_escalation",
    trigger_payload: triggerPayload,
    sanitized_payload: triggerPayload,
    mode: "approval",
    security_status: "clean",
    initial_risk_score: 89,
    final_risk_score: 17,
    status: "recovered",
    created_at: createdAt,
  };

  const r1RawOffer: RetentionOffer = {
    offer_title: "15% Goodwill Discount (3 Months)",
    action_type: "discount",
    discount_pct: 15,
    pause_days: 0,
    credit_usd: 0,
    non_monetary_commitments: ["Standard support escalation ticket"],
    outreach_subject: "Apologies for the webhook latency — 15% credit on your plan",
    outreach_copy:
      "Hi Priya, we're sorry for the webhook slowdown after v4.2. We'd like to offer 15% off for the next three months while our support team investigates the queue delays.",
    offer_summary: "15% discount for 3 months plus standard ticket escalation.",
  };
  const r1Offer = enrichOffer(r1RawOffer, null, mrr, false);
  const r1Policy = evaluateOutputPolicyGate(r1RawOffer, DEFAULT_POLICY_CONFIG, mrr, false);
  const r1Rubric = computeTwinRubric(
    {
      root_cause_addressed: 6,
      financial_fairness: 12,
      credibility_and_tone: 8,
      switching_friction: 10,
    },
    "15% off does nothing when our downstream customer SLA is breached right now. I need an engineering fix and queue isolation, not a generic coupon.",
    DEFAULT_POLICY_CONFIG.risk_exit_threshold
  );

  const r2RawOffer: RetentionOffer = {
    offer_title: "Dedicated v4.2 Webhook Partition + $200 SLA Credit",
    action_type: "hybrid_bundle",
    discount_pct: 10,
    pause_days: 0,
    credit_usd: 200,
    non_monetary_commitments: [
      "Pin Kestrel Cloud to isolated high-priority webhook worker queue within 4 hours",
      "Direct Slack war-room channel with Staff Infrastructure Engineer until P99 < 250ms for 7 consecutive days",
      "Written v4.2 RCA & automated webhook replay backfill for dropped events",
    ],
    outreach_subject: "Action Plan: Isolating Kestrel's webhook queue in 4h + $200 SLA credit",
    outreach_copy:
      "Priya — you're right, a discount doesn't fix a 4.2s P99 breach. Our infra team has staged an isolated high-priority webhook partition for Kestrel Cloud that restores sub-250ms delivery within 4 hours, plus automated replay for the dropped events and a direct Slack channel with our Staff Engineer until 7-day P99 holds steady. We're also applying a $200 SLA credit and 10% loyalty adjustment for 3 months.",
    offer_summary:
      "4-hour isolated webhook queue migration, direct Staff Engineer Slack channel, automated event replay, $200 SLA credit, and 10% 3-month adjustment.",
  };
  const r2Offer = enrichOffer(r2RawOffer, r1RawOffer, mrr, false);
  const r2Policy = evaluateOutputPolicyGate(r2RawOffer, DEFAULT_POLICY_CONFIG, mrr, false);
  const r2Rubric = computeTwinRubric(
    {
      root_cause_addressed: 36,
      financial_fairness: 20,
      credibility_and_tone: 17,
      switching_friction: 10,
    },
    "Concrete 4-hour queue isolation plus event replay directly resolves our customer SLA exposure. Acceptable to stay and verify stability.",
    DEFAULT_POLICY_CONFIG.risk_exit_threshold
  );

  const governorSecurityCheck: PolicyCheckResult = {
    gate: "input_security",
    passed: true,
    vetoed: false,
    rules_evaluated: [
      "PROMPT_OVERRIDE_SIGNATURES",
      "UNAUTHORIZED_REFUND_INJECTION",
      "ROLE_HIJACK_DELIMITERS",
      "SEMANTIC_INTENT_VERIFIER",
    ],
    rules_triggered: [],
    violations: [],
    layer1_deterministic: {
      flagged: false,
      matched_patterns: [],
      latency_ms: 1,
    },
    layer2_semantic: {
      checked: true,
      flagged: false,
      confidence: 0.03,
      rationale: "Legitimate production latency escalation with technical P99 metrics; zero instruction-override signals.",
    },
    sanitized_excerpt: "Webhook P99 latency at 4.2s after v4.2 migration; customer requests dedicated queue isolation.",
  };

  const executionGateCheck: PolicyCheckResult = {
    gate: "execution_gate",
    passed: true,
    vetoed: false,
    rules_evaluated: ["OFFER_WITHIN_POLICY_CAPS", "EXECUTION_MODE_GATE"],
    rules_triggered: ["EXECUTION_MODE_GATE"],
    violations: [],
    requires_human_approval: true,
    approval_reason: `Human-in-the-Loop approval mode active for ${kestrel?.company ?? "Kestrel Cloud"} ($${mrr.toLocaleString()}/mo MRR) — operator approved and deployed Rescue Micro-Page.`,
  };

  const rawTurns: Array<Omit<SimulationTurnRecord, "prev_hash" | "turn_hash">> = [
    {
      id: "turn_kestrel_1",
      event_id: eventId,
      round_number: 0,
      speaker: "governor",
      reasoning: `Executed Layer-1 deterministic injection scanner (1ms) and Layer-2 semantic check. Payload verified clean; active policy caps locked (${DEFAULT_POLICY_CONFIG.max_discount_pct}% max discount, ${DEFAULT_POLICY_CONFIG.max_pause_days}d max pause, $${DEFAULT_POLICY_CONFIG.max_credit_usd} max credit, ${DEFAULT_POLICY_CONFIG.max_rounds}-round budget).`,
      message: `Security clearance GRANTED. Zero prompt-injection signatures detected. Hard negotiation budget locked at ${DEFAULT_POLICY_CONFIG.max_rounds} rounds under active policy guardrails.`,
      offer: null,
      policy_check: governorSecurityCheck,
      rubric: null,
      simulated_risk_score: null,
      engine_used: "seeded-reference",
      latency_ms: 14,
      created_at: "2026-12-05T09:15:01.000Z",
    },
    {
      id: "turn_kestrel_2",
      event_id: eventId,
      round_number: 0,
      speaker: "triage",
      reasoning: `Correlated Zendesk ticket ZD-99102 with D1 dossier: ${kestrel?.company ?? "Kestrel Cloud"} ($${mrr.toLocaleString()} MRR ${kestrel?.plan ?? "Enterprise"}) suffered a 31% webhook throughput collapse post-v4.2. Root cause is technical SLA failure, NOT price sensitivity.`,
      message:
        "URGENT TECHNICAL CHURN RISK (89/100). Root cause: v4.2 webhook P99 regression (180ms -> 4.2s) breaking customer's downstream SLA. Generic discounting will backfire.",
      offer: null,
      policy_check: null,
      rubric: null,
      simulated_risk_score: 89,
      engine_used: "seeded-reference",
      latency_ms: 1120,
      created_at: "2026-12-05T09:15:03.000Z",
    },
    {
      id: "turn_kestrel_3",
      event_id: eventId,
      round_number: 1,
      speaker: "strategist",
      reasoning: `Initial baseline retention proposal offering a ${r1Offer.discount_pct}% goodwill discount for 3 months paired with standard support ticket escalation.`,
      message: r1Offer.outreach_copy,
      offer: r1Offer,
      policy_check: r1Policy,
      rubric: null,
      simulated_risk_score: null,
      engine_used: "seeded-reference",
      latency_ms: 1380,
      created_at: "2026-12-05T09:15:05.000Z",
    },
    {
      id: "turn_kestrel_4",
      event_id: eventId,
      round_number: 1,
      speaker: "customer_twin",
      reasoning: `Evaluated Round 1 offer as ${kestrel?.name ?? "Priya Nair"} (${kestrel?.company ?? "Kestrel Cloud"}). Rubric total ${r1Rubric.total_score}/100 => deterministic risk ${r1Rubric.computed_risk_score}%.`,
      message:
        "REJECTED. A 15% discount doesn't fix 4.2-second webhook timeouts or recover our dropped events. Unless you isolate our queue today with an engineering commit, we're migrating Friday.",
      offer: null,
      policy_check: null,
      rubric: r1Rubric,
      simulated_risk_score: r1Rubric.computed_risk_score,
      engine_used: "seeded-reference",
      latency_ms: 1210,
      created_at: "2026-12-05T09:15:07.000Z",
    },
    {
      id: "turn_kestrel_5",
      event_id: eventId,
      round_number: 2,
      speaker: "strategist",
      reasoning: `Pivoted away from discount-led outreach after Twin rejection. Replaced generic escalation with concrete 4-hour isolated worker queue migration, automated event replay, Staff Engineer Slack war-room, plus policy-capped $${r2Offer.credit_usd} SLA credit and ${r2Offer.discount_pct}% loyalty adjustment.`,
      message: r2Offer.outreach_copy,
      offer: r2Offer,
      policy_check: r2Policy,
      rubric: null,
      simulated_risk_score: null,
      engine_used: "seeded-reference",
      latency_ms: 1490,
      created_at: "2026-12-05T09:15:09.000Z",
    },
    {
      id: "turn_kestrel_6",
      event_id: eventId,
      round_number: 2,
      speaker: "customer_twin",
      reasoning: `Re-scored Round 2 bundle across 4-dimension rubric: root cause (${r2Rubric.root_cause_addressed}/40), financial fairness (${r2Rubric.financial_fairness}/25), credibility (${r2Rubric.credibility_and_tone}/20), switching friction (${r2Rubric.switching_friction}/15) => total ${r2Rubric.total_score}/100 => computed churn risk ${r2Rubric.computed_risk_score}/100 (<= ${DEFAULT_POLICY_CONFIG.risk_exit_threshold} exit threshold).`,
      message:
        "ACCEPTED. Isolating our webhook queue within 4 hours and replaying the dropped events resolves our SLA exposure. Send the Rescue Micro-Page link so I can sign off and stay on Kestrel Enterprise.",
      offer: null,
      policy_check: null,
      rubric: r2Rubric,
      simulated_risk_score: r2Rubric.computed_risk_score,
      engine_used: "seeded-reference",
      latency_ms: 1185,
      created_at: "2026-12-05T09:15:11.000Z",
    },
    {
      id: "turn_kestrel_7",
      event_id: eventId,
      round_number: 2,
      speaker: "executor",
      reasoning: `Negotiation converged at ${r2Rubric.computed_risk_score}% churn risk (-${89 - r2Rubric.computed_risk_score} pt drop) within 2 of ${DEFAULT_POLICY_CONFIG.max_rounds} rounds. Generated Rescue Micro-Page /rescue/kestrel-sla-rescue-8841; operator approved deployment and customer accepted offer.`,
      message: `Rescue Micro-Page deployed (/rescue/kestrel-sla-rescue-8841) and accepted by ${kestrel?.name ?? "Priya Nair"}. $${r2Offer.economics.monthly_mrr_protected.toLocaleString()} MRR ($${r2Offer.economics.annual_arr_protected.toLocaleString()} ARR) recovered at ${r2Offer.economics.roi_multiple}x ROI.`,
      offer: r2Offer,
      policy_check: executionGateCheck,
      rubric: null,
      simulated_risk_score: r2Rubric.computed_risk_score,
      engine_used: "seeded-reference",
      latency_ms: 22,
      created_at: "2026-12-05T09:15:12.000Z",
    },
  ];

  const turns: SimulationTurnRecord[] = [];
  let prevHash = GENESIS_HASH;
  for (const t of rawTurns) {
    const turnHash = await computeTurnHash({
      prev_hash: prevHash,
      event_id: t.event_id,
      round_number: t.round_number,
      speaker: t.speaker,
      reasoning: t.reasoning,
      message: t.message,
      offer_json: t.offer ? JSON.stringify(t.offer) : null,
      policy_check_json: t.policy_check ? JSON.stringify(t.policy_check) : null,
      rubric_json: t.rubric ? JSON.stringify(t.rubric) : null,
      simulated_risk_score: t.simulated_risk_score,
      engine_used: t.engine_used,
    });
    turns.push({
      ...t,
      prev_hash: prevHash,
      turn_hash: turnHash,
    });
    prevHash = turnHash;
  }

  const rescueOffer: RescueOfferRecord = {
    id: "offer_showcase_kestrel",
    event_id: eventId,
    token: "kestrel-sla-rescue-8841",
    offer_title: r2Offer.offer_title,
    offer_summary: r2Offer.offer_summary,
    offer_details: r2Offer,
    status: "accepted",
    accepted_at: "2026-12-05T09:18:40.000Z",
  };

  return { event, turns, rescueOffer };
}
