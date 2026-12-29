import type { SimulationTurnRecord, TwinRubric } from "../../shared/types";
import type { UiViewMode } from "../lib/viewMode";

interface RiskPoint {
  label: string;
  score: number;
}

interface RiskTrajectoryChartProps {
  turns: SimulationTurnRecord[];
  initialRisk: number | null;
  finalRisk: number | null;
  exitThreshold: number;
  quarantined: boolean;
  viewMode: UiViewMode;
}

function getLatestRubric(turns: SimulationTurnRecord[]): TwinRubric | null {
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const t = turns[i];
    if (t?.rubric) return t.rubric;
  }
  return null;
}

function buildRiskPoints(turns: SimulationTurnRecord[]): RiskPoint[] {
  const points: RiskPoint[] = [];
  for (const t of turns) {
    if (t.simulated_risk_score === null) continue;
    if (t.speaker === "triage") {
      points.push({ label: "Start", score: t.simulated_risk_score });
    } else if (t.speaker === "customer_twin") {
      points.push({ label: `R${t.round_number}`, score: t.simulated_risk_score });
    } else if (t.speaker === "governor" && t.policy_check?.vetoed) {
      points.push({ label: "Blocked", score: t.simulated_risk_score });
    }
  }
  return points;
}

export function RiskTrajectoryChart({
  turns,
  initialRisk,
  finalRisk,
  exitThreshold,
  quarantined,
  viewMode,
}: RiskTrajectoryChartProps) {
  const isBiz = viewMode === "business";
  const points = buildRiskPoints(turns);
  const latestRubric = getLatestRubric(turns);

  const width = 296;
  const height = 108;
  const padL = 28;
  const padR = 16;
  const padT = 14;
  const padB = 20;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const yFor = (score: number) => padT + plotH - (Math.max(0, Math.min(100, score)) / 100) * plotH;
  const xFor = (idx: number, total: number) =>
    total <= 1 ? padL + plotW / 2 : padL + (idx / (total - 1)) * plotW;

  const thresholdY = yFor(exitThreshold);
  const pathD = points
    .map(
      (pt, i) =>
        `${i === 0 ? "M" : "L"} ${xFor(i, points.length).toFixed(1)} ${yFor(pt.score).toFixed(1)}`
    )
    .join(" ");

  const delta =
    initialRisk !== null && finalRisk !== null && !quarantined ? initialRisk - finalRisk : null;

  return (
    <div className="space-y-3.5 min-w-0">
      {/* Editorial Risk Trajectory Card - Stitch Porcelain Governance */}
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
            {isBiz ? "Cancel Likelihood" : "Risk Trajectory"}
          </h3>
          {quarantined ? (
            <span className="rounded px-2 py-0.5 text-[11px] font-semibold bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]">
              {isBiz ? "Blocked" : "Quarantined"}
            </span>
          ) : delta !== null ? (
            <span
              className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                delta >= 0
                  ? "bg-[#ECFDF5] text-[#047857]"
                  : "bg-[#FEF2F2] text-[#DC2626]"
              }`}
            >
              {delta >= 0 ? `-${delta} pts` : `+${Math.abs(delta)} pts`}
            </span>
          ) : (
            <span className="text-[11px] font-mono text-[#64748B]">
              {isBiz ? `Target <=${exitThreshold}%` : `Exit <=${exitThreshold}%`}
            </span>
          )}
        </div>

        <div className="mt-2 flex items-baseline gap-2 tabular-nums">
          {quarantined ? (
            <span className="font-display text-2xl font-bold text-[#DC2626]">100%</span>
          ) : finalRisk !== null ? (
            <>
              <span className="font-display text-2xl font-bold text-[#0F172A]">{finalRisk}%</span>
              {initialRisk !== null && (
                <span className="text-xs text-[#64748B]">
                  {finalRisk <= initialRisk ? "down from" : "up from"} {initialRisk}%
                </span>
              )}
            </>
          ) : initialRisk !== null ? (
            <>
              <span className="font-display text-2xl font-bold text-[#0F172A]">{initialRisk}%</span>
              <span className="text-xs text-[#64748B]">initial check</span>
            </>
          ) : (
            <span className="text-xs text-[#64748B]">Awaiting check data</span>
          )}
        </div>

        <div className="mt-2.5">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[108px] overflow-visible">
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <line
                  x1={padL}
                  y1={yFor(v)}
                  x2={width - padR}
                  y2={yFor(v)}
                  stroke="#F1F5F9"
                  strokeWidth="1"
                />
                <text
                  x={padL - 6}
                  y={yFor(v) + 3}
                  textAnchor="end"
                  className="fill-[#94A3B8] text-[9px] font-mono"
                >
                  {v}
                </text>
              </g>
            ))}

            <line
              x1={padL}
              y1={thresholdY}
              x2={width - padR}
              y2={thresholdY}
              stroke="#059669"
              strokeOpacity="0.4"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text
              x={padL + 3}
              y={thresholdY - 3}
              textAnchor="start"
              className="fill-[#059669] text-[8.5px] font-mono"
            >
              SAFE &lt;={exitThreshold}%
            </text>

            {points.length > 1 && (
              <path
                d={pathD}
                fill="none"
                stroke={quarantined ? "#DC2626" : "#1D4ED8"}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {points.map((pt, i) => {
              const cx = xFor(i, points.length);
              const cy = yFor(pt.score);
              const isLast = i === points.length - 1;
              const dotColor = quarantined
                ? "#DC2626"
                : i === 0
                  ? "#DC2626"
                  : isLast && pt.score <= exitThreshold
                    ? "#059669"
                    : "#1D4ED8";
              return (
                <g key={`${pt.label}-${i}`}>
                  <circle cx={cx} cy={cy} r="3.8" fill={dotColor} stroke="#FFFFFF" strokeWidth="1.5" />
                  <text
                    x={cx}
                    y={height - 4}
                    textAnchor="middle"
                    className="fill-[#64748B] text-[9px] font-mono"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}

            {points.length === 0 && (
              <text
                x={width / 2}
                y={height / 2}
                textAnchor="middle"
                className="fill-[#94A3B8] text-[10px] font-mono"
              >
                Run check to plot trend
              </text>
            )}
          </svg>
        </div>
      </div>

      {/* 4-Bar Rubric Breakdown Card */}
      {latestRubric && (
        <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
          <div className="flex items-center justify-between mb-3 gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
              {isBiz ? "Why This Offer Works" : "4-Bar Rubric Breakdown"}
            </h3>
            <span className="font-mono text-[11px] text-[#475569] tabular-nums">
              {latestRubric.total_score}/100
            </span>
          </div>

          <div className="space-y-2.5">
            {[
              { label: "Root Cause Solved", val: latestRubric.root_cause_addressed, max: 40 },
              { label: "Financial Fairness", val: latestRubric.financial_fairness, max: 25 },
              { label: "Credibility & Tone", val: latestRubric.credibility_and_tone, max: 20 },
              { label: "Switching Friction", val: latestRubric.switching_friction, max: 15 },
            ].map((row) => {
              const pct = Math.round((row.val / row.max) * 100);
              const barColor =
                pct >= 75 ? "#059669" : pct >= 45 ? "#1D4ED8" : "#D97706";
              return (
                <div key={row.label} className="min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                    <span className="text-[#334155] font-medium truncate">{row.label}</span>
                    <span className="font-mono text-[11px] font-semibold text-[#0F172A] tabular-nums shrink-0">
                      {isBiz ? `${pct}%` : `${row.val}/${row.max} (${pct}%)`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: barColor }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#64748B]">
            <span>{isBiz ? "Estimated remaining cancel risk" : "Deterministic formula"}</span>
            <span className="font-mono text-[#0F172A] tabular-nums">
              {isBiz
                ? `${latestRubric.computed_risk_score}%`
                : `100 - ${latestRubric.total_score} = ${latestRubric.computed_risk_score}% risk`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
