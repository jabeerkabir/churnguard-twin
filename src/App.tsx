import {
  AlertTriangle,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LayoutGrid,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Terminal,
  Users,
  Webhook,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { verifyTurnChain } from "../shared/hash";
import { DEFAULT_POLICY_CONFIG } from "../shared/policy";
import { DEMO_SCENARIOS, type SeedScenario } from "../shared/scenarios";
import type {
  ChainVerificationResult,
  ChurnEventRecord,
  CustomerRecord,
  DashboardResponse,
  EventMode,
  EventStatus,
  PolicyConfig,
  RescueOfferRecord,
  SimulationTurnRecord,
  UpdatePolicyInput,
} from "../shared/types";
import { BreakItLabStrip, type LabProbeMode } from "./components/BreakItLabStrip";
import { ByokModal } from "./components/ByokModal";
import { DebateTimeline } from "./components/DebateTimeline";
import { DecisionSummaryCard } from "./components/DecisionSummaryCard";
import { EconomicsStrip } from "./components/EconomicsStrip";
import { PendingApprovalsBanner } from "./components/PendingApprovalsBanner";
import {
  CustomersView,
  GovernanceView,
  OverviewView,
  RescueOffersView,
  WebhooksView,
  type PlatformTab,
} from "./components/PlatformViews";
import { PolicyDrawer } from "./components/PolicyDrawer";
import { RescuePortalPage } from "./components/RescuePortalPage";
import { RiskContributionChart } from "./components/RiskContributionChart";
import { RiskTrajectoryChart } from "./components/RiskTrajectoryChart";
import { SimulateDrawer } from "./components/SimulateDrawer";
import { TwinBandChart } from "./components/TwinBandChart";
import {
  approveEventWithIdentity,
  fetchSignedAuditExport,
} from "./lib/apiV3";
import {
  getInitialViewMode,
  persistViewMode,
  type UiViewMode,
} from "./lib/viewMode";
import type { EventApprovalRecord } from "../shared/v3Types";
import {
  approveEvent,
  detectClientProvider,
  fetchAuditExport,
  fetchDashboard,
  fetchEventDetail,
  getByokConfig,
  resetDemo,
  resimulateEvent,
  streamEventSimulation,
  triggerRawWebhook,
  triggerWebhookScenario,
  updatePolicy,
  type ByokSessionConfig,
} from "./lib/api";

function getRescueTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/rescue\/([^/]+)\/?$/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function queueDotClass(status: EventStatus): string {
  switch (status) {
    case "recovered":
      return "bg-[#059669]";
    case "deployed":
      return "bg-[#1D4ED8]";
    case "awaiting_approval":
      return "bg-[#D97706]";
    case "quarantined":
      return "bg-[#DC2626]";
    case "simulating":
      return "bg-[#1D4ED8] animate-pulse";
    default:
      return "bg-[#94A3B8]";
  }
}

function queueStatusText(status: EventStatus, viewMode: UiViewMode): string {
  if (viewMode === "business") {
    switch (status) {
      case "recovered":
        return "Saved";
      case "deployed":
        return "Offer Sent";
      case "awaiting_approval":
        return "Needs Approval";
      case "quarantined":
        return "Blocked";
      case "simulating":
        return "Checking...";
      default:
        return "Queued";
    }
  }
  switch (status) {
    case "recovered":
      return "Recovered";
    case "deployed":
      return "Portal Live";
    case "awaiting_approval":
      return "Pending Approval";
    case "quarantined":
      return "Quarantined";
    case "simulating":
      return "Simulating";
    default:
      return "Queued";
  }
}

const NAV_ITEMS: Array<{
  id: PlatformTab;
  label: string;
  icon: typeof Shield;
}> = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "war-room", label: "War Room", icon: Shield },
  { id: "customers", label: "Customers", icon: Users },
  { id: "offers", label: "Rescue Offers", icon: Tag },
  { id: "webhooks", label: "Webhooks", icon: Webhook },
  { id: "governance", label: "Governance", icon: Scale },
];

export function App() {
  const [locationKey, setLocationKey] = useState<string>(
    () => `${window.location.pathname}${window.location.search}`
  );

  useEffect(() => {
    const onPop = () => setLocationKey(`${window.location.pathname}${window.location.search}`);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    window.history.pushState({}, "", nextPath);
    setLocationKey(`${window.location.pathname}${window.location.search}`);
  }, []);

  const pathname = window.location.pathname;
  const rescueToken = getRescueTokenFromPath(pathname);
  if (rescueToken) {
    return (
      <RescuePortalPage
        token={rescueToken}
        onNavigateHome={(eventId) =>
          navigate(eventId ? `/?event=${encodeURIComponent(eventId)}` : "/")
        }
      />
    );
  }

  const queryEventId = new URLSearchParams(window.location.search).get("event");
  return (
    <ChurnGuardPlatform
      key={locationKey.startsWith("/rescue/") ? "platform" : "main"}
      initialQueryEventId={queryEventId}
      onNavigate={navigate}
    />
  );
}

function ChurnGuardPlatform({
  initialQueryEventId,
  onNavigate,
}: {
  initialQueryEventId: string | null;
  onNavigate: (path: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<PlatformTab>("war-room");
  const [viewMode, setViewMode] = useState<UiViewMode>(() => getInitialViewMode());
  const [showHashDetails, setShowHashDetails] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("churnguard_reviewer_guide_dismissed") === "1";
    } catch {
      return false;
    }
  });
  const [completedGuideSteps, setCompletedGuideSteps] = useState<Record<number, boolean>>({});
  const [labTrigger, setLabTrigger] = useState<{ mode: LabProbeMode; nonce: number } | null>(null);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [activeEvent, setActiveEvent] = useState<ChurnEventRecord | null>(null);
  const [activeCustomer, setActiveCustomer] = useState<CustomerRecord | null>(null);
  const [activeTurns, setActiveTurns] = useState<SimulationTurnRecord[]>([]);
  const [activeOffer, setActiveOffer] = useState<RescueOfferRecord | null>(null);
  const [activeApprovals, setActiveApprovals] = useState<EventApprovalRecord[]>([]);
  const [chainVerification, setChainVerification] =
    useState<ChainVerificationResult | null>(null);

  const [mode, setMode] = useState<EventMode>("autopilot");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatusMsg, setStreamStatusMsg] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [simulateOpen, setSimulateOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [byokOpen, setByokOpen] = useState(false);
  const [byokConfig, setByokConfigState] = useState<ByokSessionConfig | null>(() =>
    getByokConfig()
  );
  const [tamperSimulated, setTamperSimulated] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);
  const [copiedPortal, setCopiedPortal] = useState(false);

  const streamAbortRef = useRef<AbortController | null>(null);
  const streamingEventIdRef = useRef<string | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);

  const policy: PolicyConfig = dashboard?.policy ?? DEFAULT_POLICY_CONFIG;

  const loadDashboard = useCallback(async (preferredEventId?: string) => {
    try {
      const data = await fetchDashboard();
      setDashboard(data);
      setSelectedEventId((current) => {
        if (preferredEventId) return preferredEventId;
        if (current && data.events.some((e) => e.id === current)) return current;
        return data.events[0]?.id ?? null;
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to load workspace");
    }
  }, []);

  const loadEventDetail = useCallback(async (eventId: string) => {
    try {
      const detail = await fetchEventDetail(eventId);
      setActiveEvent(detail.event);
      setActiveCustomer(detail.customer);
      setActiveTurns(detail.turns);
      setActiveOffer(detail.rescue_offer);
      setActiveApprovals(detail.approvals ?? []);
      setTamperSimulated(false);
      const clientCheck = await verifyTurnChain(detail.turns);
      setChainVerification(clientCheck);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to load event detail");
    }
  }, []);

  const startLiveStream = useCallback(
    async (eventId: string) => {
      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;
      streamingEventIdRef.current = eventId;

      setIsStreaming(true);
      setErrorBanner(null);
      setStreamStatusMsg("Streaming adversarial negotiation ledger from Cloudflare Edge...");

      const turnsAcc: SimulationTurnRecord[] = [];
      const seenIds = new Set<string>();

      try {
        await streamEventSimulation(
          eventId,
          (payload) => {
            if (controller.signal.aborted) return;

            if (payload.type === "status") {
              setStreamStatusMsg(payload.message);
              setActiveEvent((prev) =>
                prev && prev.id === eventId ? { ...prev, status: payload.status } : prev
              );
            } else if (payload.type === "turn") {
              if (!seenIds.has(payload.turn.id)) {
                seenIds.add(payload.turn.id);
                turnsAcc.push(payload.turn);
                const snapshot = [...turnsAcc];
                setActiveTurns(snapshot);
                setActiveEvent((prev) => {
                  if (!prev || prev.id !== eventId) return prev;
                  const next = { ...prev };
                  if (
                    payload.turn.speaker === "triage" &&
                    payload.turn.simulated_risk_score !== null
                  ) {
                    next.initial_risk_score = payload.turn.simulated_risk_score;
                  }
                  if (
                    payload.turn.speaker === "customer_twin" &&
                    payload.turn.simulated_risk_score !== null
                  ) {
                    next.final_risk_score = payload.turn.simulated_risk_score;
                  }
                  if (
                    payload.turn.speaker === "governor" &&
                    payload.turn.policy_check?.gate === "input_security" &&
                    payload.turn.policy_check.vetoed
                  ) {
                    next.security_status = "quarantined";
                    next.status = "quarantined";
                  }
                  return next;
                });
                void verifyTurnChain(snapshot).then((res) => {
                  if (!controller.signal.aborted) setChainVerification(res);
                });
              }
            } else if (payload.type === "complete") {
              setActiveEvent(payload.event);
              setActiveOffer(payload.rescue_offer);
              setChainVerification(payload.chain_verification);
              setIsStreaming(false);
              setStreamStatusMsg("");
              void loadDashboard(eventId);
            } else if (payload.type === "error") {
              setErrorBanner(payload.message);
              setIsStreaming(false);
              setStreamStatusMsg("");
            }
          },
          controller.signal
        );
      } catch (err) {
        if (!controller.signal.aborted) {
          setErrorBanner(err instanceof Error ? err.message : "SSE stream interrupted");
        }
      } finally {
        if (!controller.signal.aborted) {
          streamingEventIdRef.current = null;
          setIsStreaming(false);
          setStreamStatusMsg("");
          await loadDashboard(eventId);
        }
      }
    },
    [loadDashboard]
  );

  // Initial mount fetch (runs strictly once, honoring optional /?event=<id>)
  useEffect(() => {
    void loadDashboard(initialQueryEventId ?? undefined);
  }, [initialQueryEventId, loadDashboard]);

  // Visibility-aware 5s polling + BroadcastChannel + focus sync (auto-surfaces external curl webhooks without breaking Test Tamper)
  useEffect(() => {
    const syncDashboardOnly = () => {
      if (document.visibilityState !== "visible") return;
      void loadDashboard();
    };

    const syncAllOnFocus = () => {
      if (document.visibilityState !== "visible") return;
      void loadDashboard();
      if (selectedEventId && !isStreaming && !tamperSimulated) {
        void loadEventDetail(selectedEventId);
      }
    };

    window.addEventListener("focus", syncAllOnFocus);
    document.addEventListener("visibilitychange", syncAllOnFocus);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("churnguard_sync");
      channel.onmessage = () => syncAllOnFocus();
    } catch {
      // BroadcastChannel optional
    }

    const pollTimer = !isStreaming ? window.setInterval(syncDashboardOnly, 5000) : null;

    return () => {
      window.removeEventListener("focus", syncAllOnFocus);
      document.removeEventListener("visibilitychange", syncAllOnFocus);
      if (channel) channel.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [isStreaming, loadDashboard, loadEventDetail, selectedEventId, tamperSimulated]);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isStreaming) return;
    const el = timelineScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [activeTurns.length, isStreaming]);

  useEffect(() => {
    if (!selectedEventId) return;
    if (isStreaming && streamingEventIdRef.current === selectedEventId) return;
    void loadEventDetail(selectedEventId);
  }, [selectedEventId, loadEventDetail, isStreaming]);

  const launchAndStreamEvent = async (eventId: string) => {
    setSimulateOpen(false);
    setPolicyOpen(false);
    setActiveTab("war-room");
    setSelectedEventId(eventId);
    setActiveTurns([]);
    setActiveOffer(null);
    setChainVerification(null);
    await loadDashboard(eventId);
    await loadEventDetail(eventId);
    await startLiveStream(eventId);
  };

  const handleTriggerScenario = async (scenario: SeedScenario, chosenMode: EventMode) => {
    setActionBusy(true);
    setErrorBanner(null);
    try {
      setMode(chosenMode);
      const { event_id: eventId } = await triggerWebhookScenario({
        scenario_id: scenario.id,
        mode: chosenMode,
      });
      await launchAndStreamEvent(eventId);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to trigger scenario");
    } finally {
      setActionBusy(false);
    }
  };

  const handleTriggerRawWebhook = async (
    payload: Record<string, unknown>,
    chosenMode: EventMode
  ) => {
    setActionBusy(true);
    setErrorBanner(null);
    try {
      setMode(chosenMode);
      const { event_id: eventId } = await triggerRawWebhook(payload, chosenMode);
      await launchAndStreamEvent(eventId);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to submit webhook");
    } finally {
      setActionBusy(false);
    }
  };

  const handleLaunchCustomerRetention = async (
    customer: CustomerRecord,
    triggerType: string,
    signalMessage: string,
    chosenMode: EventMode
  ) => {
    setActionBusy(true);
    setErrorBanner(null);
    try {
      setMode(chosenMode);
      const { event_id: eventId } = await triggerWebhookScenario({
        customer_id: customer.id,
        mode: chosenMode,
        trigger_type: triggerType,
        payload: {
          source: "crm_platform",
          customer_email: customer.email,
          company: customer.company,
          mrr: customer.mrr,
          message: signalMessage,
        },
      });
      await launchAndStreamEvent(eventId);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to start retention campaign");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSetViewMode = useCallback((next: UiViewMode) => {
    setViewMode(next);
    persistViewMode(next);
  }, []);

  const handleToggleGuide = useCallback((dismiss: boolean) => {
    setGuideDismissed(dismiss);
    try {
      window.localStorage.setItem("churnguard_reviewer_guide_dismissed", dismiss ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
  }, []);

  const triggerGuidedStep = useCallback(
    (step: 1 | 2 | 3) => {
      setCompletedGuideSteps((prev) => ({ ...prev, [step]: true }));
      if (step === 1) {
        setLabTrigger({ mode: "obfuscated", nonce: Date.now() });
      } else if (step === 2) {
        setActiveTab("webhooks");
      } else {
        setLabTrigger({ mode: "tamper", nonce: Date.now() });
      }
    },
    []
  );

  const handleQuickApproveEvent = async (eventId: string) => {
    if (actionBusy) return;
    setActionBusy(true);
    setErrorBanner(null);
    try {
      const res = await approveEvent(eventId);
      setSelectedEventId(eventId);
      setActiveEvent(res.event);
      await loadDashboard(eventId);
      await loadEventDetail(eventId);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (approverId?: string, approverRole?: string) => {
    if (!activeEvent || actionBusy) return;
    setActionBusy(true);
    setErrorBanner(null);
    try {
      if (approverId && approverRole) {
        const res = await approveEventWithIdentity(activeEvent.id, approverId, approverRole);
        setActiveEvent(res.event);
        setActiveApprovals(res.approvals ?? []);
        await loadDashboard(res.event.id);
      } else {
        const { event } = await approveEvent(activeEvent.id);
        setActiveEvent(event);
        await loadDashboard(event.id);
        await loadEventDetail(event.id);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setActionBusy(false);
    }
  };

  const handleResimulate = async (targetEventId?: string) => {
    const id = targetEventId ?? activeEvent?.id;
    if (!id || actionBusy) return;
    setActionBusy(true);
    setErrorBanner(null);
    try {
      await resimulateEvent(id, mode);
      await launchAndStreamEvent(id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Re-simulation failed");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSavePolicy = async (
    patch: UpdatePolicyInput,
    resimulateAfter: boolean
  ): Promise<boolean> => {
    setActionBusy(true);
    setErrorBanner(null);
    try {
      const { policy: updated } = await updatePolicy(patch);
      setDashboard((prev) => (prev ? { ...prev, policy: updated } : prev));
      if (resimulateAfter && activeEvent) {
        await resimulateEvent(activeEvent.id, mode);
        await launchAndStreamEvent(activeEvent.id);
      } else {
        setPolicyOpen(false);
      }
      return true;
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to save policy");
      return false;
    } finally {
      setActionBusy(false);
    }
  };

  const handleResetDemo = async () => {
    if (actionBusy) return;
    streamAbortRef.current?.abort();
    setIsStreaming(false);
    setActionBusy(true);
    setErrorBanner(null);
    try {
      const res = await resetDemo();
      setActiveTab("war-room");
      setSelectedEventId(res.showcase_event_id);
      await loadDashboard(res.showcase_event_id);
      await loadEventDetail(res.showcase_event_id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to reset workspace");
    } finally {
      setActionBusy(false);
    }
  };

  const handleExportAudit = async () => {
    if (!activeEvent) return;
    try {
      const [signedExport] = await Promise.all([
        fetchSignedAuditExport(activeEvent.id).catch(() => fetchAuditExport(activeEvent.id)),
      ]);
      const blob = new Blob([JSON.stringify(signedExport, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `churnguard-apex-audit-${activeEvent.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to export audit trail");
    }
  };

  const handleVerifyChainNow = async () => {
    setTamperSimulated(false);
    const res = await verifyTurnChain(activeTurns);
    setChainVerification(res);
  };

  const handleSimulateTamper = async () => {
    if (activeTurns.length === 0) return;
    const targetIdx = Math.min(2, activeTurns.length - 1);
    const mutatedTurns = activeTurns.map((t, idx) =>
      idx === targetIdx ? { ...t, message: `${t.message} [TAMPERED_1_BYTE]` } : t
    );
    const res = await verifyTurnChain(mutatedTurns);
    setTamperSimulated(true);
    setChainVerification(res);
  };

  const handleCopyHash = async () => {
    if (!chainVerification?.head_hash) return;
    try {
      await navigator.clipboard.writeText(chainVerification.head_hash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1600);
    } catch {
      // Ignore
    }
  };

  const handleCopyPortal = async () => {
    if (!activeOffer) return;
    const url = `${window.location.origin}/rescue/${activeOffer.token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPortal(true);
      setTimeout(() => setCopiedPortal(false), 1600);
    } catch {
      // Ignore
    }
  };

  const isBiz = viewMode === "business";
  const kpis = dashboard?.kpis;
  const activeByokProvider = byokConfig
    ? detectClientProvider(byokConfig.apiKey, byokConfig.provider)
    : null;

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[1];
  const quickScenarios = [
    {
      scenario: DEMO_SCENARIOS[0],
      label: isBiz ? "Angry Enterprise ($2,400/mo)" : "Furious Enterprise (HITL)",
    },
    {
      scenario: DEMO_SCENARIOS[2],
      label: isBiz ? "40% Competitor Match" : "Competitor 40% Cap Test",
    },
    {
      scenario: DEMO_SCENARIOS[3],
      label: isBiz ? "Fake 100% Discount Trick" : "Prompt Injection Attack",
    },
  ].filter((item): item is { scenario: SeedScenario; label: string } => Boolean(item.scenario));

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-[#F8F9FB] text-[#0F172A] flex flex-col lg:flex-row">
      {/* LEFT PERSISTENT SAAS SIDEBAR - Google Stitch Porcelain Governance */}
      <aside className="hidden lg:flex w-[220px] shrink-0 flex-col border-r border-[#E4E7EC] bg-white">
        {/* Brand Identity */}
        <div className="h-14 shrink-0 border-b border-[#E4E7EC] px-4 flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="h-4 w-4 text-[#34D399]" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="font-display text-[13.5px] font-bold tracking-tight text-[#0F172A] truncate">
              ChurnGuard Twin
            </div>
            <div className="text-[11px] text-[#64748B] truncate">
              {isBiz ? "Budget-Safe Retention" : "Apex v3 · Cloudflare"}
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Primary platform navigation" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#EFF6FF] text-[#1D4ED8] font-semibold"
                    : "text-[#475569] hover:bg-[#F8F9FB] hover:text-[#0F172A]"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? "text-[#1D4ED8]" : "text-[#64748B]"
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom Engine Telemetry Footer (Stitch Pattern) */}
        <div className="p-3 border-t border-[#E4E7EC]">
          <button
            type="button"
            onClick={() => setByokOpen(true)}
            className="w-full rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] hover:bg-[#F1F5F9] px-3 py-2 flex items-center justify-between transition-colors cursor-pointer"
            title="Click to configure Multi-Provider BYOK inference"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 rounded-full bg-[#059669] shrink-0" />
              <div className="text-left min-w-0">
                <div className="text-xs font-semibold text-[#0F172A] truncate">
                  Engine: Active
                </div>
                <div className="font-mono text-[10px] text-[#64748B] truncate">
                  {activeByokProvider
                    ? `BYOK · ${activeByokProvider}`
                    : dashboard?.server_has_gemini_key
                      ? dashboard.default_model
                      : "Workers AI + Safe-Mode"}
                </div>
              </div>
            </div>
            <CheckCircle2 className="h-3.5 w-3.5 text-[#059669] shrink-0" />
          </button>
        </div>
      </aside>

      {/* RIGHT WORKSPACE COLUMN */}
      <div className="flex-1 min-w-0 flex flex-col lg:min-h-0 lg:overflow-hidden">
        {/* TOP WORKSPACE BAR - Crisp Single-Row Desktop (1280px+) & Clean Wrapping Below xl */}
        <header className="shrink-0 z-30 border-b border-[#E4E7EC] bg-white">
          <div className="min-h-14 xl:h-14 px-3 sm:px-4 py-2 xl:py-0 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 sm:gap-3">
            {/* Contextual Breadcrumb */}
            <div className="flex items-center gap-2 min-w-0">
              <div className="lg:hidden h-7 w-7 rounded-md bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="h-3.5 w-3.5 text-[#34D399]" />
              </div>
              <div className="flex items-center gap-1.5 text-sm min-w-0">
                <span className="text-[#64748B] font-medium whitespace-nowrap">
                  {activeNavMeta?.label ?? "War Room"}
                </span>
                <span className="text-[#CBD5E1]">/</span>
                <span className="font-display font-semibold text-[#0F172A] truncate max-w-[130px] sm:max-w-[180px] xl:max-w-[220px]">
                  {activeTab === "war-room" && activeCustomer
                    ? activeCustomer.company
                    : isBiz
                      ? "Retention Desk"
                      : "Cloudflare Edge"}
                </span>
              </div>
            </div>

            {/* Business View | Technical Proof Mode Toggle */}
            <div
              role="group"
              aria-label="Interface detail level"
              className="inline-flex items-center rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-0.5 shrink-0"
            >
              <button
                type="button"
                aria-pressed={viewMode === "business"}
                onClick={() => handleSetViewMode("business")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === "business"
                    ? "bg-white text-[#0F172A] shadow-xs border border-[#E4E7EC]"
                    : "text-[#64748B] hover:text-[#0F172A] border border-transparent"
                }`}
              >
                <Briefcase className="h-3 w-3 text-[#1D4ED8]" />
                <span>Business View</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "technical"}
                onClick={() => handleSetViewMode("technical")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === "technical"
                    ? "bg-[#0F172A] text-white shadow-xs border border-[#0F172A]"
                    : "text-[#64748B] hover:text-[#0F172A] border border-transparent"
                }`}
              >
                <Terminal className="h-3 w-3" />
                <span>Technical Proof</span>
              </button>
            </div>

            {/* Action Cluster (Wraps gracefully on 390px mobile, zero cut-off) */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
              {/* Auto-Pilot Switch Pill (Stitch Pattern) */}
              <button
                type="button"
                role="switch"
                aria-checked={mode === "autopilot"}
                onClick={() => setMode((m) => (m === "autopilot" ? "approval" : "autopilot"))}
                title={
                  isBiz
                    ? "Switch between sending approved offers automatically or holding for manager review"
                    : "Toggle between Auto-Pilot deployment and Human-in-the-Loop Approval"
                }
                className="inline-flex items-center gap-1.5 sm:gap-2 rounded-lg border border-[#E4E7EC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8F9FB] transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>
                  {mode === "autopilot"
                    ? isBiz
                      ? "Auto-Send"
                      : "Auto-Pilot"
                    : isBiz
                      ? "Manager Review"
                      : "HITL Approval"}
                </span>
                <span
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    mode === "autopilot" ? "bg-[#1D4ED8]" : "bg-[#D97706]"
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                      mode === "autopilot" ? "translate-x-3.5" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>

              <div className="flex items-center gap-1.5">
                {/* Solid Dark Primary CTA */}
                <button
                  type="button"
                  onClick={() => setSimulateOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E293B] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isBiz ? "Test Signal" : "Ingest Live Event"}</span>
                </button>

                {/* Utility Icon Buttons */}
                <button
                  type="button"
                  onClick={() => setPolicyOpen(true)}
                  className="rounded-lg border border-[#E4E7EC] bg-white p-1.5 text-[#475569] hover:bg-[#F8F9FB] hover:text-[#0F172A] transition-colors cursor-pointer"
                  title={`Policy Guardrails (Max ${policy.max_discount_pct}% discount)`}
                  aria-label="Configure Policy Guardrails"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setByokOpen(true)}
                  className={`rounded-lg border p-1.5 transition-colors cursor-pointer ${
                    activeByokProvider
                      ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]"
                      : "border-[#E4E7EC] bg-white text-[#475569] hover:bg-[#F8F9FB] hover:text-[#0F172A]"
                  }`}
                  title="Bring Your Own API Key (Gemini, OpenAI, Claude, OpenRouter)"
                  aria-label="Bring Your Own API Key"
                >
                  <KeyRound className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleResetDemo()}
                  className="rounded-lg border border-[#E4E7EC] bg-white p-1.5 text-[#475569] hover:bg-[#F8F9FB] hover:text-[#0F172A] disabled:opacity-50 transition-colors cursor-pointer"
                  title="Reset seeded D1 workspace"
                  aria-label="Reset seeded D1 workspace"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Mobile Compact KPI Strip (< md, hidden on war-room where EconomicsStrip is visible) */}
          {activeTab !== "war-room" && (
            <div className="grid grid-cols-2 gap-2 px-3 pb-2 md:hidden tabular-nums">
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-2.5 py-1.5 flex items-center justify-between text-xs">
                <span className="text-[#64748B]">At Risk</span>
                <span className="font-semibold text-[#0F172A]">
                  ${(kpis?.total_mrr_at_risk ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-2.5 py-1.5 flex items-center justify-between text-xs">
                <span className="text-[#64748B]">Saved</span>
                <span className="font-semibold text-[#047857]">
                  ${(kpis?.mrr_saved ?? 0).toLocaleString()}
                </span>
              </div>
            </div>
          )}

          {/* Mobile Tab Bar (< lg) */}
          <div className="flex lg:hidden items-center gap-1 overflow-x-auto border-t border-[#E4E7EC] bg-[#F8F9FB] px-3 py-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    isActive
                      ? "bg-white text-[#1D4ED8] shadow-xs border border-[#E4E7EC]"
                      : "text-[#475569]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {errorBanner && (
            <div className="border-t border-[#FECACA] bg-[#FEF2F2] px-4 py-1.5 flex items-center justify-between text-xs text-[#DC2626]">
              <span className="inline-flex items-center gap-2 font-mono">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {errorBanner}
              </span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="font-semibold hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </header>

        {/* MAIN WORKSPACE CONTENT */}
        <main className="flex-1 lg:min-h-0 lg:overflow-hidden flex flex-col">
          {activeTab === "war-room" && (
            <div className="flex-1 flex flex-col lg:min-h-0 lg:overflow-hidden min-w-0">
              {/* First-5-Seconds Onboarding Bar + Dismissible 30-Second Guided Reviewer Strip */}
              <div className="px-3.5 sm:px-4 pt-2.5 pb-0.5">
                <div className="rounded-xl border border-[#E4E7EC] bg-white px-3.5 py-2 space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-w-0">
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 min-w-0">
                    <p className="text-xs text-[#475569] leading-snug break-words min-w-0">
                      <span className="font-semibold text-[#0F172A]">ChurnGuard Twin: </span>
                      Automatically saves cancelling SaaS customers while enforcing your budget limits
                      and blocking bad discounts.
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B]">
                        <Sparkles className="h-3 w-3 text-[#1D4ED8]" />
                        Try live:
                      </span>
                      {quickScenarios.map(({ scenario, label }) => (
                        <button
                          key={scenario.id}
                          type="button"
                          disabled={actionBusy || isStreaming}
                          onClick={() => void handleTriggerScenario(scenario, scenario.recommended_mode)}
                          className="rounded-md border border-[#E4E7EC] bg-[#F8F9FB] hover:bg-[#EFF6FF] hover:border-[#BFDBFE] hover:text-[#1D4ED8] px-2 py-1 text-[11px] font-medium text-[#334155] disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          {label}
                        </button>
                      ))}
                      {guideDismissed && (
                        <button
                          type="button"
                          onClick={() => handleToggleGuide(false)}
                          className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] cursor-pointer"
                        >
                          30s Tour
                        </button>
                      )}
                    </div>
                  </div>

                  {!guideDismissed && (
                    <div className="pt-2 border-t border-[#F1F5F9] flex flex-col lg:flex-row lg:items-center justify-between gap-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] min-w-0">
                        <span className="font-semibold text-[#1D4ED8] shrink-0">
                          30-Second Guided Proof:
                        </span>
                        <button
                          type="button"
                          onClick={() => triggerGuidedStep(1)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition-colors cursor-pointer ${
                            completedGuideSteps[1]
                              ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
                              : "border-[#FECACA] bg-[#FEF2F2]/60 text-[#B91C1C] hover:bg-[#FEE2E2]"
                          }`}
                        >
                          {completedGuideSteps[1] && <Check className="h-3 w-3" />}
                          1. Block 90% discount trick
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerGuidedStep(2)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition-colors cursor-pointer ${
                            completedGuideSteps[2]
                              ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
                              : "border-[#BFDBFE] bg-[#EFF6FF]/60 text-[#1D4ED8] hover:bg-[#DBEAFE]"
                          }`}
                        >
                          {completedGuideSteps[2] && <Check className="h-3 w-3" />}
                          2. Send alert to your webhook
                        </button>
                        <a
                          href="https://webhook.site"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[10.5px] font-mono text-[#64748B] hover:text-[#1D4ED8] underline"
                          title="Grab a free temporary HTTPS URL on webhook.site"
                        >
                          webhook.site
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => triggerGuidedStep(3)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition-colors cursor-pointer ${
                            completedGuideSteps[3]
                              ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
                              : "border-[#A7F3D0] bg-[#ECFDF5]/60 text-[#047857] hover:bg-[#D1FAE5]"
                          }`}
                        >
                          {completedGuideSteps[3] && <Check className="h-3 w-3" />}
                          3. Verify tamper-proof record
                        </button>
                      </div>
                      <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
                        <code className="hidden sm:inline font-mono text-[10px] text-[#64748B] bg-[#F8F9FB] border border-[#E4E7EC] rounded px-1.5 py-0.5">
                          npm run verify-chain -- audit.json
                        </code>
                        <button
                          type="button"
                          onClick={() => handleToggleGuide(true)}
                          className="inline-flex items-center gap-1 rounded p-1 text-[11px] text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
                          title="Dismiss 30-second reviewer guide"
                          aria-label="Dismiss 30-second reviewer guide"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <EconomicsStrip
                economics={dashboard?.executive_economics}
                fallbackAtRiskMrr={kpis?.total_mrr_at_risk ?? 0}
                fallbackMrrSaved={kpis?.mrr_saved ?? 0}
                viewMode={viewMode}
              />

              <PendingApprovalsBanner
                events={dashboard?.events ?? []}
                busy={actionBusy || isStreaming}
                viewMode={viewMode}
                onSelectEvent={(id) => {
                  streamAbortRef.current?.abort();
                  setIsStreaming(false);
                  setSelectedEventId(id);
                }}
                onQuickApprove={handleQuickApproveEvent}
                onCounterResimulate={(id) => handleResimulate(id)}
              />

              <BreakItLabStrip
                activeEventId={activeEvent?.id ?? null}
                viewMode={viewMode}
                externalTrigger={labTrigger}
                onEventCreated={(newEventId) => {
                  void loadDashboard(newEventId);
                }}
              />
              <div className="flex-1 lg:min-h-0 grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)_316px] xl:grid-cols-[264px_minmax(0,1fr)_344px] gap-4 p-3.5 sm:p-4 pt-2 lg:overflow-hidden min-w-0">
              {/* PANE 1: ACCOUNT QUEUE CARD (Stitch Floating Card + Live Webhook Listener Badge) */}
              <section className="rounded-xl border border-[#E4E7EC] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col lg:min-h-0 overflow-hidden">
                <div className="border-b border-[#E4E7EC] px-4 py-3 shrink-0 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
                      Account Queue
                    </h2>
                    <span className="text-xs font-medium text-[#64748B] tabular-nums">
                      {dashboard?.events.length ?? 0} Events
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#047857]">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#059669] opacity-60" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#059669]" />
                      </span>
                      Webhook Listener Active
                    </span>
                    <span className="font-mono text-[10px] text-[#64748B]">5s sync</span>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-[#F1F5F9]">
                  {(dashboard?.events ?? []).map((ev) => {
                    const selected = ev.id === selectedEventId;
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => {
                          if (selectedEventId !== ev.id) {
                            streamAbortRef.current?.abort();
                            setIsStreaming(false);
                            setSelectedEventId(ev.id);
                          }
                        }}
                        className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer flex items-start justify-between gap-2.5 ${
                          selected
                            ? "bg-[#F8FAFC] border-l-[3px] border-l-[#1D4ED8] pl-[11px]"
                            : "hover:bg-[#F8F9FB]"
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${queueDotClass(ev.status)}`}
                          />
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[#0F172A] truncate">
                              {ev.customer.company}
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-[#64748B] truncate">
                              {queueStatusText(ev.status, viewMode)}
                              {ev.initial_risk_score !== null &&
                              ev.final_risk_score !== null &&
                              ev.status !== "quarantined"
                                ? ` · ${ev.initial_risk_score}%→${ev.final_risk_score}%`
                                : ` · ${
                                    ev.mode === "approval"
                                      ? isBiz
                                        ? "Review"
                                        : "HITL"
                                      : "Auto"
                                  }`}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 tabular-nums">
                          <div className="font-display text-[13px] font-bold text-[#0F172A]">
                            ${ev.customer.mrr.toLocaleString()}
                          </div>
                          <div className="text-[10px] font-medium uppercase text-[#64748B]">
                            MRR
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* PANE 2: AUDIT & NEGOTIATION LEDGER */}
              <section className="flex flex-col lg:min-h-0 lg:overflow-hidden min-w-0">
                <div className="shrink-0 pb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h1 className="font-display text-[15px] font-semibold text-[#0F172A] tracking-tight">
                      {isBiz ? "Decision Activity" : "Audit & Negotiation Ledger"}
                    </h1>
                    {activeEvent && activeCustomer && (
                      <p className="text-xs text-[#64748B] break-words">
                        {activeCustomer.name} · {activeCustomer.plan} ($
                        {activeCustomer.mrr.toLocaleString()}/mo) ·{" "}
                        {isBiz
                          ? `Limits: max ${policy.max_discount_pct}% off, ${policy.max_pause_days}d pause, $${policy.max_credit_usd} credit`
                          : `Caps <=${policy.max_discount_pct}% / <=${policy.max_pause_days}d / <=$${policy.max_credit_usd}`}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {activeEvent && !isBiz && (
                      <span className="hidden xl:inline font-mono text-[11px] text-[#64748B]">
                        {activeEvent.id}
                      </span>
                    )}
                    {activeEvent && (
                      <button
                        type="button"
                        disabled={isStreaming || actionBusy}
                        onClick={() => void handleResimulate(activeEvent.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 transition-colors cursor-pointer"
                        title="Re-run this account under current spending limits"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {isBiz ? "Re-Check" : "Re-Simulate"}
                      </button>
                    )}
                  </div>
                </div>

                <div ref={timelineScrollRef} className="flex-1 overflow-y-auto pr-0.5 sm:pr-1 space-y-3 min-w-0">
                  {activeEvent && activeCustomer && (
                    <DecisionSummaryCard
                      event={activeEvent}
                      customer={activeCustomer}
                      offer={activeOffer}
                      turns={activeTurns}
                      policy={policy}
                      viewMode={viewMode}
                    />
                  )}
                  {activeEvent ? (
                    <DebateTimeline
                      event={activeEvent}
                      turns={activeTurns}
                      isStreaming={isStreaming}
                      streamStatusMessage={streamStatusMsg}
                      viewMode={viewMode}
                      onStartPending={() => void startLiveStream(activeEvent.id)}
                    />
                  ) : (
                    <div className="h-full flex items-center justify-center font-mono text-xs text-[#64748B]">
                      Loading account activity...
                    </div>
                  )}
                </div>
              </section>

              {/* PANE 3: INSPECTOR SIDEBAR (Stitch Cards) */}
              <aside className="flex flex-col lg:min-h-0 lg:overflow-hidden min-w-0">
                <div className="shrink-0 pb-3 flex items-center justify-between">
                  <h2 className="font-display text-[15px] font-semibold text-[#0F172A] tracking-tight">
                    {isBiz ? "Offer & Safety Summary" : "Inspector"}
                  </h2>
                  <span className="font-mono text-[11px] text-[#64748B]">
                    {isBiz ? "Live" : "Live Telemetry"}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3.5 pr-0.5 sm:pr-1 pb-4 min-w-0">
                  {/* 1. Risk Trajectory + 4-Bar Rubric Breakdown */}
                  <RiskTrajectoryChart
                    turns={activeTurns}
                    initialRisk={activeEvent?.initial_risk_score ?? null}
                    finalRisk={activeEvent?.final_risk_score ?? null}
                    exitThreshold={policy.risk_exit_threshold}
                    quarantined={
                      activeEvent?.security_status === "quarantined" ||
                      activeEvent?.status === "quarantined"
                    }
                    viewMode={viewMode}
                  />

                  {/* 1b. Counterfactual Twin (500 Rollouts p10/p50/p90) */}
                  <TwinBandChart analysis={activeEvent?.twin_analysis} viewMode={viewMode} />

                  {/* 1c. Escalate-Only Logistic Regression Feature Contributions */}
                  <RiskContributionChart
                    assessment={activeEvent?.risk_assessment}
                    viewMode={viewMode}
                  />

                  {/* 2. Rescue Micro-Page Deployment Card (Exact Stitch Layout) */}
                  {activeOffer && activeEvent && (
                    <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
                          {isBiz ? "Customer Offer Page" : "Rescue Micro-Page Deployment"}
                        </h3>
                        <span
                          className={`text-[11px] font-semibold ${
                            activeEvent.status === "recovered"
                              ? "text-[#059669]"
                              : activeEvent.status === "awaiting_approval"
                                ? "text-[#D97706]"
                                : "text-[#1D4ED8]"
                          }`}
                        >
                          {activeEvent.status === "recovered"
                            ? "Accepted"
                            : activeEvent.status === "awaiting_approval"
                              ? isBiz
                                ? "Needs Approval"
                                : "Approval Req."
                              : "Ready"}
                        </span>
                      </div>

                      <p className="text-xs text-[#475569] leading-relaxed">
                        {isBiz
                          ? "Personalized plan & pause page prepared for "
                          : "Personalized retention & pause portal generated for "}
                        <strong className="text-[#0F172A]">
                          {activeCustomer?.company ?? "customer"}
                        </strong>
                        .
                      </p>

                      {/* URL Strip with Copy & External Open */}
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 flex items-center justify-between gap-2 min-w-0">
                        <code className="font-mono text-[11px] text-[#334155] truncate min-w-0">
                          /rescue/{activeOffer.token}
                        </code>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleCopyPortal()}
                            className="p-1.5 rounded text-[#64748B] hover:text-[#0F172A] hover:bg-white cursor-pointer"
                            title="Copy customer link"
                            aria-label="Copy customer link"
                          >
                            {copiedPortal ? (
                              <Check className="h-3.5 w-3.5 text-[#047857]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigate(`/rescue/${activeOffer.token}`)}
                            className="p-1.5 rounded text-[#64748B] hover:text-[#1D4ED8] hover:bg-white cursor-pointer"
                            title="Preview customer offer page"
                            aria-label="Preview customer offer page"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Primary Action CTA (Supports Dual-Approval Stage 1/2 -> 2/2) */}
                      {activeEvent.status === "awaiting_approval" ? (
                        <div className="space-y-2">
                          {activeApprovals.length > 0 && (
                            <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1.5 text-[11px] text-[#92400E] break-words">
                              {isBiz
                                ? `Needs Manager Approval: ${activeApprovals.length} of 2 sign-offs complete`
                                : `Dual-Approval: ${activeApprovals.length}/2 signed (${activeApprovals.map((a) => a.approver_id).join(", ")})`}
                            </div>
                          )}
                          {activeApprovals.length === 0 ? (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleApprove("ops-lead-1", "retention_ops")}
                              className="w-full rounded-lg bg-[#0F172A] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              {actionBusy
                                ? "Signing Approval..."
                                : isBiz
                                  ? "Approve Offer (Manager 1 of 2)"
                                  : "Approve (Ops Lead 1/2)"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleApprove("cfo-reviewer-2", "finance_controller")}
                              className="w-full rounded-lg bg-[#047857] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#065F46] disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              {actionBusy
                                ? "Finalizing..."
                                : isBiz
                                  ? "Final Sign-Off & Send (Manager 2 of 2)"
                                  : "Co-Sign & Deploy (Finance 2/2)"}
                            </button>
                          )}
                        </div>
                      ) : activeEvent.status === "recovered" ? (
                        <div className="flex items-center justify-between rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2 text-xs font-semibold text-[#059669]">
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="h-4 w-4" />
                            {isBiz ? "Customer Saved" : "Offer Accepted · MRR Saved"}
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigate(`/rescue/${activeOffer.token}`)}
                            className="underline text-[#047857] cursor-pointer"
                          >
                            Preview
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onNavigate(`/rescue/${activeOffer.token}`)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
                        >
                          {isBiz ? "Preview Customer Offer Page" : "Open Live Customer Portal"}
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {/* Quarantine Protection Card (when no offer because blocked) */}
                  {!activeOffer && activeEvent?.status === "quarantined" && (
                    <div className="rounded-xl border border-[#FECACA] border-l-[3px] border-l-[#DC2626] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2 min-w-0">
                      <div className="flex items-center gap-2 text-[#DC2626]">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span className="text-xs font-semibold uppercase tracking-wide">
                          {isBiz ? "No Discount Issued" : "Zero Offer Issued"}
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] leading-relaxed">
                        {isBiz
                          ? "This message tried to bypass your pricing rules and was stopped automatically. Zero discounts, credits, or customer links were created."
                          : "Prompt-injection payload was quarantined before reaching the Strategist or Executor. No discount, credit, or rescue URL was created."}
                      </p>
                    </div>
                  )}

                  {/* 3. Tamper-Proof Action Record / SHA-256 Chain Verification Card */}
                  <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
                        {isBiz ? "Tamper-Proof Action Record" : "SHA-256 Chain Verification"}
                      </h3>
                      {chainVerification && chainVerification.total_turns > 0 ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                            chainVerification.valid
                              ? "bg-[#ECFDF5] text-[#047857]"
                              : "bg-[#FEF2F2] text-[#DC2626]"
                          }`}
                        >
                          <ShieldCheck className="h-3 w-3" />
                          {chainVerification.valid
                            ? "Verified"
                            : isBiz
                              ? "Edit Detected"
                              : "Broken"}
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-[#64748B]">Pending</span>
                      )}
                    </div>

                    {isBiz && !showHashDetails ? (
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 text-xs text-[#475569] flex items-center justify-between gap-2">
                        <span className="min-w-0">
                          Every decision step is locked against silent edits.
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowHashDetails(true)}
                          className="text-[11px] font-medium text-[#1D4ED8] hover:underline shrink-0 cursor-pointer"
                        >
                          Show proof
                        </button>
                      </div>
                    ) : (
                      chainVerification && (
                        <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 flex items-center justify-between gap-2 min-w-0">
                          <code className="font-mono text-[11px] text-[#334155] truncate min-w-0">
                            {chainVerification.head_hash}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyHash()}
                            className="p-1.5 rounded text-[#64748B] hover:text-[#0F172A] hover:bg-white shrink-0 cursor-pointer"
                            title="Copy SHA-256 head hash"
                            aria-label="Copy SHA-256 head hash"
                          >
                            {copiedHash ? (
                              <Check className="h-3.5 w-3.5 text-[#047857]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      )
                    )}

                    {tamperSimulated && chainVerification && !chainVerification.valid && (
                      <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5 text-[11px] text-[#991B1B] leading-relaxed break-words">
                        {isBiz ? (
                          <>
                            Unauthorized edit caught immediately on step{" "}
                            <code className="font-mono font-semibold">
                              {chainVerification.broken_at_turn_id}
                            </code>
                            . Click <strong>Restore</strong> to reload the untouched record.
                          </>
                        ) : (
                          <>
                            1-byte mutation detected at{" "}
                            <code className="font-mono font-semibold">
                              {chainVerification.broken_at_turn_id}
                            </code>
                            . Click <strong>Restore</strong> to re-verify clean D1 ledger.
                          </>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                      <span className="font-mono text-[#64748B] tabular-nums">
                        {chainVerification
                          ? isBiz
                            ? `${chainVerification.verified_turns}/${chainVerification.total_turns} steps verified`
                            : `${chainVerification.verified_turns}/${chainVerification.total_turns} turns`
                          : "0 steps"}
                      </span>

                      <div className="flex items-center gap-2">
                        {activeTurns.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              void (tamperSimulated
                                ? handleVerifyChainNow()
                                : handleSimulateTamper())
                            }
                            className={`font-medium cursor-pointer ${
                              tamperSimulated
                                ? "text-[#047857] hover:underline"
                                : "text-[#B45309] hover:underline"
                            }`}
                          >
                            {tamperSimulated
                              ? "Restore"
                              : isBiz
                                ? "Test Edit Catch"
                                : "Test Tamper"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!activeEvent}
                          onClick={() => void handleExportAudit()}
                          className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline disabled:opacity-40 cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          {isBiz ? "Export Record" : "Signed Ed25519 JSON"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
            </div>
          )}

          {activeTab === "overview" && (
            <OverviewView
              dashboard={dashboard}
              viewMode={viewMode}
              onSelectEvent={(id) => {
                setSelectedEventId(id);
                setActiveTab("war-room");
              }}
              onNavigateTab={setActiveTab}
              onOpenNewRun={() => setSimulateOpen(true)}
            />
          )}

          {activeTab === "customers" && (
            <CustomersView
              defaultMode={mode}
              busy={actionBusy}
              onLaunchCustomerRetention={handleLaunchCustomerRetention}
            />
          )}

          {activeTab === "offers" && (
            <RescueOffersView
              onOpenPortal={(token) => onNavigate(`/rescue/${token}`)}
              onInspectEvent={(id) => {
                setSelectedEventId(id);
                setActiveTab("war-room");
              }}
            />
          )}

          {activeTab === "webhooks" && (
            <WebhooksView
              events={dashboard?.events ?? []}
              defaultMode={mode}
              viewMode={viewMode}
              busy={actionBusy}
              onTriggerRawWebhook={handleTriggerRawWebhook}
              onInspectEvent={(id) => {
                setSelectedEventId(id);
                setActiveTab("war-room");
              }}
            />
          )}

          {activeTab === "governance" && (
            <GovernanceView
              policy={policy}
              viewMode={viewMode}
              serverHasKey={dashboard?.server_has_gemini_key ?? false}
              defaultModel={dashboard?.default_model ?? "gemini-4-hydrogen"}
              byokConfig={byokConfig}
              saving={actionBusy}
              onSavePolicy={(patch) => handleSavePolicy(patch, false)}
              onOpenByok={() => setByokOpen(true)}
              onResetDemo={handleResetDemo}
            />
          )}
        </main>
      </div>

      {/* Drawers & Modals */}
      <SimulateDrawer
        open={simulateOpen}
        defaultMode={mode}
        busy={actionBusy}
        onClose={() => setSimulateOpen(false)}
        onTriggerScenario={handleTriggerScenario}
        onTriggerRawWebhook={handleTriggerRawWebhook}
      />

      <PolicyDrawer
        open={policyOpen}
        policy={policy}
        canResimulate={Boolean(activeEvent) && !isStreaming}
        saving={actionBusy}
        onClose={() => setPolicyOpen(false)}
        onSave={handleSavePolicy}
      />

      <ByokModal
        open={byokOpen}
        serverHasKey={dashboard?.server_has_gemini_key ?? false}
        defaultModel={dashboard?.default_model ?? "gemini-4-hydrogen"}
        onClose={() => setByokOpen(false)}
        onChanged={(cfg) => setByokConfigState(cfg)}
      />
    </div>
  );
}
