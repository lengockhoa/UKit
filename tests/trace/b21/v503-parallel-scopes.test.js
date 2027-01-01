// b21 lane 4 — parallel assignments are used when write scopes and budgets allow overlap in time:
// disjoint-scope workers run concurrently, an overlapping write scope is serialized until its owner ends.
// Real dispatch hook (mission-capture.mjs → hooks.mjs → goal.dispatchStart) on a disposable mission.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, tool_name: 'Agent', ...payload } });
const pre = (c, id, files) => hook(c, { hook_event_name: 'PreToolUse', tool_use_id: id, tool_input: { description: `edit ${files.join(',')}`, prompt: `Edit ${files.join(' and ')}.`, subagent_type: 'general-purpose', files } });
const post = (c, id) => hook(c, { hook_event_name: 'PostToolUse', tool_use_id: id, tool_response: { status: 'completed' } });
const decision = (r) => (r.stdout ? (JSON.parse(r.stdout).hookSpecificOutput?.permissionDecision ?? 'none') : 'none');
const endOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id);
const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId).sort();

describe('V5-03 parallel assignments when scopes allow', () => {
  it('[V5-03:014] workers with disjoint write scopes within the budget run in parallel, while one whose write scope overlaps a running worker is serialized and admitted once that worker ends', async () => {
    const c = await setup();
    expect(decision(await pre(c, 'a', ['src/a.js']))).toBe('none');
    expect(decision(await pre(c, 'b', ['src/b.js']))).toBe('none');
    // both disjoint assignments are live at the same time
    expect(running(c)).toEqual(['a', 'b']);
    // counterfactual: an overlapping write scope is not parallelized
    expect(decision(await pre(c, 'c', ['src/a.js', 'src/c.js']))).toBe('deny');
    expect(endOf(c, 'c').data).toMatchObject({ reason: 'file-conflict', owner: 'a', file: 'src/a.js' });
    expect(running(c)).toEqual(['a', 'b']);
    // the dependency clears when the owner ends: the same scope is then admitted alongside b
    await post(c, 'a');
    expect(decision(await pre(c, 'c2', ['src/a.js', 'src/c.js']))).toBe('none');
    expect(running(c)).toEqual(['b', 'c2']);
  });
});
