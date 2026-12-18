// @test-size medium
// V5-09 (wave 16, N=1): release authority is re-evaluated on source/package/channel change, keeps git provenance,
// keeps the result scope of earlier-candidate proof and names exact prerequisites.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, A, plan, workMission } from './w102GuardHarness.js';
import {
  addEvidence, grantRelease, setCandidate, publishDecision, explainMissing, guardCommand, recordRelease, startJob, endJob, reconcile, nextStep,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const GATES = ['verify', 'release-grant'];
const ok = (c, kind, ref, extra = {}) => addEvidence({ ...A(c), kind, ref, ok: true, ...extra });

describe('release authority is re-evaluated on a source, package or channel change', () => {
  // V5-09 #471
  it('a grant for 1.0.0 on latest stops covering the release after a package version change, a channel change and a source (candidate) change', async () => {
    const c = await workMission(GATES);
    await ok(c, 'verify', 'yarn test');
    await grantRelease({ ...A(c), version: '1.0.0', by: 'owner' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toMatchObject({ decision: 'eligible', missing: [] });
    // package (version) change
    const pkg = publishDecision(plan(c), { version: '1.0.1' });
    expect(pkg).toMatchObject({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(plan(c), { version: '1.0.1' })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.1']);
    // intended channel change
    expect(publishDecision(plan(c), { version: '1.0.0', channel: 'beta' }).missing).toEqual(['release-grant']);
    expect(explainMissing(plan(c), { version: '1.0.0', channel: 'beta' })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.0#beta']);
    // source change: new candidate invalidates every piece of earlier proof
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).missing).toEqual(['verify', 'release-grant']);
    expect(explainMissing(plan(c), { version: '1.0.0' }).join('\n')).toMatch(/verify: bound to superseded candidate c1, current is c2/);
  });

  // V5-09 #471
  it('the channel check is enforced at the guard: a beta publish is refused with the grant missing while the latest publish passes', async () => {
    const c = await workMission(GATES);
    await ok(c, 'verify', 'yarn test');
    await grantRelease({ ...A(c), version: '1.0.0' });
    expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: true });
    expect(guardCommand('npm publish --tag beta', { st: plan(c) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    await grantRelease({ ...A(c), version: '1.0.0', channel: 'beta' });
    expect(guardCommand('npm publish --tag beta', { st: plan(c) }).allowed).toBe(true);
  });
});

describe('Git commit and tag are source provenance of the candidate release', () => {
  // V5-09 #464
  it('recordRelease stores gitHead and gitTags on the release and a later record without them keeps them', async () => {
    const c = await workMission(GATES);
    await recordRelease({ ...A(c), version: '1.0.0', gitHead: 'abc1234def', gitTags: ['v1.0.0'] });
    let rel = plan(c).releases.find((r) => r.version === '1.0.0');
    expect(rel).toMatchObject({ gitHead: 'abc1234def', gitTags: ['v1.0.0'], candidate: 'c1' });
    await recordRelease({ ...A(c), version: '1.0.0', verifiedRef: 'npm view 1.0.0' });
    rel = plan(c).releases.find((r) => r.version === '1.0.0');
    expect(rel).toMatchObject({ gitHead: 'abc1234def', gitTags: ['v1.0.0'], verifiedRef: 'npm view 1.0.0' });
  });

  // V5-09 #464
  it('provenance does not stand in for proof: a release with git head and tag but no post-publish ref stays published-unverified', async () => {
    const c = await workMission(GATES);
    await recordRelease({ ...A(c), version: '1.0.0', gitHead: 'abc1234def', gitTags: ['v1.0.0'] });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
  });
});

describe('earlier-candidate proof keeps its result scope but never counts for the new candidate', () => {
  // V5-09 #448
  it('evidence recorded on c1 stays readable with its ref, summary and candidate after c2, flagged stale and not counted', async () => {
    const c = await workMission(GATES);
    await ok(c, 'verify', 'yarn test tests/a', { summary: 'a: 12 pass' });
    await setCandidate({ ...A(c), id: 'c2' });
    const e = plan(c).evidence.find((x) => x.kind === 'verify');
    expect(e).toMatchObject({ candidate: 'c1', ref: 'yarn test tests/a', summary: 'a: 12 pass', stale: true });
    expect(publishDecision(plan(c), { version: '1.0.0' }).missing).toContain('verify');
  });

  // V5-09 #448
  it('a job run on the worker candidate keeps its scope, candidate and outcome after the candidate changes and is not live work', async () => {
    const c = await workMission(GATES);
    await startJob({ ...A(c), jobId: 'rv', kind: 'review', scope: 'src/export.js', blocks: 'M1' });
    await endJob({ ...A(c), jobId: 'rv', outcome: 'success', ref: 'review ok', scope: 'src/export.js' });
    await setCandidate({ ...A(c), id: 'c2' });
    const j = plan(c).jobs.find((x) => x.jobId === 'rv');
    expect(j).toMatchObject({ candidate: 'c1', scope: 'src/export.js', status: 'success', stale: true });
    expect(reconcile(plan(c), { candidate: 'c3' }).mismatches[0]).toMatch(/candidate changed \(c2 -> c3\)/);
  });
});

describe('a missing authentic observation stays an exact prerequisite, never a pass', () => {
  // V5-09 #390
  it('publish with no verification or grant is refused naming each missing gate and the exact reason, not recorded as done', async () => {
    const c = await workMission(GATES);
    const g = guardCommand('npm publish', { st: plan(c) });
    expect(g).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate', decision: 'not-eligible', missing: ['verify', 'release-grant'] });
    expect(explainMissing(plan(c), { version: '1.0.0' })).toEqual(['verify: none recorded', 'release-grant: none recorded']);
    expect(plan(c).releases).toEqual([]);
  });

  // V5-09 #390
  it('a failed observation (ok false) does not satisfy the gate; only the recorded pass leaves the prerequisite list', async () => {
    const c = await workMission(GATES);
    await addEvidence({ ...A(c), kind: 'verify', ref: 'yarn test', ok: false });
    await grantRelease({ ...A(c), version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).missing).toEqual(['verify']);
    await ok(c, 'verify', 'yarn test again');
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
  });

  // V5-09 #390
  it('with no candidate at all the first prerequisite is the candidate itself', () => {
    const st = { releases: [], evidence: [], candidate: null, ownerStop: null, releaseGates: GATES };
    expect(publishDecision(st, { version: '1.0.0' }).missing[0]).toBe('candidate');
    expect(nextStep(null)).toEqual({ kind: 'none' });
  });
});
