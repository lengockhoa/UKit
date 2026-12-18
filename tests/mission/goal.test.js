// V5-02: one main-task Goal activated at the first agent dispatch; dispatches/jobs/notifications advance it.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const NONE = { code: 0, stdout: '', stderr: '' };
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...payload } });
const prompt = (c, text, extra = {}) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text, ...extra });
const pre = (c, id, input = {}, tool = 'Agent') => hook(c, { hook_event_name: 'PreToolUse', tool_name: tool, tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', ...input } });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const notify = (c, id, status) => prompt(c, `<task-notification><tool-use-id>${id}</tool-use-id><status>${status}</status></task-notification>`);

describe('mission goal at first dispatch', () => {
  it('first dispatch activates exactly one goal bound to the user prompt', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    expect(await pre(c, 'toolu_1', { model: 'sonnet' })).toEqual(NONE);
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.goalId).toMatch(/^G-/);
    expect(g.promptId).toBe('P-1');
    expect(g.dispatches).toHaveLength(1);
    expect(g.dispatches[0]).toMatchObject({ toolUseId: 'toolu_1', subagentType: 'general', model: 'sonnet', background: false });
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
  });
  it('parallel dispatches reuse the same goal', async () => {
    const c = await setup();
    await prompt(c, 'Refactor the importer.');
    await Promise.all(['a', 'b', 'c'].map((id) => pre(c, `toolu_${id}`)));
    await pre(c, 'toolu_a'); // replayed hook: idempotent
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.dispatches).toHaveLength(3);
  });
  it('foreground PostToolUse ends the dispatch on the same goal', async () => {
    const c = await setup();
    await prompt(c, 'Fix the flaky test.');
    await pre(c, 'toolu_f');
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'toolu_f', tool_response: 'ok' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches[0].status).toBe('completed');
    expect(kinds(c, 'dispatch.end')).toHaveLength(1);
  });
  it('background dispatch starts a job that a task-notification ends', async () => {
    const c = await setup();
    await prompt(c, 'Run the long audit.');
    await pre(c, 'toolu_bg', { run_in_background: true });
    // The launch ack does not end a background dispatch.
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'toolu_bg', tool_response: 'launched' });
    let g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.openJobs).toHaveLength(1);
    expect(kinds(c, 'job.start')).toHaveLength(1);
    await notify(c, 'toolu_bg', 'completed');
    g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.openJobs).toHaveLength(0);
    expect(g.dispatches[0].status).toBe('completed');
    expect(kinds(c, 'job.end')[0].data.outcome).toBe('success');
    await notify(c, 'toolu_bg', 'completed'); // duplicate delivery
    expect(kinds(c, 'dispatch.end')).toHaveLength(1);
  });
  it('failed/killed notifications map to failure/cancelled', async () => {
    const c = await setup();
    await prompt(c, 'Run two audits.');
    await pre(c, 't1', { run_in_background: true });
    await pre(c, 't2', { run_in_background: true });
    await notify(c, 't1', 'failed');
    await notify(c, 't2', 'killed');
    expect(kinds(c, 'job.end').map((e) => e.data.outcome).sort()).toEqual(['cancelled', 'failure']);
  });
  it('standing owner STOP: dispatch is denied, recorded closed, no job starts, no crash', async () => {
    const c = await setup();
    await prompt(c, 'stop everything now', { ukit_owner_input: 'contains-stop' });
    expect(readPlan(c.projectRoot, c.missionId)).toBeNull();
    expect((await pre(c, 'toolu_s', { run_in_background: true })).stdout).toContain('Owner STOP is in effect');
    expect(kinds(c, 'job.start')).toHaveLength(0);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches).toHaveLength(1);
  });
  it('garbage payloads fail open', async () => {
    const c = await setup();
    expect(await runHook({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: 'x' } })).toEqual(NONE);
    expect(await runHook({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PostToolUse', tool_name: 'Task', tool_use_id: 5 } })).toEqual(NONE);
    expect(await runHook({ projectRoot: '/nonexistent/zzz', payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent' } })).toEqual(NONE);
    expect(await runHook({ payload: null })).toEqual(NONE);
  });
  it('non-dispatch tools do not activate a goal', async () => {
    const c = await setup();
    await pre(c, 'x', {}, 'Read');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
  });
});
