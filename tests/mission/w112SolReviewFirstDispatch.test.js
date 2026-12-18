// @test-size medium
// V5-02: first dispatch reached from an ordinary long request and from a sol-review invocation; both Stop-hook/CLI paths.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const hook = (c, p) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...p } });
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const spawn = (c, id, what) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: what, subagent_type: 'general' } });
const LONG = ['Build the reporting module.', '1. Add a summary page.', '2. Add a CSV export.', '3. Add scheduled email delivery.', '4. Document the module in the docs page.'].join('\n');
const SOL = '/ukit:sol-review review the reporting module change and fix what is wrong';

describe('first dispatch from long request and sol-review invocation', () => {
  // V5-02 #21 #42 #500
  it('an ordinary long request: first dispatch activates one goal bound to that user prompt', async () => {
    const c = await setup();
    await prompt(c, LONG);
    await spawn(c, 'd1', 'Implement the summary page');
    await spawn(c, 'd2', 'Implement the CSV export');
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    const p = listPrompts(c.projectRoot, c.missionId, { origin: 'user' })[0];
    expect(g.promptId).toBe(p.promptId);
    expect(p.text).toContain('scheduled email delivery');
    expect(g.dispatches.map((d) => d.toolUseId)).toEqual(['d1', 'd2']);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.activate')).toHaveLength(1);
    expect(g.support.mode).toBe('ukit-continuation');
  });
  // V5-02 #21 #42 #500
  it('a sol-review invocation is journaled as the user prompt and its first dispatch activates the goal bound to it', async () => {
    const c = await setup();
    await prompt(c, SOL);
    await spawn(c, 's1', 'Review the diff for the reporting module');
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    const p = listPrompts(c.projectRoot, c.missionId, { origin: 'user' }).find((x) => /sol-review/.test(x.text));
    expect(p).toBeTruthy();
    expect(g.promptId).toBe(p.promptId);
    expect(g.dispatches).toHaveLength(1);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.activate')).toHaveLength(1);
  });
  // V5-02 #42
  it('both entries reach the same canonical dispatch event shape', async () => {
    const a = await setup('sa'); const b = await setup('sb');
    await prompt(a, LONG); await spawn(a, 'x', 'work');
    await prompt(b, SOL); await spawn(b, 'x', 'work');
    const ev = (c) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch');
    expect(Object.keys(ev(a).data).sort()).toEqual(Object.keys(ev(b).data).sort());
    expect(ev(a).kind).toBe(ev(b).kind);
  });
});
