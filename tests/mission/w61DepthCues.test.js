// Wave 6 (N=1): V5-05 ambiguity -> smart tier, cross-module issue -> High effort on the real dispatch path.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStep, assignmentDepthCues } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const CFG = { orchestration: {} };
const pre = (c, id, prompt) => dispatchStep({ projectRoot: c.projectRoot, config: CFG, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: 'x', prompt } } });
const dispatchOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;

describe('assignment depth cues', () => {
  // V5-05 #144
  it('an ambiguous assignment routes to the smart tier while a plain one stays on the code tier', async () => {
    const c = await setup();
    await pre(c, 'plain', 'Implement the change in app.js and add a unit test');
    await pre(c, 'amb', 'Implement the change in app.js and add a unit test; the requirements are ambiguous about the retry policy');
    expect(dispatchOf(c, 'plain')).toMatchObject({ tier: 'code', effort: 'medium' });
    const a = dispatchOf(c, 'amb');
    expect(a.tier).toBe('smart');
    expect(a.laneReason).toContain('ambiguity');
  });
  // V5-05 #363
  it('a cross-module defect raises effort to high without changing the tier', async () => {
    const c = await setup();
    await pre(c, 'xm', 'Implement the fix in app.js for the cross-module state leak and add a unit test');
    const d = dispatchOf(c, 'xm');
    expect(d.effort).toBe('high');
    expect(d.tier).toBe('code');
    expect(d.laneReason).toContain('cross-module');
  });
  // V5-05 #363
  it('cue detection is narrow and does not fire on ordinary text', () => {
    expect(assignmentDepthCues('Rename a variable in one module')).toEqual({ ambiguity: false, crossModule: false });
    expect(assignmentDepthCues('bug spans three modules')).toEqual({ ambiguity: false, crossModule: true });
    expect(assignmentDepthCues('Unclear which API to use')).toEqual({ ambiguity: true, crossModule: false });
  });
});
