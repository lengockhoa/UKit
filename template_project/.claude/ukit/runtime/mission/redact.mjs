// Mission redaction. Contract:
//   redactText(text) -> { text, redactions: [{label, count}] }   (never throws; non-string -> '')
// Secret patterns come from sensitive-value-scanner.mjs (TOKEN_PATTERNS) plus a generic
// `password|secret|token|api_key = value` assignment rule. Values are replaced with
// `[REDACTED:<label>]`; the redactions list holds labels and counts only, never values.
import { TOKEN_PATTERNS } from '../sensitive-value-scanner.mjs';

// Keyword may follow a _/- prefix (DB_PASSWORD, GITHUB_TOKEN). A lookbehind, not a lazy
// [\w-]*? prefix: that one backtracks quadratically on long a-a-a-… runs (200 KB ≈ 20 s).
// Quoted values: once 6 chars are read the match cannot fail (closing quote, else run on to the
// line end), so a value longer than the 4000 cap is still redacted whole and the scan stays linear.
// A value that is already a marker is left alone, so redacting stored text again changes nothing.
export const ASSIGN_RE = /(?<![A-Za-z0-9])((?:pass(?:word|wd|phrase)?|pwd|secret(?:[_-]?(?:access[_-]?)?key)?|api[_-]?key|private[_-]?key|access[_-]?token|auth[_-]?token|token)(?:\\*["'])?\s*[:=]\s*)(?!\\*["']?\[REDACTED(?::[a-z ]+)?\])(?:"(?:[^"\\\r\n]|\\.){6,4000}(?:"|(?:[^"\\\r\n]|\\.)*"?)|'(?:[^'\\\r\n]|\\.){6,4000}(?:'|(?:[^'\\\r\n]|\\.)*'?)|(\\+)"(?:[^\\\r\n"]|\2\\(?:\2\\|\2"|[^\\\r\n"])){6,4000}(?:\2"|(?:[^\\\r\n"]|\2\\(?:\2\\|\2"|[^\\\r\n"]))*(?:\2")?)|\\*["']?[^\s"']{6,})/gi;

// `Bearer <token>` / `Basic <b64>` credentials and `scheme://user:password@host` userinfo.
// Case-sensitive scheme, and the token must look like a credential (digit, `=`, `.` or >= 20 chars):
// prose such as "Add a basic implementation" or "HTTP Basic authentication" stays untouched.
const BEARER_RE = /\b(Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{8,})/g;
export const bearerReplacer = (marker) => (m, scheme, tok) => (/[0-9=.]/.test(tok) || tok.length >= 20 ? `${scheme} ${marker}` : m);
export const redactBearer = (text, marker) => String(text).replace(BEARER_RE, bearerReplacer(marker));
// Bounded scheme + lookbehind: linear on long a-a-a-... runs. Shared by every redactor.
export const URL_CRED_RE = /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]{0,31}:\/\/[^\s:@/'"]{1,256}:)[^\s@/'"]+(?=@)/gi;

export function redactText(text) {
  try {
    if (typeof text !== 'string' || !text) return { text: '', redactions: [] };
    let out = text;
    const counts = new Map();
    const bump = (label) => counts.set(label, (counts.get(label) || 0) + 1);
    for (const { label, re } of TOKEN_PATTERNS) {
      const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
      out = out.replace(rx, () => { bump(label); return `[REDACTED:${label}]`; });
    }
    out = out.replace(BEARER_RE, (m, scheme, tok) => { const r = bearerReplacer('[REDACTED:bearer credential]')(m, scheme, tok); if (r !== m) bump('bearer credential'); return r; });
    out = out.replace(URL_CRED_RE, (_m, pre) => { bump('url credential'); return `${pre}[REDACTED:url credential]`; });
    out = out.replace(ASSIGN_RE, (_m, pre) => { bump('credential assignment'); return `${pre}[REDACTED:credential assignment]`; });
    return { text: out, redactions: [...counts].map(([label, count]) => ({ label, count })) };
  } catch {
    return { text: '[REDACTION-FAILED]', redactions: [{ label: 'redaction-error', count: 1 }] };
  }
}
