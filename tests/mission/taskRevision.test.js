// V5-01 (086/088/309/310/314): task prompt revision, idempotent steering, stale-dispatch detection (hook + Codex CLI path).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus, staleDispatches } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { taskRevision, mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';

afterEach(cleanRoots);
const BASE = 'Add a CSV export to the reports page.';
const STEER = 'Update the CSV export on the reports page to use semicolons.';
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...payload } });
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const codex = (c, text) => captureStep({ projectRoot: c.projectRoot, payload: { prompt: text, session_id: c.sessionKey, ukit_harness: 'codex' } });
const pre = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general' } });
const revisions = async (c) => Object.values((await loadGraph(c)).state.tasks).map((t) => [t.id, taskRevision(t)]);
const reviseEvents = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'task.revise');

async function steerSetup(send) {
  const c = await setup();
  await send(c, BASE);
  return c;
}

describe.each([['hook', prompt], ['codex cli', codex]])('task revision via %s path', (_n, send) => {
  it('original task starts at revision 1 and a refining prompt bumps it once', async () => {
    const c = await steerSetup(send);
    expect((await revisions(c)).every(([, r]) => r === 1)).toBe(true);
    await send(c, STEER);
    const g = await loadGraph(c);
    const t1 = g.state.tasks['T-1'];
    expect(taskRevision(t1)).toBe(2);
    expect(t1.title).toBe(BASE.replace(/\.$/, '')); // content identity unchanged
    expect(t1.reqIds).toEqual(['R-1']);
  });
  it('the exact same steering again is idempotent: no second bump, no duplicate event', async () => {
    const c = await steerSetup(send);
    await send(c, STEER);
    const before = reviseEvents(c).length;
    const reqsBefore = Object.keys((await loadGraph(c)).state.reqs).length;
    await send(c, STEER);
    expect(reviseEvents(c)).toHaveLength(before);
    expect(taskRevision((await loadGraph(c)).state.tasks['T-1'])).toBe(2);
    expect(Object.keys((await loadGraph(c)).state.reqs)).toHaveLength(reqsBefore);
  });
  it('the same defect text after verification reopens the work (not deduped)', async () => {
    const c = await steerSetup(send);
    const DEFECT = 'The CSV export on the reports page is broken, it crashes when clicked.';
    await send(c, DEFECT);
    await mutateGraph(c, (gr) => { for (const id of Object.keys(gr.state.acs)) gr.recordEvidence(id, { kind: 'test', ref: 'r1', missionId: c.missionId }); return true; });
    const before = await loadGraph(c);
    expect(Object.values(before.state.tasks).every((t) => t.status === 'verified')).toBe(true);
    const reqsBefore = Object.keys(before.state.reqs).length;
    await send(c, DEFECT);
    const after = await loadGraph(c);
    expect(Object.keys(after.state.reqs).length).toBeGreaterThan(reqsBefore);
    expect(Object.values(after.state.tasks).some((t) => !['verified', 'done', 'cancelled'].includes(t.status))).toBe(true);
    // Repeating it while the reopened work is still open is a no-op again.
    const reqsReopened = Object.keys(after.state.reqs).length;
    const tasksReopened = Object.keys(after.state.tasks).length;
    await send(c, DEFECT);
    await send(c, DEFECT);
    const again = await loadGraph(c);
    expect(Object.keys(again.state.reqs)).toHaveLength(reqsReopened);
    expect(Object.keys(again.state.tasks)).toHaveLength(tasksReopened);
  });
});

describe('task revision details', () => {
  it('a plain unrelated prompt does not bump existing tasks', async () => {
    const c = await steerSetup(prompt);
    await prompt(c, 'Write a changelog entry for the billing module.');
    expect(taskRevision((await loadGraph(c)).state.tasks['T-1'])).toBe(1);
  });
  it('different steering text bumps again (monotonic)', async () => {
    const c = await steerSetup(prompt);
    await prompt(c, STEER);
    await prompt(c, 'Adjust the CSV export on the reports page to quote every field.');
    expect(taskRevision((await loadGraph(c)).state.tasks['T-1'])).toBeGreaterThanOrEqual(2);
    const r = reviseEvents(c).length;
    expect(r).toBeGreaterThanOrEqual(1);
  });
});

describe('stale dispatch detection', () => {
  it('dispatch records the task revision; steering afterwards makes it stale', async () => {
    const c = await steerSetup(prompt);
    await pre(c, 'toolu_a');
    let d = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches[0];
    expect(d).toMatchObject({ taskId: 'T-1', taskRevision: 1 });
    expect(staleDispatches(await loadGraph(c), [d])).toEqual([]);
    await prompt(c, STEER);
    d = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches[0];
    expect(staleDispatches(await loadGraph(c), [d])).toEqual([{ toolUseId: 'toolu_a', taskId: 'T-1', launchedRevision: 1, currentRevision: 2 }]);
    await pre(c, 'toolu_b'); // launched under the new revision: not stale
    const all = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches;
    expect(staleDispatches(await loadGraph(c), all).map((x) => x.toolUseId)).toEqual(['toolu_a']);
  });
  it('ended dispatches and unbound dispatches are never reported', async () => {
    const g = { state: { tasks: { 'T-1': { id: 'T-1', revision: 3 } } } };
    expect(staleDispatches(g, [
      { toolUseId: 'x', status: 'completed', taskId: 'T-1', taskRevision: 1 },
      { toolUseId: 'y', status: 'running' },
    ])).toEqual([]);
    expect(staleDispatches(null, null)).toEqual([]);
  });
  it('restore output flags the stale worker', async () => {
    const c = await steerSetup(prompt);
    await pre(c, 'toolu_a');
    await prompt(c, STEER);
    const { text: out } = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(out).toMatch(/STALE dispatch toolu_a: launched under T-1 r1, task now r2/);
  });
});
