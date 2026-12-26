// @test-size medium
// Capability 21 as users get it: the engine in the package on npm, installed and run in a project; the release check's resources;
// and the final report about this very version. Records only; no network.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(`docs/release/evidence/${f}`, 'utf8'); const json = (f) => JSON.parse(read(f));
const d = json('v5-workstream-delivery.json'); const n = `v${d.version.replaceAll('.', '')}`;
const pub = json(`${n}-uve-published.json`); const p = json(`${n}-provenance.json`); const platforms = json(`${n}-registry-platforms.json`);
/** A file as it was in the released commit: later work may replace it here. */
const shipped = (f) => execFileSync('git', ['show', `${d.commit}:${f}`], { encoding: 'utf8', maxBuffer: 1e8 });
const report = read('uve-final-report.vi.md');
const section = (id) => report.split(/\n(?=## )/).find((s) => s.startsWith(`## ${id}. `));
const T = (x) => `tests/${x}.test.js`;

// the report is about the newest version with a delivery record, which may be later than the one the programme was delivered in
const told = JSON.parse(fs.readFileSync(json('uve-final-report.json').delivery, 'utf8'));

describe('the verification engine as delivered', () => {
  it('UVE:080 UVE:764 the package on npm holds the engine, installs it unchanged and it judges a real change there', () => {
    expect([pub.version, pub.spec]).toEqual([d.version, `ukit@${d.version}`]); expect(Object.values(pub.entryPoints)).toEqual([true, true, true]);
    expect(pub.native.sha256).toBe(JSON.parse(shipped('prebuilds/manifest.json')).targets[pub.native.target].sha256);
    expect([pub.full.verdict, pub.full.counts.passed, pub.changed.verdict]).toEqual(['PASS', 4, 'PASS']);
    expect([pub.broken.verdict, pub.broken.exit, pub.broken.counts.failed]).toEqual(['FAIL', 1, 1]);
    // the native selection is at work: it proves the three other tests unaffected and never says so of the one that imports the change
    for (const x of ['add', 'sub', 'div']) expect(pub.broken.why[T(x)].join(), x).toContain('native-impact proven unaffected');
    expect(pub.broken.why[T('mul')].join()).not.toContain('proven unaffected');
  });

  it('UVE-P2:L006 L018 L673 L674 L675 L676 L690 the work went past documents, unit tests and a native binary: source, tests, programs, review, publication and installed use', () => {
    const w = d.workstreams['V5-16'];
    expect(Object.keys(w.files).some((f) => f.endsWith('index/uve.mjs'))).toBe(true); expect(w.tests.executed.length).toBeGreaterThan(10); expect(w.different).toEqual([]);
    expect([p.source.verified.result, p.source.review.verdict, p.registry.version]).toEqual(['passed', 'APPROVED', d.version]);
    for (const [m, v] of Object.entries(platforms.machines)) for (const r of Object.values(v.registry)) expect([m, r.ok, r.version]).toEqual([m, true, d.version]);
  });

  it('UVE-P2:L668 L669 L689 L585 the report names the commit, the tag and what npm really serves', () => {
    for (const x of [told.version, `v${told.version}`, told.source.commit]) expect(section('P')).toContain(x);
    expect(section('Q')).toContain(told.registry.integrity);
    // between two releases the report also names the coming version, and never as published
    const next = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
    expect(section('Q').includes(`bản ${next} chưa phát hành`)).toBe(next !== told.version); expect(section('Q').split('chưa phát hành').length - 1).toBe(next === told.version ? 0 : 1);
    for (const x of [p, told]) expect(x.registry.integrity).toBe(x.packed.integrity);
  });
});
