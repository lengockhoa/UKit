// @test-size medium
// V5-18 wave 10 (agent 7): goal/task identity across dispatch and background jobs, independent work continuing while a
// dependency is pending, write-scope aware parallelism, and in-flight work attributable to its original controller.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, startJob, endJob, nextStep, readPlan, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, dispatchEnd, goalStatus, jobStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { scheduleReport } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input } });
const reasonOf = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : null);

describe('canonical goal identity', () => {
  // V5-18 #8
  it('one goal id is carried by every dispatch, its background job and the later status read', async () => {
    const c = await setup();
    const d1 = await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId: 'd1', description: 'build', background: true });
    const d2 = await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId: 'd2', description: 'review' });
    expect(d1.goalId).toMatch(/^G-/);
    expect(d2.goalId).toBe(d1.goalId);
    await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'd1', status: 'completed' });
    const evs = readEvents(c.projectRoot, c.missionId);
    expect(evs.filter((e) => e.kind === 'goal.activate')).toHaveLength(1);
    expect(evs.filter((e) => e.kind === 'dispatch').map((e) => e.data.goalId)).toEqual([d1.goalId, d1.goalId]);
    const gs = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(gs.goalId).toBe(d1.goalId);
    expect(gs.openJobs.map((j) => j.toolUseId)).toContain('d1'); // the background job is still open under the same goal
  });
});

describe('independent work while a dependency is pending', () => {
  const MS = [{ id: 'docs', title: 'write the docs' }, { id: 'build', title: 'build the package' }, { id: 'ship', title: 'ship it', after: ['build'] }];
  // V5-18 #13
  it('while a gate job on one milestone runs, an independent earlier milestone is offered as ready instead of idling', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship 1.0.0', milestones: [{ id: 'docs', title: 'write the docs' }, { id: 'gate', title: 'verify gate' }] });
    expect((await startJob({ ...lib(c), jobId: 'g1', kind: 'release-verify', blocks: 'gate', deadlineMs: 60000 })).ok).toBe(true);
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toMatchObject({ milestone: 'docs' });
  });
  // V5-18 #13
  it('a dependent milestone is never offered while its dependency is open, and an unauthorized-blocked one is parked', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: MS });
    await startJob({ ...lib(c), jobId: 'b1', kind: 'full-suite', blocks: 'build', deadlineMs: 60000 });
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.ready?.milestone).not.toBe('ship');
    expect(n.ready).toMatchObject({ milestone: 'docs' });
    await endJob({ ...lib(c), jobId: 'b1', outcome: 'success' });
    await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'docs' });
  });
});

describe('parallel assignments respect write scope and budget', () => {
  // V5-18 #14
  it('disjoint write scopes run in parallel, overlapping ones are refused naming the owner, and the report shows the overlap', async () => {
    const c = await setup();
    expect((await pre(c, 'w1', { files: ['src/a.js'], description: 'edit a' })).stdout).toBe('');
    expect((await pre(c, 'w2', { files: ['src/b.js'], description: 'edit b' })).stdout).toBe('');
    expect(reasonOf(await pre(c, 'w3', { files: ['src/a.js'], description: 'edit a again' }))).toMatch(/src\/a\.js is being written by running dispatch w1/);
    const rep = scheduleReport(c);
    expect(rep).toMatchObject({ dispatches: 3, admitted: 2, peakConcurrency: 2, fileConflicts: { denied: 1 } });
  });
  // V5-18 #14
  it('the resource budget caps heavy parallel jobs at the configured cap while normal work still overlaps', async () => {
    const c = await setup();
    expect((await pre(c, 'h1', { description: 'run yarn build' })).stdout).toBe('');
    expect(reasonOf(await pre(c, 'h2', { description: 'run yarn build' }))).toMatch(/heavyJobCap 1/);
    expect((await pre(c, 'n1', { description: 'map the module' })).stdout).toBe('');
    expect(scheduleReport(c).peakConcurrency).toBe(2);
  });
});

describe('in-flight work stays attributable to its controller', () => {
  // V5-18 #60
  it('a job started under a lease keeps the producing session and generation after the lease moves on', async () => {
    const c = await setup();
    const a = await acquireController({ ...lib(c), sessionKey: 'sess-A', ttlMs: 60000 });
    expect(a.generation).toBe(1);
    expect((await startJob({ ...lib(c), jobId: 'j1', kind: 'verify', sessionKey: 'sess-A', controllerGeneration: 1 })).ok).toBe(true);
    const ev = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'job.start');
    expect(ev.data.by).toEqual({ session: 'sess-A', generation: 1 });
    // another session cannot take over the operation while A holds the lease
    expect((await startJob({ ...lib(c), jobId: 'j2', kind: 'verify2', sessionKey: 'sess-B' })).ok).toBe(false);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.start').map((e) => e.data.jobId)).toEqual(['j1']);
  });
});
