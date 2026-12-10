// @test-size small
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { selectRoleFlow, sanitizeRoleFlow, renderRoleFlow, ROLES } from '../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import { setPlan, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const by = (rf, role) => rf.flow.find((f) => f.role === role);
const edges = (rf) => Object.fromEntries(rf.flow.filter((f) => f.status === 'run').map((f) => [f.role, f.after]));

describe('BA Tester Implement QC dependency flow', () => {
  // V5-05 #181
  it('the stored flow keeps the BA Tester Implement QC dependency edges through persistence', async () => {
    const c = await setup();
    await setPlan({ ...c, objective: 'build export', milestones: [{ id: 'A', title: 'a' }], roleSignals: { ambiguous: true, tdd: true } });
    const stored = readPlan(c.projectRoot, c.missionId).roleFlow;
    expect(stored.order).toEqual(['BA', 'Tester', 'Implement', 'QC']);
    expect(edges(stored)).toEqual({ BA: [], Tester: ['BA'], Implement: ['BA', 'Tester'], QC: ['BA', 'Tester', 'Implement'] });
    expect(edges(sanitizeRoleFlow(stored))).toEqual(edges(stored));
  });
  // V5-05 #181
  it('every dependency edge points at a role that runs earlier, so the flow has no cycle', () => {
    for (const sig of [{}, { ambiguous: true }, { tdd: true, testsChanged: true }, { ambiguous: true, tdd: true, highRisk: true }, { trivial: true }]) {
      const rf = selectRoleFlow(sig);
      for (const f of rf.flow.filter((x) => x.status === 'run')) {
        for (const dep of f.after) expect(by(rf, dep).order).toBeLessThan(f.order);
      }
    }
  });
  // V5-05 #384
  it('QC waits on every running role and the render names the integrated candidate as its target', () => {
    for (const sig of [{ ambiguous: true }, { testsChanged: true, tdd: true }, { highRisk: true }]) {
      const rf = selectRoleFlow(sig);
      const qc = by(rf, 'QC');
      expect(qc.after.slice().sort()).toEqual(rf.order.filter((r) => r !== 'QC').sort());
      expect(qc.order).toBe(rf.order.length);
      expect(qc.target).toBe('integrated-candidate');
      expect(rf.director.integratesBefore).toBe('QC');
      expect(renderRoleFlow(rf)).toContain('QC(integrated candidate)');
    }
  });
  // V5-05 #384
  it('a stored QC target survives sanitizing and is not invented for other roles', () => {
    const rf = sanitizeRoleFlow(selectRoleFlow({ ambiguous: true }));
    expect(by(rf, 'QC').target).toBe('integrated-candidate');
    expect(rf.flow.filter((f) => f.target).map((f) => f.role)).toEqual(['QC']);
  });
});

describe('useful outcomes versus redundant turns', () => {
  // V5-05 #386
  it('a trivial task spends one turn while an ambiguous high-risk task spends four', () => {
    expect(selectRoleFlow({ trivial: true }).order).toHaveLength(1);
    expect(selectRoleFlow({ ambiguous: true, highRisk: true }).order).toHaveLength(4);
    expect(selectRoleFlow({ trivial: true }).order.length).toBeLessThan(selectRoleFlow({ testsChanged: true }).order.length);
  });
  // V5-05 #386
  it('a role that adds no outcome is skipped with a reason instead of running as an extra turn', () => {
    const rf = selectRoleFlow({});
    expect(rf.order).toEqual(['Implement', 'QC']);
    for (const role of ['BA', 'Tester']) {
      expect(by(rf, role)).toMatchObject({ status: 'skip', order: null, after: [] });
      expect(by(rf, role).reason.length).toBeGreaterThan(5);
    }
    expect(selectRoleFlow({ codeChange: false }).order).not.toContain('Implement');
  });
  // V5-05 #386
  it('a worker cap removes the least useful roles first and keeps Implement', () => {
    const full = selectRoleFlow({ ambiguous: true, testsChanged: true });
    const capped = selectRoleFlow({ ambiguous: true, testsChanged: true, maxWorkers: 2 });
    expect(full.order).toHaveLength(4);
    expect(capped.order).toEqual(['Implement', 'QC']);
    expect(by(capped, 'BA').reason).toBe('root worker cap');
  });
});

describe('route and collaboration schema at persistence', () => {
  // V5-05 #131
  it('sanitizing drops unknown roles, unknown dependencies and extra entries', () => {
    const dirty = { flow: [
      { role: 'Hacker', status: 'run', order: 1, after: [] },
      { role: 'Implement', status: 'bogus', reason: 'x'.repeat(500), order: 1.5, after: ['Ghost', 'BA'] },
      ...ROLES.map((role, i) => ({ role, status: 'run', order: i + 1, after: [] })),
    ] };
    const rf = sanitizeRoleFlow(dirty);
    expect(rf.flow.length).toBeLessThanOrEqual(4);
    expect(rf.flow.every((f) => ROLES.includes(f.role))).toBe(true);
    const impl = rf.flow.find((f) => f.reason.length > 0);
    expect(impl.status).toBe('skip');
    expect(impl.reason.length).toBe(120);
    expect(impl.order).toBeNull();
    expect(impl.after).toEqual(['BA']);
    expect(sanitizeRoleFlow({ flow: 'nope' })).toBeNull();
    expect(sanitizeRoleFlow(null)).toBeNull();
  });
  // V5-05 #131
  it('the same signals always yield the same persisted flow', async () => {
    const c = await setup();
    const sig = { newBehavior: true, tdd: true };
    await setPlan({ ...c, objective: 'o', milestones: [{ id: 'A', title: 'a' }], roleSignals: sig });
    expect(readPlan(c.projectRoot, c.missionId).roleFlow).toEqual(sanitizeRoleFlow(selectRoleFlow(sig)));
  });
});
