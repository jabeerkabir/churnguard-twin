import type { z } from "zod";

export type ByokProvider = "auto" | "gemini" | "openai" | "anthropic" | "openrouter";

export interface ByokCredentials {
  apiKey: string;
  provider: ByokProvider;
  model?: string;
}

export interface RunInferenceContext {
  /** Request-scoped circuit breaker so a 429 on gemini-4-hydrogen routes remaining turns in this single run directly to Tier-1b */
  primaryRateLimited: boolean;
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
  latency_ms: number;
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
const GEMINI_FAST_FALLBACK_MODEL = "gemini-3.5-flash-lite";
const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";
const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const WORKERS_AI_FALLBACK_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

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

    return {
      data: validated,
      engine_used: isByok ? `${model} (BYOK)` : model,
      latency_ms: Math.max(1, Date.now() - startedAt),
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
  req: StructuredLLMRequest<T>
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

    return {
      data: validated,
      engine_used: `${model} (${providerLabel} BYOK)`,
      latency_ms: Math.max(1, Date.now() - startedAt),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropicMessages<T>(
  apiKey: string,
  model: string,
  req: StructuredLLMRequest<T>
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

    return {
      data: validated,
      engine_used: `${model} (anthropic BYOK)`,
      latency_ms: Math.max(1, Date.now() - startedAt),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callWorkersAiFallback<T>(
  ai: Ai,
  req: StructuredLLMRequest<T>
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
  if (typeof responseValue === "string") {
    parsedJson = JSON.parse(extractJsonText(responseValue));
  } else if (responseValue && typeof responseValue === "object") {
    parsedJson = responseValue;
  } else {
    throw new Error("Workers AI returned empty response");
  }

  const validated = req.validator.parse(parsedJson);
  return {
    data: validated,
    engine_used: "workers-ai-fallback",
    latency_ms: Math.max(1, Date.now() - startedAt),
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

  let lastError: string | undefined;

  // Tier 1 (BYOK Multi-Provider): Gemini, OpenAI (Codex API), Anthropic (Claude API), or OpenRouter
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
          req
        );
      }
      if (provider === "openrouter") {
        return await callOpenAICompatible(
          OPENROUTER_CHAT_URL,
          key,
          customModel || "google/gemini-3.5-flash-lite",
          "openrouter",
          req
        );
      }
      if (provider === "anthropic") {
        return await callAnthropicMessages(
          key,
          customModel || "claude-sonnet-4-5",
          req
        );
      }
      // Gemini BYOK
      return await callGeminiInteractions(
        key,
        customModel || req.preferredModel || defaultModel,
        req,
        true
      );
    } catch (err) {
      // Never log user API key — only provider + sanitized status reason
      lastError = err instanceof Error ? err.message : `${provider} BYOK failed`;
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
    const primaryModel = (req.preferredModel || defaultModel).trim();
    const skipH4DueToCircuit =
      Boolean(ctx?.primaryRateLimited) && primaryModel === defaultModel;

    if (!skipH4DueToCircuit) {
      try {
        return await callGeminiInteractions(serverKey, primaryModel, req, false);
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Gemini request failed";
        if (lastError.includes("HTTP 429") && ctx && primaryModel === defaultModel) {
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

    // Tier 1b: Fast Gemini 3.5 Flash-Lite fallback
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
          7500
        );
        return {
          ...fastRes,
          fallback_reason: lastError,
        };
      } catch (err) {
        const fastErr = err instanceof Error ? err.message : "Gemini fast fallback failed";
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
      const result = await callWorkersAiFallback(env.AI, req);
      return {
        ...result,
        fallback_reason: lastError,
      };
    } catch (err) {
      const tier2Error = err instanceof Error ? err.message : "Workers AI failed";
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

  // Tier 3: Schema-validated deterministic safe-mode fallback (zero-crash guarantee)
  const t0 = Date.now();
  const deterministicData = req.validator.parse(req.deterministicFallback());
  return {
    data: deterministicData,
    engine_used: "deterministic-safe-mode",
    latency_ms: Math.max(1, Date.now() - t0),
    fallback_reason: lastError,
  };
}
