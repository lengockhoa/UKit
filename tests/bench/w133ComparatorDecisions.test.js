// @test-size medium
// Wave 13 (N=3) V5-12: comparator identity comes from the real v4.0.1 release tag; replacement, caching and optimization
// decisions are taken on end-to-end evidence; time sinks trace to actual operations; reruns reproduce within tolerance.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { baselineIdentity, chooseImplementation, reconcileOperations, bindClaim, claimStatus } from '../../scripts/bench/speed-evidence.mjs';
import { chooseApproach, optimizationGate, comparisonRow, reproduce } from '../../scripts/bench/speed-compare.mjs';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' });
const tagOk = git('rev-parse', '--verify', '--quiet', 'v4.0.1^{commit}').status === 0;
const workload = { command: 'ukit status', testScope: 'tests/cli', inputFixture: 'none', outputObligations: ['exit 0'] };

describe('V5-12 comparator, replacement and time-sink decisions', () => {
  // V5-12 #42
  it.skipIf(!tagOk)('the comparator is the released v4.0.1 tag: version read from the tag package.json, commit resolved from the tag, real caller named', () => {
    const commit = git('rev-parse', 'v4.0.1^{commit}').stdout.trim();
    const version = JSON.parse(git('show', 'v4.0.1:package.json').stdout).version;
    const entry = 'bin/ukit';
    expect(git('cat-file', '-e', `v4.0.1:${entry}`).status).toBe(0); // the caller exists in the v4 tree
    const id = baselineIdentity({ comparator: { version, commit }, caller: { entry }, workload });
    expect(id.comparator).toEqual({ version: '4.0.1', commit });
    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    expect(() => baselineIdentity({ comparator: { version, commit: '' }, caller: { entry }, workload })).toThrow(/version and commit/);
    expect(() => baselineIdentity({ comparator: { version, commit }, caller: {}, workload })).toThrow(/caller/);
  });

  // V5-12 #226
  it('v4 behaviour is preserved when the proposed replacement is slower or less reliable', () => {
    const v4 = { medianMs: 100, failureRate: 0 };
    expect(chooseImplementation({ v4, candidate: { medianMs: 140, failureRate: 0 }, parityIdentical: true })).toMatchObject({ decision: 'keep-v4' });
    expect(chooseImplementation({ v4, candidate: { medianMs: 80, failureRate: 0.2 }, parityIdentical: true }).reasons).toContain('less reliable than v4');
    expect(chooseImplementation({ v4, candidate: { medianMs: 80, failureRate: 0 }, parityIdentical: false }).decision).toBe('keep-v4');
    expect(chooseImplementation({ v4, candidate: { medianMs: 80, failureRate: 0 }, parityIdentical: true }).decision).toBe('use-candidate');
  });

  // V5-12 #71 #132
  it('extra caching or abstraction is adopted only when the end-to-end workflow total improves, not an isolated stage', () => {
    const r = chooseApproach([
      { name: 'no-cache', isolatedMs: 90, totalMs: 400, endToEndProof: 'pass' },
      { name: 'extra-cache', isolatedMs: 20, totalMs: 450, endToEndProof: 'pass' },
      { name: 'abstraction', isolatedMs: 10, totalMs: 100, endToEndProof: 'fail' },
    ]);
    expect(r.chosen).toBe('no-cache');
    expect(r.looksFasterButLost).toEqual(expect.arrayContaining(['extra-cache', 'abstraction']));
    expect(r.rows.find((x) => x.name === 'abstraction').why[0]).toMatch(/end-to-end proof fail/);
    expect(r.rows.find((x) => x.name === 'extra-cache').why.join()).toMatch(/slower end to end/);
  });

  // V5-12 #63 #141
  it('an optimization targets only a slow path observed on the ordinary task trace for a reproducible workload', () => {
    const baseline = { samplesMs: [100, 104] };
    const task = { id: 'T1', entry: 'bin/ukit' };
    expect(optimizationGate({ baseline, task, bottleneck: 'index-refresh', observedStages: ['index-refresh', 'render'] })).toEqual({ allowed: true, missing: [] });
    const miss = optimizationGate({ baseline: { samplesMs: [100] }, task, bottleneck: 'parse', observedStages: ['render'] });
    expect(miss.allowed).toBe(false);
    expect(miss.missing.join('|')).toMatch(/reproducible baseline.*bottleneck parse observed/);
  });

  // V5-12 #261
  it('largest observed time sinks trace to actual operations: duplicates and missing operations are named per operation', () => {
    const r = reconcileOperations({ 'index-refresh': 1, render: 1, read: 3 }, { 'index-refresh': 4, render: 1, read: 2 });
    expect(r.matches).toBe(false);
    expect(r.diffs).toEqual(expect.arrayContaining([
      { op: 'index-refresh', intended: 1, observed: 4, kind: 'duplicate' },
      { op: 'read', intended: 3, observed: 2, kind: 'missing' },
    ]));
    expect(r.diffs.find((d) => d.op === 'render')).toBeUndefined();
    const row = comparisonRow({ metric: 'index-refresh ms', baseline: { value: 900, operationRef: 'op-1' }, candidate: { value: 300 } });
    expect(row.candidate.value).toBe('UNKNOWN'); // a time without an operation reference is not accepted as traced
    expect(row.status).toBe('open');
  });

  // V5-12 #268
  it('a time-sink claim is reevaluated when a material input (candidate) changes before final integration', () => {
    const claim = bindClaim({ sink: 'index-refresh' }, { task: 'T1', requirement: 'V5-12#268', candidate: 'a'.repeat(64) });
    expect(claimStatus(claim, { task: 'T1', requirement: 'V5-12#268', candidate: 'a'.repeat(64) }).valid).toBe(true);
    const after = claimStatus(claim, { task: 'T1', requirement: 'V5-12#268', candidate: 'b'.repeat(64) });
    expect(after).toMatchObject({ valid: false, stale: ['candidate'] });
  });

  // V5-12 #364
  it('a repeated error scenario is reproduced before and after on the same host and configuration, deviation named when it drifts', () => {
    const host = { platform: 'darwin' }; const config = { cache: 'warm' };
    const before = { host, config, samplesMs: [100, 110, 105] };
    expect(reproduce(before, { host, config, samplesMs: [104, 108, 106] })).toMatchObject({ reproduced: true, reason: null });
    const drift = reproduce(before, { host, config, samplesMs: [300, 310, 305] });
    expect(drift.reproduced).toBe(false);
    expect(drift.reason).toMatch(/deviates/);
    expect(reproduce(before, { host: { platform: 'linux' }, config, samplesMs: [105] }).reason).toMatch(/same host and configuration/);
  });
});
