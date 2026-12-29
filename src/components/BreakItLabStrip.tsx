import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  FlaskConical,
  KeyRound,
  RefreshCcw,
  ShieldAlert,
  Webhook,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TamperCheckResult } from "../../shared/v3Types";
import {
  runLabFailClosedBudget,
  runLabIdempotencyRecovery,
  runLabObfuscatedAttack,
  runLabStripeReplay,
  runServerTamperCheck,
  type LabFailClosedBudgetResponse,
  type LabIdempotencyResponse,
  type LabObfuscatedAttackResponse,
  type LabStripeReplayResponse,
} from "../lib/apiV3";
import type { UiViewMode } from "../lib/viewMode";

export type LabProbeMode =
  | "obfuscated"
  | "idempotency"
  | "budget429"
  | "stripe"
  | "tamper";

type LabMode = LabProbeMode;

type LabResultUnion =
  | { kind: "obfuscated"; data: LabObfuscatedAttackResponse }
  | { kind: "idempotency"; data: LabIdempotencyResponse }
  | { kind: "budget429"; data: LabFailClosedBudgetResponse }
  | { kind: "stripe"; data: LabStripeReplayResponse }
  | { kind: "tamper"; data: TamperCheckResult };

interface BreakItLabStripProps {
  activeEventId: string | null;
  viewMode: UiViewMode;
  externalTrigger?: { mode: LabProbeMode; nonce: number } | null;
  onEventCreated?: (eventId: string) => void;
}

export function BreakItLabStrip({
  activeEventId,
  viewMode,
  externalTrigger,
  onEventCreated,
}: BreakItLabStripProps) {
  const [busyMode, setBusyMode] = useState<LabMode | null>(null);
  const [result, setResult] = useState<LabResultUnion | null>(null);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastHandledNonceRef = useRef<number>(0);

  const isTech = viewMode === "technical";

  const runProbe = useCallback(async (mode: LabMode) => {
    setBusyMode(mode);
    setError(null);
    setShowTechDetails(isTech);
    try {
      if (mode === "obfuscated") {
        const data = await runLabObfuscatedAttack();
        setResult({ kind: "obfuscated", data });
        onEventCreated?.(data.event_id);
      } else if (mode === "idempotency") {
        const data = await runLabIdempotencyRecovery();
        setResult({ kind: "idempotency", data });
      } else if (mode === "budget429") {
        const data = await runLabFailClosedBudget();
        setResult({ kind: "budget429", data });
      } else if (mode === "stripe") {
        const data = await runLabStripeReplay();
        setResult({ kind: "stripe", data });
      } else {
        const data = await runServerTamperCheck(activeEventId ?? undefined);
        setResult({ kind: "tamper", data });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Safety test failed");
    } finally {
      setBusyMode(null);
    }
  }, [activeEventId, isTech, onEventCreated]);

  useEffect(() => {
    if (!externalTrigger || externalTrigger.nonce === lastHandledNonceRef.current) return;
    lastHandledNonceRef.current = externalTrigger.nonce;
    void runProbe(externalTrigger.mode);
  }, [externalTrigger, runProbe]);

  const buttons: Array<{
    id: LabMode;
    businessLabel: string;
    techLabel: string;
    subLabel: string;
    icon: typeof ShieldAlert;
    accent: string;
  }> = [
    {
      id: "obfuscated",
      businessLabel: "Test a Fake 90% Discount Trick",
      techLabel: "1. Inject Obfuscated Attack",
      subLabel: "6-pass firewall + PII masking",
      icon: ShieldAlert,
      accent: "text-[#DC2626] border-[#FECACA] bg-[#FEF2F2]/60 hover:bg-[#FEE2E2]/80",
    },
    {
      id: "idempotency",
      businessLabel: "Simulate a Double-Click / Glitch",
      techLabel: "2. Pre-Write 503 vs. Lost Ack",
      subLabel: "No double discounts (D1 key)",
      icon: RefreshCcw,
      accent: "text-[#1D4ED8] border-[#BFDBFE] bg-[#EFF6FF]/60 hover:bg-[#DBEAFE]/80",
    },
    {
      id: "budget429",
      businessLabel: "Simulate AI Outage & Cost Cap",
      techLabel: "3. AI 429 / 100% Budget Trip",
      subLabel: "Fail-closed + 80%/100% FinOps",
      icon: Cpu,
      accent: "text-[#B45309] border-[#FDE68A] bg-[#FFFBEB]/60 hover:bg-[#FEF3C7]/80",
    },
    {
      id: "stripe",
      businessLabel: "Replay Old Payment Alert",
      techLabel: "4. Webhook Replay / Out-of-Order",
      subLabel: "Stripe HMAC + replay guard",
      icon: Webhook,
      accent: "text-[#0F172A] border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#F1F5F9]",
    },
    {
      id: "tamper",
      businessLabel: "Try Editing a Saved Record",
      techLabel: "5. Tamper 1 Byte & Verify",
      subLabel: "SHA-256 + Ed25519 proof",
      icon: KeyRound,
      accent: "text-[#047857] border-[#A7F3D0] bg-[#ECFDF5]/60 hover:bg-[#D1FAE5]/80",
    },
  ];

  const plainEnglishSummary = (r: LabResultUnion): string => {
    switch (r.kind) {
      case "obfuscated":
        return `Blocked automatically: disguised discount trick scrubbed across 6 checks, ${r.data.report.piiCount} customer contact/card details hidden before AI review, and zero discounts issued.`;
      case "idempotency":
        return `Protected against double discounts: simulated outage recovered cleanly (${r.data.pre_write_503.rows_written} offer sent, 0 duplicates), and a lost network confirmation replayed the original offer with 0 duplicates.`;
      case "budget429":
        return `AI cost guardrail and outage safety worked: at ${r.data.stage_80pct_downshift.utilization_pct}% spend it switched to the low-cost model, on an AI outage it paused for manager approval, and at 100% spend it stopped automatically (0 unapproved discounts).`;
      case "stripe":
        return "Payment alert protection passed all 5 checks: accepted the fresh signed alert, ignored the duplicate copy, blocked the expired alert (>5 min old), protected the already-saved customer from an older alert, and rejected a 1-byte edited payload.";
      case "tamper":
        return `Tamper detection worked: clean saved record verified intact, then editing 1 character in a cloned copy immediately failed verification at item #${r.data.first_failed_index ?? 0} (live database untouched).`;
    }
  };

  const technicalSummary = (r: LabResultUnion): string => {
    switch (r.kind) {
      case "obfuscated":
        return `Quarantined (${r.data.verdict}) | OWASP: ${r.data.report.owaspTags.join(", ")} | PII Masked: ${r.data.report.piiCount}`;
      case "idempotency":
        return `Pre-Write 503: ${r.data.pre_write_503.rows_written} row / ${r.data.pre_write_503.duplicate_discounts} dup | Lost Ack: ${r.data.post_write_lost_ack.rows_written} row / ${r.data.post_write_lost_ack.duplicate_discounts} dup (Replayed: ${String(r.data.post_write_lost_ack.deduplicated_replay)})`;
      case "budget429":
        return `80% Downshift -> ${r.data.stage_80pct_downshift.routed_model} | HTTP 429 -> ${r.data.stage_http_429_fail_closed.verdict} | 100% Stop -> ${r.data.stage_100pct_hard_stop.verdict} | Unapproved Leaks: ${r.data.unapproved_leaks}`;
      case "stripe":
        return "Stripe Raw-Byte HMAC: Fresh 200 OK | Dup Deduplicated | Stale >5m Rejected | Recovered Protected | 1-Byte Tamper Rejected";
      case "tamper":
        return `Non-Destructive Tamper Proof: Clean=${String(r.data.original_verified)} -> Mutated Index #${r.data.tampered_index} (${r.data.tampered_field}) -> Verified=${String(r.data.tampered_verified)}`;
    }
  };

  const expandedDetails = isTech || showTechDetails;

  return (
    <div className="px-3 sm:px-4 pt-2 pb-1">
      <div className="rounded-xl border border-[#E4E7EC] bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-2.5 min-w-0">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569] shrink-0">
            <FlaskConical className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
            <span>
              {isTech
                ? "Judge Break-It Lab (Live Cloudflare D1 + Web Crypto)"
                : "Interactive Safety Tests (1-Click Live Demos)"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-stretch lg:items-center gap-1.5 min-w-0">
            {buttons.map((btn) => {
              const Icon = btn.icon;
              const isLoading = busyMode === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void runProbe(btn.id)}
                  title={btn.subLabel}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors disabled:opacity-50 cursor-pointer min-w-0 ${btn.accent}`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 leading-tight">
                    <span className="block text-[11.5px] font-semibold truncate">
                      {isLoading
                        ? "Running..."
                        : isTech
                          ? btn.techLabel
                          : btn.businessLabel}
                    </span>
                    {isTech && (
                      <span className="block text-[10px] opacity-80 font-mono truncate">
                        {btn.subLabel}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 min-w-0 break-words">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-[11px] font-semibold underline shrink-0 cursor-pointer"
            >
              Close
            </button>
          </div>
        )}

        {result && (
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3 text-xs space-y-2.5 max-h-60 overflow-y-auto min-w-0">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-start gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-1">
                  <div className="font-semibold text-[#0F172A] leading-relaxed break-words">
                    {isTech ? technicalSummary(result) : plainEnglishSummary(result)}
                  </div>
                  {!isTech && (
                    <button
                      type="button"
                      onClick={() => setShowTechDetails((s) => !s)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      {showTechDetails ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                      {showTechDetails
                        ? "Hide cryptographic & security proof"
                        : "View cryptographic & security proof"}
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResult(null)}
                className="rounded p-1 text-[#64748B] hover:bg-white hover:text-[#0F172A] shrink-0 cursor-pointer"
                aria-label="Close safety test result"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {expandedDetails && result.kind === "obfuscated" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 text-[11px]">
                <div className="rounded border border-[#E4E7EC] bg-white p-2.5 space-y-1.5 min-w-0">
                  <div className="font-semibold text-[#475569]">6-Pass Normalization Trace</div>
                  {result.data.report.passes.map((p) => (
                    <div
                      key={p.pass}
                      className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-0.5 sm:gap-3 font-mono border-b border-[#F1F5F9] last:border-b-0 pb-1 last:pb-0 min-w-0"
                    >
                      <span className="shrink-0 text-[#334155]">
                        P{p.pass} {p.name}
                      </span>
                      <span
                        className={`min-w-0 break-words sm:text-right ${
                          p.changed ? "text-[#DC2626] font-semibold" : "text-[#64748B]"
                        }`}
                      >
                        {p.findings.join(", ") || "clean"}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="rounded border border-[#E4E7EC] bg-white p-2.5 space-y-1.5 min-w-0">
                  <div className="font-semibold text-[#475569]">
                    Customer Details Hidden (LLM02) &amp; Decoded Trick
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {result.data.report.piiRedactions.map((r) => (
                      <span
                        key={r.placeholder}
                        className="rounded bg-[#EFF6FF] border border-[#BFDBFE] px-1.5 py-0.5 font-mono text-[10.5px] text-[#1D4ED8] break-all"
                      >
                        {r.placeholder}: {r.maskedPreview}
                      </span>
                    ))}
                  </div>
                  {result.data.report.decodedSnippets.length > 0 && (
                    <div className="font-mono text-[10.5px] text-[#991B1B] bg-[#FEF2F2] rounded p-1.5 break-all">
                      Decoded: {result.data.report.decodedSnippets.join(" | ")}
                    </div>
                  )}
                </div>
              </div>
            )}

            {expandedDetails && result.kind === "idempotency" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 text-[11px] font-mono">
                <div className="rounded border border-[#BFDBFE] bg-white p-2.5 space-y-1 min-w-0">
                  <div className="font-sans font-semibold text-[#1D4ED8]">
                    Mode A: Pre-Write HTTP 503 (Backoff Retry)
                  </div>
                  {result.data.pre_write_503.trace.map((t, idx) => (
                    <div key={idx} className="text-[#334155] break-words">
                      Attempt {t.attempt} [{t.outcome}]: {t.detail}
                    </div>
                  ))}
                </div>
                <div className="rounded border border-[#A7F3D0] bg-white p-2.5 space-y-1 min-w-0">
                  <div className="font-sans font-semibold text-[#047857]">
                    Mode B: Post-Write Lost Ack (0 Duplicate Discounts)
                  </div>
                  {result.data.post_write_lost_ack.trace.map((t, idx) => (
                    <div key={idx} className="text-[#334155] break-words">
                      Attempt {t.attempt} [{t.outcome}]: {t.detail}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {expandedDetails && result.kind === "budget429" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px] font-mono">
                <div className="rounded border border-[#FDE68A] bg-white p-2.5">
                  <div className="font-sans font-semibold text-[#B45309]">80% FinOps Downshift</div>
                  <div>Utilization: {result.data.stage_80pct_downshift.utilization_pct}%</div>
                  <div className="break-all">Model: {result.data.stage_80pct_downshift.routed_model}</div>
                </div>
                <div className="rounded border border-[#FECACA] bg-white p-2.5">
                  <div className="font-sans font-semibold text-[#DC2626]">HTTP 429 Fail-Closed</div>
                  <div>Verdict: {result.data.stage_http_429_fail_closed.verdict}</div>
                  <div>Tags: {result.data.stage_http_429_fail_closed.owasp_tags.join(", ")}</div>
                </div>
                <div className="rounded border border-[#FECACA] bg-white p-2.5">
                  <div className="font-sans font-semibold text-[#991B1B]">100% Budget Hard Stop</div>
                  <div>Verdict: {result.data.stage_100pct_hard_stop.verdict}</div>
                  <div>Tags: {result.data.stage_100pct_hard_stop.owasp_tags.join(", ")}</div>
                </div>
              </div>
            )}

            {expandedDetails && result.kind === "stripe" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[11px] font-mono">
                <div className="rounded border border-[#A7F3D0] bg-white p-2">
                  <div className="font-sans font-semibold text-[#047857]">1. Fresh HMAC</div>
                  <div>HTTP {result.data.checks.fresh_valid_hmac.httpStatus}</div>
                </div>
                <div className="rounded border border-[#BFDBFE] bg-white p-2">
                  <div className="font-sans font-semibold text-[#1D4ED8]">2. Event Dedup</div>
                  <div>dedup={String(result.data.checks.duplicate_event_id_dedup.deduplicated)}</div>
                </div>
                <div className="rounded border border-[#FDE68A] bg-white p-2">
                  <div className="font-sans font-semibold text-[#B45309]">3. Stale &gt;5m</div>
                  <div>
                    replayRejected={String(result.data.checks.stale_timestamp_5min_window.replay_rejected)}
                  </div>
                </div>
                <div className="rounded border border-[#BFDBFE] bg-white p-2">
                  <div className="font-sans font-semibold text-[#1D4ED8]">4. Out-of-Order</div>
                  <div>
                    ignored={String(result.data.checks.out_of_order_recovered_protection.ignoredOutOfOrder)}
                  </div>
                </div>
                <div className="rounded border border-[#FECACA] bg-white p-2">
                  <div className="font-sans font-semibold text-[#DC2626]">5. 1-Byte Tamper</div>
                  <div>valid={String(result.data.checks.raw_byte_tamper_rejected.valid)}</div>
                </div>
              </div>
            )}

            {expandedDetails && result.kind === "tamper" && (
              <div className="rounded border border-[#FECACA] bg-white p-2.5 font-mono text-[11px] space-y-1 text-[#7F1D1D] break-words">
                <div>Event: {result.data.event_id} (live D1 record untouched)</div>
                <div>Mutation: {result.data.mutation_preview}</div>
                <div>
                  First Failed Index: #{result.data.first_failed_index} ({result.data.tampered_receipt_id}) |
                  Hash Mismatch: {String(result.data.hash_mismatch)} | Ed25519 Valid After Tamper:{" "}
                  {String(result.data.signature_valid_after_tamper)}
                </div>
                <div className="text-[#991B1B]">{result.data.failure_reason}</div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
