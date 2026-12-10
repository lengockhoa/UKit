// V5-02 wave 8: nested work inheritance, job continuation, isolation and the CLI (Codex) path onto one root goal.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchStart, dispatchAsync, dispatchEnd, goalStatus, jobStart, jobEnd, recordGoalWork, stopGoal, resumeGoal, closeGoal, renderGoal, staleDispatches, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const LONG = 'Refactor the payment module, update every caller, add regression tests and make sure the whole suite is green before you stop.';
const TWO = 'Add a CSV export button to the reports page.\nAdd an audit log viewer to the admin page.';
const send = (c, prompt, sid = c.sessionKey) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: sid, ukit_harness: 'codex' } });
const agent = (c, id, extra = {}, sid = c.sessionKey) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: sid, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `Implement ${id} for the bound task`, ...extra } } });
const post = (c, id, response, event = 'PostToolUse') => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: event, tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: {}, tool_response: response } });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const base = (c, sk = c.sessionKey) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: sk });
const status = (c, sk = c.sessionKey) => goalStatus(c.projectRoot, c.missionId, sk);
const deadProbe = () => ({ exists: false, start: null });
const liveProbe = (start) => () => ({ exists: true, start });
const cli = (root) => async (...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return { out: lines.join('\n'), code: process.exitCode }; };

describe('every subordinate operation advances the same root goal', () => {
  // V5-02 #121 #321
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

  // V5-02 #133 #140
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

  // V5-02 #350 #141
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

  // V5-02 #139
  it('a job end for an unknown task id returns the exact skip and records no end', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1');
    expect(await jobEnd({ ...base(c), taskId: 'ghost', status: 'completed' })).toEqual({ ok: true, skipped: 'unknown-job' });
    expect(await jobEnd({ ...base(c), taskId: 'ghost', status: 'weird' })).toEqual({ ok: false, reason: 'invalid' });
    expect(kinds(c, 'goal.job.end')).toHaveLength(0);
  });
});

describe('stop, resume and lifecycle on the same goal', () => {
  // V5-02 #161 #361
  it('a stopped goal refuses new jobs and keeps its id, and an explicit resume admits new work on the same goal', async () => {
    const c = await setup();
    await send(c, LONG);
    const { goalId } = await agent(c, 'w1', { run_in_background: true });
    const st = await stopGoal({ ...base(c), checkpoint: 'cp-1' });
    expect(st).toMatchObject({ ok: true, goalId, running: [{ toolUseId: 'w1', description: 'worker w1', background: true }] });
    expect(await jobStart({ ...base(c), taskId: 'bq1', command: 'yarn test' })).toEqual({ ok: true, skipped: 'goal-stopped' });
    expect((await stopGoal(base(c))).ok).toBe(true);
    expect(kinds(c, 'goal.stop')).toHaveLength(1);
    expect(await resumeGoal(base(c))).toEqual({ ok: true, resumed: true });
    expect(status(c).dispatches[0].status).toBe('killed');
    expect((await jobStart({ ...base(c), taskId: 'bq1', command: 'yarn test' })).goalId).toBe(goalId);
    expect(status(c).goalId).toBe(goalId);
  });

  // V5-02 #286
  it('the stop checkpoint is retained on the goal and restore shows the goal as stopped', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1');
    await stopGoal({ ...base(c), checkpoint: 'idle-limit cp-7' });
    expect(status(c).stopped.checkpoint).toBe('idle-limit cp-7');
    expect((await renderRestore(base(c))).text).toMatch(/goal G-[a-f0-9]{10} \(from P-1\): 1 dispatch\(es\), 1 running, 0 open job\(s\) \[STOPPED\]/);
  });

  // V5-02 #201 #202
  it('closing the goal starts a fresh goal on the next dispatch with a new id', async () => {
    const c = await setup();
    await send(c, LONG);
    const a = await agent(c, 'w1');
    await post(c, 'w1', {});
    expect(await closeGoal({ ...base(c), reason: 'done' })).toEqual({ ok: true, closed: true });
    expect(status(c)).toBe(null);
    const b = await agent(c, 'w2');
    expect(b.activated).toBe(true);
    expect(b.goalId).not.toBe(a.goalId);
    expect(kinds(c, 'goal.activate')).toHaveLength(2);
  });

  // V5-02 #339
  it('renderGoal summarizes dispatches, running workers and open jobs in one line', async () => {
    const c = await setup();
    await send(c, LONG);
    await agent(c, 'w1', { run_in_background: true });
    await agent(c, 'w2');
    await post(c, 'w2', {});
    await jobStart({ ...base(c), taskId: 'bq1', command: 'yarn test' });
    expect(renderGoal(status(c))).toMatch(/^goal G-[a-f0-9]{10} \(from P-1\): 2 dispatch\(es\), 1 running, 2 open job\(s\)$/);
    expect(renderGoal(null)).toBe('');
  });
});

describe('isolation and placement of a distinct task', () => {
  // V5-02 #301 #107
  it('work recorded in one session never lands on the goal of another session', async () => {
    const c = await setup('sA');
    await send(c, LONG, 'sA');
    const a = await agent(c, 'a1', {}, 'sA');
    await send(c, TWO, 'sB');
    const b = await agent(c, 'b1', {}, 'sB');
    await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: 'sB', work: { kind: 'sol', stage: 'review', ref: 'r-b' } });
    await jobStart({ ...base(c, 'sB'), taskId: 'bq-b', command: 'yarn test' });
    expect(status(c, 'sA')).toMatchObject({ goalId: a.goalId, work: [], jobs: [] });
    expect(status(c, 'sB').work.map((w) => w.goalId)).toEqual([b.goalId]);
    expect(status(c, 'sB').jobs.map((j) => j.goalId)).toEqual([b.goalId]);
  });

  // V5-02 #105 #106
  it('while another session holds the controller lease a dispatch is denied with the exact wait reason and records nothing', async () => {
    const c = await setup('sA');
    await send(c, LONG, 'sA');
    await agent(c, 'a1', {}, 'sA');
    expect((await acquireController({ ...base(c, 'sA') })).ok).toBe(true);
    const before = kinds(c, 'dispatch').length;
    const r = await agent(c, 'b1', {}, 'sB');
    expect(r.verdict).toEqual({ permissionDecision: 'deny', permissionDecisionReason: 'Another session holds the controller lease for this mission: only it may dispatch. Do not retry; wait for its lease to expire or hand over explicitly.' });
    expect(kinds(c, 'dispatch')).toHaveLength(before);
    expect(status(c, 'sA').dispatches.map((d) => d.toolUseId)).toEqual(['a1']);
  });

  // V5-02 #131 #57
  it('a dispatch reusing a host id across sessions is a separate logical dispatch for each session', async () => {
    const c = await setup('sA');
    await send(c, LONG, 'sA');
    await agent(c, 'same', {}, 'sA');
    await send(c, TWO, 'sB');
    await agent(c, 'same', {}, 'sB');
    await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'same', sessionKey: 'sB' });
    expect(status(c, 'sA').dispatches[0].status).toBe('running');
    expect(status(c, 'sB').dispatches[0].status).toBe('completed');
  });
});

describe('the hookless CLI path (Codex) reaches the same goal runtime', () => {
  // V5-02 #226 #336 #359
  it('capture, dispatch start, job start, job end and dispatch end drive one goal through the installed cli entry', async () => {
    const c = await setup('codex');
    const run = cli(c.projectRoot);
    expect((await run('capture', LONG)).out).toContain('prompt captured');
    const d = await run('dispatch', 'start', 'cw1', 'Refactor the payment module callers', '--background');
    expect(d.out).toMatch(/dispatch cw1 on goal (G-[a-f0-9]{10}) \(goal activated\), background job started/);
    const goalId = d.out.match(/G-[a-f0-9]{10}/)[0];
    expect((await run('job', 'start', 'bqc', 'yarn', 'test')).out).toBe(`[UKit] mission: job bqc started on goal ${goalId}.`);
    expect((await run('job', 'end', 'bqc', 'completed')).out).toBe('[UKit] mission: job bqc completed.');
    expect((await run('job', 'end', 'bqc', 'completed')).out).toBe('[UKit] mission: job bqc already ended.');
    expect((await run('dispatch', 'end', 'cw1', 'completed')).out).toBe('[UKit] mission: dispatch cw1 completed.');
    expect(status(c, 'codex')).toMatchObject({ goalId, openJobs: [] });
    expect(kinds(c, 'dispatch')[0].engine).toBe('codex');
  });

  // V5-02 #284 #287
  it('a reused cli dispatch id of an ended dispatch is refused with the exact reason', async () => {
    const c = await setup('codex');
    const run = cli(c.projectRoot);
    await run('capture', LONG);
    await run('dispatch', 'start', 'cw1', 'Refactor the payment module callers');
    await run('dispatch', 'end', 'cw1', 'failed');
    const again = await run('dispatch', 'start', 'cw1', 'Refactor the payment module callers');
    expect(again).toEqual({ out: '[UKit] mission: dispatch id cw1 was already used (failed); start it with a new id.', code: 1 });
    expect(kinds(c, 'dispatch')).toHaveLength(1);
  });

  // V5-02 #134
  it('the cli status line shows the goal that the dispatch created', async () => {
    const c = await setup('codex');
    const run = cli(c.projectRoot);
    await run('capture', LONG);
    await run('dispatch', 'start', 'cw1', 'Refactor the payment module callers');
    const s = await run('status');
    expect(s.out).toContain(`[UKit] mission ${renderGoal(status(c, 'codex'))}`);
    expect(fs.existsSync(c.projectRoot)).toBe(true);
  });
});
