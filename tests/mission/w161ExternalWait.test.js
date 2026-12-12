// @test-size medium
// V5-09 (wave 16, N=1) #324: an external fixture wait is kept separate from local scope, which stays observable and workable.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, A, planned, stopOnce, verdictOf, readPlan } from './w161GateLoopHarness.js';
import { setPlanBlocker, clearPlanBlocker, nextStep, renderPlan, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const MS = [{ id: 'local', title: 'local code' }, { id: 'ext', title: 'external fixture check' }];

describe('external wait vs local scope', () => {
  // V5-09 #324
  it('a blocker scoped to the external milestone parks only it: the next step is the local milestone, and the blocker keeps its prerequisite', async () => {
    const c = await planned(MS);
    await setPlanBlocker({ ...A(c), id: 'B-ext', milestone: 'ext', cause: 'external fixture host unreachable', prerequisite: 'fixture host reachable' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toEqual({ kind: 'milestone', milestone: 'local', action: 'Start local: local code' });
    expect(renderPlan(st, 4000)).toMatch(/- waiting \(external, parks only its milestone\): ext: external fixture host unreachable \(needs fixture host reachable\)/);
    expect(st.blockers).toEqual([expect.objectContaining({ id: 'B-ext', milestone: 'ext', cause: 'external fixture host unreachable', prerequisite: 'fixture host reachable' })]);
  });

  // V5-09 #324
  it('a global blocker does not hide the parked external wait: both the blocker and the wait with its prerequisite are rendered', async () => {
    const c = await planned(MS);
    await setPlanBlocker({ ...A(c), id: 'B-ext', milestone: 'ext', cause: 'external fixture host unreachable', prerequisite: 'fixture host reachable' });
    await setPlanBlocker({ ...A(c), id: 'B-g', cause: 'owner choice pending', prerequisite: 'owner picks' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'blocked', blockers: [{ id: 'B-g' }] });
    const text = renderPlan(st, 4000);
    expect(text).toMatch(/blocked: B-g needs owner picks/);
    expect(text).toMatch(/- waiting \(external, parks only its milestone\): ext: external fixture host unreachable \(needs fixture host reachable\)/);
  });

  // V5-09 #324
  it('the Stop gate keeps continuing the local work instead of releasing on the external wait', async () => {
    const c = await planned(MS);
    await setPlanBlocker({ ...A(c), id: 'B-ext', milestone: 'ext', cause: 'external fixture host unreachable', prerequisite: 'fixture host reachable' });
    const out = await stopOnce(c);
    expect(verdictOf(out)).toBe('block');
    expect(out.reason).toMatch(/Start local: local code/);
  });

  // V5-09 #324
  it('only after the local scope is done does the remaining external wait surface as BLOCKED with its prerequisite; clearing it resumes the milestone', async () => {
    const c = await planned(MS);
    await setPlanBlocker({ ...A(c), id: 'B-ext', milestone: 'ext', cause: 'external fixture host unreachable', prerequisite: 'fixture host reachable' });
    await updateMilestone({ ...A(c), id: 'local', status: 'done' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'blocked', blockers: [{ id: 'B-ext', prerequisite: 'fixture host reachable' }] });
    const text = renderPlan(st, 4000);
    expect(text.match(/fixture host reachable/g)).toHaveLength(1);
    expect(text).not.toMatch(/- waiting/);
    const out = await stopOnce(c);
    expect(out.decision).toBe('allow');
    expect(out.systemMessage).toMatch(/B-ext: external fixture host unreachable \(needs fixture host reachable\)/);
    await clearPlanBlocker({ ...A(c), id: 'B-ext' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'ext' });
  });
});
