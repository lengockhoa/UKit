// @test-size small
// b28 lane E PILOT (Sol R-28bb7ace): two cases before mass production.
// (1) V5-11:304 mission ops through the real CLI (src/cli/commands/mission.js) + goal.mjs/restore.mjs: a new session sees the
// predecessor's open job in restore and reattaches to the ORIGINAL job id (duplicate start collapses; the end lands on the
// launching session's goal with endedBy). (2) V5-09:270 STOP fence through the REAL PreToolUse boundary
// (template_project/.claude/hooks/owner-stop-gate.mjs) after a real owner STOP captured via the CLI, asserting the deny
// outcome + the stated side effect (checkpoint + running dispatch/job diagnostic). 2 cases.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, events, missionOf, writeJson, WORK } from '../b25/_e-helpers.js';
import { runHook as gate, OWNER_STOP_REASON } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { missionOwnerStopFor } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { latestCheckpoint } from '../../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

// A project with a captured owner prompt and an active goal (the first dispatch activates it), driven only through the CLI.
async function withGoal() {
  const root = mkRoot();
  const cli = cliAs(root, 's1');
  expect((await cli('capture', WORK)).out).toContain('prompt captured');
  expect((await cli('dispatch', 'start', 'd0', 'implement the export feature')).code).toBe(0);
  expect((await cli('plan', 'set', writeJson(root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }))).code).toBe(0);
  return { root, cli, mid: missionOf(root) };
}
const preToolUse = (session) => ({ hook_event_name: 'PreToolUse', session_id: session, tool_name: 'Bash', tool_input: { command: 'echo hi' } });

describe('b28 E pilot', () => {
  it('[e-11-304-pilot] restore shows the predecessor goal open job to a new session and the original job id is followed: a duplicate start collapses and the end lands on the launching session goal with endedBy', async () => {
    const c = await withGoal();
    expect((await c.cli('job', 'start', 'bg1', 'sleep', '60')).out).toContain('job bg1 started');
    const s1Goal = goalStatus(c.root, c.mid, 's1');
    // a NEW session restores: the predecessor goal and its open job are listed
    const s2 = cliAs(c.root, 's2');
    const r = await s2('restore');
    expect(r.out).toContain('[from a previous session]');
    expect(r.out).toContain('- open job bg1');
    // reattach: s2 activates its own goal, then starts the SAME host task id -> collapsed to the original job record
    expect((await s2('dispatch', 'start', 'd2', 'continue the work')).code).toBe(0);
    expect((await s2('job', 'start', 'bg1', 'sleep', '60')).out).toContain('job bg1 already open');
    expect(events(c.root, 'goal.job').filter((e) => e.data.taskId === 'bg1')).toHaveLength(1);
    // the host delivers the end to s2; it must land on the LAUNCHING session's goal, not be dropped
    expect((await s2('job', 'end', 'bg1', 'completed')).out).toContain('job bg1 completed');
    const ends = events(c.root, 'goal.job.end').filter((e) => e.data.taskId === 'bg1');
    expect(ends).toHaveLength(1);
    expect(ends[0].data).toMatchObject({ goalId: s1Goal.goalId, taskId: 'bg1', status: 'completed', endedBy: 's2' });
    expect(goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === 'bg1').status).toBe('completed');
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'bash-bg1')).toMatchObject({ status: 'success', owner: s1Goal.goalId });
    // s2's own goal is unaffected by the reattached end
    expect(goalStatus(c.root, c.mid, 's2').jobs.find((j) => j.taskId === 'bg1')).toBeUndefined();
  });

  it('[e-09-270-pilot] a real owner STOP captured via the CLI stops the goal, saves a checkpoint, names the running dispatch and background job, and the real PreToolUse gate denies new starts task-scoped', async () => {
    const c = await withGoal();
    expect((await c.cli('job', 'start', 'bg1', 'sleep', '60')).out).toContain('job bg1 started');
    // the owner's own STOP through the normal capture entry point
    const stop = await c.cli('capture', 'stop');
    expect(stop.out).toContain('[owner STOP] state saved');
    expect(stop.out).toContain('no new work starts until the owner explicitly resumes');
    expect(stop.out).toMatch(/Still running and owned by this task.*d0/);
    expect(stop.out).toMatch(/Background shells still running.*job bg1/);
    // journal side effects: goal.stop + trusted owner-stop checkpoint; the journal STOP is what the gate reads
    expect(events(c.root, 'goal.stop')).toHaveLength(1);
    expect(latestCheckpoint(c.root, c.mid)).toMatchObject({ trigger: 'owner-stop' });
    expect(missionOwnerStopFor(c.root, ['s1'])).toBe(true);
    // the REAL PreToolUse boundary denies a new start for the owning session
    const deny = await gate({ projectRoot: c.root, env: {}, payload: preToolUse('s1') });
    expect(deny.code).toBe(0);
    const parsed = JSON.parse(deny.stdout);
    expect(parsed.hookSpecificOutput).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: OWNER_STOP_REASON });
    expect(deny.stderr).toContain(`BLOCKED: ${OWNER_STOP_REASON}`);
    // in the chain runner the same refusal is exit 2
    expect((await gate({ projectRoot: c.root, env: { UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: preToolUse('s1') })).code).toBe(2);
    // a Stop-family event is never refused here, and the fence is task-scoped: a session outside the task starts freely
    const nonPre = await gate({ projectRoot: c.root, env: {}, payload: { hook_event_name: 'Stop', session_id: 's1' } });
    expect(nonPre.code).toBe(0);
    expect(nonPre.stdout).toBe('');
    const outsider = await gate({ projectRoot: c.root, env: {}, payload: preToolUse('other-session') });
    expect(outsider.code).toBe(0);
    expect(outsider.stdout).toBe('');
    expect((await gate({ projectRoot: c.root, env: {}, payload: preToolUse('s1') })).stdout).toContain('deny');
  });
});
