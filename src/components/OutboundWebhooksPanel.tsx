import { CheckCircle2, Plus, Send, ShieldAlert, Trash2, Webhook } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { OutboundWebhookConfig, OutboundWebhookDelivery } from "../../shared/v3Types";
import {
  createOutboundWebhook,
  deleteOutboundWebhook,
  fetchOutboundWebhooks,
  sendTestOutboundWebhook,
} from "../lib/apiV3";
import type { UiViewMode } from "../lib/viewMode";

interface OutboundWebhooksPanelProps {
  viewMode: UiViewMode;
}

export function OutboundWebhooksPanel({ viewMode }: OutboundWebhooksPanelProps) {
  const isBiz = viewMode === "business";
  const [webhooks, setWebhooks] = useState<OutboundWebhookConfig[]>([]);
  const [deliveries, setDeliveries] = useState<OutboundWebhookDelivery[]>([]);
  const [name, setName] = useState("Team Alerts Webhook");
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchOutboundWebhooks();
      setWebhooks(res.webhooks);
      setDeliveries(res.deliveries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load outbound webhooks");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await createOutboundWebhook({ name: name.trim(), url: url.trim() });
      setUrl("");
      setNotice(
        isBiz
          ? `Connected "${res.webhook.name}". Your webhook notifications are digitally signed and ready to test.`
          : `Registered signed HTTPS webhook (${res.webhook.id}). Signing secret prefix: ${res.signing_secret_preview}`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register webhook");
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async (id: string) => {
    setTestingId(id);
    setError(null);
    setNotice(null);
    try {
      const { delivery } = await sendTestOutboundWebhook(id);
      setNotice(
        delivery.ok
          ? isBiz
            ? `Test alert delivered cleanly (HTTP ${delivery.status_code}) in ${delivery.latency_ms}ms.`
            : `Delivered signed TEST_EVENT (HTTP ${delivery.status_code}) in ${delivery.latency_ms}ms (${delivery.attempts} attempt).`
          : `Delivery failed after ${delivery.attempts} attempt(s): ${delivery.error ?? "network error"}`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test delivery failed");
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await deleteOutboundWebhook(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <Webhook className="h-4 w-4 text-[#1D4ED8] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-[#0F172A]">
              {isBiz
                ? "Instant Alert Webhooks (Slack, Discord, Ops)"
                : "SSRF-Safe Signed Outbound Webhooks"}
            </h2>
            <p className="text-xs text-[#64748B] break-words">
              {isBiz ? (
                <>
                  Paste any HTTPS link (Slack, Discord, or webhook.site) to receive signed live
                  alerts whenever an offer is sent, paused for review, or accepted.
                </>
              ) : (
                <>
                  Paste any HTTPS endpoint (webhook.site, Slack, Discord). Signed with HMAC-SHA256 (
                  <code className="font-mono">X-ChurnGuard-Signature</code>) with 5s timeout &amp;
                  private IP blocklist.
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleAdd} className="space-y-2.5">
        <input
          type="url"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://webhook.site/your-unique-id"
          aria-label="Outbound HTTPS webhook URL"
          className="w-full min-w-0 h-9 rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
        />
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Destination label"
            aria-label="Webhook name"
            className="w-full sm:flex-1 min-w-0 h-9 rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={saving}
            className="h-9 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 text-xs font-semibold text-white hover:bg-[#1E293B] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            {saving ? "Validating..." : "Add Destination"}
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626] flex items-start gap-2 min-w-0">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span className="break-words min-w-0">{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2 text-xs text-[#065F46] flex items-start gap-2 min-w-0">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span className="break-words min-w-0">{notice}</span>
        </div>
      )}

      {webhooks.length > 0 && (
        <div className="space-y-2">
          {webhooks.map((hook) => (
            <div
              key={hook.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 text-xs min-w-0"
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-[#0F172A] break-words">{hook.name}</div>
                <div className="font-mono text-[11px] text-[#475569] break-all">
                  {hook.url}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={testingId === hook.id}
                  onClick={() => void handleSendTest(hook.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1.5 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] disabled:opacity-50 cursor-pointer"
                >
                  <Send className="h-3 w-3" />
                  {testingId === hook.id ? "Sending..." : "Send Test Event"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(hook.id)}
                  className="rounded-md border border-[#E4E7EC] bg-white p-1.5 text-[#64748B] hover:text-[#DC2626] cursor-pointer"
                  aria-label={`Delete webhook ${hook.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {deliveries.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-[#F1F5F9] min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            {isBiz ? "Recent Alert Deliveries" : "Recent Signed Outbound Deliveries (D1 Log)"}
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto font-mono text-[11px]">
            {deliveries.slice(0, 8).map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E4E7EC] bg-[#F8F9FB] px-2.5 py-1.5 min-w-0"
              >
                <span className="break-all text-[#334155] min-w-0">
                  {d.event_type} · {d.delivery_event_id}
                </span>
                <span className="shrink-0 flex items-center gap-2 tabular-nums">
                  <span className="text-[#64748B]">
                    {d.latency_ms}ms ({d.attempts}x)
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      d.ok
                        ? "bg-[#ECFDF5] text-[#047857]"
                        : "bg-[#FEF2F2] text-[#DC2626]"
                    }`}
                  >
                    {d.status_code ?? "ERR"}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
