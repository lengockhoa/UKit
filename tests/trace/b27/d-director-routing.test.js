// @test-size small
// b27 lane D — Director routing and bounded handoff through the real mission-capture PreToolUse hook on a temp mission:
// each delegated assignment is routed by the Director to a role lane from its own work (read-only evidence to a lite
// lane, a security-sensitive change to a high-effort smart lane, an ordinary edit to the contract lane), and every
// assignment's handoff packet stays bounded to the owner's task: revision, anchors, proof. 1 case.
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const prompt = (c, text) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt: text } });
const dispatch = (c, id, description, extra = {}) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: {
  session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, cwd: c.projectRoot,
  tool_input: { description, prompt: description, subagent_type: 'general', ...extra },
} });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id)?.data;

describe('Director routing and bounded handoff', () => {
  it('[V5-04:317] the Director routes each assignment to the lane its work needs and hands every role only a bounded packet of the owner task', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page in src/reports/export.js.');
    await dispatch(c, 'ro', 'Explain how the reports page builds its rows; read-only, do not change anything.');
    await dispatch(c, 'risk', 'Change the password hashing and the auth token check in src/auth/session.js to fix the login bug.');
    await dispatch(c, 'edit', 'Implement the CSV export in src/reports/export.js.', { ukit_anchors: Array.from({ length: 30 }, (_, i) => `f${i}.js`), ukit_proof: 'x'.repeat(500) });
    const [ro, risk, edit] = ['ro', 'risk', 'edit'].map((id) => disp(c, id));
    for (const d of [ro, risk, edit]) expect(d, 'dispatch recorded').toBeTruthy();
    // routing: three different needs, three different decisions, each with its stated reason.
    expect(ro).toMatchObject({ lane: 'informational', tier: 'lite', effort: 'medium', laneReason: 'read-only' });
    expect(risk).toMatchObject({ tier: 'smart', effort: 'high' });
    expect(risk.laneReason).toMatch(/^high-risk: /);
    expect(edit.tier).not.toBe('smart');
    expect(new Set([ro.lane, risk.lane, edit.lane]).size).toBeGreaterThan(1);
    // handoff: bound to the one owner task and its current revision; the oversized extras are cut to the packet limits.
    const g = await loadGraph(c); const t = Object.values(g.state.tasks)[0];
    for (const d of [ro, risk, edit]) { expect(d.taskId).toBe(t.id); expect(d.taskRevision).toBe(1); expect(d.packet.anchors.length).toBeLessThanOrEqual(10); }
    expect(edit.packet.anchors).toHaveLength(10);
    expect(edit.packet.proof.length).toBe(200);
    expect(edit.worktree).toContain(path.basename(c.projectRoot));
  });
});
