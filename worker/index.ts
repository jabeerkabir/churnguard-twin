import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { sha256CanonicalHex } from "../shared/canonical";
import { verifyTurnChain } from "../shared/hash";
import { DEMO_SCENARIOS } from "../shared/scenarios";
import {
  CreateCustomerSchema,
  CustomerFeedbackSchema,
  EventModeSchema,
  UpdatePolicySchema,
  WebhookRequestSchema,
  type AuditExportResponse,
  type ChurnEventRecord,
  type DashboardResponse,
  type EventDetailResponse,
  type EventMode,
  type PublicRescueResponse,
  type StreamEventPayload,
} from "../shared/types";
import {
  acceptRescueOfferByToken,
  approveEventDeployment,
  claimEventForSimulation,
  createCustomer,
  ensureShowcaseSeeded,
  findCustomerByEmail,
  getAllCustomers,
  getAllOffersLedger,
  getCustomerById,
  getDashboardSummary,
  getEventById,
  getPolicyConfig,
  getRescueOfferByEventId,
  getRescueOfferByToken,
  getTurnsByEventId,
  insertChurnEvent,
  resetDemoDatabase,
  resetEventForResimulation,
  submitCustomerCounterFeedback,
  updatePolicyConfig,
} from "./db";
import {
  computeExecutiveEconomics,
  getAuditReceiptsByEventId,
  getEventV3Metadata,
  getMandateById,
  insertEventApproval,
  listEventApprovals,
} from "./dbV3";
import type { ApexEnv } from "./env";
import { D1IdempotencyStore } from "./execution";
import { PiiTokenizerVault } from "./firewall";
import { detectByokProvider, type ByokCredentials } from "./llm";
import { evaluateDualApprovalState, getSigningKeyMaterial } from "./mandate";
import { runPreFlightSimulation } from "./orchestrator";
import {
  enforceRateLimit,
  MAX_API_BODY_BYTES,
  RATE_LIMIT_RULES,
} from "./rateLimit";
import { extractRiskFeatures, scoreEscalationRisk } from "./riskModel";
import { v3Routes } from "./routes/v3Routes";
import { deriveDeterministicSeed, runCounterfactualTwin } from "./twin";
import { dispatchLifecycleEventToWebhooks } from "./webhooks";

const app = new Hono<{ Bindings: ApexEnv }>();

// Structured JSON request logging + body size cap + Webmaster security headers (never logs API keys)
app.use("/api/*", async (c, next) => {
  const startedAt = Date.now();
  const contentLength = Number(c.req.header("Content-Length") ?? "0");
  if (
    (c.req.method === "POST" || c.req.method === "PUT" || c.req.method === "PATCH") &&
    Number.isFinite(contentLength) &&
    contentLength > MAX_API_BODY_BYTES
  ) {
    return c.json(
      {
        error: `Request body exceeds ${MAX_API_BODY_BYTES} byte limit.`,
        code: "PAYLOAD_TOO_LARGE",
      },
      413
    );
  }
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  console.log(
    JSON.stringify({
      event: "api_request",
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      latency_ms: Date.now() - startedAt,
    })
  );
});

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: "api_unhandled_error",
      path: c.req.path,
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return c.json(
    {
      error: err instanceof Error ? err.message : "Internal server error",
    },
    500
  );
});

app.get("/api/health", async (c) => {
  let d1Connected = false;
  try {
    const ping = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    d1Connected = ping?.ok === 1;
  } catch {
    d1Connected = false;
  }

  let signingKeyId = "unavailable";
  let signingKeySource: "worker_secret" | "ephemeral_demo" | "unavailable" = "unavailable";
  let signingKeyFingerprint = "unavailable";
  try {
    const keyMaterial = await getSigningKeyMaterial(c.env);
    signingKeyId = keyMaterial.keyId;
    signingKeySource = keyMaterial.keySource;
    // Public JWK thumbprint only (never exposes private key `d` or secret material)
    signingKeyFingerprint = await sha256CanonicalHex({
      kty: keyMaterial.publicJwk.kty,
      crv: keyMaterial.publicJwk.crv,
      x: keyMaterial.publicJwk.x,
    });
  } catch {
    // Keep degraded metadata without throwing
  }

  const runBudgetUsd = Number(c.env.RUN_BUDGET_USD) > 0 ? Number(c.env.RUN_BUDGET_USD) : 0.05;
  const serverHasGeminiKey = Boolean(c.env.GEMINI_API_KEY?.trim());

  return c.json({
    ok: d1Connected,
    status: d1Connected ? "healthy" : "degraded",
    service: "churnguard-twin",
    version: "3.0.0-apex",
    d1Connected,
    signingKeyId,
    signingKeySource,
    signingKeyFingerprint,
    finopsBreakerActive: true,
    runBudgetUsd,
    mode: serverHasGeminiKey ? "live_gemini_tiered" : "workers_ai_and_deterministic_safe_mode",
    model: c.env.GEMINI_MODEL || "gemini-4-hydrogen",
    fast_model: "gemini-3.5-flash-lite",
    server_has_gemini_key: serverHasGeminiKey,
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/dashboard", async (c) => {
  const summary = await getDashboardSummary(c.env.DB);
  const executiveEconomics = await computeExecutiveEconomics(
    c.env.DB,
    summary.kpis.total_mrr_at_risk,
    summary.kpis.mrr_saved
  );
  const response: DashboardResponse = {
    ...summary,
    executive_economics: executiveEconomics,
    server_has_gemini_key: Boolean(c.env.GEMINI_API_KEY?.trim()),
    default_model: c.env.GEMINI_MODEL || "gemini-4-hydrogen",
  };
  return c.json(response);
});

app.get("/api/customers", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  const customers = await getAllCustomers(c.env.DB);
  return c.json({ customers });
});

app.post("/api/customers", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const parsed = CreateCustomerSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid customer account fields", issues: parsed.error.issues },
      400
    );
  }
  const customer = await createCustomer(c.env.DB, parsed.data);
  return c.json({ customer }, 201);
});

app.get("/api/offers", async (c) => {
  const offers = await getAllOffersLedger(c.env.DB);
  return c.json({ offers });
});

app.get("/api/policy", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  const policy = await getPolicyConfig(c.env.DB);
  return c.json({ policy });
});

app.put("/api/policy", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const parsed = UpdatePolicySchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid policy configuration", issues: parsed.error.issues },
      400
    );
  }

  const policy = await updatePolicyConfig(c.env.DB, parsed.data);
  return c.json({ policy });
});

function extractEmailFromPayload(payload: Record<string, unknown>): string | null {
  const direct = payload.customer_email ?? payload.email;
  if (typeof direct === "string" && direct.includes("@")) {
    return direct.trim();
  }
  const data = payload.data;
  if (data && typeof data === "object") {
    const obj = (data as Record<string, unknown>).object;
    if (obj && typeof obj === "object") {
      const email = (obj as Record<string, unknown>).customer_email;
      if (typeof email === "string" && email.includes("@")) {
        return email.trim();
      }
    }
  }
  const ticket = payload.ticket;
  if (ticket && typeof ticket === "object") {
    const email = (ticket as Record<string, unknown>).requester_email;
    if (typeof email === "string" && email.includes("@")) {
      return email.trim();
    }
  }
  return null;
}

app.post("/api/webhook", async (c) => {
  const limited = enforceRateLimit(c, RATE_LIMIT_RULES.webhookIngest);
  if (limited) return limited;

  await ensureShowcaseSeeded(c.env.DB);

  // Optional Idempotency-Key support backed by D1 idempotency_keys table
  const rawIdemKey = c.req.header("Idempotency-Key")?.trim() ?? "";
  const idemStore =
    rawIdemKey.length >= 3 && rawIdemKey.length <= 128
      ? new D1IdempotencyStore(c.env.DB)
      : null;
  const scopedIdemKey = idemStore ? `webhook:${rawIdemKey}` : null;

  if (idemStore && scopedIdemKey) {
    const claim = await idemStore.claimKey(scopedIdemKey, "webhook_ingest");
    if (!claim.claimed && claim.existing?.status === "committed" && claim.existing.response_json) {
      const cached = JSON.parse(claim.existing.response_json) as {
        event_id: string;
        status: string;
      };
      return c.json(
        {
          ...cached,
          deduplicated: true,
          idempotency_key: rawIdemKey,
        },
        200
      );
    }
    if (!claim.claimed && claim.existing?.status === "in_progress") {
      return c.json(
        { error: "A webhook with this Idempotency-Key is currently being processed." },
        409
      );
    }
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    if (idemStore && scopedIdemKey) await idemStore.failKey(scopedIdemKey, 1);
    return c.json({ error: "Invalid JSON payload" }, 400);
  }

  const parsed = WebhookRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    if (idemStore && scopedIdemKey) await idemStore.failKey(scopedIdemKey, 1);
    return c.json(
      { error: "Webhook payload failed schema validation", issues: parsed.error.issues },
      400
    );
  }

  const input = parsed.data;
  const rawRecord =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  const hasSignalContent = Boolean(
    input.scenario_id ||
      (input.payload && Object.keys(input.payload).length > 0) ||
      (input.data && Object.keys(input.data).length > 0) ||
      (input.ticket && Object.keys(input.ticket).length > 0) ||
      (typeof input.message === "string" && input.message.trim().length > 0) ||
      (typeof input.subject === "string" && input.subject.trim().length > 0) ||
      (typeof input.type === "string" && input.type.trim().length > 0) ||
      (typeof input.trigger_type === "string" && input.trigger_type.trim().length > 0)
  );

  if (!hasSignalContent) {
    if (idemStore && scopedIdemKey) await idemStore.failKey(scopedIdemKey, 1);
    return c.json(
      {
        error:
          "Empty webhook payload. Provide either `scenario_id` or at least one churn signal field (`message`, `subject`, `type`, `payload`, `ticket`, or `data`).",
      },
      400
    );
  }

  let customerId = input.customer_id;
  let triggerType = input.trigger_type;
  let triggerPayload: Record<string, unknown> = input.payload ?? rawRecord;
  let mode: EventMode = input.mode ?? "autopilot";

  if (input.scenario_id) {
    const scenario = DEMO_SCENARIOS.find((s) => s.id === input.scenario_id);
    if (!scenario) {
      return c.json({ error: `Unknown scenario_id: ${input.scenario_id}` }, 404);
    }
    customerId = customerId ?? scenario.customer_id;
    triggerType = triggerType ?? scenario.trigger_type;
    triggerPayload = input.payload ?? scenario.payload;
    mode = input.mode ?? scenario.recommended_mode;
  } else {
    if (!triggerType) {
      if (typeof input.type === "string" && input.type.trim().length > 0) {
        triggerType = input.type.trim().replaceAll(".", "_");
      } else if (input.ticket) {
        triggerType = "zendesk_escalation";
      } else {
        triggerType = "custom_webhook";
      }
    }
  }

  let customer = customerId ? await getCustomerById(c.env.DB, customerId) : null;

  // Dynamic Custom Live Input / External Webhook Account Persistence
  const customCompany =
    input.company?.trim() ||
    (typeof triggerPayload.company === "string" ? triggerPayload.company.trim() : "");
  const customName =
    input.customer_name?.trim() ||
    (typeof triggerPayload.customer_name === "string" ? triggerPayload.customer_name.trim() : "");
  const rawPayloadMrr =
    input.mrr ??
    (typeof triggerPayload.mrr === "number" || typeof triggerPayload.mrr === "string"
      ? Number(triggerPayload.mrr)
      : undefined);
  const customMrr =
    typeof rawPayloadMrr === "number" && Number.isFinite(rawPayloadMrr) && rawPayloadMrr >= 1
      ? Math.min(500000, Math.round(rawPayloadMrr))
      : undefined;
  const customPlan =
    input.plan?.trim() ||
    (typeof triggerPayload.plan === "string" ? triggerPayload.plan.trim() : "");

  // Check existing customer by email FIRST to prevent duplicate rows when email + MRR match
  const incomingEmail =
    input.customer_email?.trim() || extractEmailFromPayload(triggerPayload);
  if (!customer && incomingEmail) {
    const matched = await findCustomerByEmail(c.env.DB, incomingEmail);
    if (matched && (customMrr === undefined || matched.mrr === customMrr)) {
      customer = matched;
    }
  }

  if (!customer && !input.scenario_id && (customCompany || customName || customMrr !== undefined)) {
    const resolvedCompany = customCompany || "Custom SaaS Account";
    const resolvedName = customName || "Account Executive";
    const resolvedMrr = customMrr ?? 1500;
    const resolvedPlan =
      customPlan || (resolvedMrr >= 2000 ? "Enterprise" : resolvedMrr >= 1000 ? "Scale" : "Growth");
    const slug =
      resolvedCompany
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 14) || "account";
    const resolvedEmail = incomingEmail || `contact@${slug}.example`;
    const msgPreview =
      input.message?.trim() ||
      (typeof triggerPayload.message === "string" ? triggerPayload.message.trim() : "");

    customer = await createCustomer(c.env.DB, {
      name: resolvedName,
      company: resolvedCompany,
      email: resolvedEmail,
      mrr: resolvedMrr,
      plan: resolvedPlan,
      usage_trend: `Live ${triggerType.replaceAll("_", " ")} signal received via /api/webhook`,
      initial_ticket_subject:
        input.subject?.trim() ||
        `${triggerType.replaceAll("_", " ")} — ${resolvedCompany}`,
      initial_ticket_summary: msgPreview.slice(0, 580) || undefined,
    });
  }

  if (!customer) {
    customer = await getCustomerById(c.env.DB, "cust_apex");
  }
  if (!customer) {
    return c.json({ error: "No customer dossiers found in D1" }, 500);
  }

  const eventId = `evt_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  // Invariant: Tokenize PII (email, phone, card PAN, SSN) before persisting trigger_payload to D1.
  const redactedTriggerPayload = new PiiTokenizerVault().tokenizeUnknown(
    triggerPayload
  ) as Record<string, unknown>;
  const newEvent: ChurnEventRecord = {
    id: eventId,
    customer_id: customer.id,
    trigger_type: triggerType,
    trigger_payload: redactedTriggerPayload,
    sanitized_payload: null,
    mode,
    security_status: "clean",
    initial_risk_score: null,
    final_risk_score: null,
    status: "pending",
    created_at: new Date().toISOString(),
  };

  await insertChurnEvent(c.env.DB, newEvent);
  const responseBody = { event_id: eventId, status: newEvent.status };
  if (idemStore && scopedIdemKey) {
    await idemStore.commitKey(scopedIdemKey, eventId, JSON.stringify(responseBody), 1);
    return c.json(
      { ...responseBody, deduplicated: false, idempotency_key: rawIdemKey },
      201
    );
  }
  return c.json(responseBody, 201);
});

app.get("/api/events/:id", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  const eventId = c.req.param("id");
  const event = await getEventById(c.env.DB, eventId);
  if (!event) {
    return c.json({ error: "Event not found" }, 404);
  }

  const [customer, turns, rescueOffer, policy, v3Meta, receipts, approvals] = await Promise.all([
    getCustomerById(c.env.DB, event.customer_id),
    getTurnsByEventId(c.env.DB, eventId),
    getRescueOfferByEventId(c.env.DB, eventId),
    getPolicyConfig(c.env.DB),
    getEventV3Metadata(c.env.DB, eventId),
    getAuditReceiptsByEventId(c.env.DB, eventId),
    listEventApprovals(c.env.DB, eventId),
  ]);

  if (!customer) {
    return c.json({ error: "Customer record not found" }, 404);
  }

  // Provide deterministic v3 analytics on-demand for seeded/legacy events without mutating D1
  const derivedSeed =
    v3Meta.twin_seed ?? deriveDeterministicSeed(`${event.id}:${customer.id}:${customer.mrr}`);
  const derivedRisk =
    v3Meta.risk_assessment ??
    scoreEscalationRisk(
      extractRiskFeatures({
        customerMrr: customer.mrr,
        pastTicketCount: customer.past_tickets.length,
        usageTrend: customer.usage_trend,
        triggerType: event.trigger_type,
        payloadText: JSON.stringify(event.trigger_payload),
        injectionScore: event.security_status === "quarantined" ? 0.95 : 0.04,
        concessionCostUsd: rescueOffer?.offer_details.economics.estimated_concession_cost_12m ?? 0,
      })
    );
  const derivedTwin =
    v3Meta.twin_analysis ??
    (event.security_status !== "quarantined"
      ? runCounterfactualTwin({
          seed: derivedSeed,
          customerMrr: customer.mrr,
          initialRiskScore: event.initial_risk_score ?? 85,
          primaryDriver:
            event.trigger_type.includes("payment") || event.trigger_type.includes("stripe")
              ? "billing_friction"
              : event.trigger_type.includes("poach")
                ? "price_competition"
                : "technical_reliability",
          rolloutsPerCandidate: 500,
          candidateOffer: rescueOffer?.offer_details ?? null,
        })
      : null);

  const enrichedEvent: ChurnEventRecord = {
    ...event,
    total_cost_usd: v3Meta.total_cost_usd,
    budget_usd: v3Meta.budget_usd,
    twin_seed: derivedSeed,
    risk_assessment: derivedRisk,
    twin_analysis: derivedTwin,
    mandate_id: v3Meta.mandate_id,
  };

  const chainVerification = await verifyTurnChain(turns);
  const spent = v3Meta.total_cost_usd;
  const budget = v3Meta.budget_usd || 0.05;
  const utilization = Number(((spent / budget) * 100).toFixed(2));
  const detail: EventDetailResponse = {
    event: enrichedEvent,
    customer,
    turns,
    rescue_offer: rescueOffer,
    policy,
    chain_verification: chainVerification,
    receipts,
    approvals,
    finops: {
      budgetUsd: budget,
      spentUsd: spent,
      utilizationPct: utilization,
      downshifted: utilization >= 80,
      tripped: utilization >= 100,
      totalInputTokens: 0,
      totalOutputTokens: 0,
    },
  };

  return c.json(detail);
});

function handleEventStream(
  c: import("hono").Context<{ Bindings: ApexEnv }>,
  eventId: string
) {
  // Strictly read optional BYOK credentials ONLY from request headers, NEVER from URL query params
  const rawByokKey =
    c.req.header("X-User-LLM-Key")?.trim() ||
    c.req.header("X-User-Gemini-Key")?.trim() ||
    "";
  const rawProvider = c.req.header("X-User-LLM-Provider")?.trim() || undefined;
  const rawModel = c.req.header("X-User-LLM-Model")?.trim() || undefined;
  const byok: ByokCredentials | null = rawByokKey
    ? {
        apiKey: rawByokKey,
        provider: detectByokProvider(rawByokKey, rawProvider),
        model: rawModel,
      }
    : null;

  return streamSSE(c, async (stream) => {
    const emit = async (payload: StreamEventPayload) => {
      await stream.writeSSE({
        event: payload.type,
        data: JSON.stringify(payload),
      });
    };

    try {
      await ensureShowcaseSeeded(c.env.DB);
      const event = await getEventById(c.env.DB, eventId);
      if (!event) {
        await emit({ type: "error", message: `Event ${eventId} not found.` });
        return;
      }

      const [customer, policy] = await Promise.all([
        getCustomerById(c.env.DB, event.customer_id),
        getPolicyConfig(c.env.DB),
      ]);

      if (!customer) {
        await emit({ type: "error", message: "Customer dossier missing." });
        return;
      }

      // 1. Always replay persisted turns first (idempotent replay)
      const existingTurns = await getTurnsByEventId(c.env.DB, eventId);
      const emittedTurnIds = new Set<string>();
      for (const turn of existingTurns) {
        emittedTurnIds.add(turn.id);
        await emit({ type: "turn", turn, replayed: true });
      }

      // 2. If already finished, emit complete immediately
      if (
        event.status === "awaiting_approval" ||
        event.status === "deployed" ||
        event.status === "recovered" ||
        event.status === "quarantined"
      ) {
        const rescueOffer = await getRescueOfferByEventId(c.env.DB, eventId);
        const verification = await verifyTurnChain(existingTurns);
        await emit({
          type: "complete",
          event,
          rescue_offer: rescueOffer,
          chain_verification: verification,
        });
        return;
      }

      // 3. Atomic SQL lock so only ONE Worker invocation executes the agent loop
      const claimed = await claimEventForSimulation(c.env.DB, eventId);

      if (claimed) {
        try {
          await runPreFlightSimulation({
            env: c.env,
            event: { ...event, status: "simulating" },
            customer,
            policy,
            byok,
            emit,
            waitUntil: (promise) => {
              try {
                c.executionCtx.waitUntil(promise);
              } catch {
                void promise;
              }
            },
          });
        } catch (simErr) {
          // Cleanly reset any partial turns so retry starts a valid SHA-256 chain
          await resetEventForResimulation(c.env.DB, eventId);
          await emit({
            type: "error",
            message:
              simErr instanceof Error ? simErr.message : "Pre-flight simulation failed",
          });
        }
        return;
      }

      // 4. Follower path: another stream already holds the simulation lock — tail D1 cleanly
      await emit({
        type: "status",
        status: "simulating",
        message: "Attached to active simulation stream...",
      });

      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        await stream.sleep(450);
        const [latestEvent, latestTurns] = await Promise.all([
          getEventById(c.env.DB, eventId),
          getTurnsByEventId(c.env.DB, eventId),
        ]);

        for (const t of latestTurns) {
          if (!emittedTurnIds.has(t.id)) {
            emittedTurnIds.add(t.id);
            await emit({ type: "turn", turn: t });
          }
        }

        if (
          latestEvent &&
          latestEvent.status !== "pending" &&
          latestEvent.status !== "simulating"
        ) {
          const rescueOffer = await getRescueOfferByEventId(c.env.DB, eventId);
          const verification = await verifyTurnChain(latestTurns);
          await emit({
            type: "complete",
            event: latestEvent,
            rescue_offer: rescueOffer,
            chain_verification: verification,
          });
          return;
        }
      }

      await emit({
        type: "error",
        message: "Timed out waiting for concurrent simulation to complete.",
      });
    } catch (err) {
      await emit({
        type: "error",
        message: err instanceof Error ? err.message : "Stream execution error",
      });
    }
  });
}

// Primary BYOK-safe streaming endpoint (fetch + ReadableStream + X-User-Gemini-Key header)
app.post("/api/events/:id/stream", (c) => {
  const limited = enforceRateLimit(c, RATE_LIMIT_RULES.llmStream);
  if (limited) return limited;
  return handleEventStream(c, c.req.param("id"));
});
// Compatible GET endpoint for curl/spec verification (never reads API keys from query strings)
app.get("/api/events/:id/stream", (c) => {
  const limited = enforceRateLimit(c, RATE_LIMIT_RULES.llmStream);
  if (limited) return limited;
  return handleEventStream(c, c.req.param("id"));
});

app.post("/api/events/:id/approve", async (c) => {
  const eventId = c.req.param("id");
  const existing = await getEventById(c.env.DB, eventId);
  if (!existing) {
    return c.json({ error: "Event not found" }, 404);
  }

  let approverId = "ops-lead-1";
  let approverRole = "retention_ops";
  let note: string | null = null;
  let forceSingleCompat = true;

  try {
    const raw = (await c.req.json()) as {
      approver_id?: string;
      approver_role?: string;
      note?: string;
    };
    if (raw.approver_id?.trim()) {
      approverId = raw.approver_id.trim();
      forceSingleCompat = false;
    }
    if (raw.approver_role?.trim()) {
      approverRole = raw.approver_role.trim();
    }
    if (raw.note?.trim()) {
      note = raw.note.trim();
    }
  } catch {
    // Empty body preserves legacy 1-click approve behavior for non-dual-approval events
  }

  const [offer, v3Meta, existingApprovals] = await Promise.all([
    getRescueOfferByEventId(c.env.DB, eventId),
    getEventV3Metadata(c.env.DB, eventId),
    listEventApprovals(c.env.DB, eventId),
  ]);

  const mandate = v3Meta.mandate_id
    ? await getMandateById(c.env.DB, v3Meta.mandate_id)
    : null;
  const concessionCostUsd = offer?.offer_details.economics.estimated_concession_cost_12m ?? 0;
  const thresholdUsd = mandate?.claims.humanApprovalThresholdUsd ?? 450;

  if (!forceSingleCompat || concessionCostUsd > thresholdUsd) {
    const dualEval = evaluateDualApprovalState({
      concessionCostUsd,
      humanApprovalThresholdUsd: thresholdUsd,
      existingApproverIds: existingApprovals.map((a) => a.approver_id),
      newApproverId: approverId,
    });

    if (dualEval.rejectionReason) {
      return c.json(
        {
          error: dualEval.rejectionReason,
          owasp_tags: dualEval.owaspTags,
          approvals: existingApprovals,
        },
        409
      );
    }

    await insertEventApproval(c.env.DB, {
      id: `appr_${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`,
      event_id: eventId,
      approver_id: approverId,
      approver_role: approverRole,
      stage: existingApprovals.length + 1,
      note,
      created_at: new Date().toISOString(),
    });

    const refreshedApprovals = await listEventApprovals(c.env.DB, eventId);
    if (!dualEval.approved) {
      return c.json({
        event: existing,
        approvals: refreshedApprovals,
        dual_approval_required: true,
        approval_stage: `${refreshedApprovals.length}/${dualEval.requiredStages}`,
        message: `Stage ${refreshedApprovals.length}/${dualEval.requiredStages} recorded by ${approverId}. A distinct second approver is required above $${thresholdUsd}.`,
      });
    }
  }

  const updated = await approveEventDeployment(c.env.DB, eventId);
  if (!updated) {
    return c.json({ error: "Event not found" }, 404);
  }

  await dispatchLifecycleEventToWebhooks(c.env.DB, "OFFER_DEPLOYED", eventId, {
    event_id: eventId,
    approved_by: approverId,
    rescue_url: offer ? `/rescue/${offer.token}` : null,
  }).catch(() => undefined);

  return c.json({
    event: updated,
    approvals: await listEventApprovals(c.env.DB, eventId),
  });
});

const ResimulateSchema = z.object({
  mode: EventModeSchema.optional(),
});

app.post("/api/events/:id/resimulate", async (c) => {
  const limited = enforceRateLimit(c, RATE_LIMIT_RULES.llmStream);
  if (limited) return limited;

  const eventId = c.req.param("id");
  const existing = await getEventById(c.env.DB, eventId);
  if (!existing) {
    return c.json({ error: "Event not found" }, 404);
  }
  if (existing.status === "simulating") {
    return c.json({ error: "Simulation is currently in progress for this event." }, 409);
  }

  let mode: EventMode | undefined;
  try {
    const raw = await c.req.json();
    const parsed = ResimulateSchema.safeParse(raw);
    if (parsed.success) {
      mode = parsed.data.mode;
    }
  } catch {
    // Optional body
  }

  await resetEventForResimulation(c.env.DB, eventId, mode);
  return c.json({ event_id: eventId, status: "pending" });
});

app.get("/api/events/:id/audit", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  const eventId = c.req.param("id");
  const event = await getEventById(c.env.DB, eventId);
  if (!event) {
    return c.json({ error: "Event not found" }, 404);
  }

  const [customer, turns, rescueOffer, policy] = await Promise.all([
    getCustomerById(c.env.DB, event.customer_id),
    getTurnsByEventId(c.env.DB, eventId),
    getRescueOfferByEventId(c.env.DB, eventId),
    getPolicyConfig(c.env.DB),
  ]);

  if (!customer) {
    return c.json({ error: "Customer not found" }, 404);
  }

  const chainVerification = await verifyTurnChain(turns);
  const audit: AuditExportResponse = {
    schema_version: "churnguard.audit.v1",
    exported_at: new Date().toISOString(),
    event,
    customer,
    policy_snapshot: policy,
    rescue_offer: rescueOffer,
    chain_verification: chainVerification,
    turns,
  };

  if (c.req.query("download") === "1") {
    c.header(
      "Content-Disposition",
      `attachment; filename="churnguard-audit-${eventId}.json"`
    );
  }

  return c.json(audit);
});

app.get("/api/rescue/:token", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  const token = c.req.param("token");
  const offer = await getRescueOfferByToken(c.env.DB, token);
  if (!offer) {
    return c.json({ error: "Rescue offer not found or expired" }, 404);
  }

  const event = await getEventById(c.env.DB, offer.event_id);
  if (!event) {
    return c.json({ error: "Associated event not found" }, 404);
  }

  const customer = await getCustomerById(c.env.DB, event.customer_id);
  if (!customer) {
    return c.json({ error: "Customer record not found" }, 404);
  }

  const response: PublicRescueResponse = {
    offer,
    customer: {
      name: customer.name,
      company: customer.company,
      plan: customer.plan,
      mrr: customer.mrr,
    },
    event_status: event.status,
    risk_drop: {
      initial: event.initial_risk_score,
      final: event.final_risk_score,
    },
  };

  return c.json(response);
});

app.post("/api/rescue/:token/accept", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  const token = c.req.param("token");
  const offer = await getRescueOfferByToken(c.env.DB, token);
  if (!offer) {
    return c.json({ error: "Rescue offer not found" }, 404);
  }

  const event = await getEventById(c.env.DB, offer.event_id);
  if (!event) {
    return c.json({ error: "Associated event not found" }, 404);
  }

  if (event.status === "awaiting_approval") {
    return c.json(
      { error: "This offer is awaiting operator approval before customer acceptance." },
      409
    );
  }

  const result = await acceptRescueOfferByToken(c.env.DB, token);
  if (!result) {
    return c.json({ error: "Unable to accept rescue offer" }, 500);
  }

  if (!result.deduplicated) {
    await dispatchLifecycleEventToWebhooks(
      c.env.DB,
      "REVENUE_RECOVERED",
      result.event.id,
      {
        token,
        offer_id: result.offer.id,
        offer_title: result.offer.offer_title,
        accepted_at: result.offer.accepted_at,
      }
    ).catch(() => undefined);
  }

  return c.json({
    ok: true,
    deduplicated: result.deduplicated,
    offer: result.offer,
    event_status: result.event.status,
  });
});

app.post("/api/rescue/:token/feedback", async (c) => {
  await ensureShowcaseSeeded(c.env.DB);
  const token = c.req.param("token");
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const parsed = CustomerFeedbackSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: "Please share at least a brief revision note (8+ characters)." },
      400
    );
  }
  const res = await submitCustomerCounterFeedback(
    c.env.DB,
    token,
    parsed.data.objection
  );
  if (res.outcome === "ok") {
    return c.json({ ok: true, event_id: res.event_id, status: "pending" });
  }
  if (res.outcome === "not_found") {
    return c.json({ error: "Rescue offer not found" }, 404);
  }
  if (res.outcome === "already_accepted") {
    return c.json({ error: "This offer has already been accepted and finalized." }, 409);
  }
  return c.json({ error: "This offer is still awaiting operator release." }, 409);
});

app.post("/api/reset-demo", async (c) => {
  const limited = enforceRateLimit(c, RATE_LIMIT_RULES.adminReset);
  if (limited) return limited;

  await resetDemoDatabase(c.env.DB);
  return c.json({ ok: true, showcase_event_id: "evt_showcase_kestrel" });
});

// Mount v3 Apex routes (/api/audit/*, /api/webhooks/stripe, /api/outbound-webhooks/*, /api/mandates/*, /api/lab/*)
app.route("/", v3Routes);

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<ApexEnv>;
