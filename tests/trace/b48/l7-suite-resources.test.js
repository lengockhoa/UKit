// @test-size small
// The whole suite of the released commit: verified from nothing and again with nothing changed, on one machine with equal inventory,
// and once more by the release check with its memory watched. Records only; l7-corpus-warm.mjs and verify-release.mjs made them.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkRecord } from '../../../scripts/release/final-candidate.mjs';
import { inputsOf, reevaluate } from './l4-full-suite.mjs';
import { judge } from './l7-corpus-judge.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const json = (f) => JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence', f), 'utf8'));
const corpus = json('v5-b48-l7-corpus-warm.json'); const [cold, warm] = corpus.runs;
const check = json('v5287-final-check.json'); const before = json('v5286-final-check.json'); const used = json('v5287-verify-resources.json'); const open = json('v5-b48-l7-suite-limits.json');
const known = (sha) => spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: REPO, timeout: 30_000 }).status === 0;

describe('the whole suite of the released commit', () => {
  it('V5-13:153 V5-13:341 the same files with the same verdict take less time once their passes are stored; the memory of both and of the release check is reported as measured', () => {
    expect(judge(corpus)).toEqual([]); expect([corpus.release.commit, used.commit]).toEqual([check.commit, check.commit]); for (const f of corpus.changedSinceRelease) expect(f).toMatch(/^tests\//); expect(warm.universe).toBe(cold.universe);
    expect(warm.wallMs).toBeLessThan(cold.wallMs); expect(warm.peakMb).toBeLessThanOrEqual(cold.peakMb * 1.1);
    for (const mb of [cold.peakMb, warm.peakMb]) expect(mb).toBeLessThan(corpus.memoryMb / 4);
    expect(checkRecord(check)).toEqual([]); expect(used.summary.samples).toBeGreaterThan(1000); expect(used.summary.peakRssMb).toBeLessThan(used.host.memoryMb);
    expect(fs.readFileSync(path.join(REPO, 'docs/release/uve.md'), 'utf8')).toContain(`${used.summary.peakRssMb} MB of the ${used.host.memoryMb} MB`);
  });

  it('V5-13:354 each run names its command, commit, time and machine', () => {
    for (const r of corpus.runs) { expect(r.command).toContain('test-batches.mjs run'); expect(Date.parse(r.at)).toBeGreaterThan(Date.parse('2026-12-24')); }
    for (const k of ['commit', 'node', 'host', 'cpus', 'memoryMb']) expect(corpus[k], k).toBeTruthy();
    expect(used.command).toContain('scripts/release/verify-release.mjs'); expect(Math.abs(Date.parse(used.startedAt) - Date.parse(check.startedAt))).toBeLessThan(60_000);
  });

  it.runIf(known(check.commit) && known(before.commit))('V5-13:349 V5-13:360 a change of the inputs asked for a new run; the older passed one is kept and no longer speaks for them', () => {
    const now = inputsOf(REPO, check.commit); const runs = [before, check].map((c) => ({ commit: c.commit, inputs: inputsOf(REPO, c.commit) }));
    expect(checkRecord(before)).toEqual([]); expect(reevaluate({ runs: runs.slice(0, 1) }, now).current).toBe(null); expect(reevaluate({ runs: runs.slice(0, 1) }, now).changed.length).toBeGreaterThan(0);
    expect(reevaluate({ runs }, now).current.commit).toBe(corpus.release.commit);
    // what these runs do not show stays written down, with the run it was seen in
    expect(open.remaining.length).toBeGreaterThan(0); for (const r of open.remaining) expect(r).toMatch(/\S+ \S+ \S+/);
    expect(open.observed.samples.some((s) => s.exitCode !== 0)).toBe(true);
  });
});
