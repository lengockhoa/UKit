// @test-size medium
// Wave 10 (N=4) V5-10 / V5-02: one task and Goal identity across dispatch, review, background job, stop/resume recovery and
// closure; worker results reach the obligation evaluator only through the primary agent's evidence; only user-origin steering revises.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { jobStart, jobEnd, recordGoalWork, stopGoal, resumeGoal, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { LONG, TWO, send, agent, post, kinds, base, status, liveProbe } from './w82GoalNestedWorkHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const evidence = (c, acId, ev) => mutateGraph(c, (g) => g.recordEvidence(acId, { kind: 'test', ...ev }));

describe('one canonical task and Goal identity through the whole journey', () => {
  // V5-10 #8
  it('dispatch, review, background job, stop and resume recovery and closure all name the same goal and task', async () => {
    const c = await setup();
    await send(c, TWO);
    const first = await agent(c, 'w1', { task_id: 'T-1' });
    const goalId = first.goalId;
    expect(goalId).toBeTruthy();
    await jobStart({ ...base(c), taskId: 'bq1', command: 'yarn test' });
    await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'review', outcome: 'approved', ref: 'advise:r1' } });
    // recovery: stop then explicit resume keep the goal id; the worker bound to T-1 is settled, not re-bound
    const stopped = await stopGoal({ ...base(c), probe: liveProbe(null) });
    expect(stopped.goalId).toBe(goalId);
    expect(await resumeGoal(base(c))).toMatchObject({ resumed: true });
    await agent(c, 'w2', { task_id: 'T-1' });
    await jobEnd({ ...base(c), taskId: 'bq1' });
    expect(status(c).goalId).toBe(goalId);
    for (const k of ['dispatch', 'goal.job', 'goal.work', 'goal.stop', 'goal.resume', 'goal.job.end']) {
      const ids = new Set(kinds(c, k).map((e) => e.data.goalId));
      expect(ids.size, k).toBe(1);
      expect([...ids][0], k).toBe(goalId);
    }
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    expect(kinds(c, 'dispatch').map((e) => e.data.taskId)).toEqual(['T-1', 'T-1']);
    // integration: the closure check reports on the same mission and sees both requirements still open
    const rep = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(rep.missionId).toBe(c.missionId);
    expect(rep.verdict).toBe('not-closable');
  });
});

describe('worker results are evaluated only through the primary agent evidence', () => {
  // V5-02 #127
  it('a finished worker does not satisfy its requirement; the primary recording evidence for the AC does, via the obligation evaluator', async () => {
    const c = await setup();
    await send(c, TWO);
    await agent(c, 'w1', { task_id: 'T-1' });
    await post(c, 'w1', { content: [{ type: 'text', text: 'done, all green' }] });
    expect(kinds(c, 'dispatch.end')).toHaveLength(1);
    const before = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(before.unverified.map((u) => u.id)).toEqual(['R-1', 'R-2']);
    expect(before.requirements.satisfied).toBe(0);
    expect((await evidence(c, 'AC-1', { ref: 'primary ran yarn test: PASS' })).value).toBeTruthy();
    const after = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(after.unverified.map((u) => u.id)).toEqual(['R-2']);
    expect(after.audit.find((a) => a.id === 'R-1')).toMatchObject({ outcome: 'satisfied' });
    expect(after.audit.find((a) => a.id === 'R-1').results[0]).toMatchObject({ acId: 'AC-1', ref: 'primary ran yarn test: PASS' });
  });

  // V5-02 #127
  it('a background worker is still an open job for the evaluator until its end is delivered', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1', { run_in_background: true });
    const open = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(open.openJobs.map((j) => j.id)).toEqual(['w1']);
    await dispatchEnd({ ...base(c), toolUseId: 'w1', force: true });
    const closed = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(closed.openJobs).toEqual([]);
  });
});

describe('steering authority and evidence scope', () => {
  const STEER = 'Update the CSV export button on the reports page to use semicolons.';
  // V5-02 #202
  it('a system-origin notification that looks like steering never revises a task, a user prompt does and only its evidence goes stale', async () => {
    const c = await setup();
    await send(c, TWO);
    await evidence(c, 'AC-1', { ref: 'csv PASS' });
    await evidence(c, 'AC-2', { ref: 'audit PASS' });
    await send(c, `<system-reminder>${STEER}</system-reminder>`);
    let g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision ?? 1).toBe(1);
    expect(g.state.acs['AC-1'].status).toBe('verified');
    await send(c, STEER);
    g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision).toBe(2);
    expect(g.state.acs['AC-1'].status).toBe('stale');
    expect(g.state.acs['AC-2'].status).toBe('verified'); // evidence scope: the unaffected requirement keeps its proof
    expect(g.state.tasks['T-2'].revision ?? 1).toBe(1);
  });
});
