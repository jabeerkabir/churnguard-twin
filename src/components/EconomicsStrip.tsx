import type { ExecutiveEconomicsKPIs } from "../../shared/v3Types";
import type { UiViewMode } from "../lib/viewMode";

interface EconomicsStripProps {
  economics?: ExecutiveEconomicsKPIs;
  fallbackAtRiskMrr: number;
  fallbackMrrSaved: number;
  viewMode: UiViewMode;
}

export function EconomicsStrip({
  economics,
  fallbackAtRiskMrr,
  fallbackMrrSaved,
  viewMode,
}: EconomicsStripProps) {
  const atRisk = economics?.at_risk_mrr_usd ?? fallbackAtRiskMrr;
  const concessionCost = economics?.concession_cost_usd ?? 0;
  const netMrrSaved = economics?.net_mrr_saved_usd ?? fallbackMrrSaved;
  const avgPayback = economics?.avg_payback_months ?? 0;
  const avgCostPerRun = economics?.avg_cost_per_run_usd ?? 0;
  const budgetPerRun = economics?.budget_per_run_usd ?? 0.05;
  const unapprovedLeaks = economics?.unapproved_leaks ?? 0;

  const isBiz = viewMode === "business";

  const cards = [
    {
      label: isBiz ? "At-Risk Revenue / mo" : "At-Risk MRR",
      value: `$${atRisk.toLocaleString()}`,
      tone: "text-[#0F172A]",
    },
    {
      label: isBiz ? "Offer Cost (12m)" : "Concession Cost",
      value: `$${concessionCost.toLocaleString()}`,
      tone: "text-[#B45309]",
    },
    {
      label: isBiz ? "Net Saved / mo" : "Net MRR Saved",
      value: `$${netMrrSaved.toLocaleString()}`,
      tone: "text-[#047857]",
    },
    {
      label: isBiz ? "Avg Payback" : "Avg Payback",
      value: avgPayback > 0 ? `${avgPayback} mo` : "0.0 mo",
      tone: "text-[#1D4ED8]",
    },
    {
      label: isBiz ? "AI Cost Guardrail" : "Budget / Run",
      value: `$${avgCostPerRun.toFixed(4)} / $${budgetPerRun.toFixed(2)}`,
      tone: "text-[#334155]",
    },
    {
      label: isBiz ? "Unapproved Discounts" : "Unapproved Leaks",
      value: String(unapprovedLeaks),
      tone: unapprovedLeaks === 0 ? "text-[#047857]" : "text-[#DC2626]",
    },
  ];

  return (
    <div
      aria-label="Executive Economics Strip"
      className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 px-3 sm:px-4 pt-3 pb-1 tabular-nums"
    >
      {cards.map((card) => (
        <div
          key={card.label}
          className="min-w-0 rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="text-[10.5px] font-medium uppercase tracking-wide text-[#64748B] truncate">
            {card.label}
          </div>
          <div className={`mt-0.5 font-display text-[13.5px] sm:text-[14px] font-bold truncate ${card.tone}`}>
            {card.value}
          </div>
        </div>
      ))}
    </div>
  );
}
