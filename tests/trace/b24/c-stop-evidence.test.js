// @test-size small
// b24 lane C: owner STOP evidence and recovery on the real capture hook, goal/job runtime and plan fold in a temp project.
// 4 cases (258 has two: evidence kinds, and exact-task scoping across two missions): a log/plan entry/prediction is not a verified owner STOP (V5-09:258); STOP between real process exit and the
// completion callback (V5-09:282); STOP preserves in-flight operation state and eligibility through recovery (V5-03/17:451).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { runHook as gate } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { setPlan, setNext, updateMilestone, readPlan, nextStep, startJob, endJob, intendMutation, confirmMutation, guardCommand, missionOwnerStopFor } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, jobStart, jobEnd, goalStatus, jobLiveness } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { readEvents, ensureMission, readActive, writeJsonAtomicFile } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const say = (c, prompt, extra = {}) => captureStep({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey, prompt, ...extra } });
const gateDenies = async (c, tool_name, tool_input = {}) => String((await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name, tool_input } }))?.stdout || '').includes('deny');
const stopped = (c) => missionOwnerStopFor(c.projectRoot, [c.sessionKey]);

describe('owner STOP evidence', () => {
  it('[b24C-258] a log entry, plan entry or prediction is not a verified owner STOP; only the owner prompt is, and it is then enforced', async () => {
    const c = await setup('A');
    await say(c, 'implement the export feature in src/export.js and publish it');
    // log entry: worklog text, a system-origin journal record and a system-origin hook prompt that all say STOP
    fs.mkdirSync(path.join(c.projectRoot, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, 'docs', 'WORKLOG.md'), '- 2026-12-16 owner STOP requested, all work halted\n');
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'owner STOP', origin: 'system', ownerStop: false });
    await say(c, 'stop', { ukit_prompt_origin: 'system' });
    // plan entries: a plan/milestone/next-action that mentions an owner STOP
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'export + publish', milestones: [{ id: 'M1', title: 'owner STOP then wait' }] });
    await setNext({ projectRoot: c.projectRoot, missionId: c.missionId, action: 'owner STOP in effect: hold everything' });
    await updateMilestone({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'M1', status: 'in_progress', note: 'owner stop requested' });
    // prediction: a real owner prompt that forecasts a stop but is a work order, not a STOP
    await say(c, 'I expect I will say stop soon if the tests fail, so keep going and add the date filter to the export.');
    expect(stopped(c)).toBe(false);
    expect(readPlan(c.projectRoot, c.missionId).ownerStop).toBeFalsy();
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).not.toBe('stopped');
    expect(guardCommand('npm publish', { stop: stopped(c) }).allowed).toBe(true);
    expect(await gateDenies(c, 'Agent')).toBe(false);
    expect((await startJob({ projectRoot: c.projectRoot, missionId: c.missionId, jobId: 'j1', kind: 'test' })).ok).toBe(true);
    // the owner's own STOP is the verified one: same effects now hold
    await say(c, 'stop');
    expect(stopped(c)).toBe(true);
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped');
    expect(guardCommand('npm publish', { stop: stopped(c) })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect(await gateDenies(c, 'Agent')).toBe(true);
    expect((await startJob({ projectRoot: c.projectRoot, missionId: c.missionId, jobId: 'j2', kind: 'test' })).reason).toBe('owner-stop');
  });
});

describe('owner STOP applies to the exact task', () => {
  it('[b24C-258] an owner STOP in mission B (named by A-side logs, plan and next action) leaves mission A running while B is stopped; A own STOP then stops A', async () => {
    const c = await setup('A');
    // fork: clear the active mission so session B opens its own mission in the same project
    const act = readActive(c.projectRoot); act.activeMissionId = null; writeJsonAtomicFile(path.join(c.projectRoot, '.ukit', 'storage', 'mission', 'active.json'), act);
    const B = ensureMission({ projectRoot: c.projectRoot, sessionKey: 'B' });
    const b = { projectRoot: c.projectRoot, missionId: B.missionId, sessionKey: 'B' };
    expect(B.missionId).not.toBe(c.missionId);
    await say(c, 'implement the export feature in src/export.js and publish it');
    await say(b, 'implement the import feature in src/import.js and publish it');
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'export', milestones: [{ id: 'M1', title: 'export' }] });
    // A-side evidence naming B's STOP: worklog, plan next action
    fs.mkdirSync(path.join(c.projectRoot, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, 'docs', 'WORKLOG.md'), '- owner STOP on mission B and everything else\n');
    await setNext({ projectRoot: c.projectRoot, missionId: c.missionId, action: 'owner STOP issued for the other task' });
    await say(b, 'stop');
    const stoppedB = () => missionOwnerStopFor(c.projectRoot, ['B']);
    expect(stoppedB()).toBe(true);
    expect(await gateDenies(b, 'Agent')).toBe(true);
    // A is untouched
    expect(stopped(c)).toBe(false);
    expect(readPlan(c.projectRoot, c.missionId).ownerStop).toBeFalsy();
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).not.toBe('stopped');
    expect(await gateDenies(c, 'Agent')).toBe(false);
    expect((await startJob({ projectRoot: c.projectRoot, missionId: c.missionId, jobId: 'jA', kind: 'test' })).ok).toBe(true);
    expect((await intendMutation({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'pubA', action: 'npm publish' })).ok).toBe(true);
    expect(guardCommand('npm publish', { stop: stopped(c) }).allowed).toBe(true);
    // B itself is stopped for the same operations
    expect((await startJob({ ...b, jobId: 'jB', kind: 'test' })).reason).toBe('owner-stop');
    expect(guardCommand('npm publish', { stop: stoppedB() })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    // A own STOP stops A
    await say(c, 'stop');
    expect(stopped(c)).toBe(true);
    expect(await gateDenies(c, 'Agent')).toBe(true);
  });
});

const planEnds = (c, jobId) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.end' && e.data.jobId === jobId);

describe('owner STOP racing a worker process', () => {
  it('[b24C-282] STOP between the real process exit and its completion callback leaves one cancelled-not-success terminal and a no-op replay', async () => {
    const c = await setup('A');
    await say(c, 'run the full test suite and fix the failures in src/export.js');
    expect((await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'w1', description: 'work w1' })).ok).toBe(true);
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 30000)'], { stdio: 'ignore' });
    try {
      const started = await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'race1', command: 'yarn test', pid: child.pid });
      expect(started).toMatchObject({ ok: true, jobStarted: true });
      // the real process exits; its completion callback has not been delivered yet
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGKILL');
      await exited;
      const live = jobLiveness({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey }).find((j) => j.taskId === 'race1');
      expect(live.status).toBe('running'); // the callback has not arrived, so the job is still recorded as running
      expect(['dead', 'unknown']).toContain(live.liveness); // 'unknown' only where the host cannot read process identity
      // owner STOP lands in the window between exit and callback
      expect(await say(c, 'stop')).toContain('[owner STOP]');
      expect(stopped(c)).toBe(true);
      // the late callback reports success: STOP wins, the job never ends as a success
      await jobEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'race1', status: 'completed' });
      const ends = planEnds(c, 'bash-race1');
      expect(ends).toHaveLength(1);
      expect(ends[0].data.outcome).toBe('cancelled');
      expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs.find((j) => j.taskId === 'race1').status).not.toBe('running');
      // replaying the callback (and a failure variant) is a no-op: still exactly one terminal
      expect(await jobEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'race1', status: 'completed' })).toMatchObject({ ok: true, duplicate: true });
      await jobEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'race1', status: 'failed' });
      expect(planEnds(c, 'bash-race1')).toHaveLength(1);
      // and nothing new may start under the standing STOP
      expect(await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'race2', command: 'yarn build' })).toMatchObject({ skipped: 'goal-stopped' });
    } finally { child.kill('SIGKILL'); }
  });
});

describe('owner STOP preserves operation state through recovery', () => {
  it('[b24C-451] an in-flight intent, running job and milestone state survive STOP and a fresh restore; the receipt reconciles without replay and resume restores eligibility', async () => {
    const c = await setup('A');
    const A = { projectRoot: c.projectRoot, missionId: c.missionId };
    await say(c, 'implement the export feature in src/export.js and publish to npm');
    await setPlan({ ...A, objective: 'export + publish', milestones: [{ id: 'M1', title: 'implement export' }, { id: 'M2', title: 'ship it' }] });
    await updateMilestone({ ...A, id: 'M1', status: 'done', note: 'implemented' });
    expect((await intendMutation({ ...A, id: 'pub', action: 'npm publish', target: '@x/y' })).ok).toBe(true);
    expect((await startJob({ ...A, jobId: 'verify', kind: 'test', blocks: 'M2' })).ok).toBe(true);
    await say(c, 'stop');
    // recovery reads only disk state: the STOP, the unreconciled intent, the running job and the done milestone are all kept
    const restored = (await renderRestore({ ...A, sessionKey: c.sessionKey, git: {} })).text;
    expect(restored).toMatch(/owner STOP/);
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.ownerStop).toBeTruthy();
    expect(st.milestones[0].status).toBe('done');
    expect(st.mutations.find((m) => m.id === 'pub').status).toBe('unknown');
    expect(st.jobs.find((j) => j.jobId === 'verify').status).toBe('running');
    // the in-flight operation is reconciled by its receipt, never replayed: no second intent, and no new work starts
    expect((await confirmMutation({ ...A, id: 'pub', outcome: 'success', ref: 'npm view 1.0.0' })).ok).toBe(true);
    expect((await intendMutation({ ...A, id: 'pub2', action: 'npm publish' })).reason).toBe('owner-stop');
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'mutation.intent').map((e) => e.data.id)).toEqual(['pub']);
    expect(readPlan(c.projectRoot, c.missionId).mutations.find((m) => m.id === 'pub').status).not.toBe('unknown');
    // explicit resume: eligibility returns on the same plan; the done milestone stays done and the reconciled intent stays reconciled
    await endJob({ ...A, jobId: 'verify', outcome: 'cancelled', ref: 'stopped' });
    await say(c, 'tiếp tục implement the export feature');
    expect(stopped(c)).toBe(false);
    const after = readPlan(c.projectRoot, c.missionId);
    expect(after.milestones[0].status).toBe('done');
    expect(nextStep(after)).toMatchObject({ kind: 'milestone', milestone: 'M2' });
    expect((await startJob({ ...A, jobId: 'verify2', kind: 'test' })).ok).toBe(true);
  });
});
