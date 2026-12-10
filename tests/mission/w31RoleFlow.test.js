// Wave 3 (N=1): V5-05 flexible team contribution (BA / Tester / Implement / QC under one Director).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { selectRoleFlow, sanitizeRoleFlow, renderRoleFlow } from '../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import { setPlan, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const by = (rf, role) => rf.flow.find((f) => f.role === role);
// Critical path length = longest chain of `after` dependencies (number of sequential role hand-offs).
function depth(rf) {
  const memo = {};
  const d = (r) => (memo[r] ??= 1 + Math.max(0, ...by(rf, r).after.map(d)));
  return Math.max(0, ...rf.order.map(d));
}

describe('role selection, skip, combination and reorder', () => {
  // V5-05 #186
  it('skips, combines and reorders roles only along their dependencies', () => {
    const plain = selectRoleFlow({ testsChanged: true });
    expect(by(plain, 'BA').status).toBe('skip');
    // combination: Tester and Implement do not wait on each other without TDD, so they run together before QC
    expect(by(plain, 'Tester').after).toEqual([]);
    expect(by(plain, 'Implement').after).toEqual([]);
    expect(by(plain, 'QC').after.sort()).toEqual(['Implement', 'Tester']);
    // reorder: TDD makes Implement depend on Tester and moves Tester first
    const tdd = selectRoleFlow({ testsChanged: true, tdd: true });
    expect(tdd.order).toEqual(['Tester', 'Implement', 'QC']);
    expect(by(tdd, 'Implement').after).toEqual(['Tester']);
  });
  // V5-05 #387
  it('records why each role was selected, skipped or reordered', () => {
    const rf = selectRoleFlow({ ambiguous: true, tdd: true });
    expect(by(rf, 'BA').reason).toBe('requirements ambiguous or new behavior');
    expect(by(rf, 'QC').reason).toMatch(/integrated candidate/);
    expect(by(rf, 'Tester').reordered).toBe('tdd: tests written before Implement');
    expect(by(rf, 'Implement').reordered).toBe('tdd: implements against the Tester output');
    const plain = selectRoleFlow({ ambiguous: true });
    expect(plain.flow.some((f) => f.reordered)).toBe(false);
    const trivial = selectRoleFlow({ trivial: true });
    expect(by(trivial, 'Tester')).toMatchObject({ status: 'skip', reason: 'trivial task' });
    // the reorder reason survives the persistence boundary
    expect(by(sanitizeRoleFlow(JSON.parse(JSON.stringify(rf))), 'Tester').reordered).toBe('tdd: tests written before Implement');
  });
  // V5-05 #382
  it('a clear trivial task takes the direct path with a shorter hand-off chain', () => {
    const direct = selectRoleFlow({ trivial: true });
    const full = selectRoleFlow({ ambiguous: true, tdd: true });
    expect(direct.order).toEqual(['Implement']);
    expect(depth(direct)).toBe(1);
    expect(depth(full)).toBe(4);
    expect(by(direct, 'QC').reason).toBe('trivial task: Director verifies directly');
  });
  // V5-05 #383
  it('an ambiguous task runs BA and Tester early and Implement depends on their output', () => {
    const rf = selectRoleFlow({ ambiguous: true, tdd: true });
    expect(rf.order.indexOf('BA')).toBeLessThan(rf.order.indexOf('Implement'));
    expect(rf.order.indexOf('Tester')).toBeLessThan(rf.order.indexOf('Implement'));
    expect(by(rf, 'Implement').after).toEqual(['BA', 'Tester']);
    expect(by(selectRoleFlow({}), 'Implement').after).toEqual([]); // clear task: nothing to wait for
  });
  // V5-05 #200
  it('each role names the precise prerequisites it receives before it starts', () => {
    const rf = selectRoleFlow({ ambiguous: true, tdd: true });
    expect(Object.fromEntries(rf.flow.map((f) => [f.role, f.after]))).toEqual({ BA: [], Tester: ['BA'], Implement: ['BA', 'Tester'], QC: ['BA', 'Tester', 'Implement'] });
    // a skipped role is never a prerequisite of anyone
    const noBa = selectRoleFlow({ testsChanged: true, tdd: true });
    expect(noBa.flow.flatMap((f) => f.after)).not.toContain('BA');
  });
  // V5-05 #384
  it('QC runs only after the Director integrates every other running role', () => {
    const rf = selectRoleFlow({ ambiguous: true });
    expect(rf.director.integratesBefore).toBe('QC');
    expect(by(rf, 'QC')).toMatchObject({ target: 'integrated-candidate', order: rf.order.length });
    expect(by(rf, 'QC').after.sort()).toEqual(rf.order.filter((r) => r !== 'QC').sort());
    expect(renderRoleFlow(rf)).toContain('QC(integrated candidate)');
  });
});

describe('role results under one Director and Goal', () => {
  // V5-05 #385
  it('BA, Implement, Tester and QC dispatches all land under one Goal of the Director session', async () => {
    const c = await setup();
    await setPlan({ ...c, objective: 'build export', milestones: [{ id: 'A', title: 'a' }], roleSignals: { ambiguous: true } });
    const roles = readPlan(c.projectRoot, c.missionId).roleFlow.order;
    expect(roles).toEqual(['BA', 'Implement', 'Tester', 'QC']);
    const config = { orchestration: { maxConcurrentSubagents: 8 } };
    for (const r of roles) {
      const id = `role-${r}`;
      await dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: `${r} work`, prompt: `${r}: work on the CSV export`, subagent_type: r.toLowerCase() } } });
      await dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: {}, tool_response: { content: `${r} result` } } });
    }
    const st = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(st.dispatches.map((d) => d.subagentType)).toEqual(['ba', 'implement', 'tester', 'qc']);
    expect(new Set(st.dispatches.map((d) => d.goalId))).toEqual(new Set([st.goalId]));
    expect(st.dispatches.every((d) => d.status === 'completed')).toBe(true);
    expect(goalStatus(c.projectRoot, c.missionId, 'another-session')).toBeNull();
  });
});
