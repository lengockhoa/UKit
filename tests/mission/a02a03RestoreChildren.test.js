// V5-01 A02/A03: live restore with several active children + owner steering that changes an acceptance condition.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus, staleDispatches } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';

afterEach(cleanRoots);
const BASE = 'Add a CSV export to the reports page.';
const STEER = 'Update the CSV export on the reports page to use semicolons.';
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...payload } });
const viaHook = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const viaCodex = (c, text) => captureStep({ projectRoot: c.projectRoot, payload: { prompt: text, session_id: c.sessionKey, ukit_harness: 'codex' } });
const pre = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general' } });
const restore = (c) => renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });

describe.each([['hook', viaHook], ['codex cli', viaCodex]])('A02/A03 live restore with active children via %s', (_n, send) => {
  it('restore lists every active child, flags pre-steering workers stale, shows the changed acceptance, and is idempotent', async () => {
    const c = await setup();
    await send(c, BASE);
    const before = ['toolu_a', 'toolu_b', 'toolu_c'];
    for (const id of before) await pre(c, id);
    await send(c, STEER); // owner steering changes the acceptance condition mid-work
    await pre(c, 'toolu_d'); // launched after steering: not stale

    const g = await loadGraph(c);
    const goal = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(goal.dispatches.map((d) => d.toolUseId).sort()).toEqual([...before, 'toolu_d']);
    expect(staleDispatches(g, goal.dispatches).map((d) => d.toolUseId).sort()).toEqual(before);

    const r1 = await restore(c);
    for (const id of [...before, 'toolu_d']) expect(r1.text).toContain(id);
    for (const id of before) expect(r1.text).toMatch(new RegExp(`STALE dispatch ${id}: launched under T-1 r1, task now r2`));
    expect(r1.text).not.toMatch(/STALE dispatch toolu_d/);
    expect(r1.text).toMatch(/semicolons/);

    const r2 = await restore(c);
    expect(r2.hash).toBe(r1.hash); // same state -> same hash; the repeat is a one-line pointer, not a re-render
    expect(r2.deduped).toBe(true);
    expect(r2.text.split('\n').length).toBeLessThan(r1.text.split('\n').length);
  });
});
