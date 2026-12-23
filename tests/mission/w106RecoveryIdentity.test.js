// @test-size medium
// Wave 10 (N=6) V5-08: task identity, pending operations, evidence and a real native process survive session changes
// without duplicate effects; decisions bind to task/requirement/candidate; handoff status classes drive inbox/archive.
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus, jobStart, jobLiveness, reconcileJobs, stopGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { processIdentity } from '../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';
import { setPlan, setCandidate, intendMutation, confirmMutation, readPlan, nextStep, recordDecision } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { classifyTaskStatus } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

afterEach(cleanRoots);
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true } });
const OBJ = 'Add the export button to the report page.';

describe('w106 V5-08 recovery across session changes', () => {
  // V5-08 #2
  it('a new session recovers task identity, the pending operation and the evidence, and a replayed effect is refused', async () => {
    const c = await setup('s1');
    await say(c, OBJ);
    await setPlan({ ...A(c), objective: 'ship export', milestones: [{ id: 'M1', title: 'ship' }] });
    await intendMutation({ ...A(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' });
    const restored = (await renderRestore({ ...A(c), sessionKey: 's2' })).text;
    expect(restored).toContain(`objective P-1: ${OBJ}`);
    expect(restored).toContain('ACTIVE TASK T-1');
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'pub' }] });
    // the unreconciled intent is never replayed from the new session, a receipt settles it exactly once
    expect(await intendMutation({ ...A(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0', sessionKey: 's2' })).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    expect(await confirmMutation({ ...A(c), id: 'pub', outcome: 'success', ref: 'npm view ok' })).toMatchObject({ ok: true });
    expect(await confirmMutation({ ...A(c), id: 'pub', outcome: 'success', ref: 'npm view ok' })).toMatchObject({ ok: true, duplicate: true });
    expect(await intendMutation({ ...A(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' })).toMatchObject({ ok: false, reason: 'already-done' });
  });

  // V5-08 #262
  it('an owner STOP while a real native test process runs names it alive, and its exit is settled as killed without a relaunch', async () => {
    const c = await setup('s1');
    await say(c, 'Run the full test suite and fix failures.');
    await agent(c, 'toolu_a');
    const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] });
    try {
      const id = processIdentity(child.pid);
      if (id.status !== 'verified') return; // platforms without a process probe cannot observe liveness
      expect(await jobStart({ ...A(c), sessionKey: 's1', engine: 'codex', taskId: 'native1', command: 'yarn test', pid: child.pid })).toMatchObject({ ok: true, jobStarted: true });
      const s = await stopGoal({ ...A(c), sessionKey: 's1' });
      expect(s.jobs).toEqual([{ taskId: 'native1', pid: child.pid, liveness: 'alive' }]);
      expect(jobLiveness({ ...A(c), sessionKey: 's1' })[0]).toMatchObject({ stillAlive: true, stopRequested: true });
      // the same host task started again after the STOP is not a second job
      expect(await jobStart({ ...A(c), sessionKey: 's1', engine: 'codex', taskId: 'native1', command: 'yarn test', pid: child.pid })).toMatchObject({ ok: true });
      expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs).toHaveLength(1);
      const closed = new Promise((res) => child.once('exit', res));
      child.kill();
      await closed;
      const rows = await reconcileJobs({ ...A(c), sessionKey: 's1' });
      expect(rows).toEqual([expect.objectContaining({ taskId: 'native1', settled: true })]);
      expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs[0].status).toBe('failed');
    } finally { child.kill(); }
  });

  // V5-08 #372
  it('reconnecting under a new session after STOP restores the stopped goal and launches nothing new', async () => {
    const c = await setup('s1');
    await say(c, OBJ);
    await agent(c, 'toolu_a');
    await stopGoal({ ...A(c), sessionKey: 's1' });
    const before = goalStatus(c.projectRoot, c.missionId, 's1').dispatches.length;
    const text = (await renderRestore({ ...A(c), sessionKey: 's2' })).text;
    expect(text).toContain('[from a previous session]');
    expect(text).toContain('[STOPPED]');
    expect(text).toMatch(/toolu_a \[running, background\].*stop requested/);
    expect(goalStatus(c.projectRoot, c.missionId, 's1').dispatches).toHaveLength(before);
    expect(goalStatus(c.projectRoot, c.missionId, 's2')).toBeNull();
  });
});

describe('w106 V5-08 decisions bound to current task requirement and candidate', () => {
  // V5-08 #215
  it('a decision names its task, requirement and candidate and is marked stale once the candidate changes', async () => {
    const c = await setup('s1');
    await setPlan({ ...A(c), objective: 'upgrade with unfinished work', milestones: [{ id: 'M1', title: 'upgrade' }] });
    await setCandidate({ ...A(c), id: 'cand-aaaa1111', version: '1.0.0' });
    await recordDecision({ ...A(c), id: 'D1', decision: 'keep unfinished jobs through the update', taskId: 'T-1', reqId: 'R-1', scope: 'update' });
    let d = readPlan(c.projectRoot, c.missionId).decisions.find((x) => x.id === 'D1');
    expect(d).toMatchObject({ taskId: 'T-1', reqId: 'R-1', candidate: 'cand-aaaa1111', stale: false });
    await setCandidate({ ...A(c), id: 'cand-bbbb2222', version: '1.0.1' });
    d = readPlan(c.projectRoot, c.missionId).decisions.find((x) => x.id === 'D1');
    expect(d.stale).toBe(true);
    expect(d.candidate).toBe('cand-aaaa1111');
  });

  // V5-08 #220
  it('revising a decision keeps its requirement, task and scope references', async () => {
    const c = await setup('s1');
    await setPlan({ ...A(c), objective: 'x', milestones: [{ id: 'M1', title: 'm' }] });
    await recordDecision({ ...A(c), id: 'D2', decision: 'migrate in place', taskId: 'T-4', reqId: 'R-9', scope: 'state migration' });
    await recordDecision({ ...A(c), id: 'D2', decision: 'migrate with a backup first' });
    const d = readPlan(c.projectRoot, c.missionId).decisions.find((x) => x.id === 'D2');
    expect(d).toMatchObject({ decision: 'migrate with a backup first', taskId: 'T-4', reqId: 'R-9', scope: 'state migration', revisedFrom: 'migrate in place' });
  });
});

describe('w106 V5-08 handoff inbox and archive policy follows actual task status', () => {
  // V5-08 #186 #46
  it('status values map to delivered, history, blocked, planning and dispatchable classes', () => {
    expect(classifyTaskStatus('done', 'TASK-1')).toBe('delivered');
    expect(classifyTaskStatus('archived', 'TASK-2')).toBe('history');
    expect(classifyTaskStatus('blocked', 'TASK-3')).toBe('blocked');
    expect(classifyTaskStatus('needs_breakdown', 'TASK-4')).toBe('needs-planning');
    expect(classifyTaskStatus('cancelled', 'TASK-5')).toBe('unresolved');
    expect(classifyTaskStatus('cancelled_superseded', 'TASK-6')).toBe('cancelled-grounded');
    expect(classifyTaskStatus('ready', 'TASK-7')).toBe('dispatchable');
  });
});
