// The state in which `delivery-scope-determination.mjs --final` is allowed: the repository's own ledger
// with every row of the named slices closed, plus an owner record for exactly this version and candidate.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LEDGER_DIR = fileURLToPath(new URL('../../docs/release/v5-trace', import.meta.url));

/** Writes the fixture under `dir` (caller-owned temp folder) and returns the extra CLI arguments. */
export function finishedLedgerArgs(dir, slices, { version, candidate }) {
  const ledger = path.join(dir, 'finished-ledger');
  fs.mkdirSync(ledger, { recursive: true });
  for (const f of fs.readdirSync(LEDGER_DIR).filter((n) => /^V5-\d\d\.json$/.test(n))) {
    const doc = JSON.parse(fs.readFileSync(path.join(LEDGER_DIR, f), 'utf8'));
    if (slices.includes(f.slice(0, 5))) for (const r of doc.requirements) if (r.status !== 'n/a') r.status = 'done';
    fs.writeFileSync(path.join(ledger, f), JSON.stringify(doc));
  }
  const authorization = path.join(dir, 'owner-authorization.json');
  fs.writeFileSync(authorization, JSON.stringify({ authority: 'project-owner', statement: `${slices.join(', ')} is final`, recordedAt: '2026-12-22T00:00:00Z', slices, version, candidate }));
  return ['--ledger', ledger, '--authorization', authorization];
}
