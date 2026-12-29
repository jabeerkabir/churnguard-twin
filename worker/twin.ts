import { computeOfferEconomics } from "../shared/policy";
import type { RetentionOffer } from "../shared/types";
import type { CounterfactualTwinResult, TwinActionOutcome } from "../shared/v3Types";
import { computeEffectiveGrossMargin } from "./governorEngine";

export type PrimaryChurnDriver =
  | "technical_reliability"
  | "billing_friction"
  | "price_competition"
  | "onboarding_gap";

export interface CounterfactualTwinInput {
  seed?: number;
  seedKey?: string;
  customerMrr: number;
  initialRiskScore: number; // 0..100
  primaryDriver: PrimaryChurnDriver;
  grossMarginBaseline?: number;
  minGrossMarginFloor?: number;
  rolloutsPerCandidate?: number;
  candidateOffer?: RetentionOffer | null;
}

/**
 * Deterministic 32-bit FNV-1a hash to derive reproducible integer seeds from event/customer IDs.
 */
export function deriveDeterministicSeed(seedKey: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedKey.length; i += 1) {
    h ^= seedKey.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) || 1337;
}

/**
 * Fast deterministic seeded PRNG (Mulberry32). Identical seed => identical 500 rollouts everywhere.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const loVal = sorted[lo] ?? 0;
  const hiVal = sorted[hi] ?? loVal;
  return loVal + (hiVal - loVal) * (pos - lo);
}

interface CandidateSpec {
  action: TwinActionOutcome["action"];
  label: string;
  discountPct: number;
  pauseDays: number;
  creditUsd: number;
  operationalScore: number; // 0..1 strength of non-monetary remediation
}

function simulateCandidate(params: {
  spec: CandidateSpec;
  rng: () => number;
  customerMrr: number;
  initialRiskScore: number;
  primaryDriver: PrimaryChurnDriver;
  grossMarginBaseline: number;
  minGrossMarginFloor: number;
  rollouts: number;
}): TwinActionOutcome {
  const { spec, rng, customerMrr, initialRiskScore, primaryDriver, grossMarginBaseline, minGrossMarginFloor, rollouts } =
    params;

  const syntheticOffer: RetentionOffer = {
    offer_title: spec.label,
    action_type: "hybrid_bundle",
    discount_pct: spec.discountPct,
    pause_days: spec.pauseDays,
    credit_usd: spec.creditUsd,
    non_monetary_commitments: [],
    outreach_subject: spec.label,
    outreach_copy: spec.label,
    offer_summary: spec.label,
  };
  const econ = computeOfferEconomics(customerMrr, syntheticOffer);
  const concessionCostUsd = econ.estimated_concession_cost_12m;
  const effectiveMargin = computeEffectiveGrossMargin(
    customerMrr,
    concessionCostUsd,
    grossMarginBaseline
  );
  const marginFloorHeld = effectiveMargin >= minGrossMarginFloor;

  // Base retention probability if no concession is given
  const baseStayProb = Math.max(0.05, Math.min(0.75, 1 - initialRiskScore / 100));

  // Driver-aware behavioral sensitivity coefficients
  const discountRelief = Math.min(1, spec.discountPct / 30);
  const pauseRelief = Math.min(1, spec.pauseDays / 21);
  const creditRelief = Math.min(1, spec.creditUsd / Math.max(150, customerMrr * 0.4));
  const opsRelief = spec.operationalScore;

  let uplift = 0;
  switch (primaryDriver) {
    case "technical_reliability":
      uplift = 0.56 * opsRelief + 0.14 * creditRelief + 0.08 * discountRelief + 0.04 * pauseRelief;
      break;
    case "billing_friction":
      uplift = 0.38 * pauseRelief + 0.24 * creditRelief + 0.22 * discountRelief + 0.18 * opsRelief;
      break;
    case "price_competition":
      uplift = 0.42 * discountRelief + 0.20 * creditRelief + 0.24 * opsRelief + 0.05 * pauseRelief;
      break;
    case "onboarding_gap":
      uplift = 0.46 * opsRelief + 0.28 * pauseRelief + 0.14 * creditRelief + 0.08 * discountRelief;
      break;
  }

  // Escalation action provides high-touch executive rescue boost with moderate cost
  if (spec.action === "escalate") {
    uplift = Math.max(uplift, 0.44);
  }
  if (spec.action === "hold") {
    uplift = 0;
  }

  const netValues: number[] = new Array<number>(rollouts);
  let saves = 0;
  let savedMrrSum = 0;

  for (let i = 0; i < rollouts; i += 1) {
    // Triangular zero-mean behavioral noise [-0.14, +0.14]
    const noise = (rng() - rng()) * 0.14;
    const trialSaveProb = Math.max(0.02, Math.min(0.96, baseStayProb + uplift + noise));
    const retained = rng() < trialSaveProb;

    // Retained accounts realize 8..12 months of gross-margin-adjusted MRR over the 12m window
    const realizedMonths = retained ? 8.5 + rng() * 3.5 : 0;
    const grossContribution = customerMrr * realizedMonths * grossMarginBaseline;

    // If churned despite offer, still risk partial credit/ops cost leakage (~15%)
    const realizedCost = retained ? concessionCostUsd : concessionCostUsd * 0.15;
    const netVal = grossContribution - realizedCost;

    netValues[i] = netVal;
    if (retained) {
      saves += 1;
      savedMrrSum += Math.max(0, customerMrr - concessionCostUsd / 12);
    }
  }

  netValues.sort((a, b) => a - b);
  const saveProbability = Number((saves / rollouts).toFixed(4));
  const expectedNetMrrSavedUsd = Number((savedMrrSum / rollouts).toFixed(2));
  const paybackMonths =
    concessionCostUsd <= 0
      ? 0
      : Number(
          (
            concessionCostUsd /
            Math.max(1, customerMrr * grossMarginBaseline * Math.max(0.1, saveProbability))
          ).toFixed(2)
        );

  return {
    action: spec.action,
    label: spec.label,
    discountPct: spec.discountPct,
    pauseDays: spec.pauseDays,
    creditUsd: spec.creditUsd,
    rollouts,
    saveProbability,
    expectedNetMrrSavedUsd,
    concessionCostUsd: Math.round(concessionCostUsd),
    paybackMonths,
    marginFloorHeld,
    effectiveGrossMargin: effectiveMargin,
    p10NetValueUsd: Math.round(quantile(netValues, 0.1)),
    p50NetValueUsd: Math.round(quantile(netValues, 0.5)),
    p90NetValueUsd: Math.round(quantile(netValues, 0.9)),
  };
}

/**
 * Deterministic Seeded Counterfactual Digital Twin.
 * Executes 500 synthetic behavioral rollouts per candidate offer (Hold / Pause / Downgrade /
 * Modest Credit / Escalate + active Strategist candidate) and outputs p10 / p50 / p90 confidence bands.
 */
export function runCounterfactualTwin(
  input: CounterfactualTwinInput
): CounterfactualTwinResult {
  const seed =
    input.seed ??
    deriveDeterministicSeed(
      input.seedKey ?? `${input.customerMrr}:${input.initialRiskScore}:${input.primaryDriver}`
    );
  const rollouts = Math.max(100, input.rolloutsPerCandidate ?? 500);
  const grossMarginBaseline = input.grossMarginBaseline ?? 0.78;
  const minGrossMarginFloor = input.minGrossMarginFloor ?? 0.6;

  const specs: CandidateSpec[] = [
    {
      action: "hold",
      label: "Hold (No Concession)",
      discountPct: 0,
      pauseDays: 0,
      creditUsd: 0,
      operationalScore: 0.05,
    },
    {
      action: "pause",
      label: "14-Day Billing Pause",
      discountPct: 0,
      pauseDays: 14,
      creditUsd: 0,
      operationalScore: 0.35,
    },
    {
      action: "downgrade",
      label: "Tier Rightsize (15% 3m)",
      discountPct: 15,
      pauseDays: 0,
      creditUsd: 0,
      operationalScore: 0.3,
    },
    {
      action: "modest_credit",
      label: "Modest Credit ($150 + SLA)",
      discountPct: 10,
      pauseDays: 0,
      creditUsd: Math.min(150, Math.round(input.customerMrr * 0.25)),
      operationalScore: 0.72,
    },
    {
      action: "escalate",
      label: "Executive Human Escalation",
      discountPct: 0,
      pauseDays: 7,
      creditUsd: 100,
      operationalScore: 0.85,
    },
  ];

  if (input.candidateOffer) {
    const commitments = input.candidateOffer.non_monetary_commitments.length;
    specs.push({
      action: "candidate_offer",
      label: input.candidateOffer.offer_title.slice(0, 48),
      discountPct: input.candidateOffer.discount_pct,
      pauseDays: input.candidateOffer.pause_days,
      creditUsd: input.candidateOffer.credit_usd,
      operationalScore: Math.min(0.95, 0.25 + commitments * 0.24),
    });
  }

  const rng = createSeededRng(seed);
  const candidates = specs.map((spec) =>
    simulateCandidate({
      spec,
      rng,
      customerMrr: input.customerMrr,
      initialRiskScore: input.initialRiskScore,
      primaryDriver: input.primaryDriver,
      grossMarginBaseline,
      minGrossMarginFloor,
      rollouts,
    })
  );

  // Recommend highest p50 net value among margin-floor-compliant actions
  const compliant = candidates.filter((c) => c.marginFloorHeld);
  const pool = compliant.length > 0 ? compliant : candidates;
  const best = pool.reduce((a, b) => (b.p50NetValueUsd > a.p50NetValueUsd ? b : a), pool[0]!);
  const selectedCandidate =
    candidates.find((c) => c.action === "candidate_offer") ?? best;

  return {
    seed,
    rolloutsPerCandidate: rollouts,
    grossMarginBaseline,
    minGrossMarginFloor,
    recommendedAction: best.action,
    selectedCandidate,
    candidates,
  };
}
