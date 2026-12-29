import { ArrowRight, CheckCircle2, Clock, RotateCcw } from "lucide-react";
import type { DashboardEventSummary } from "../../shared/types";
import type { UiViewMode } from "../lib/viewMode";

interface PendingApprovalsBannerProps {
  events: DashboardEventSummary[];
  busy: boolean;
  viewMode: UiViewMode;
  onSelectEvent: (eventId: string) => void;
  onQuickApprove: (eventId: string) => Promise<void>;
  onCounterResimulate: (eventId: string) => Promise<void>;
}

export function PendingApprovalsBanner({
  events,
  busy,
  viewMode,
  onSelectEvent,
  onQuickApprove,
  onCounterResimulate,
}: PendingApprovalsBannerProps) {
  const pending = events.filter((e) => e.status === "awaiting_approval");
  if (pending.length === 0) return null;

  const topItem = pending[0]!;
  const offerCost12m =
    topItem.rescue_offer?.offer_details.economics.estimated_concession_cost_12m ?? 0;
  const estNetMonthly = Math.max(0, Math.round(topItem.customer.mrr - offerCost12m / 12));

  return (
    <div className="px-4 pt-2 pb-0.5">
      <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <Clock className="h-4 w-4 text-[#D97706] shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#92400E]">
                  {viewMode === "business"
                    ? `Pending Manager Approval (${pending.length})`
                    : `ESCALATE_HUMAN Queue (${pending.length})`}
                </span>
                <span className="text-xs font-semibold text-[#0F172A] truncate">
                  {topItem.customer.company}
                </span>
                <span className="font-mono text-[11px] text-[#78350F] tabular-nums">
                  ${topItem.customer.mrr.toLocaleString()}/mo at risk · Offer cost $
                  {offerCost12m.toLocaleString()} · Est. net saved ${estNetMonthly.toLocaleString()}/mo
                </span>
              </div>
              <p className="text-[11.5px] text-[#92400E] break-words">
                {topItem.rescue_offer
                  ? `Suggested save: "${topItem.rescue_offer.offer_title}" - held for human sign-off before messaging ${topItem.customer.name}.`
                  : `Held for human sign-off before sending a retention offer to ${topItem.customer.name}.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onQuickApprove(topItem.id)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Approve
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onCounterResimulate(topItem.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#F59E0B] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Revise Offer
            </button>
            <button
              type="button"
              onClick={() => onSelectEvent(topItem.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E4E7EC] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#334155] hover:text-[#0F172A] cursor-pointer"
            >
              Review
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
