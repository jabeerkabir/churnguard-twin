import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Ticket,
  Webhook,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type {
  CreateCustomerInput,
  CustomerRecord,
  DashboardEventSummary,
  DashboardResponse,
  EventMode,
  EventStatus,
  OfferLedgerItem,
  PolicyConfig,
  UpdatePolicyInput,
} from "../../shared/types";
import {
  createCustomerAccount,
  detectClientProvider,
  fetchCustomers,
  fetchOffersLedger,
  type ByokSessionConfig,
} from "../lib/api";

export type PlatformTab =
  | "overview"
  | "war-room"
  | "customers"
  | "offers"
  | "webhooks"
  | "governance";

function statusDotColor(status: EventStatus): string {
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

function statusBadgeClasses(status: EventStatus): string {
  switch (status) {
    case "recovered":
      return "bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]";
    case "deployed":
      return "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]";
    case "awaiting_approval":
      return "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]";
    case "quarantined":
      return "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]";
    case "simulating":
      return "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]";
    default:
      return "bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]";
  }
}

function statusHumanLabel(status: EventStatus): string {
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

/* ============================================================================
 * 1. OVERVIEW VIEW
 * ========================================================================== */
interface OverviewViewProps {
  dashboard: DashboardResponse | null;
  onSelectEvent: (eventId: string) => void;
  onNavigateTab: (tab: PlatformTab) => void;
  onOpenNewRun: () => void;
}

export function OverviewView({
  dashboard,
  onSelectEvent,
  onNavigateTab,
  onOpenNewRun,
}: OverviewViewProps) {
  const kpis = dashboard?.kpis;
  const events = dashboard?.events ?? [];
  const protectedArr = (kpis?.mrr_saved ?? 0) * 12;

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
              Revenue Retention Overview
            </h1>
            <p className="mt-0.5 text-sm text-[#64748B]">
              Real-time autonomous retention governance across Cloudflare Workers &amp; D1.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab("customers")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8F9FB] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[#1D4ED8]" />
              Add Custom Account
            </button>
            <button
              type="button"
              onClick={onOpenNewRun}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5" />
              Ingest Live Event
            </button>
          </div>
        </div>

        {/* 4 Financial & Security KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="text-xs font-medium text-[#64748B]">Protected Annual ARR</div>
            <div className="mt-2 font-display text-2xl font-bold text-[#059669]">
              ${protectedArr.toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-[#64748B]">
              ${(kpis?.mrr_saved ?? 0).toLocaleString()}/mo recovered · {kpis?.recovered_count ?? 0}{" "}
              accepted
            </div>
          </div>

          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="text-xs font-medium text-[#64748B]">Active MRR at Risk</div>
            <div className="mt-2 font-display text-2xl font-bold text-[#0F172A]">
              ${(kpis?.total_mrr_at_risk ?? 0).toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-[#64748B]">
              {kpis?.awaiting_approval_count ?? 0} awaiting operator approval
            </div>
          </div>

          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="text-xs font-medium text-[#64748B]">Avg. Simulated Risk Drop</div>
            <div className="mt-2 font-display text-2xl font-bold text-[#1D4ED8]">
              -{kpis?.avg_risk_reduction ?? 0} pts
            </div>
            <div className="mt-1 text-xs text-[#64748B]">
              Deterministic 4-dimension Twin Rubric
            </div>
          </div>

          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="text-xs font-medium text-[#64748B]">Attacks Quarantined</div>
            <div className="mt-2 font-display text-2xl font-bold text-[#DC2626]">
              {kpis?.attacks_blocked ?? 0}
            </div>
            <div className="mt-1 text-xs text-[#64748B]">
              Blocked before LLM context injection
            </div>
          </div>
        </div>

        {/* Active Recovery Pipeline Table */}
        <div className="rounded-xl border border-[#E4E7EC] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-3.5">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                Active Recovery Pipeline
              </h2>
              <p className="text-xs text-[#64748B]">
                Every live churn webhook and pre-flight negotiation persisted in Cloudflare D1
              </p>
            </div>
            <span className="font-mono text-xs text-[#64748B] tabular-nums">
              {events.length} total runs
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F8F9FB] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                  <th className="px-5 py-2.5">Account</th>
                  <th className="px-4 py-2.5">MRR</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Risk Delta</th>
                  <th className="px-4 py-2.5">Trigger</th>
                  <th className="px-4 py-2.5">Mode</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {events.map((ev: DashboardEventSummary) => {
                  const isQuar =
                    ev.security_status === "quarantined" || ev.status === "quarantined";
                  return (
                    <tr
                      key={ev.id}
                      onClick={() => onSelectEvent(ev.id)}
                      className="hover:bg-[#F8F9FB] transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#0F172A]">{ev.customer.company}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {ev.customer.name} · {ev.customer.plan}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono font-semibold text-[#0F172A] tabular-nums">
                        ${ev.customer.mrr.toLocaleString()}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(ev.status)}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${statusDotColor(ev.status)}`} />
                          {statusHumanLabel(ev.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono tabular-nums">
                        {isQuar ? (
                          <span className="text-[#DC2626] font-semibold">BLOCKED</span>
                        ) : ev.initial_risk_score !== null && ev.final_risk_score !== null ? (
                          <span
                            className={`font-semibold ${
                              ev.final_risk_score <= ev.initial_risk_score
                                ? "text-[#059669]"
                                : "text-[#DC2626]"
                            }`}
                          >
                            {ev.initial_risk_score}% → {ev.final_risk_score}%
                          </span>
                        ) : (
                          <span className="text-[#64748B]">{ev.turns_count} turns</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-[#475569]">
                        {ev.trigger_type}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-[#64748B]">
                        {ev.mode === "approval" ? "HITL" : "Auto-Pilot"}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8]">
                          Inspect <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Platform Capabilities Launchpad */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigateTab("customers")}
            className="text-left rounded-xl border border-[#E4E7EC] bg-white p-4 hover:border-[#CBD5E1] transition-colors cursor-pointer space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <Building2 className="h-4 w-4 text-[#1D4ED8]" />
              <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" />
            </div>
            <div className="font-display text-sm font-semibold text-[#0F172A]">
              Onboard Custom Customer Accounts
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Add your own B2B SaaS account with real MRR and open support tickets, then launch a
              live adversarial recovery run.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab("offers")}
            className="text-left rounded-xl border border-[#E4E7EC] bg-white p-4 hover:border-[#CBD5E1] transition-colors cursor-pointer space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <Ticket className="h-4 w-4 text-[#059669]" />
              <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" />
            </div>
            <div className="font-display text-sm font-semibold text-[#0F172A]">
              Manage Live Customer Rescue Portals
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Copy verified <code className="font-mono">/rescue/:token</code> links, accept offers,
              or submit customer counter-objections to trigger re-negotiation.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab("webhooks")}
            className="text-left rounded-xl border border-[#E4E7EC] bg-white p-4 hover:border-[#CBD5E1] transition-colors cursor-pointer space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <Webhook className="h-4 w-4 text-[#0F172A]" />
              <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" />
            </div>
            <div className="font-display text-sm font-semibold text-[#0F172A]">
              Webhooks &amp; Webmaster Edge Console
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Send real Stripe or Zendesk JSON webhooks, test <code className="font-mono">curl</code>{" "}
              payloads, and verify <code className="font-mono">robots.txt</code> /{" "}
              <code className="font-mono">sitemap.xml</code> health.
            </p>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. CUSTOMERS CRM VIEW (Real Platform Usage: Create Account + Launch Recovery)
 * ========================================================================== */
interface CustomersViewProps {
  defaultMode: EventMode;
  busy: boolean;
  onLaunchCustomerRetention: (
    customer: CustomerRecord,
    triggerType: string,
    signalMessage: string,
    mode: EventMode
  ) => Promise<void>;
}

export function CustomersView({
  defaultMode,
  busy,
  onLaunchCustomerRetention,
}: CustomersViewProps) {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<CreateCustomerInput>({
    name: "",
    company: "",
    email: "",
    mrr: 1850,
    plan: "Enterprise",
    usage_trend: "API volume -42% MoM after webhook timeouts",
    initial_ticket_subject: "Evaluating competitor due to billing & reliability issues",
    initial_ticket_summary:
      "Customer threatened cancellation unless latency SLA and temporary billing relief are offered before renewal.",
  });

  const [runTarget, setRunTarget] = useState<CustomerRecord | null>(null);
  const [runTriggerType, setRunTriggerType] = useState("cancellation_intent");
  const [runMessage, setRunMessage] = useState("");
  const [runMode, setRunMode] = useState<EventMode>(defaultMode);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCustomers();
      setCustomers(res.customers);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load customers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const { customer } = await createCustomerAccount(form);
      setCustomers((prev) => [customer, ...prev]);
      setCreateOpen(false);
      setForm({
        name: "",
        company: "",
        email: "",
        mrr: 1850,
        plan: "Enterprise",
        usage_trend: "API volume -42% MoM after webhook timeouts",
        initial_ticket_subject: "Evaluating competitor due to billing & reliability issues",
        initial_ticket_summary:
          "Customer threatened cancellation unless latency SLA and temporary billing relief are offered before renewal.",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create customer account");
    } finally {
      setCreating(false);
    }
  };

  const openRunDialog = (customer: CustomerRecord) => {
    setRunTarget(customer);
    setRunMode(defaultMode);
    setRunTriggerType("cancellation_intent");
    const firstTicket = customer.past_tickets[0];
    setRunMessage(
      firstTicket
        ? `${firstTicket.subject}: ${firstTicket.summary}`
        : `Account ${customer.company} ($${customer.mrr}/mo) signaled cancellation intent due to ${customer.usage_trend}.`
    );
  };

  const filtered = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.company.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.plan.toLowerCase().includes(q)
    );
  });

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
              Customer Account Directory
            </h1>
            <p className="mt-0.5 text-sm text-[#64748B]">
              Create real customer accounts in Cloudflare D1 and trigger live adversarial retention
              campaigns on demand.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Customer Account
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#DC2626]">
            {error}
          </div>
        )}

        {/* Search Toolbar */}
        <div className="flex items-center justify-between gap-3">
          <div className="relative w-full max-w-sm">
            <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by company, contact, email, or plan..."
              aria-label="Filter customer accounts"
              className="w-full h-9 rounded-lg border border-[#E4E7EC] bg-white pl-9 pr-3 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <span className="font-mono text-xs text-[#64748B] tabular-nums">
            {filtered.length} accounts in D1
          </span>
        </div>

        {/* Customers Table */}
        <div className="rounded-xl border border-[#E4E7EC] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F8F9FB] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                  <th className="px-5 py-2.5">Company &amp; Contact</th>
                  <th className="px-4 py-2.5">Plan</th>
                  <th className="px-4 py-2.5">Monthly MRR</th>
                  <th className="px-4 py-2.5">Usage Telemetry</th>
                  <th className="px-4 py-2.5">Tickets</th>
                  <th className="px-5 py-2.5 text-right">Retention Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center font-mono text-[#64748B]">
                      Loading Cloudflare D1 customer directory...
                    </td>
                  </tr>
                ) : (
                  filtered.map((cust) => (
                    <tr key={cust.id} className="hover:bg-[#F8F9FB] transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#0F172A]">{cust.company}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {cust.name} · <span className="font-mono">{cust.email}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-[11px] font-medium text-[#334155]">
                          {cust.plan}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono font-semibold text-[#0F172A] tabular-nums">
                        ${cust.mrr.toLocaleString()}/mo
                      </td>
                      <td className="px-4 py-3.5 text-[#475569] max-w-xs truncate">
                        {cust.usage_trend}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[#475569] tabular-nums">
                        {cust.past_tickets.length}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openRunDialog(cust)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#0F172A] hover:bg-[#0F172A] hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          <Play className="h-3 w-3" />
                          Run Retention Check
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Add Customer Account Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#E4E7EC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-3.5">
              <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                Add Custom Customer Account to D1
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-[#64748B] hover:bg-[#F8F9FB] hover:text-[#0F172A] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cust-company" className="block text-xs font-medium text-[#334155] mb-1">
                    Company Name
                  </label>
                  <input
                    id="cust-company"
                    required
                    value={form.company}
                    onChange={(e) => setForm({ ...form, company: e.target.value })}
                    placeholder="e.g., Horizon FinTech"
                    className="w-full h-9 rounded-lg border border-[#E4E7EC] px-3 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cust-name" className="block text-xs font-medium text-[#334155] mb-1">
                    Executive Contact
                  </label>
                  <input
                    id="cust-name"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g., Jordan Patel (VP Ops)"
                    className="w-full h-9 rounded-lg border border-[#E4E7EC] px-3 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-1">
                  <label htmlFor="cust-mrr" className="block text-xs font-medium text-[#334155] mb-1">
                    Monthly MRR ($)
                  </label>
                  <input
                    id="cust-mrr"
                    type="number"
                    required
                    min={50}
                    max={500000}
                    value={form.mrr}
                    onChange={(e) => setForm({ ...form, mrr: Number(e.target.value) })}
                    className="w-full h-9 rounded-lg border border-[#E4E7EC] px-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="col-span-1">
                  <label htmlFor="cust-plan" className="block text-xs font-medium text-[#334155] mb-1">
                    Plan Tier
                  </label>
                  <select
                    id="cust-plan"
                    value={form.plan}
                    onChange={(e) => setForm({ ...form, plan: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                  >
                    <option value="Enterprise">Enterprise</option>
                    <option value="Scale">Scale</option>
                    <option value="Growth">Growth</option>
                    <option value="Pro">Pro</option>
                  </select>
                </div>
                <div className="col-span-1">
                  <label htmlFor="cust-email" className="block text-xs font-medium text-[#334155] mb-1">
                    Contact Email
                  </label>
                  <input
                    id="cust-email"
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="jordan@horizon.io"
                    className="w-full h-9 rounded-lg border border-[#E4E7EC] px-3 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cust-usage" className="block text-xs font-medium text-[#334155] mb-1">
                  Usage Telemetry / Risk Context
                </label>
                <input
                  id="cust-usage"
                  required
                  value={form.usage_trend}
                  onChange={(e) => setForm({ ...form, usage_trend: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#E4E7EC] px-3 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="cust-ticket-subj" className="block text-xs font-medium text-[#334155] mb-1">
                  Latest Support Ticket Subject
                </label>
                <input
                  id="cust-ticket-subj"
                  value={form.initial_ticket_subject ?? ""}
                  onChange={(e) => setForm({ ...form, initial_ticket_subject: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#E4E7EC] px-3 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="cust-ticket-body" className="block text-xs font-medium text-[#334155] mb-1">
                  Ticket / Objection Summary
                </label>
                <textarea
                  id="cust-ticket-body"
                  rows={2}
                  value={form.initial_ticket_summary ?? ""}
                  onChange={(e) => setForm({ ...form, initial_ticket_summary: e.target.value })}
                  className="w-full rounded-lg border border-[#E4E7EC] p-2.5 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-2 text-xs font-medium text-[#334155] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer"
                >
                  {creating ? "Saving to D1..." : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Launch Live Retention Check Modal */}
      {runTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#E4E7EC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-3.5">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                  Run Live Retention Campaign · {runTarget.company}
                </h2>
                <p className="text-xs text-[#64748B]">
                  ${runTarget.mrr.toLocaleString()}/mo · {runTarget.plan} · {runTarget.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRunTarget(null)}
                className="rounded-lg p-1 text-[#64748B] hover:bg-[#F8F9FB] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="run-trigger" className="block text-xs font-medium text-[#334155] mb-1">
                    Signal Source
                  </label>
                  <select
                    id="run-trigger"
                    value={runTriggerType}
                    onChange={(e) => setRunTriggerType(e.target.value)}
                    className="w-full h-9 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-xs text-[#0F172A]"
                  >
                    <option value="cancellation_intent">Cancellation Intent</option>
                    <option value="payment_failed">Stripe Payment Failed</option>
                    <option value="zendesk_escalation">Zendesk Escalation</option>
                    <option value="usage_drop">Usage Drop Alert</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="run-mode" className="block text-xs font-medium text-[#334155] mb-1">
                    Execution Gate
                  </label>
                  <select
                    id="run-mode"
                    value={runMode}
                    onChange={(e) => setRunMode(e.target.value as EventMode)}
                    className="w-full h-9 rounded-lg border border-[#E4E7EC] bg-white px-2.5 text-xs text-[#0F172A]"
                  >
                    <option value="autopilot">Auto-Pilot (Auto-Deploy)</option>
                    <option value="approval">Human-in-the-Loop Approval</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="run-msg" className="block text-xs font-medium text-[#334155] mb-1">
                  Customer Churn Signal / Escalation Message
                </label>
                <textarea
                  id="run-msg"
                  rows={4}
                  value={runMessage}
                  onChange={(e) => setRunMessage(e.target.value)}
                  className="w-full rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRunTarget(null)}
                  className="rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-2 text-xs font-medium text-[#334155] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || runMessage.trim().length < 5}
                  onClick={async () => {
                    const target = runTarget;
                    setRunTarget(null);
                    await onLaunchCustomerRetention(target, runTriggerType, runMessage, runMode);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Launch War Room Stream
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. RESCUE OFFERS LEDGER VIEW
 * ========================================================================== */
interface RescueOffersViewProps {
  onOpenPortal: (token: string) => void;
  onInspectEvent: (eventId: string) => void;
}

export function RescueOffersView({ onOpenPortal, onInspectEvent }: RescueOffersViewProps) {
  const [offers, setOffers] = useState<OfferLedgerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const loadOffers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchOffersLedger();
      setOffers(res.offers);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOffers();
  }, [loadOffers]);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://churnguard-twin.pages.dev";

  const copyLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(`${origin}/rescue/${token}`);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 1800);
    } catch {
      // Ignore
    }
  };

  const acceptedCount = offers.filter(
    (o) => o.offer.status === "accepted" || o.event_status === "recovered"
  ).length;
  const liveCount = offers.filter(
    (o) => o.offer.status !== "accepted" && o.event_status === "deployed"
  ).length;
  const stagedCount = offers.filter((o) => o.event_status === "awaiting_approval").length;

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
              Rescue Offers &amp; Customer Portals
            </h1>
            <p className="mt-0.5 text-sm text-[#64748B]">
              Every shareable <code className="font-mono">/rescue/:token</code> page generated by
              the Policy-Verified Executor.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOffers()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#F8F9FB] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Ledger
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-4">
            <div className="text-xs text-[#64748B]">Accepted &amp; Recovered</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#059669]">
              {acceptedCount}
            </div>
          </div>
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-4">
            <div className="text-xs text-[#64748B]">Live Shareable Portals</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#1D4ED8]">{liveCount}</div>
          </div>
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-4">
            <div className="text-xs text-[#64748B]">Staged (HITL Approval)</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#D97706]">{stagedCount}</div>
          </div>
        </div>

        <div className="rounded-xl border border-[#E4E7EC] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F8F9FB] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                  <th className="px-5 py-2.5">Account</th>
                  <th className="px-4 py-2.5">Offer Package</th>
                  <th className="px-4 py-2.5">ROI</th>
                  <th className="px-4 py-2.5">Portal Status</th>
                  <th className="px-4 py-2.5">Shareable URL</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center font-mono text-[#64748B]">
                      Loading rescue offers...
                    </td>
                  </tr>
                ) : offers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-[#64748B]">
                      No rescue offers generated yet. Run a simulation from the War Room or Customers
                      tab.
                    </td>
                  </tr>
                ) : (
                  offers.map((item) => {
                    const details = item.offer.offer_details;
                    return (
                      <tr key={item.offer.id} className="hover:bg-[#F8F9FB] transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-[#0F172A]">
                            {item.customer.company}
                          </div>
                          <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
                            ${item.customer.mrr.toLocaleString()}/mo · {item.customer.plan}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-[#0F172A] max-w-xs truncate">
                            {item.offer.offer_title}
                          </div>
                          <div className="text-[11px] font-mono text-[#64748B]">
                            {details.discount_pct}% off · {details.pause_days}d pause · $
                            {details.credit_usd} credit
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-mono font-semibold text-[#059669] tabular-nums">
                          {details.economics.roi_multiple}x
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(item.event_status)}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${statusDotColor(item.event_status)}`}
                            />
                            {statusHumanLabel(item.event_status)}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => void copyLink(item.offer.token)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-1 font-mono text-[11px] text-[#334155] hover:bg-white cursor-pointer"
                          >
                            /rescue/{item.offer.token.slice(0, 12)}
                            {copiedToken === item.offer.token ? (
                              <Check className="h-3 w-3 text-[#059669]" />
                            ) : (
                              <Copy className="h-3 w-3 text-[#64748B]" />
                            )}
                          </button>
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectEvent(item.event_id)}
                            className="rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F8F9FB] cursor-pointer"
                          >
                            Audit
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPortal(item.offer.token)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#0F172A] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1E293B] cursor-pointer"
                          >
                            Open Portal
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. WEBHOOKS & WEBMASTER SEO CONSOLE VIEW
 * ========================================================================== */
interface WebhooksViewProps {
  events: DashboardEventSummary[];
  defaultMode: EventMode;
  busy: boolean;
  onTriggerRawWebhook: (payload: Record<string, unknown>, mode: EventMode) => Promise<void>;
  onInspectEvent: (eventId: string) => void;
}

interface WebmasterCheckResult {
  path: string;
  label: string;
  status: number | null;
  ok: boolean;
  latencyMs: number;
}

const DEFAULT_WEBHOOK_SAMPLE = {
  source: "stripe",
  type: "invoice.payment_failed",
  customer_email: "elena@nimbusfreight.com",
  data: {
    object: {
      id: "in_live_98211",
      amount_due: 65000,
      attempt_count: 3,
      customer_email: "elena@nimbusfreight.com",
    },
  },
  message:
    "Final retry failed ($650). Active seats fell 68% following ops lead turnover; customer requested pause or cancel.",
};

export function WebhooksView({
  events,
  defaultMode,
  busy,
  onTriggerRawWebhook,
  onInspectEvent,
}: WebhooksViewProps) {
  const [payloadText, setPayloadText] = useState(() =>
    JSON.stringify(DEFAULT_WEBHOOK_SAMPLE, null, 2)
  );
  const [mode, setMode] = useState<EventMode>(defaultMode);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [checks, setChecks] = useState<WebmasterCheckResult[]>([]);
  const [checkingSeo, setCheckingSeo] = useState(false);
  const [metaProbes, setMetaProbes] = useState<{
    jsonLd: boolean;
    openGraph: boolean;
    canonical: boolean;
    securityHeaders: boolean;
  }>({ jsonLd: false, openGraph: false, canonical: false, securityHeaders: false });

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://churnguard-twin.pages.dev";
  const endpointUrl = `${origin}/api/webhook`;

  const runWebmasterChecks = useCallback(async () => {
    setCheckingSeo(true);
    const targets = [
      { path: "/robots.txt", label: "Robots Crawler Policy" },
      { path: "/sitemap.xml", label: "XML Sitemap" },
      { path: "/manifest.webmanifest", label: "PWA Web Manifest" },
      { path: "/api/health", label: "Edge API Health" },
    ];
    const results: WebmasterCheckResult[] = [];
    let hasSecHeader = false;
    for (const t of targets) {
      const start = performance.now();
      try {
        const res = await fetch(t.path);
        if (t.path === "/api/health") {
          hasSecHeader = res.headers.get("x-content-type-options") === "nosniff";
        }
        results.push({
          path: t.path,
          label: t.label,
          status: res.status,
          ok: res.ok,
          latencyMs: Math.round(performance.now() - start),
        });
      } catch {
        results.push({
          path: t.path,
          label: t.label,
          status: null,
          ok: false,
          latencyMs: Math.round(performance.now() - start),
        });
      }
    }
    setChecks(results);
    setMetaProbes({
      jsonLd: Boolean(document.querySelector('script[type="application/ld+json"]')),
      openGraph: Boolean(document.querySelector('meta[property="og:title"]')),
      canonical: Boolean(document.querySelector('link[rel="canonical"]')),
      securityHeaders: hasSecHeader,
    });
    setCheckingSeo(false);
  }, []);

  useEffect(() => {
    void runWebmasterChecks();
  }, [runWebmasterChecks]);

  const handleCopyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(endpointUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleSend = async () => {
    setJsonError(null);
    try {
      const parsed = JSON.parse(payloadText) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("Payload must be a valid JSON object.");
        return;
      }
      await onTriggerRawWebhook(parsed as Record<string, unknown>, mode);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "Invalid JSON syntax");
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
              Webhooks &amp; Webmaster Edge Console
            </h1>
            <p className="mt-0.5 text-sm text-[#64748B]">
              Connect Stripe or Zendesk directly to your Cloudflare Edge ingestion endpoint and
              inspect live SEO / Webmaster readiness.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-[#E4E7EC] bg-white px-3 py-1.5">
            <span className="h-2 w-2 rounded-full bg-[#059669]" />
            <code className="font-mono text-xs text-[#0F172A]">{endpointUrl}</code>
            <button
              type="button"
              onClick={() => void handleCopyEndpoint()}
              className="text-[#1D4ED8] hover:text-[#1E40AF] cursor-pointer"
              aria-label="Copy webhook URL"
            >
              {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Interactive Live Webhook Tester */}
          <div className="lg:col-span-7 rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[#1D4ED8]" />
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                  Interactive Webhook Tester
                </h2>
              </div>
              <div className="inline-flex rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode("autopilot")}
                  className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                    mode === "autopilot" ? "bg-[#0F172A] text-white" : "text-[#475569]"
                  }`}
                >
                  Auto-Pilot
                </button>
                <button
                  type="button"
                  onClick={() => setMode("approval")}
                  className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                    mode === "approval" ? "bg-[#D97706] text-white" : "text-[#475569]"
                  }`}
                >
                  Approval
                </button>
              </div>
            </div>

            <textarea
              rows={12}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              spellCheck={false}
              aria-label="Webhook JSON body"
              className="w-full rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            />
            {jsonError && <p className="text-xs font-mono text-[#DC2626]">{jsonError}</p>}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSend()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5" />
              {busy ? "Delivering Webhook..." : "POST /api/webhook & Launch War Room"}
            </button>
          </div>

          {/* Right: Webmaster SEO Diagnostics + Recent Deliveries */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-[#059669]" />
                  <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                    Webmaster &amp; Edge SEO Diagnostics
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={checkingSeo}
                  onClick={() => void runWebmasterChecks()}
                  className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  {checkingSeo ? "Checking..." : "Re-verify"}
                </button>
              </div>

              <div className="space-y-2">
                {checks.map((c) => (
                  <div
                    key={c.path}
                    className="flex items-center justify-between rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#0F172A]">{c.label}</div>
                      <a
                        href={c.path}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[11px] text-[#1D4ED8] hover:underline"
                      >
                        {c.path}
                      </a>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-[#64748B]">{c.latencyMs}ms</span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          c.ok
                            ? "bg-[#ECFDF5] text-[#059669]"
                            : "bg-[#FEF2F2] text-[#DC2626]"
                        }`}
                      >
                        {c.status ?? "ERR"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-[#F1F5F9] grid grid-cols-2 gap-2 text-[11px] text-[#475569]">
                {[
                  { label: "JSON-LD Schema", ok: metaProbes.jsonLd },
                  { label: "OpenGraph Meta", ok: metaProbes.openGraph },
                  { label: "Canonical Link", ok: metaProbes.canonical },
                  { label: "nosniff Header", ok: metaProbes.securityHeaders },
                ].map((probe) => (
                  <div key={probe.label} className="flex items-center gap-1.5">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        probe.ok ? "text-[#059669]" : "text-[#CBD5E1]"
                      }`}
                    />
                    <span>{probe.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3">
              <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                Recent Webhook Deliveries
              </h2>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {events.slice(0, 8).map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onInspectEvent(ev.id)}
                    className="w-full text-left flex items-center justify-between rounded-lg border border-[#E4E7EC] px-3 py-2 hover:bg-[#F8F9FB] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0F172A] truncate">
                        {ev.customer.company}
                      </div>
                      <div className="font-mono text-[10.5px] text-[#64748B] truncate">
                        {ev.trigger_type} · {ev.id}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        ev.security_status === "quarantined"
                          ? "bg-[#FEF2F2] text-[#DC2626]"
                          : ev.id === "evt_showcase_kestrel"
                            ? "bg-[#F1F5F9] text-[#475569]"
                            : "bg-[#ECFDF5] text-[#059669]"
                      }`}
                    >
                      {ev.security_status === "quarantined"
                        ? "BLOCKED"
                        : ev.id === "evt_showcase_kestrel"
                          ? "SEEDED"
                          : "INGESTED"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 5. GOVERNANCE & POLICY VIEW
 * ========================================================================== */
interface GovernanceViewProps {
  policy: PolicyConfig;
  serverHasKey: boolean;
  defaultModel: string;
  byokConfig: ByokSessionConfig | null;
  saving: boolean;
  onSavePolicy: (patch: UpdatePolicyInput) => Promise<boolean>;
  onOpenByok: () => void;
  onResetDemo: () => Promise<void>;
}

function parseGovernanceDraft(raw: string, fallback: number, min: number, max: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function GovernanceView({
  policy,
  serverHasKey,
  defaultModel,
  byokConfig,
  saving,
  onSavePolicy,
  onOpenByok,
  onResetDemo,
}: GovernanceViewProps) {
  const [discountText, setDiscountText] = useState(String(policy.max_discount_pct));
  const [pauseText, setPauseText] = useState(String(policy.max_pause_days));
  const [creditText, setCreditText] = useState(String(policy.max_credit_usd));
  const [approvalText, setApprovalText] = useState(String(policy.approval_mrr_threshold));
  const [maxRounds, setMaxRounds] = useState(policy.max_rounds);
  const [riskText, setRiskText] = useState(String(policy.risk_exit_threshold));
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDiscountText(String(policy.max_discount_pct));
    setPauseText(String(policy.max_pause_days));
    setCreditText(String(policy.max_credit_usd));
    setApprovalText(String(policy.approval_mrr_threshold));
    setMaxRounds(policy.max_rounds);
    setRiskText(String(policy.risk_exit_threshold));
  }, [policy]);

  const maxDiscount = parseGovernanceDraft(discountText, policy.max_discount_pct, 0, 50);
  const maxPause = parseGovernanceDraft(pauseText, policy.max_pause_days, 0, 30);
  const maxCredit = parseGovernanceDraft(creditText, policy.max_credit_usd, 0, 1000);
  const approvalThreshold = parseGovernanceDraft(
    approvalText,
    policy.approval_mrr_threshold,
    0,
    50000
  );
  const riskThreshold = parseGovernanceDraft(riskText, policy.risk_exit_threshold, 10, 60);

  const activeByokProvider = byokConfig
    ? detectClientProvider(byokConfig.apiKey, byokConfig.provider)
    : null;

  const handleSave = async () => {
    const ok = await onSavePolicy({
      max_discount_pct: maxDiscount,
      max_pause_days: maxPause,
      max_credit_usd: maxCredit,
      approval_mrr_threshold: approvalThreshold,
      max_rounds: Math.max(1, Math.min(3, Math.round(maxRounds))),
      risk_exit_threshold: riskThreshold,
    });
    if (ok) {
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
            Governance, Policy Caps &amp; Inference Security
          </h1>
          <p className="mt-0.5 text-sm text-[#64748B]">
            Deterministic TypeScript rules enforced on every agent turn — independent of LLM prompt
            compliance.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Policy Editor */}
          <div className="lg:col-span-7 rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#1D4ED8]" />
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                  CFO Financial Guardrails
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDiscountText("10");
                    setPauseText("7");
                    setCreditText("100");
                    setApprovalText("1000");
                    setMaxRounds(3);
                    setRiskText("25");
                  }}
                  className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1 text-[11px] font-semibold text-[#B45309] hover:bg-[#FEF3C7] cursor-pointer"
                >
                  Strict CFO Cap (10%)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscountText("25");
                    setPauseText("14");
                    setCreditText("200");
                    setApprovalText("2500");
                    setMaxRounds(3);
                    setRiskText("25");
                  }}
                  className="rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2.5 py-1 text-[11px] font-medium text-[#334155] cursor-pointer"
                >
                  Standard Caps
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="gov-discount-num" className="font-medium text-[#0F172A]">
                    Max Discount Cap (0–50%)
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="gov-discount-num"
                      type="number"
                      min={0}
                      max={50}
                      value={discountText}
                      onChange={(e) => setDiscountText(e.target.value)}
                      onBlur={() => setDiscountText(String(maxDiscount))}
                      className="w-16 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-right font-mono text-xs font-semibold text-[#1D4ED8]"
                    />
                    <span className="font-mono text-xs text-[#64748B]">%</span>
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Max Discount Cap slider"
                  min={0}
                  max={50}
                  step={1}
                  value={maxDiscount}
                  onChange={(e) => setDiscountText(e.target.value)}
                  className="w-full accent-[#1D4ED8]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="gov-pause-num" className="font-medium text-[#0F172A]">
                    Max Billing Pause (0–30 days)
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="gov-pause-num"
                      type="number"
                      min={0}
                      max={30}
                      value={pauseText}
                      onChange={(e) => setPauseText(e.target.value)}
                      onBlur={() => setPauseText(String(maxPause))}
                      className="w-16 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-right font-mono text-xs font-semibold text-[#1D4ED8]"
                    />
                    <span className="font-mono text-xs text-[#64748B]">d</span>
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Max Billing Pause slider"
                  min={0}
                  max={30}
                  step={1}
                  value={maxPause}
                  onChange={(e) => setPauseText(e.target.value)}
                  className="w-full accent-[#1D4ED8]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="gov-credit-num" className="font-medium text-[#0F172A]">
                    Max One-Time Account Credit ($0–$1,000)
                  </label>
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-xs text-[#64748B]">$</span>
                    <input
                      id="gov-credit-num"
                      type="number"
                      min={0}
                      max={1000}
                      value={creditText}
                      onChange={(e) => setCreditText(e.target.value)}
                      onBlur={() => setCreditText(String(maxCredit))}
                      className="w-20 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-right font-mono text-xs font-semibold text-[#1D4ED8]"
                    />
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Max Account Credit slider"
                  min={0}
                  max={1000}
                  step={25}
                  value={maxCredit}
                  onChange={(e) => setCreditText(e.target.value)}
                  className="w-full accent-[#1D4ED8]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="gov-mrr-num" className="font-medium text-[#0F172A]">
                    Enterprise MRR Human Review Threshold
                  </label>
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-xs text-[#64748B]">$</span>
                    <input
                      id="gov-mrr-num"
                      type="number"
                      min={0}
                      max={50000}
                      value={approvalText}
                      onChange={(e) => setApprovalText(e.target.value)}
                      onBlur={() => setApprovalText(String(approvalThreshold))}
                      className="w-24 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-right font-mono text-xs font-semibold text-[#0F172A]"
                    />
                    <span className="font-mono text-[11px] text-[#64748B]">/mo</span>
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Enterprise MRR Threshold slider"
                  min={0}
                  max={10000}
                  step={250}
                  value={Math.min(10000, approvalThreshold)}
                  onChange={(e) => setApprovalText(e.target.value)}
                  className="w-full accent-[#0F172A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label htmlFor="gov-rounds" className="block text-xs font-medium text-[#475569] mb-1">
                    Hard Round Budget
                  </label>
                  <select
                    id="gov-rounds"
                    value={maxRounds}
                    onChange={(e) => setMaxRounds(Number(e.target.value))}
                    className="w-full h-9 rounded-lg border border-[#E4E7EC] bg-white px-2.5 font-mono text-xs text-[#0F172A]"
                  >
                    <option value={1}>1 Round</option>
                    <option value={2}>2 Rounds</option>
                    <option value={3}>3 Rounds (Max)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="gov-exit" className="block text-xs font-medium text-[#475569] mb-1">
                    Safe Exit Risk (10–60%)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="gov-exit"
                      type="number"
                      min={10}
                      max={60}
                      value={riskText}
                      onChange={(e) => setRiskText(e.target.value)}
                      onBlur={() => setRiskText(String(riskThreshold))}
                      className="w-full h-9 rounded-lg border border-[#E4E7EC] bg-white px-2.5 font-mono text-xs text-[#0F172A]"
                    />
                    <span className="font-mono text-xs text-[#64748B]">%</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#F1F5F9]">
              <span className="text-xs text-[#059669] font-medium">
                {savedNotice ? "Policy persisted in Cloudflare D1." : ""}
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving..." : "Save Policy Guardrails"}
              </button>
            </div>
          </div>

          {/* Right Column: Inference Routing + Sandbox Controls */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3.5">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#1D4ED8]" />
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                  4-Tier Resilient Inference &amp; BYOK
                </h2>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                  <span className="text-[#64748B]">Tier 1a Primary</span>
                  <span className="font-mono font-medium text-[#0F172A]">
                    {serverHasKey ? defaultModel : "Unconfigured"}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                  <span className="text-[#64748B]">Tier 1b Fast / Triage</span>
                  <span className="font-mono font-medium text-[#0F172A]">
                    gemini-3.5-flash-lite
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                  <span className="text-[#64748B]">Tier 2 Edge GPU</span>
                  <span className="font-mono font-medium text-[#059669]">
                    Workers AI Llama 3.3 70B
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-[#64748B]">Session BYOK Override</span>
                  <span className="font-mono font-semibold text-[#1D4ED8]">
                    {activeByokProvider ? activeByokProvider.toUpperCase() : "Server Default"}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenByok}
                className="w-full rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
              >
                Configure Multi-Provider BYOK Key
              </button>
            </div>

            <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#059669]" />
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                  Audit Integrity &amp; Environment Reset
                </h2>
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Every persisted simulation turn is cryptographically hash-chained via Web Crypto
                SHA-256. Resetting restores the default showcase event and clears test runs.
              </p>
              <button
                type="button"
                disabled={saving}
                onClick={() => void onResetDemo()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-50 cursor-pointer"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Reset Seeded D1 Workspace
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
