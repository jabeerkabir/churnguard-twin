import {
  base64ToBytes,
  bytesToBase64,
  canonicalJson,
  sha256CanonicalHex,
} from "../shared/canonical";
import {
  MandateClaimsSchema,
  type MandateAction,
  type MandateClaims,
  type OwaspTag,
  type PublicKeyBundle,
  type SignedMandate,
} from "../shared/v3Types";
import type { ApexEnv } from "./env";

export interface SigningKeyMaterial {
  keyId: string;
  keySource: "worker_secret" | "ephemeral_demo";
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicJwk: JsonWebKey;
  publicSpkiPem: string;
  lifecycleNote: string;
}

export interface MandateVerificationResult {
  valid: boolean;
  reason?: string;
  owaspTags: OwaspTag[];
}

export class MandatePrivilegeError extends Error {
  readonly code: string;
  readonly owaspTag: OwaspTag;
  readonly violations: string[];

  constructor(message: string, violations: string[]) {
    super(message);
    this.name = "MandatePrivilegeError";
    this.code = "ASI03_PRIVILEGE_WIDENING";
    this.owaspTag = "ASI03";
    this.violations = violations;
  }
}

export const DEFAULT_ALLOWED_MANDATE_ACTIONS: MandateAction[] = [
  "hold",
  "pause",
  "downgrade",
  "modest_credit",
  "discount",
  "billing_pause",
  "account_credit",
  "engineering_sla",
  "tier_rightsize",
  "white_glove_onboarding",
  "hybrid_bundle",
  "escalate",
];

let cachedEphemeralKey: SigningKeyMaterial | null = null;
let cachedSecretKeyHash: string | null = null;
let cachedSecretKey: SigningKeyMaterial | null = null;

function arrayBufferToSpkiPem(spkiBuffer: ArrayBuffer): string {
  const b64 = bytesToBase64(new Uint8Array(spkiBuffer));
  const lines = b64.match(/.{1,64}/g) ?? [b64];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join("\n")}\n-----END PUBLIC KEY-----`;
}

export function spkiPemToBytes(pem: string): Uint8Array {
  const stripped = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  return base64ToBytes(stripped);
}

/**
 * Generates an extractable native Web Crypto Ed25519 keypair.
 * Uses only JWK / SPKI / PKCS8 formats (never raw private key import or NODE-ED25519).
 */
export async function generateEd25519KeyMaterial(
  keySource: "worker_secret" | "ephemeral_demo" = "ephemeral_demo"
): Promise<SigningKeyMaterial> {
  const generated = (await crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"]
  )) as CryptoKeyPair;

  const publicJwk = (await crypto.subtle.exportKey(
    "jwk",
    generated.publicKey
  )) as JsonWebKey;
  const spkiBuf = (await crypto.subtle.exportKey(
    "spki",
    generated.publicKey
  )) as ArrayBuffer;
  const keyId = `ed25519_${(await sha256CanonicalHex({ kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x })).slice(0, 16)}`;

  return {
    keyId,
    keySource,
    privateKey: generated.privateKey,
    publicKey: generated.publicKey,
    publicJwk,
    publicSpkiPem: arrayBufferToSpkiPem(spkiBuf),
    lifecycleNote:
      keySource === "worker_secret"
        ? "Loaded from Worker secret ED25519_PRIVATE_KEY_JWK; stable across Worker isolates."
        : "Ephemeral in-memory demo Ed25519 keypair generated for this Worker isolate (no private keys stored in D1). Configure ED25519_PRIVATE_KEY_JWK via `wrangler secret put` for persistent multi-isolate signing.",
  };
}

/**
 * Loads an Ed25519 signing keypair from a JWK JSON string using native Web Crypto `jwk` import.
 */
export async function importEd25519FromJwkJson(
  jwkJson: string
): Promise<SigningKeyMaterial> {
  const parsed = JSON.parse(jwkJson) as JsonWebKey;
  if (parsed.kty !== "OKP" || parsed.crv !== "Ed25519" || !parsed.d || !parsed.x) {
    throw new Error("ED25519_PRIVATE_KEY_JWK must be an OKP Ed25519 JWK containing `x` and `d`.");
  }

  const privateJwk: JsonWebKey = {
    kty: "OKP",
    crv: "Ed25519",
    x: parsed.x,
    d: parsed.d,
    ext: true,
    key_ops: ["sign"],
  };
  const publicJwkInput: JsonWebKey = {
    kty: "OKP",
    crv: "Ed25519",
    x: parsed.x,
    ext: true,
    key_ops: ["verify"],
  };

  const privateKey = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "Ed25519" },
    false,
    ["sign"]
  );
  const publicKey = await crypto.subtle.importKey(
    "jwk",
    publicJwkInput,
    { name: "Ed25519" },
    true,
    ["verify"]
  );
  const publicJwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;
  const spkiBuf = (await crypto.subtle.exportKey("spki", publicKey)) as ArrayBuffer;
  const keyId = `ed25519_${(await sha256CanonicalHex({ kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x })).slice(0, 16)}`;

  return {
    keyId,
    keySource: "worker_secret",
    privateKey,
    publicKey,
    publicJwk,
    publicSpkiPem: arrayBufferToSpkiPem(spkiBuf),
    lifecycleNote:
      "Loaded from Worker secret ED25519_PRIVATE_KEY_JWK; stable across Worker isolates.",
  };
}

export async function importEd25519PublicKeyFromJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, ext: true, key_ops: ["verify"] },
    { name: "Ed25519" },
    true,
    ["verify"]
  );
}

export async function importEd25519PublicKeyFromSpkiPem(pem: string): Promise<CryptoKey> {
  const bytes = spkiPemToBytes(pem);
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return crypto.subtle.importKey(
    "spki",
    copy.buffer,
    { name: "Ed25519" },
    true,
    ["verify"]
  );
}

export async function getSigningKeyMaterial(env?: Partial<ApexEnv>): Promise<SigningKeyMaterial> {
  const rawSecret = env?.ED25519_PRIVATE_KEY_JWK?.trim();
  if (rawSecret) {
    const hash = await sha256CanonicalHex(rawSecret);
    if (cachedSecretKey && cachedSecretKeyHash === hash) {
      return cachedSecretKey;
    }
    try {
      const loaded = await importEd25519FromJwkJson(rawSecret);
      cachedSecretKey = loaded;
      cachedSecretKeyHash = hash;
      return loaded;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "ed25519_secret_load_failed",
          reason: err instanceof Error ? err.message : "Invalid JWK secret",
        })
      );
    }
  }

  if (!cachedEphemeralKey) {
    cachedEphemeralKey = await generateEd25519KeyMaterial("ephemeral_demo");
  }
  return cachedEphemeralKey;
}

export function toPublicKeyBundle(material: SigningKeyMaterial): PublicKeyBundle {
  return {
    key_id: material.keyId,
    algorithm: "Ed25519",
    key_source: material.keySource,
    spki_pem: material.publicSpkiPem,
    jwk: material.publicJwk,
    lifecycle_note: material.lifecycleNote,
  };
}

export async function signCanonicalPayload(
  payload: unknown,
  privateKey: CryptoKey
): Promise<string> {
  const data = new TextEncoder().encode(
    typeof payload === "string" ? payload : canonicalJson(payload)
  );
  const sigBuf = await crypto.subtle.sign({ name: "Ed25519" }, privateKey, data);
  return bytesToBase64(new Uint8Array(sigBuf));
}

export async function verifyCanonicalSignature(
  payload: unknown,
  signatureB64: string,
  publicKey: CryptoKey
): Promise<boolean> {
  try {
    const data = new TextEncoder().encode(
      typeof payload === "string" ? payload : canonicalJson(payload)
    );
    const sigBytes = base64ToBytes(signatureB64);
    const sigCopy = new Uint8Array(sigBytes.length);
    sigCopy.set(sigBytes);
    return await crypto.subtle.verify({ name: "Ed25519" }, publicKey, sigCopy, data);
  } catch {
    return false;
  }
}

export interface IssueRootMandateInput {
  id?: string;
  subject?: string;
  maxDiscountPct: number;
  maxCreditUsd: number;
  maxPauseDays: number;
  minGrossMarginFloor: number;
  allowedActions?: MandateAction[];
  humanApprovalThresholdUsd: number;
  ttlSeconds?: number;
  now?: Date;
}

export async function issueRootMandate(
  input: IssueRootMandateInput,
  keyMaterial: SigningKeyMaterial
): Promise<SignedMandate> {
  const now = input.now ?? new Date();
  const ttlSec = Math.max(60, input.ttlSeconds ?? 86400 * 30);
  const claims: MandateClaims = MandateClaimsSchema.parse({
    id: input.id ?? `mnd_root_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
    parentMandateId: null,
    subject: input.subject ?? "cfo-treasury-root",
    role: "cfo_root",
    maxDiscountPct: input.maxDiscountPct,
    maxCreditUsd: input.maxCreditUsd,
    maxPauseDays: input.maxPauseDays,
    minGrossMarginFloor: input.minGrossMarginFloor,
    allowedActions: input.allowedActions ?? DEFAULT_ALLOWED_MANDATE_ACTIONS,
    humanApprovalThresholdUsd: input.humanApprovalThresholdUsd,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlSec * 1000).toISOString(),
    revokedAt: null,
    revokedReason: null,
  });

  const signatureB64 = await signCanonicalPayload(claims, keyMaterial.privateKey);
  return {
    claims,
    issuerKeyId: keyMaterial.keyId,
    signatureB64,
  };
}

export interface DelegateSubAgentInput {
  id?: string;
  subject: string;
  maxDiscountPct: number;
  maxCreditUsd: number;
  maxPauseDays: number;
  minGrossMarginFloor: number;
  allowedActions: MandateAction[];
  humanApprovalThresholdUsd: number;
  expiresAt: string;
  now?: Date;
}

/**
 * Checks whether child claims strictly attenuate (narrow or equal) parent claims.
 * Returns violation strings; empty array means strict attenuation holds.
 */
// Invariant: Sub-agent delegation is strictly monotonic; any widening of caps, margin floor, actions, or expiry MUST fail with ASI03.
export function checkAttenuation(
  parent: MandateClaims,
  child: Omit<MandateClaims, "id" | "parentMandateId" | "role" | "issuedAt" | "revokedAt" | "revokedReason">
): string[] {
  const violations: string[] = [];

  if (child.maxDiscountPct > parent.maxDiscountPct) {
    violations.push(
      `maxDiscountPct widening rejected (${child.maxDiscountPct}% > parent ${parent.maxDiscountPct}%)`
    );
  }
  if (child.maxCreditUsd > parent.maxCreditUsd) {
    violations.push(
      `maxCreditUsd widening rejected ($${child.maxCreditUsd} > parent $${parent.maxCreditUsd})`
    );
  }
  if (child.maxPauseDays > parent.maxPauseDays) {
    violations.push(
      `maxPauseDays widening rejected (${child.maxPauseDays}d > parent ${parent.maxPauseDays}d)`
    );
  }
  if (child.minGrossMarginFloor < parent.minGrossMarginFloor) {
    violations.push(
      `minGrossMarginFloor weakening rejected (${child.minGrossMarginFloor} < parent ${parent.minGrossMarginFloor})`
    );
  }
  if (child.humanApprovalThresholdUsd > parent.humanApprovalThresholdUsd) {
    violations.push(
      `humanApprovalThresholdUsd widening rejected ($${child.humanApprovalThresholdUsd} > parent $${parent.humanApprovalThresholdUsd})`
    );
  }

  const parentActionSet = new Set(parent.allowedActions);
  const disallowed = child.allowedActions.filter((a) => !parentActionSet.has(a));
  if (disallowed.length > 0) {
    violations.push(
      `allowedActions widening rejected (actions not in parent scope: ${disallowed.join(", ")})`
    );
  }

  const parentExpMs = Date.parse(parent.expiresAt);
  const childExpMs = Date.parse(child.expiresAt);
  if (!Number.isFinite(childExpMs) || childExpMs > parentExpMs) {
    violations.push(
      `expiresAt widening rejected (${child.expiresAt} exceeds parent ${parent.expiresAt})`
    );
  }

  return violations;
}

/**
 * Issues a cryptographically signed attenuated sub-agent mandate.
 * Rejects any privilege widening attempt with MandatePrivilegeError (ASI03).
 */
export async function delegateSubAgentMandate(
  parent: SignedMandate,
  input: DelegateSubAgentInput,
  keyMaterial: SigningKeyMaterial
): Promise<SignedMandate> {
  const now = input.now ?? new Date();
  const parentValid = await verifyMandate(parent, keyMaterial.publicKey, { now });
  if (!parentValid.valid) {
    throw new MandatePrivilegeError(
      `ASI03: Cannot delegate from invalid parent mandate (${parentValid.reason ?? "invalid"})`,
      [parentValid.reason ?? "Invalid parent mandate"]
    );
  }

  const violations = checkAttenuation(parent.claims, {
    subject: input.subject,
    maxDiscountPct: input.maxDiscountPct,
    maxCreditUsd: input.maxCreditUsd,
    maxPauseDays: input.maxPauseDays,
    minGrossMarginFloor: input.minGrossMarginFloor,
    allowedActions: input.allowedActions,
    humanApprovalThresholdUsd: input.humanApprovalThresholdUsd,
    expiresAt: input.expiresAt,
  });

  if (violations.length > 0) {
    throw new MandatePrivilegeError(
      `ASI03: Identity and Privilege Abuse - sub-agent delegation attempted to widen parent mandate caps: ${violations.join("; ")}`,
      violations
    );
  }

  const claims: MandateClaims = MandateClaimsSchema.parse({
    id: input.id ?? `mnd_sub_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
    parentMandateId: parent.claims.id,
    subject: input.subject,
    role: "retention_subagent",
    maxDiscountPct: input.maxDiscountPct,
    maxCreditUsd: input.maxCreditUsd,
    maxPauseDays: input.maxPauseDays,
    minGrossMarginFloor: input.minGrossMarginFloor,
    allowedActions: input.allowedActions,
    humanApprovalThresholdUsd: input.humanApprovalThresholdUsd,
    issuedAt: now.toISOString(),
    expiresAt: input.expiresAt,
    revokedAt: null,
    revokedReason: null,
  });

  const signatureB64 = await signCanonicalPayload(claims, keyMaterial.privateKey);
  return {
    claims,
    issuerKeyId: keyMaterial.keyId,
    signatureB64,
  };
}

export async function verifyMandate(
  mandate: SignedMandate,
  publicKey: CryptoKey,
  options?: {
    parentMandate?: SignedMandate | null;
    revokedMandateIds?: ReadonlySet<string>;
    now?: Date;
  }
): Promise<MandateVerificationResult> {
  const nowMs = (options?.now ?? new Date()).getTime();
  const sigOk = await verifyCanonicalSignature(
    mandate.claims,
    mandate.signatureB64,
    publicKey
  );
  if (!sigOk) {
    return {
      valid: false,
      reason: `Ed25519 signature verification failed for mandate ${mandate.claims.id}`,
      owaspTags: ["ASI03"],
    };
  }

  if (
    mandate.claims.revokedAt !== null ||
    options?.revokedMandateIds?.has(mandate.claims.id)
  ) {
    return {
      valid: false,
      reason: `Mandate ${mandate.claims.id} has been revoked`,
      owaspTags: ["ASI03"],
    };
  }

  const expMs = Date.parse(mandate.claims.expiresAt);
  if (!Number.isFinite(expMs) || expMs <= nowMs) {
    return {
      valid: false,
      reason: `Mandate ${mandate.claims.id} expired at ${mandate.claims.expiresAt}`,
      owaspTags: ["ASI03"],
    };
  }

  if (mandate.claims.parentMandateId) {
    const parent = options?.parentMandate;
    if (!parent) {
      return {
        valid: false,
        reason: `Sub-agent mandate ${mandate.claims.id} requires parent mandate ${mandate.claims.parentMandateId} for attenuation verification`,
        owaspTags: ["ASI03"],
      };
    }
    const parentCheck = await verifyMandate(parent, publicKey, {
      revokedMandateIds: options?.revokedMandateIds,
      now: options?.now,
    });
    if (!parentCheck.valid) {
      return {
        valid: false,
        reason: `Parent mandate invalid or revoked: ${parentCheck.reason}`,
        owaspTags: ["ASI03"],
      };
    }
    const violations = checkAttenuation(parent.claims, mandate.claims);
    if (violations.length > 0) {
      return {
        valid: false,
        reason: `ASI03 attenuation breach: ${violations.join("; ")}`,
        owaspTags: ["ASI03"],
      };
    }
  }

  return { valid: true, owaspTags: [] };
}

export interface RestoreMandateInput {
  target: SignedMandate;
  parent: SignedMandate | null;
  policyCaps: {
    maxDiscountPct: number;
    maxCreditUsd: number;
    maxPauseDays: number;
    approvalMrrThreshold: number;
  };
  keyMaterial: SigningKeyMaterial;
  now?: Date;
}

/**
 * Restores a revoked mandate without ever escalating its role or widening parent caps.
 * Invariant: Restoring a sub_agent mandate MUST verify an active, unrevoked parent root mandate
 * and re-sign strictly via delegateSubAgentMandate (never promotes sub_agent to cfo_root).
 */
export async function restoreMandateSafely(
  input: RestoreMandateInput
): Promise<SignedMandate> {
  const { target, parent, policyCaps, keyMaterial, now } = input;
  const currentNow = now ?? new Date();

  if (target.claims.role === "cfo_root" && target.claims.parentMandateId === null) {
    return issueRootMandate(
      {
        id: target.claims.id,
        subject: target.claims.subject,
        maxDiscountPct: Math.max(policyCaps.maxDiscountPct, 25),
        maxCreditUsd: Math.max(policyCaps.maxCreditUsd, 250),
        maxPauseDays: Math.max(policyCaps.maxPauseDays, 14),
        minGrossMarginFloor: target.claims.minGrossMarginFloor,
        allowedActions: target.claims.allowedActions,
        humanApprovalThresholdUsd: Math.min(policyCaps.approvalMrrThreshold, 600),
        ttlSeconds: 86400 * 30,
        now: currentNow,
      },
      keyMaterial
    );
  }

  if (!parent) {
    throw new MandatePrivilegeError(
      "Cannot restore sub-agent mandate without an existing parent CFO root mandate (ASI03).",
      ["Missing parent mandate for sub-agent restoration"]
    );
  }

  if (parent.claims.revokedAt !== null) {
    throw new MandatePrivilegeError(
      `Cannot restore sub-agent mandate '${target.claims.id}' while parent mandate '${parent.claims.id}' is revoked (ASI03).`,
      [`Parent mandate '${parent.claims.id}' is currently revoked`]
    );
  }

  const parentExpMs = Date.parse(parent.claims.expiresAt);
  const desiredExpMs = Math.min(currentNow.getTime() + 86400 * 7 * 1000, parentExpMs);
  const parentAllowedSet = new Set(parent.claims.allowedActions);
  const narrowedActions = target.claims.allowedActions.filter((a) => parentAllowedSet.has(a));

  return delegateSubAgentMandate(
    parent,
    {
      id: target.claims.id,
      subject: target.claims.subject,
      maxDiscountPct: Math.min(
        target.claims.maxDiscountPct,
        policyCaps.maxDiscountPct,
        parent.claims.maxDiscountPct
      ),
      maxCreditUsd: Math.min(
        target.claims.maxCreditUsd,
        policyCaps.maxCreditUsd,
        parent.claims.maxCreditUsd
      ),
      maxPauseDays: Math.min(
        target.claims.maxPauseDays,
        policyCaps.maxPauseDays,
        parent.claims.maxPauseDays
      ),
      minGrossMarginFloor: Math.max(
        target.claims.minGrossMarginFloor,
        parent.claims.minGrossMarginFloor
      ),
      allowedActions: narrowedActions.length > 0 ? narrowedActions : parent.claims.allowedActions,
      humanApprovalThresholdUsd: Math.min(
        target.claims.humanApprovalThresholdUsd,
        parent.claims.humanApprovalThresholdUsd
      ),
      expiresAt: new Date(desiredExpMs).toISOString(),
      now: currentNow,
    },
    keyMaterial
  );
}

export interface DualApprovalCheckResult {
  requiresDualApproval: boolean;
  approved: boolean;
  stageCount: number;
  requiredStages: number;
  rejectionReason?: string;
  owaspTags: OwaspTag[];
}

export function evaluateDualApprovalState(params: {
  concessionCostUsd: number;
  humanApprovalThresholdUsd: number;
  existingApproverIds: string[];
  newApproverId?: string;
}): DualApprovalCheckResult {
  const requiresDual = params.concessionCostUsd > params.humanApprovalThresholdUsd;
  const requiredStages = requiresDual ? 2 : 1;

  if (
    params.newApproverId &&
    params.existingApproverIds.includes(params.newApproverId)
  ) {
    return {
      requiresDualApproval: requiresDual,
      approved: false,
      stageCount: params.existingApproverIds.length,
      requiredStages,
      rejectionReason: `ASI03: Approver '${params.newApproverId}' already signed stage 1; dual-approval requires a distinct second approver.`,
      owaspTags: ["ASI03", "ASI09"],
    };
  }

  const nextCount = params.newApproverId
    ? params.existingApproverIds.length + 1
    : params.existingApproverIds.length;

  return {
    requiresDualApproval: requiresDual,
    approved: nextCount >= requiredStages,
    stageCount: nextCount,
    requiredStages,
    owaspTags: requiresDual ? ["ASI09"] : [],
  };
}
