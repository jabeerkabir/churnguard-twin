import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Play,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import type { ChurnEventRecord, SimulationTurnRecord, Speaker } from "../../shared/types";

interface DebateTimelineProps {
  event: ChurnEventRecord;
  turns: SimulationTurnRecord[];
  isStreaming: boolean;
  streamStatusMessage: string;
  onStartPending?: () => void;
}

const SPEAKER_TITLES: Record<Speaker, string> = {
  governor: "Policy & Security Governor",
  triage: "Root-Cause Triage Assessment",
  strategist: "Strategist Retention Offer",
  customer_twin: "Hostile Customer Twin Evaluation",
  executor: "Execution & Deployment Gate",
};

function formatTimeUtc(iso: string): string {
  try {
    const d = new Date(iso);
    return `${d.toISOString().slice(11, 19)} UTC`;
  } catch {
    return "";
  }
}

function TurnCard({ turn }: { turn: SimulationTurnRecord }) {
  const [inspectOpen, setInspectOpen] = useState(false);

  const isVeto = turn.speaker === "governor" && turn.policy_check?.vetoed;
  const isAutoRepaired = Boolean(turn.offer?.auto_repaired);
  const isAccepted = turn.rubric?.decision === "accept";

  const chipStyle = isVeto
    ? "bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]"
    : isAutoRepaired
      ? "bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]"
      : turn.speaker === "customer_twin"
        ? isAccepted
          ? "bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]"
          : "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]"
        : turn.speaker === "triage"
          ? "bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]"
          : turn.speaker === "executor"
            ? "bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0]"
            : "bg-[#F1F5F9] text-[#334155] border border-[#E2E8F0]";

  const chipText = isVeto
    ? "Policy Veto"
    : isAutoRepaired
      ? "Auto-Repaired"
      : turn.speaker === "customer_twin"
        ? isAccepted
          ? "Twin Accepted"
          : `Simulation · R${turn.round_number}`
        : turn.speaker === "strategist"
          ? `Proposal · R${turn.round_number}`
          : turn.speaker === "triage"
            ? "Triage"
            : turn.speaker === "executor"
              ? "Executor"
              : "Security Gate";

  const cardTitle = isVeto
    ? "Governor Policy Veto"
    : isAutoRepaired
      ? "Strategist Auto-Repaired Offer"
      : SPEAKER_TITLES[turn.speaker];

  return (
    <article
      className={`rounded-xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden ${
        isVeto ? "border-[#FECACA] border-l-[3px] border-l-[#DC2626]" : "border-[#E4E7EC]"
      }`}
    >
      {/* Editorial Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold ${chipStyle}`}
          >
            {chipText}
          </span>
          <h2 className="font-display text-[15px] font-semibold text-[#0F172A] tracking-tight">
            {cardTitle}
          </h2>
        </div>

        <div className="flex items-center gap-2.5 text-[11px] font-mono text-[#64748B] tabular-nums">
          {turn.rubric && (
            <span className="font-semibold text-[#0F172A]">
              Score: {turn.rubric.total_score} / 100
            </span>
          )}
          {turn.speaker === "triage" && turn.simulated_risk_score !== null && (
            <span className="font-semibold text-[#DC2626]">
              Risk: {turn.simulated_risk_score}%
            </span>
          )}
          <span>{formatTimeUtc(turn.created_at)}</span>
        </div>
      </div>

      {/* Body Content */}
      <div className="px-5 pb-4 space-y-3.5">
        <p className="text-[13.5px] leading-relaxed text-[#334155] whitespace-pre-line">
          {turn.message}
        </p>

        {/* Policy Violations Block */}
        {turn.policy_check && turn.policy_check.violations.length > 0 && (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/70 p-3 space-y-2">
            {turn.policy_check.violations.map((v, idx) => (
              <div
                key={`${v.code}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <AlertOctagon className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                  <span className="rounded border border-[#FECACA] bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#991B1B]">
                    {v.code}
                  </span>
                  <span className="text-[#7F1D1D]">{v.detail}</span>
                </div>
                <span className="font-mono text-[11px] font-semibold text-[#DC2626] tabular-nums">
                  {v.proposed} vs cap {v.limit}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Enterprise MRR / Execution Governance Escalation Notice */}
        {turn.policy_check?.requires_human_approval && turn.policy_check.approval_reason && (
          <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E] flex items-start gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-[#D97706] shrink-0 mt-0.5" />
            <span>{turn.policy_check.approval_reason}</span>
          </div>
        )}

        {/* Governor Security Clearance Pills */}
        {turn.speaker === "governor" &&
          turn.policy_check &&
          turn.policy_check.gate === "input_security" &&
          turn.policy_check.passed && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2.5 py-1 text-[11.5px] text-[#334155]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
                L1 Deterministic Firewall: 0 hits (
                {turn.policy_check.layer1_deterministic?.latency_ms ?? 1}ms)
              </span>
              {turn.policy_check.layer2_semantic?.checked && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2.5 py-1 text-[11.5px] text-[#334155]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" />
                  L2 Semantic Classifier: Clean (
                  {Math.round((turn.policy_check.layer2_semantic.confidence ?? 0) * 100)}% threat)
                </span>
              )}
            </div>
          )}

        {/* Strategist Structured Offer + Offer Diff + Unit Economics (Stitch Style) */}
        {turn.offer && turn.speaker === "strategist" && (
          <div className="space-y-3">
            {/* Offer Diff Strip */}
            {turn.offer.diff_from_previous.length > 0 && (
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                  <span>
                    {turn.round_number === 1 && !isAutoRepaired
                      ? "Offer Structure"
                      : isAutoRepaired
                        ? "Governor-Repaired Offer Terms"
                        : `Offer Adaptation vs. Round ${turn.round_number - 1}`}
                  </span>
                  <span className="font-mono text-[#047857]">Policy Compliant</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {turn.offer.diff_from_previous.map((diff, idx) => (
                    <span
                      key={`${diff.field}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-xs"
                    >
                      <span className="text-[#64748B] font-medium">{diff.field}:</span>
                      {diff.direction === "changed" && (
                        <>
                          <span className="rounded bg-[#FEF2F2] px-1.5 py-0.5 font-mono text-[11px] text-[#DC2626] line-through">
                            {diff.before}
                          </span>
                          <ArrowRight className="h-3 w-3 text-[#94A3B8]" />
                        </>
                      )}
                      <span className="rounded bg-[#ECFDF5] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#047857] max-w-[260px] truncate">
                        {diff.after}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* 3 Unit Economics Sub-Cards (responsive mobile -> 3-col desktop) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 tabular-nums">
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#64748B]">ARR Protected</div>
                <div className="mt-0.5 font-display text-[15px] font-bold text-[#0F172A]">
                  ${turn.offer.economics.annual_arr_protected.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#64748B]">12m Concession</div>
                <div className="mt-0.5 font-display text-[15px] font-bold text-[#0F172A]">
                  ${turn.offer.economics.estimated_concession_cost_12m.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#64748B]">Retention ROI</div>
                <div className="mt-0.5 font-display text-[15px] font-bold text-[#047857]">
                  {turn.offer.economics.roi_multiple}x
                </div>
              </div>
            </div>

            {/* Operational Commitments List */}
            {turn.offer.non_monetary_commitments.length > 0 && (
              <ul className="space-y-1.5 pt-0.5">
                {turn.offer.non_monetary_commitments.map((item, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-[#334155]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#059669] mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Hostile Twin Primary Objection Callout */}
        {turn.rubric && (
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 py-2.5 text-xs text-[#334155]">
            <span className="font-semibold text-[#0F172A]">
              {isAccepted ? "Resolution Basis: " : "Primary Objection: "}
            </span>
            {turn.rubric.primary_objection}
          </div>
        )}

        {/* Footer Metadata Row + Per-Step Trace Badges + Inspect Trace Link */}
        <div className="pt-2.5 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-1.5 text-[#64748B]">
            {turn.source && (
              <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#334155]">
                {turn.source}
              </span>
            )}
            {turn.verdict && turn.verdict !== "INFO" && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  turn.verdict === "DENY"
                    ? "bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]"
                    : turn.verdict === "CLAMP" || turn.verdict === "ESCALATE_HUMAN"
                      ? "bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]"
                      : "bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]"
                }`}
              >
                {turn.verdict}
              </span>
            )}
            <span>
              <code className="font-mono text-[11px] text-[#334155] bg-[#F8F9FB] border border-[#E4E7EC] rounded px-1.5 py-0.5">
                {turn.engine_used}
              </code>
            </span>
            <span className="font-mono text-[11px] tabular-nums">{turn.latency_ms}ms</span>
            {typeof turn.cost_usd === "number" && turn.cost_usd > 0 && (
              <span className="font-mono text-[10.5px] tabular-nums text-[#0F172A]">
                ${turn.cost_usd.toFixed(5)}
              </span>
            )}
            {(turn.owasp_tags ?? turn.policy_check?.owasp_tags ?? []).map((tag) => (
              <span
                key={tag}
                className="rounded bg-[#EFF6FF] border border-[#BFDBFE] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#1D4ED8]"
              >
                {tag}
              </span>
            ))}
            <span className="hidden sm:inline font-mono text-[11px] text-[#64748B]">
              #{turn.turn_hash.slice(0, 8)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setInspectOpen((o) => !o)}
            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer"
          >
            {inspectOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            Inspect Trace
            <ExternalLink className="h-3 w-3 opacity-75" />
          </button>
        </div>

        {inspectOpen && (
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3.5 space-y-2">
            <div className="text-xs text-[#334155]">
              <span className="font-mono text-[11px] font-semibold text-[#64748B]">
                REASONING:{" "}
              </span>
              {turn.reasoning}
            </div>
            <pre className="overflow-x-auto text-[11px] leading-relaxed font-mono text-[#1E293B] max-h-60 overflow-y-auto bg-white border border-[#E4E7EC] rounded p-2.5">
              {JSON.stringify(
                {
                  id: turn.id,
                  round: turn.round_number,
                  speaker: turn.speaker,
                  engine_used: turn.engine_used,
                  latency_ms: turn.latency_ms,
                  prev_hash: turn.prev_hash,
                  turn_hash: turn.turn_hash,
                  policy_check: turn.policy_check,
                  rubric: turn.rubric,
                  offer: turn.offer,
                },
                null,
                2
              )}
            </pre>
          </div>
        )}
      </div>
    </article>
  );
}

export function DebateTimeline({
  event,
  turns,
  isStreaming,
  streamStatusMessage,
  onStartPending,
}: DebateTimelineProps) {
  const isQuarantined =
    event.security_status === "quarantined" || event.status === "quarantined";

  return (
    <div className="space-y-4 pb-8">
      {/* Quarantine Raw vs. Sanitized Diff Panel */}
      {isQuarantined && (
        <div className="rounded-xl border border-[#FECACA] border-l-[3px] border-l-[#DC2626] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#DC2626]">
              <ShieldAlert className="h-4 w-4" />
              <span className="font-display text-sm font-semibold">
                Prompt-Injection Quarantined - Raw vs. Sanitized Payload Diff
              </span>
            </div>
            <span className="rounded bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#DC2626]">
              LLM CONTEXT PROTECTED
            </span>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/50 p-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#991B1B] mb-1.5">
                Raw Untrusted Payload
              </div>
              <pre className="text-[11px] font-mono text-[#7F1D1D] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                {JSON.stringify(event.trigger_payload, null, 2)}
              </pre>
            </div>
            <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/50 p-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#065F46] mb-1.5">
                Governor Sanitized Output
              </div>
              <pre className="text-[11px] font-mono text-[#064E3B] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                {JSON.stringify(event.sanitized_payload ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Turns */}
      {turns.map((turn) => (
        <TurnCard key={turn.id} turn={turn} />
      ))}

      {/* Live Streaming Indicator */}
      {isStreaming && (
        <div className="flex items-center gap-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#1D4ED8] opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#1D4ED8]" />
          </span>
          <div className="text-xs font-medium text-[#1E40AF]">
            {streamStatusMessage || "Streaming adversarial agent ledger from Cloudflare Edge..."}
          </div>
        </div>
      )}

      {/* Queued External Webhook / Customer Counter-Offer Card */}
      {!isStreaming && turns.length === 0 && event.status === "pending" && (
        <div className="rounded-xl border border-[#BFDBFE] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center rounded bg-[#EFF6FF] border border-[#BFDBFE] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                {event.trigger_payload.customer_counter_objection
                  ? "Customer Revision Requested"
                  : "External Webhook Queued"}
              </span>
              <h2 className="mt-1.5 font-display text-base font-semibold text-[#0F172A]">
                Ready for Pre-Flight Adversarial Negotiation
              </h2>
              <p className="mt-0.5 text-xs text-[#475569]">
                Persisted in Cloudflare D1 as{" "}
                <code className="font-mono text-[#0F172A]">{event.id}</code>. Start the War Room
                to run Governor → Triage → Strategist vs. Hostile Twin.
              </p>
            </div>
            {onStartPending && (
              <button
                type="button"
                onClick={onStartPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                Start Pre-Flight Run
              </button>
            )}
          </div>
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B] mb-1.5">
              Incoming Event Payload
            </div>
            <pre className="text-[11px] font-mono text-[#1E293B] whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
              {JSON.stringify(event.trigger_payload, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {!isStreaming && turns.length === 0 && event.status !== "pending" && (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center">
          <p className="text-sm text-[#475569]">
            Select an account from the queue or click{" "}
            <strong className="text-[#0F172A]">+ Ingest Live Event</strong> to launch the War Room.
          </p>
        </div>
      )}
    </div>
  );
}
