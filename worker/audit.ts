import { canonicalJson, sha256CanonicalHex } from "../shared/canonical";
import { GENESIS_HASH } from "../shared/hash";
import type {
  GovernorVerdict,
  OwaspTag,
  PublicKeyBundle,
  SignedAuditExport,
  SignedAuditReceipt,
  TamperCheckResult,
  TraceSource,
} from "../shared/v3Types";
import {
  signCanonicalPayload,
  toPublicKeyBundle,
  verifyCanonicalSignature,
  type SigningKeyMaterial,
} from "./mandate";

export interface CreateReceiptInput {
  id?: string;
  event_id: string;
  seq: number;
  step: string;
  source: TraceSource;
  latency_ms: number;
  cost_usd: number;
  verdict: GovernorVerdict | "INFO";
  owasp_tags: OwaspTag[];
  payload: Record<string, unknown>;
  prev_hash: string;
  created_at?: string;
}

export interface ReceiptChainVerification {
  valid: boolean;
  verified_count: number;
  total_count: number;
  head_hash: string;
  first_failed_index: number | null;
  first_failed_receipt_id: string | null;
  failed_field: string | null;
  reason: string | null;
  hash_mismatch: boolean;
  signature_valid: boolean;
}

export function buildCanonicalReceiptBody(receipt: {
  id: string;
  event_id: string;
  seq: number;
  step: string;
  source: TraceSource;
  latency_ms: number;
  cost_usd: number;
  verdict: GovernorVerdict | "INFO";
  owasp_tags: OwaspTag[];
  prev_hash: string;
  payload_hash: string;
  key_id: string;
  created_at: string;
}): Record<string, unknown> {
  return {
    id: receipt.id,
    event_id: receipt.event_id,
    seq: receipt.seq,
    step: receipt.step,
    source: receipt.source,
    latency_ms: receipt.latency_ms,
    cost_usd: Number(receipt.cost_usd.toFixed(6)),
    verdict: receipt.verdict,
    owasp_tags: [...receipt.owasp_tags].sort(),
    prev_hash: receipt.prev_hash,
    payload_hash: receipt.payload_hash,
    key_id: receipt.key_id,
    created_at: receipt.created_at,
  };
}

/**
 * Builds and signs a canonical SHA-256 + Ed25519 receipt linked to `prev_hash`.
 */
// Invariant: Every receipt hashes canonical sorted-key JSON linked to prev_hash and signs receipt_hash with Ed25519 so any 1-byte mutation fails verification.
export async function createSignedReceipt(
  input: CreateReceiptInput,
  keyMaterial: SigningKeyMaterial
): Promise<SignedAuditReceipt> {
  const id = input.id ?? `rcpt_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const createdAt = input.created_at ?? new Date().toISOString();
  const normalizedPayload = JSON.parse(canonicalJson(input.payload)) as Record<string, unknown>;
  const payloadHash = await sha256CanonicalHex(normalizedPayload);

  const body = buildCanonicalReceiptBody({
    id,
    event_id: input.event_id,
    seq: input.seq,
    step: input.step,
    source: input.source,
    latency_ms: Math.max(0, Math.round(input.latency_ms)),
    cost_usd: Number(input.cost_usd.toFixed(6)),
    verdict: input.verdict,
    owasp_tags: Array.from(new Set(input.owasp_tags)).sort() as OwaspTag[],
    prev_hash: input.prev_hash,
    payload_hash: payloadHash,
    key_id: keyMaterial.keyId,
    created_at: createdAt,
  });

  const receiptHash = await sha256CanonicalHex(body);
  const signatureB64 = await signCanonicalPayload(receiptHash, keyMaterial.privateKey);

  return {
    id,
    event_id: input.event_id,
    seq: input.seq,
    step: input.step,
    source: input.source,
    latency_ms: Math.max(0, Math.round(input.latency_ms)),
    cost_usd: Number(input.cost_usd.toFixed(6)),
    verdict: input.verdict,
    owasp_tags: Array.from(new Set(input.owasp_tags)).sort() as OwaspTag[],
    payload: normalizedPayload,
    prev_hash: input.prev_hash,
    payload_hash: payloadHash,
    receipt_hash: receiptHash,
    signature_b64: signatureB64,
    key_id: keyMaterial.keyId,
    created_at: createdAt,
  };
}

/**
 * Verifies every hash link (prev_hash, payload_hash, receipt_hash) and Ed25519 signature.
 * Reports the exact first tampered index and field.
 */
export async function verifySignedReceiptChain(
  receipts: SignedAuditReceipt[],
  publicKey: CryptoKey
): Promise<ReceiptChainVerification> {
  if (receipts.length === 0) {
    return {
      valid: true,
      verified_count: 0,
      total_count: 0,
      head_hash: GENESIS_HASH,
      first_failed_index: null,
      first_failed_receipt_id: null,
      failed_field: null,
      reason: null,
      hash_mismatch: false,
      signature_valid: true,
    };
  }

  let expectedPrev = GENESIS_HASH;
  let headHash = GENESIS_HASH;
  let verifiedCount = 0;

  for (let i = 0; i < receipts.length; i += 1) {
    const r = receipts[i];
    if (!r) continue;

    if (r.prev_hash !== expectedPrev) {
      return {
        valid: false,
        verified_count: verifiedCount,
        total_count: receipts.length,
        head_hash: headHash,
        first_failed_index: i,
        first_failed_receipt_id: r.id,
        failed_field: "prev_hash",
        reason: `Chain link broken at index ${i} (${r.id}): prev_hash mismatch`,
        hash_mismatch: true,
        signature_valid: false,
      };
    }

    const expectedPayloadHash = await sha256CanonicalHex(r.payload);
    if (expectedPayloadHash !== r.payload_hash) {
      const sigStillMatchesRecomputed = await verifyCanonicalSignature(
        await sha256CanonicalHex(
          buildCanonicalReceiptBody({
            id: r.id,
            event_id: r.event_id,
            seq: r.seq,
            step: r.step,
            source: r.source,
            latency_ms: r.latency_ms,
            cost_usd: r.cost_usd,
            verdict: r.verdict,
            owasp_tags: r.owasp_tags,
            prev_hash: r.prev_hash,
            payload_hash: expectedPayloadHash,
            key_id: r.key_id,
            created_at: r.created_at,
          })
        ),
        r.signature_b64,
        publicKey
      );
      return {
        valid: false,
        verified_count: verifiedCount,
        total_count: receipts.length,
        head_hash: headHash,
        first_failed_index: i,
        first_failed_receipt_id: r.id,
        failed_field: "payload_hash",
        reason: `Payload hash mismatch at index ${i} (${r.id}): payload bytes mutated after signing`,
        hash_mismatch: true,
        signature_valid: sigStillMatchesRecomputed,
      };
    }

    const body = buildCanonicalReceiptBody({
      id: r.id,
      event_id: r.event_id,
      seq: r.seq,
      step: r.step,
      source: r.source,
      latency_ms: r.latency_ms,
      cost_usd: r.cost_usd,
      verdict: r.verdict,
      owasp_tags: r.owasp_tags,
      prev_hash: r.prev_hash,
      payload_hash: r.payload_hash,
      key_id: r.key_id,
      created_at: r.created_at,
    });
    const expectedReceiptHash = await sha256CanonicalHex(body);
    if (expectedReceiptHash !== r.receipt_hash) {
      return {
        valid: false,
        verified_count: verifiedCount,
        total_count: receipts.length,
        head_hash: headHash,
        first_failed_index: i,
        first_failed_receipt_id: r.id,
        failed_field: "receipt_hash",
        reason: `Receipt envelope hash mismatch at index ${i} (${r.id})`,
        hash_mismatch: true,
        signature_valid: false,
      };
    }

    const sigValid = await verifyCanonicalSignature(
      r.receipt_hash,
      r.signature_b64,
      publicKey
    );
    if (!sigValid) {
      return {
        valid: false,
        verified_count: verifiedCount,
        total_count: receipts.length,
        head_hash: headHash,
        first_failed_index: i,
        first_failed_receipt_id: r.id,
        failed_field: "signature_b64",
        reason: `Ed25519 signature invalid at index ${i} (${r.id})`,
        hash_mismatch: false,
        signature_valid: false,
      };
    }

    verifiedCount += 1;
    expectedPrev = r.receipt_hash;
    headHash = r.receipt_hash;
  }

  return {
    valid: true,
    verified_count: verifiedCount,
    total_count: receipts.length,
    head_hash: headHash,
    first_failed_index: null,
    first_failed_receipt_id: null,
    failed_field: null,
    reason: null,
    hash_mismatch: false,
    signature_valid: true,
  };
}

/**
 * Non-destructive tamper proof: clones receipts in memory, mutates 1 byte in a target receipt,
 * and proves SHA-256 + Ed25519 verification fails immediately without altering D1 rows.
 */
export async function runNonDestructiveTamperCheck(
  receipts: SignedAuditReceipt[],
  publicKey: CryptoKey,
  eventId: string,
  targetIndex?: number
): Promise<TamperCheckResult> {
  const originalCheck = await verifySignedReceiptChain(receipts, publicKey);
  if (receipts.length === 0) {
    return {
      non_destructive: true,
      event_id: eventId,
      receipt_count: 0,
      original_verified: true,
      tampered_index: 0,
      tampered_receipt_id: "none",
      tampered_field: "payload",
      mutation_preview: "No receipts available to clone",
      tampered_verified: false,
      first_failed_index: null,
      failure_reason: "No receipts found for event",
      hash_mismatch: false,
      signature_valid_after_tamper: false,
    };
  }

  const idx =
    targetIndex !== undefined
      ? Math.max(0, Math.min(receipts.length - 1, targetIndex))
      : Math.min(1, receipts.length - 1);

  const cloned = JSON.parse(JSON.stringify(receipts)) as SignedAuditReceipt[];
  const target = cloned[idx]!;

  // Mutate exactly 1 byte inside payload (or verdict if payload empty)
  const payloadKeys = Object.keys(target.payload);
  let tamperedField = "payload";
  let mutationPreview = "";

  const stringKey = payloadKeys.find((k) => typeof target.payload[k] === "string" && (target.payload[k] as string).length > 0);
  if (stringKey) {
    const before = target.payload[stringKey] as string;
    const lastCode = before.charCodeAt(before.length - 1);
    const flippedChar = lastCode === 120 ? "y" : "x";
    const after = `${before.slice(0, -1)}${flippedChar}`;
    target.payload[stringKey] = after;
    tamperedField = `payload.${stringKey}`;
    mutationPreview = `1-byte flip at end of ${tamperedField}: '...${before.slice(-12)}' -> '...${after.slice(-12)}'`;
  } else {
    target.payload._tamper_byte = 1;
    tamperedField = "payload._tamper_byte";
    mutationPreview = "Injected 1-byte field payload._tamper_byte = 1";
  }

  const tamperedCheck = await verifySignedReceiptChain(cloned, publicKey);

  return {
    non_destructive: true,
    event_id: eventId,
    receipt_count: receipts.length,
    original_verified: originalCheck.valid,
    tampered_index: idx,
    tampered_receipt_id: target.id,
    tampered_field: tamperedField,
    mutation_preview: mutationPreview,
    tampered_verified: tamperedCheck.valid,
    first_failed_index: tamperedCheck.first_failed_index,
    failure_reason: tamperedCheck.reason ?? "Unknown verification failure",
    hash_mismatch: tamperedCheck.hash_mismatch,
    signature_valid_after_tamper: tamperedCheck.signature_valid,
  };
}

export async function buildSignedAuditExport(params: {
  receipts: SignedAuditReceipt[];
  keyMaterial: SigningKeyMaterial;
  eventId: string | null;
}): Promise<SignedAuditExport> {
  const pubBundle: PublicKeyBundle = toPublicKeyBundle(params.keyMaterial);
  const check = await verifySignedReceiptChain(
    params.receipts,
    params.keyMaterial.publicKey
  );
  return {
    schema_version: "churnguard.apex.audit.v3",
    exported_at: new Date().toISOString(),
    public_key: pubBundle,
    event_id: params.eventId,
    receipt_count: params.receipts.length,
    chain_valid: check.valid,
    receipts: params.receipts,
  };
}
