// @test-size medium
// V5-02 wave 8: nested work inheritance, job continuation, isolation and the CLI (Codex) path onto one root goal.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchAsync, dispatchEnd, jobStart, jobEnd, recordGoalWork, staleDispatches, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { LONG, TWO, send, agent, post, kinds, base, status, deadProbe, liveProbe } from './w82GoalNestedWorkHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('every subordinate operation advances the same root goal', () => {
  // V5-02 #321
  it('a worker, an async-launched worker, a background job and a Sol review all carry the one goal id', async () => {
    const c = await setup();
    await send(c, LONG);
    const first = await agent(c, 'w1');
    await agent(c, 'w2');
    await post(c, 'w2', { isAsync: true, status: 'async_launched' });
    await jobStart({ ...base(c), taskId: 'bq1', command: 'yarn test' });
    const w = await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'review', outcome: 'approved', ref: 'advise:call-1' } });
    const goalId = kinds(c, 'goal.activate')[0].data.goalId;
    expect(first.goalId).toBe(goalId);
    expect(w.goalId).toBe(goalId);
    for (const k of ['dispatch', 'dispatch.async', 'goal.job', 'goal.work']) expect(kinds(c, k).map((e) => e.data.goalId)).toEqual(kinds(c, k).map(() => goalId));
    expect(kinds(c, 'dispatch')).toHaveLength(2);
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
  });

  // V5-02 #331 #354
  it('the Sol goal work keeps a direct reference to the observed call and its outcome counts', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1');
    await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'review', outcome: 'needs-fix', counts: { total: 3, critical: 1 }, ref: 'advise:call-9' } });
    const ev = kinds(c, 'goal.work');
    expect(ev).toHaveLength(1);
    expect(ev[0].data).toMatchObject({ kind: 'sol', stage: 'review', outcome: 'needs-fix', ref: 'advise:call-9', counts: { total: 3, critical: 1 } });
    expect(status(c).work[0].ref).toBe('advise:call-9');
  });

  // V5-02 #330 #136
  it('a replayed Sol call with the same reference is recorded once', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1');
    const work = { kind: 'sol', stage: 'completion', outcome: 'done', ref: 'advise:call-2' };
    await Promise.all([1, 2, 3].map(() => recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work })));
    expect(kinds(c, 'goal.work')).toHaveLength(1);
    expect(status(c).workTotal).toBe(1);
  });

  // V5-02 #328 #334
  it('subordinate work before any dispatch is not attached and the exact skip reason is returned', async () => {
    const c = await setup();
    await send(c, LONG);
    expect(await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'advise', ref: 'x' } })).toEqual({ ok: true, skipped: 'no-goal' });
    expect(await jobStart({ ...base(c), taskId: 'bq1', command: 'yarn test' })).toEqual({ ok: true, skipped: 'no-goal' });
    expect(kinds(c, 'goal.activate')).toHaveLength(0);
    expect(kinds(c, 'goal.job')).toHaveLength(0);
    expect(kinds(c, 'goal.work')).toHaveLength(0);
  });

  // V5-02 #128 #98
  it('a worker bound to a task keeps the task id, its revision and its exact requirement excerpt', async () => {
    const c = await setup();
    await send(c, TWO);
    const r = await agent(c, 'w1', { task_id: 'T-1' });
    const d = kinds(c, 'dispatch')[0].data;
    expect(d).toMatchObject({ taskId: 'T-1', taskRevision: 1, goalId: r.goalId });
    expect(r.verdict.additionalContext).toContain('[mission] T-1 r1 applicable requirement excerpts (exact source text):');
    expect(r.verdict.additionalContext).toContain('Add a CSV export button to the reports page');
    expect(r.verdict.additionalContext).not.toContain('audit log viewer');
  });

  // V5-02 #137 #337
  it('a steering revision makes the running worker stale for its task and restore names it', async () => {
    const c = await setup();
    await send(c, TWO);
    await agent(c, 'w1', { task_id: 'T-1', run_in_background: true });
    await send(c, 'Update the CSV export button on the reports page to use semicolons.');
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision).toBe(2);
    expect(staleDispatches(g, status(c).dispatches)).toEqual([{ toolUseId: 'w1', taskId: 'T-1', launchedRevision: 1, currentRevision: 2 }]);
    const text = (await renderRestore(base(c))).text;
    expect(text).toContain('- STALE dispatch w1: launched under T-1 r1, task now r2 (worker saw older requirements)');
  });

  // V5-02 #133
  it('an omp batch task becomes one dispatch per assignment on the same goal', async () => {
    const c = await setup();
    await send(c, LONG);
    await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'tb', session_id: c.sessionKey, ukit_harness: 'omp', tool_input: { tasks: [{ name: 'api', task: 'Refactor the payment api module' }, { name: 'ui', task: 'Update the payment form' }] } } });
    const ds = kinds(c, 'dispatch');
    expect(ds.map((e) => e.data.toolUseId)).toEqual(['tb:0', 'tb:1']);
    expect(new Set(ds.map((e) => e.data.goalId)).size).toBe(1);
    expect(ds.map((e) => e.engine)).toEqual(['omp', 'omp']);
  });
});

describe('job and worker results are used once', () => {
  // V5-02 #341 #355
  it('a replayed foreground end of a worker is applied once and keeps the first status', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1');
    await post(c, 'w1', { content: [{ type: 'text', text: 'ok' }] });
    await post(c, 'w1', { content: [{ type: 'text', text: 'ok' }] });
    await post(c, 'w1', { is_error: true }, 'PostToolUseFailure');
    expect(kinds(c, 'dispatch.end')).toHaveLength(1);
    expect(status(c).dispatches[0].status).toBe('completed');
  });

  // V5-02 #350
  it('a background worker launch ack does not end it and only its forced notification end does', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1', { run_in_background: true });
    expect(await dispatchEnd({ ...base(c), toolUseId: 'w1' })).toEqual({ ok: true, skipped: 'background-launch-ack' });
    expect(status(c).openJobs.map((x) => x.toolUseId)).toEqual(['w1']);
    expect(await dispatchEnd({ ...base(c), toolUseId: 'w1', force: true })).toEqual({ ok: true, duplicate: false });
    expect(await dispatchEnd({ ...base(c), toolUseId: 'w1', force: true })).toEqual({ ok: true, duplicate: true });
    expect(status(c).openJobs).toEqual([]);
    expect(kinds(c, 'job.end').filter((e) => e.data.jobId === 'dispatch-w1')).toHaveLength(1);
  });

  // V5-02 #357 #380
  it('an async ack for an unknown or ended worker returns its exact reason and adds nothing', async () => {
    const c = await setup();
    await send(c, LONG);
    expect(await dispatchAsync({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'nope' })).toEqual({ ok: false, reason: 'unknown-dispatch' });
    await agent(c, 'w1');
    await post(c, 'w1', {});
    expect(await dispatchAsync({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'w1' })).toEqual({ ok: true, skipped: 'ended' });
    expect(kinds(c, 'dispatch.async')).toHaveLength(0);
  });

  // V5-02 #358
  it('a job whose recorded pid is now another process is settled as failed and a later completion does not revive it', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1');
    await jobStart({ ...base(c), taskId: 'bq1', command: 'yarn test', pid: 4242, probe: liveProbe('Mon 10:00') });
    const rec = await reconcileJobs({ ...base(c), probe: liveProbe('Tue 11:00') });
    expect(rec).toEqual([expect.objectContaining({ taskId: 'bq1', liveness: 'reused', settled: true })]);
    expect(await jobEnd({ ...base(c), taskId: 'bq1', status: 'completed' })).toEqual({ ok: true, duplicate: true });
    expect(status(c).jobs[0].status).toBe('failed');
    expect(kinds(c, 'goal.job.end')).toHaveLength(1);
  });

  // V5-02 #351
  it('a job whose process identity cannot be read stays running as unknown instead of being settled', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1');
    await jobStart({ ...base(c), taskId: 'bq2', command: 'yarn test', pid: 999, probe: () => ({ exists: null, start: null }) });
    const rec = await reconcileJobs({ ...base(c), probe: deadProbe });
    expect(rec).toEqual([expect.objectContaining({ taskId: 'bq2', liveness: 'unknown', settled: false })]);
    expect(status(c).jobs[0].status).toBe('running');
  });

  // V5-02 #334
  it('a job end for an unknown task id returns the exact skip and records no end', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1');
    expect(await jobEnd({ ...base(c), taskId: 'ghost', status: 'completed' })).toEqual({ ok: true, skipped: 'unknown-job' });
    expect(await jobEnd({ ...base(c), taskId: 'ghost', status: 'weird' })).toEqual({ ok: false, reason: 'invalid' });
    expect(kinds(c, 'goal.job.end')).toHaveLength(0);
  });
});
