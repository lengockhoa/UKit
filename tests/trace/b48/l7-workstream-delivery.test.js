// @test-size small
// The delivery of every V5 workstream: which shipped files carry it, that the package on npm holds them byte for byte as in the verified
// commit, and which of its tests ran in that verification. Written by scripts/release/workstream-delivery.mjs and v5-release-provenance.mjs.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const json = (f) => JSON.parse(fs.readFileSync(`docs/release/evidence/${f}`, 'utf8'));
const d = json('v5-workstream-delivery.json'); const p = json(`v${d.version.replaceAll('.', '')}-provenance.json`);
const platforms = json(`v${d.version.replaceAll('.', '')}-registry-platforms.json`);

describe('V5 delivery of each workstream', () => {
  it('the version was verified, reviewed, tagged and published as one candidate', () => {
    expect([d.verified.result, d.review.verdict]).toEqual(['passed', 'APPROVED']);
    expect(new Set([d.verified.candidate, d.review.candidate, p.source.verified.candidate, p.decision.candidate]).size).toBe(1);
    expect(new Set([d.commit, d.verified.commit, p.source.commit, p.source.onOrigin]).size).toBe(1);
    expect(p.registry.version).toBe(d.version); expect(p.registry.integrity).toBe(p.packed.integrity); expect(p.packed.different).toEqual([]);
    expect([p.consumers.simple.ok, p.consumers.spaced.ok, p.consumers.fresh.ok, p.installed.version]).toEqual([true, true, true, d.version]);
  });

  it.each(Object.entries(d.workstreams))('%s:020 its shipped files are in the published package as verified, and its tests ran there', (ws, w) => {
    expect(Object.keys(w.files).length, ws).toBeGreaterThan(0); expect(w.different).toEqual([]);
    expect(w.tests.executed.length, ws).toBeGreaterThan(0);
  });
  it('V5-01:020 V5-02:020 V5-03:020 V5-04:020 V5-05:020 V5-06:020 V5-08:020 V5-11:020 V5-12:020 V5-13:020 V5-14:020 V5-15:020 V5-16:020 V5-18:020 V5-19:020 V5-20:020 the record covers all twenty, and git has the same bytes', () => {
    expect(Object.keys(d.workstreams)).toHaveLength(20);
    if (spawnSync('git', ['cat-file', '-e', `${d.commit}^{commit}`], { timeout: 30_000 }).status !== 0) return; // a shallow clone does not have it
    const files = Object.assign({}, ...Object.values(d.workstreams).map((w) => w.files));
    for (const [f, sha] of Object.entries(files)) expect(createHash('sha256').update(execFileSync('git', ['show', `${d.commit}:${f}`], { maxBuffer: 64e6, timeout: 30_000 })).digest('hex'), f).toBe(sha);
  });

  it('V5-03:227 the decision evidence was run again on the verified candidate, and its files reached npm unchanged', () => {
    const w = d.workstreams['V5-03']; const recorded = Object.keys(json('v5-b48-l4-decision-slice.json').master.rows); expect(recorded.length).toBeGreaterThan(0);
    for (const n of ['intake', 'journey', 'long', 'prefer', 'proof', 'slice']) expect(w.tests.executed, n).toContain(`tests/trace/b48/l4-decision-${n}.test.js`);
    expect(w.tests.notExecuted.filter((x) => /decision/.test(x))).toEqual([]); // no decision test was left out of the final run
    expect(Object.keys(w.files)).toEqual(expect.arrayContaining(['src/cli/commands/decision.js', 'src/cli/commands/mission.js'])); expect([w.different, p.packed.different]).toEqual([[], []]);
    expect([d.verified.result, d.review.verdict, p.registry.version, p.consumers.fresh.ok]).toEqual(['passed', 'APPROVED', d.version, true]);
  });

  it('V5-11:324 V5-12:346 V5-16:425 UVE:764 UVE:770 the published package was updated to and installed fresh on six systems', () => {
    expect(Object.keys(platforms.machines).sort()).toEqual(['macos-15-intel', 'macos-latest', 'ubuntu-24.04-arm', 'ubuntu-latest', 'windows-11-arm', 'windows-latest']);
    for (const [m, v] of Object.entries(platforms.machines)) {
      expect(Object.keys(v.registry).sort(), m).toEqual(['fresh-simple', 'fresh-spaced', 'update-simple', 'update-spaced']);
      for (const [k, r] of Object.entries(v.registry)) { expect([m, k, r.ok, r.failed, r.version]).toEqual([m, k, true, [], d.version]); }
      expect(v.registry['update-simple'].from).not.toBe(d.version);
      expect(v.registry['fresh-simple'].passed.some((c) => c.includes('native')), m).toBe(true);
    }
  });
});
