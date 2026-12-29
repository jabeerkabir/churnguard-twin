import type { RiskAssessment } from "../../shared/v3Types";

interface RiskContributionChartProps {
  assessment: RiskAssessment | null | undefined;
}

export function RiskContributionChart({ assessment }: RiskContributionChartProps) {
  if (!assessment) return null;

  const maxAbs = Math.max(
    0.5,
    ...assessment.contributions.map((c) => Math.abs(c.contribution))
  );

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
          Escalate-Only Risk Scorer
        </h3>
        <span
          className={`rounded px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
            assessment.escalateRecommended
              ? "bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]"
              : "bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]"
          }`}
        >
          {assessment.score100}% vs {Math.round(assessment.threshold * 100)}%
        </span>
      </div>

      <div className="space-y-2">
        {assessment.contributions.map((c) => {
          const widthPct = Math.min(100, Math.round((Math.abs(c.contribution) / maxAbs) * 100));
          const increasesRisk = c.contribution >= 0;
          return (
            <div key={c.feature} className="space-y-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#334155] font-medium truncate">{c.label}</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    increasesRisk ? "text-[#DC2626]" : "text-[#047857]"
                  }`}
                >
                  {increasesRisk ? "+" : ""}
                  {c.contribution.toFixed(2)} ({c.rawValue})
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(6, widthPct)}%`,
                    backgroundColor: increasesRisk ? "#DC2626" : "#059669",
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="pt-2 border-t border-[#F1F5F9] flex items-center justify-between text-[10.5px] text-[#64748B]">
        <span>Model: {assessment.modelVersion}</span>
        <span className="font-mono text-[#0F172A]">Never downgrades DENY/CLAMP</span>
      </div>
    </div>
  );
}
