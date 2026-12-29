import { RotateCcw, ShieldAlert, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { PolicyConfig, UpdatePolicyInput } from "../../shared/types";

interface PolicyDrawerProps {
  open: boolean;
  policy: PolicyConfig;
  canResimulate: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (patch: UpdatePolicyInput, resimulateAfter: boolean) => Promise<boolean>;
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function parseDraft(raw: string, fallback: number, min: number, max: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return fallback;
  return clampInt(num, min, max);
}

export function PolicyDrawer({
  open,
  policy,
  canResimulate,
  saving,
  onClose,
  onSave,
}: PolicyDrawerProps) {
  const [discountText, setDiscountText] = useState(String(policy.max_discount_pct));
  const [pauseText, setPauseText] = useState(String(policy.max_pause_days));
  const [creditText, setCreditText] = useState(String(policy.max_credit_usd));
  const [approvalText, setApprovalText] = useState(String(policy.approval_mrr_threshold));
  const [maxRounds, setMaxRounds] = useState(policy.max_rounds);
  const [riskText, setRiskText] = useState(String(policy.risk_exit_threshold));

  useEffect(() => {
    setDiscountText(String(policy.max_discount_pct));
    setPauseText(String(policy.max_pause_days));
    setCreditText(String(policy.max_credit_usd));
    setApprovalText(String(policy.approval_mrr_threshold));
    setMaxRounds(policy.max_rounds);
    setRiskText(String(policy.risk_exit_threshold));
  }, [policy, open]);

  if (!open) return null;

  const maxDiscount = parseDraft(discountText, policy.max_discount_pct, 0, 50);
  const maxPause = parseDraft(pauseText, policy.max_pause_days, 0, 30);
  const maxCredit = parseDraft(creditText, policy.max_credit_usd, 0, 1000);
  const approvalThreshold = parseDraft(approvalText, policy.approval_mrr_threshold, 0, 50000);
  const riskThreshold = parseDraft(riskText, policy.risk_exit_threshold, 10, 60);

  const buildPatch = (): UpdatePolicyInput => ({
    max_discount_pct: maxDiscount,
    max_pause_days: maxPause,
    max_credit_usd: maxCredit,
    approval_mrr_threshold: approvalThreshold,
    max_rounds: clampInt(maxRounds, 1, 3),
    risk_exit_threshold: riskThreshold,
  });

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/25">
      <div className="flex h-full w-full max-w-md flex-col border-l border-[#E4E7EC] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#1D4ED8]" />
            <div>
              <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                Policy Governor Guardrails
              </h2>
              <p className="text-xs text-[#64748B]">
                Drag sliders or type exact numbers - enforced deterministically on every turn
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F8F9FB] hover:text-[#0F172A] cursor-pointer"
            aria-label="Close policy drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] flex items-start gap-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#D97706] mt-0.5" />
            <div className="space-y-2">
              <p className="leading-relaxed">
                Tighten caps below and re-simulate any account to watch the Governor{" "}
                <strong>deterministically veto</strong> out-of-policy discounts and force
                non-monetary auto-repair.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDiscountText("10");
                    setPauseText("7");
                    setCreditText("100");
                    setApprovalText("1000");
                    setMaxRounds(3);
                    setRiskText("25");
                  }}
                  className="rounded-md border border-[#F59E0B] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#B45309] hover:bg-[#FEF3C7] cursor-pointer"
                >
                  Strict CFO Cap (10% / $100)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscountText("25");
                    setPauseText("14");
                    setCreditText("200");
                    setApprovalText("2500");
                    setMaxRounds(3);
                    setRiskText("25");
                  }}
                  className="rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-[11px] font-medium text-[#334155] hover:bg-[#F8F9FB] cursor-pointer"
                >
                  Standard Caps
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {/* Max Discount Cap */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="drawer-discount-num" className="text-[#0F172A] font-medium">
                  Max Discount Cap (0-50%)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    id="drawer-discount-num"
                    type="number"
                    min={0}
                    max={50}
                    value={discountText}
                    onChange={(e) => setDiscountText(e.target.value)}
                    onBlur={() => setDiscountText(String(maxDiscount))}
                    className="w-16 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-right font-mono text-xs font-semibold text-[#1D4ED8] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                  <span className="font-mono text-xs text-[#64748B]">%</span>
                </div>
              </div>
              <input
                type="range"
                aria-label="Max Discount Cap slider"
                min={0}
                max={50}
                step={1}
                value={maxDiscount}
                onChange={(e) => setDiscountText(e.target.value)}
                className="w-full accent-[#1D4ED8]"
              />
            </div>

            {/* Max Billing Pause */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="drawer-pause-num" className="text-[#0F172A] font-medium">
                  Max Billing Pause (0-30 days)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    id="drawer-pause-num"
                    type="number"
                    min={0}
                    max={30}
                    value={pauseText}
                    onChange={(e) => setPauseText(e.target.value)}
                    onBlur={() => setPauseText(String(maxPause))}
                    className="w-16 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-right font-mono text-xs font-semibold text-[#1D4ED8] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                  <span className="font-mono text-xs text-[#64748B]">d</span>
                </div>
              </div>
              <input
                type="range"
                aria-label="Max Billing Pause slider"
                min={0}
                max={30}
                step={1}
                value={maxPause}
                onChange={(e) => setPauseText(e.target.value)}
                className="w-full accent-[#1D4ED8]"
              />
            </div>

            {/* Max Account Credit */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="drawer-credit-num" className="text-[#0F172A] font-medium">
                  Max Account Credit ($0-$1,000)
                </label>
                <div className="flex items-center gap-1">
                  <span className="font-mono text-xs text-[#64748B]">$</span>
                  <input
                    id="drawer-credit-num"
                    type="number"
                    min={0}
                    max={1000}
                    value={creditText}
                    onChange={(e) => setCreditText(e.target.value)}
                    onBlur={() => setCreditText(String(maxCredit))}
                    className="w-20 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-right font-mono text-xs font-semibold text-[#1D4ED8] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
              <input
                type="range"
                aria-label="Max Account Credit slider"
                min={0}
                max={1000}
                step={25}
                value={maxCredit}
                onChange={(e) => setCreditText(e.target.value)}
                className="w-full accent-[#1D4ED8]"
              />
            </div>

            {/* Enterprise MRR Review Threshold */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="drawer-mrr-num" className="text-[#0F172A] font-medium">
                  Enterprise MRR Review Gate
                </label>
                <div className="flex items-center gap-1">
                  <span className="font-mono text-xs text-[#64748B]">$</span>
                  <input
                    id="drawer-mrr-num"
                    type="number"
                    min={0}
                    max={50000}
                    value={approvalText}
                    onChange={(e) => setApprovalText(e.target.value)}
                    onBlur={() => setApprovalText(String(approvalThreshold))}
                    className="w-24 rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-2 py-0.5 text-right font-mono text-xs font-semibold text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                  <span className="font-mono text-[11px] text-[#64748B]">/mo</span>
                </div>
              </div>
              <input
                type="range"
                aria-label="Enterprise MRR Review Threshold slider"
                min={0}
                max={10000}
                step={250}
                value={Math.min(10000, approvalThreshold)}
                onChange={(e) => setApprovalText(e.target.value)}
                className="w-full accent-[#0F172A]"
              />
            </div>

            {/* Hard Round Budget + Editable Safe Exit Threshold */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3">
                <label
                  htmlFor="policy-max-rounds"
                  className="block text-[11px] font-medium text-[#475569] mb-1.5"
                >
                  Hard Round Budget
                </label>
                <select
                  id="policy-max-rounds"
                  value={maxRounds}
                  onChange={(e) => setMaxRounds(Number(e.target.value))}
                  className="w-full rounded-md border border-[#E4E7EC] bg-white px-2 py-1 font-mono text-xs text-[#0F172A]"
                >
                  <option value={1}>1 Round</option>
                  <option value={2}>2 Rounds</option>
                  <option value={3}>3 Rounds (Max)</option>
                </select>
              </div>
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3">
                <label
                  htmlFor="policy-exit-threshold"
                  className="block text-[11px] font-medium text-[#475569] mb-1.5"
                >
                  Safe Exit Risk (10-60%)
                </label>
                <div className="flex items-center gap-1">
                  <span className="font-mono text-xs text-[#64748B]">≤</span>
                  <input
                    id="policy-exit-threshold"
                    type="number"
                    min={10}
                    max={60}
                    value={riskText}
                    onChange={(e) => setRiskText(e.target.value)}
                    onBlur={() => setRiskText(String(riskThreshold))}
                    className="w-full rounded-md border border-[#E4E7EC] bg-white px-2 py-1 font-mono text-xs text-[#0F172A]"
                  />
                  <span className="font-mono text-xs text-[#64748B]">%</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-[#E4E7EC] p-4 flex flex-col gap-2 bg-[#F8F9FB]">
          {canResimulate && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSave(buildPatch(), true)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {saving ? "Applying..." : "Save Policy & Re-Simulate Active Account"}
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave(buildPatch(), false)}
            className="w-full rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-50 transition-colors cursor-pointer"
          >
            Save Policy Only
          </button>
        </div>
      </div>
    </div>
  );
}
