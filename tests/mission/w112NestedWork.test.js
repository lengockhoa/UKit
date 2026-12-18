// @test-size medium
// V5-02 #340: worker, background test and reviewer assignments of ONE task, exercised through the hook/runtime boundary.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus, recordGoalWork } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const hook = (c, p) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...p } });

describe('worker + background test + reviewer under one goal', () => {
  // V5-02 #340
  it('all three assignments attach to the same goal and keep distinct owners and kinds', async () => {
    const c = await setup();
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: 'Add a CSV export to the reports page and verify it.' });
    // worker
    await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'w1', tool_input: { description: 'Implement the CSV export', subagent_type: 'general' } });
    // background test (shell job)
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'yarn vitest run csv', run_in_background: true }, tool_response: { backgroundTaskId: 'bgt1' } });
    // reviewer (Sol final review) recorded as goal work
    const rw = await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'final', outcome: 'DAT', ref: 'sol-final-1' } });
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(rw.goalId).toBe(g.goalId);
    expect(g.dispatches[0]).toMatchObject({ toolUseId: 'w1', goalId: g.goalId });
    expect(g.jobs[0]).toMatchObject({ taskId: 'bgt1', kind: 'bash', goalId: g.goalId });
    expect(g.work[0]).toMatchObject({ kind: 'sol', stage: 'final', goalId: g.goalId });
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.activate')).toHaveLength(1);
    // the background test is also a plan job the closure gate can wait on; the worker dispatch is not a plan job (foreground)
    const started = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.start').map((e) => e.data.jobId);
    expect(started).toContain('bash-bgt1');
    expect(started).not.toContain('dispatch-w1');
  });
  // V5-02 #340
  it('the reviewer record without a goal attaches to nothing', async () => {
    const c = await setup();
    const rw = await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'final', ref: 'x' } });
    expect(rw.skipped).toBeTruthy();
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.work')).toHaveLength(0);
  });
});
