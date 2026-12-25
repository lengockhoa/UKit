// What the delivery-scope tool carries into the open v5 integration for V5-05 and V5-06, read from the real ledgers
// with one row of each opened again, so that the case does not depend on work still being open.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../..'); const REAL = path.join(ROOT, 'docs/release/v5-trace');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-carry-')); afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const LEDGER = path.join(tmp, 'open'); fs.cpSync(REAL, LEDGER, { recursive: true });
for (const ws of ['V5-05', 'V5-06']) { const f = path.join(LEDGER, `${ws}.json`); const L = JSON.parse(fs.readFileSync(f, 'utf8')); L.requirements.findLast((r) => r.status === 'done' && !['461', '462'].includes(r.id)).status = 'partial'; fs.writeFileSync(f, JSON.stringify(L)); }
const candidate = crypto.createHash('sha256').update('candidate under test').digest('hex');
const run = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs'), '--version', '5.2.84', '--candidate', candidate, '--ledger', LEDGER, ...a], { encoding: 'utf8' });
const real = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs'), '--version', '5.2.84', '--candidate', candidate, '--ledger', LEDGER], { encoding: 'utf8' }));
const ledgerWith = (ws, change) => { const dir = fs.mkdtempSync(path.join(tmp, 'ledger-')); for (const f of fs.readdirSync(LEDGER).filter((x) => /^V5-\d\d\.json$/.test(x))) fs.copyFileSync(path.join(LEDGER, f), path.join(dir, f)); const L = JSON.parse(fs.readFileSync(path.join(dir, `${ws}.json`), 'utf8')); change(L); fs.writeFileSync(path.join(dir, `${ws}.json`), JSON.stringify(L)); return dir; };

describe('V5-05 and V5-06 candidate and proof carried forward', () => {
  it.each(['V5-05', 'V5-06'])('%s:462 the current candidate and its proof go to the open v5 integration while related rows are open', (ws) => {
    const L = JSON.parse(fs.readFileSync(path.join(LEDGER, `${ws}.json`), 'utf8')); const e = real.slices.find((s) => s.workstream === ws);
    const open = L.requirements.filter((r) => !['done', 'na'].includes(r.status) && !['461', '462'].includes(r.id)).map((r) => `${ws}:${r.id}`);
    expect(open.length).toBeGreaterThan(0); expect(e.openItems).toEqual(open); expect(e.determination).toBe('carried-forward'); expect(e.reason).toContain(real.integrationTask);
    expect([e.candidate, e.version]).toEqual([candidate, '5.2.84']); expect(e.accepted.rows + open.length).toBeGreaterThanOrEqual(e.accepted.total - 2);
    // the proof is what the accepted rows cite, as it is in this tree
    const cited = new Set(L.requirements.filter((r) => r.status === 'done').flatMap((r) => r.evidence.map((id) => L.refs[id])).filter((r) => !r.startsWith('commit:')).map((r) => r.replace(/^\w+:/, '').split('#')[0]));
    const h = crypto.createHash('sha256'); for (const f of [...cited].sort()) h.update(`${f}\0`).update(fs.readFileSync(path.join(ROOT, f)));
    expect(e.proof).toEqual({ files: cited.size, sha256: h.digest('hex'), unproved: [] });
    // a proof that is gone is carried as open, and the slice cannot be called final
    const done = L.requirements.find((r) => r.status === 'done' && r.evidence.some((id) => L.refs[id].startsWith('test:'))); let gone;
    const dir = ledgerWith(ws, (c) => { gone = `ref-gone`; c.refs[gone] = `test:tests/trace/b48/l3-carry-forward.test.js#${['a test that', 'was renamed'].join(' ')}`; c.requirements.find((r) => r.id === done.id).evidence = [gone]; });
    const lost = JSON.parse(run('--ledger', dir).stdout).slices.find((s) => s.workstream === ws); expect(lost.proof.unproved).toEqual([`${ws}:${done.id}`]);
    const final = run('--final', ws); expect(final.status).toBe(2); expect(final.stderr).toMatch(new RegExp(`${ws} cannot be final: ${open.length} open row`));
    const allDone = ledgerWith(ws, (c) => { for (const r of c.requirements) if (!['done', 'na'].includes(r.status)) { r.status = 'done'; r.evidence = []; } c.refs['ref-gone'] = 'doc:docs/release/no-such-proof.json'; c.requirements.find((r) => r.id === done.id).evidence = ['ref-gone']; });
    const refused = run('--final', ws, '--ledger', allDone); expect(refused.status).toBe(2); expect(refused.stderr).toMatch(new RegExp(`the proof of 1 accepted row\\(s\\) is gone, first ${ws}:${done.id}`));
  });
});
