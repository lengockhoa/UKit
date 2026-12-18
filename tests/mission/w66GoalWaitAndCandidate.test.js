// V5-14 wave 6: permission wait with independent progress, candidate-bound reevaluation and one Goal identity.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStart, dispatchEnd, jobStart, goalStatus, stopGoal, resumeGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import {
  setPlan, setCandidate, addEvidence, grantRelease, startJob, endJob, readPlan, nextStep, publishDecision, explainMissing, reconcile, setPlanBlocker, clearPlanBlocker,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const GATES = ['release-verify', 'review', 'release-grant'];
async function shipPlan(c) {
  await setPlan({ ...c, objective: 'ship 2.0.0', releaseGates: GATES, milestones: [{ id: 'm1', title: 'approval gated step' }, { id: 'm2', title: 'independent docs' }] });
}

describe('V5-14 permission wait keeps other work under the same Goal', () => {
  // V5-14 #361 #67 #177
  it('a milestone waiting on a permission blocker parks only itself while the independent one continues', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await setPlanBlocker({ ...c, id: 'perm', cause: 'owner permission pending', prerequisite: 'owner answers', milestone: 'm1' });
    const step = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(step).toMatchObject({ kind: 'milestone', milestone: 'm2' });
    // the wait is observable state, not a guess: the blocker names its prerequisite
    expect(readPlan(c.projectRoot, c.missionId).blockers[0]).toMatchObject({ id: 'perm', prerequisite: 'owner answers', milestone: 'm1' });
    await clearPlanBlocker({ ...c, id: 'perm' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'm1' });
  });
  it('a plan-wide blocker without a milestone stops all work and names the blocker', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await setPlanBlocker({ ...c, id: 'perm', cause: 'credential missing', prerequisite: 'owner supplies it' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'perm', prerequisite: 'owner supplies it' }] });
  });
  // V5-14 #361
  it('a running job gating one milestone lets the independent milestone proceed in the same plan', async () => {
    const c = await setup('codex');
    await setPlan({ ...c, objective: 'x', milestones: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B', after: [] }] });
    await startJob({ ...c, jobId: 'j1', kind: 'review', candidate: '', blocks: 'b' });
    const step = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(step.kind).toBe('await-job');
    expect(step.ready).toMatchObject({ milestone: 'a' });
  });
});

describe('V5-14 candidate and policy changes reevaluate only what they invalidate', () => {
  // V5-14 #341 #274 #349
  it('a new candidate stales old-candidate evidence while evidence of the new candidate stays usable', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-1' });
    await setCandidate({ ...c, id: 'cand-2', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'note', ref: 'fresh', candidate: 'cand-2' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence.find((e) => e.kind === 'release-verify').stale).toBe(true);
    expect(st.evidence.find((e) => e.kind === 'note').stale).toBe(false);
  });
  // V5-14 #341 #349
  it('only the gates bound to the superseded candidate are reported missing, the rest stay satisfied', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-1' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-1' });
    await grantRelease({ ...c, version: '2.0.0', candidate: 'cand-1' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '2.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...c, id: 'cand-2', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv2', candidate: 'cand-2' });
    const st = readPlan(c.projectRoot, c.missionId);
    const pd = publishDecision(st, { version: '2.0.0' });
    expect(pd.missing.sort()).toEqual(['release-grant', 'review']);
    const why = explainMissing(st, { version: '2.0.0' });
    expect(why).toHaveLength(2);
    expect(why.every((l) => /bound to superseded candidate cand-1/.test(l))).toBe(true);
  });
  // V5-14 #138 #229
  it('a mismatched candidate is reported as a mismatch to reconcile instead of being used', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    const r = reconcile(readPlan(c.projectRoot, c.missionId), { candidate: 'cand-9' });
    expect(r.mismatches[0]).toMatch(/candidate changed \(cand-1 -> cand-9\)/);
    expect(r.actions[0]).toMatch(/rerun required verification/);
    expect(reconcile(readPlan(c.projectRoot, c.missionId), { candidate: 'cand-1' }).mismatches).toEqual([]);
  });
  // V5-14 #138
  it('a job result executed on another candidate is recorded as failure with both ids', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    await startJob({ ...c, jobId: 'rv1', kind: 'verify' });
    const r = await endJob({ ...c, jobId: 'rv1', outcome: 'success', candidate: 'cand-7' });
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-7' } });
  });
  // V5-14 #154 #341
  it('a grant for another version never satisfies publish and is named as such', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-1' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-1' });
    await grantRelease({ ...c, version: '1.9.0', candidate: 'cand-1' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '2.0.0' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st, { version: '2.0.0' })[0]).toMatch(/granted for publish@1\.9\.0, not publish@2\.0\.0/);
  });
});

describe('V5-14 #8 one Goal identity across dispatch, review, background job and recovery', () => {
  // V5-14 #8
  it('dispatch, review dispatch, background shell job and plan jobs all carry the activating goalId', async () => {
    const c = await setup('s1');
    const P = { projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, engine: 'claude' };
    const d1 = await dispatchStart({ ...P, toolUseId: 'w1', description: 'impl', subagentType: 'general', background: true, cap: 8 });
    const d2 = await dispatchStart({ ...P, toolUseId: 'r1', description: 'review', subagentType: 'code-reviewer', background: true, cap: 8 });
    const j = await jobStart({ ...P, taskId: 'bq1', command: 'yarn build' });
    expect(d1.activated).toBe(true);
    expect(d2.goalId).toBe(d1.goalId);
    expect(j.goalId).toBe(d1.goalId);
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.goalId).toBe(d1.goalId);
    expect(g.dispatches.map((x) => x.goalId)).toEqual([d1.goalId, d1.goalId]);
    expect(g.jobs[0].goalId).toBe(d1.goalId);
  });
  it('stop then resume keeps the same goalId and recovery of a failed dispatch stays on it', async () => {
    const c = await setup('s1');
    const P = { projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, engine: 'claude' };
    const d1 = await dispatchStart({ ...P, toolUseId: 'w1', description: 'impl', background: false, cap: 8 });
    await dispatchEnd({ ...P, toolUseId: 'w1', status: 'failed' });
    const retry = await dispatchStart({ ...P, toolUseId: 'w2', description: 'impl retry', background: false, cap: 8 });
    expect(retry.goalId).toBe(d1.goalId);
    expect(retry.activated).toBe(false);
    await stopGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId).toBe(d1.goalId);
  });
});
