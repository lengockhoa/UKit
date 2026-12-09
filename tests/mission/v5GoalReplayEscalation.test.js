// V5-02 (A05/A22): replayed launch + reopened session resolve to the original Goal (advance once, close once).
// V5-05: the same target failing debugLoopThreshold times escalates exactly one tier (cap smart) on the real dispatch path.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents, ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { assignmentKey } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { computeEscalation } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 8000, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { subagent_type: 'general', ...input } });
const post = (c, id, event = 'PostToolUse', extra = {}) => hook(c, { hook_event_name: event, tool_name: 'Agent', tool_use_id: id, ...extra });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const dispatch = (c, id) => kinds(c, 'dispatch').find((e) => e.data.toolUseId === id)?.data;

describe('V5-02 one Goal across replay and session reopen', () => {
  it('a replayed launch event and a reopened session keep the original Goal; it closes once after verification', async () => {
    const c = await setup('sess-A');
    const p = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Add the export button to the report page.' });
    const g = await loadGraph(c);
    const rq = g.addRequirement({ promptId: p.prompt.promptId, text: 'Add the export button to the report page.' });
    const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    await persistGraph(g, c);

    await pre(c, 'tu-1', { description: 'implement export', prompt: 'implement the export button' });
    const goal1 = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(goal1.goalId).toMatch(/^G-/);
    // replay of the same launch event (host retry) -> same goal, no second dispatch/activation
    await pre(c, 'tu-1', { description: 'implement export', prompt: 'implement the export button' });
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    expect(kinds(c, 'dispatch')).toHaveLength(1);
    // a second, different dispatch advances the SAME goal
    await pre(c, 'tu-2', { description: 'run tests', prompt: 'run the export tests' });
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId).toBe(goal1.goalId);
    expect(dispatch(c, 'tu-2').goalId).toBe(goal1.goalId);

    // session reopen: the mission/session mapping is re-resolved from disk; ensureMission returns the same mission, and the goal is the original
    const again = ensureMission({ projectRoot: c.projectRoot, sessionKey: c.sessionKey });
    expect(again.missionId).toBe(c.missionId);
    await pre(c, 'tu-3', { description: 'review', prompt: 'review the export change' });
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    expect(dispatch(c, 'tu-3').goalId).toBe(goal1.goalId);

    // not closable until verified; running dispatches keep it open
    const lines = []; const cli = async (...argv) => { lines.length = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
    await cli('close-check', '--close');
    expect(process.exitCode).toBe(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId).toBe(goal1.goalId);
    for (const id of ['tu-1', 'tu-2', 'tu-3']) await post(c, id);
    const g2 = await loadGraph(c);
    expect(g2.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#export' })).toBe(true);
    await persistGraph(g2, c);
    expect((await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey })).verdict).toBe('closable');
    process.exitCode = 0;
    expect(await cli('close-check', '--close')).toMatch(/goal closed/);
    expect(kinds(c, 'goal.close')).toHaveLength(1);
    // closing again (replay of the close) does not close a second time and leaves no goal
    await cli('close-check', '--close');
    expect(kinds(c, 'goal.close')).toHaveLength(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
  });
});

describe('V5-05 one justified escalation on the dispatch path', () => {
  const BRIEF = (n) => ({ description: `fix ${n}`, prompt: 'Implement the fix for the null check in `parseHeader` inside src/parser.js and add a unit test' });

  it('assignmentKey identifies the same target across wording; computeEscalation is one rung, capped at smart', () => {
    expect(assignmentKey('fix `parseHeader` crash')).toBe(assignmentKey('please retry the `parseHeader` fix'));
    expect(assignmentKey('fix `parseHeader`')).not.toBe(assignmentKey('fix `parseFooter`'));
    expect(assignmentKey('edit src/parser.js now')).toBe(assignmentKey('retry src/parser.js carefully'));
    expect(computeEscalation({ modelTier: 'code', repeatCount: 1 })).toBeNull();
    expect(computeEscalation({ modelTier: 'lite', repeatCount: 2 }).escalatedTier).toBe('code');
    expect(computeEscalation({ modelTier: 'code', repeatCount: 2 }).escalatedTier).toBe('smart');
    expect(computeEscalation({ modelTier: 'smart', repeatCount: 9 }).escalatedTier).toBe('smart');
    expect(computeEscalation({ modelTier: 'code', repeatCount: 2, config: { orchestration: { escalation: { debugLoopThreshold: 3 } } } })).toBeNull();
  });

  it('the same file failing twice escalates exactly one tier with the recorded reason; one failure does not', async () => {
    const c = await setup('sess-E');
    await pre(c, 'a1', BRIEF(1));
    const base = dispatch(c, 'a1');
    expect(base.tier).toBe('code');
    expect(base.escalatedFrom).toBeUndefined();
    await post(c, 'a1', 'PostToolUseFailure');
    expect(kinds(c, 'dispatch.end').find((e) => e.data.toolUseId === 'a1').data.status).toBe('failed');

    await pre(c, 'a2', BRIEF(2)); // 1 failure < threshold: unchanged
    expect(dispatch(c, 'a2').tier).toBe('code');
    expect(dispatch(c, 'a2').escalatedFrom).toBeUndefined();
    await post(c, 'a2', 'PostToolUseFailure');

    await pre(c, 'a3', BRIEF(3)); // 2 failures on the same target: one tier up
    const esc = dispatch(c, 'a3');
    expect(esc).toMatchObject({ tier: 'smart', escalatedFrom: 'code', effort: 'high' });
    expect(esc.laneReason).toMatch(/escalated: repeat-count=2 threshold=2/);
    await post(c, 'a3', 'PostToolUseFailure');

    await pre(c, 'a4', BRIEF(4)); // already at the cap: stays smart, never beyond
    expect(dispatch(c, 'a4').tier).toBe('smart');
  });

  it('failures on a different target or a result that succeeds do not escalate', async () => {
    const c = await setup('sess-F');
    for (const id of ['b1', 'b2']) { await pre(c, id, { description: 'x', prompt: 'Implement the fix in `otherSymbol` of src/other.js with a unit test' }); await post(c, id, 'PostToolUseFailure'); }
    await pre(c, 'b3', BRIEF(3));
    expect(dispatch(c, 'b3').tier).toBe('code');
    for (const id of ['b4', 'b5']) { await pre(c, id, BRIEF(id)); await post(c, id); } // success
    await pre(c, 'b6', BRIEF(6));
    expect(dispatch(c, 'b6').escalatedFrom).toBeUndefined();
  });
});
