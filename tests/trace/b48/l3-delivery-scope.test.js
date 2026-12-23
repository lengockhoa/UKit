// @test-size small
// V5-04 (concurrent work): the retained delivery-scope determination of the published 5.2.84, recomputed by the real command from the
// ledger rows as they stood at the published commit. Same method as l5-delivery-scope.test.js. Cases: 2
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeResolver } from '../../../scripts/release/trace-master.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const record = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence', n), 'utf8'));
const next = record('v5-b48-l3-delivery-scope-5.2.84.json');
let dir;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-scope-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Runs the command over a ledger directory; slices other than `rows` are complete. */
function determine(doc, name, rows, extra = [], candidate = doc.published.commit) {
  const ledger = path.join(dir, `${doc.published.version}-${name}`); fs.mkdirSync(ledger, { recursive: true });
  for (let n = 1; n <= 20; n += 1) {
    const ws = `V5-${String(n).padStart(2, '0')}`;
    fs.writeFileSync(path.join(ledger, `${ws}.json`), JSON.stringify(rows[ws] ?? { requirements: [{ id: '001', status: 'done', evidence: [] }] }));
  }
  const r = spawnSync(process.execPath, ['scripts/release/delivery-scope-determination.mjs', '--version', doc.published.version, '--candidate', candidate, '--ledger', ledger, ...extra], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 });
  return { code: r.status, err: r.stderr, slice: (ws) => JSON.parse(r.stdout).slices.find((s) => s.workstream === ws) };
}
const same = (now, kept) => {
  for (const k of ['determination', 'reason', 'openItems', 'version', 'candidate']) expect(now[k], k).toEqual(kept[k]);
  for (const k of ['rows', 'total', 'proof']) expect(now.accepted[k], k).toEqual(kept.accepted[k]);
};
const resolve = makeResolver(ROOT); const resolves = (ref) => ref.startsWith('commit:') || resolve(ref).ok;
const kept = (doc, ws) => doc.determination.slices.find((s) => s.workstream === ws);
// The slice with every row accepted. A proof that was renamed or removed since that release is left out, because the command refuses it.
const finished = (doc, ws) => { const l = structuredClone(doc.ledgerAtTag[ws]); for (const r of l.requirements) if (r.status === 'partial') r.status = 'done'; for (const [k, v] of Object.entries(l.refs)) if (!resolves(v)) delete l.refs[k]; return l; };
const ownerFile = (doc, ws) => { const f = path.join(dir, `owner-${ws}.json`); fs.writeFileSync(f, JSON.stringify({ authority: 'project-owner', statement: `${ws} is final`, recordedAt: '2026-12-23T00:00:00Z', slices: [ws], version: doc.published.version, candidate: doc.published.commit })); return f; };

describe('delivery scope of the published candidate', () => {
  /** Open rows of its own keep the slice in the integration; "final" needs no open row and an owner record for this candidate. */
  const openSlice = (doc, ws, open) => {
    const { version, commit, filesDifferent } = doc.published; expect(filesDifferent).toBe(0);
    expect(kept(doc, ws)).toMatchObject({ determination: 'carried-forward', version, candidate: commit });
    expect(kept(doc, ws).openItems).toHaveLength(open);
    same(determine(doc, 'tag', doc.ledgerAtTag).slice(ws), kept(doc, ws));
    expect(determine(doc, 'tag', doc.ledgerAtTag, ['--final', ws, '--authorization', ownerFile(doc, ws)])).toMatchObject({ code: 2, err: expect.stringContaining(`${ws} cannot be final: ${open} open row(s)`) });
    const done = { [ws]: finished(doc, ws) };
    expect(determine(doc, 'done', done, ['--final', ws]).err).toContain('no recorded owner authorization');
    expect(determine(doc, 'done', done, ['--final', ws, '--authorization', ownerFile(doc, ws)]).slice(ws)).toMatchObject({ determination: 'final-delivery', openItems: [] });
  };
  /** The slice carries the candidate and its own accepted proof; a new candidate replaces the old one, finished work keeps the proof. */
  const carried = (doc, ws) => {
    const { commit } = doc.published; const slice = determine(doc, 'tag', doc.ledgerAtTag).slice(ws); const { requirements, refs } = doc.ledgerAtTag[ws];
    const accepted = requirements.filter((r) => r.status === 'done' || r.status === 'na');
    expect(slice).toMatchObject({ determination: 'carried-forward', candidate: commit, accepted: { rows: accepted.length, total: 500 } });
    expect(slice.reason).toContain('carried forward into the open v5 integration');
    expect(new Set(slice.accepted.proof)).toEqual(new Set(accepted.flatMap((r) => r.evidence.map((e) => refs[e].split('#')[0]))));
    expect(slice.accepted.proof.length).toBeGreaterThan(100);
    expect(determine(doc, 'tag', doc.ledgerAtTag, [], 'ab12'.repeat(10)).slice(ws).candidate).toBe('ab12'.repeat(10));
    const end = determine(doc, 'done', { [ws]: finished(doc, ws) }, ['--final', ws, '--authorization', ownerFile(doc, ws)]).slice(ws);
    expect([end.openItems, end.determination]).toEqual([[], 'final-delivery']);
    expect(end.accepted.proof).toEqual(expect.arrayContaining(accepted.flatMap((r) => r.evidence.map((e) => refs[e])).filter(resolves).map((v) => v.split('#')[0])));
  };

  it('V5-04:461 the slice published with 5.2.84 is still part of the open integration because its own rows are open', () => openSlice(next, 'V5-04', 129));
  it('V5-04:462 the slice published with 5.2.84 carries its candidate and its own accepted proof into the release', () => {
    carried(next, 'V5-04');
    // the related work that was still being integrated: other slices had open rows at the same commit
    expect(Object.entries(next.openRowsPerWorkstreamAtTag).filter(([ws, n]) => ws !== 'V5-04' && n > 0)).toHaveLength(19);
  });
});
