// @test-size small
// b22 lane 6: steering evidence stays exact and reachable, and a second session can continue the owner's steering from it.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts, readPromptText } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';

afterEach(cleanRoots);
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER1 = 'Update the CSV export on the reports page to use semicolons.';
const STEER2 = 'Adjust the CSV export on the reports page to quote every field.';
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const hook = (c, sk, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: sk, ...payload } });
const restore = (c, sessionKey) => renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });
const raw = (c, id) => readPromptText(c.projectRoot, c.missionId, listPrompts(c.projectRoot, c.missionId).find((p) => p.promptId === id));

describe('original requirement and latest steering stay reachable', () => {
  // V5-09 443
  it('the exact original master and the latest steering are both reachable and new evidence binds to the latest revision', async () => {
    const c = await setup();
    await send(c, MASTER);
    await mutateGraph(c, (g) => g.recordEvidence('AC-1', { kind: 'test', ref: 'csv r1' }));
    await send(c, STEER1);
    await send(c, STEER2);
    expect(raw(c, 'P-1')).toEqual({ text: MASTER, complete: true }); // original bytes, not a summary
    expect(raw(c, 'P-3')).toEqual({ text: STEER2, complete: true });
    const g = await loadGraph(c);
    const latest = Object.values(g.state.reqs).find((r) => r.promptId === 'P-3');
    expect(latest).toMatchObject({ text: STEER2.replace(/\.$/, ''), status: 'active' });
    expect(g.state.reqs['R-1']).toMatchObject({ text: 'Add a CSV export to the reports page', status: 'active' });
    expect(g.state.tasks['T-1'].revisionLog.at(-1)).toMatchObject({ revision: 3, promptId: 'P-3' });
    // counterfactual: the r1 proof no longer counts; proof recorded now is bound to the latest revision
    expect(g.state.acs['AC-1'].status).toBe('stale');
    await mutateGraph(c, (gr) => gr.recordEvidence('AC-1', { kind: 'test', ref: 'csv r3 quoted' }));
    expect((await loadGraph(c)).state.acs['AC-1'].evidence.at(-1).taskRevision).toBe(3);
    const { text } = await restore(c, 's2');
    expect(text).toContain(`- R-1 (P-1) [active] Add a CSV export to the reports page`);
    expect(text).toContain(`(P-3) [active] ${STEER2.replace(/\.$/, '')}`);
    expect(text).toMatch(/raw <P- id> \(earliest prompt P-1 stays recoverable\)/);
  });
});

describe('another session continues owner steering', () => {
  // V5-01 176
  it('a second session restores the steering, the stale worker and its next action, and reads the exact steering text', async () => {
    const c = await setup();
    await hook(c, 's1', { hook_event_name: 'UserPromptSubmit', prompt: MASTER });
    await hook(c, 's1', { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'csv worker', subagent_type: 'general' } });
    const before = (await restore(c, 's2')).text;
    expect(before).not.toMatch(/STALE/); // counterfactual: nothing stale before the steering lands
    await hook(c, 's1', { hook_event_name: 'UserPromptSubmit', prompt: STEER1 });
    const { text, mismatches } = await restore(c, 's2');
    expect(mismatches).toEqual([]);
    expect(text).not.toMatch(/^RECONCILE BEFORE MUTATING/);
    expect(text).toMatch(/\[from a previous session\]/);
    expect(text).toContain('- STALE dispatch toolu_a: launched under T-1 r1, task now r2 (worker saw older requirements)');
    expect(text).toContain('- toolu_a [running] T-1 r1 STALE: csv worker -> await its result (do not relaunch)');
    expect(text).toContain(`- R-3 (P-2) [active] ${STEER1.replace(/\.$/, '')}`);
    expect(text).toMatch(/^NEXT: Start T-1/m);
    expect(raw({ ...c, sessionKey: 's2' }, 'P-2')).toEqual({ text: STEER1, complete: true });
  });

  // V5-01 176
  it('a session that is not the live controller is told to reconcile before continuing', async () => {
    const c = await setup();
    await hook(c, 's1', { hook_event_name: 'UserPromptSubmit', prompt: MASTER });
    await hook(c, 's1', { hook_event_name: 'UserPromptSubmit', prompt: STEER1 });
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' });
    const { text } = await restore(c, 's2');
    expect(text).toMatch(/^RECONCILE BEFORE MUTATING: .*controller lease held by s1/);
    expect((await restore(c, 's1')).text).not.toMatch(/^RECONCILE/);
  });
});
