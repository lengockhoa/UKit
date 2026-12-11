// @test-size medium
// V5-02 #45: the master identity and requirement map (V5-01 graph) is carried into dispatch scheduling.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { dispatchStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';

afterEach(cleanRoots);
const MASTER = ['Build the billing portal.', '1. Add an invoice list screen to the portal.', '2. Add a CSV export for invoices.', '3. Write the refund API endpoint.'].join('\n');
const hook = (c, p) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...p } });
const spawn = (c, id, what, extra = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: what, subagent_type: 'general', ...extra } });
const taskOf = async (c, re) => Object.values((await loadGraph(c)).state.tasks).find((t) => re.test(t.title));

describe('master requirement map in scheduling', () => {
  // V5-02 #45
  it('each scheduled dispatch row names its master task, which resolves to the master requirement and prompt', async () => {
    const c = await setup();
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: MASTER });
    const csv = await taskOf(c, /CSV export/i);
    const api = await taskOf(c, /refund API/i);
    await spawn(c, 'u_csv', 'Implement the CSV export', { task_id: csv.id });
    await spawn(c, 'u_api', 'Implement the refund API endpoint', { task_id: api.id });
    const ev = scheduleEvidence(c);
    const rows = Object.fromEntries(ev.dispatchRows.map((r) => [r.toolUseId, r]));
    expect(rows.u_csv).toMatchObject({ taskId: csv.id, taskRevision: 1 });
    expect(rows.u_api).toMatchObject({ taskId: api.id, taskRevision: 1 });
    const g = await loadGraph(c);
    const reqOf = (row) => g.state.reqs[g.state.tasks[row.taskId].reqIds[0]];
    expect(reqOf(rows.u_csv).text).toMatch(/CSV export/);
    expect(reqOf(rows.u_api).text).toMatch(/refund API/);
    expect(reqOf(rows.u_csv).promptId).toBe(reqOf(rows.u_api).promptId);
  });
  // V5-02 #45
  it('a dispatch recorded without any task binding reports null instead of inventing one', async () => {
    const c = await setup();
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'u_x' });
    const row = scheduleEvidence(c).dispatchRows.find((r) => r.toolUseId === 'u_x');
    expect(row.taskId).toBeNull();
  });
});
