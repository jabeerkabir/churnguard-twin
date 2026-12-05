import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  MessageSquareReply,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { PublicRescueResponse } from "../../shared/types";
import {
  acceptPublicRescue,
  fetchPublicRescue,
  submitRescueCounterFeedback,
} from "../lib/api";

interface RescuePortalPageProps {
  token: string;
  onNavigateHome: (eventId?: string) => void;
}

export function RescuePortalPage({ token, onNavigateHome }: RescuePortalPageProps) {
  const [data, setData] = useState<PublicRescueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);

  const [showRevisionBox, setShowRevisionBox] = useState(false);
  const [revisionNote, setRevisionNote] = useState("");
  const [submittingRevision, setSubmittingRevision] = useState(false);
  const [revisionEventId, setRevisionEventId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchPublicRescue(token)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load rescue offer");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const notifyWarRoom = (eventType: string) => {
    try {
      const ch = new BroadcastChannel("churnguard_sync");
      ch.postMessage({ type: eventType, token });
      ch.close();
    } catch {
      // Optional
    }
  };

  const handleAccept = async () => {
    if (!data || accepting) return;
    setAccepting(true);
    setError(null);
    try {
      const res = await acceptPublicRescue(token);
      setData((prev) =>
        prev
          ? {
              ...prev,
              offer: res.offer,
              event_status: "recovered",
            }
          : prev
      );
      notifyWarRoom("offer_accepted");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept retention offer");
    } finally {
      setAccepting(false);
    }
  };

  const handleSendRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revisionNote.trim() || submittingRevision) return;
    setSubmittingRevision(true);
    setError(null);
    try {
      const res = await submitRescueCounterFeedback(token, revisionNote.trim());
      setRevisionEventId(res.event_id);
      setShowRevisionBox(false);
      notifyWarRoom("customer_counter_feedback");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit revision request");
    } finally {
      setSubmittingRevision(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] text-[#0F172A] flex items-center justify-center p-6">
        <div className="font-mono text-xs text-[#64748B]">Loading verified customer offer...</div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] text-[#0F172A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-[#E4E7EC] bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-[#DC2626]">
            <AlertCircle className="h-5 w-5" />
            <h1 className="font-display text-base font-semibold">Rescue Offer Unavailable</h1>
          </div>
          <p className="text-sm text-[#475569]">{error}</p>
          <button
            type="button"
            onClick={() => onNavigateHome()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Return to ChurnGuard Twin
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { offer, customer, event_status: eventStatus } = data;
  const details = offer.offer_details;
  const isAccepted = offer.status === "accepted" || eventStatus === "recovered";
  const isPendingApproval = eventStatus === "awaiting_approval";
  const revisionSent = revisionEventId !== null;

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#0F172A] py-6 sm:py-10 px-4 sm:px-6 overflow-x-hidden">
      <div className="max-w-2xl mx-auto space-y-5 sm:space-y-6">
        {/* Top Bar (Mobile-first wrapping) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="h-4 w-4 text-[#34D399]" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-tight text-[#0F172A] truncate">
                ChurnGuard Customer Portal
              </div>
              <div className="font-mono text-[11px] text-[#64748B] truncate">
                /rescue/{offer.token}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateHome()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 min-h-[40px] text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Platform
          </button>
        </div>

        {/* Main Editorial Card */}
        <div className="rounded-xl border border-[#E4E7EC] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="border-b border-[#E4E7EC] bg-[#F8F9FB] px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Building2 className="h-4 w-4 text-[#64748B] shrink-0" />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold text-[#0F172A] break-words">
                  {customer.company}
                </div>
                <div className="text-xs text-[#64748B] break-words">
                  Prepared for {customer.name} · {customer.plan} (${customer.mrr.toLocaleString()}/mo)
                </div>
              </div>
            </div>

            {revisionSent ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] px-2.5 py-1 text-xs font-semibold text-[#1D4ED8]">
                Revision Sent to Account Team
              </span>
            ) : isAccepted ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 py-1 text-xs font-semibold text-[#059669]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Offer Accepted · Active
              </span>
            ) : isPendingApproval ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] px-2.5 py-1 text-xs font-semibold text-[#D97706]">
                <Clock className="h-3.5 w-3.5" />
                Awaiting Operator Release
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-white border border-[#E4E7EC] px-2.5 py-1 font-mono text-[11px] font-medium text-[#334155]">
                POLICY-VERIFIED OFFER
              </span>
            )}
          </div>

          <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
            <div>
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#0F172A] break-words">
                {offer.offer_title}
              </h1>
              <p className="mt-1.5 text-sm text-[#475569] leading-relaxed break-words">
                {offer.offer_summary}
              </p>
            </div>

            {/* Financial Terms Grid — 1-col on 375px mobile, 3-col on sm+ */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3.5">
                <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                  Plan Discount
                </div>
                <div className="mt-1 font-display text-lg font-bold text-[#0F172A] tabular-nums">
                  {details.discount_pct > 0 ? `${details.discount_pct}%` : "0%"}
                </div>
                <div className="text-[11px] text-[#64748B]">
                  {details.discount_pct > 0 ? "Applied for 3 cycles" : "Standard pricing"}
                </div>
              </div>

              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3.5">
                <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                  Billing Pause
                </div>
                <div className="mt-1 font-display text-lg font-bold text-[#0F172A] tabular-nums">
                  {details.pause_days > 0 ? `${details.pause_days} days` : "None"}
                </div>
                <div className="text-[11px] text-[#64748B]">
                  {details.pause_days > 0 ? "Zero service outage" : "Continuous billing"}
                </div>
              </div>

              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3.5">
                <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                  Account Credit
                </div>
                <div className="mt-1 font-display text-lg font-bold text-[#0F172A] tabular-nums">
                  ${details.credit_usd.toLocaleString()}
                </div>
                <div className="text-[11px] text-[#64748B]">
                  {details.credit_usd > 0 ? "Instant invoice credit" : "No credit adjustment"}
                </div>
              </div>
            </div>

            {details.non_monetary_commitments.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B]">
                  Guaranteed Operational Commitments
                </h2>
                <ul className="space-y-2">
                  {details.non_monetary_commitments.map((item, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 rounded-lg border border-[#E4E7EC] bg-white p-3 text-sm text-[#1E293B]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669] mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-4 space-y-1.5">
              <div className="text-xs font-semibold text-[#334155]">
                Note from Your Account Team
              </div>
              <p className="text-sm leading-relaxed text-[#475569] whitespace-pre-line">
                {details.outreach_copy}
              </p>
            </div>

            {error && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#DC2626]">
                {error}
              </div>
            )}

            {revisionSent ? (
              <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-5 text-center space-y-2">
                <MessageSquareReply className="h-7 w-7 text-[#1D4ED8] mx-auto" />
                <div className="font-display text-base font-bold text-[#1E3A8A]">
                  Counter-Feedback Delivered to War Room
                </div>
                <p className="text-xs text-[#1E40AF]">
                  Your revision request has been written to Cloudflare D1 and re-queued for
                  negotiation. Return to the War Room to watch the Strategist adapt to your real
                  objection.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateHome(revisionEventId ?? undefined)}
                  className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white hover:bg-[#1E293B] cursor-pointer"
                >
                  Open War Room to Re-Negotiate
                </button>
              </div>
            ) : isAccepted ? (
              <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-5 text-center space-y-2">
                <CheckCircle2 className="h-8 w-8 text-[#059669] mx-auto" />
                <div className="font-display text-base font-bold text-[#064E3B]">
                  Retention Offer Accepted — Account Active
                </div>
                <p className="text-xs text-[#065F46]">
                  Confirmed on{" "}
                  {offer.accepted_at
                    ? new Date(offer.accepted_at).toLocaleString()
                    : "just now"}
                  . Commitments and billing adjustments have been persisted in D1 and synced to the
                  War Room MRR Saved ledger.
                </p>
              </div>
            ) : isPendingApproval ? (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-center space-y-1.5">
                <div className="text-sm font-semibold text-[#92400E]">
                  Staged in Human-in-the-Loop Approval Mode
                </div>
                <p className="text-xs text-[#B45309]">
                  Return to the War Room and click{" "}
                  <strong>"Approve &amp; Deploy"</strong> to release this portal for customer
                  acceptance.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={accepting}
                  onClick={() => void handleAccept()}
                  className="w-full min-h-[46px] rounded-lg bg-[#0F172A] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {accepting
                    ? "Confirming & Updating Account..."
                    : "Accept Offer & Keep Account Active"}
                </button>

                {!showRevisionBox ? (
                  <button
                    type="button"
                    onClick={() => setShowRevisionBox(true)}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-4 py-2.5 text-xs font-medium text-[#475569] hover:bg-[#F8F9FB] hover:text-[#0F172A] transition-colors cursor-pointer"
                  >
                    <MessageSquareReply className="h-3.5 w-3.5" />
                    Need Different Terms? Request Revision from Account Team
                  </button>
                ) : (
                  <form
                    onSubmit={handleSendRevision}
                    className="rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-4 space-y-3"
                  >
                    <label
                      htmlFor="revision-input"
                      className="block text-xs font-semibold text-[#0F172A]"
                    >
                      Tell us what would make this work for {customer.company}
                    </label>
                    <textarea
                      id="revision-input"
                      rows={3}
                      value={revisionNote}
                      onChange={(e) => setRevisionNote(e.target.value)}
                      placeholder="e.g., We also need a 14-day billing pause until Q1 finance sign-off plus a written engineering RCA."
                      className="w-full rounded-lg border border-[#E4E7EC] bg-white p-2.5 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRevisionBox(false)}
                        className="rounded-lg border border-[#E4E7EC] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingRevision || revisionNote.trim().length < 8}
                        className="rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                      >
                        {submittingRevision ? "Submitting..." : "Send Counter-Objection"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>

        <p className="text-center text-[11px] text-[#94A3B8]">
          Verified against deterministic Policy Governor guardrails · Powered by ChurnGuard Twin on Cloudflare Workers &amp; D1
        </p>
      </div>
    </div>
  );
}
