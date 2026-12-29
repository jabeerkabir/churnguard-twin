import type { z } from "zod";
import type { FinOpsBudgetSnapshot, OwaspTag, TraceSource } from "../shared/v3Types";

export type ByokProvider = "auto" | "gemini" | "openai" | "anthropic" | "openrouter";

export interface ByokCredentials {
  apiKey: string;
  provider: ByokProvider;
  model?: string;
}

export interface RunFinOpsTracker {
  budgetUsd: number;
  spentUsd: number;
  downshifted: boolean;
  tripped: boolean;
  totalInputTokens: number;
  totalOutputTokens: number;
}

export interface RunInferenceContext {
  /** Request-scoped circuit breaker so a 429 on gemini-4-hydrogen routes remaining turns in this single run directly to Tier-1b */
  primaryRateLimited: boolean;
  /** Per-run FinOps budget circuit breaker (80% auto-downshift, 100% hard stop) */
  finops?: RunFinOpsTracker;
  /** Optional simulated failure injection for Break-It Lab / tests */
  simulateHttpStatus?: number;
}

export interface StructuredLLMRequest<T> {
  taskName: string;
  systemInstruction: string;
  userPrompt: string;
  jsonSchema: Record<string, unknown>;
  validator: z.ZodType<T>;
  deterministicFallback: () => T;
  preferredModel?: string;
  thinkingLevel?: "minimal" | "low" | "medium";
  timeoutMs?: number;
}

export interface StructuredLLMResult<T> {
  data: T;
  engine_used: string;
  source: TraceSource;
  latency_ms: number;
  cost_usd: number;
  input_tokens: number;
  output_tokens: number;
  degraded: boolean;
  failure_http_status?: number;
  malformed_json?: boolean;
  timed_out?: boolean;
  budget_downshifted?: boolean;
  budget_tripped?: boolean;
  owasp_tags: OwaspTag[];
  fallback_reason?: string;
}

interface GeminiInteractionStep {
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
}

interface GeminiInteractionResponse {
  output_text?: string;
  steps?: GeminiInteractionStep[];
}

interface OpenAIChatResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
}

interface AnthropicMessagesResponse {
  content?: Array<{ type?: string; text?: string }>;
}

interface WorkersAiResponse {
  response?: string | Record<string, unknown>;
}

const GEMINI_INTERACTIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_API_REVISION = "2026-05-20";
export const GEMINI_FAST_FALLBACK_MODEL = "gemini-3.5-flash-lite";
const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";
const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const WORKERS_AI_FALLBACK_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/**
 * Per-1M token USD pricing estimates used for deterministic FinOps budget tracking.
 */
const MODEL_PRICING_PER_1M: Record<string, { inputUsd: number; outputUsd: number }> = {
  "gemini-4-hydrogen": { inputUsd: 2.5, outputUsd: 10.0 },
  "gemini-3.5-flash-lite": { inputUsd: 0.15, outputUsd: 0.6 },
  "workers-ai-fallback": { inputUsd: 0.08, outputUsd: 0.2 },
  "gpt-4.1-mini": { inputUsd: 0.4, outputUsd: 1.6 },
  "claude-sonnet-4-5": { inputUsd: 3.0, outputUsd: 15.0 },
  "deterministic-safe-mode": { inputUsd: 0, outputUsd: 0 },
};

export function createFinOpsTracker(budgetUsd = 0.05): RunFinOpsTracker {
  return {
    budgetUsd: Math.max(0.0005, budgetUsd),
    spentUsd: 0,
    downshifted: false,
    tripped: false,
    totalInputTokens: 0,
    totalOutputTokens: 0,
  };
}

export function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateCallCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const normalized = model.split(" ")[0]?.trim() ?? model;
  const rates =
    MODEL_PRICING_PER_1M[normalized] ??
    (normalized.includes("flash") || normalized.includes("mini")
      ? { inputUsd: 0.2, outputUsd: 0.8 }
      : { inputUsd: 2.0, outputUsd: 8.0 });

  const usd =
    (inputTokens / 1_000_000) * rates.inputUsd +
    (outputTokens / 1_000_000) * rates.outputUsd;
  return Number(usd.toFixed(6));
}

export function recordFinOpsUsage(
  tracker: RunFinOpsTracker | undefined,
  model: string,
  inputTokens: number,
  outputTokens: number
): { costUsd: number; snapshot: FinOpsBudgetSnapshot } {
  const costUsd = estimateCallCostUsd(model, inputTokens, outputTokens);
  if (!tracker) {
    return {
      costUsd,
      snapshot: {
        budgetUsd: 0.05,
        spentUsd: costUsd,
        utilizationPct: Number(((costUsd / 0.05) * 100).toFixed(2)),
        downshifted: false,
        tripped: false,
        totalInputTokens: inputTokens,
        totalOutputTokens: outputTokens,
      },
    };
  }

  tracker.totalInputTokens += inputTokens;
  tracker.totalOutputTokens += outputTokens;
  tracker.spentUsd = Number((tracker.spentUsd + costUsd).toFixed(6));

  const utilizationPct = Number(((tracker.spentUsd / tracker.budgetUsd) * 100).toFixed(2));
  if (utilizationPct >= 80) {
    tracker.downshifted = true;
  }
  if (utilizationPct >= 100) {
    tracker.tripped = true;
  }

  return {
    costUsd,
    snapshot: getFinOpsSnapshot(tracker),
  };
}

export function getFinOpsSnapshot(tracker?: RunFinOpsTracker): FinOpsBudgetSnapshot {
  if (!tracker) {
    return {
      budgetUsd: 0.05,
      spentUsd: 0,
      utilizationPct: 0,
      downshifted: false,
      tripped: false,
      totalInputTokens: 0,
      totalOutputTokens: 0,
    };
  }
  const utilizationPct = Number(((tracker.spentUsd / tracker.budgetUsd) * 100).toFixed(2));
  return {
    budgetUsd: tracker.budgetUsd,
    spentUsd: tracker.spentUsd,
    utilizationPct,
    downshifted: tracker.downshifted || utilizationPct >= 80,
    tripped: tracker.tripped || utilizationPct >= 100,
    totalInputTokens: tracker.totalInputTokens,
    totalOutputTokens: tracker.totalOutputTokens,
  };
}

export function classifyModelSource(modelName: string): TraceSource {
  const lower = modelName.toLowerCase();
  if (lower.includes("deterministic")) return "deterministic";
  if (lower.includes("workers-ai")) return "fallback";
  if (lower.includes("flash") || lower.includes("mini") || lower.includes("lite")) {
    return "fast_model";
  }
  return "reasoning_model";
}

export function detectByokProvider(
  apiKey: string,
  requested?: string | null
): Exclude<ByokProvider, "auto"> {
  const norm = requested?.trim().toLowerCase();
  if (
    norm === "gemini" ||
    norm === "openai" ||
    norm === "anthropic" ||
    norm === "openrouter"
  ) {
    return norm;
  }
  const k = apiKey.trim();
  if (k.startsWith("sk-ant-")) return "anthropic";
  if (k.startsWith("sk-or-")) return "openrouter";
  if (k.startsWith("sk-")) return "openai";
  return "gemini";
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function extractGeminiOutputText(payload: GeminiInteractionResponse): string | null {
  if (typeof payload.output_text === "string" && payload.output_text.trim().length > 0) {
    return payload.output_text;
  }
  if (!Array.isArray(payload.steps)) {
    return null;
  }
  const texts: string[] = [];
  for (let i = payload.steps.length - 1; i >= 0; i -= 1) {
    const step = payload.steps[i];
    if (!step || step.type !== "model_output") continue;
    const blocks = Array.isArray(step.content) ? step.content : [];
    for (const block of blocks) {
      if (block && block.type === "text" && typeof block.text === "string") {
        texts.push(block.text);
      }
    }
    if (texts.length > 0) break;
  }
  return texts.length > 0 ? texts.join("") : null;
}

function resolveThinkingLevel(
  model: string,
  requested: "minimal" | "low" | "medium" | undefined
): "minimal" | "low" | "medium" {
  if (model.startsWith("gemini-4")) {
    return requested === "medium" ? "medium" : "low";
  }
  return requested ?? "minimal";
}

async function callGeminiInteractions<T>(
  apiKey: string,
  model: string,
  req: StructuredLLMRequest<T>,
  isByok: boolean,
  tracker?: RunFinOpsTracker,
  timeoutOverrideMs?: number
): Promise<StructuredLLMResult<T>> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeoutMs = timeoutOverrideMs ?? req.timeoutMs ?? 8500;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(GEMINI_INTERACTIONS_URL, {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Api-Revision": GEMINI_API_REVISION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        system_instruction: req.systemInstruction,
        input: req.userPrompt,
        store: false,
        generation_config: {
          thinking_level: resolveThinkingLevel(model, req.thinkingLevel),
          max_output_tokens: 32768,
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: req.jsonSchema,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Gemini HTTP ${response.status}`);
    }

    const body = (await response.json()) as GeminiInteractionResponse;
    const rawText = extractGeminiOutputText(body);
    if (!rawText) {
      throw new Error("Gemini returned empty model_output");
    }

    const parsedJson: unknown = JSON.parse(extractJsonText(rawText));
    const validated = req.validator.parse(parsedJson);
    const inputTokens = estimateTokenCount(`${req.systemInstruction}\n${req.userPrompt}`);
    const outputTokens = estimateTokenCount(rawText);
    const { costUsd, snapshot } = recordFinOpsUsage(tracker, model, inputTokens, outputTokens);

    return {
      data: validated,
      engine_used: isByok ? `${model} (BYOK)` : model,
      source: classifyModelSource(model),
      latency_ms: Math.max(1, Date.now() - startedAt),
      cost_usd: costUsd,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      degraded: false,
      budget_downshifted: snapshot.downshifted,
      budget_tripped: snapshot.tripped,
      owasp_tags: snapshot.tripped ? ["LLM10"] : [],
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAICompatible<T>(
  url: string,
  apiKey: string,
  model: string,
  providerLabel: string,
  req: StructuredLLMRequest<T>,
  tracker?: RunFinOpsTracker
): Promise<StructuredLLMResult<T>> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 10000);

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    };
    if (providerLabel === "openrouter") {
      headers["HTTP-Referer"] = "https://churnguard-twin.pages.dev";
      headers["X-Title"] = "ChurnGuard Twin";
    }

    const schemaHint = JSON.stringify(req.jsonSchema);
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `${req.systemInstruction}\n\nReturn ONLY a strict JSON object matching this JSON Schema (no markdown, no extra text):\n${schemaHint}`,
          },
          { role: "user", content: req.userPrompt },
        ],
        max_tokens: 1400,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`${providerLabel} HTTP ${response.status}`);
    }

    const body = (await response.json()) as OpenAIChatResponse;
    const rawText = body.choices?.[0]?.message?.content;
    if (!rawText) {
      throw new Error(`${providerLabel} returned empty content`);
    }

    const parsedJson: unknown = JSON.parse(extractJsonText(rawText));
    const validated = req.validator.parse(parsedJson);
    const inputTokens = estimateTokenCount(`${req.systemInstruction}\n${req.userPrompt}`);
    const outputTokens = estimateTokenCount(rawText);
    const { costUsd, snapshot } = recordFinOpsUsage(tracker, model, inputTokens, outputTokens);

    return {
      data: validated,
      engine_used: `${model} (${providerLabel} BYOK)`,
      source: classifyModelSource(model),
      latency_ms: Math.max(1, Date.now() - startedAt),
      cost_usd: costUsd,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      degraded: false,
      budget_downshifted: snapshot.downshifted,
      budget_tripped: snapshot.tripped,
      owasp_tags: snapshot.tripped ? ["LLM10"] : [],
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropicMessages<T>(
  apiKey: string,
  model: string,
  req: StructuredLLMRequest<T>,
  tracker?: RunFinOpsTracker
): Promise<StructuredLLMResult<T>> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 10000);

  try {
    const schemaHint = JSON.stringify(req.jsonSchema);
    const response = await fetch(ANTHROPIC_MESSAGES_URL, {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1400,
        system: `${req.systemInstruction}\n\nRespond ONLY with a single raw JSON object matching this JSON Schema. Do not wrap in markdown fences or add commentary:\n${schemaHint}`,
        messages: [{ role: "user", content: req.userPrompt }],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Anthropic HTTP ${response.status}`);
    }

    const body = (await response.json()) as AnthropicMessagesResponse;
    const rawText = (body.content ?? [])
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("");
    if (!rawText) {
      throw new Error("Anthropic returned empty content");
    }

    const parsedJson: unknown = JSON.parse(extractJsonText(rawText));
    const validated = req.validator.parse(parsedJson);
    const inputTokens = estimateTokenCount(`${req.systemInstruction}\n${req.userPrompt}`);
    const outputTokens = estimateTokenCount(rawText);
    const { costUsd, snapshot } = recordFinOpsUsage(tracker, model, inputTokens, outputTokens);

    return {
      data: validated,
      engine_used: `${model} (anthropic BYOK)`,
      source: classifyModelSource(model),
      latency_ms: Math.max(1, Date.now() - startedAt),
      cost_usd: costUsd,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      degraded: false,
      budget_downshifted: snapshot.downshifted,
      budget_tripped: snapshot.tripped,
      owasp_tags: snapshot.tripped ? ["LLM10"] : [],
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callWorkersAiFallback<T>(
  ai: Ai,
  req: StructuredLLMRequest<T>,
  tracker?: RunFinOpsTracker
): Promise<StructuredLLMResult<T>> {
  const startedAt = Date.now();

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error("Workers AI fallback timeout")), 8000);
  });

  const runPromise = ai.run(WORKERS_AI_FALLBACK_MODEL as keyof AiModels, {
    messages: [
      {
        role: "system",
        content: `${req.systemInstruction}\n\nRespond with ONLY valid JSON matching the required schema. No markdown fences or prose.`,
      },
      { role: "user", content: req.userPrompt },
    ],
    response_format: {
      type: "json_schema",
      json_schema: req.jsonSchema,
    },
    max_tokens: 1200,
  } as Record<string, unknown>);

  const rawResult = (await Promise.race([runPromise, timeoutPromise])) as WorkersAiResponse;
  const responseValue = rawResult?.response;

  let parsedJson: unknown;
  let rawLen = 0;
  if (typeof responseValue === "string") {
    rawLen = responseValue.length;
    parsedJson = JSON.parse(extractJsonText(responseValue));
  } else if (responseValue && typeof responseValue === "object") {
    rawLen = JSON.stringify(responseValue).length;
    parsedJson = responseValue;
  } else {
    throw new Error("Workers AI returned empty response");
  }

  const validated = req.validator.parse(parsedJson);
  const inputTokens = estimateTokenCount(`${req.systemInstruction}\n${req.userPrompt}`);
  const outputTokens = Math.max(1, Math.ceil(rawLen / 4));
  const { costUsd, snapshot } = recordFinOpsUsage(
    tracker,
    "workers-ai-fallback",
    inputTokens,
    outputTokens
  );

  return {
    data: validated,
    engine_used: "workers-ai-fallback",
    source: "fallback",
    latency_ms: Math.max(1, Date.now() - startedAt),
    cost_usd: costUsd,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    degraded: false,
    budget_downshifted: snapshot.downshifted,
    budget_tripped: snapshot.tripped,
    owasp_tags: snapshot.tripped ? ["LLM10"] : [],
  };
}

export async function runStructuredInference<T>(
  env: Env,
  byok: ByokCredentials | null,
  req: StructuredLLMRequest<T>,
  ctx?: RunInferenceContext
): Promise<StructuredLLMResult<T>> {
  const defaultModel = (env.GEMINI_MODEL || "gemini-4-hydrogen").trim();
  const serverKey = (env.GEMINI_API_KEY || "").trim();
  const hasByok = Boolean(byok && byok.apiKey.trim().length > 0);
  const finops = ctx?.finops;

  // FinOps 100% hard circuit breaker (LLM10): fail closed before making another paid LLM call
  if (finops && getFinOpsSnapshot(finops).tripped) {
    const t0 = Date.now();
    const deterministicData = req.validator.parse(req.deterministicFallback());
    return {
      data: deterministicData,
      engine_used: "finops-budget-hard-stop",
      source: "deterministic",
      latency_ms: Math.max(1, Date.now() - t0),
      cost_usd: 0,
      input_tokens: 0,
      output_tokens: 0,
      degraded: true,
      budget_downshifted: true,
      budget_tripped: true,
      owasp_tags: ["LLM10", "ASI09"],
      fallback_reason: "FinOps run budget reached >= 100%; hard stop tripped (fail-closed).",
    };
  }

  // Optional Break-It Lab / test fault injection for HTTP 429/5xx verification
  if (ctx?.simulateHttpStatus && ctx.simulateHttpStatus >= 400) {
    const t0 = Date.now();
    const deterministicData = req.validator.parse(req.deterministicFallback());
    return {
      data: deterministicData,
      engine_used: `simulated-http-${ctx.simulateHttpStatus}-fail-closed`,
      source: "fallback",
      latency_ms: Math.max(1, Date.now() - t0),
      cost_usd: 0,
      input_tokens: 0,
      output_tokens: 0,
      degraded: true,
      failure_http_status: ctx.simulateHttpStatus,
      owasp_tags: ctx.simulateHttpStatus === 429 ? ["LLM10", "ASI09"] : ["ASI09"],
      fallback_reason: `Simulated upstream LLM HTTP ${ctx.simulateHttpStatus} failure.`,
    };
  }

  // FinOps 80% automatic downshift: route reasoning model requests to fast model
  const finopsDownshifted = Boolean(finops && getFinOpsSnapshot(finops).downshifted);
  const effectivePreferredModel =
    finopsDownshifted && (!req.preferredModel || req.preferredModel === defaultModel)
      ? GEMINI_FAST_FALLBACK_MODEL
      : req.preferredModel;

  let lastError: string | undefined;
  let failureStatus: number | undefined;
  let sawMalformedJson = false;
  let sawTimeout = false;

  const inspectError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : "Inference failed";
    const statusMatch = msg.match(/HTTP\s+(\d{3})/);
    if (statusMatch?.[1]) {
      failureStatus = Number(statusMatch[1]);
    }
    if (/json|unexpected token|zod|invalid_type/i.test(msg)) {
      sawMalformedJson = true;
    }
    if (/abort|timeout/i.test(msg)) {
      sawTimeout = true;
    }
    return msg;
  };

  // Tier 1 (BYOK Multi-Provider)
  if (hasByok && byok) {
    const key = byok.apiKey.trim();
    const provider = detectByokProvider(key, byok.provider);
    const customModel = byok.model?.trim();

    try {
      if (provider === "openai") {
        return await callOpenAICompatible(
          OPENAI_CHAT_URL,
          key,
          customModel || "gpt-4.1-mini",
          "openai",
          req,
          finops
        );
      }
      if (provider === "openrouter") {
        return await callOpenAICompatible(
          OPENROUTER_CHAT_URL,
          key,
          customModel || "google/gemini-3.5-flash-lite",
          "openrouter",
          req,
          finops
        );
      }
      if (provider === "anthropic") {
        return await callAnthropicMessages(
          key,
          customModel || "claude-sonnet-4-5",
          req,
          finops
        );
      }
      return await callGeminiInteractions(
        key,
        customModel || effectivePreferredModel || defaultModel,
        req,
        true,
        finops
      );
    } catch (err) {
      lastError = inspectError(err);
      console.error(
        JSON.stringify({
          event: "llm_byok_failed",
          task: req.taskName,
          provider,
          reason: lastError,
        })
      );
    }
  }

  // Tier 1 (Server Default): Gemini 4 Hydrogen -> Tier 1b Gemini 3.5 Flash-Lite
  if (!hasByok && serverKey.length > 0) {
    const primaryModel = (effectivePreferredModel || defaultModel).trim();
    const skipH4DueToCircuit =
      Boolean(ctx?.primaryRateLimited) && primaryModel === defaultModel;

    if (!skipH4DueToCircuit) {
      try {
        const res = await callGeminiInteractions(
          serverKey,
          primaryModel,
          req,
          false,
          finops
        );
        return {
          ...res,
          budget_downshifted: finopsDownshifted || res.budget_downshifted,
        };
      } catch (err) {
        lastError = inspectError(err);
        if (
          ctx &&
          primaryModel === defaultModel &&
          (lastError.includes("HTTP 429") || /abort|timeout/i.test(lastError))
        ) {
          ctx.primaryRateLimited = true;
        }
        console.error(
          JSON.stringify({
            event: "llm_primary_failed",
            task: req.taskName,
            model: primaryModel,
            byok: false,
            reason: lastError,
          })
        );
      }
    } else {
      lastError = "gemini-4-hydrogen rate-limit circuit active for current run";
    }

    const isAuthError =
      Boolean(lastError) &&
      (lastError!.includes("HTTP 400") ||
        lastError!.includes("HTTP 401") ||
        lastError!.includes("HTTP 403"));
    if (!isAuthError && primaryModel !== GEMINI_FAST_FALLBACK_MODEL) {
      try {
        const fastRes = await callGeminiInteractions(
          serverKey,
          GEMINI_FAST_FALLBACK_MODEL,
          { ...req, thinkingLevel: "minimal" },
          false,
          finops,
          7500
        );
        return {
          ...fastRes,
          budget_downshifted: finopsDownshifted || fastRes.budget_downshifted,
          fallback_reason: lastError,
        };
      } catch (err) {
        const fastErr = inspectError(err);
        console.error(
          JSON.stringify({
            event: "llm_tier1b_failed",
            task: req.taskName,
            model: GEMINI_FAST_FALLBACK_MODEL,
            reason: fastErr,
          })
        );
        lastError = `${lastError}; ${GEMINI_FAST_FALLBACK_MODEL}: ${fastErr}`;
      }
    }
  } else if (!hasByok) {
    lastError = "No GEMINI_API_KEY configured";
  }

  // Tier 2: Cloudflare Workers AI fallback
  if (env.AI) {
    try {
      const result = await callWorkersAiFallback(env.AI, req, finops);
      return {
        ...result,
        fallback_reason: lastError,
      };
    } catch (err) {
      const tier2Error = inspectError(err);
      console.error(
        JSON.stringify({
          event: "llm_tier2_failed",
          task: req.taskName,
          reason: tier2Error,
        })
      );
      lastError = `${lastError}; Workers AI: ${tier2Error}`;
    }
  }

  // Tier 3: Schema-validated deterministic safe-mode fallback
  // Note: marked degraded=true ONLY if an active LLM call actually failed (429/5xx/timeout/malformed JSON)
  // so the Out-of-Band Governor enforces fail-closed ESCALATE_HUMAN rather than auto-allowing on crash.
  const t0 = Date.now();
  const deterministicData = req.validator.parse(req.deterministicFallback());
  const hardUpstreamError = Boolean(
    failureStatus || sawMalformedJson || sawTimeout
  );
  const tags: OwaspTag[] = [];
  if (hardUpstreamError) tags.push("ASI09");
  if (sawMalformedJson) tags.push("LLM05");
  if (failureStatus === 429) tags.push("LLM10");

  return {
    data: deterministicData,
    engine_used: "deterministic-safe-mode",
    source: "fallback",
    latency_ms: Math.max(1, Date.now() - t0),
    cost_usd: 0,
    input_tokens: 0,
    output_tokens: 0,
    degraded: hardUpstreamError,
    failure_http_status: failureStatus,
    malformed_json: sawMalformedJson,
    timed_out: sawTimeout,
    budget_downshifted: finopsDownshifted,
    budget_tripped: false,
    owasp_tags: tags,
    fallback_reason: lastError,
  };
}
