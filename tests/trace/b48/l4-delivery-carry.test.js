// The delivery-scope command reads a slice's real rows: open work keeps the slice in the v5 integration and names what is open,
// and the accepted rows travel with the exact candidate. Finished work alone does not make a slice final; an owner record for that candidate does.
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '../../..'); const TOOL = path.join(REPO, 'scripts/release/delivery-scope-determination.mjs'); const REAL = path.join(REPO, 'docs/release/v5-trace');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-carry-')); afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const version = '9.9.9'; const candidate = createHash('sha256').update('candidate').digest('hex');
const run = (...a) => { const r = spawnSync('node', [TOOL, '--version', version, '--candidate', candidate, ...a], { cwd: tmp, encoding: 'utf8', timeout: 60_000 }); return { exit: r.status, err: r.stderr, rec: r.status === 0 ? JSON.parse(r.stdout) : null }; };
const slice = (r, ws) => r.rec.slices.find((s) => s.workstream === ws); const read = (dir, ws) => fs.readFileSync(path.join(dir, `${ws}.json`), 'utf8'); const isOpen = (r) => r.status !== 'done' && r.status !== 'n/a' && !['461', '462'].includes(r.id);
function ledgers(ws, change) { const dir = fs.mkdtempSync(path.join(tmp, 'ledger-')); for (const f of fs.readdirSync(REAL)) if (/^V5-\d\d\.json$/.test(f)) fs.copyFileSync(path.join(REAL, f), path.join(dir, f)); const j = JSON.parse(read(dir, ws)); change(j.requirements); fs.writeFileSync(path.join(dir, `${ws}.json`), JSON.stringify(j)); return dir; }
const owner = (over = {}) => { const f = path.join(tmp, `owner-${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify({ authority: 'project-owner', statement: 'ship this slice', recordedAt: '2026-01-01T00:00:00Z', slices: ['V5-08', 'V5-12', 'V5-18'], version, candidate, ...over })); return f; };

const carries = (ws) => () => {
    const rows = JSON.parse(read(REAL, ws)).requirements; const s = slice(run(), ws);
    expect(s).toMatchObject({ determination: 'carried-forward', version, candidate, openItems: rows.filter(isOpen).map((r) => `${ws}:${r.id}`), accepted: { rows: rows.filter((r) => r.status === 'done' || r.status === 'n/a').length, total: rows.length, ledgerSha256: createHash('sha256').update(read(REAL, ws)).digest('hex') } });
    // one row reopened: it is named, and an owner record cannot make the slice final over it
    const open = ledgers(ws, (l) => { for (const r of l) r.status = 'done'; l.find((r) => r.id === '041').status = 'partial'; }); const o = slice(run('--ledger', open), ws);
    expect(o.determination).toBe('carried-forward'); expect(o.openItems).toEqual([`${ws}:041`]); expect(o.accepted.rows).toBe(rows.length - 1); expect(o.reason).toContain('open v5 integration');
    const no = run('--ledger', open, '--final', ws, '--authorization', owner()); expect(no.exit).toBe(2); expect(no.err).toContain(`1 open row(s), first ${ws}:041`);
    // everything finished: still carried until the owner names this slice, version and candidate
    const done = ledgers(ws, (l) => { for (const r of l) r.status = 'done'; }); expect(slice(run('--ledger', done), ws)).toMatchObject({ determination: 'carried-forward', openItems: [], candidate });
    expect(run('--ledger', done, '--final', ws).err).toContain('no recorded owner authorization'); expect(run('--ledger', done, '--final', ws, '--authorization', owner({ candidate: 'a'.repeat(64) })).err).toContain('not this candidate'); expect(run('--ledger', done, '--final', ws, '--authorization', owner({ slices: ['V5-01'] })).err).toContain('does not name it');
    expect(slice(run('--ledger', done, '--final', ws, '--authorization', owner()), ws)).toMatchObject({ determination: 'final-delivery', version, candidate, authorization: { statement: 'ship this slice' } });
};
describe('a slice and the v5 release', () => {
  it('[V5-08:462] the committed rows of the slice travel with the candidate; what is open is named and keeps it in the integration', carries('V5-08'), 120_000);
  it('[V5-12:462] the committed rows of the slice travel with the candidate; what is open is named and keeps it in the integration', carries('V5-12'), 120_000);
  it('[V5-18:462] the committed rows of the slice travel with the candidate; what is open is named and keeps it in the integration', carries('V5-18'), 120_000);
});
