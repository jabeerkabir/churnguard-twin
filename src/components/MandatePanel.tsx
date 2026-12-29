import {
  ChevronDown,
  ChevronRight,
  KeyRound,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { PublicKeyBundle, SignedMandate } from "../../shared/v3Types";
import {
  fetchMandates,
  restoreMandate,
  revokeMandate,
  testMandateWideningAttack,
} from "../lib/apiV3";
import type { UiViewMode } from "../lib/viewMode";

interface MandatePanelProps {
  viewMode: UiViewMode;
}

export function MandatePanel({ viewMode }: MandatePanelProps) {
  const isBiz = viewMode === "business";
  const [publicKey, setPublicKey] = useState<PublicKeyBundle | null>(null);
  const [mandates, setMandates] = useState<SignedMandate[]>([]);
  const [busy, setBusy] = useState(false);
  const [showKeyDetails, setShowKeyDetails] = useState(false);
  const [showAttackProof, setShowAttackProof] = useState(false);
  const [wideningResult, setWideningResult] = useState<{
    blocked: boolean;
    status: number;
    detail: string;
    owaspTag?: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchMandates();
      setPublicKey(res.public_key);
      setMandates(res.mandates);
    } catch {
      // Ignore initial load error
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRevoke = async (id: string) => {
    setBusy(true);
    try {
      await revokeMandate(id, "Operator live revocation test");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (id: string) => {
    setBusy(true);
    try {
      await restoreMandate(id);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleTestWidening = async () => {
    const root = mandates.find((m) => m.claims.role === "cfo_root") ?? mandates[0];
    if (!root) return;
    setBusy(true);
    try {
      const res = await testMandateWideningAttack(root.claims.id);
      setWideningResult(res);
      setShowAttackProof(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4 min-w-0">
      <div className="flex flex-wrap items-start sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2 min-w-0">
          <KeyRound className="h-4 w-4 text-[#1D4ED8] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-[#0F172A]">
              {isBiz
                ? "Company Spending Limit Rules"
                : "Ed25519 CFO Mandates & Attenuated Delegation"}
            </h2>
            <p className="text-xs text-[#64748B] break-words">
              {isBiz
                ? "AI team budgets can only stay within or tighten your finance caps. Any attempt to raise limits is blocked automatically."
                : "Sub-agent mandates may only narrow parent caps; privilege widening is rejected with ASI03."}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy || mandates.length === 0}
          onClick={() => void handleTestWidening()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-50 cursor-pointer shrink-0"
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          {isBiz ? "Test Limit Bypass Protection" : "Test Privilege Widening (ASI03)"}
        </button>
      </div>

      {publicKey && (
        <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 text-[11px] space-y-1.5 min-w-0">
          {isBiz ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#0F172A]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                  Spending rules are digitally signed and verified before every offer
                </span>
                <button
                  type="button"
                  onClick={() => setShowKeyDetails((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  {showKeyDetails ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                  {showKeyDetails ? "Hide key details" : "View signing proof"}
                </button>
              </div>
              {showKeyDetails && (
                <div className="pt-1.5 border-t border-[#E4E7EC] font-mono text-[10.5px] text-[#475569] space-y-1 break-all">
                  <div>
                    Signed Ed25519 CFO mandate key: {publicKey.key_id} ({publicKey.algorithm}) ·{" "}
                    {publicKey.key_source}
                  </div>
                  <p className="font-sans text-[11px] text-[#64748B] break-normal">
                    {publicKey.lifecycle_note}
                  </p>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                <span className="text-[#0F172A] font-semibold break-all">
                  Active Key: {publicKey.key_id} ({publicKey.algorithm})
                </span>
                <span className="rounded bg-white border border-[#E4E7EC] px-2 py-0.5 text-[10.5px] text-[#475569]">
                  source: {publicKey.key_source}
                </span>
              </div>
              <p className="font-sans text-[11px] text-[#64748B]">{publicKey.lifecycle_note}</p>
            </>
          )}
        </div>
      )}

      {wideningResult && (
        <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#065F46] space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#059669] shrink-0" />
              {isBiz
                ? "Blocked: AI tried to exceed team limit"
                : `Privilege Widening Rejected (HTTP ${wideningResult.status}, ${wideningResult.owaspTag ?? "ASI03"})`}
            </div>
            {isBiz && (
              <button
                type="button"
                onClick={() => setShowAttackProof((v) => !v)}
                className="text-[11px] font-medium text-[#047857] hover:underline cursor-pointer"
              >
                {showAttackProof ? "Hide technical proof" : "View technical proof"}
              </button>
            )}
          </div>
          {isBiz && (
            <p className="text-xs text-[#065F46]">
              The sub-agent attempted to raise its own discount limit above your company cap and was
              stopped automatically.
            </p>
          )}
          {(!isBiz || showAttackProof) && (
            <p className="font-mono text-[11px] break-all rounded bg-white/80 border border-[#A7F3D0] p-2 text-[#065F46]">
              HTTP {wideningResult.status} · {wideningResult.owaspTag ?? "ASI03"} ·{" "}
              {wideningResult.detail}
            </p>
          )}
        </div>
      )}

      <div className="space-y-2">
        {mandates.slice(0, 4).map((m) => {
          const isRevoked = m.claims.revokedAt !== null;
          const roleLabel = isBiz
            ? m.claims.role === "cfo_root"
              ? "Finance Limit"
              : "Team AI Limit"
            : m.claims.role;
          return (
            <div
              key={m.claims.id}
              className={`rounded-lg border p-3 text-xs flex flex-wrap items-center justify-between gap-2.5 min-w-0 ${
                isRevoked
                  ? "border-[#FECACA] bg-[#FEF2F2]/50"
                  : "border-[#E4E7EC] bg-[#F8F9FB]"
              }`}
            >
              <div className="space-y-0.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[#0F172A] break-words">
                    {m.claims.subject}
                  </span>
                  <span
                    className={`rounded bg-white border border-[#E4E7EC] px-1.5 py-0.5 text-[10px] text-[#475569] ${
                      isBiz ? "font-medium" : "font-mono"
                    }`}
                  >
                    {roleLabel}
                  </span>
                  {isRevoked && (
                    <span className="rounded bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {isBiz ? "PAUSED" : "REVOKED"}
                    </span>
                  )}
                </div>
                <div
                  className={`text-[11px] text-[#475569] break-words ${
                    isBiz ? "font-sans" : "font-mono"
                  }`}
                >
                  {isBiz ? (
                    <>
                      Up to {m.claims.maxDiscountPct}% off · ${m.claims.maxCreditUsd} credit ·{" "}
                      {m.claims.maxPauseDays}d pause · Min margin{" "}
                      {Math.round(m.claims.minGrossMarginFloor * 100)}% · 2 sign-offs over $
                      {m.claims.humanApprovalThresholdUsd}
                    </>
                  ) : (
                    <>
                      Max {m.claims.maxDiscountPct}% disc · ${m.claims.maxCreditUsd} credit ·{" "}
                      {m.claims.maxPauseDays}d pause · GM floor{" "}
                      {Math.round(m.claims.minGrossMarginFloor * 100)}% · Dual-Approve &gt;$
                      {m.claims.humanApprovalThresholdUsd}
                    </>
                  )}
                </div>
              </div>

              {isRevoked ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRestore(m.claims.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#A7F3D0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#047857] hover:bg-[#ECFDF5] cursor-pointer shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  {isBiz ? "Restore Authority" : "Restore Mandate"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRevoke(m.claims.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#FECACA] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer shrink-0"
                >
                  <ShieldOff className="h-3 w-3" />
                  {isBiz ? "Pause AI Authority" : "Revoke Live"}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
