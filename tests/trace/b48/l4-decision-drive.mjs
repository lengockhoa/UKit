// The Auto Decision scenarios on an install made from this source tree: a `ukit` command in its own prefix, HOME and
// CODEX_HOME, a project made by `ukit install`, the registered hook commands, and a counting stand-in for the decision CLI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkWorld } from '../../../scripts/e2e/lib/update-world.mjs';
import { SCENARIOS, at } from '../../../scripts/e2e/lib/decision-scenarios.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..'); export { at };
export function drive(...names) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-dec-')));
  try {
    const w = mkWorld(base, 'src'); const f = path.join(w.prefix, 'bin', 'ukit'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `#!/bin/sh\nexec node "${REPO}/bin/ukit" "$@"\n`, { mode: 0o755 });
    return Object.fromEntries(names.map((n) => (typeof n === 'function' ? [n.name, n(w)] : [n, SCENARIOS[n](w)])));
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); }
}
/** Every dotted path of `want` has its value in `o`; returns the ones that do not. */
export const misses = (o, want) => Object.entries(want).filter(([k, v]) => JSON.stringify(at(o, k)) !== JSON.stringify(v)).map(([k, v]) => `${k}: ${JSON.stringify(at(o, k))?.slice(0, 200)} instead of ${JSON.stringify(v)}`);
/** The part of the committed expectations (written before the recorded journey) that starts with one of these prefixes. */
export const expected = (...prefix) => Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l4-decision-expectations.json'), 'utf8')).candidate).filter(([k]) => prefix.some((p) => k.startsWith(`${p}.`))));
