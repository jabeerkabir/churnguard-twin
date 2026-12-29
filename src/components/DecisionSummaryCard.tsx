import { CheckCircle2, ChevronDown, ChevronRight, Clock, ShieldAlert, Sparkles } from "lucide-react";
import { useState } from "react";
import type {
  ChurnEventRecord,
  CustomerRecord,
  PolicyConfig,
  RescueOfferRecord,
  SimulationTurnRecord,
} from "../../shared/types";
import type { UiViewMode } from "../lib/viewMode";

interface DecisionSummaryCardProps {
  event: ChurnEventRecord;
  customer: CustomerRecord;
  offer: RescueOfferRecord | null;
  turns: SimulationTurnRecord[];
  policy: PolicyConfig;
  viewMode: UiViewMode;
}

function buildPlainEnglishSummary(
  event: ChurnEventRecord,
  customer: CustomerRecord,
  offer: RescueOfferRecord | null,
  policy: PolicyConfig
): { headline: string; body: string; tone: "blocked" | "approval" | "saved" | "info" } {
  const isQuarantined =
    event.security_status === "quarantined" || event.status === "quarantined";
  const netSavedMonthly =
    event.twin_analysis?.selectedCandidate.expectedNetMrrSavedUsd ??
    (offer
      ? Math.max(
          0,
          Math.round(
            customer.mrr - offer.offer_details.economics.estimated_concession_cost_12m / 12
          )
        )
      : customer.mrr);
  const cost12m = offer?.offer_details.economics.estimated_concession_cost_12m ?? 0;

  if (isQuarantined) {
    return {
      tone: "blocked",
      headline: "Blocked automatically to protect your budget",
      body: `This incoming message tried to bypass your ${policy.max_discount_pct}% spending limit or manipulate the system. Customer details were hidden before AI review, and zero discounts or credits were issued.`,
    };
  }

  if (event.status === "awaiting_approval") {
    const offerText = offer
      ? `Safe suggestion: "${offer.offer_title}" (est. $${Math.round(netSavedMonthly).toLocaleString()}/mo net saved, $${cost12m.toLocaleString()} total 12-month cost).`
      : "Prepared a safe retention draft inside your spending limits for review.";
    const reasonText =
      customer.mrr >= policy.approval_mrr_threshold
        ? `${customer.company} ($${customer.mrr.toLocaleString()}/mo) is above your $${policy.approval_mrr_threshold.toLocaleString()}/mo manager-review threshold.`
        : cost12m > 450
          ? `The suggested offer cost ($${cost12m.toLocaleString()}) requires two manager sign-offs before going out.`
          : `Our automatic safety check paused this account for human sign-off before sending.`;
    return {
      tone: "approval",
      headline: "Held for manager review before sending",
      body: `${reasonText} ${offerText}`,
    };
  }

  if (event.status === "recovered") {
    return {
      tone: "saved",
      headline: `Customer saved - $${customer.mrr.toLocaleString()}/mo retained`,
      body: `${customer.name} at ${customer.company} accepted "${offer?.offer_title ?? "the retention offer"}", cutting cancel risk from ${event.initial_risk_score ?? 85}% to ${event.final_risk_score ?? 17}% (est. $${Math.round(netSavedMonthly).toLocaleString()}/mo net saved).`,
    };
  }

  if (event.status === "deployed") {
    return {
      tone: "saved",
      headline: "Safe offer sent within your spending limits",
      body: `"${offer?.offer_title ?? "Retention package"}" passed all company budget caps (max ${policy.max_discount_pct}% off / $${policy.max_credit_usd} credit) and lowered projected cancel risk from ${event.initial_risk_score ?? 85}% to ${event.final_risk_score ?? 20}% (est. $${Math.round(netSavedMonthly).toLocaleString()}/mo net saved).`,
    };
  }

  return {
    tone: "info",
    headline: `Ready to review ${customer.company} ($${customer.mrr.toLocaleString()}/mo)`,
    body: `Run a pre-flight check to test safe save options against your ${policy.max_discount_pct}% discount cap and $${policy.max_credit_usd} credit cap before messaging the customer.`,
  };
}

export function DecisionSummaryCard({
  event,
  customer,
  offer,
  turns,
  policy,
  viewMode,
}: DecisionSummaryCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const summary = buildPlainEnglishSummary(event, customer, offer, policy);

  const wrapperClass =
    summary.tone === "blocked"
      ? "border-[#FECACA] bg-[#FEF2F2]/70"
      : summary.tone === "approval"
        ? "border-[#FDE68A] bg-[#FFFBEB]/80"
        : summary.tone === "saved"
          ? "border-[#A7F3D0] bg-[#ECFDF5]/70"
          : "border-[#BFDBFE] bg-[#EFF6FF]/60";

  const icon =
    summary.tone === "blocked" ? (
      <ShieldAlert className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
    ) : summary.tone === "approval" ? (
      <Clock className="h-4 w-4 text-[#D97706] shrink-0 mt-0.5" />
    ) : summary.tone === "saved" ? (
      <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0 mt-0.5" />
    ) : (
      <Sparkles className="h-4 w-4 text-[#1D4ED8] shrink-0 mt-0.5" />
    );

  const owaspSet = Array.from(
    new Set(
      turns.flatMap((t) => [
        ...(t.owasp_tags ?? []),
        ...(t.policy_check?.owasp_tags ?? []),
      ])
    )
  );

  return (
    <div className={`rounded-xl border p-3.5 sm:p-4 space-y-2.5 ${wrapperClass}`}>
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          {icon}
          <div className="min-w-0 space-y-0.5">
            <div className="font-display text-[13.5px] font-semibold text-[#0F172A]">
              {summary.headline}
            </div>
            <p className="text-xs leading-relaxed text-[#334155] break-words">{summary.body}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDetailsOpen((o) => !o)}
          className="shrink-0 inline-flex items-center gap-1 rounded-md border border-[#E4E7EC] bg-white px-2 py-1 text-[11px] font-medium text-[#334155] hover:text-[#0F172A] cursor-pointer"
        >
          {detailsOpen || viewMode === "technical" ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
          <span className="hidden sm:inline">
            {detailsOpen ? "Hide proof" : "View security & audit details"}
          </span>
          <span className="sm:hidden">Proof</span>
        </button>
      </div>

      {(detailsOpen || viewMode === "technical") && (
        <div className="rounded-lg border border-[#E4E7EC] bg-white/95 p-2.5 text-[11px] font-mono text-[#334155] space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
            <div className="min-w-0 break-all">
              <span className="text-[#64748B]">Mandate: </span>
              {event.mandate_id ?? "mnd_sub_retention_default"}
            </div>
            <div className="min-w-0">
              <span className="text-[#64748B]">Twin Seed: </span>
              {event.twin_seed ?? "deterministic"} (
              {event.twin_analysis?.rolloutsPerCandidate ?? 500}x)
            </div>
            <div className="min-w-0">
              <span className="text-[#64748B]">Run Cost: </span>$
              {(event.total_cost_usd ?? 0).toFixed(5)} / ${(event.budget_usd ?? 0.05).toFixed(2)}
            </div>
          </div>
          {owaspSet.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-[#F1F5F9]">
              <span className="text-[#64748B] mr-1">OWASP Controls:</span>
              {owaspSet.map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-[#EFF6FF] border border-[#BFDBFE] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
