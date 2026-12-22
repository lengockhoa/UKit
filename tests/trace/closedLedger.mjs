// A final-delivery run of the shipped generator needs a slice with no open row and a recorded
// owner authorization. The real ledger still has open rows, so the FINAL branch is driven on a
// fixture ledger: the real files with every row closed. `realLedgerRefuses` asserts the other side.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const REAL_LEDGER = path.join(ROOT, 'docs/release/v5-trace');
const SCRIPT = path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs');
let ledger = null;

export function closedLedger() {
  if (ledger) return ledger;
  ledger = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-closed-ledger-'));
  process.on('exit', () => fs.rmSync(ledger, { recursive: true, force: true }));
  for (const file of fs.readdirSync(REAL_LEDGER).filter((f) => /^V5-\d+\.json$/.test(f))) {
    const doc = JSON.parse(fs.readFileSync(path.join(REAL_LEDGER, file), 'utf8'));
    for (const row of doc.requirements) row.status = 'done';
    fs.writeFileSync(path.join(ledger, file), JSON.stringify(doc));
  }
  return ledger;
}

/** CLI arguments for a final run of `ws` on the closed fixture ledger, authorized for this exact candidate. */
export function finalArgs(ws, { version, candidate }) {
  const file = path.join(closedLedger(), `auth-${ws}-${version}-${String(candidate).slice(0, 12)}.json`);
  fs.writeFileSync(file, JSON.stringify({
    authority: 'project-owner', statement: `fixture: deliver ${ws}`, recordedAt: new Date().toISOString(), slices: [ws], version, candidate,
  }));
  return ['--ledger', closedLedger(), '--authorization', file, '--final', ws];
}

/** On the real ledger the same authorized request is refused, naming the open rows. */
export function realLedgerRefuses(ws, { version, candidate }) {
  const args = finalArgs(ws, { version, candidate });
  args[1] = REAL_LEDGER;
  const run = spawnSync(process.execPath, [SCRIPT, '--version', version, '--candidate', candidate, ...args], { cwd: ROOT, encoding: 'utf8' });
  const open = JSON.parse(fs.readFileSync(path.join(REAL_LEDGER, `${ws}.json`), 'utf8')).requirements
    .filter((r) => r.status !== 'done' && r.status !== 'n/a' && !['461', '462'].includes(String(r.id))).length;
  return open === 0 ? run.status === 0 : run.status !== 0 && run.stderr.includes(`${ws} cannot be final: ${open} open row(s)`);
}
