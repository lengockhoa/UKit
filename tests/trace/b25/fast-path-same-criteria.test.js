// @test-size small
// Proves: a fast path is preferred only when it is measured against a comparable baseline AND keeps the same correctness
// (accepted evidence on every selected check), compatibility (same host/config) and verification (verifier run and proof
// inventory parity); each criterion that fails refuses the fast path. Cases: 2.
import { describe, it, expect } from 'vitest';
import { baselineRecord, speedClaim, compareRuns, proofParity, chooseApproach } from '../../../scripts/bench/speed-compare.mjs';

const FP = 'a'.repeat(64);
const FP2 = 'b'.repeat(64);
const workload = { command: 'yarn test:release-core', testScope: 'tests/release', inputFixture: 'tests/fixtures/native-parity', outputObligations: ['exit 0'] };
const host = { platform: 'linux', arch: 'x64', node: 'v22.0.0' };
const rec = (over = {}) => baselineRecord({
  workload, selectedChecks: ['unit', 'release:verify'], acceptedEvidence: [{ check: 'unit', ref: 'r1' }, { check: 'release:verify', ref: 'r2' }],
  provenance: { commit: 'c0ffee1', candidate: FP }, cacheState: 'warm', host, config: { autonomy: 'balanced' },
  authorizations: ['commit'], releaseCriteria: ['release:verify PASS'], samplesMs: [1000, 1100, 1050], operationRef: 'op:base', ...over,
});
const inv = { 'R-1': { status: 'done', proof: ['t1'] }, 'R-2': { status: 'done', proof: ['t2'] } };
const verifierRun = (candidate, checks) => ({ verifier: 'release:verify', candidate, checks, verdict: 'PASS' });
const accept = (baseline, candidate, after = inv, run = verifierRun(FP2, { unit: 'pass', pack: 'pass' })) => {
  const claim = speedClaim({ claim: 'faster', baseline, candidate });
  const parity = proofParity({ inventories: { before: inv, after }, verifierRuns: { before: verifierRun(FP, { unit: 'pass', pack: 'pass' }), after: run } });
  return { claim, parity };
};

describe('a measured fast path must meet the same correctness, compatibility and verification criteria', () => {
  it('a measured faster candidate on the same host, checks and verifier proof is accepted, and a faster-looking isolated alternative loses', () => {
    const cand = rec({ provenance: { commit: 'beef123', candidate: FP2 }, samplesMs: [700, 720, 710], operationRef: 'op:cand' });
    const { claim, parity } = accept(rec(), cand);
    expect(claim).toMatchObject({ status: 'measured', result: { verdict: 'faster', baselineMs: 1050, candidateMs: 710 } });
    expect(parity).toEqual({ parity: true, reasons: [] });
    const pick = chooseApproach([
      { name: 'isolated-win', isolatedMs: 5, totalMs: 1900, endToEndProof: 'pass' },
      { name: 'measured-total', isolatedMs: 40, totalMs: 710, endToEndProof: 'pass' },
    ]);
    expect(pick.chosen).toBe('measured-total');
    expect(pick.looksFasterButLost).toEqual(['isolated-win']);
  });

  it('a faster candidate is refused when correctness, compatibility or verification criteria differ', () => {
    const fast = { provenance: { commit: 'beef123', candidate: FP2 }, samplesMs: [500, 520] };
    // correctness: a selected check lacks accepted evidence on the candidate
    const unaccepted = rec({ ...fast, acceptedEvidence: [{ check: 'unit', ref: 'r' }, { check: 'release:verify', ref: 'r2', ok: false }] });
    expect(compareRuns(rec(), unaccepted)).toEqual({ verdict: 'not-accepted', reasons: ['check release:verify has no accepted evidence on the candidate'] });
    // compatibility: a different host or configuration is not a comparable fast path
    expect(accept(rec(), rec({ ...fast, host: { ...host, node: 'v20.0.0' } })).claim)
      .toMatchObject({ status: 'open', prerequisite: 'host differs' });
    expect(accept(rec(), rec({ ...fast, config: { autonomy: 'vibecode' } })).claim)
      .toMatchObject({ status: 'open', prerequisite: 'configuration differs' });
    // verification: fewer selected checks, a lost proof, or a dropped verifier check each break parity
    expect(accept(rec(), rec({ ...fast, selectedChecks: ['unit'], acceptedEvidence: [{ check: 'unit', ref: 'r' }] })).claim)
      .toMatchObject({ status: 'open', prerequisite: 'selected checks differ' });
    expect(accept(rec(), rec(fast), { ...inv, 'R-2': { status: 'partial', proof: [] } }).parity)
      .toEqual({ parity: false, reasons: ['regressed: R-2'] });
    expect(accept(rec(), rec(fast), inv, verifierRun(FP2, { unit: 'pass' })).parity.reasons)
      .toEqual(['checks not run on candidate: pack']);
    // an alternative without end-to-end proof never wins, even when it looks fastest
    expect(chooseApproach([{ name: 'cache', isolatedMs: 1, totalMs: 300, endToEndProof: 'fail' }, { name: 'plain', isolatedMs: 30, totalMs: 1200, endToEndProof: 'pass' }]).chosen).toBe('plain');
  });
});
