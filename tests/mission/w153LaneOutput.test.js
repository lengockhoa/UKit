// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const p = (c, id, event, extra = {}) => ({ projectRoot: c.projectRoot, config: null, payload: { hook_event_name: event, tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: id === 'a' ? 'fix typo in README' : 'redesign the authentication token rotation across services and migrate the schema', subagent_type: 'general' }, ...extra } });
const st = (c, id) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((d) => d.toolUseId === id);
const out = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id)?.data;

describe('V5-04 worker output under the selected lane', () => {
  // V5-04 #307
  it('each dispatch keeps its selected lane and tier and the actual worker result model recorded at the end of that same dispatch', async () => {
    const c = await setup();
    await dispatchStep(p(c, 'a', 'PreToolUse'));
    await dispatchStep(p(c, 'b', 'PreToolUse'));
    await dispatchStep(p(c, 'a', 'PostToolUse', { tool_response: { status: 'completed', model: 'worker-model-A', content: 'done a' } }));
    await dispatchStep(p(c, 'b', 'PostToolUse', { tool_response: { status: 'completed', model: 'worker-model-B', content: 'done b' } }));
    const a = st(c, 'a'); const b = st(c, 'b');
    expect(a.lane).toBeTruthy();
    expect(b.lane).toBeTruthy();
    expect(out(c, 'a').observedModel).toBe('worker-model-A');
    expect(out(c, 'b').observedModel).toBe('worker-model-B');
    expect(a.status).toBe('completed');
    expect(b.status).toBe('completed');
    expect(a.lane === b.lane && a.tier === b.tier && a.effort === b.effort).toBe(false);
  });
});
