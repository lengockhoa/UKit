// @test-size small
import { describe, it, expect } from 'vitest';
import { baselineIdentity, validateWorkload, runRecord, captureEnvironment, toMs, comparableTimings, bindClaim, claimStatus, compareConcurrency, chooseImplementation, reconcileOperations, UNKNOWN } from '../../scripts/bench/speed-evidence.mjs';
import { heavyCapLimits, adaptiveHeavyCap } from '../../scripts/release/release-dag.mjs';

const workload = { command: 'yarn test:release-core', testScope: 'tests/release', inputFixture: 'tests/fixtures/native-parity', outputObligations: ['exit 0', 'same failure set'] };
const FP = 'a'.repeat(64);

describe('V5-12 baseline identity and run records', () => {
  // V5-12 #41
  it('binds released comparator, real caller and exact workload, and refuses a baseline missing any of them', () => {
    const id = baselineIdentity({ comparator: { version: '4.0.1', commit: '7643fb23' }, caller: { entry: 'ukit update' }, workload });
    expect(id.comparator).toEqual({ version: '4.0.1', commit: '7643fb23' });
    expect(id.caller.entry).toBe('ukit update');
    expect(id.workload.command).toBe('yarn test:release-core');
    expect(() => baselineIdentity({ caller: { entry: 'x' }, workload })).toThrow(/comparator/);
    expect(() => baselineIdentity({ comparator: { version: '4.0.1', commit: 'c' }, workload })).toThrow(/caller/);
    expect(() => baselineIdentity({ comparator: { version: '4.0.1', commit: 'c' }, caller: { entry: 'x' } })).toThrow(/workload/);
  });

  // V5-12 #45
  it('a workload needs exact command, test scope, input fixture and output obligations', () => {
    expect(validateWorkload(workload)).toBe(true);
    for (const k of ['command', 'testScope', 'inputFixture']) expect(() => validateWorkload({ ...workload, [k]: '' })).toThrow(new RegExp(k === 'testScope' ? 'test scope' : k === 'inputFixture' ? 'input fixture' : k));
    expect(() => validateWorkload({ ...workload, outputObligations: [] })).toThrow(/output obligations/);
  });

  // V5-12 #182
  it('a run record keeps the actual command, candidate identity and fixture scope', () => {
    const r = runRecord({ command: 'node a.mjs', candidate: FP, fixtureScope: 'tmp copy', timing: { ms: 5 } });
    expect(r).toMatchObject({ command: 'node a.mjs', candidate: FP, fixtureScope: 'tmp copy' });
    expect(() => runRecord({ command: 'x', candidate: 'abc', fixtureScope: 's' })).toThrow(/sha256/);
    expect(() => runRecord({ command: 'x', candidate: FP })).toThrow(/fixture scope/);
    expect(() => runRecord({ candidate: FP, fixtureScope: 's' })).toThrow(/command/);
  });
});

describe('V5-12 environment record', () => {
  const fakeOs = { platform: () => 'darwin', release: () => '24.2.0', arch: () => 'arm64', cpus: () => new Array(10).fill({}), loadavg: () => [1, 2, 3], totalmem: () => 24 * 2 ** 30, freemem: () => 8 * 2 ** 30 };
  // V5-12 #43 #44
  it('records commit, installed package, config, host, CPU, RAM and storage; provider and quota stay UNKNOWN unless supplied', () => {
    const e = captureEnvironment({ commit: 'd2331ef1', installedPackage: '@ngockhoale/ukit@5.2.28', config: { autonomy: 'balanced' }, osApi: fakeOs, statfs: () => ({ bavail: 100 * 2 ** 18, bsize: 4096 }), node: 'v22.0.0' });
    expect(e).toMatchObject({ commit: 'd2331ef1', installedPackage: '@ngockhoale/ukit@5.2.28', activeConfig: { autonomy: 'balanced' }, host: { platform: 'darwin', release: '24.2.0', arch: 'arm64', node: 'v22.0.0' }, cpu: { count: 10, loadavg: [1, 2, 3] }, ram: { totalMb: 24576, freeMb: 8192 }, storageFreeGb: 100, provider: UNKNOWN, quota: UNKNOWN });
    const e2 = captureEnvironment({ osApi: fakeOs, statfs: () => { throw new Error('no'); }, provider: 'gateway', quota: '80%' });
    expect(e2).toMatchObject({ commit: UNKNOWN, installedPackage: UNKNOWN, storageFreeGb: UNKNOWN, provider: 'gateway', quota: '80%' });
  });
});

describe('V5-12 timing comparability and claim binding', () => {
  // V5-12 #183
  it('normalises units and refuses to compare timings with different boundaries', () => {
    expect(toMs({ value: 2, unit: 's' })).toBe(2000);
    expect(() => toMs({ value: 1, unit: 'fortnight' })).toThrow(/unit/);
    const a = { name: 'bench', startBoundary: 'delegation', endBoundary: 'verified', duration: { value: 90, unit: 's' } };
    const b = { name: 'trace', startBoundary: 'delegation', endBoundary: 'verified', duration: { value: 90000, unit: 'ms' } };
    expect(comparableTimings([a, b])).toEqual({ comparable: true, valuesMs: { bench: 90000, trace: 90000 } });
    const c = { ...b, name: 'stage', startBoundary: 'process-start' };
    expect(comparableTimings([a, c])).toMatchObject({ comparable: false, mismatched: ['stage'] });
  });

  // V5-12 #93 #215
  it('a decision is bound to task, requirement and candidate and reports which of them changed', () => {
    const cur = { task: 'T1', requirement: 'V5-12#93', candidate: FP };
    const claim = bindClaim({ decision: 'use 4' }, cur);
    expect(claimStatus(claim, cur)).toEqual({ valid: true, stale: [], reason: null });
    expect(claimStatus(claim, { ...cur, task: 'T2' }).stale).toEqual(['task']);
    expect(claimStatus(claim, { ...cur, requirement: 'V5-12#94' }).stale).toEqual(['requirement']);
    expect(claimStatus(claim, { ...cur, candidate: 'b'.repeat(64) }).stale).toEqual(['candidate']);
    expect(claimStatus({ decision: 'x' }, cur).valid).toBe(false);
    expect(() => bindClaim({}, { task: 'T1', candidate: FP })).toThrow(/requirement/);
  });

  // V5-12 #207
  it('a speed claim is invalidated when the final candidate changes and must be reassessed', () => {
    const claim = bindClaim({ speedup: '1.4x' }, { task: 'T1', requirement: 'V5-12#207', candidate: FP });
    const after = claimStatus(claim, { task: 'T1', requirement: 'V5-12#207', candidate: 'c'.repeat(64) });
    expect(after.valid).toBe(false);
    expect(after.reason).toMatch(/reassess/);
  });
});

describe('V5-12 concurrency comparison', () => {
  const lv = (n, wallClockMs, extra = {}) => ({ n, wallClockMs, failures: 0, timedOut: false, usefulOutputsPerRun: 1, ...extra });
  // V5-12 #286
  it('chooses lower concurrency when it is equally effective or faster per useful output', () => {
    expect(compareConcurrency([lv(1, 100), lv(4, 400), lv(8, 800)]).chosen).toBe(1);
    expect(compareConcurrency([lv(1, 100), lv(4, 200)]).chosen).toBe(4);
    expect(compareConcurrency([lv(1, 100), lv(4, 405)]).chosen).toBe(1); // within 5 percent tolerance
    expect(compareConcurrency([lv(1, 100), lv(4, 600)]).chosen).toBe(1);
  });

  // V5-12 #81 #92
  it('compares at equal quality: levels with fewer useful outputs are not promoted', () => {
    const r = compareConcurrency([lv(1, 100), lv(4, 120, { usefulOutputsPerRun: 0 })]);
    expect(r.rows[1]).toMatchObject({ clean: false, status: 'not-green' });
    expect(r.rows[1].prerequisite).toMatch(/fewer useful outputs/);
    expect(r.chosen).toBe(1);
  });

  // V5-12 #296
  it('keeps a failed or timed-out level not-green with an exact prerequisite, never a pass', () => {
    const r = compareConcurrency([lv(1, 100, { failures: 1 }), lv(4, 120, { failures: 4 }), lv(8, 1800, { failures: 8, timedOut: true })]);
    expect(r.chosen).toBeNull();
    for (const row of r.rows) expect(row.status).toBe('not-green');
    expect(r.rows[2].prerequisite).toBe('re-run n=8 until it is clean (deadline reached; 8 failed agent(s))');
    expect(r.rows[0].prerequisite).toBe('re-run n=1 until it is clean (1 failed agent(s))');
  });
});

describe('V5-12 heavy-job limits and replacement choice', () => {
  // V5-12 #86
  it('CPU and RAM limits are computed independently and the tighter one admits heavy jobs', () => {
    expect(heavyCapLimits({ cpus: 10, freeMemMb: 20000, externalLoad: 0 })).toEqual({ cpu: 3, ram: 3 });
    expect(heavyCapLimits({ cpus: 10, freeMemMb: 1000, externalLoad: 0 })).toEqual({ cpu: 3, ram: 1 }); // RAM pressure, idle CPU
    expect(heavyCapLimits({ cpus: 10, freeMemMb: 20000, externalLoad: 95 })).toEqual({ cpu: 1, ram: 3 }); // CPU pressure, ample RAM
    expect(heavyCapLimits({ cpus: 4, freeMemMb: 4000, externalLoad: 0 })).toEqual({ cpu: 2, ram: 2 });
    const base = { env: {}, cap: 4, cpus: 10, loadavg1: 0 };
    expect(adaptiveHeavyCap({ ...base, freeMemMb: 1000 })).toBe(1);
    expect(adaptiveHeavyCap({ ...base, freeMemMb: 4000 })).toBe(2);
    expect(adaptiveHeavyCap({ ...base, freeMemMb: 20000 })).toBe(3);
    expect(adaptiveHeavyCap({ ...base, freeMemMb: 20000, loadavg1: 95 })).toBe(1);
  });

  // V5-12 #226
  it('keeps v4 when the replacement is slower, less reliable or not output-identical', () => {
    const v4 = { medianMs: 100, failureRate: 0 };
    expect(chooseImplementation({ v4, candidate: { medianMs: 60, failureRate: 0 }, parityIdentical: true })).toEqual({ decision: 'use-candidate', reasons: [] });
    expect(chooseImplementation({ v4, candidate: { medianMs: 130, failureRate: 0 }, parityIdentical: true })).toMatchObject({ decision: 'keep-v4', reasons: ['slower than v4 (130 ms vs 100 ms)'] });
    expect(chooseImplementation({ v4, candidate: { medianMs: 60, failureRate: 0.1 }, parityIdentical: true }).reasons).toEqual(['less reliable than v4']);
    expect(chooseImplementation({ v4, candidate: { medianMs: 60, failureRate: 0 }, parityIdentical: false }).decision).toBe('keep-v4');
  });

  // V5-12 #409
  it('compares intended and observed operation counts and names duplicate and missing operations', () => {
    expect(reconcileOperations({ publish: 1, verify: 2 }, { publish: 1, verify: 2 })).toEqual({ matches: true, diffs: [] });
    const r = reconcileOperations({ publish: 1, verify: 2 }, { publish: 2, tag: 1 });
    expect(r.matches).toBe(false);
    expect(r.diffs).toEqual(expect.arrayContaining([
      { op: 'publish', intended: 1, observed: 2, kind: 'duplicate' },
      { op: 'verify', intended: 2, observed: 0, kind: 'missing' },
      { op: 'tag', intended: 0, observed: 1, kind: 'duplicate' },
    ]));
  });
});
