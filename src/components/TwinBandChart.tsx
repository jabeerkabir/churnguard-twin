import type { CounterfactualTwinResult } from "../../shared/v3Types";

interface TwinBandChartProps {
  analysis: CounterfactualTwinResult | null | undefined;
}

export function TwinBandChart({ analysis }: TwinBandChartProps) {
  if (!analysis || analysis.candidates.length === 0) return null;

  const allVals = analysis.candidates.flatMap((c) => [
    c.p10NetValueUsd,
    c.p50NetValueUsd,
    c.p90NetValueUsd,
  ]);
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(100, ...allVals);
  const span = Math.max(1, maxVal - minVal);
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - minVal) / span) * 100));

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
          Counterfactual Twin (p10 / p50 / p90)
        </h3>
        <span className="font-mono text-[10.5px] text-[#64748B]">
          Seed {analysis.seed} · {analysis.rolloutsPerCandidate}x
        </span>
      </div>

      <div className="space-y-2.5 tabular-nums">
        {analysis.candidates.map((cand) => {
          const left = pct(cand.p10NetValueUsd);
          const right = pct(cand.p90NetValueUsd);
          const mid = pct(cand.p50NetValueUsd);
          const isBest = cand.action === analysis.recommendedAction;

          return (
            <div key={cand.action} className="space-y-1">
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <span
                  className={`truncate ${
                    isBest ? "font-semibold text-[#1D4ED8]" : "font-medium text-[#334155]"
                  }`}
                >
                  {cand.label}
                </span>
                <span className="font-mono text-[10.5px] text-[#0F172A] shrink-0">
                  p50 ${cand.p50NetValueUsd.toLocaleString()}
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
                  title={`p10: $${cand.p10NetValueUsd} | p50: $${cand.p50NetValueUsd} | p90: $${cand.p90NetValueUsd}`}
                />
              </div>

              <div className="flex items-center justify-between font-mono text-[10px] text-[#64748B]">
                <span>Save {Math.round(cand.saveProbability * 100)}%</span>
                <span>Payback {cand.paybackMonths}m</span>
                <span className={cand.marginFloorHeld ? "text-[#047857]" : "text-[#DC2626]"}>
                  GM {Math.round(cand.effectiveGrossMargin * 100)}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
