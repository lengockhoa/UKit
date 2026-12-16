// @test-size small
// Proves the Stop plan gate carries work through integration, applicable verification and required delivery (sentence 020). 3 cases.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, planned, stopOnce, verdictOf, readPlan, A } from '../../mission/w161GateLoopHarness.js';
import { setPlan, setCandidate, updateMilestone, addEvidence, recordRelease, guardCommand } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const done = (c, id) => updateMilestone({ ...A(c), id, status: 'done' });

describe('carry-through-delivery stop gate', () => {
  it('carry-through-delivery: stop is held at integration, then verification, then required delivery until post-publish proof, then released', async () => {
    const c = await planned([
      { id: 'INT', title: 'integrate the implementation' },
      { id: 'VER', title: 'run applicable verification' },
      { id: 'DEL', title: 'authorized delivery and post-publish verification' },
    ]);
    await setPlan({ ...A(c), objective: 'export', releaseGates: ['release-verify', 'review'], milestones: [
      { id: 'INT', title: 'integrate the implementation' }, { id: 'VER', title: 'run applicable verification' }, { id: 'DEL', title: 'authorized delivery and post-publish verification' }] });
    let o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/next \(milestone\): Start INT: integrate the implementation/);
    await done(c, 'INT');
    o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/Start VER: run applicable verification/);
    await done(c, 'VER');
    o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/Start DEL: authorized delivery/);
    // delivery is authorized only once the release gates hold on the current candidate
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId) })).toMatchObject({ allowed: false, reason: 'release-gate' });
    await setCandidate({ ...A(c), id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'verify.json' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'review.md' });
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId), configChannel: 'latest' })).toMatchObject({ allowed: true, kind: 'publish' });
    // a recorded release alone does not release Stop while the delivery milestone is open
    await recordRelease({ ...A(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect(verdictOf(await stopOnce(c))).toBe('block');
    await done(c, 'DEL');
    expect(readPlan(c.projectRoot, c.missionId).complete).toBe(true);
    expect(await stopOnce(c)).toBeNull();
  });

  it('carry-through-delivery: a plan with no delivery step is not held for delivery once verification is done', async () => {
    const c = await planned([{ id: 'INT', title: 'integrate' }, { id: 'VER', title: 'verify' }]);
    await done(c, 'INT');
    const o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/Start VER: verify/);
    await done(c, 'VER');
    expect(await stopOnce(c)).toBeNull();
  });

  it('carry-through-delivery: implementation not yet integrated is never released as complete by a verification claim alone', async () => {
    const c = await planned([{ id: 'INT', title: 'integrate' }, { id: 'VER', title: 'verify' }]);
    await addEvidence({ ...A(c), kind: 'test', ref: 'vitest#1' });
    const o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/Start INT: integrate/);
    expect(readPlan(c.projectRoot, c.missionId).complete).toBe(false);
  });
});
