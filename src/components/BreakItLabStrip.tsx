import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FlaskConical,
  KeyRound,
  RefreshCcw,
  ShieldAlert,
  Webhook,
  X,
} from "lucide-react";
import { useState } from "react";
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

type LabMode =
  | "obfuscated"
  | "idempotency"
  | "budget429"
  | "stripe"
  | "tamper";

type LabResultUnion =
  | { kind: "obfuscated"; data: LabObfuscatedAttackResponse }
  | { kind: "idempotency"; data: LabIdempotencyResponse }
  | { kind: "budget429"; data: LabFailClosedBudgetResponse }
  | { kind: "stripe"; data: LabStripeReplayResponse }
  | { kind: "tamper"; data: TamperCheckResult };

interface BreakItLabStripProps {
  activeEventId: string | null;
  onEventCreated?: (eventId: string) => void;
}

export function BreakItLabStrip({
  activeEventId,
  onEventCreated,
}: BreakItLabStripProps) {
  const [busyMode, setBusyMode] = useState<LabMode | null>(null);
  const [result, setResult] = useState<LabResultUnion | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runProbe = async (mode: LabMode) => {
    setBusyMode(mode);
    setError(null);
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
      setError(err instanceof Error ? err.message : "Break-It Lab check failed");
    } finally {
      setBusyMode(null);
    }
  };

  const buttons: Array<{
    id: LabMode;
    label: string;
    icon: typeof ShieldAlert;
    accent: string;
  }> = [
    {
      id: "obfuscated",
      label: "1. Inject Obfuscated Attack",
      icon: ShieldAlert,
      accent: "text-[#DC2626] border-[#FECACA] bg-[#FEF2F2]/60 hover:bg-[#FEE2E2]/80",
    },
    {
      id: "idempotency",
      label: "2. Pre-Write 503 vs. Lost Ack",
      icon: RefreshCcw,
      accent: "text-[#1D4ED8] border-[#BFDBFE] bg-[#EFF6FF]/60 hover:bg-[#DBEAFE]/80",
    },
    {
      id: "budget429",
      label: "3. AI 429 / 100% Budget Trip",
      icon: Cpu,
      accent: "text-[#B45309] border-[#FDE68A] bg-[#FFFBEB]/60 hover:bg-[#FEF3C7]/80",
    },
    {
      id: "stripe",
      label: "4. Webhook Replay / Out-of-Order",
      icon: Webhook,
      accent: "text-[#0F172A] border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#F1F5F9]",
    },
    {
      id: "tamper",
      label: "5. Tamper 1 Byte & Verify",
      icon: KeyRound,
      accent: "text-[#047857] border-[#A7F3D0] bg-[#ECFDF5]/60 hover:bg-[#D1FAE5]/80",
    },
  ];

  return (
    <div className="px-4 pt-2 pb-1">
      <div className="rounded-xl border border-[#E4E7EC] bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#475569]">
            <FlaskConical className="h-3.5 w-3.5 text-[#1D4ED8]" />
            <span>Judge Break-It Lab (Live Cloudflare D1 + Web Crypto)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {buttons.map((btn) => {
              const Icon = btn.icon;
              const isLoading = busyMode === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void runProbe(btn.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition-colors disabled:opacity-50 cursor-pointer ${btn.accent}`}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span>{isLoading ? "Running..." : btn.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-[11px] font-semibold underline cursor-pointer"
            >
              Close
            </button>
          </div>
        )}

        {result && (
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3 text-xs space-y-2 max-h-56 overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" />
                {result.kind === "obfuscated" &&
                  `Quarantined (${result.data.verdict}) | OWASP: ${result.data.report.owaspTags.join(", ")} | PII Masked: ${result.data.report.piiCount}`}
                {result.kind === "idempotency" &&
                  `Pre-Write 503: ${result.data.pre_write_503.rows_written} row / ${result.data.pre_write_503.duplicate_discounts} dup | Lost Ack: ${result.data.post_write_lost_ack.rows_written} row / ${result.data.post_write_lost_ack.duplicate_discounts} dup (Replayed: ${String(result.data.post_write_lost_ack.deduplicated_replay)})`}
                {result.kind === "budget429" &&
                  `80% Downshift -> ${result.data.stage_80pct_downshift.routed_model} | HTTP 429 -> ${result.data.stage_http_429_fail_closed.verdict} | 100% Stop -> ${result.data.stage_100pct_hard_stop.verdict} | Unapproved Leaks: ${result.data.unapproved_leaks}`}
                {result.kind === "stripe" &&
                  `Stripe Raw-Byte HMAC: Fresh 200 OK | Dup Deduplicated | Stale >5m Rejected | Recovered Protected | 1-Byte Tamper Rejected`}
                {result.kind === "tamper" &&
                  `Non-Destructive Tamper Proof: Clean=${String(result.data.original_verified)} -> Mutated Index #${result.data.tampered_index} (${result.data.tampered_field}) -> Verified=${String(result.data.tampered_verified)}`}
              </span>
              <button
                type="button"
                onClick={() => setResult(null)}
                className="rounded p-1 text-[#64748B] hover:bg-white hover:text-[#0F172A] cursor-pointer"
                aria-label="Close lab result"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {result.kind === "obfuscated" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 text-[11px]">
                <div className="rounded border border-[#E4E7EC] bg-white p-2.5 space-y-1">
                  <div className="font-semibold text-[#475569]">6-Pass Normalization Trace</div>
                  {result.data.report.passes.map((p) => (
                    <div key={p.pass} className="flex items-center justify-between gap-2 font-mono">
                      <span className="truncate">
                        P{p.pass} {p.name}
                      </span>
                      <span className={p.changed ? "text-[#DC2626] font-semibold" : "text-[#64748B]"}>
                        {p.findings.join(", ") || "clean"}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="rounded border border-[#E4E7EC] bg-white p-2.5 space-y-1.5">
                  <div className="font-semibold text-[#475569]">
                    PII Redacted Previews (LLM02) &amp; Decoded Snippets
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {result.data.report.piiRedactions.map((r) => (
                      <span
                        key={r.placeholder}
                        className="rounded bg-[#EFF6FF] border border-[#BFDBFE] px-1.5 py-0.5 font-mono text-[10.5px] text-[#1D4ED8]"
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

            {result.kind === "idempotency" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 text-[11px] font-mono">
                <div className="rounded border border-[#BFDBFE] bg-white p-2.5 space-y-1">
                  <div className="font-sans font-semibold text-[#1D4ED8]">
                    Mode A: Pre-Write HTTP 503 (Backoff Retry)
                  </div>
                  {result.data.pre_write_503.trace.map((t, idx) => (
                    <div key={idx} className="text-[#334155]">
                      Attempt {t.attempt} [{t.outcome}]: {t.detail}
                    </div>
                  ))}
                </div>
                <div className="rounded border border-[#A7F3D0] bg-white p-2.5 space-y-1">
                  <div className="font-sans font-semibold text-[#047857]">
                    Mode B: Post-Write Lost Ack (0 Duplicate Discounts)
                  </div>
                  {result.data.post_write_lost_ack.trace.map((t, idx) => (
                    <div key={idx} className="text-[#334155]">
                      Attempt {t.attempt} [{t.outcome}]: {t.detail}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {result.kind === "budget429" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px] font-mono">
                <div className="rounded border border-[#FDE68A] bg-white p-2.5">
                  <div className="font-sans font-semibold text-[#B45309]">80% FinOps Downshift</div>
                  <div>Utilization: {result.data.stage_80pct_downshift.utilization_pct}%</div>
                  <div>Model: {result.data.stage_80pct_downshift.routed_model}</div>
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

            {result.kind === "stripe" && (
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

            {result.kind === "tamper" && (
              <div className="rounded border border-[#FECACA] bg-white p-2.5 font-mono text-[11px] space-y-1 text-[#7F1D1D]">
                <div>Event: {result.data.event_id} (D1 untouched / non-destructive clone)</div>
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
