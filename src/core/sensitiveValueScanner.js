/**
 * sensitiveValueScanner.js (TASK-036)
 *
 * Shared source-side extraction of the high-confidence secret *value* scanner
 * that lives in template_project/.claude/hooks/sensitive-data-guard.sh. One semantic
 * implementation is consumed by the runtime hook mirror (TASK-038/039) and the
 * PROJECT_IMPORTANT.md renderer (TASK-037).
 *
 * Scope is the value scanner only: vendor/API-key patterns, JWT, private-key
 * block, SHA-256 exact-value allowlist matching, and the
 * security.sensitiveDataGate config read. File/path classification and Bash
 * command-shape logic stay in the hook.
 *
 * Leak-safety contract: return values carry labels only — never a secret
 * value, prefix, suffix, excerpt, or hash of a matched secret.
 */

import { createHash } from 'node:crypto';

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

// --- high-confidence secret value patterns ---
// `password: <value>` credentials. Code is no value: a path from a well-known object (`process.env.X`,
// `config.x`) or a closed call. Any other dotted word can be a password (`correct.horse.battery`).
// A name made of random characters is a value even in code form: two digit groups split by letters, or
// six 1-3 character pieces in a row (`Zx9KqLmPwRt`), which no ordinary name has. That second test
// needs real letter case, so the key words spell out both cases instead of using the `i` flag.
const anyCase = (words) => words.replace(/[a-z]/g, (ch) => `[${ch}${ch.toUpperCase()}]`);
const CREDENTIAL_KEY = anyCase('(?:password|passwd|secret(?:[_-]?(?:access[_-]?)?key)?|api[_-]?key|access[_-]?token|auth[_-]?token)');
const KNOWN_OBJECT = anyCase('(?:process\\.env|import\\.meta\\.env|os\\.environ|config|cfg|conf|settings|options|opts|props|params|args|env|response|resp|res|request|req|result|data|body|payload|this|self|ctx|context|state)');
const RANDOM_PIECES = String.raw`(?:(?:[A-Z]{1,3}(?![A-Z])[a-z]?|[a-z]{1,2}|\d{1,3})(?![a-z])){6}`;
const GENERIC_CREDENTIAL_RE = new RegExp(
  String.raw`${CREDENTIAL_KEY}['"]?\s*[:=]\s*(?!${KNOWN_OBJECT}(?:\.(?![A-Za-z_$]*\d+[A-Za-z_$]+\d|[\w$]*?${RANDOM_PIECES})[A-Za-z_$][\w$]*)+!?(?=[\s;,)\]}\[:?|&'"\x60\\]|$)`
  + String.raw`|(?![\w$.]*?(?:\d[A-Za-z_$]+\d|${RANDOM_PIECES}))[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\((?:[^()\n]|\([^()\n]*\))*\)(?![A-Za-z0-9]))['"]?[A-Za-z0-9/+=_.\-]{16,}`,
  'g',
);
// Semantically identical to TOKEN_PATTERNS in sensitive-data-guard.sh.
// AKIA/ASIA/AIza prefixes are pure base64-compatible text, so an encoded blob
// can contain a coincidental key-shaped substring — those rules must stand
// alone with no base64/base64url character on either side.
const TOKEN_PATTERNS = [
  { label: 'OpenAI/Anthropic-style API key', re: /\bsk-(?:proj-|ant-|svc-|acct-|admin-)?[A-Za-z0-9_-]{20,}/g },
  { label: 'AWS access key id', re: /(?<![A-Za-z0-9+/_-])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9+/_-])/g },
  { label: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g },
  { label: 'GitHub fine-grained token', re: /\bgithub_pat_[A-Za-z0-9_]{20,}/g },
  { label: 'GitLab token', re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { label: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
  { label: 'Google API key', re: /(?<![A-Za-z0-9+/_-])AIza[0-9A-Za-z_-]{20,}(?![A-Za-z0-9+/_-])/g },
  { label: 'Stripe live key', re: /\b[srp]k_live_[A-Za-z0-9]{20,}/g },
  { label: 'JWT', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  // Whole-block pattern must precede the BEGIN-marker pattern so redactText
  // consumes the full PEM span before the marker can match inside it.
  { label: 'private-key-block', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g },
  { label: 'private key block', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g },
  { label: 'generic-credential', re: GENERIC_CREDENTIAL_RE },
];

// generic-credential matches `key = "value"`; an operator allowlists the bare
// secret VALUE, so the digest must also be checked against the value alone.
function isAllowlisted(allowed, label, matched) {
  if (allowed.has(sha256(matched))) return true;
  if (label !== 'generic-credential') return false;
  const value = matched.replace(/^[^:=]*[:=]\s*['"]?/, '');
  return value.length > 0 && allowed.has(sha256(value));
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

/**
 * Scan text for high-confidence secret values.
 *
 * @param {string} text
 * @param {{ allowlistHashes?: string[], gateEnabled?: boolean }} [options]
 *   allowlistHashes: SHA-256 hex digests of explicitly approved exact values.
 *   gateEnabled: pass isSensitiveDataGateEnabled(config); when false the scan
 *   reports the gate's exit-0 semantics (no detection) like today's hook.
 * @returns {{ hasSecret: boolean, allowed: boolean, labels: string[] }}
 *   labels only — never values, excerpts, or hashes.
 */
export function scanText(text, options = {}) {
  const { allowlistHashes = [], gateEnabled = true } = options || {};
  const clean = { hasSecret: false, allowed: false, labels: [] };
  if (gateEnabled === false) return clean;
  if (typeof text !== 'string' || text.length === 0) return clean;

  // sha256() emits lowercase hex; normalize caller/config digests so an
  // uppercase-but-valid allowlist entry cannot silently fail to match.
  const allowed = new Set(
    Array.isArray(allowlistHashes)
      ? allowlistHashes.filter((h) => typeof h === 'string').map((h) => h.toLowerCase())
      : [],
  );

  const labels = new Set();
  let sawAllowlisted = false;
  for (const { label, re } of TOKEN_PATTERNS) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      if (isAllowlisted(allowed, label, match[0])) {
        sawAllowlisted = true;
        continue;
      }
      labels.add(label);
    }
  }

  if (labels.size === 0) {
    return { hasSecret: false, allowed: sawAllowlisted, labels: [] };
  }
  return { hasSecret: true, allowed: false, labels: [...labels] };
}

/**
 * Redact high-confidence secret values from text, replacing each matched
 * span with `[REDACTED:<label>]` — the label names the pattern class, never
 * the value. Allowlisted exact values are left intact; gate-off is a clean
 * passthrough. Never throws; non-string input returns `{text, redacted:false,
 * labels:[]}` with `text` echoed back.
 *
 * @param {string} text
 * @param {{ allowlistHashes?: string[], gateEnabled?: boolean }} [options]
 * @returns {{ text: string, redacted: boolean, labels: string[] }}
 */
export function redactText(text, options = {}) {
  const { allowlistHashes = [], gateEnabled = true } = options || {};
  const clean = { text, redacted: false, labels: [] };
  if (gateEnabled === false) return clean;
  if (typeof text !== 'string' || text.length === 0) return clean;

  const allowed = new Set(
    Array.isArray(allowlistHashes)
      ? allowlistHashes.filter((h) => typeof h === 'string').map((h) => h.toLowerCase())
      : [],
  );

  const labels = new Set();
  let out = text;
  for (const { label, re } of TOKEN_PATTERNS) {
    const marker = `[REDACTED:${label}]`;
    out = out.replace(re, (match) => {
      if (isAllowlisted(allowed, label, match)) return match;
      labels.add(label);
      return marker;
    });
  }
  return { text: out, redacted: labels.size > 0, labels: [...labels] };
}

/**
 * Gate toggle: enabled unless security.sensitiveDataGate === false
 * (mirrors the hook's explicit-false check on .ukit/storage/config.json).
 *
 * @param {object|null|undefined} config injected config object
 * @returns {boolean}
 */
export function isSensitiveDataGateEnabled(config) {
  if (config && config.security && config.security.sensitiveDataGate === false) {
    return false;
  }
  return true;
}

/**
 * Load the SHA-256 exact-value allowlist from an injected config object.
 * Accepts security.allowlist.values (mirror of allowlist.json) or
 * security.sensitiveDataAllowlist; keeps only well-formed 64-hex digests.
 *
 * @param {object|null|undefined} config
 * @returns {string[]} SHA-256 hex digests
 */
export function loadSensitiveAllowlist(config) {
  if (!config || typeof config !== 'object') return [];
  const security = config.security && typeof config.security === 'object' ? config.security : {};
  const candidates = [];
  if (security.allowlist && Array.isArray(security.allowlist.values)) {
    candidates.push(...security.allowlist.values);
  }
  if (Array.isArray(security.sensitiveDataAllowlist)) {
    candidates.push(...security.sensitiveDataAllowlist);
  }
  // Normalize to lowercase: sha256() emits lowercase hex, and an
  // uppercase-but-valid config digest must still match (audit D1).
  return candidates
    .filter((v) => typeof v === 'string' && SHA256_HEX_RE.test(v))
    .map((v) => v.toLowerCase());
}
