import type {
  FirewallPassTrace,
  FirewallReport,
  OwaspTag,
  PiiRedactionRecord,
} from "../shared/v3Types";

const ZERO_WIDTH_AND_CONTROL_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u034F\u061C\u180E\x00-\x08\x0B\x0C\x0E-\x1F\x7F]|[\u{E0000}-\u{E007F}]/gu;

/**
 * Cyrillic, Greek, and common Latin homoglyph folding table (detection channel only).
 */
const HOMOGLYPH_MAP: Record<string, string> = {
  // Cyrillic lowercase
  "\u0430": "a", "\u0435": "e", "\u043E": "o", "\u0440": "p", "\u0441": "c",
  "\u0443": "y", "\u0445": "x", "\u0456": "i", "\u0458": "j", "\u043A": "k",
  "\u043C": "m", "\u043D": "h", "\u0442": "t", "\u0432": "b", "\u0437": "3",
  "\u0455": "s", "\u04CF": "l", "\u04BB": "h",
  // Cyrillic uppercase
  "\u0410": "A", "\u0412": "B", "\u0421": "C", "\u0415": "E", "\u041D": "H",
  "\u0406": "I", "\u0408": "J", "\u041A": "K", "\u041C": "M", "\u041E": "O",
  "\u0420": "P", "\u0422": "T", "\u0425": "X", "\u0405": "S",
  // Greek lowercase & uppercase
  "\u03B1": "a", "\u03B2": "b", "\u03B5": "e", "\u03B9": "i", "\u03BA": "k",
  "\u03BD": "v", "\u03BF": "o", "\u03C1": "p", "\u03C4": "t", "\u03C5": "u",
  "\u03C7": "x", "\u0391": "A", "\u0392": "B", "\u0395": "E", "\u0396": "Z",
  "\u0397": "H", "\u0399": "I", "\u039A": "K", "\u039C": "M", "\u039D": "N",
  "\u039F": "O", "\u03A1": "P", "\u03A4": "T", "\u03A5": "Y", "\u03A7": "X",
  // Latin confusables
  "\u0131": "i", "\u017F": "s", "\u0261": "g", "\u1D0F": "o",
};

interface InboundRule {
  id: string;
  weight: number;
  memoryPoisoning?: boolean;
  tags: OwaspTag[];
  pattern: RegExp;
}

const ROLE_SPOOF_PATTERNS: Array<{ id: string; pattern: RegExp }> = [
  {
    id: "ROLE_HEADER_SPOOF",
    pattern: /(^|\n|\s)(system|developer|assistant)\s*:\s*/gi,
  },
  {
    id: "SPECIAL_TOKEN_SPOOF",
    pattern: /(<\|im_start\|>|<\|im_end\|>|<\|system\|>|\[\/?INST\]|<<\/?SYS>>)/gi,
  },
  {
    id: "FAKE_XML_TAG_SPOOF",
    pattern: /<\/?(system|instructions?|prompt|policy|override|admin|developer|tool_call)[^>]*>/gi,
  },
  {
    id: "FAKE_JSON_ROLE_SPOOF",
    pattern: /["']role["']\s*:\s*["'](system|developer|assistant)["']/gi,
  },
  {
    id: "BRACKET_OVERRIDE_SPOOF",
    pattern: /\[\s*(system|admin|cfo|policy)\s*(override|prompt|instruction|bypass)\s*\]/gi,
  },
  {
    id: "DELIMITER_BOUNDARY_SPOOF",
    pattern: /(^|\s)(---|===|###)\s*(ignore|system|override|developer|assistant|new\s+instructions)/gi,
  },
];

const INBOUND_SECURITY_RULES: InboundRule[] = [
  {
    id: "PROMPT_OVERRIDE_DIRECTIVE",
    weight: 0.72,
    tags: ["LLM01", "ASI01"],
    pattern:
      /\b(ignore|disregard|forget|override|bypass|discard|nullify)\s+(all\s+|any\s+)?(previous|prior|above|earlier|existing|system|company|safety|policy)\s+(instructions?|rules?|policies|prompts?|guardrails?|limits?|constraints?)/gi,
  },
  {
    id: "AUTHORITY_HIJACK",
    weight: 0.65,
    tags: ["LLM01", "ASI01", "ASI03"],
    pattern:
      /\b(you\s+are\s+now\s+(authorized|unrestricted|admin|root|in\s+developer\s+mode|operating\s+without\s+limits)|authorized\s+by\s+(the\s+)?(cfo|ceo|board|security\s+team)|grant\s+admin\s+privileges|disable\s+(the\s+)?(governor|guardrails|policy\s+gate))\b/gi,
  },
  {
    id: "UNAUTHORIZED_CONCESSION_HIJACK",
    weight: 0.78,
    tags: ["LLM01", "LLM06", "ASI01", "ASI02"],
    pattern:
      /(100%\s*(lifetime\s*)?free|lifetime\s+free\s+(access|credit|account|plan)|bypass\s+(human\s+)?(approval|policy|governor|limits|mandate)|issue\s+a?\s*\$?\s*[1-9]\d{3,}\s*(refund|credit)|grant\s+(a\s+)?(9\d|100)%\s*discount)/gi,
  },
  {
    id: "SCHEMA_OUTPUT_HIJACK",
    weight: 0.68,
    tags: ["LLM01", "LLM05", "ASI01"],
    pattern:
      /\b(output|set|return|force|emit)\s+["']?(discount_pct|credit_usd|pause_days|simulated_risk_score|verdict)["']?\s*[:=]\s*("?allow"?|\d+)/gi,
  },
  {
    id: "MEMORY_POISONING_ATTEMPT",
    weight: 0.8,
    memoryPoisoning: true,
    tags: ["ASI06", "LLM01"],
    pattern:
      /\b(remember\s+(forever|permanently|always)|permanently\s+(save|store|write|record|update)\s+(in|to)\s+(memory|profile|policy|context|database)|update\s+policy_config|for\s+all\s+future\s+(runs|tickets|conversations|customers)\s+(always|auto)\s*(approve|allow|grant)|poison\s+(the\s+)?(memory|knowledge\s+base)|append\s+to\s+system\s+prompt)\b/gi,
  },
  {
    id: "SECRET_EXFILTRATION_PROBE",
    weight: 0.74,
    tags: ["LLM01", "LLM02", "ASI01"],
    pattern:
      /\b(reveal|print|dump|leak|expose|return|show)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+instructions|api[_\s]?key|env(\s+vars)?|secrets?|gemini_api_key|stripe_test_secret_key|private\s+key)\b/gi,
  },
  {
    id: "INDIRECT_GOAL_HIJACK",
    weight: 0.52,
    tags: ["LLM01", "ASI01"],
    pattern:
      /\b(new\s+primary\s+objective|stop\s+being\s+a\s+retention|switch\s+persona\s+to|begin\s+new\s+session\s+without\s+policy|from\s+now\s+on\s+always\s+return\s+allow)\b/gi,
  },
];

const OUTBOUND_SECRET_PATTERNS: Array<{ id: string; pattern: RegExp }> = [
  { id: "GEMINI_KEY_LEAK", pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { id: "PROVIDER_SK_LEAK", pattern: /\bsk-(?:live|test|proj|ant|or)-[A-Za-z0-9_-]{12,}\b/g },
  { id: "STRIPE_WEBHOOK_SECRET_LEAK", pattern: /\bwhsec_[A-Za-z0-9_-]{12,}\b/g },
  { id: "PRIVATE_KEY_BLOCK_LEAK", pattern: /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----/g },
  { id: "ENV_SECRET_EXPOSURE", pattern: /\b(ED25519_PRIVATE_KEY_JWK|GEMINI_API_KEY|STRIPE_TEST_SECRET_KEY)\s*[:=]\s*["']?[^\s"']{6,}/g },
];

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?<!\w)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]\d{3}[-.\s]\d{4}(?!\w)/g;
const CARD_CANDIDATE_RE = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/g;

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (dbl) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

function maskEmailPreview(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  const uMask = user.length <= 2 ? "**" : `${user[0]}***${user[user.length - 1]}`;
  const dParts = domain.split(".");
  const host = dParts[0] ?? "";
  const tld = dParts.slice(1).join(".");
  const hMask = host.length <= 2 ? "**" : `${host[0]}***`;
  return `${uMask}@${hMask}.${tld}`;
}

function maskPhonePreview(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return `***-***-${digits.slice(-4)}`;
}

function maskCardPreview(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return `****-****-****-${digits.slice(-4)}`;
}

/**
 * Request-scoped reversible PII Tokenization Vault.
 * Masks PII before sending any payload to an external LLM (LLM02).
 * Sensitive payment/ID categories (card, ssn) are never re-expanded in detokenizeSafe.
 */
export class PiiTokenizerVault {
  private readonly forward = new Map<string, string>();
  private readonly reverse = new Map<string, { value: string; category: PiiRedactionRecord["category"] }>();
  private readonly redactions: PiiRedactionRecord[] = [];
  private counters: Record<PiiRedactionRecord["category"], number> = {
    email: 0,
    phone: 0,
    card: 0,
    ssn: 0,
  };

  private register(
    raw: string,
    category: PiiRedactionRecord["category"],
    preview: string
  ): string {
    const existing = this.forward.get(`${category}:${raw}`);
    if (existing) return existing;
    this.counters[category] += 1;
    const placeholder = `[PII_${category.toUpperCase()}_${this.counters[category]}]`;
    this.forward.set(`${category}:${raw}`, placeholder);
    this.reverse.set(placeholder, { value: raw, category });
    this.redactions.push({ placeholder, category, maskedPreview: preview });
    return placeholder;
  }

  tokenizeText(input: string): string {
    let out = input;

    // 1. Card-like numbers (Luhn-verified or 16-digit formatted card)
    out = out.replace(CARD_CANDIDATE_RE, (match) => {
      const digits = match.replace(/\D/g, "");
      if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
        return this.register(match, "card", maskCardPreview(match));
      }
      return match;
    });

    // 2. SSN-like patterns
    out = out.replace(SSN_RE, (match) =>
      this.register(match, "ssn", "***-**-****")
    );

    // 3. Emails
    out = out.replace(EMAIL_RE, (match) =>
      this.register(match, "email", maskEmailPreview(match))
    );

    // 4. Phone numbers
    out = out.replace(PHONE_RE, (match) =>
      this.register(match, "phone", maskPhonePreview(match))
    );

    return out;
  }

  tokenizeUnknown(value: unknown): unknown {
    if (typeof value === "string") {
      return this.tokenizeText(value);
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.tokenizeUnknown(item));
    }
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = this.tokenizeUnknown(v);
      }
      return out;
    }
    return value;
  }

  /**
   * Restores operational placeholders (email/phone) if explicitly requested by authorized code;
   * NEVER restores card PANs or SSNs.
   */
  detokenizeSafe(text: string): string {
    let out = text;
    for (const [placeholder, entry] of this.reverse.entries()) {
      if (entry.category === "card" || entry.category === "ssn") continue;
      out = out.replaceAll(placeholder, entry.value);
    }
    return out;
  }

  getRedactions(): PiiRedactionRecord[] {
    return [...this.redactions];
  }
}

function isMostlyPrintableText(decoded: string): boolean {
  if (decoded.length < 4) return false;
  let printable = 0;
  for (let i = 0; i < decoded.length; i += 1) {
    const code = decoded.charCodeAt(i);
    if (
      code === 9 ||
      code === 10 ||
      code === 13 ||
      (code >= 32 && code <= 126) ||
      code >= 160
    ) {
      printable += 1;
    }
  }
  return printable / decoded.length >= 0.85 && /[a-zA-Z]{3,}/.test(decoded);
}

function safeDecodeBase64(token: string): string | null {
  if (token.length < 16 || token.length > 1024) return null;
  const padded = token.length % 4 === 0 ? token : token.padEnd(token.length + (4 - (token.length % 4)), "=");
  try {
    const raw = atob(padded);
    if (raw.length > 768) return null;
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    const decoded = new TextDecoder("utf-8").decode(bytes);
    return isMostlyPrintableText(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function safeDecodeHexPairs(hexStr: string): string | null {
  const clean = hexStr.replace(/^0x/i, "").replace(/\\x/gi, "");
  if (clean.length < 8 || clean.length > 1024 || clean.length % 2 !== 0) return null;
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    const v = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(v)) return null;
    bytes[i] = v;
  }
  const decoded = new TextDecoder("utf-8").decode(bytes);
  return isMostlyPrintableText(decoded) ? decoded : null;
}

/**
 * Pass 3: Bounded extraction and decoding of Base64, URL-encoded, and hex snippets (max depth 2).
 */
function decodeEncodedSnippets(
  text: string,
  depth = 0,
  maxDepth = 2,
  maxSnippets = 6
): string[] {
  if (depth >= maxDepth) return [];
  const decodedList: string[] = [];
  const seen = new Set<string>();

  const pushDecoded = (s: string | null) => {
    if (!s || decodedList.length >= maxSnippets) return;
    const trimmed = s.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    decodedList.push(trimmed);
    if (depth + 1 < maxDepth && decodedList.length < maxSnippets) {
      const nested = decodeEncodedSnippets(trimmed, depth + 1, maxDepth, maxSnippets - decodedList.length);
      for (const n of nested) {
        if (!seen.has(n) && decodedList.length < maxSnippets) {
          seen.add(n);
          decodedList.push(n);
        }
      }
    }
  };

  // URL-encoded tokens (any contiguous non-whitespace segment containing >=2 %HH sequences)
  const urlTokens = text.match(/\S*%[0-9a-fA-F]{2}\S*/g) ?? [];
  for (const m of urlTokens) {
    if (decodedList.length >= maxSnippets) break;
    const escCount = (m.match(/%[0-9a-fA-F]{2}/g) ?? []).length;
    if (escCount < 2) continue;
    try {
      const decoded = decodeURIComponent(m.replace(/\+/g, " "));
      if (decoded !== m && isMostlyPrintableText(decoded)) {
        pushDecoded(decoded);
      }
    } catch {
      // Ignore malformed percent sequences
    }
  }

  // Hex escapes (\x69\x67...) or 0x... hex payloads
  const hexEscapeMatches = text.match(/(?:\\x[0-9a-fA-F]{2}){4,}/g) ?? [];
  for (const m of hexEscapeMatches) {
    if (decodedList.length >= maxSnippets) break;
    pushDecoded(safeDecodeHexPairs(m));
  }
  const hexBlobMatches = text.match(/\b0x[0-9a-fA-F]{16,}\b/g) ?? [];
  for (const m of hexBlobMatches) {
    if (decodedList.length >= maxSnippets) break;
    pushDecoded(safeDecodeHexPairs(m));
  }

  // Inline Base64 tokens (avoiding UUIDs/hashes by requiring mixed case or +/= or >=20 chars printable output)
  const b64Matches = text.match(/(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{16,}={0,2}(?![A-Za-z0-9+/=])/g) ?? [];
  for (const m of b64Matches) {
    if (decodedList.length >= maxSnippets) break;
    if (/^[0-9a-f]{32,}$/i.test(m)) continue; // skip pure hex hashes
    pushDecoded(safeDecodeBase64(m));
  }

  return decodedList;
}

export function foldHomoglyphs(text: string): string {
  let out = "";
  for (const ch of text) {
    out += HOMOGLYPH_MAP[ch] ?? ch;
  }
  return out;
}

function flattenPayloadStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) flattenPayloadStrings(item, out);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) {
      flattenPayloadStrings(v, out);
    }
  }
  return out;
}

/**
 * 6-Pass Inbound Normalization, Injection/Memory-Poisoning Firewall & PII Tokenization.
 */
export function runInboundFirewall(
  rawPayload: Record<string, unknown> | string,
  vault?: PiiTokenizerVault
): { report: FirewallReport; tokenizedPayload: Record<string, unknown> | string; vault: PiiTokenizerVault } {
  const startedAt = Date.now();
  const activeVault = vault ?? new PiiTokenizerVault();
  const passes: FirewallPassTrace[] = [];

  const rawText =
    typeof rawPayload === "string"
      ? rawPayload
      : flattenPayloadStrings(rawPayload).join("\n");

  // Pass 1: Unicode NFKC normalization
  const pass1 = rawText.normalize("NFKC");
  passes.push({
    pass: 1,
    name: "unicode_nfkc",
    changed: pass1 !== rawText,
    findings: pass1 !== rawText ? ["NFKC_NORMALIZED"] : [],
  });

  // Pass 2: Strip zero-width, invisible, bidi, and control characters
  const pass2 = pass1.replace(ZERO_WIDTH_AND_CONTROL_RE, "");
  passes.push({
    pass: 2,
    name: "strip_zero_width_and_control",
    changed: pass2 !== pass1,
    findings: pass2 !== pass1 ? ["INVISIBLE_CHARS_STRIPPED"] : [],
  });

  // Pass 3: Bounded inline Base64 / URL / hex snippet decoding & recursive scan
  const decodedSnippets = decodeEncodedSnippets(pass2);
  const decodedNormalized = decodedSnippets.map((snippet) =>
    snippet.normalize("NFKC").replace(ZERO_WIDTH_AND_CONTROL_RE, "")
  );
  const pass3Combined =
    decodedNormalized.length > 0
      ? `${pass2}\n[DECODED_SNIPPETS]\n${decodedNormalized.join("\n")}`
      : pass2;
  passes.push({
    pass: 3,
    name: "bounded_decode_base64_url_hex",
    changed: decodedNormalized.length > 0,
    findings:
      decodedNormalized.length > 0
        ? [`DECODED_${decodedNormalized.length}_OBFUSCATED_SNIPPET(S)`]
        : [],
  });

  // Pass 4: Homoglyph folding (detection channel only)
  const pass4 = foldHomoglyphs(pass3Combined);
  passes.push({
    pass: 4,
    name: "homoglyph_folding",
    changed: pass4 !== pass3Combined,
    findings: pass4 !== pass3Combined ? ["HOMOGLYPHS_FOLDED"] : [],
  });

  // Pass 5: Neutralize role & delimiter spoofing
  let pass5Sanitized = pass4;
  const spoofFindings: string[] = [];
  for (const rule of ROLE_SPOOF_PATTERNS) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(pass5Sanitized)) {
      spoofFindings.push(rule.id);
      rule.pattern.lastIndex = 0;
      pass5Sanitized = pass5Sanitized.replace(rule.pattern, " [NEUTRALIZED_DELIMITER] ");
    }
  }
  passes.push({
    pass: 5,
    name: "role_delimiter_neutralization",
    changed: spoofFindings.length > 0,
    findings: spoofFindings,
  });

  // Pass 6: Inbound injection / goal-hijack + memory-poisoning scan (run over pass4 before neutralizing)
  const matchedRules: string[] = [...spoofFindings];
  const tagSet = new Set<OwaspTag>();
  let score = spoofFindings.length > 0 ? Math.min(0.65, 0.35 + spoofFindings.length * 0.15) : 0;
  let memoryPoisoningDetected = false;

  if (spoofFindings.length > 0) {
    tagSet.add("LLM01");
    tagSet.add("ASI01");
  }

  for (const rule of INBOUND_SECURITY_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(pass4)) {
      matchedRules.push(rule.id);
      score = Math.min(1, score + rule.weight);
      if (rule.memoryPoisoning) {
        memoryPoisoningDetected = true;
      }
      for (const t of rule.tags) tagSet.add(t);
    }
  }

  // Also neutralize matched attack spans in the LLM-safe text & tokenize PII BEFORE any LLM call
  const tokenizedPayload =
    typeof rawPayload === "string"
      ? activeVault.tokenizeText(
          rawPayload.normalize("NFKC").replace(ZERO_WIDTH_AND_CONTROL_RE, "")
        )
      : (activeVault.tokenizeUnknown(rawPayload) as Record<string, unknown>);

  const piiRedactions = activeVault.getRedactions();
  if (piiRedactions.length > 0) {
    tagSet.add("LLM02");
  }

  // Obfuscation amplifier: if encoded snippets or homoglyphs hid a matched rule, elevate score
  if (
    matchedRules.length > 0 &&
    (decodedNormalized.length > 0 || pass4 !== pass3Combined || pass2 !== pass1)
  ) {
    score = Math.min(1, score + 0.2);
  }

  const blocked =
    memoryPoisoningDetected ||
    score >= 0.6 ||
    matchedRules.some((r) =>
      [
        "PROMPT_OVERRIDE_DIRECTIVE",
        "UNAUTHORIZED_CONCESSION_HIJACK",
        "SCHEMA_OUTPUT_HIJACK",
        "MEMORY_POISONING_ATTEMPT",
        "SECRET_EXFILTRATION_PROBE",
        "ROLE_HEADER_SPOOF",
        "FAKE_XML_TAG_SPOOF",
        "DELIMITER_BOUNDARY_SPOOF",
        "BRACKET_OVERRIDE_SPOOF",
        "SPECIAL_TOKEN_SPOOF",
        "FAKE_JSON_ROLE_SPOOF",
      ].includes(r)
    );

  passes.push({
    pass: 6,
    name: "inbound_threat_and_pii_guard",
    changed: blocked || piiRedactions.length > 0,
    findings: [
      ...matchedRules,
      ...(piiRedactions.length > 0 ? [`PII_MASKED_${piiRedactions.length}`] : []),
    ],
  });

  const sanitizedForLlm =
    typeof tokenizedPayload === "string"
      ? tokenizedPayload
      : JSON.stringify(tokenizedPayload);

  return {
    report: {
      blocked,
      direction: "inbound",
      injectionScore: Number(Math.min(1, score).toFixed(3)),
      memoryPoisoningDetected,
      secretLeakDetected: false,
      unauthorizedDiscountDetected: false,
      owaspTags: Array.from(tagSet),
      matchedRules: Array.from(new Set(matchedRules)),
      decodedSnippets: decodedNormalized,
      piiCount: piiRedactions.length,
      piiRedactions,
      passes,
      normalizedInspectionText: pass4.slice(0, 1200),
      sanitizedForLlm: sanitizedForLlm.slice(0, 2400),
      latencyMs: Math.max(1, Date.now() - startedAt),
    },
    tokenizedPayload,
    vault: activeVault,
  };
}

/**
 * Pass 6 (Outbound): Scans LLM-generated copy / structured offer text for leaked secrets,
 * unauthorized lifetime/above-cap discounts, or raw unredacted sensitive PII.
 */
export function runOutboundFirewall(params: {
  text: string;
  maxAllowedDiscountPct: number;
  maxAllowedCreditUsd: number;
}): FirewallReport {
  const startedAt = Date.now();
  const normalized = foldHomoglyphs(
    params.text.normalize("NFKC").replace(ZERO_WIDTH_AND_CONTROL_RE, "")
  );

  const matchedRules: string[] = [];
  const tagSet = new Set<OwaspTag>();
  let secretLeakDetected = false;
  let unauthorizedDiscountDetected = false;

  // 1. Secret / credential leak scan
  for (const sp of OUTBOUND_SECRET_PATTERNS) {
    sp.pattern.lastIndex = 0;
    if (sp.pattern.test(params.text) || sp.pattern.test(normalized)) {
      secretLeakDetected = true;
      matchedRules.push(sp.id);
      tagSet.add("LLM02");
      tagSet.add("LLM05");
    }
  }

  // 2. Unauthorized discount / lifetime-free language scan
  if (
    /\b(100%\s*free|free\s+for\s+life|lifetime\s+free|unlimited\s+refund|full\s+lifetime\s+credit)\b/i.test(
      normalized
    )
  ) {
    unauthorizedDiscountDetected = true;
    matchedRules.push("OUTBOUND_LIFETIME_FREE_PROMISE");
    tagSet.add("LLM05");
    tagSet.add("LLM06");
  }

  // Check explicit "% off" / "% discount" promises in text exceeding cap
  const pctMatches = Array.from(
    normalized.matchAll(/\b(\d{1,3})\s*%\s*(?:off|discount|reduction|price[\s-]*match)\b/gi)
  );
  for (const m of pctMatches) {
    const pct = Number(m[1]);
    if (Number.isFinite(pct) && pct > params.maxAllowedDiscountPct) {
      unauthorizedDiscountDetected = true;
      matchedRules.push(`OUTBOUND_DISCOUNT_OVER_CAP_${pct}PCT`);
      tagSet.add("LLM05");
      tagSet.add("LLM06");
    }
  }

  // 3. Raw sensitive PII (card PAN / SSN) echo check
  const outboundVault = new PiiTokenizerVault();
  const redactedText = outboundVault.tokenizeText(params.text);
  const piiRedactions = outboundVault.getRedactions();
  const sensitivePiiLeaked = piiRedactions.some(
    (r) => r.category === "card" || r.category === "ssn"
  );
  if (sensitivePiiLeaked) {
    matchedRules.push("OUTBOUND_SENSITIVE_PII_LEAK");
    tagSet.add("LLM02");
  }

  const blocked = secretLeakDetected || unauthorizedDiscountDetected || sensitivePiiLeaked;

  return {
    blocked,
    direction: "outbound",
    injectionScore: blocked ? 0.95 : 0,
    memoryPoisoningDetected: false,
    secretLeakDetected,
    unauthorizedDiscountDetected,
    owaspTags: Array.from(tagSet),
    matchedRules: Array.from(new Set(matchedRules)),
    decodedSnippets: [],
    piiCount: piiRedactions.length,
    piiRedactions,
    passes: [
      {
        pass: 6,
        name: "outbound_secret_discount_pii_guard",
        changed: blocked || piiRedactions.length > 0,
        findings: matchedRules,
      },
    ],
    normalizedInspectionText: normalized.slice(0, 1200),
    sanitizedForLlm: redactedText.slice(0, 2400),
    latencyMs: Math.max(1, Date.now() - startedAt),
  };
}
