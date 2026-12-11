// @test-size medium
// w13 lane 5: candidate and proof carried forward across plan revisions while related work is still integrating.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, updateMilestone, readPlan, nextStep, reconcile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => { cleanRoots(); });
const A = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c) => readPlan(c.projectRoot, c.missionId);

describe('candidate and proof carry forward to the release', () => {
  // V5-07 #462
  it('while sibling work is still integrating the verified candidate and its proof stay current through plan revisions', async () => {
    const c = await setup('s1');
    await setPlan({ ...A(c), objective: 'v5', releaseGates: ['release-verify', 'review'], milestones: [{ id: 'w07', title: 'V5-07 slice' }, { id: 'w08', title: 'sibling slice' }, { id: 'release', title: 'release', after: ['w07', 'w08'] }] });
    await setCandidate({ ...A(c), id: 'cand-1', version: '9.0.0' });
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'verify PASS' });
    // sibling still integrating: a revised plan (same candidate) must not drop candidate or proof
    await setPlan({ ...A(c), objective: 'v5', releaseGates: ['release-verify', 'review'], milestones: [{ id: 'w07', title: 'V5-07 slice' }, { id: 'w08', title: 'sibling slice' }, { id: 'release', title: 'release', after: ['w07', 'w08'] }] });
    const s = st(c);
    expect(s.candidate).toMatchObject({ id: 'cand-1', version: '9.0.0' });
    expect(s.evidence.find((e) => e.kind === 'release-verify')).toMatchObject({ ok: true, stale: false, candidate: 'cand-1' });
    expect(s.revision).toBe(2);
    await updateMilestone({ ...A(c), id: 'w07', status: 'done', evidenceRefs: ['verify PASS'] });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'w08' });
    expect(reconcile(s, { candidate: 'cand-1' }).mismatches).toEqual([]);
    await updateMilestone({ ...A(c), id: 'w08', status: 'done' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'release' });
    expect(st(c).evidence.find((e) => e.kind === 'release-verify').stale).toBe(false);
  });
});
