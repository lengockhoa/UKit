// prompt-injection-cap.mjs - aggregate UserPromptSubmit context cap (WP-R3), used by hook-chain-runner.
// WP-R3: aggregate cap on the joined UserPromptSubmit context. Trims the LOWEST-value (latest, advisory)
// lines first; never trims shell-watch ACTION / [ukit-update] / STOP / BLOCKED / WAITING ON YOU lines, a PROJECT_IMPORTANT
// block, or JSON documents (a notice after one would make it unreadable for the host, so blank lines alone never count as trimmed). Appends a one-line trim notice. Config: compact.maxPromptInjectionChars.
export const DEFAULT_MAX_PROMPT_INJECTION_CHARS = 4000;
const PROTECTED_LINE_RE = /\[ukit-shell-watch\] ACTION|\[ukit-update\]|\bSTOP\b|\bBLOCKED\b|WAITING ON YOU|PROJECT_IMPORTANT/;
export function capPromptInjection(text, cap = DEFAULT_MAX_PROMPT_INJECTION_CHARS) {
  if (typeof text !== 'string' || !(cap > 0) || text.length <= cap) return text;
  const lines = text.split('\n');
  const keep = new Array(lines.length).fill(true);
  const prot = lines.map((l) => {
    const t = l.trimStart();
    return !t || PROTECTED_LINE_RE.test(l) || t.startsWith('{') || t.startsWith('}');
  });
  let inBlock = false;
  lines.forEach((l, i) => {
    if (l.includes('--- BEGIN PROJECT_IMPORTANT.md ---')) inBlock = true;
    if (inBlock) prot[i] = true;
    if (l.includes('--- END PROJECT_IMPORTANT.md ---')) inBlock = false;
  });
  let total = text.length;
  let trimmed = 0;
  for (let i = lines.length - 1; i >= 0 && total > cap; i -= 1) {
    if (prot[i]) continue;
    keep[i] = false;
    total -= lines[i].length + 1;
    trimmed += lines[i].length + 1;
  }
  if (!trimmed) return text;
  const body = lines.filter((_, i) => keep[i]).join('\n').replace(/\n+$/, '');
  return `${body}\n[ukit] ${trimmed} chars of advisory context trimmed\n`;
}

