/**
 * redaction.js (TASK-004)
 *
 * Shared low-level string hygiene for the two privacy gates. This module
 * only knows how to *detect and neutralize* forbidden content inside a
 * single string — it makes no keep/drop/reject decisions. Those stay with
 * each gate so the support boundary remains an independent check.
 *
 * Leak-safety contract (same as sensitiveValueScanner.js): nothing here
 * returns a matched value, excerpt, or hash — only redacted strings and
 * boolean verdicts.
 */

/**
 * Ordered redaction rules. Each rule replaces every match with
 * `[REDACTED:<tag>]`. Vendor-token patterns mirror TOKEN_PATTERNS in
 * src/core/sensitiveValueScanner.js so a value the scanner would flag is
 * also removable here; the scanner is still consulted afterwards as a
 * second signal for anything these patterns miss.
 */
export const REDACTION_RULES = [
  { tag: 'secret', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g },
  { tag: 'secret', re: /\bsk-(?:proj-|ant-|svc-|acct-|admin-)?[A-Za-z0-9_-]{20,}/g },
  { tag: 'secret', re: /(?<![A-Za-z0-9+/_-])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9+/_-])/g },
  { tag: 'secret', re: /\bgithub_pat_[A-Za-z0-9_]{20,}/g },
  { tag: 'secret', re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g },
  { tag: 'secret', re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { tag: 'secret', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
  { tag: 'secret', re: /(?<![A-Za-z0-9+/_-])AIza[0-9A-Za-z_-]{20,}(?![A-Za-z0-9+/_-])/g },
  { tag: 'secret', re: /\b[srp]k_live_[A-Za-z0-9]{20,}/g },
  { tag: 'secret', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { tag: 'secret', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi },
  { tag: 'secret', re: /\bssh-(?:rsa|ed25519|dss)\s+[A-Za-z0-9+/=]{20,}/g },
  // scheme://user:pass@host — credentials and embedded hostnames
  { tag: 'secret', re: /\b(?<!\b[a-z][a-z0-9+.-]*?)[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@[^\s]+/gi },
  // KEY=value assignments for well-known secret names (.env content)
  // the keyword is looked for once per name, so a long name is read in linear time
  {
    tag: 'secret',
    re: /\b[A-Za-z_](?=[A-Za-z0-9_]*?(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL))[A-Za-z0-9_]*\s*=\s*(?:"(?:[^"\\\r\n]|\\(?:\r\n|[\s\S]))*(?:"|\\?)|'(?:[^'\\\r\n]|\\(?:\r\n|[\s\S]))*(?:'|\\?)|[^\s"']+)/g,
  },
  {
    tag: 'secret',
    re: /\b[A-Za-z_](?=[A-Za-z0-9_]*?(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL))[A-Za-z0-9_]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"']+)/g,
  },
  // bare credential assignments: password=…, token: …, "password":"…", ?access_token=…
  {
    tag: 'secret',
    re: /(?<![A-Za-z0-9])(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)["']?\s*[=:]\s*(?:"(?:[^"\\\r\n]|\\(?:\r\n|[\s\S]))*(?:"|\\?)|'(?:[^'\\\r\n]|\\(?:\r\n|[\s\S]))*(?:'|\\?)|[^\s"',;&]+)/gi,
  },
  {
    tag: 'secret',
    re: /(?<![A-Za-z0-9])(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)["']?\s*[=:]\s*(?:"[^"]*"|'[^']*'|[^\s"',;&]+)/gi,
  },
  // HTTP Basic credentials
  { tag: 'secret', re: /\bBasic\s+[A-Za-z0-9+/]{8,}={0,2}/g },
  // UNC paths (\\host\share\…)
  { tag: 'path', re: /\\\\[\w.$-]+(?:\\[^\s"'\\]+)+/g },
  // absolute POSIX paths (two or more segments); a folder name may have letters of any language
  // a folder name with spaces is part of the path while a separator follows it; it never runs past a file
  // extension, a `(line,col)`, a colon or a word that starts error text
  { tag: 'path', re: /(?<![\p{L}\p{N}_.-])\/(?:Users|home|Volumes)\/(?:[\p{L}\p{M}\p{N}_.@+-]+(?:(?<![^\s\/]\.[A-Za-z][A-Za-z0-9]{0,7}) (?!(?:[Ii]s|[Ww]as|[Nn]ot|at|to|from|because|[Ff]ailed|FAILED|[Ee]rrors?|ERROR|[Ww]arning|WARNING|exited|[Cc]annot|[Cc]ould|then|see)(?![\p{L}\p{N}_]))[\p{L}\p{M}\p{N}_.@+-]+){0,5}\/)*[\p{L}\p{M}\p{N}_.@+-]+/gu },
  { tag: 'path', re: /\/[\p{L}\p{M}\p{N}_.@+-]+(?:\/[\p{L}\p{M}\p{N}_.@+-]+)+/gu },
  // absolute Windows paths
  { tag: 'path', re: /\b[A-Za-z]:\\(?:[^\s"'\\]*(?:(?<![^\s\\]\.[A-Za-z][A-Za-z0-9]{0,7}|\(\d+(?:,\d+)*\)|[:;<>|?*][^\s"'\\]*) (?!(?:[Ii]s|[Ww]as|[Nn]ot|at|to|from|because|[Ff]ailed|FAILED|[Ee]rrors?|ERROR|[Ww]arning|WARNING|exited|[Cc]annot|[Cc]ould|then|see)(?![A-Za-z0-9_]))[^\s"'\\:<>|?*]+){0,5}\\)*[^\s"']*/g },
  // email addresses
  { tag: 'pii', re: /\b(?<!(?<![.A-Za-z0-9_])[A-Za-z0-9_]+[.%+-]*)(?<!\b[A-Za-z][.%+-]*)[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
];

/** C0/C1 controls, DEL, bidi/format overrides, zero-width chars, BOM. */
const FORBIDDEN_CHARS_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u2028-\u202E\u2066-\u2069\u200B-\u200D\u2060\uFEFF\uFFF0-\uFFFF]/g;

/**
 * True when the string contains a line break. Persisted telemetry is
 * single-line JSONL; any embedded newline is treated as a log-injection
 * attempt and the whole value is redacted rather than filtered.
 */
export function hasLineBreak(value) {
  return value.includes('\n') || value.includes('\r');
}

/**
 * True when the string still contains content a redaction rule would
 * remove, a line break, or a forbidden control/format character. Used by
 * the support gate to *reject* rather than redact.
 */
export function containsForbiddenContent(value) {
  if (typeof value !== 'string') return false;
  if (hasLineBreak(value)) return true;
  for (const { re } of REDACTION_RULES) {
    re.lastIndex = 0;
    if (re.test(value)) return true;
  }
  FORBIDDEN_CHARS_RE.lastIndex = 0;
  return FORBIDDEN_CHARS_RE.test(value);
}

// Hits of every secret rule are masked together. Each rule reads the original text, so none can hide a quote from
// another (a quoted value ending in a backslash, a URL ending in a quote). It also reads the text as the
// plain-quote rules alone would have left it, one after another, so nothing that way hid comes back.
function maskSecrets(text, rules, marker) {
  const blank = /\s/.test(marker) ? (hit) => '# '.padEnd(hit.length, '#') : (hit) => '#'.repeat(hit.length);
  const spans = [];
  let seen = text;
  for (const re of rules) {
    let inSeen = false; // did the last input, `seen`, hold a hit?
    // a rule anchored at the start would take everything before a complete key block: it reads `seen` only
    const inputs = re.source.startsWith('^') ? [seen] : seen === text ? [text] : [text, seen];
    for (const input of inputs) {
      inSeen = false;
      re.lastIndex = 0;
      for (const hit of input.matchAll(re)) {
        spans.push([hit.index, hit.index + hit[0].length]);
        inSeen = true;
      }
    }
    re.lastIndex = 0;
    // the escape-aware rules are left out of `seen`
    if (inSeen && !re.source.includes('\\r\\n|')) seen = seen.replace(re, blank);
  }
  spans.sort((a, b) => a[0] - b[0]);
  let out = '';
  let end = 0;
  for (const [from, to] of spans) {
    if (from >= end) out += text.slice(end, from) + marker;
    end = Math.max(end, to);
  }
  return out + text.slice(end);
}

/**
 * Redact a single string. Returns the neutralized value — never throws.
 * `scanner` is the sensitiveValueScanner.scanText-compatible second
 * signal; when it flags (or throws) the whole value collapses to a marker
 * because we cannot safely locate what it saw.
 */
export function redactString(value, { scanner, maxChars }) {
  let out = value;

  if (hasLineBreak(out)) return '[REDACTED:multiline]';

  out = maskSecrets(out, REDACTION_RULES.filter((rule) => rule.tag === 'secret').map((rule) => rule.re), '[REDACTED:secret]');
  for (const { tag, re } of REDACTION_RULES) {
    if (tag === 'secret') continue;
    re.lastIndex = 0;
    out = out.replace(re, `[REDACTED:${tag}]`);
  }

  FORBIDDEN_CHARS_RE.lastIndex = 0;
  out = out.replace(FORBIDDEN_CHARS_RE, '');

  if (typeof scanner === 'function') {
    let hit = false;
    try {
      const res = scanner(out);
      hit = Boolean(res && res.hasSecret);
    } catch {
      hit = true; // fail closed: a broken scanner never passes content
    }
    if (hit) return '[REDACTED:secret]';
  }

  if (out.length > maxChars) {
    const marker = '…[TRUNCATED]';
    out = `${out.slice(0, Math.max(0, maxChars - marker.length))}${marker}`;
  }
  return out;
}
