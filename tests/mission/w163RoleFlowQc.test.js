// @test-size small
// V5-05 wave 16 (N=3): QC runs on the integrated candidate, and a Director-owned plan persists the role flow.
import { describe, expect, it } from 'vitest';
import { selectRoleFlow, renderRoleFlow, sanitizeRoleFlow } from '../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';

const by = (rf, role) => rf.flow.find((f) => f.role === role);
describe('V5-05 QC target is the integrated candidate', () => {
  // V5-05 #384
  it('QC waits for every other running role, targets the integrated candidate and is integrated by the Director first', () => {
    const rf = selectRoleFlow({ newBehavior: true, testsChanged: true });
    expect(by(rf, 'QC')).toMatchObject({ status: 'run', target: 'integrated-candidate', after: ['BA', 'Implement', 'Tester'] });
    expect(rf.director.integratesBefore).toBe('QC');
    expect(rf.order.at(-1)).toBe('QC');
  });

  // V5-05 #384
  it('a trivial task has no QC worker and therefore no worker-output QC target', () => {
    const rf = selectRoleFlow({ trivial: true });
    expect(by(rf, 'QC')).toMatchObject({ status: 'skip', reason: 'trivial task: Director verifies directly' });
    expect(by(rf, 'QC').target).toBeUndefined();
  });

  // V5-05 #384
  it('the target survives the persistence boundary and the rendered line says integrated candidate', () => {
    const rf = selectRoleFlow({ ambiguous: true });
    const back = sanitizeRoleFlow(JSON.parse(JSON.stringify(rf)));
    expect(by(back, 'QC').target).toBe('integrated-candidate');
    expect(renderRoleFlow(back)).toContain('QC(integrated candidate)');
  });

  // V5-05 #384
  it('a root worker cap never drops QC in favour of running it on an individual worker output', () => {
    const rf = selectRoleFlow({ newBehavior: true, testsChanged: true, maxWorkers: 2 });
    expect(rf.order).toEqual(['Implement', 'QC']);
    expect(by(rf, 'QC').after).toEqual(['Implement']);
  });
});

describe('V5-05 #190 a stored flow cannot redirect QC', () => {
  it('QC aimed at one worker comes back on the integrated candidate; no other role carries a target', () => {
    const stored = JSON.parse(JSON.stringify(selectRoleFlow({ newBehavior: true, testsChanged: true })));
    by(stored, 'QC').target = 'worker-2-output';
    by(stored, 'Implement').target = 'integrated-candidate';
    const back = sanitizeRoleFlow(stored);
    expect(by(back, 'QC').target).toBe('integrated-candidate');
    expect(by(back, 'Implement').target).toBeUndefined();
    delete by(stored, 'QC').target;
    expect(by(sanitizeRoleFlow(stored), 'QC').target).toBe('integrated-candidate');
  });
});
