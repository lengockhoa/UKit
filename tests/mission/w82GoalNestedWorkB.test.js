// @test-size medium
// V5-02 wave 8: nested work inheritance, job continuation, isolation and the CLI (Codex) path onto one root goal.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchEnd, jobStart, recordGoalWork, stopGoal, resumeGoal, closeGoal, renderGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { LONG, TWO, send, agent, post, kinds, base, status, cli } from './w82GoalNestedWorkHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('stop, resume and lifecycle on the same goal', () => {
  // V5-02 #341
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

  // V5-02 #331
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
    expect(r.verdict).toEqual({ permissionDecision: 'deny', permissionDecisionReason: 'Another session holds the controller lease for this mission (session sA, generation 1): only it may dispatch. Do not retry; wait for its lease to expire or hand over explicitly.' });
    expect(kinds(c, 'dispatch')).toHaveLength(before);
    expect(status(c, 'sA').dispatches.map((d) => d.toolUseId)).toEqual(['a1']);
  });

  // V5-02 #301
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

  // V5-02 #359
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

  // V5-02 #339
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
