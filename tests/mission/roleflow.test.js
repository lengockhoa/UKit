// V5-05 flexible team contribution: role-flow selection (pure) + persistence on the mission plan.
import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { selectRoleFlow, sanitizeRoleFlow, renderRoleFlow } from '../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import { setPlan, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';

afterEach(cleanRoots);
const by = (rf, role) => rf.flow.find((f) => f.role === role);

describe('selectRoleFlow', () => {
  it('trivial task: Implement only, others skipped with reasons', () => {
    const rf = selectRoleFlow({ trivial: true });
    expect(rf.order).toEqual(['Implement']);
    for (const r of ['BA', 'Tester', 'QC']) expect(by(rf, r)).toMatchObject({ status: 'skip', order: null });
    for (const f of rf.flow) expect(f.reason).toBeTruthy();
  });
  it('ambiguous feature: BA, Implement, Tester, QC in order', () => {
    const rf = selectRoleFlow({ ambiguous: true, newBehavior: true });
    expect(rf.order).toEqual(['BA', 'Implement', 'Tester', 'QC']);
    expect(by(rf, 'Tester').after).toContain('BA');
  });
  it('TDD: Tester runs before Implement', () => {
    const rf = selectRoleFlow({ ambiguous: true, tdd: true });
    expect(rf.order).toEqual(['BA', 'Tester', 'Implement', 'QC']);
    expect(by(rf, 'Implement').after).toContain('Tester');
  });
  it('clear non-trivial task with no test change: BA and Tester skipped with reasons', () => {
    const rf = selectRoleFlow({});
    expect(rf.order).toEqual(['Implement', 'QC']);
    expect(by(rf, 'BA').reason).toMatch(/clear/);
    expect(by(rf, 'Tester').reason).toMatch(/low risk/);
  });
  it('tests changed or high risk selects Tester', () => {
    expect(selectRoleFlow({ testsChanged: true }).order).toEqual(['Implement', 'Tester', 'QC']);
    expect(by(selectRoleFlow({ highRisk: true }), 'Tester').status).toBe('run');
  });
  it('no code change skips Implement with a reason', () => {
    const rf = selectRoleFlow({ codeChange: false, ambiguous: true });
    expect(by(rf, 'Implement')).toMatchObject({ status: 'skip', reason: 'no code change' });
  });
  it('QC targets the integrated candidate and waits for every other role', () => {
    const rf = selectRoleFlow({ ambiguous: true });
    expect(by(rf, 'QC')).toMatchObject({ target: 'integrated-candidate' });
    expect(by(rf, 'QC').after.sort()).toEqual(['BA', 'Implement', 'Tester']);
    expect(by(rf, 'Implement').target).toBeUndefined();
  });
  it('Director owns integration before QC', () => {
    const rf = selectRoleFlow({ ambiguous: true });
    expect(rf.director).toMatchObject({ role: 'Director', integratesBefore: 'QC' });
    expect(rf.director.owns).toContain('integration');
    expect(rf.flow.some((f) => f.role === 'Director')).toBe(false);
  });
  it('owner explicit role request is kept; worker cap drops others first', () => {
    expect(selectRoleFlow({ trivial: true, requestedRoles: ['qc'] }).order).toEqual(['Implement', 'QC']);
    const capped = selectRoleFlow({ ambiguous: true, maxWorkers: 2 });
    expect(capped.order.length).toBe(2);
    expect(capped.order).toContain('Implement');
    expect(by(capped, 'BA').reason).toBe('root worker cap');
  });
  it('is deterministic for the same input', () => {
    const s = { ambiguous: true, highRisk: true, tdd: true };
    expect(JSON.stringify(selectRoleFlow(s))).toBe(JSON.stringify(selectRoleFlow({ ...s })));
  });
  it('sanitize round-trips a flow and rejects non-flows', () => {
    const rf = selectRoleFlow({ ambiguous: true });
    expect(sanitizeRoleFlow(JSON.parse(JSON.stringify(rf))).order).toEqual(rf.order);
    expect(sanitizeRoleFlow({})).toBeNull();
    expect(renderRoleFlow(selectRoleFlow({ trivial: true }))).toMatch(/skipped: BA/);
  });
});

describe('role flow on the mission plan', () => {
  it('persists from signals and shows in readPlan and restore', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'build feature', milestones: [{ id: 'A', title: 'a' }], roleSignals: { ambiguous: true } });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.roleFlow.order).toEqual(['BA', 'Implement', 'Tester', 'QC']);
    const { text } = await renderRestore({ ...ctx });
    expect(text).toMatch(/roles: Director integrates; BA > Implement > Tester > QC\(integrated candidate\)/);
  });
  it('a later plan revision without role input keeps the flow; CLI-style roleFlow body is accepted', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'o', milestones: [{ id: 'A' }], roleFlow: selectRoleFlow({ trivial: true }) });
    await setPlan({ ...ctx, objective: 'o2', milestones: [{ id: 'A' }] });
    expect(readPlan(ctx.projectRoot, ctx.missionId).roleFlow.order).toEqual(['Implement']);
  });
});
