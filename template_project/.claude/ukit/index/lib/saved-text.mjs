import fs from 'node:fs';
import { redactText } from '../../runtime/sensitive-value-scanner.mjs';
import { blocksOf } from './batch-kit.mjs';

// What a test prints is kept in the run folder, so secret values are removed first: known key formats, and the value of
// every environment variable whose name says it is a secret (as written and as escaped inside the JSON report).
const SECRET_ENV = /TOKEN|SECRET|PASSW|API_?KEY|PRIVATE_?KEY|CREDENTIAL/i;
const secretsOf = (env) => Object.entries(env).flatMap(([name, value]) => {
  if (!SECRET_ENV.test(name) || !value || value.length < 8) return [];
  const once = JSON.stringify(value).slice(1, -1); // text a test printed as JSON is escaped again in the report
  return [...new Set([JSON.stringify(once).slice(1, -1), once, value])].map((v) => [v, `[REDACTED:${name}]`]);
});
const without = (text, secrets) => {
  if (!text) return text;
  let out = text;
  for (const [v, mark] of secrets) if (out.includes(v)) out = out.split(v).join(mark);
  return redactText(out).text;
};
export const redactSaved = (text, env = process.env) => without(text, secretsOf(env));

/** JSON for a file or the screen: names and messages of tests may carry what a test printed. The text is only taken apart when there is something to remove. */
export function safeJson(value, indent) {
  const text = JSON.stringify(value, null, indent); const secrets = secretsOf(process.env);
  if (!text || without(text, secrets) === text) return text;
  const known = new Map(); // a big audit names the same files millions of times
  const safe = (s) => { let out = known.get(s); if (out === undefined) known.set(s, out = without(s, secrets)); return out; };
  const clean = (v) => (typeof v === 'string' ? safe(v) : Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [safe(k), clean(x)])) : v);
  return JSON.stringify(clean(JSON.parse(text)), null, indent);
}

const SAVED_BLOCK = 1 << 20; const SEAM = 32 * 1024;
/** redactSaved over a file of any size, a block at a time. A block ends only where the text around the cut reads the same in one piece and in two, so no secret is cut in half. */
export function redactFile(file, env = process.env, block = SAVED_BLOCK) {
  function* pieces() {
    let held = '';
    for (const text of blocksOf(file, block)) {
      held += text;
      if (held.length < block) continue;
      for (let cut = held.length - SEAM, tries = 0; tries < 24 && cut > 0; cut -= 1021, tries += 1) {
        const at = /[\uDC00-\uDFFF]/.test(held[cut]) ? cut - 1 : cut; const [a, b] = [held.slice(Math.max(0, at - SEAM), at), held.slice(at, at + SEAM)];
        if (redactSaved(a + b, env) !== redactSaved(a, env) + redactSaved(b, env) && held.length < 16 * block) continue;
        yield held.slice(0, at); held = held.slice(at); break;
      }
    }
    if (held) yield held;
  }
  let found = false; for (const p of pieces()) if (redactSaved(p, env) !== p) { found = true; break; }
  if (!found) return false;
  const safe = `${file}.safe`; const fd = fs.openSync(safe, 'w');
  try { for (const p of pieces()) fs.writeSync(fd, redactSaved(p, env)); } finally { fs.closeSync(fd); }
  fs.renameSync(safe, file); return true;
}
