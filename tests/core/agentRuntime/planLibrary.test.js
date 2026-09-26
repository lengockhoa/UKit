import { describe, it, expect } from 'vitest';
import { listPlanIds, loadPlan, loadPlanLibrary } from '../../../src/core/agentRuntime/planLibrary.js';

describe('planLibrary', () => {
  it('lists the shipped seed plans', () => {
    const ids = listPlanIds();
    expect(ids).toContain('bugfix-loop');
    expect(ids).toContain('handoff-review-batch');
    expect(ids).toContain('release-check');
  });

  it('compiles every seed plan into a ValidatedPlan with a stable irHash', () => {
    const catalog = loadPlanLibrary();
    for (const [id, entry] of Object.entries(catalog)) {
      expect(entry.ok, `${id} failed to compile: ${JSON.stringify(entry.errors)}`).toBe(true);
      expect(entry.plan.nodes.size).toBeGreaterThan(0);
      expect(entry.plan.order.length).toBe(entry.plan.nodes.size);
      expect(entry.plan.entryNodes.length).toBeGreaterThan(0);
      expect(entry.planVersion ?? entry.plan.planVersion).toMatch(/^[0-9a-f]{16}$/);
      expect(entry.irHash).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it('irHash is deterministic across loads (replay determinism of the artifact)', () => {
    const a = loadPlan('bugfix-loop');
    const b = loadPlan('bugfix-loop');
    expect(a.ok && b.ok).toBe(true);
    expect(a.irHash).toBe(b.irHash);
    expect(a.plan.planVersion).toBe(b.plan.planVersion);
  });

  it('escalate node of handoff-review-batch is terminal-side of the BRANCH', () => {
    const entry = loadPlan('handoff-review-batch');
    expect(entry.ok).toBe(true);
    const gate = entry.plan.nodes.get('gate');
    expect(gate.op).toBe('BRANCH');
    expect(entry.plan.nodes.get('escalate').op).toBe('ESCALATE');
    expect(Object.values(gate.branches)).toContain('escalate');
  });

  it('rejects a bad plan id and a missing plan without throwing', () => {
    expect(loadPlan('../escape')).toEqual({ ok: false, errors: [{ code: 'invalid_plan_id', planId: '../escape' }] });
    const missing = loadPlan('no-such-plan');
    expect(missing.ok).toBe(false);
    expect(missing.errors[0].code).toBe('plan_not_found');
  });
});
