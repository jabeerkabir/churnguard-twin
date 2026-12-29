import { KeyRound, RotateCcw, ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { PublicKeyBundle, SignedMandate } from "../../shared/v3Types";
import {
  fetchMandates,
  restoreMandate,
  revokeMandate,
  testMandateWideningAttack,
} from "../lib/apiV3";

export function MandatePanel() {
  const [publicKey, setPublicKey] = useState<PublicKeyBundle | null>(null);
  const [mandates, setMandates] = useState<SignedMandate[]>([]);
  const [busy, setBusy] = useState(false);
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
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#1D4ED8]" />
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F172A]">
              Ed25519 CFO Mandates &amp; Attenuated Delegation
            </h2>
            <p className="text-xs text-[#64748B]">
              Sub-agent mandates may only narrow parent caps; privilege widening is rejected with ASI03.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy || mandates.length === 0}
          onClick={() => void handleTestWidening()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-50 cursor-pointer"
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          Test Privilege Widening (ASI03)
        </button>
      </div>

      {publicKey && (
        <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 text-[11px] font-mono space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#0F172A] font-semibold">
              Active Key: {publicKey.key_id} ({publicKey.algorithm})
            </span>
            <span className="rounded bg-white border border-[#E4E7EC] px-2 py-0.5 text-[10.5px] text-[#475569]">
              source: {publicKey.key_source}
            </span>
          </div>
          <p className="font-sans text-[11px] text-[#64748B]">{publicKey.lifecycle_note}</p>
        </div>
      )}

      {wideningResult && (
        <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#065F46] space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[#059669]" />
            Privilege Widening Rejected (HTTP {wideningResult.status}, {wideningResult.owaspTag ?? "ASI03"})
          </div>
          <p className="font-mono text-[11px] break-words">{wideningResult.detail}</p>
        </div>
      )}

      <div className="space-y-2">
        {mandates.slice(0, 4).map((m) => {
          const isRevoked = m.claims.revokedAt !== null;
          return (
            <div
              key={m.claims.id}
              className={`rounded-lg border p-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
                isRevoked
                  ? "border-[#FECACA] bg-[#FEF2F2]/50"
                  : "border-[#E4E7EC] bg-[#F8F9FB]"
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#0F172A]">{m.claims.subject}</span>
                  <span className="rounded bg-white border border-[#E4E7EC] px-1.5 py-0.5 font-mono text-[10px] text-[#475569]">
                    {m.claims.role}
                  </span>
                  {isRevoked && (
                    <span className="rounded bg-[#DC2626] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                      REVOKED
                    </span>
                  )}
                </div>
                <div className="font-mono text-[11px] text-[#475569]">
                  Max {m.claims.maxDiscountPct}% disc · ${m.claims.maxCreditUsd} credit ·{" "}
                  {m.claims.maxPauseDays}d pause · GM floor{" "}
                  {Math.round(m.claims.minGrossMarginFloor * 100)}% · Dual-Approve &gt;$
                  {m.claims.humanApprovalThresholdUsd}
                </div>
              </div>

              {isRevoked ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRestore(m.claims.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#A7F3D0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#047857] hover:bg-[#ECFDF5] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restore Mandate
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRevoke(m.claims.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#FECACA] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                >
                  <ShieldOff className="h-3 w-3" />
                  Revoke Live
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
