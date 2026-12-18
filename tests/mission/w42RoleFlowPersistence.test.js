// Wave 4 (N=2): V5-05 flexible team contribution: the BA / Tester / Implement / QC flow at the persistence boundary
// (plan.set via setPlan or `ukit mission plan set <file>` on Codex), its restore render and its controller fence.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { selectRoleFlow, sanitizeRoleFlow, renderRoleFlow } from '../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import { setPlan, readPlan, renderPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const by = (rf, role) => rf.flow.find((f) => f.role === role);
const MS = [{ id: 'M1', title: 'export' }];
const cli = async (c, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, ...args], log: (m) => out.push(m) }); const code = process.exitCode; process.exitCode = 0; return { out: out.join('\n'), code }; };

describe('selection under constraints', () => {
  // V5-05 #192
  it('Implement depends on BA output and QC depends on every other running role before it may start', () => {
    const rf = selectRoleFlow({ newBehavior: true, testsChanged: true, tdd: true });
    expect(rf.order).toEqual(['BA', 'Tester', 'Implement', 'QC']);
    expect(by(rf, 'Tester').after).toEqual(['BA']);
    expect(by(rf, 'Implement').after).toEqual(['BA', 'Tester']);
    expect(by(rf, 'QC').after).toEqual(['BA', 'Tester', 'Implement']);
    expect(by(rf, 'BA').after).toEqual([]);
  });
  // V5-05 #193
  it('a worker cap drops the least critical roles first and records the cap as the reason', () => {
    const rf = selectRoleFlow({ newBehavior: true, testsChanged: true, maxWorkers: 2 });
    expect(rf.order).toEqual(['Implement', 'QC']);
    expect(by(rf, 'BA')).toMatchObject({ status: 'skip', reason: 'root worker cap' });
    expect(by(rf, 'Tester')).toMatchObject({ status: 'skip', reason: 'root worker cap' });
    const one = selectRoleFlow({ newBehavior: true, maxWorkers: 1 });
    expect(one.order).toEqual(['Implement']);
    expect(by(one, 'QC').reason).toBe('root worker cap');
  });
  // V5-05 #196
  it('a role the owner explicitly requested survives the cap and a trivial classification', () => {
    const rf = selectRoleFlow({ trivial: true, requestedRoles: ['tester'] });
    expect(by(rf, 'Tester')).toMatchObject({ status: 'run', reason: 'owner-requested' });
    expect(by(rf, 'BA')).toMatchObject({ status: 'skip', reason: 'trivial task' });
    const capped = selectRoleFlow({ newBehavior: true, requestedRoles: ['BA'], maxWorkers: 2 });
    expect(capped.order).toContain('BA');
    expect(capped.order).toHaveLength(2);
  });
  // V5-05 #188
  it('the same signals always give the same flow, so an unchanged decision can be reused', () => {
    const s = { ambiguous: true, highRisk: true, tdd: false };
    expect(JSON.stringify(selectRoleFlow(s))).toBe(JSON.stringify(selectRoleFlow({ ...s })));
    expect(selectRoleFlow(s)).not.toEqual(selectRoleFlow({ ...s, tdd: true }));
  });
  // V5-05 #194
  it('a no-code task never runs Implement and its QC still targets the integrated candidate', () => {
    const rf = selectRoleFlow({ codeChange: false, ambiguous: true });
    expect(by(rf, 'Implement')).toMatchObject({ status: 'skip', reason: 'no code change' });
    expect(by(rf, 'QC')).toMatchObject({ status: 'run', target: 'integrated-candidate' });
  });
});

describe('persistence boundary and ownership', () => {
  // V5-05 #195
  it('the plan owns the persisted flow: signals passed to setPlan are resolved and stored on the plan', async () => {
    const c = await setup();
    expect((await setPlan({ ...c, objective: 'CSV export', milestones: MS, roleSignals: { newBehavior: true } })).ok).toBe(true);
    expect(readPlan(c.projectRoot, c.missionId).roleFlow).toEqual(selectRoleFlow({ newBehavior: true }));
  });
  // V5-05 #199
  it('a stored flow with forged roles, a fake Director or oversize text is re-validated at the boundary', async () => {
    const c = await setup();
    const forged = { director: { role: 'Hacker', owns: ['everything'] }, flow: [{ role: 'Root', status: 'run', order: 1 }, { role: 'QC', status: 'yes', reason: 'x'.repeat(500), order: 2, after: ['Root', 'BA'] }] };
    await setPlan({ ...c, objective: 'x', milestones: MS, roleFlow: forged });
    const rf = readPlan(c.projectRoot, c.missionId).roleFlow;
    expect(rf.director).toEqual({ role: 'Director', owns: ['integration', 'canonical-state'], integratesBefore: 'QC' });
    expect(rf.flow.map((f) => f.role)).toEqual(['QC']);
    expect(rf.flow[0]).toMatchObject({ status: 'skip', after: ['BA'] });
    expect(rf.flow[0].reason).toHaveLength(120);
    expect(sanitizeRoleFlow({ flow: 'nope' })).toBeNull();
  });
  // V5-05 #198
  it('a later plan revision with new signals replaces the stored flow and an omitted flow keeps the previous one', async () => {
    const c = await setup();
    await setPlan({ ...c, objective: 'x', revision: 1, milestones: MS, roleSignals: { trivial: true } });
    expect(readPlan(c.projectRoot, c.missionId).roleFlow.order).toEqual(['Implement']);
    await setPlan({ ...c, objective: 'x', revision: 2, milestones: MS, roleSignals: { ambiguous: true } });
    expect(readPlan(c.projectRoot, c.missionId).roleFlow.order).toEqual(['BA', 'Implement', 'Tester', 'QC']);
    await setPlan({ ...c, objective: 'x', revision: 3, milestones: MS });
    expect(readPlan(c.projectRoot, c.missionId).roleFlow.order).toEqual(['BA', 'Implement', 'Tester', 'QC']);
  });
  // V5-05 #197
  it('when another session holds the controller lease, it cannot rewrite the role flow', async () => {
    const c = await setup('owner-s');
    await setPlan({ ...c, objective: 'x', milestones: MS, roleSignals: { trivial: true } });
    expect((await acquireController({ ...c, sessionKey: 'owner-s' })).ok).toBe(true);
    const r = await setPlan({ ...c, sessionKey: 'intruder', objective: 'x', milestones: MS, roleSignals: { newBehavior: true } });
    expect(r).toMatchObject({ ok: false, controllerHeld: true });
    expect(readPlan(c.projectRoot, c.missionId).roleFlow.order).toEqual(['Implement']);
  });
  // V5-05 #189
  it('the restore render keeps the explicit role order, the integrated QC target and each skip reason', async () => {
    const c = await setup();
    await setPlan({ ...c, objective: 'CSV export', milestones: MS, roleSignals: { testsChanged: true } });
    const text = renderPlan(readPlan(c.projectRoot, c.missionId));
    expect(text).toContain('- roles: Director integrates; Implement > Tester > QC(integrated candidate); skipped: BA (requirements clear)');
    expect(renderRoleFlow(null)).toBe('');
  });
  // V5-05 #191
  it('the Codex CLI plan set path persists the same role flow as the hook-side setPlan', async () => {
    const c = await setup('codex-rf');
    await cli(c, 'capture', 'Add a CSV export to the reports page.');
    const f = path.join(c.projectRoot, 'plan.json');
    fs.writeFileSync(f, JSON.stringify({ objective: 'CSV export', milestones: MS, roleSignals: { ambiguous: true, tdd: true } }));
    const r = await cli(c, 'plan', 'set', 'plan.json');
    expect(r.code).toBe(0);
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.roleFlow).toEqual(selectRoleFlow({ ambiguous: true, tdd: true }));
  });
});
