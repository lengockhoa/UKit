// @test-size medium
// V5-09 (wave 16, N=1): real controls stay effective with fewer false loops - the plan-lane Stop gate is bounded on
// unchanged conditions, re-arms on a real change, and STOP / unreconciled effects / blockers are never loop-broken away.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, A, planned, stopOnce, verdictOf, readPlan, MISSION_GATE_MAX_SAME } from './w161GateLoopHarness.js';
import { setCandidate, startJob, intendMutation, setPlanBlocker, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('unchanged conditions do not loop the host forever', () => {
  // V5-09 #228
  it('the same unresolved plan state blocks exactly MISSION_GATE_MAX_SAME times, then persists SUSPENDED instead of looping', async () => {
    const c = await planned();
    const seen = [];
    for (let i = 0; i < MISSION_GATE_MAX_SAME + 2; i += 1) seen.push(verdictOf(await stopOnce(c)));
    expect(seen).toEqual(['block', 'block', 'suspended', 'suspended']);
    expect(readPlan(c.projectRoot, c.missionId).suspended).toBeTruthy();
  });

  // review minor: the carried counter is bound to the suspend's own stamp
  it('a real plan event landing right after the suspend re-arms the gate (counter is not inherited)', async () => {
    const c = await planned();
    for (let i = 0; i < 3; i += 1) await stopOnce(c);
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.suspended.ts).toBe(st.updatedAt);
    await setPlanBlocker({ ...A(c), id: 'B-x', cause: 'late real event', prerequisite: 'none' });
    expect(readPlan(c.projectRoot, c.missionId).suspended).toBeFalsy();
    await updateMilestone({ ...A(c), id: 'M1', status: 'in_progress' });
    expect(verdictOf(await stopOnce(c))).not.toBe('suspended');
  });

  // V5-09 #228
  it('a candidate change is a real change: the exhausted gate re-arms and blocks again with the new state', async () => {
    const c = await planned();
    for (let i = 0; i < 3; i += 1) await stopOnce(c);
    expect(verdictOf(await stopOnce(c))).toBe('suspended');
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.1' });
    const out = await stopOnce(c);
    expect(verdictOf(out)).toBe('block');
    expect(out.reason).toMatch(/Start M1: impl/);
  });

  // V5-09 #228
  it('a requirement change (milestone progress) also re-arms the gate and the next step follows the new state', async () => {
    const c = await planned([{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }]);
    for (let i = 0; i < 3; i += 1) await stopOnce(c);
    expect(verdictOf(await stopOnce(c))).toBe('suspended');
    await updateMilestone({ ...A(c), id: 'M1', status: 'done' });
    const out = await stopOnce(c);
    expect(verdictOf(out)).toBe('block');
    expect(out.reason).toMatch(/Start M2: docs/);
  });

  // V5-09 #228
  it('a completed plan is never held: the gate returns null so a finished task stops without a false loop', async () => {
    const c = await planned();
    await updateMilestone({ ...A(c), id: 'M1', status: 'done' });
    expect(await stopOnce(c)).toBe(null);
  });
});

describe('real controls are never loop-broken away', () => {
  // V5-09 #228
  it('an owner STOP holds the plan with an advisory, never a block, and never consumes the continuation budget', async () => {
    const c = await planned();
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt: 'stop' } });
    for (let i = 0; i < 4; i += 1) {
      const out = await stopOnce(c);
      expect(out.decision).toBe('allow');
      expect(out.systemMessage).toMatch(/plan held by owner STOP/);
    }
  });

  // V5-09 #228
  it('a running job is a wait (waitingOn names it), not a block and not a suspension, however many Stops arrive', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'bg1', kind: 'verify', hostId: 'host-9', blocks: 'M1' });
    for (let i = 0; i < 5; i += 1) {
      const out = await stopOnce(c);
      expect(out.waitingOn).toBe('host-9');
      expect(out.decision).toBe('allow');
    }
    expect(readPlan(c.projectRoot, c.missionId).suspended).toBeFalsy();
  });

  // V5-09 #228
  it('a recorded blocker releases the Stop naming its cause and prerequisite instead of looping', async () => {
    const c = await planned();
    await setPlanBlocker({ ...A(c), id: 'B1', cause: 'registry credential missing', prerequisite: 'npm login' });
    const out = await stopOnce(c);
    expect(out.decision).toBe('allow');
    expect(out.systemMessage).toMatch(/plan BLOCKED: B1: registry credential missing \(needs npm login\)/);
  });

  // V5-09 #228
  it('an effect with an intent and no receipt keeps the exact reconcile step in front of the host, not a pass', async () => {
    const c = await planned();
    await intendMutation({ ...A(c), id: 'push1', action: 'git push', target: 'origin/main' });
    const out = await stopOnce(c);
    expect(verdictOf(out)).toBe('block');
    expect(out.reason).toMatch(/push1/);
    expect(out.reason).toMatch(/git push/);
  });
});
