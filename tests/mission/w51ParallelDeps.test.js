// V5-01 wave-5: parallel assignments and dependencies. Parallel workers are admitted only when dependencies, write scopes
// and the heavy-resource budget allow overlap; a dependency that must resolve first keeps its dependent out of the ready
// set; an outstanding prerequisite is handed to the next caller by name with its resume trigger.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { clearPlanBlocker, setPlan, setPlanBlocker } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.\nWrite the release notes for the export.';
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `work ${id}`, run_in_background: true, ...extra } } });
const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).openJobs.map((j) => j.toolUseId).sort();
const denied = (r) => r.verdict?.permissionDecision === 'deny';

describe('parallel assignments', () => {
  // V5-01 #14
  it('disjoint write scopes run in parallel; an overlapping scope and a second heavy job are refused until the owner ends', async () => {
    const c = await setup();
    await send(c, MASTER);
    expect(denied(await dispatch(c, 'a', { task_id: 'T-1', files: ['src/export.js'] }))).toBe(false);
    expect(denied(await dispatch(c, 'b', { task_id: 'T-2', files: ['src/audit.js'] }))).toBe(false);
    expect(running(c)).toEqual(['a', 'b']); // useful overlap
    const clash = await dispatch(c, 'c', { task_id: 'T-3', files: ['src/export.js'] });
    expect(denied(clash)).toBe(true);
    expect(clash.verdict.permissionDecisionReason).toMatch(/src\/export\.js/);
    expect(denied(await dispatch(c, 'h1', { description: 'yarn build' }))).toBe(false);
    expect(denied(await dispatch(c, 'h2', { description: 'yarn build' }))).toBe(true); // heavy budget is 1
    expect(running(c)).toEqual(['a', 'b', 'h1']);
  });
});

describe('dependencies before the effect', () => {
  // V5-01 #70
  it('a task that depends on an unverified task stays out of the ready set until the dependency is verified', async () => {
    const c = await setup();
    await send(c, MASTER);
    await mutateGraph(c, (g) => g.addEdge({ from: 'T-3', to: 'T-1', type: 'DEPENDS_ON', promptId: 'P-1' }));
    let g = await loadGraph(c);
    expect(g.readySet().map((t) => t.id)).toEqual(['T-1', 'T-2']);
    await mutateGraph(c, (gr) => gr.recordEvidence('AC-1', { kind: 'test', ref: 'csv PASS' }));
    g = await loadGraph(c);
    expect(g.state.tasks['T-1'].status).toBe('verified');
    expect(g.readySet().map((t) => t.id)).toEqual(['T-2', 'T-3']);
  });

  // V5-01 #78
  it('an outstanding prerequisite is handed on by name with its resume trigger and clears once resolved', async () => {
    const c = await setup();
    await send(c, 'Add a CSV export to the reports page.');
    await mutateGraph(c, (g) => g.recordEvidence('AC-1', { kind: 'test', ref: 'csv PASS' }));
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'ship export', milestones: [{ id: 'M1', title: 'export' }] });
    await setPlanBlocker({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'B1', cause: 'staging database is unreachable', prerequisite: 'staging db answers SELECT 1' });
    let r = await closureCheck(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.blockers).toEqual([{ id: 'B1', cause: 'staging database is unreachable' }]);
    expect(r.items).toContain('plan blocker B1: staging database is unreachable; resume when: staging db answers SELECT 1');
    await clearPlanBlocker({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'B1' });
    r = await closureCheck(c);
    expect(r.verdict).toBe('closable');
  });
});
