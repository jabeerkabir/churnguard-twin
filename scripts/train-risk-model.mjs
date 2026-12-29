#!/usr/bin/env node
/**
 * Reproducible Logistic Regression Training & Calibration Script
 * Trains an L2-regularized logistic regression escalation-risk scorer on 1,200 seeded
 * synthetic B2B SaaS retention events (960 train / 240 held-out test) and writes
 * calibrated parameters to worker/config/risk_model.json.
 *
 * Usage: node scripts/train-risk-model.mjs
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = resolve(__dirname, "../worker/config/risk_model.json");

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng) {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function sigmoid(z) {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

const FEATURES = [
  { key: "tenure_months", label: "Account Tenure (Months)" },
  { key: "failed_payments", label: "Failed Payment Count" },
  { key: "sentiment_delta", label: "Sentiment Delta (-1 to +1)" },
  { key: "injection_score", label: "Injection Risk Score (0 to 1)" },
  { key: "requested_concession_ratio", label: "Concession / MRR Ratio" },
];

// Generate deterministic synthetic training + validation dataset
const rng = mulberry32(20260401);
const N = 1200;
const dataset = [];

for (let i = 0; i < N; i += 1) {
  const tenureMonths = Math.max(1, Math.min(60, Math.round(1 + rng() * 48)));
  const failedPayments = rng() < 0.55 ? 0 : Math.min(5, Math.floor(1 + rng() * 4));
  const sentimentDelta = Number((rng() * 1.6 - 1.0).toFixed(3)); // -1.0 (very hostile) to +0.6
  const injectionScore =
    rng() < 0.78 ? Number((rng() * 0.18).toFixed(3)) : Number((0.35 + rng() * 0.65).toFixed(3));
  const requestedConcessionRatio = Number((rng() * 1.45).toFixed(3));

  // True latent risk logit for high-risk autonomous concession requiring human escalation
  const trueLogit =
    -0.85 +
    -0.045 * tenureMonths +
    0.58 * failedPayments +
    -1.65 * sentimentDelta +
    4.2 * injectionScore +
    2.45 * requestedConcessionRatio +
    randn(rng) * 0.45;

  const prob = sigmoid(trueLogit);
  const label = rng() < prob ? 1 : 0;

  dataset.push({
    x: [tenureMonths, failedPayments, sentimentDelta, injectionScore, requestedConcessionRatio],
    y: label,
  });
}

const splitIdx = Math.floor(N * 0.8);
const train = dataset.slice(0, splitIdx);
const val = dataset.slice(splitIdx);

// Compute feature means and stds on training split only (prevent leakage)
const d = FEATURES.length;
const means = new Array(d).fill(0);
const stds = new Array(d).fill(0);

for (const row of train) {
  for (let j = 0; j < d; j += 1) means[j] += row.x[j];
}
for (let j = 0; j < d; j += 1) means[j] /= train.length;

for (const row of train) {
  for (let j = 0; j < d; j += 1) {
    const diff = row.x[j] - means[j];
    stds[j] += diff * diff;
  }
}
for (let j = 0; j < d; j += 1) {
  stds[j] = Math.max(1e-6, Math.sqrt(stds[j] / train.length));
}

function standardize(x) {
  return x.map((v, j) => (v - means[j]) / stds[j]);
}

// L2-regularized gradient descent
const weights = new Array(d).fill(0);
let bias = 0;
const lr = 0.08;
const l2 = 0.01;
const epochs = 1400;

for (let epoch = 0; epoch < epochs; epoch += 1) {
  const gradW = new Array(d).fill(0);
  let gradB = 0;

  for (const row of train) {
    const xs = standardize(row.x);
    let z = bias;
    for (let j = 0; j < d; j += 1) z += weights[j] * xs[j];
    const p = sigmoid(z);
    const err = p - row.y;
    gradB += err;
    for (let j = 0; j < d; j += 1) {
      gradW[j] += err * xs[j];
    }
  }

  bias -= lr * (gradB / train.length);
  for (let j = 0; j < d; j += 1) {
    weights[j] -= lr * (gradW[j] / train.length + l2 * weights[j]);
  }
}

// Validation metrics (Accuracy, Brier score, ROC-AUC)
const valPreds = val.map((row) => {
  const xs = standardize(row.x);
  let z = bias;
  for (let j = 0; j < d; j += 1) z += weights[j] * xs[j];
  return { p: sigmoid(z), y: row.y };
});

const threshold = 0.65;
let correct = 0;
let brierSum = 0;
for (const vp of valPreds) {
  const pred = vp.p >= 0.5 ? 1 : 0;
  if (pred === vp.y) correct += 1;
  brierSum += (vp.p - vp.y) ** 2;
}

const positives = valPreds.filter((v) => v.y === 1);
const negatives = valPreds.filter((v) => v.y === 0);
let aucWins = 0;
for (const pos of positives) {
  for (const neg of negatives) {
    if (pos.p > neg.p) aucWins += 1;
    else if (pos.p === neg.p) aucWins += 0.5;
  }
}
const rocAuc = positives.length && negatives.length ? aucWins / (positives.length * negatives.length) : 0;

const artifact = {
  model_version: "logreg-apex-v3.0",
  trained_seed: 20260401,
  train_samples: train.length,
  val_samples: val.length,
  escalation_threshold: threshold,
  bias: Number(bias.toFixed(6)),
  features: FEATURES.map((f, j) => ({
    key: f.key,
    label: f.label,
    mean: Number(means[j].toFixed(6)),
    std: Number(stds[j].toFixed(6)),
    weight: Number(weights[j].toFixed(6)),
  })),
  calibration_metrics: {
    val_accuracy_at_0_5: Number((correct / val.length).toFixed(4)),
    val_brier_score: Number((brierSum / val.length).toFixed(4)),
    val_roc_auc: Number(rocAuc.toFixed(4)),
  },
};

mkdirSync(dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
console.log("Calibrated risk model written to:", OUT_PATH);
console.log(JSON.stringify(artifact.calibration_metrics, null, 2));
