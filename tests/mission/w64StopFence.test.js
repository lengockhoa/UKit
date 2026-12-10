// Wave 6 (N=4) V5-09: owner STOP fence across every entry surface, owned descendants, durable state across session and
// cache loss, controller succession, and exact recovery conditions.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { dispatchStart, dispatchEnd, jobStart, goalStatus, stopGoal, resumeGoal, closeGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController, controllerStatus } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, setCandidate, startJob, intendMutation, readPlan, nextStep, guardCommand, addEvidence } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const hook = (c, payload, sid = c.sessionKey) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (c, prompt, sid) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt }, sid);
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true } });
const bg = (c, id, taskId) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId } });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const status = (c, s = c.sessionKey) => goalStatus(c.projectRoot, c.missionId, s);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const START = 'Mon Dec  9 10:00:00 2026';
const gone = () => ({ exists: false, start: null });
const alive = () => ({ exists: true, start: START });
const dropCaches = (c) => { for (const f of ['plan-fold.json', 'goal-fold.json']) fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), f), { force: true }); };

async function planned() {
  const c = await setup('s1');
  await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
  await setCandidate({ ...lib(c), id: 'c1', version: '1.0.0' });
  await say(c, 'Add a CSV export to the reports page.');
  await dispatchStart({ ...lib(c), sessionKey: 's1', toolUseId: 'w0', description: 'scout' });
  await dispatchEnd({ ...lib(c), sessionKey: 's1', toolUseId: 'w0', status: 'completed' });
  return c;
}

describe('descendants under the owning root', () => {
  // V5-09 #62
  it('STOP marks active descendants stop-requested and refuses queued ones under the same root', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await bg(c, 'tb1', 'bq1');
    await say(c, 'stop');
    const g = status(c);
    expect(g.dispatches.find((d) => d.toolUseId === 'w1')).toMatchObject({ status: 'running', stopRequested: true });
    expect(g.jobs.find((j) => j.taskId === 'bq1')).toMatchObject({ status: 'running', stopRequested: true });
    await agent(c, 'queued1');
    const closed = kinds(c, 'dispatch.end').find((e) => e.data.toolUseId === 'queued1');
    expect(closed.data).toMatchObject({ status: 'killed', reason: 'owner-stop' });
    // recorded only as closed: it never ran and never holds a slot
    expect(status(c).dispatches.find((d) => d.toolUseId === 'queued1')).toMatchObject({ status: 'killed' });
    expect(status(c).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId)).toEqual(['w1']);
  });

  // V5-09 #63
  it('owned work is cancelled through UKit controls: a gone process at STOP time, a stop-requested worker at resume', async () => {
    const c = await planned();
    await jobStart({ ...lib(c), sessionKey: 's1', engine: 'codex', taskId: 'dead1', command: 'yarn test', pid: 4242, probe: alive });
    await agent(c, 'w1');
    const s = await stopGoal({ ...lib(c), sessionKey: 's1', probe: gone });
    expect(s.running.map((x) => x.toolUseId)).toEqual(['w1']);
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-dead1').status).toBe('cancelled');
    expect(status(c).jobs.find((j) => j.taskId === 'dead1').status).toBe('killed');
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'dispatch-w1').status).toBe('running');
    expect(await resumeGoal({ ...lib(c), sessionKey: 's1' })).toEqual({ ok: true, resumed: true });
    expect(status(c).dispatches.find((d) => d.toolUseId === 'w1').status).toBe('killed');
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'dispatch-w1').status).toBe('cancelled');
  });

  // V5-09 #269
  it('a stop effect stays open while the host has not ended the worker: still running, still an open job', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await say(c, 'stop');
    let g = status(c);
    expect(g.dispatches.find((d) => d.toolUseId === 'w1').status).toBe('running');
    expect(g.openJobs.map((x) => x.toolUseId)).toContain('w1');
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification><tool-use-id>w1</tool-use-id><status>killed</status></task-notification>' });
    g = status(c);
    expect(g.dispatches.find((d) => d.toolUseId === 'w1').status).toBe('killed');
    expect(g.openJobs.map((x) => x.toolUseId)).not.toContain('w1');
  });

  // V5-09 #8
  it('one Goal id is kept across dispatch, background job, plan job owner, stop, resume and close', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await bg(c, 'tb1', 'bq1');
    const goalId = status(c).goalId;
    await say(c, 'stop');
    await resumeGoal({ ...lib(c), sessionKey: 's1' });
    await closeGoal({ ...lib(c), sessionKey: 's1', reason: 'done' });
    const ids = (k) => kinds(c, k).map((e) => e.data.goalId);
    for (const k of ['dispatch', 'goal.job', 'goal.stop', 'goal.resume', 'goal.close']) expect(ids(k).every((x) => x === goalId), k).toBe(true);
    expect(kinds(c, 'goal.stop')).toHaveLength(1);
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-bq1').owner).toBe(goalId);
  });
});

describe('fence on every entry surface', () => {
  // V5-09 #256
  // V5-09 #261
  // V5-09 #408
  // V5-09 #431
  it('API, CLI, PreToolUse gate, Codex guard, mutation intent and background start all refuse; none adds a launch', async () => {
    const c = await planned();
    await say(c, 'stop');
    const sig = () => `${['job.start', 'goal.job', 'mutation.intent'].map((k) => kinds(c, k).length).join(',')}|${status(c).dispatches.filter((d) => d.status === 'running').length}`;
    const before = sig();
    expect(await startJob({ ...lib(c), jobId: 'j', kind: 'tests' })).toMatchObject({ ok: false, reason: 'owner-stop' });
    expect(await intendMutation({ ...lib(c), id: 'tag', action: 'git tag v1' })).toMatchObject({ ok: false, reason: 'owner-stop' });
    expect((await cli(c, 'plan', 'job', 'start', 'j2', 'tests')).out).toMatch(/owner STOP/);
    const g = await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Agent' } });
    expect(g.stdout).toContain('"permissionDecision":"deny"');
    expect((await cli(c, 'guard', 'git', 'push')).code).toBe(1);
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId) })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect((await agent(c, 'late')).stdout).toContain('Owner STOP is in effect');
    expect(await jobStart({ ...lib(c), sessionKey: 's1', taskId: 'late-bg', command: 'yarn test' })).toMatchObject({ ok: true, skipped: 'goal-stopped' });
    expect(sig()).toBe(before);
  });

  // V5-09 #204
  it('the Codex CLI path (no TaskStop, no hooks) is fenced by the same canonical task state as the hook path', async () => {
    const c = await planned();
    await cli(c, 'capture', 'stop');
    expect(status(c).stopped).toBeTruthy();
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped');
    expect(await startJob({ ...lib(c), jobId: 'j', kind: 'tests' })).toMatchObject({ reason: 'owner-stop' });
    expect((await cli(c, 'guard', 'git', 'commit', '-m', 'x')).code).toBe(1);
    // the same canonical state denies the Claude hook gate too
    const g = await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Bash' } });
    expect(g.stdout).toContain('deny');
  });

  // V5-09 #257
  // V5-09 #280
  // V5-09 #409
  // V5-09 #432
  it('a replayed STOP, replayed dispatch and replayed resume produce exactly one effect each', async () => {
    const c = await planned();
    await agent(c, 'w1'); await agent(c, 'w1');
    expect(kinds(c, 'dispatch').filter((e) => e.data.toolUseId === 'w1')).toHaveLength(1);
    await say(c, 'stop'); await say(c, 'stop');
    expect(kinds(c, 'goal.stop')).toHaveLength(1);
    await resumeGoal({ ...lib(c), sessionKey: 's1' }); await resumeGoal({ ...lib(c), sessionKey: 's1' });
    expect(kinds(c, 'goal.resume')).toHaveLength(1);
    expect(kinds(c, 'dispatch.end').filter((e) => e.data.toolUseId === 'w1')).toHaveLength(1);
  });

  // V5-09 #213
  // V5-09 #91
  it('the journal records trigger, input id, return reason and side effects of a refused launch and of a late result', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await say(c, 'stop');
    const r = await agent(c, 'w2');
    const refused = kinds(c, 'dispatch.end').find((e) => e.data.toolUseId === 'w2');
    expect(refused).toMatchObject({ sessionKey: 's1', data: { toolUseId: 'w2', status: 'killed', reason: 'owner-stop' } });
    expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
    expect(status(c).dispatches.find((d) => d.toolUseId === 'w2').status).toBe('killed');
    await say(c, '<task-notification><tool-use-id>w1</tool-use-id><status>completed</status></task-notification>');
    const late = kinds(c, 'dispatch.end').find((e) => e.data.toolUseId === 'w1');
    expect(late.data.toolUseId).toBe('w1');
    const job = readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'dispatch-w1');
    expect(job).toMatchObject({ status: 'cancelled', reported: 'success', hostId: 'w1', ref: 'w1' });
  });

  // V5-09 #218
  it('validation happens at the PreToolUse gate before any journal effect: a denied start appends nothing', async () => {
    const c = await planned();
    await say(c, 'stop');
    const n = readEvents(c.projectRoot, c.missionId).length;
    const g = await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Agent', tool_use_id: 'x' } });
    expect(g.stdout).toContain('deny');
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(n);
  });
});

describe('STOP after update, session transfer and succession', () => {
  // V5-09 #102
  // V5-09 #252
  // V5-09 #275
  // V5-09 #425
  it('an outdated derived snapshot plus a new session id keeps the stop, the stop-requested flags and the fence', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await say(c, 'stop');
    for (const f of ['plan-fold.json', 'goal-fold.json']) fs.writeFileSync(path.join(missionDir(c.projectRoot, c.missionId), f), JSON.stringify({ v: 0, seq: 3, anchorId: 'old', state: null, sessions: {} }));
    await say(c, 'what is the status?', 's2');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped');
    expect(status(c).stopped).toBeTruthy();
    expect(status(c).dispatches.find((d) => d.toolUseId === 'w1').stopRequested).toBe(true);
    const g = await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 's2', tool_name: 'Agent' } });
    expect(g.stdout).toContain('deny');
    expect(await startJob({ ...lib(c), jobId: 'after-update', kind: 'tests' })).toMatchObject({ reason: 'owner-stop' });
  });

  // V5-09 #54
  // V5-09 #115
  it('another session restores exact STOP, goal and next-step state and marks it as from a previous session', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await say(c, 'stop');
    dropCaches(c);
    const { text } = await renderRestore({ ...lib(c), sessionKey: 's2' });
    expect(text).toMatch(/owner STOP in P-\d+: wait for a new owner prompt/);
    expect(text).toContain('[STOPPED]');
    expect(text).toContain('[from a previous session]');
    expect(text).toContain('next (stopped)');
    expect(text).toContain('candidate c1');
  });

  // V5-09 #104
  it('the successor controller takes over after expiry with a bumped generation and the old holder is refused', async () => {
    const c = await planned();
    const t0 = 1_800_000_000_000;
    const a = await acquireController({ ...lib(c), sessionKey: 's1', ttlMs: 1000, now: t0 });
    expect(a).toMatchObject({ ok: true, generation: 1 });
    expect(await acquireController({ ...lib(c), sessionKey: 's2', ttlMs: 1000, now: t0 + 500 })).toMatchObject({ ok: false, reason: 'controller-held' });
    const b = await acquireController({ ...lib(c), sessionKey: 's2', ttlMs: 60000, now: t0 + 5000 });
    expect(b).toMatchObject({ ok: true, generation: 2, tookOver: true });
    expect(controllerStatus(c.projectRoot, c.missionId, { now: t0 + 5001 })).toMatchObject({ owner: 's2', generation: 2, active: true });
    // the successor confirms its authority with its own generation; the predecessor generation is stale
    expect(await acquireController({ ...lib(c), sessionKey: 's2', generation: 2, now: t0 + 6000 })).toMatchObject({ ok: true, generation: 2, refreshed: true });
    expect(await acquireController({ ...lib(c), sessionKey: 's2', generation: 1, now: t0 + 6001 })).toMatchObject({ ok: false, reason: 'stale-generation' });
    await say(c, 'stop');
    expect(await resumeGoal({ ...lib(c), sessionKey: 's1', controllerGeneration: 1 })).toMatchObject({ ok: false, resumed: false });
    expect(status(c).stopped).toBeTruthy();
  });

  // V5-09 #60
  // V5-09 #90
  it('work stays attributable to the controller generation that admitted it, also after a takeover', async () => {
    const c = await planned();
    const t0 = Date.now();
    await acquireController({ ...lib(c), sessionKey: 's1', ttlMs: 1000, now: t0 - 10000 });
    await dispatchStart({ ...lib(c), sessionKey: 's1', toolUseId: 'a1', description: 'first', controllerGeneration: 1, now: t0 - 10000 + 1 });
    expect((await acquireController({ ...lib(c), sessionKey: 's2', ttlMs: 60000, now: t0 })).generation).toBe(2);
    await dispatchStart({ ...lib(c), sessionKey: 's2', toolUseId: 'b1', description: 'second', controllerGeneration: 2 });
    const ev = (id) => kinds(c, 'dispatch').find((e) => e.data.toolUseId === id);
    expect(ev('a1')).toMatchObject({ sessionKey: 's1', data: { controllerGeneration: 1, candidate: 'c1' } });
    expect(ev('b1')).toMatchObject({ sessionKey: 's2', data: { controllerGeneration: 2, candidate: 'c1' } });
    expect(status(c, 's1').dispatches.find((d) => d.toolUseId === 'a1').controllerGeneration).toBe(1);
  });
});

describe('exact recovery conditions and preserved semantics', () => {
  // V5-09 #118
  // V5-09 #119
  it('a refused resume names its exact reason and leaves the goal stopped; resuming a goal that is not stopped is a no-op', async () => {
    const c = await planned();
    expect(await resumeGoal({ ...lib(c), sessionKey: 's1' })).toEqual({ ok: true, resumed: false });
    await say(c, 'stop');
    await acquireController({ ...lib(c), sessionKey: 's2' });
    expect(await resumeGoal({ ...lib(c), sessionKey: 's1' })).toEqual({ ok: false, resumed: false, reason: 'controller-held' });
    const c2 = await planned();
    await acquireController({ ...lib(c2), sessionKey: 's1' });
    await say(c2, 'stop');
    expect(await resumeGoal({ ...lib(c2), sessionKey: 's1', controllerGeneration: 99 })).toMatchObject({ ok: false, resumed: false, reason: 'stale-generation' });
    expect(status(c2).stopped).toBeTruthy();
    expect(status(c).stopped).toBeTruthy();
    expect(kinds(c, 'goal.resume')).toHaveLength(0);
  });

  // V5-09 #57
  // V5-09 #209
  it('a slow or failing STOP probe falls back to the on-disk state: absent allows, a stop marker or unreadable marker denies', async () => {
    const c = await setup('s9');
    const boom = async () => { throw new Error('probe down'); };
    const ask = (id) => gate({ projectRoot: c.projectRoot, env: {}, stopProbe: boom, payload: { hook_event_name: 'PreToolUse', session_id: id, tool_name: 'Bash' } });
    expect((await ask('s9')).stdout).toBe('');
    const dir = path.join(c.projectRoot, '.ukit', 'storage', 'cache', 'route-state');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 's9.json'), JSON.stringify({ ownerControl: { kind: 'stop' } }));
    expect((await ask('s9')).stdout).toContain('deny');
    fs.writeFileSync(path.join(dir, 's9.json'), '{broken');
    expect((await ask('s9')).stdout).toContain('deny');
    fs.writeFileSync(path.join(dir, 's9.json'), JSON.stringify({ ownerControl: { kind: 'continue' } }));
    expect((await ask('s9')).stdout).toBe('');
  });

  // V5-09 #58
  // V5-09 #210
  // V5-09 #180
  it('non-launch events, empty sessions and read-only commands keep their supported behaviour under STOP', async () => {
    const c = await planned();
    await say(c, 'stop');
    for (const ev of ['Stop', 'PostToolUse', 'UserPromptSubmit']) {
      expect((await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: ev, session_id: 's1' } })).stdout, ev).toBe('');
    }
    expect((await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash' } })).stdout).toBe('');
    for (const cmd of ['git status', 'git log --oneline', 'npm test', 'npm view x version', '']) expect(guardCommand(cmd, { stop: true }).allowed, cmd).toBe(true);
    const chain = await gate({ projectRoot: c.projectRoot, env: { UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Bash' } });
    expect(chain.code).toBe(2);
    expect((await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Bash' } })).code).toBe(0);
  });
});
