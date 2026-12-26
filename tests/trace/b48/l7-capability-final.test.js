// @test-size small
// Capability 21 as a whole. Its closing sentences follow from every other row, so they are judged from the ledger, the record of the
// delivered version, the engine installed from npm, the measured runs and the final report. Records only; no network.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(`docs/release/evidence/${f}`, 'utf8'); const json = (f) => JSON.parse(read(f));
const d = json('v5-workstream-delivery.json'); const n = `v${d.version.replaceAll('.', '')}`;
const c = json(`${n}-final-check.json`); const p = json(`${n}-provenance.json`); const pub = json(`${n}-uve-published.json`); const platforms = json(`${n}-registry-platforms.json`);
const report = read('uve-final-report.vi.md');
const rows = Object.fromEntries(['UVE', 'UVE-P2'].flatMap((f) => JSON.parse(fs.readFileSync(`docs/release/v5-trace/${f}.json`, 'utf8')).requirements.map((r) => [`${f}:${r.id}`, r])));
/** The sentences about the whole; each may only be proven once nothing else is open. */
export const WHOLE = ['UVE:001', 'UVE:002', 'UVE:020', 'UVE:499', 'UVE:500', 'UVE:799', 'UVE:800', 'UVE-P2:L019', 'UVE-P2:L569', 'UVE-P2:L679'];
export const unsettled = (all) => Object.entries(all).filter(([k, r]) => !WHOLE.includes(k) && !(r.status === 'na' || (r.status === 'done' && r.evidence.length))).map(([k]) => k);
// the report is about the newest version with a delivery record, which may be later than the one the programme was delivered in
const told = JSON.parse(fs.readFileSync(json('uve-final-report.json').delivery, 'utf8'));
const installedEverywhere = () => {
  expect(Object.keys(platforms.machines)).toHaveLength(6);
  for (const [m, v] of Object.entries(platforms.machines)) for (const r of Object.values(v.registry)) expect([m, r.ok, r.version]).toEqual([m, true, d.version]);
};

describe('the capability as a whole', () => {
  it('UVE:001 UVE:002 UVE-P2:L019 it is a delivered part of UKit: every single condition is settled, and the npm copy judges real changes', () => {
    expect(Object.keys(rows)).toHaveLength(1491); expect(unsettled(rows)).toEqual([]);
    expect([pub.version, ...Object.values(pub.entryPoints)]).toEqual([d.version, true, true, true]); expect([pub.changed.verdict, pub.broken.verdict]).toEqual(['PASS', 'FAIL']);
    expect(Object.keys(d.workstreams['V5-16'].files).some((f) => f.endsWith('index/uve.mjs'))).toBe(true);
  });

  it('UVE:020 UVE:500 UVE:799 complete only with checks, review, platforms and the npm release of the same bytes', () => {
    expect(unsettled(rows)).toEqual([]); expect([c.commit, c.version]).toEqual([d.commit, d.version]);
    const phases = c.phases.map((x) => x.label).join('\n');
    for (const x of [/Security check/, /Test design audit/, /Consistency suite/, /Core test suite \(lane 1\/5\)/, /Core test suite \(lane 5\/5\)/]) expect(phases).toMatch(x);
    expect([p.source.verified.result, p.source.review.verdict]).toEqual(['passed', 'APPROVED']);
    expect([p.registry.version, p.registry.integrity, p.packed.different]).toEqual([d.version, p.packed.integrity, []]); installedEverywhere();
  });

  it('UVE:800 UVE-P2:L679 the measured value on this repository: a changed tree is judged with far fewer tests than the whole suite', () => {
    const [cold, warm] = json('v5-b48-l7-corpus-warm.json').runs; expect([cold.verdict, warm.verdict, cold.failed + warm.failed]).toEqual(['PASS', 'PASS', 0]);
    expect(warm.counts.executed).toBeLessThan(cold.counts.executed / 2); expect(warm.wallMs).toBeLessThan(cold.wallMs);
    expect(unsettled(rows)).toEqual([]); installedEverywhere();
  });

  it('UVE-P2:L569 each production gate A to H rests on a proven row, none on a sentence', () => {
    for (const id of ['L571', 'L573', 'L575', 'L577', 'L579', 'L581', 'L583', 'L585']) {
      expect(rows[`UVE-P2:${id}`].status, id).toBe('done'); expect(rows[`UVE-P2:${id}`].evidence.length, id).toBeGreaterThan(0);
    }
  });

  it('UVE:499 the Vietnamese report holds what was asked for', () => {
    const letters = [...report.matchAll(/^## ([A-R])\. /gm)].map((x) => x[1]); expect(letters.join('')).toBe('ABCDEFGHIJKLMNOPQR');
    for (const x of [told.source.commit, told.version, told.registry.integrity]) expect(report).toContain(x);
    // it says PASS exactly when nothing is open any more, this row included, and the version it is about is the one on npm
    const open = [...unsettled(rows), ...WHOLE.filter((k) => rows[k].status !== 'done')];
    expect(/\*\*PASS\*\*/.test(report.slice(report.indexOf('\n## R. ')))).toBe(open.length === 0 && JSON.parse(fs.readFileSync('package.json', 'utf8')).version === told.version);
  });

  it('one open row anywhere is named and keeps the capability open', () => {
    const all = structuredClone(rows); all['UVE:300'].status = 'partial'; expect(unsettled(all)).toContain('UVE:300');
    all['UVE:301'] = { ...all['UVE:301'], status: 'done', evidence: [] }; expect(unsettled(all)).toContain('UVE:301');
  });
});
