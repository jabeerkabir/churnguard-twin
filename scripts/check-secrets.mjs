#!/usr/bin/env node
/**
 * Zero-dependency secret-pattern scanner for CI and pre-commit verification.
 * Scans production source & config files so no live API keys or private signing keys slip into git.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["src", "worker", "shared", "functions", "migrations"];
const SINGLE_FILES = [
  "wrangler.jsonc",
  "package.json",
  "README.md",
  "SECURITY.md",
  "index.html",
];

const PATTERNS = [
  { name: "Google API key", re: /AIza[0-9A-Za-z_-]{20,}/ },
  { name: "Stripe live key", re: /sk_live_[0-9A-Za-z]{16,}/ },
  { name: "Stripe test key", re: /sk_test_[0-9A-Za-z]{16,}/ },
  { name: "Anthropic key", re: /sk-ant-[0-9A-Za-z_-]{20,}/ },
  { name: "OpenAI secret key", re: /sk-proj-[0-9A-Za-z_-]{20,}/ },
  { name: "PEM private key", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  {
    name: "Ed25519 private JWK d-parameter",
    re: /"crv"\s*:\s*"Ed25519"[^}]{0,120}"d"\s*:\s*"[A-Za-z0-9_-]{20,}"/,
  },
];

const files = [];

function walk(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else {
      files.push(full);
    }
  }
}

for (const root of ROOTS) walk(root);
for (const file of SINGLE_FILES) {
  if (existsSync(file)) files.push(file);
}

const hits = [];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const pattern of PATTERNS) {
    if (pattern.re.test(text)) {
      hits.push(`${file}: matched ${pattern.name}`);
    }
  }
}

if (hits.length > 0) {
  console.error("SECRET PATTERN CHECK FAILED:\n" + hits.join("\n"));
  process.exit(1);
}

console.log(`PASS: Secret-pattern check clean across ${files.length} production files.`);
