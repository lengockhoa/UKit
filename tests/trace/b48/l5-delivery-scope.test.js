// @test-size small
// b48 lane 5: the retained delivery-scope determination of the published 5.2.83 for V5-15 and V5-16, recomputed by the
// real command from the ledger rows as they stood at the published commit.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l5-delivery-scope.json'), 'utf8'));
const { version, commit } = doc.published;
let dir;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-scope-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Runs the command over a ledger directory; slices other than `rows` are complete. */
function determine(name, rows, extra = [], candidate = commit) {
  const ledger = path.join(dir, name); fs.mkdirSync(ledger, { recursive: true });
  for (let n = 1; n <= 20; n += 1) {
    const ws = `V5-${String(n).padStart(2, '0')}`;
    fs.writeFileSync(path.join(ledger, `${ws}.json`), JSON.stringify(rows[ws] ?? { requirements: [{ id: '001', status: 'done', evidence: [] }] }));
  }
  const r = spawnSync(process.execPath, ['scripts/release/delivery-scope-determination.mjs', '--version', version, '--candidate', candidate, '--ledger', ledger, ...extra], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 });
  return { code: r.status, err: r.stderr, slice: (ws) => JSON.parse(r.stdout).slices.find((s) => s.workstream === ws) };
}
const same = (now, kept) => {
  for (const k of ['determination', 'reason', 'openItems', 'version', 'candidate']) expect(now[k], k).toEqual(kept[k]);
  for (const k of ['rows', 'total', 'proof']) expect(now.accepted[k], k).toEqual(kept.accepted[k]);
};
const kept = (ws) => doc.determination.slices.find((s) => s.workstream === ws);
const finished = (ws) => { const l = structuredClone(doc.ledgerAtTag[ws]); for (const r of l.requirements) if (r.status === 'partial') r.status = 'done'; return l; };
const ownerFile = (ws) => { const f = path.join(dir, `owner-${ws}.json`); fs.writeFileSync(f, JSON.stringify({ authority: 'project-owner', statement: `${ws} is final`, recordedAt: '2026-12-22T00:00:00Z', slices: [ws], version, candidate: commit })); return f; };

describe('delivery scope of the published candidate', () => {
  for (const [ws, open] of [['V5-15', 151], ['V5-16', 232]]) {
    it(`${ws}:461 the published slice is still part of the open integration because its own rows are open`, () => {
      expect(kept(ws)).toMatchObject({ determination: 'carried-forward', version: '5.2.83', candidate: commit });
      expect(kept(ws).openItems).toHaveLength(open);
      same(determine('tag', doc.ledgerAtTag).slice(ws), kept(ws));
      // the other answer needs both: no open row and an owner record for this candidate
      expect(determine('tag', doc.ledgerAtTag, ['--final', ws, '--authorization', ownerFile(ws)])).toMatchObject({ code: 2, err: expect.stringContaining(`${ws} cannot be final: ${open} open row(s)`) });
      const done = { [ws]: finished(ws) };
      expect(determine('done', done, ['--final', ws]).err).toContain('no recorded owner authorization');
      expect(determine('done', done, ['--final', ws, '--authorization', ownerFile(ws)]).slice(ws)).toMatchObject({ determination: 'final-delivery', openItems: [] });
    });
  }

  it('V5-15:462 while related rows are open the slice carries its candidate and its own accepted proof into the release', () => {
    const slice = determine('tag', doc.ledgerAtTag).slice('V5-15');
    const { requirements, refs } = doc.ledgerAtTag['V5-15'];
    const accepted = requirements.filter((r) => r.status === 'done' || r.status === 'na');
    expect(slice).toMatchObject({ determination: 'carried-forward', candidate: commit, accepted: { rows: accepted.length, total: 500 } });
    expect(slice.reason).toContain('carried forward into the open v5 integration');
    expect(new Set(slice.accepted.proof)).toEqual(new Set(accepted.flatMap((r) => r.evidence.map((e) => refs[e]))));
    expect(slice.accepted.proof.length).toBeGreaterThan(100);
    // a new candidate is the one carried; related work finishing ends the open list and keeps the proof
    expect(determine('tag', doc.ledgerAtTag, [], 'ab12'.repeat(10)).slice('V5-15').candidate).toBe('ab12'.repeat(10));
    const end = determine('done', { 'V5-15': finished('V5-15') }, ['--final', 'V5-15', '--authorization', ownerFile('V5-15')]).slice('V5-15');
    expect([end.openItems, end.determination, end.accepted.proof.length]).toEqual([[], 'final-delivery', slice.accepted.proof.length]);
  });
});
