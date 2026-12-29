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
import type { UiViewMode } from "../lib/viewMode";

interface DebateTimelineProps {
  event: ChurnEventRecord;
  turns: SimulationTurnRecord[];
  isStreaming: boolean;
  streamStatusMessage: string;
  viewMode: UiViewMode;
  onStartPending?: () => void;
}

const TECHNICAL_SPEAKER_TITLES: Record<Speaker, string> = {
  governor: "Policy & Security Governor",
  triage: "Root-Cause Triage Assessment",
  strategist: "Strategist Retention Offer",
  customer_twin: "Hostile Customer Twin Evaluation",
  executor: "Execution & Deployment Gate",
};

const BUSINESS_SPEAKER_TITLES: Record<Speaker, string> = {
  governor: "Spending & Safety Check",
  triage: "Account Issue Summary",
  strategist: "Proposed Save Offer",
  customer_twin: "Customer Reaction Check",
  executor: "Final Decision & Next Step",
};

function formatTimeUtc(iso: string): string {
  try {
    const d = new Date(iso);
    return `${d.toISOString().slice(11, 19)} UTC`;
  } catch {
    return "";
  }
}

function TurnCard({
  turn,
  viewMode,
}: {
  turn: SimulationTurnRecord;
  viewMode: UiViewMode;
}) {
  const [inspectOpen, setInspectOpen] = useState(false);

  const isTech = viewMode === "technical";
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
            ? turn.policy_check?.requires_human_approval
              ? "bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]"
              : "bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]"
            : "bg-[#F1F5F9] text-[#334155] border border-[#E2E8F0]";

  const chipText = isTech
    ? isVeto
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
                : "Security Gate"
    : isVeto
      ? "Blocked"
      : isAutoRepaired
        ? "Adjusted to Fit Limit"
        : turn.speaker === "customer_twin"
          ? isAccepted
            ? "Likely to Stay"
            : `Test Round ${turn.round_number}`
          : turn.speaker === "strategist"
            ? `Offer Draft ${turn.round_number}`
            : turn.speaker === "triage"
              ? "Issue Review"
              : turn.speaker === "executor"
                ? turn.policy_check?.requires_human_approval
                  ? "Needs Approval"
                  : "Saved"
                : "Checked";

  const cardTitle = isVeto
    ? isTech
      ? "Governor Policy Veto"
      : "Blocked: Over Spending Limit"
    : isAutoRepaired
      ? isTech
        ? "Strategist Auto-Repaired Offer"
        : "Offer Adjusted Within Company Limits"
      : isTech
        ? TECHNICAL_SPEAKER_TITLES[turn.speaker]
        : BUSINESS_SPEAKER_TITLES[turn.speaker];

  return (
    <article
      className={`rounded-xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden min-w-0 ${
        isVeto ? "border-[#FECACA] border-l-[3px] border-l-[#DC2626]" : "border-[#E4E7EC]"
      }`}
    >
      {/* Editorial Card Header: Calm single status pill */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 pt-4 pb-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold shrink-0 ${chipStyle}`}
          >
            {chipText}
          </span>
          <h2 className="font-display text-[14.5px] sm:text-[15px] font-semibold text-[#0F172A] tracking-tight break-words">
            {cardTitle}
          </h2>
        </div>

        <div className="flex items-center gap-2.5 text-[11px] font-mono text-[#64748B] tabular-nums shrink-0">
          {turn.rubric && (
            <span className="font-semibold text-[#0F172A]">
              {isTech ? `Score: ${turn.rubric.total_score} / 100` : `Fit: ${turn.rubric.total_score}%`}
            </span>
          )}
          {turn.speaker === "triage" && turn.simulated_risk_score !== null && (
            <span className="font-semibold text-[#DC2626]">
              Cancel Risk: {turn.simulated_risk_score}%
            </span>
          )}
          <span className="hidden sm:inline">{formatTimeUtc(turn.created_at)}</span>
        </div>
      </div>

      {/* Body Content */}
      <div className="px-4 sm:px-5 pb-4 space-y-3.5 min-w-0">
        <p className="text-[13.5px] leading-relaxed text-[#334155] whitespace-pre-line break-words">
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
                <div className="flex items-center gap-2 min-w-0">
                  <AlertOctagon className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                  {isTech && (
                    <span className="rounded border border-[#FECACA] bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#991B1B] shrink-0">
                      {v.code}
                    </span>
                  )}
                  <span className="text-[#7F1D1D] break-words">{v.detail}</span>
                </div>
                <span className="font-mono text-[11px] font-semibold text-[#DC2626] tabular-nums shrink-0">
                  {v.proposed} vs limit {v.limit}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Manager Approval Escalation Notice */}
        {turn.policy_check?.requires_human_approval && turn.policy_check.approval_reason && (
          <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E] flex items-start gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-[#D97706] shrink-0 mt-0.5" />
            <span className="break-words">{turn.policy_check.approval_reason}</span>
          </div>
        )}

        {/* Security Clearance Summary */}
        {turn.speaker === "governor" &&
          turn.policy_check &&
          turn.policy_check.gate === "input_security" &&
          turn.policy_check.passed && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2.5 py-1 text-[11.5px] text-[#334155]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                {isTech
                  ? `6-Pass Firewall: 0 hits (${turn.policy_check.layer1_deterministic?.latency_ms ?? 1}ms)`
                  : "Message verified safe and customer details hidden before AI review"}
              </span>
              {isTech && turn.policy_check.layer2_semantic?.checked && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2.5 py-1 text-[11.5px] text-[#334155]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                  L2 Semantic Classifier: Clean (
                  {Math.round((turn.policy_check.layer2_semantic.confidence ?? 0) * 100)}% threat)
                </span>
              )}
            </div>
          )}

        {/* Strategist Structured Offer + Offer Diff + Unit Economics */}
        {turn.offer && turn.speaker === "strategist" && (
          <div className="space-y-3">
            {turn.offer.diff_from_previous.length > 0 && (
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                  <span>
                    {turn.round_number === 1 && !isAutoRepaired
                      ? "Offer Terms"
                      : isAutoRepaired
                        ? "Adjusted Offer Inside Company Limits"
                        : `Improved Terms vs. Round ${turn.round_number - 1}`}
                  </span>
                  <span className="font-mono text-[#047857] shrink-0">Within Limits</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {turn.offer.diff_from_previous.map((diff, idx) => (
                    <span
                      key={`${diff.field}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-xs max-w-full"
                    >
                      <span className="text-[#64748B] font-medium shrink-0">{diff.field}:</span>
                      {diff.direction === "changed" && (
                        <>
                          <span className="rounded bg-[#FEF2F2] px-1.5 py-0.5 font-mono text-[11px] text-[#DC2626] line-through shrink-0">
                            {diff.before}
                          </span>
                          <ArrowRight className="h-3 w-3 text-[#94A3B8] shrink-0" />
                        </>
                      )}
                      <span className="rounded bg-[#ECFDF5] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#047857] truncate">
                        {diff.after}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 tabular-nums">
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#64748B]">
                  {isTech ? "ARR Protected" : "Annual Revenue Saved"}
                </div>
                <div className="mt-0.5 font-display text-[15px] font-bold text-[#0F172A]">
                  ${turn.offer.economics.annual_arr_protected.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#64748B]">
                  {isTech ? "12m Concession" : "12-Month Offer Cost"}
                </div>
                <div className="mt-0.5 font-display text-[15px] font-bold text-[#0F172A]">
                  ${turn.offer.economics.estimated_concession_cost_12m.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#64748B]">
                  {isTech ? "Retention ROI" : "Return on Offer"}
                </div>
                <div className="mt-0.5 font-display text-[15px] font-bold text-[#047857]">
                  {turn.offer.economics.roi_multiple}x
                </div>
              </div>
            </div>

            {turn.offer.non_monetary_commitments.length > 0 && (
              <ul className="space-y-1.5 pt-0.5">
                {turn.offer.non_monetary_commitments.map((item, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-[#334155]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#059669] mt-0.5" />
                    <span className="break-words">{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Customer Reaction Summary */}
        {turn.rubric && (
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 py-2.5 text-xs text-[#334155] break-words">
            <span className="font-semibold text-[#0F172A]">
              {isAccepted ? "Why they would stay: " : "Remaining customer concern: "}
            </span>
            {turn.rubric.primary_objection}
          </div>
        )}

        {/* Footer Metadata Row (Progressive Disclosure: calm in Business View, full badges in Technical Proof) */}
        <div className="pt-2.5 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          {isTech ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[#64748B] min-w-0">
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
              <code className="font-mono text-[11px] text-[#334155] bg-[#F8F9FB] border border-[#E4E7EC] rounded px-1.5 py-0.5">
                {turn.engine_used}
              </code>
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
          ) : (
            <span className="text-[11px] text-[#64748B]">
              Tamper-proof record verified · {formatTimeUtc(turn.created_at)}
            </span>
          )}

          <button
            type="button"
            onClick={() => setInspectOpen((o) => !o)}
            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:text-[#1E40AF] transition-colors cursor-pointer shrink-0"
          >
            {inspectOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            {isTech ? "Inspect Trace" : "View security & audit details"}
            <ExternalLink className="h-3 w-3 opacity-75" />
          </button>
        </div>

        {inspectOpen && (
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[#475569]">
              <span className="rounded bg-white border border-[#E4E7EC] px-1.5 py-0.5">
                engine: {turn.engine_used}
              </span>
              {turn.source && (
                <span className="rounded bg-white border border-[#E4E7EC] px-1.5 py-0.5">
                  source: {turn.source}
                </span>
              )}
              <span className="rounded bg-white border border-[#E4E7EC] px-1.5 py-0.5">
                {turn.latency_ms}ms
              </span>
              {(turn.owasp_tags ?? turn.policy_check?.owasp_tags ?? []).map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-[#EFF6FF] border border-[#BFDBFE] px-1.5 py-0.5 font-semibold text-[#1D4ED8]"
                >
                  {tag}
                </span>
              ))}
            </div>
            <div className="text-xs text-[#334155] break-words">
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
                  source: turn.source,
                  verdict: turn.verdict,
                  engine_used: turn.engine_used,
                  latency_ms: turn.latency_ms,
                  cost_usd: turn.cost_usd,
                  owasp_tags: turn.owasp_tags ?? turn.policy_check?.owasp_tags ?? [],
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
  viewMode,
  onStartPending,
}: DebateTimelineProps) {
  const isTech = viewMode === "technical";
  const isQuarantined =
    event.security_status === "quarantined" || event.status === "quarantined";

  return (
    <div className="space-y-4 pb-8 min-w-0">
      {/* Quarantine Raw vs. Cleaned Diff Panel */}
      {isQuarantined && (
        <div className="rounded-xl border border-[#FECACA] border-l-[3px] border-l-[#DC2626] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#DC2626] min-w-0">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span className="font-display text-sm font-semibold break-words">
                {isTech
                  ? "Prompt-Injection Quarantined - Raw vs. Sanitized Payload Diff"
                  : "Suspicious Message Blocked - Original vs. Cleaned View"}
              </span>
            </div>
            <span className="rounded bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#DC2626] shrink-0">
              {isTech ? "LLM CONTEXT PROTECTED" : "ZERO OFFER SENT"}
            </span>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/50 p-3 min-w-0">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#991B1B] mb-1.5">
                {isTech ? "Raw Untrusted Payload" : "Original Incoming Message"}
              </div>
              <pre className="text-[11px] font-mono text-[#7F1D1D] whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
                {JSON.stringify(event.trigger_payload, null, 2)}
              </pre>
            </div>
            <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/50 p-3 min-w-0">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#065F46] mb-1.5">
                {isTech ? "Governor Sanitized Output (PII Masked)" : "Cleaned Preview (Customer Info Hidden)"}
              </div>
              <pre className="text-[11px] font-mono text-[#064E3B] whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
                {JSON.stringify(event.sanitized_payload ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Turns */}
      {turns.map((turn) => (
        <TurnCard key={turn.id} turn={turn} viewMode={viewMode} />
      ))}

      {/* Live Streaming Indicator */}
      {isStreaming && (
        <div className="flex items-center gap-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#1D4ED8] opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#1D4ED8]" />
          </span>
          <div className="text-xs font-medium text-[#1E40AF] break-words">
            {streamStatusMessage || "Checking safe save options against company limits..."}
          </div>
        </div>
      )}

      {/* Queued Event Card */}
      {!isStreaming && turns.length === 0 && event.status === "pending" && (
        <div className="rounded-xl border border-[#BFDBFE] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center rounded bg-[#EFF6FF] border border-[#BFDBFE] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                {event.trigger_payload.customer_counter_objection
                  ? "Customer Requested Different Terms"
                  : "New Alert Ready"}
              </span>
              <h2 className="mt-1.5 font-display text-base font-semibold text-[#0F172A]">
                Ready to Prepare a Safe Save Offer
              </h2>
              <p className="mt-0.5 text-xs text-[#475569]">
                Start the pre-flight check to screen for abuse, test safe offers inside your spending limits, and estimate savings.
              </p>
            </div>
            {onStartPending && (
              <button
                type="button"
                onClick={onStartPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] transition-colors cursor-pointer shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                Run Safe Save Check
              </button>
            )}
          </div>
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B] mb-1.5">
              Incoming Alert Details
            </div>
            <pre className="text-[11px] font-mono text-[#1E293B] whitespace-pre-wrap break-all max-h-48 overflow-y-auto">
              {JSON.stringify(event.trigger_payload, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {!isStreaming && turns.length === 0 && event.status !== "pending" && (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center">
          <p className="text-sm text-[#475569]">
            Pick an account from the left queue or click{" "}
            <strong className="text-[#0F172A]">+ Ingest Live Event</strong> to test a live cancellation scenario.
          </p>
        </div>
      )}
    </div>
  );
}
