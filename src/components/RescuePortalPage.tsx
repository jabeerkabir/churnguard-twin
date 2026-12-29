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
        <div className="text-xs font-medium text-[#64748B]">
          Loading your personalized account options...
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] text-[#0F172A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-[#E4E7EC] bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-[#DC2626]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <h1 className="font-display text-base font-semibold">This Link Is Unavailable</h1>
          </div>
          <p className="text-sm text-[#475569]">{error}</p>
          <button
            type="button"
            onClick={() => onNavigateHome()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Return to Workspace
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
  const discountedMonthlyPrice =
    details.discount_pct > 0
      ? Math.round(customer.mrr * (1 - details.discount_pct / 100))
      : customer.mrr;

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#0F172A] py-5 sm:py-10 px-3.5 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-5 sm:space-y-6 min-w-0">
        {/* Top Bar (Warm, minimal, mobile-friendly) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="h-4 w-4 text-[#34D399]" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-tight text-[#0F172A] truncate">
                Member Account Options
              </div>
              <div className="text-[11px] text-[#64748B] truncate">
                Prepared for {customer.company}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateHome()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white px-3 py-2 min-h-[40px] text-xs font-medium text-[#475569] hover:bg-[#F1F5F9] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </button>
        </div>

        {/* Main Customer Card */}
        <div className="rounded-2xl border border-[#E4E7EC] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)] overflow-hidden">
          <div className="border-b border-[#E4E7EC] bg-[#F8F9FB] px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Building2 className="h-4 w-4 text-[#64748B] shrink-0" />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold text-[#0F172A] break-words">
                  {customer.company}
                </div>
                <div className="text-xs text-[#64748B] break-words">
                  Hi {customer.name} · {customer.plan} plan (${customer.mrr.toLocaleString()}/mo)
                </div>
              </div>
            </div>

            {revisionSent ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] px-2.5 py-1 text-xs font-semibold text-[#1D4ED8]">
                Request Received
              </span>
            ) : isAccepted ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 py-1 text-xs font-semibold text-[#059669]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Confirmed · Account Active
              </span>
            ) : isPendingApproval ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] px-2.5 py-1 text-xs font-semibold text-[#D97706]">
                <Clock className="h-3.5 w-3.5" />
                Finalizing Your Option
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#E4E7EC] px-2.5 py-1 text-xs font-medium text-[#334155]">
                Tailored For Your Team
              </span>
            )}
          </div>

          <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
            {/* Warm Customer Intro */}
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
                Before you go
              </p>
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#0F172A] break-words">
                {offer.offer_title}
              </h1>
              <p className="text-sm text-[#475569] leading-relaxed break-words">
                Here is a simple way to adjust your plan or pause billing without losing your team's
                setup, history, or integrations. {offer.offer_summary}
              </p>
            </div>

            {/* Plain Monthly Pricing Terms Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
              <div className="rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-3.5">
                <div className="text-[11px] font-semibold text-[#64748B]">
                  Your Monthly Rate
                </div>
                <div className="mt-1 font-display text-lg font-bold text-[#0F172A]">
                  ${discountedMonthlyPrice.toLocaleString()}/mo
                </div>
                <div className="text-[11px] text-[#64748B]">
                  {details.discount_pct > 0
                    ? `${details.discount_pct}% off $${customer.mrr.toLocaleString()}/mo for 3 months`
                    : `Standard ${customer.plan} rate`}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-3.5">
                <div className="text-[11px] font-semibold text-[#64748B]">
                  Billing Pause
                </div>
                <div className="mt-1 font-display text-lg font-bold text-[#0F172A]">
                  {details.pause_days > 0 ? `${details.pause_days} days` : "No pause needed"}
                </div>
                <div className="text-[11px] text-[#64748B]">
                  {details.pause_days > 0
                    ? "Your workspace and data stay safe"
                    : "Continuous access with no downtime"}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-3.5">
                <div className="text-[11px] font-semibold text-[#64748B]">
                  Invoice Credit
                </div>
                <div className="mt-1 font-display text-lg font-bold text-[#0F172A]">
                  {details.credit_usd > 0 ? `$${details.credit_usd.toLocaleString()}` : "$0"}
                </div>
                <div className="text-[11px] text-[#64748B]">
                  {details.credit_usd > 0
                    ? "Applied directly to your next bill"
                    : "No credit adjustment included"}
                </div>
              </div>
            </div>

            {details.non_monetary_commitments.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold text-[#334155]">
                  Included With Your Plan
                </h2>
                <ul className="space-y-2">
                  {details.non_monetary_commitments.map((item, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 rounded-xl border border-[#E4E7EC] bg-white p-3 text-sm text-[#1E293B]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669] mt-0.5" />
                      <span className="break-words min-w-0">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-4 space-y-1.5">
              <div className="text-xs font-semibold text-[#334155]">
                A quick note from your account team
              </div>
              <p className="text-sm leading-relaxed text-[#475569] whitespace-pre-line break-words">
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
                  We Received Your Note
                </div>
                <p className="text-xs text-[#1E40AF] leading-relaxed">
                  Your account specialist has your request and is putting together updated options
                  for {customer.company}. We will follow up right away.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateHome(revisionEventId ?? undefined)}
                  className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white hover:bg-[#1E293B] cursor-pointer"
                >
                  Return to Dashboard
                </button>
              </div>
            ) : isAccepted ? (
              <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-5 text-center space-y-2">
                <CheckCircle2 className="h-8 w-8 text-[#059669] mx-auto" />
                <div className="font-display text-base font-bold text-[#064E3B]">
                  You Are All Set - Your Account Stays Active
                </div>
                <p className="text-xs text-[#065F46] leading-relaxed">
                  Confirmed on{" "}
                  {offer.accepted_at
                    ? new Date(offer.accepted_at).toLocaleString()
                    : "just now"}
                  . Your updated billing terms are active immediately, and your team's setup will
                  continue without interruption.
                </p>
              </div>
            ) : isPendingApproval ? (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-center space-y-1.5">
                <div className="text-sm font-semibold text-[#92400E]">
                  Your Account Specialist Is Finalizing This Option
                </div>
                <p className="text-xs text-[#B45309] leading-relaxed">
                  This custom package is awaiting final sign-off from our billing team. Once
                  confirmed, you can activate it right here with a single tap.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={accepting}
                  onClick={() => void handleAccept()}
                  className="w-full min-h-[48px] rounded-xl bg-[#0F172A] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {accepting
                    ? "Confirming Your Plan..."
                    : "Confirm & Keep My Account Active"}
                </button>

                {!showRevisionBox ? (
                  <button
                    type="button"
                    onClick={() => setShowRevisionBox(true)}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E4E7EC] bg-white px-4 py-2.5 text-xs font-medium text-[#475569] hover:bg-[#F8F9FB] hover:text-[#0F172A] transition-colors cursor-pointer"
                  >
                    <MessageSquareReply className="h-3.5 w-3.5" />
                    Need different terms? Let us know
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
                      What would make this plan work better for {customer.company}?
                    </label>
                    <textarea
                      id="revision-input"
                      rows={3}
                      value={revisionNote}
                      onChange={(e) => setRevisionNote(e.target.value)}
                      placeholder="e.g., A 14-day billing pause while our team wraps up Q1 planning would help us stay."
                      className="w-full rounded-lg border border-[#E4E7EC] bg-white p-2.5 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRevisionBox(false)}
                        className="rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-2 min-h-[40px] text-xs font-medium text-[#475569] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingRevision || revisionNote.trim().length < 8}
                        className="rounded-lg bg-[#1D4ED8] px-4 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                      >
                        {submittingRevision ? "Sending..." : "Send Request"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>

        <p className="text-center text-xs text-[#94A3B8]">
          No surprise charges. Questions about your plan? Your account team is always happy to help.
        </p>
      </div>
    </div>
  );
}
