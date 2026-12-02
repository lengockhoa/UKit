// Mission redaction. Contract:
//   redactText(text) -> { text, redactions: [{label, count}] }   (never throws; non-string -> '')
// Secret patterns come from sensitive-value-scanner.mjs (TOKEN_PATTERNS) plus a generic
// `password|secret|token|api_key = value` assignment rule. Values are replaced with
// `[REDACTED:<label>]`; the redactions list holds labels and counts only, never values.
import { TOKEN_PATTERNS } from '../sensitive-value-scanner.mjs';

// Keyword may follow a _/- prefix (DB_PASSWORD, GITHUB_TOKEN). A lookbehind, not a lazy
// [\w-]*? prefix: that one backtracks quadratically on long a-a-a-… runs (200 KB ≈ 20 s).
const ASSIGN_RE = /(?<![A-Za-z0-9])((?:pass(?:word|wd|phrase)?|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|token)["']?\s*[:=]\s*)(?:(["'])([^"'\r\n]{6,})\2|(["']?)([^\s"']{6,})\4)/gi;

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
    out = out.replace(ASSIGN_RE, (_m, pre) => { bump('credential assignment'); return `${pre}[REDACTED:credential assignment]`; });
    return { text: out, redactions: [...counts].map(([label, count]) => ({ label, count })) };
  } catch {
    return { text: '[REDACTION-FAILED]', redactions: [{ label: 'redaction-error', count: 1 }] };
  }
}
