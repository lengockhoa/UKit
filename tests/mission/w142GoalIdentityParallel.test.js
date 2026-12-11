// @test-size medium
// V5-03 batch 5: one Goal identity across the whole lifecycle, and parallel assignments chosen only when allowed.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { simulate } from '../orchestration/schedulingHarness.js';
import { closeGoal, dispatchEnd, dispatchStart, goalStatus, jobEnd, jobStart, resumeGoal, stopGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const ev = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);
const disp = (c, toolUseId, more = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId, description: `work ${toolUseId}`, cap: 4, ...more });

describe('V5-03 one Goal identity across dispatch, review, background jobs, recovery and integration', () => {
  // V5-03 #8
  it('the same goal id is on the coding dispatch, the review dispatch, the background job, stop and resume recovery, the integration dispatch and the close', async () => {
    const c = await setup();
    const first = await disp(c, 'code-1', { subagentType: 'feature-implementer' });
    expect(first.activated).toBe(true);
    const goalId = first.goalId;
    await disp(c, 'review-1', { subagentType: 'code-reviewer' });
    await dispatchEnd({ ...c, toolUseId: 'code-1' });
    expect((await jobStart({ ...c, taskId: 'bg-1', command: 'yarn test' })).goalId).toBe(goalId);
    // recovery: owner stop then explicit resume keep the goal
    const stopped = await stopGoal({ ...c });
    expect(stopped.goalId).toBe(goalId);
    expect((await resumeGoal({ ...c })).resumed).toBe(true);
    await jobEnd({ ...c, taskId: 'bg-1' });
    await disp(c, 'integrate-1', { subagentType: 'integrator' });
    await dispatchEnd({ ...c, toolUseId: 'review-1' });
    await dispatchEnd({ ...c, toolUseId: 'integrate-1' });
    expect((await closeGoal({ ...c })).closed).toBe(true);

    const bySubject = (kind, pick) => ev(c, kind).filter(pick).map((e) => e.data.goalId);
    expect(bySubject('dispatch', (e) => e.data.toolUseId === 'code-1')).toEqual([goalId]);
    expect(bySubject('dispatch', (e) => e.data.subagentType === 'code-reviewer')).toEqual([goalId]);
    expect(bySubject('goal.job', () => true)).toEqual([goalId]);
    expect(bySubject('goal.job.end', () => true)).toEqual([goalId]);
    expect(bySubject('goal.stop', () => true)).toEqual([goalId]);
    expect(bySubject('goal.resume', () => true)).toEqual([goalId]);
    expect(bySubject('dispatch', (e) => e.data.subagentType === 'integrator')).toEqual([goalId]);
    expect(bySubject('dispatch.end', () => true)).toEqual([goalId, goalId, goalId]);
    expect(bySubject('goal.close', () => true)).toEqual([goalId]);
    // exactly one goal was ever activated for all of it
    expect(ev(c, 'goal.activate')).toHaveLength(1);
  });

  // V5-03 #8
  it('a worker that ends after the goal was resumed is still attributed to the original goal and never opens a second one', async () => {
    const c = await setup();
    const { goalId } = await disp(c, 'late-1');
    await stopGoal({ ...c });
    await resumeGoal({ ...c });
    // resume settles the stop-requested dispatch as killed under the same goal
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId).toBe(goalId);
    expect(ev(c, 'dispatch.end').map((e) => e.data.goalId)).toEqual([goalId]);
    expect(ev(c, 'goal.activate')).toHaveLength(1);
  });
});

describe('V5-03 parallel assignments are used when dependencies, write scopes and budgets allow', () => {
  // V5-03 #14
  it('two disjoint write scopes under the cap are both admitted and run at once', async () => {
    const c = await setup();
    const a = await disp(c, 'p-a', { files: ['src/a.js'], cap: 2 });
    const b = await disp(c, 'p-b', { files: ['src/b.js'], cap: 2 });
    expect(a.fileConflict).toBeUndefined();
    expect(b.fileConflict).toBeUndefined();
    expect(b.overCap).toBeUndefined();
    const running = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running');
    expect(running.map((d) => d.toolUseId).sort()).toEqual(['p-a', 'p-b']);
  });

  // V5-03 #14
  it('overlap is refused on the write scope and on the budget, and admitted once the blocking worker ends', async () => {
    const c = await setup();
    await disp(c, 'q-a', { files: ['src/a.js'], cap: 2 });
    const overlap = await disp(c, 'q-b', { files: ['src/a.js', 'src/z.js'], cap: 2 });
    expect(overlap).toMatchObject({ fileConflict: true, owner: 'q-a', file: 'src/a.js' });
    await disp(c, 'q-c', { files: ['src/c.js'], cap: 2 });
    const over = await disp(c, 'q-d', { files: ['src/d.js'], cap: 2 });
    expect(over).toMatchObject({ overCap: true, running: 2, cap: 2 });
    await dispatchEnd({ ...c, toolUseId: 'q-a' });
    const retry = await disp(c, 'q-e', { files: ['src/a.js'], cap: 2 });
    expect(retry.fileConflict).toBeUndefined();
    expect(retry.overCap).toBeUndefined();
  });

  // V5-03 #14
  it('the scheduling model overlaps independent tasks but serializes a dependent task and a shared file', () => {
    const t = (id, files, deps = []) => ({ id, kind: 'code', dur: 4, files, deps });
    const start = (r, id) => r.order.find((o) => o.id === id).start;
    const review = { id: 'RA', kind: 'review', dur: 1, deps: ['A'], files: [], accepts: 'A' };
    const r = simulate([t('A', ['a']), t('B', ['b']), review, t('C', ['c'], ['A']), t('D', ['a'])], { cap: 4, policy: 'rolling' });
    expect(start(r, 'A')).toBe(0);
    expect(start(r, 'B')).toBe(0); // independent, disjoint scope: overlaps A
    expect(r.maxActive).toBeGreaterThanOrEqual(2);
    expect(start(r, 'D')).toBe(4); // shares file a with A: waits for A to finish
    expect(start(r, 'C')).toBe(5); // depends on A being ACCEPTED (review RA ends at 5), not just on A existing
  });
});
