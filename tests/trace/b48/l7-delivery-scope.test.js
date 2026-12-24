// @test-size small
// b48 lane 7: the retained delivery-scope determination of the published 5.2.83 for twelve more slices, recomputed by the
// real command from the ledger rows as they stood at the published commit (same basis as l5-delivery-scope.test.js).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeResolver } from '../../../scripts/release/trace-master.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l7-delivery-scope.json'), 'utf8'));
const { version, commit } = doc.published;
const kept = (ws) => doc.determination.slices.find((s) => s.workstream === ws);
const closed = (r) => r.status === 'done' || r.status === 'na';
let dir; let tag;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l7-scope-')); tag = determine('tag', doc.ledgerAtTag); });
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
const owner = (ws) => { const f = path.join(dir, `owner-${ws}.json`); fs.writeFileSync(f, JSON.stringify({ authority: 'project-owner', statement: `${ws} is final`, recordedAt: '2026-12-22T00:00:00Z', slices: [ws], version, candidate: commit })); return ['--final', ws, '--authorization', f]; };
/** The slice with every row accepted and only proof that is still in the tree. */
const resolve = makeResolver(ROOT);
const finished = (ws, keepMissing = false) => { const l = structuredClone(doc.ledgerAtTag[ws]); for (const r of l.requirements) if (r.status !== 'na') r.status = 'done'; if (!keepMissing) for (const [k, v] of Object.entries(l.refs)) if (!v.startsWith('commit:') && !resolve(v).ok) delete l.refs[k]; return l; };
const stillProved = (ws, accepted) => [...new Set(accepted.flatMap((r) => r.evidence.map((e) => doc.ledgerAtTag[ws].refs[e])).filter((v) => v.startsWith('commit:') || resolve(v).ok).map((v) => v.split('#')[0]))];

describe('delivery scope of the published candidate', () => {
  for (const ws of ['V5-01', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-18', 'V5-19']) {
    it(`${ws}:461 the published slice is still part of the open integration because its own rows are open`, () => {
      const open = doc.ledgerAtTag[ws].requirements.filter((r) => !closed(r) && !['461', '462'].includes(r.id)).map((r) => `${ws}:${r.id}`);
      expect(open.length).toBeGreaterThan(100);
      expect(kept(ws)).toMatchObject({ determination: 'carried-forward', version: '5.2.83', candidate: commit, openItems: open });
      const now = tag.slice(ws);
      for (const k of ['determination', 'reason', 'openItems', 'version', 'candidate']) expect(now[k], k).toEqual(kept(ws)[k]);
      // the other answer needs both: no open row and an owner record for this candidate
      expect(determine('tag2', doc.ledgerAtTag, owner(ws))).toMatchObject({ code: 2, err: expect.stringContaining(`${ws} cannot be final: ${open.length} open row(s)`) });
      const done = { [ws]: finished(ws) };
      expect(determine('done', done, ['--final', ws]).err).toContain('no recorded owner authorization');
      expect(determine('done', done, owner(ws)).slice(ws)).toMatchObject({ determination: 'final-delivery', openItems: [] });
    });
  }

  for (const ws of ['V5-01', 'V5-05', 'V5-06', 'V5-08', 'V5-12', 'V5-14', 'V5-16', 'V5-18', 'V5-20']) {
    it(`${ws}:462 while related rows are open the slice carries its candidate and its own accepted proof into the release`, () => {
      const slice = tag.slice(ws); const { requirements, refs } = doc.ledgerAtTag[ws]; const accepted = requirements.filter(closed);
      expect(slice).toMatchObject({ determination: 'carried-forward', candidate: commit, accepted: { rows: accepted.length, total: 500 } });
      expect(slice.reason).toContain('carried forward into the open v5 integration');
      expect(slice.openItems.length).toBeGreaterThan(100);
      expect(new Set(slice.accepted.proof)).toEqual(new Set(accepted.flatMap((r) => r.evidence.map((e) => refs[e].split('#')[0]))));
      // every carried proof file was looked up; one that is gone is named and stops a final delivery
      const files = slice.accepted.proof.filter((p) => /^(test|doc):/.test(p));
      expect(files.length).toBeGreaterThan(50);
      expect(slice.accepted.missingProof).toEqual(files.filter((p) => !fs.existsSync(path.join(ROOT, p.replace(/^\w+:/, '')))));
      const gone = finished(ws, true); const first = accepted.find((r) => r.evidence.length); gone.refs[first.evidence[0]] = 'test:tests/trace/none.test.js#x';
      expect(determine('gone', { [ws]: gone }, owner(ws))).toMatchObject({ code: 2, err: expect.stringContaining('accepted proof file(s) missing') });
      // a new candidate is the one carried; related work finishing ends the open list and keeps the proof
      expect(determine('tag', doc.ledgerAtTag, [], 'ab12'.repeat(10)).slice(ws).candidate).toBe('ab12'.repeat(10));
      const end = determine('done', { [ws]: finished(ws) }, owner(ws)).slice(ws);
      expect([end.openItems, end.determination, end.accepted.missingProof]).toEqual([[], 'final-delivery', []]);
      expect(end.accepted.proof).toEqual(expect.arrayContaining(stillProved(ws, accepted)));
    });
  }
});
