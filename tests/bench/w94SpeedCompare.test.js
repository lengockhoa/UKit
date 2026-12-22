// @test-size small
// Wave 9 (N=4) V5-12: baseline/candidate comparison rules - provenance, variability, fairness, reproduction, workload
// exclusion, clock cross-check, no fabricated numbers, proof parity and the faster-looking alternative.
import { describe, it, expect } from 'vitest';
import { UNKNOWN } from '../../scripts/bench/speed-evidence.mjs';
import { baselineRecord, variability, capacityChanges, fairComparison, compareRuns, reproduce, partitionByWorkload, crossCheckClock, comparisonRow, reconcileInventories, compareVerifierRuns, proofParity, chooseApproach, optimizationGate, speedClaim } from '../../scripts/bench/speed-compare.mjs';

const FP = 'a'.repeat(64); const FP2 = 'b'.repeat(64);
const workload = { command: 'yarn test:release-core', testScope: 'tests/release', inputFixture: 'tests/fixtures/native-parity', outputObligations: ['exit 0'] };
const host = { platform: 'darwin', arch: 'arm64', node: 'v22.22.1' };
const rec = (over = {}) => baselineRecord({
  workload, selectedChecks: ['unit', 'release:verify'], acceptedEvidence: [{ check: 'unit', ref: 'run-1' }, { check: 'release:verify', ref: 'run-2' }],
  provenance: { commit: '1527763c', candidate: FP }, cacheState: 'warm', host, config: { autonomy: 'balanced' },
  authorizations: ['commit'], releaseCriteria: ['release:verify PASS'], samplesMs: [1000, 1100, 1050], operationRef: 'op:baseline-1', ...over,
});

describe('V5-12 baseline record and variability', () => {
  // V5-12 #243
  it('records selected checks, accepted evidence and candidate provenance and refuses a record missing any of them', () => {
    const r = rec();
    expect(r.selectedChecks).toEqual(['unit', 'release:verify']);
    expect(r.acceptedEvidence.map((e) => e.ref)).toEqual(['run-1', 'run-2']);
    expect(r.provenance).toEqual({ commit: '1527763c', candidate: FP });
    expect(() => rec({ selectedChecks: [] })).toThrow(/selected checks/);
    expect(() => rec({ acceptedEvidence: [] })).toThrow(/accepted evidence/);
    expect(() => rec({ acceptedEvidence: [{ check: 'lint', ref: 'x' }] })).toThrow(/unselected check\(s\): lint/);
    expect(() => rec({ provenance: { commit: '1527763c', candidate: 'abc' } })).toThrow(/provenance/);
    expect(() => rec({ provenance: { candidate: FP } })).toThrow(/provenance/);
  });

  // V5-12 #245
  it('repeated samples report median and spread; one sample is single-sample with a repeat prerequisite, never a stable claim', () => {
    expect(variability([1000, 1100, 1050])).toMatchObject({ n: 3, median: 1050, min: 1000, max: 1100, spreadPct: 9.5, status: 'stable' });
    expect(variability([1000, 2000, 1100])).toMatchObject({ status: 'noisy', spreadPct: 90.9 });
    expect(variability([900])).toEqual({ n: 1, median: 900, spreadPct: UNKNOWN, status: 'single-sample', prerequisite: 'repeat the run to observe variability' });
    expect(variability([])).toMatchObject({ n: 0, median: UNKNOWN, status: 'unobserved' });
  });

  // V5-12 #246
  it('records changes in external capacity and cold or warm state between two captures', () => {
    const a = { cpu: { loadavg: [2] }, ram: { freeMb: 8000 }, provider: 'gateway', quota: UNKNOWN, cacheState: 'cold' };
    expect(capacityChanges(a, { ...a }).changed).toBe(false);
    const b = { cpu: { loadavg: [9] }, ram: { freeMb: 3000 }, provider: 'gateway', quota: '10%', cacheState: 'warm' };
    expect(capacityChanges(a, b).changes).toEqual([
      { what: 'cpu-load', before: 2, after: 9 }, { what: 'free-ram-mb', before: 8000, after: 3000 },
      { what: 'quota', before: UNKNOWN, after: '10%' }, { what: 'cache-state', before: 'cold', after: 'warm' },
    ]);
    expect(() => rec({ cacheState: 'lukewarm' })).toThrow(/cache state/);
  });
});

describe('V5-12 fair comparison', () => {
  // V5-12 #247
  it('criteria enable a fair later comparison: identical records are fair, every differing criterion is named', () => {
    expect(fairComparison(rec(), rec({ provenance: { commit: 'ffff', candidate: FP2 }, samplesMs: [700] }))).toEqual({ fair: true, reasons: [] });
    expect(fairComparison(rec(), rec({ host: { ...host, node: 'v20.0.0' } })).reasons).toEqual(['host differs']);
    expect(fairComparison(rec(), rec({ config: { autonomy: 'vibecode' } })).reasons).toEqual(['configuration differs']);
    expect(fairComparison(rec(), rec({ cacheState: 'cold' })).reasons).toEqual(['cache state differs (warm vs cold)']);
    expect(fairComparison(rec(), rec({ selectedChecks: ['unit'], acceptedEvidence: [{ check: 'unit', ref: 'r' }] })).reasons).toEqual(['selected checks differ']);
  });

  // V5-12 #362
  it('both runs must use the same task authorizations and release criteria', () => {
    expect(fairComparison(rec(), rec({ authorizations: ['commit', 'publish'] })).reasons).toEqual(['task authorizations differ']);
    expect(fairComparison(rec(), rec({ releaseCriteria: [] })).reasons).toEqual(['release criteria differ']);
    expect(compareRuns(rec(), rec({ authorizations: [] }))).toMatchObject({ verdict: 'not-comparable', reasons: ['task authorizations differ'] });
  });

  // V5-12 #457
  it('compares baseline and candidate only at equal workload, acceptance and check scope', () => {
    const cand = rec({ provenance: { commit: 'ffff', candidate: FP2 }, samplesMs: [700, 720, 710], operationRef: 'op:cand-1' });
    expect(compareRuns(rec(), cand)).toMatchObject({ verdict: 'faster', baselineMs: 1050, candidateMs: 710, deltaPct: -32.4, baselineRef: 'op:baseline-1', candidateRef: 'op:cand-1' });
    expect(compareRuns(rec(), rec({ workload: { ...workload, testScope: 'tests/mission' } })).verdict).toBe('not-comparable');
    const unaccepted = rec({ samplesMs: [10], acceptedEvidence: [{ check: 'unit', ref: 'r' }, { check: 'release:verify', ref: 'r2', ok: false }] });
    expect(compareRuns(rec(), unaccepted)).toEqual({ verdict: 'not-accepted', reasons: ['check release:verify has no accepted evidence on the candidate'] });
  });
});

describe('V5-12 measurement hygiene', () => {
  // V5-12 #382
  it('a re-run on the same host and configuration reproduces the comparison; another host is refused', () => {
    expect(reproduce(rec(), rec({ samplesMs: [1080, 1120] }))).toMatchObject({ reproduced: true, devPct: 4.8 });
    expect(reproduce(rec(), rec({ samplesMs: [3000] }))).toMatchObject({ reproduced: false, reason: expect.stringMatching(/deviates/) });
    expect(reproduce(rec(), rec({ host: { ...host, arch: 'x64' } }))).toEqual({ reproduced: false, reason: 'rerun is not on the same host and configuration' });
  });

  // V5-12 #384
  it('detects a materially different workload and excludes it from direct comparison with a rationale', () => {
    const odd = rec({ workload: { ...workload, inputFixture: 'tests/fixtures/huge' }, operationRef: 'op:odd' });
    const { included, excluded } = partitionByWorkload([rec(), odd, rec({ operationRef: 'op:b2' })], workload);
    expect(included.map((r) => r.operationRef)).toEqual(['op:baseline-1', 'op:b2']);
    expect(excluded).toEqual([{ operationRef: 'op:odd', rationale: 'materially different workload: inputFixture' }]);
  });

  // V5-12 #385
  it('compares event-derived time to an independent wall clock; no wall clock is UNKNOWN, a disagreement is named', () => {
    expect(crossCheckClock({ eventMs: 1000, wallMs: 1040 })).toMatchObject({ agree: true, diffMs: 40 });
    expect(crossCheckClock({ eventMs: 1000, wallMs: 1500 })).toMatchObject({ agree: false, reason: 'event time 1000 ms disagrees with wall clock 1500 ms' });
    expect(crossCheckClock({ eventMs: 1000 })).toEqual({ agree: UNKNOWN, reason: 'no independent wall-clock observation' });
  });

  // V5-12 #400
  it('a comparison value without a reference to the observed operation is UNKNOWN and the row stays open', () => {
    expect(comparisonRow({ metric: 'p50', baseline: { value: 10, operationRef: 'op:a' }, candidate: { value: 8, operationRef: 'op:b' } })).toMatchObject({ status: 'measured', candidate: { value: 8, operationRef: 'op:b' } });
    const r = comparisonRow({ metric: 'p50', baseline: { value: 10, operationRef: 'op:a' }, candidate: { value: 8 } });
    expect(r.candidate.value).toBe(UNKNOWN);
    expect(r.status).toBe('open');
    expect(comparisonRow({ metric: 'p50', baseline: { value: 10, operationRef: 'op:a' }, candidate: null }).candidate.value).toBe(UNKNOWN);
  });

  // V5-12 #40
  it('a speed claim without a comparable baseline stays open with the exact prerequisite', () => {
    expect(speedClaim({ claim: '30% faster', candidate: rec() })).toEqual({ status: 'open', prerequisite: 'capture a comparable baseline for the same workload', claim: '30% faster' });
    expect(speedClaim({ claim: 'x', baseline: rec(), candidate: rec({ cacheState: 'cold' }) })).toMatchObject({ status: 'open', prerequisite: 'cache state differs (warm vs cold)' });
    expect(speedClaim({ claim: 'x', baseline: rec(), candidate: rec({ samplesMs: [500, 520] }) })).toMatchObject({ status: 'measured', result: { verdict: 'faster' } });
  });
});

describe('V5-12 proof parity', () => {
  const inv = { 'V5-12#41': { status: 'done', proof: ['t1'] }, 'V5-12#45': { status: 'done', proof: ['t2'] }, 'V5-12#47': { status: 'partial', proof: [] } };
  const run = (candidate, checks, verdict = 'PASS', verifier = 'release:verify') => ({ verifier, candidate, checks, verdict });

  // V5-12 #402
  it('reconciles before and after requirement and proof inventories and names lost, regressed and added proof', () => {
    expect(reconcileInventories(inv, inv)).toMatchObject({ parity: true, lost: [], regressed: [] });
    const after = { 'V5-12#41': { status: 'partial', proof: [] }, 'V5-12#47': { status: 'done', proof: ['t3'] }, 'V5-12#99': { status: 'done', proof: ['t4'] } };
    const r = reconcileInventories(inv, after);
    expect(r).toMatchObject({ parity: false, lost: ['V5-12#45'], added: ['V5-12#99'], regressed: ['V5-12#41'] });
    expect(r.changed).toEqual(expect.arrayContaining([{ id: 'V5-12#47', before: 'partial', after: 'done' }]));
  });

  // V5-12 #403
  it('compares the final verifier runs on the two candidates: same verifier, distinct candidates, no new failures or dropped checks', () => {
    expect(compareVerifierRuns(run(FP, { unit: 'pass', pack: 'pass' }), run(FP2, { unit: 'pass', pack: 'pass' }))).toMatchObject({ parity: true });
    expect(compareVerifierRuns(run(FP, { unit: 'pass', pack: 'pass' }), run(FP2, { unit: 'fail' })).reasons).toEqual(['newly failing on candidate: unit', 'checks not run on candidate: pack']);
    expect(compareVerifierRuns(run(FP, {}), run(FP, {})).reasons).toEqual(['both runs are on the same candidate']);
    expect(compareVerifierRuns(run(FP, {}), run(FP2, {}, 'PASS', 'vitest')).reasons[0]).toMatch(/different verifiers/);
    expect(compareVerifierRuns(run('x', {}), run(FP2, {})).reasons).toEqual(['baseline verifier run has no candidate fingerprint']);
  });

  // V5-12 #401 #214
  it('verified quality and delivery scope match only when inventories reconcile and verifier runs match', () => {
    const ok = proofParity({ inventories: { before: inv, after: inv }, verifierRuns: { before: run(FP, { unit: 'pass' }), after: run(FP2, { unit: 'pass' }) } });
    expect(ok).toEqual({ parity: true, reasons: [] });
    const bad = proofParity({ inventories: { before: inv, after: { ...inv, 'V5-12#41': { status: 'open', proof: [] } } }, verifierRuns: { before: run(FP, { unit: 'pass' }), after: run(FP2, { unit: 'pass' }) } });
    expect(bad).toEqual({ parity: false, reasons: ['regressed: V5-12#41'] });
  });
});

describe('V5-12 optimization choice', () => {
  // V5-12 #422 #423
  it('an alternative that looks faster in isolation loses to the verified end-to-end total and the reason is concrete', () => {
    const r = chooseApproach([
      { name: 'native', isolatedMs: 5, totalMs: 1900, endToEndProof: 'pass' },
      { name: 'js', isolatedMs: 40, totalMs: 1500, endToEndProof: 'pass' },
    ]);
    expect(r.chosen).toBe('js');
    expect(r.looksFasterButLost).toEqual(['native']);
    expect(r.rows.find((x) => x.name === 'native').why).toEqual(['slower end to end (1900 ms vs 1500 ms)']);
    const unproven = chooseApproach([{ name: 'cache', isolatedMs: 1, totalMs: 900, endToEndProof: 'fail' }, { name: 'plain', isolatedMs: 30, totalMs: 1200, endToEndProof: 'pass' }]);
    expect(unproven.chosen).toBe('plain');
    expect(unproven.rows[0].why).toEqual(['end-to-end proof fail']);
    expect(chooseApproach([{ name: 'a', endToEndProof: 'pass' }, { name: 'b', totalMs: 5 }])).toMatchObject({ chosen: null });
  });

  // V5-12 #21 #500
  it('an optimization needs a reproducible baseline, one ordinary end-to-end task and a bottleneck seen on its trace', () => {
    const task = { id: 'T-1', entry: 'ukit mission capture' };
    expect(optimizationGate({ baseline: rec(), task, bottleneck: 'route', observedStages: ['capture', 'route'] })).toEqual({ allowed: true, missing: [] });
    expect(optimizationGate({ baseline: rec({ samplesMs: [1000] }), task, bottleneck: 'route', observedStages: ['route'] }).missing).toEqual(['reproducible baseline (at least two recorded runs)']);
    expect(optimizationGate({ baseline: rec(), bottleneck: 'route', observedStages: ['route'] }).missing).toEqual(['one ordinary end-to-end task (id + entry point)']);
    expect(optimizationGate({ baseline: rec(), task, bottleneck: 'dispatch', observedStages: ['route'] }).missing).toEqual(['bottleneck dispatch observed on the task trace']);
  });
});

describe('V5-12 #388 live and controlled-replay numbers stay apart', () => {
  it('names how a record was observed, leaves an undeclared one unlabelled and refuses any other label', () => {
    expect(rec({ observation: 'live' }).observation).toBe('live');
    expect(rec({ observation: 'controlled-replay' }).observation).toBe('controlled-replay');
    expect(rec()).not.toHaveProperty('observation');
    expect(() => rec({ observation: 'simulated' })).toThrow(/observation must be one of/);
  });

  it('a replay is never compared with a live run or an unlabelled one, and a verdict carries its kind', () => {
    const live = rec({ observation: 'live' });
    const replay = rec({ observation: 'controlled-replay', operationRef: 'op:replay-1' });
    expect(fairComparison(live, replay)).toEqual({ fair: false, reasons: ['observation differs (live vs controlled-replay)'] });
    expect(fairComparison(live, rec()).fair).toBe(false);
    expect(compareRuns(live, replay).reasons).toContain('observation differs (live vs controlled-replay)');
    expect(compareRuns(live, rec({ observation: 'live', operationRef: 'op:c' })).observation).toBe('live');
  });
});
