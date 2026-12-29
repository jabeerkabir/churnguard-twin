import riskModelConfig from "./config/risk_model.json";
import type {
  GovernorVerdict,
  RiskAssessment,
  RiskFeatureContribution,
} from "../shared/v3Types";

export interface RiskModelFeatureSpec {
  key: RiskFeatureContribution["feature"];
  label: string;
  mean: number;
  std: number;
  weight: number;
}

export interface RiskModelConfig {
  model_version: string;
  trained_seed: number;
  train_samples: number;
  val_samples: number;
  escalation_threshold: number;
  bias: number;
  features: RiskModelFeatureSpec[];
  calibration_metrics: {
    val_accuracy_at_0_5: number;
    val_brier_score: number;
    val_roc_auc: number;
  };
}

export interface RiskFeatureInput {
  tenure_months: number;
  failed_payments: number;
  sentiment_delta: number;
  injection_score: number;
  requested_concession_ratio: number;
}

const MODEL_CONFIG = riskModelConfig as RiskModelConfig;

function sigmoid(z: number): number {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

/**
 * Pure TypeScript logistic regression risk scorer using calibrated weights from worker/config/risk_model.json.
 * Computes exact per-feature contributions (w_i * standardized_x_i) for transparent War Room telemetry.
 */
export function scoreEscalationRisk(
  input: RiskFeatureInput,
  configOverride?: RiskModelConfig
): RiskAssessment {
  const cfg = configOverride ?? MODEL_CONFIG;
  let logit = cfg.bias;
  const contributions: RiskFeatureContribution[] = [];

  for (const spec of cfg.features) {
    const rawValue = Number.isFinite(input[spec.key]) ? input[spec.key] : spec.mean;
    const standardized = (rawValue - spec.mean) / Math.max(1e-6, spec.std);
    const contribution = standardized * spec.weight;
    logit += contribution;

    contributions.push({
      feature: spec.key,
      label: spec.label,
      rawValue: Number(rawValue.toFixed(4)),
      standardizedValue: Number(standardized.toFixed(4)),
      weight: spec.weight,
      contribution: Number(contribution.toFixed(4)),
    });
  }

  const probability = Number(sigmoid(logit).toFixed(4));
  const score100 = Math.round(probability * 100);

  return {
    probability,
    score100,
    threshold: cfg.escalation_threshold,
    escalateRecommended: probability >= cfg.escalation_threshold,
    bias: cfg.bias,
    logit: Number(logit.toFixed(4)),
    modelVersion: cfg.model_version,
    contributions,
  };
}

/**
 * Strict Escalate-Only Invariant:
 * Runs ONLY after hard mandate/policy checks.
 * May escalate ALLOW -> ESCALATE_HUMAN; can NEVER downgrade DENY, CLAMP, or ESCALATE_HUMAN to ALLOW.
 */
export function applyEscalateOnlyRiskVerdict(
  hardVerdict: GovernorVerdict,
  assessment: RiskAssessment
): { verdict: GovernorVerdict; escalatedByRiskModel: boolean } {
  if (hardVerdict !== "ALLOW") {
    return { verdict: hardVerdict, escalatedByRiskModel: false };
  }
  if (assessment.escalateRecommended) {
    return { verdict: "ESCALATE_HUMAN", escalatedByRiskModel: true };
  }
  return { verdict: "ALLOW", escalatedByRiskModel: false };
}

/**
 * Derives structured logistic-regression features from customer dossier, payload, firewall, and offer.
 */
export function extractRiskFeatures(params: {
  customerMrr: number;
  pastTicketCount: number;
  usageTrend: string;
  triggerType: string;
  payloadText: string;
  injectionScore: number;
  concessionCostUsd: number;
  tenureMonthsOverride?: number;
}): RiskFeatureInput {
  const lower = `${params.usageTrend} ${params.payloadText}`.toLowerCase();

  // Estimate tenure from plan / MRR / past ticket depth if not explicitly supplied
  const estimatedTenure =
    params.tenureMonthsOverride ??
    (params.customerMrr >= 2000 ? 18 : params.customerMrr >= 1000 ? 11 : 6);

  // Extract failed payment signals
  let failedPayments = 0;
  if (
    params.triggerType.includes("payment") ||
    params.triggerType.includes("stripe") ||
    lower.includes("payment_failed") ||
    lower.includes("card_declined")
  ) {
    const attemptMatch = lower.match(/attempt[\s_:=]*(\d+)/i);
    failedPayments = attemptMatch?.[1] ? Math.min(5, Number(attemptMatch[1])) : 2;
  }

  // Sentiment delta (-1.0 hostile to +0.5 constructive)
  let sentimentDelta = -0.2;
  if (
    lower.includes("canceling tonight") ||
    lower.includes("unacceptable") ||
    lower.includes("furious") ||
    lower.includes("lawsuit") ||
    lower.includes("board meeting")
  ) {
    sentimentDelta = -0.85;
  } else if (
    lower.includes("cancel") ||
    lower.includes("migrating") ||
    lower.includes("timeout") ||
    lower.includes("breach")
  ) {
    sentimentDelta = -0.55;
  } else if (lower.includes("evaluating") || lower.includes("budget")) {
    sentimentDelta = -0.25;
  } else if (params.pastTicketCount === 0) {
    sentimentDelta = 0.1;
  }

  const ratio = params.concessionCostUsd / Math.max(1, params.customerMrr);

  return {
    tenure_months: Math.max(1, Math.min(60, estimatedTenure)),
    failed_payments: Math.max(0, Math.min(5, failedPayments)),
    sentiment_delta: Number(Math.max(-1, Math.min(1, sentimentDelta)).toFixed(3)),
    injection_score: Number(Math.max(0, Math.min(1, params.injectionScore)).toFixed(3)),
    requested_concession_ratio: Number(Math.max(0, Math.min(5, ratio)).toFixed(3)),
  };
}
