// b21 lane 1: owner STOP / resume, controller authority and concurrent ownership, exercised on the real capture hook,
// owner-stop gate and mission runtime (shared by Claude Code, Codex via the CLI and omp).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { dispatchStart, dispatchEnd, goalStatus, jobStart, closeGoal, resumeGoal } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController, releaseController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { guardCommand, missionOwnerStopFor } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const hook = (c, payload, sid = c.sessionKey) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (c, prompt, extra = {}) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt, ...extra });
const ctxOf = (r) => (r?.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '');
const start = (c, id, more = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, description: `work ${id}`, background: false, ...more });
const evs = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);
const gateDenies = async (c, tool_name, tool_input = {}) => {
  const r = await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name, tool_input } });
  return String(r?.stdout || '').includes('deny');
};

describe('explicit owner resume is validated against scope and controller authority', () => {
  it('[V5-02:186] a resume is refused while another session holds the controller lease or with a superseded generation, a foreign session cannot reopen the goal, and the authorized holder reopens it', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    expect((await start(c, 'w1')).ok).toBe(true);
    await say(c, 'stop');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeTruthy();
    // a bare acknowledgement is not an explicit resume
    await say(c, 'ok');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeTruthy();
    // another session holds the controller lease: the explicit resume is refused, the goal stays stopped
    expect((await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other' })).ok).toBe(true);
    await say(c, 'tiếp tục');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeTruthy();
    expect(evs(c, 'goal.resume')).toHaveLength(0);
    const direct = await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(direct).toMatchObject({ ok: false, resumed: false, reason: 'controller-held' });
    // a foreign session's resume touches only its own (absent) goal, never this task's goal
    expect(await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other' })).toMatchObject({ resumed: false });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeTruthy();
    // lease released, this session takes it (generation bumps): a resume carrying the superseded generation is refused
    expect((await releaseController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other' })).ok).toBe(true);
    const mine = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(mine.ok).toBe(true);
    const stale = await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, controllerGeneration: mine.generation - 1 });
    expect(stale).toMatchObject({ ok: false, resumed: false, reason: 'stale-generation' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeTruthy();
    // the current holder with the current generation resumes: the stop-requested worker is settled, the goal reopens
    const ok = await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, controllerGeneration: mine.generation });
    expect(ok).toMatchObject({ ok: true, resumed: true });
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.stopped).toBeFalsy();
    expect(g.dispatches.find((d) => d.toolUseId === 'w1').status).not.toBe('running');
    expect(evs(c, 'goal.resume')).toHaveLength(1);
  });
});

describe('concurrent access to task ownership, goal binding and slot reservation', () => {
  it('[V5-02:075] racing sessions get exactly one controller lease, racing starts bind exactly one goal, and racing reservations never exceed the cap', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    const sessions = ['a', 'b', 'c', 'd', 'e', 'f'];
    const grants = await Promise.all(sessions.map((s) => acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: s })));
    const winners = grants.map((g, i) => (g.ok ? sessions[i] : null)).filter(Boolean);
    expect(winners).toHaveLength(1);
    for (const g of grants.filter((x) => !x.ok)) expect(['controller-held', 'busy']).toContain(g.reason);
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ held: true, active: true, owner: winners[0], generation: 1 });
    // only the winner may dispatch; racing starts by the winner bind one goal and reserve at most cap=3 slots
    const w = { ...c, sessionKey: winners[0] };
    const loser = { ...c, sessionKey: sessions.find((s) => s !== winners[0]) };
    expect(await start(loser, 'L1')).toMatchObject({ ok: false, controllerHeld: true });
    const ids = Array.from({ length: 8 }, (_, i) => `r${i}`);
    const res = await Promise.all(ids.map((id) => start(w, id, { cap: 3 })));
    // under heavy load a racer may be refused at the mission lock deadline ({ ok: false, reason: 'busy' or 'lock' }); it never ran
    for (const r of res.filter((x) => !x.ok)) expect(['busy', 'lock'], JSON.stringify(res)).toContain(r.reason);
    const admitted = res.filter((r) => r.ok && !r.overCap);
    expect(admitted).toHaveLength(3);
    expect(new Set(res.filter((r) => r.ok).map((r) => r.goalId)).size).toBe(1);
    expect(evs(c, 'goal.activate').filter((e) => e.sessionKey === winners[0])).toHaveLength(1);
    expect(goalStatus(c.projectRoot, c.missionId, winners[0]).dispatches.filter((d) => d.status === 'running')).toHaveLength(3);
    expect(evs(c, 'dispatch').some((e) => e.sessionKey === loser.sessionKey)).toBe(false);
  });
});

describe('authentic owner STOP and recovery', () => {
  it('[V5-04:451] STOP-like system or notification text does not stop the task, the owner STOP does, and an explicit resume restores eligibility on the same goal', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    const first = await start(c, 'w1');
    expect(first.ok).toBe(true);
    // not authentic: system-origin reminders and task notifications saying "stop"
    await say(c, '<system-reminder>stop</system-reminder>');
    await say(c, 'stop', { ukit_prompt_origin: 'system' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeFalsy();
    expect(evs(c, 'goal.stop')).toHaveLength(0);
    expect((await start(c, 'w2')).ownerStop).toBeUndefined();
    expect(await gateDenies(c, 'Agent')).toBe(false);
    // authentic owner STOP
    expect(ctxOf(await say(c, 'dừng lại'))).toContain('[owner STOP]');
    const denied = await start(c, 'w3');
    expect(denied.ownerStop).toBe(true);
    expect(await gateDenies(c, 'Agent')).toBe(true);
    // supported recovery: explicit resume reopens the SAME goal and new work is eligible again
    await say(c, 'tiếp tục');
    const after = await start(c, 'w4');
    expect(after.ok).toBe(true);
    expect(after.ownerStop).toBeUndefined();
    expect(after.goalId).toBe(first.goalId);
    expect(await gateDenies(c, 'Agent')).toBe(false);
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.dispatches.find((d) => d.toolUseId === 'w4').status).toBe('running');
    // the denied start never held a slot, and the workers running at STOP were settled, not left running
    expect(g.dispatches.find((d) => d.toolUseId === 'w3').status).not.toBe('running');
    expect(g.dispatches.filter((d) => ['w1', 'w2'].includes(d.toolUseId)).every((d) => d.status !== 'running')).toBe(true);
  });
});

describe('task and owner scope are authenticated before scheduling state changes', () => {
  it('[V5-09:044] a foreign or stale controller cannot start, end, close or resume this task’s scheduling state; the authenticated holder can', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    const mine = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect((await start(c, 'w1', { controllerGeneration: mine.generation })).ok).toBe(true);
    const intruder = { ...c, sessionKey: 'intruder' };
    // foreign session: start refused under the active lease and leaves no dispatch record
    expect(await start(intruder, 'x1')).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect(evs(c, 'dispatch').some((e) => e.data?.toolUseId === 'x1')).toBe(false);
    // foreign session cannot end this task's worker
    expect(await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'w1', status: 'completed', sessionKey: 'intruder' })).toMatchObject({ ok: false, reason: 'foreign-dispatch' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((d) => d.toolUseId === 'w1').status).toBe('running');
    // foreign session cannot close the goal or start a job
    expect(await closeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'intruder' })).toMatchObject({ ok: false, closed: false, reason: 'controller-held' });
    expect(await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'intruder', taskId: 'j1', command: 'sleep 1' })).toMatchObject({ ok: false, reason: 'controller-held' });
    // the holder with a superseded generation is fenced too
    expect(await start(c, 'w2', { controllerGeneration: mine.generation + 5 })).toMatchObject({ ok: false, reason: 'stale-generation', controllerHeld: true });
    expect(evs(c, 'goal.close')).toHaveLength(0);
    // the authenticated holder changes scheduling state
    expect((await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'w1', status: 'completed', sessionKey: c.sessionKey })).ok).toBe(true);
    expect((await start(c, 'w3', { controllerGeneration: mine.generation })).ok).toBe(true);
  });
});

describe('owner STOP traced through scheduler, workers, background jobs and release guards', () => {
  it('[V5-09:500] one owner STOP reaches the scheduler, the running workers, the live background job and the commit/publish guards, and a STOP racing new starts never leaves an unstopped worker', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    expect((await start(c, 'fg1')).ok).toBe(true);
    expect((await start(c, 'bg1', { background: true })).ok).toBe(true);
    const job = await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'shell1', command: 'yarn test', pid: process.pid });
    expect(job.ok).toBe(true);
    // before STOP the guards allow a commit
    expect(guardCommand('git commit -m x', { stop: missionOwnerStopFor(c.projectRoot, [c.sessionKey]) }).allowed).toBe(true);
    expect(await gateDenies(c, 'Bash', { command: 'git push origin main' })).toBe(false);
    // STOP races fresh starts
    const racers = ['r1', 'r2', 'r3', 'r4'];
    const [stopRes, ...raced] = await Promise.all([say(c, 'stop'), ...racers.map((id) => start(c, id))]);
    const out = ctxOf(stopRes);
    // workers: every running worker is named for the host stop tool
    expect(out).toContain('TaskStop');
    for (const id of ['fg1', 'bg1']) expect(out).toContain(id);
    // background job still alive is named (UKit cannot kill it)
    expect(out).toContain('job shell1');
    // scheduler: a new start after STOP is refused
    expect((await start(c, 'late')).ownerStop).toBe(true);
    expect(await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'shell2', command: 'yarn build' })).toMatchObject({ skipped: 'goal-stopped' });
    // race: each racer was either refused by STOP or admitted before it and then stop-requested; none runs unstopped
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    raced.forEach((r, i) => {
      const d = g.dispatches.find((x) => x.toolUseId === racers[i]);
      // A racer refused before it reached the journal (e.g. the mission lock timed out under load) left no record
      // and never ran: it must not report itself as admitted.
      if (!d) { expect(r.ok, JSON.stringify(r)).not.toBe(true); return; }
      if (r.ownerStop) expect(d.status).not.toBe('running');
      else expect(d.status === 'running' ? d.stopRequested : true).toBe(true);
    });
    expect(g.dispatches.filter((d) => d.status === 'running').every((d) => d.stopRequested)).toBe(true);
    // package/release guards: commit, push, tag and publish refused (CLI guard path and the hook gate)
    const stop = missionOwnerStopFor(c.projectRoot, [c.sessionKey]);
    expect(Boolean(stop)).toBe(true);
    for (const cmd of ['git commit -m x', 'git push origin main', 'git tag v1.0.0', 'npm publish --tag latest']) {
      expect(guardCommand(cmd, { stop })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    }
    expect(await gateDenies(c, 'Bash', { command: 'npm publish' })).toBe(true);
  });
});
