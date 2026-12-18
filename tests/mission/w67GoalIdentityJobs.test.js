// @test-size small
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...payload } });
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const bg = (c, id, taskId) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId } });
const notify = (c, taskId, status) => prompt(c, `<task-notification> <task-id>${taskId}</task-id> <status>${status}</status> <summary>x</summary> </task-notification>`);
const status = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);
const start = async () => {
  const c = await setup();
  await prompt(c, 'Run the full test suite and fix failures.');
  await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'x', subagent_type: 'g' } });
  return c;
};

describe('canonical goal identity across background jobs and integration (V5-15)', () => {
  // V5-15 #8
  it('the goal id is unchanged when background jobs start and end, and every job carries that goal id', async () => {
    const c = await start();
    const goalId = status(c).goalId;
    expect(goalId).toBeTruthy();
    await bg(c, 'tb1', 'bqA');
    await bg(c, 'tb2', 'bqB');
    expect(status(c).goalId).toBe(goalId);
    expect(status(c).jobs.map((j) => j.goalId)).toEqual([goalId, goalId]);
    await notify(c, 'bqA', 'completed');
    await notify(c, 'bqB', 'failed');
    const after = status(c);
    expect(after.goalId).toBe(goalId);
    expect(after.jobs.every((j) => j.goalId === goalId)).toBe(true);
    expect(after.jobs.map((j) => j.status).sort()).toEqual(['completed', 'failed']);
  });

  // V5-15 #8
  it('a later unrelated prompt does not mint a new goal while the first has background work', async () => {
    const c = await start();
    const goalId = status(c).goalId;
    await bg(c, 'tb1', 'bqC');
    await prompt(c, 'Also check that the failing test names are listed.');
    expect(status(c).goalId).toBe(goalId);
    expect(status(c).jobs[0].goalId).toBe(goalId);
  });

  // V5-15 #8
  it('integration evidence issued for another task is rejected, so identity is not blurred at integration', async () => {
    const c = await setup();
    const g = await loadGraph(c);
    const r1 = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Add the export button.' });
    const rq1 = g.addRequirement({ promptId: r1.prompt.promptId, text: 'Add the export button.' });
    const t1 = g.addTask({ reqIds: [rq1.id], title: 'export', paths: ['src/a.js'] });
    const t2 = g.addTask({ reqIds: [rq1.id], title: 'import', paths: ['src/b.js'] });
    const ac1 = g.addAc({ taskId: t1.id, reqId: rq1.id });
    expect(g.recordEvidence(ac1.id, { kind: 'test', ref: 'vitest#x', taskId: t2.id })).toBe(false);
    expect(g.lastRejection).toBe('foreign-task');
    expect(g.recordEvidence(ac1.id, { kind: 'test', ref: 'vitest#x', missionId: 'other-mission' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-mission');
    expect(g.recordEvidence(ac1.id, { kind: 'test', ref: 'vitest#x', taskId: t1.id, jobId: 'bash-bqA' })).toBe(true);
    await persistGraph(g, c);
    const back = await loadGraph(c);
    expect(back.state.acs[ac1.id].evidence[0]).toMatchObject({ taskId: t1.id, jobId: 'bash-bqA', missionId: c.missionId });
  });
});
