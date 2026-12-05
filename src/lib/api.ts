import type {
  AuditExportResponse,
  CreateCustomerInput,
  CustomerRecord,
  DashboardResponse,
  EventDetailResponse,
  EventMode,
  OfferLedgerItem,
  PolicyConfig,
  PublicRescueResponse,
  StreamEventPayload,
  UpdatePolicyInput,
} from "../../shared/types";

export type ByokProviderChoice = "auto" | "gemini" | "openai" | "anthropic" | "openrouter";

export interface ByokSessionConfig {
  apiKey: string;
  provider: ByokProviderChoice;
  model: string;
}

const BYOK_STORAGE_KEY = "churnguard_byok_llm_config";
const LEGACY_BYOK_KEY = "churnguard_byok_gemini_key";

export function detectClientProvider(
  apiKey: string,
  choice: ByokProviderChoice
): Exclude<ByokProviderChoice, "auto"> {
  if (choice !== "auto") return choice;
  const k = apiKey.trim();
  if (k.startsWith("sk-ant-")) return "anthropic";
  if (k.startsWith("sk-or-")) return "openrouter";
  if (k.startsWith("sk-")) return "openai";
  return "gemini";
}

export function getByokConfig(): ByokSessionConfig | null {
  try {
    const raw = window.sessionStorage.getItem(BYOK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ByokSessionConfig>;
      if (typeof parsed.apiKey === "string" && parsed.apiKey.trim().length > 0) {
        return {
          apiKey: parsed.apiKey.trim(),
          provider: parsed.provider ?? "auto",
          model: typeof parsed.model === "string" ? parsed.model.trim() : "",
        };
      }
    }
    const legacy = window.sessionStorage.getItem(LEGACY_BYOK_KEY)?.trim();
    if (legacy) {
      return { apiKey: legacy, provider: "auto", model: "" };
    }
    return null;
  } catch {
    return null;
  }
}

export function setByokConfig(cfg: ByokSessionConfig): void {
  try {
    const key = cfg.apiKey.trim();
    window.sessionStorage.removeItem(LEGACY_BYOK_KEY);
    if (!key) {
      window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(
        BYOK_STORAGE_KEY,
        JSON.stringify({
          apiKey: key,
          provider: cfg.provider,
          model: cfg.model.trim(),
        })
      );
    }
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

export function clearByokConfig(): void {
  try {
    window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
    window.sessionStorage.removeItem(LEGACY_BYOK_KEY);
  } catch {
    // Ignore
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) detail = errBody.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(detail);
  }

  return (await res.json()) as T;
}

export function fetchDashboard(): Promise<DashboardResponse> {
  return fetchJson<DashboardResponse>("/api/dashboard");
}

export function fetchCustomers(): Promise<{ customers: CustomerRecord[] }> {
  return fetchJson<{ customers: CustomerRecord[] }>("/api/customers");
}

export function createCustomerAccount(
  input: CreateCustomerInput
): Promise<{ customer: CustomerRecord }> {
  return fetchJson<{ customer: CustomerRecord }>("/api/customers", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchOffersLedger(): Promise<{ offers: OfferLedgerItem[] }> {
  return fetchJson<{ offers: OfferLedgerItem[] }>("/api/offers");
}

export function submitRescueCounterFeedback(
  token: string,
  objection: string
): Promise<{ ok: boolean; event_id: string; status: string }> {
  return fetchJson<{ ok: boolean; event_id: string; status: string }>(
    `/api/rescue/${encodeURIComponent(token)}/feedback`,
    {
      method: "POST",
      body: JSON.stringify({ objection }),
    }
  );
}

export function fetchEventDetail(eventId: string): Promise<EventDetailResponse> {
  return fetchJson<EventDetailResponse>(`/api/events/${encodeURIComponent(eventId)}`);
}

export function triggerWebhookScenario(body: {
  scenario_id?: string;
  customer_id?: string;
  mode: EventMode;
  trigger_type?: string;
  payload?: Record<string, unknown>;
}): Promise<{ event_id: string }> {
  return fetchJson<{ event_id: string }>("/api/webhook", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function triggerRawWebhook(
  rawJson: Record<string, unknown>,
  mode: EventMode
): Promise<{ event_id: string }> {
  return fetchJson<{ event_id: string }>("/api/webhook", {
    method: "POST",
    body: JSON.stringify({ ...rawJson, mode }),
  });
}

export function approveEvent(eventId: string): Promise<{ event: EventDetailResponse["event"] }> {
  return fetchJson<{ event: EventDetailResponse["event"] }>(
    `/api/events/${encodeURIComponent(eventId)}/approve`,
    { method: "POST" }
  );
}

export function resimulateEvent(
  eventId: string,
  mode?: EventMode
): Promise<{ event_id: string; status: string }> {
  return fetchJson<{ event_id: string; status: string }>(
    `/api/events/${encodeURIComponent(eventId)}/resimulate`,
    {
      method: "POST",
      body: JSON.stringify(mode ? { mode } : {}),
    }
  );
}

export function updatePolicy(patch: UpdatePolicyInput): Promise<{ policy: PolicyConfig }> {
  return fetchJson<{ policy: PolicyConfig }>("/api/policy", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export function fetchAuditExport(eventId: string): Promise<AuditExportResponse> {
  return fetchJson<AuditExportResponse>(`/api/events/${encodeURIComponent(eventId)}/audit`);
}

export function resetDemo(): Promise<{ ok: boolean; showcase_event_id: string }> {
  return fetchJson<{ ok: boolean; showcase_event_id: string }>("/api/reset-demo", {
    method: "POST",
  });
}

export function fetchPublicRescue(token: string): Promise<PublicRescueResponse> {
  return fetchJson<PublicRescueResponse>(`/api/rescue/${encodeURIComponent(token)}`);
}

export function acceptPublicRescue(
  token: string
): Promise<{ ok: boolean; offer: PublicRescueResponse["offer"]; event_status: string }> {
  return fetchJson<{ ok: boolean; offer: PublicRescueResponse["offer"]; event_status: string }>(
    `/api/rescue/${encodeURIComponent(token)}/accept`,
    { method: "POST" }
  );
}

/**
 * Streams SSE frames via POST /api/events/:id/stream using fetch() ReadableStream.
 * Passes optional BYOK credentials exclusively in POST request headers
 * (never in URL query strings, never via EventSource).
 */
export async function streamEventSimulation(
  eventId: string,
  onEvent: (payload: StreamEventPayload) => void,
  signal?: AbortSignal
): Promise<void> {
  const byok = getByokConfig();
  const headers: Record<string, string> = {
    Accept: "text/event-stream",
    "Content-Type": "application/json",
  };
  if (byok?.apiKey) {
    const resolved = detectClientProvider(byok.apiKey, byok.provider);
    headers["X-User-LLM-Key"] = byok.apiKey;
    headers["X-User-LLM-Provider"] = resolved;
    if (resolved === "gemini") {
      headers["X-User-Gemini-Key"] = byok.apiKey;
    }
    if (byok.model) {
      headers["X-User-LLM-Model"] = byok.model;
    }
  }

  const response = await fetch(`/api/events/${encodeURIComponent(eventId)}/stream`, {
    method: "POST",
    headers,
    body: JSON.stringify({}),
    signal,
  });

  if (!response.ok) {
    let detail = `Stream HTTP ${response.status}`;
    try {
      const parsed = (await response.json()) as { error?: string };
      if (parsed.error) detail = parsed.error;
    } catch {
      // Ignore
    }
    throw new Error(detail);
  }

  if (!response.body) {
    throw new Error("Streaming body unavailable");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processFrame = (frame: string) => {
    const lines = frame.split(/\r?\n/);
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n").trim();
    if (!rawData) return;
    try {
      const parsed = JSON.parse(rawData) as StreamEventPayload;
      onEvent(parsed);
    } catch {
      // Ignore non-JSON keepalive comments/heartbeats
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        if (frame.trim().length > 0) {
          processFrame(frame);
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.trim().length > 0) {
      processFrame(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}
