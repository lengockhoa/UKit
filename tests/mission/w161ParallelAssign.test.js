// @test-size medium
// V5-09 (wave 16, N=1) #14: parallel assignments overlap only when dependencies, write scopes and resource budgets allow.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { setPlan, startJob, endJob, nextStep, readPlan, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const step = (c) => nextStep(readPlan(c.projectRoot, c.missionId));
const disp = (c, id, x = {}) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, toolUseId: id, description: `work ${id}`, background: true, ...x });
const MS = [{ id: 'docs', title: 'docs' }, { id: 'code', title: 'code' }, { id: 'ship', title: 'ship', after: ['code'] }];

describe('useful overlap respects dependencies, write scopes and resource budgets', () => {
  // V5-09 #14
  it('dependency ordering: while code runs, docs overlaps but ship (after code) is not offered; once code is done ship becomes ready', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: MS });
    await startJob({ ...lib(c), jobId: 'j-code', kind: 'full-suite', blocks: 'code', deadlineMs: 60000 });
    expect(step(c).ready).toMatchObject({ milestone: 'docs' });
    await updateMilestone({ ...lib(c), id: 'docs', status: 'done' });
    expect(step(c).ready).toBeUndefined();
    await endJob({ ...lib(c), jobId: 'j-code', outcome: 'success' });
    await updateMilestone({ ...lib(c), id: 'code', status: 'done' });
    expect(step(c)).toMatchObject({ kind: 'milestone', milestone: 'ship' });
  });

  // V5-09 #14
  it('write scope: a second dispatch on a file the running one writes is serialized and names the owner; a disjoint file overlaps', async () => {
    const c = await setup();
    expect((await disp(c, 'w1', { files: ['src/a.js'] })).ok).toBe(true);
    const clash = await disp(c, 'w2', { files: ['src/a.js'] });
    expect(clash).toMatchObject({ fileConflict: true, owner: 'w1', file: 'src/a.js' });
    expect((await disp(c, 'w3', { files: ['src/b.js'] })).fileConflict).toBeUndefined();
    const rows = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches;
    expect(rows.find((d) => d.toolUseId === 'w2')).toMatchObject({ status: 'killed', endReason: 'file-conflict' });
    expect(rows.filter((d) => d.status === 'running').map((d) => d.toolUseId).sort()).toEqual(['w1', 'w3']);
  });

  // V5-09 #14
  it('resource budget: the subagent cap admits cap-many overlapping workers and denies the next, holding no slot', async () => {
    const c = await setup();
    expect((await disp(c, 'a', { cap: 2 })).overCap).toBeUndefined();
    expect((await disp(c, 'b', { cap: 2 })).overCap).toBeUndefined();
    expect(await disp(c, 'c', { cap: 2 })).toMatchObject({ overCap: true, running: 2, cap: 2 });
    const running = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running');
    expect(running.map((d) => d.toolUseId).sort()).toEqual(['a', 'b']);
  });

  // V5-09 #14
  it('resource budget: heavy work is capped separately, so a heavy second job is denied while ordinary work still overlaps', async () => {
    const c = await setup();
    expect((await disp(c, 'h1', { heavy: true, heavyCap: 1 })).heavyDenied).toBeUndefined();
    expect(await disp(c, 'h2', { heavy: true, heavyCap: 1 })).toMatchObject({ heavyDenied: true, heavyRunning: 1, heavyCap: 1, owner: 'h1' });
    expect((await disp(c, 'n1', { cap: 8 })).ok).toBe(true);
    expect((await disp(c, 'n1', { cap: 8 })).heavyDenied).toBeUndefined();
  });
});
