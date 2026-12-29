#!/usr/bin/env node
/**
 * Zero-dependency offline Ed25519 + Canonical SHA-256 Receipt Chain Verifier.
 * Validates every hash link (prev_hash, payload_hash, receipt_hash) and Ed25519 signature,
 * printing the exact first tampered index and field on failure.
 *
 * Usage:
 *   npm run verify-chain -- ./path/to/exported-audit.json
 *   node scripts/verify-chain.mjs ./path/to/exported-audit.json
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const GENESIS_HASH =
  "0000000000000000000000000000000000000000000000000000000000000000";

function normalizeCanonicalValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const clean = Object.is(value, -0) ? 0 : value;
    return Number.isInteger(clean) ? clean : Number(clean.toFixed(8));
  }
  if (typeof value === "boolean" || typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((item) => normalizeCanonicalValue(item));
  if (typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const sorted = {};
    for (const [k, v] of entries) {
      sorted[k] = normalizeCanonicalValue(v);
    }
    return sorted;
  }
  return String(value);
}

function canonicalJson(value) {
  return JSON.stringify(normalizeCanonicalValue(value));
}

async function sha256Hex(value) {
  const raw = typeof value === "string" ? value : canonicalJson(value);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(raw)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function base64ToBytes(b64) {
  const buf = Buffer.from(String(b64).trim(), "base64");
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

async function importPublicKey(pubBundle) {
  if (pubBundle?.jwk) {
    return crypto.subtle.importKey(
      "jwk",
      {
        kty: pubBundle.jwk.kty,
        crv: pubBundle.jwk.crv,
        x: pubBundle.jwk.x,
        ext: true,
        key_ops: ["verify"],
      },
      { name: "Ed25519" },
      true,
      ["verify"]
    );
  }
  if (pubBundle?.spki_pem) {
    const stripped = pubBundle.spki_pem
      .replace(/-----BEGIN PUBLIC KEY-----/g, "")
      .replace(/-----END PUBLIC KEY-----/g, "")
      .replace(/\s+/g, "");
    const bytes = base64ToBytes(stripped);
    return crypto.subtle.importKey("spki", bytes, { name: "Ed25519" }, true, [
      "verify",
    ]);
  }
  throw new Error("Audit export missing public_key.jwk or public_key.spki_pem");
}

function buildCanonicalReceiptBody(r) {
  return {
    id: r.id,
    event_id: r.event_id,
    seq: r.seq,
    step: r.step,
    source: r.source,
    latency_ms: r.latency_ms,
    cost_usd: Number(Number(r.cost_usd).toFixed(6)),
    verdict: r.verdict,
    owasp_tags: [...(r.owasp_tags || [])].sort(),
    prev_hash: r.prev_hash,
    payload_hash: r.payload_hash,
    key_id: r.key_id,
    created_at: r.created_at,
  };
}

async function verifyV3Export(doc) {
  const publicKey = await importPublicKey(doc.public_key);
  const receipts = Array.isArray(doc.receipts) ? doc.receipts : [];
  let expectedPrev = GENESIS_HASH;

  for (let i = 0; i < receipts.length; i += 1) {
    const r = receipts[i];

    if (r.prev_hash !== expectedPrev) {
      return {
        valid: false,
        index: i,
        receiptId: r.id,
        field: "prev_hash",
        expected: expectedPrev,
        actual: r.prev_hash,
      };
    }

    const expectedPayloadHash = await sha256Hex(r.payload);
    if (expectedPayloadHash !== r.payload_hash) {
      return {
        valid: false,
        index: i,
        receiptId: r.id,
        field: "payload_hash (payload content mutated)",
        expected: expectedPayloadHash,
        actual: r.payload_hash,
      };
    }

    const expectedReceiptHash = await sha256Hex(buildCanonicalReceiptBody(r));
    if (expectedReceiptHash !== r.receipt_hash) {
      return {
        valid: false,
        index: i,
        receiptId: r.id,
        field: "receipt_hash (envelope metadata mutated)",
        expected: expectedReceiptHash,
        actual: r.receipt_hash,
      };
    }

    const sigOk = await crypto.subtle.verify(
      { name: "Ed25519" },
      publicKey,
      base64ToBytes(r.signature_b64),
      new TextEncoder().encode(r.receipt_hash)
    );
    if (!sigOk) {
      return {
        valid: false,
        index: i,
        receiptId: r.id,
        field: "signature_b64 (Ed25519 verification failed)",
        expected: "valid Ed25519 signature",
        actual: String(r.signature_b64).slice(0, 24) + "...",
      };
    }

    expectedPrev = r.receipt_hash;
  }

  return {
    valid: true,
    verifiedCount: receipts.length,
    headHash: expectedPrev,
    keyId: doc.public_key?.key_id ?? "unknown",
    keySource: doc.public_key?.key_source ?? "unknown",
  };
}

async function main() {
  const argPath = process.argv.slice(2).find((a) => !a.startsWith("-"));
  if (!argPath) {
    console.error("Usage: npm run verify-chain -- <path-to-audit-export.json>");
    process.exit(2);
  }

  const fullPath = resolve(process.cwd(), argPath);
  const raw = readFileSync(fullPath, "utf8").replace(/^\uFEFF/, "");
  const doc = JSON.parse(raw);

  if (doc.schema_version !== "churnguard.apex.audit.v3") {
    console.error(
      `Unsupported schema_version '${doc.schema_version ?? "unknown"}'. Expected 'churnguard.apex.audit.v3'.`
    );
    process.exit(2);
  }

  const result = await verifyV3Export(doc);
  if (result.valid) {
    console.log("VERIFIED: Canonical SHA-256 + Ed25519 receipt chain intact.");
    console.log(`  File:       ${fullPath}`);
    console.log(`  Receipts:   ${result.verifiedCount} / ${result.verifiedCount}`);
    console.log(`  Key ID:     ${result.keyId} (${result.keySource})`);
    console.log(`  Head Hash:  ${result.headHash}`);
    process.exit(0);
  } else {
    console.error("TAMPER DETECTED: Audit chain verification FAILED.");
    console.error(`  File:             ${fullPath}`);
    console.error(`  First Bad Index:  ${result.index}`);
    console.error(`  Receipt ID:       ${result.receiptId}`);
    console.error(`  Failed Field:     ${result.field}`);
    console.error(`  Expected:         ${result.expected}`);
    console.error(`  Actual:           ${result.actual}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Verifier error:", err instanceof Error ? err.message : String(err));
  process.exit(2);
});
