import type { RiskAssessment } from "../../shared/v3Types";
import type { UiViewMode } from "../lib/viewMode";

interface RiskContributionChartProps {
  assessment: RiskAssessment | null | undefined;
  viewMode: UiViewMode;
}

function humanizeFeatureLabel(feature: string, fallback: string): string {
  switch (feature) {
    case "tenure_months":
    case "tenure":
      return "Account Age";
    case "failed_payments":
      return "Failed Payments";
    case "sentiment_delta":
      return "Customer Tone";
    case "injection_score":
      return "Suspicious Language";
    case "concession_ratio":
    case "requested_concession_ratio":
      return "Discount vs. Plan";
    default:
      return fallback;
  }
}

export function RiskContributionChart({ assessment, viewMode }: RiskContributionChartProps) {
  if (!assessment) return null;

  const isBiz = viewMode === "business";
  const maxAbs = Math.max(
    0.5,
    ...assessment.contributions.map((c) => Math.abs(c.contribution))
  );

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
          {isBiz ? "Automatic Safety Check" : "Escalate-Only Risk Scorer"}
        </h3>
        <span
          className={`rounded px-2 py-0.5 text-[10.5px] font-semibold ${
            isBiz ? "" : "font-mono"
          } ${
            assessment.escalateRecommended
              ? "bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]"
              : "bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]"
          }`}
        >
          {isBiz
            ? assessment.escalateRecommended
              ? "Needs Review"
              : "Within Limits"
            : `${assessment.score100}% vs ${Math.round(assessment.threshold * 100)}%`}
        </span>
      </div>

      <div className="space-y-2">
        {assessment.contributions.map((c) => {
          const widthPct = Math.min(100, Math.round((Math.abs(c.contribution) / maxAbs) * 100));
          const increasesRisk = c.contribution >= 0;
          const label = isBiz ? humanizeFeatureLabel(c.feature, c.label) : c.label;
          return (
            <div key={c.feature} className="space-y-0.5 min-w-0">
              <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
                <span className="text-[#334155] font-medium truncate min-w-0">{label}</span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    isBiz ? "text-[10.5px]" : "font-mono"
                  } ${increasesRisk ? "text-[#DC2626]" : "text-[#047857]"}`}
                >
                  {isBiz
                    ? increasesRisk
                      ? "Raises risk"
                      : "Lowers risk"
                    : `${increasesRisk ? "+" : ""}${c.contribution.toFixed(2)} (${c.rawValue})`}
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

      <div className="pt-2 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#64748B]">
        {isBiz ? (
          <span>Can only pause for manager review; never approves or loosens spending limits.</span>
        ) : (
          <>
            <span>Model: {assessment.modelVersion}</span>
            <span className="font-mono text-[#0F172A]">Never downgrades DENY/CLAMP</span>
          </>
        )}
      </div>
    </div>
  );
}
