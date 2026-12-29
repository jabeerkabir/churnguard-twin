import { bytesToHex } from "../shared/canonical";
import type {
  OutboundWebhookDelivery,
  OutboundWebhookEventType,
} from "../shared/v3Types";
import { insertOutboundDelivery, listOutboundWebhooks } from "./dbV3";

export interface SsrfValidationResult {
  allowed: boolean;
  normalizedUrl?: string;
  reason?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
]);

function isBlockedIpv4Tuple(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function parseIpv4Dotted(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    nums.push(Number.parseInt(part, 10));
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

/**
 * Detects non-canonical IPv4 tricks: integer IPs (2130706433), hex (0x7f000001),
 * octal (0177.0.0.1), or short dotted forms (127.1).
 */
function isSuspiciousEncodedIp(host: string): boolean {
  if (/^\d+$/.test(host)) return true; // decimal uint32 IP
  if (/^0x[0-9a-f]+$/i.test(host)) return true; // hex IP
  const labels = host.split(".");
  if (labels.length >= 2 && labels.length <= 4) {
    const allNumericLike = labels.every(
      (l) => /^0x[0-9a-f]+$/i.test(l) || /^0[0-7]+$/.test(l) || /^\d+$/.test(l)
    );
    if (allNumericLike) {
      // Standard 4-part decimal without leading zeros handled by parseIpv4Dotted
      const hasOctalOrHexOrShort =
        labels.length !== 4 ||
        labels.some((l) => /^0x/i.test(l) || (l.length > 1 && l.startsWith("0")));
      if (hasOctalOrHexOrShort) return true;
    }
  }
  return false;
}

function isBlockedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return false;

  if (host === "::" || host === "::1" || host === "0:0:0:0:0:0:0:1" || host === "0:0:0:0:0:0:0:0") {
    return true;
  }

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (host.startsWith("::ffff:") || host.startsWith("0:0:0:0:0:ffff:")) {
    const tail = host.slice(host.lastIndexOf(":") + 1);
    const dotted = parseIpv4Dotted(tail);
    if (dotted) {
      return isBlockedIpv4Tuple(dotted[0], dotted[1], dotted[2], dotted[3]);
    }
    const hexPairMatch = host.match(/ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexPairMatch?.[1] && hexPairMatch[2]) {
      const hi = Number.parseInt(hexPairMatch[1], 16);
      const lo = Number.parseInt(hexPairMatch[2], 16);
      return isBlockedIpv4Tuple((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
    }
    return true;
  }

  // Private ULA fc00::/7 (fc.. or fd..), Link-Local fe80::/10 (fe8..feb), Multicast ff00::/8
  const firstGroup = host.split(":")[0] ?? "";
  if (/^(fc|fd)[0-9a-f]{2}$/.test(firstGroup)) return true;
  if (/^fe[89ab][0-9a-f]$/.test(firstGroup)) return true;
  if (/^ff[0-9a-f]{2}$/.test(firstGroup)) return true;
  if (firstGroup === "0" || firstGroup === "0000" || firstGroup === "") return true;

  return false;
}

/**
 * Strict SSRF guard for outbound webhook destinations.
 * Enforces HTTPS-only and blocks localhost, RFC1918, link-local/metadata, IPv6 private/loopback,
 * and obfuscated numeric IP encodings.
 */
// Invariant: Outbound webhooks are restricted to public HTTPS endpoints; all loopback, RFC 1918, link-local/metadata, IPv6 private, and encoded IP tricks are blocked before fetch().
export function validateOutboundWebhookUrl(rawUrl: string): SsrfValidationResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { allowed: false, reason: "Invalid URL format." };
  }

  if (parsed.protocol !== "https:") {
    return {
      allowed: false,
      reason: `SSRF blocked: only HTTPS destinations are permitted (got '${parsed.protocol}').`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      allowed: false,
      reason: "SSRF blocked: embedded credentials in webhook URL are forbidden.",
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) {
    return { allowed: false, reason: "Missing hostname." };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return {
      allowed: false,
      reason: `SSRF blocked: local or internal hostname '${host}' is forbidden.`,
    };
  }

  // Block raw IPv6 literals targeting loopback/ULA/link-local/IPv4-mapped private ranges
  if (host.includes(":") || host.startsWith("[")) {
    if (isBlockedIpv6(host)) {
      return {
        allowed: false,
        reason: `SSRF blocked: private, loopback, or link-local IPv6 address '${host}'.`,
      };
    }
  }

  if (isSuspiciousEncodedIp(host)) {
    return {
      allowed: false,
      reason: `SSRF blocked: non-standard numeric IP encoding '${host}' is forbidden.`,
    };
  }

  const ipv4 = parseIpv4Dotted(host);
  if (ipv4 && isBlockedIpv4Tuple(ipv4[0], ipv4[1], ipv4[2], ipv4[3])) {
    return {
      allowed: false,
      reason: `SSRF blocked: private, loopback, or metadata IPv4 address '${host}'.`,
    };
  }

  // Reject single-label hostnames without public TLD (e.g. http://redis or https://intranet)
  if (!host.includes(".") && !host.includes(":")) {
    return {
      allowed: false,
      reason: `SSRF blocked: single-label internal hostname '${host}' is forbidden.`,
    };
  }

  return { allowed: true, normalizedUrl: parsed.toString() };
}

export async function signOutboundWebhookPayload(
  secret: string,
  timestampSec: number,
  rawBody: string
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestampSec}.${rawBody}`)
  );
  return `t=${timestampSec},v1=${bytesToHex(new Uint8Array(sigBuf))}`;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function deliverSignedOutboundWebhook(params: {
  webhookId: string;
  url: string;
  secret: string;
  eventType: OutboundWebhookEventType;
  eventId: string;
  payload: Record<string, unknown>;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  db?: D1Database;
}): Promise<OutboundWebhookDelivery> {
  const deliveryId = `whd_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const deliveryEventId = `wh_evt_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const createdAt = new Date().toISOString();

  const ssrfCheck = validateOutboundWebhookUrl(params.url);
  if (!ssrfCheck.allowed || !ssrfCheck.normalizedUrl) {
    const blockedDelivery: OutboundWebhookDelivery = {
      id: deliveryId,
      webhook_id: params.webhookId,
      event_type: params.eventType,
      event_id: params.eventId,
      delivery_event_id: deliveryEventId,
      status_code: null,
      latency_ms: 0,
      attempts: 0,
      ok: false,
      error: ssrfCheck.reason ?? "SSRF blocked",
      created_at: createdAt,
    };
    if (params.db) {
      await insertOutboundDelivery(params.db, blockedDelivery);
    }
    return blockedDelivery;
  }

  const envelope = {
    id: deliveryEventId,
    type: params.eventType,
    event_id: params.eventId,
    sent_at: createdAt,
    data: params.payload,
  };
  const rawBody = JSON.stringify(envelope);
  const fetcher = params.fetchFn ?? fetch;
  const sleep = params.sleepFn ?? defaultSleep;
  const retryDelaysMs = [250, 600];

  let lastStatus: number | null = null;
  let lastError: string | null = null;
  let attempts = 0;
  const totalStart = Date.now();

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    attempts = attempt;
    const timestampSec = Math.floor(Date.now() / 1000);
    const signature = await signOutboundWebhookPayload(
      params.secret,
      timestampSec,
      rawBody
    );

    try {
      const res = await fetcher(ssrfCheck.normalizedUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "ChurnGuard-Twin-Webhook/3.0",
          "X-ChurnGuard-Signature": signature,
          "X-ChurnGuard-Timestamp": String(timestampSec),
          "X-ChurnGuard-Event-Id": deliveryEventId,
        },
        body: rawBody,
        redirect: "error", // Prevent open-redirect SSRF bypass
        signal: AbortSignal.timeout(5000),
      });

      lastStatus = res.status;
      if (res.ok) {
        const delivery: OutboundWebhookDelivery = {
          id: deliveryId,
          webhook_id: params.webhookId,
          event_type: params.eventType,
          event_id: params.eventId,
          delivery_event_id: deliveryEventId,
          status_code: res.status,
          latency_ms: Math.max(1, Date.now() - totalStart),
          attempts,
          ok: true,
          error: null,
          created_at: createdAt,
        };
        if (params.db) {
          await insertOutboundDelivery(params.db, delivery);
        }
        return delivery;
      }

      lastError = `HTTP ${res.status}`;
      // Do not retry 4xx client rejections (except 429)
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Network delivery error";
    }

    if (attempt <= retryDelaysMs.length) {
      await sleep(retryDelaysMs[attempt - 1] ?? 250);
    }
  }

  const failedDelivery: OutboundWebhookDelivery = {
    id: deliveryId,
    webhook_id: params.webhookId,
    event_type: params.eventType,
    event_id: params.eventId,
    delivery_event_id: deliveryEventId,
    status_code: lastStatus,
    latency_ms: Math.max(1, Date.now() - totalStart),
    attempts,
    ok: false,
    error: lastError,
    created_at: createdAt,
  };
  if (params.db) {
    await insertOutboundDelivery(params.db, failedDelivery);
  }
  return failedDelivery;
}

export async function dispatchLifecycleEventToWebhooks(
  db: D1Database,
  eventType: OutboundWebhookEventType,
  eventId: string,
  payload: Record<string, unknown>
): Promise<OutboundWebhookDelivery[]> {
  const configs = await listOutboundWebhooks(db);
  const matching = configs.filter(
    (c) => c.enabled && (c.events.includes(eventType) || eventType === "TEST_EVENT")
  );
  const deliveries: OutboundWebhookDelivery[] = [];
  for (const hook of matching) {
    const res = await deliverSignedOutboundWebhook({
      webhookId: hook.id,
      url: hook.url,
      secret: hook.secret,
      eventType,
      eventId,
      payload,
      db,
    });
    deliveries.push(res);
  }
  return deliveries;
}
