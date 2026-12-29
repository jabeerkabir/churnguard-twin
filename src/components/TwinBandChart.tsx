import type { CounterfactualTwinResult } from "../../shared/v3Types";
import type { UiViewMode } from "../lib/viewMode";

interface TwinBandChartProps {
  analysis: CounterfactualTwinResult | null | undefined;
  viewMode: UiViewMode;
}

export function TwinBandChart({ analysis, viewMode }: TwinBandChartProps) {
  if (!analysis || analysis.candidates.length === 0) return null;

  const isBiz = viewMode === "business";
  const allVals = analysis.candidates.flatMap((c) => [
    c.p10NetValueUsd,
    c.p50NetValueUsd,
    c.p90NetValueUsd,
  ]);
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(100, ...allVals);
  const span = Math.max(1, maxVal - minVal);
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - minVal) / span) * 100));
  const bestCandidate =
    analysis.candidates.find((c) => c.action === analysis.recommendedAction) ??
    analysis.candidates[0];

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
          {isBiz ? "Projected Annual Savings Range" : "Counterfactual Twin (p10 / p50 / p90)"}
        </h3>
        <span className="font-mono text-[10.5px] text-[#64748B]">
          {isBiz
            ? `${analysis.rolloutsPerCandidate} test scenarios`
            : `Seed ${analysis.seed} · ${analysis.rolloutsPerCandidate}x`}
        </span>
      </div>

      {isBiz && bestCandidate && (
        <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-2 text-center tabular-nums">
          <div className="min-w-0">
            <div className="text-[10px] font-medium text-[#64748B]">Conservative</div>
            <div className="font-mono text-[11px] font-semibold text-[#334155] truncate">
              ${bestCandidate.p10NetValueUsd.toLocaleString()}
            </div>
          </div>
          <div className="min-w-0 border-x border-[#E4E7EC] px-1">
            <div className="text-[10px] font-medium text-[#1D4ED8]">Expected</div>
            <div className="font-mono text-[11px] font-bold text-[#1D4ED8] truncate">
              ${bestCandidate.p50NetValueUsd.toLocaleString()}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-medium text-[#047857]">Best-Case</div>
            <div className="font-mono text-[11px] font-semibold text-[#047857] truncate">
              ${bestCandidate.p90NetValueUsd.toLocaleString()}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2.5 tabular-nums">
        {analysis.candidates.map((cand) => {
          const left = pct(cand.p10NetValueUsd);
          const right = pct(cand.p90NetValueUsd);
          const mid = pct(cand.p50NetValueUsd);
          const isBest = cand.action === analysis.recommendedAction;

          return (
            <div key={cand.action} className="space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
                <span
                  className={`truncate min-w-0 ${
                    isBest ? "font-semibold text-[#1D4ED8]" : "font-medium text-[#334155]"
                  }`}
                >
                  {cand.label}
                  {isBest && isBiz ? " (Best)" : ""}
                </span>
                <span className="font-mono text-[10.5px] text-[#0F172A] shrink-0">
                  {isBiz
                    ? `Est. $${cand.p50NetValueUsd.toLocaleString()}`
                    : `p50 $${cand.p50NetValueUsd.toLocaleString()}`}
                </span>
              </div>

              <div className="relative h-2.5 w-full rounded-full bg-[#F1F5F9]">
                <div
                  className={`absolute top-0.5 h-1.5 rounded-full ${
                    isBest ? "bg-[#93C5FD]" : "bg-[#CBD5E1]"
                  }`}
                  style={{
                    left: `${left}%`,
                    width: `${Math.max(3, right - left)}%`,
                  }}
                />
                <div
                  className={`absolute top-0 h-2.5 w-1.5 -ml-[3px] rounded-full ${
                    isBest ? "bg-[#1D4ED8]" : "bg-[#0F172A]"
                  }`}
                  style={{ left: `${mid}%` }}
                  title={
                    isBiz
                      ? `Conservative: $${cand.p10NetValueUsd.toLocaleString()} | Expected: $${cand.p50NetValueUsd.toLocaleString()} | Best-Case: $${cand.p90NetValueUsd.toLocaleString()}`
                      : `p10: $${cand.p10NetValueUsd} | p50: $${cand.p50NetValueUsd} | p90: $${cand.p90NetValueUsd}`
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[10px] text-[#64748B]">
                <span>Save {Math.round(cand.saveProbability * 100)}%</span>
                <span>Payback {cand.paybackMonths}m</span>
                <span className={cand.marginFloorHeld ? "text-[#047857]" : "text-[#DC2626]"}>
                  {isBiz
                    ? `Margin ${Math.round(cand.effectiveGrossMargin * 100)}%`
                    : `GM ${Math.round(cand.effectiveGrossMargin * 100)}%`}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
