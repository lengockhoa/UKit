import { describe, it, expect } from 'vitest';
import {
  EXECUTION_MODE_ORDER,
  ROUTE_EFFORTS,
  resolveModelTier,
} from '../../src/core/executionContracts.js';
import {
  buildRouteSummary,
  validateResolvedRoute,
} from '../../src/index/taskRouting.js';

// SPEC §5 FR-001/FR-002: decision table v2 — (executionMode, riskFloor,
// hostCapabilities) → {tier, effort, advisoryOnly}. Deterministic: no registry,
// no leases, no outbound calls (V3_RESHAPE §5).
describe('resolveModelTier — decision table v2', () => {
  const fullCaps = { canBindModel: true, canBindEffort: true };

  it('resolves the base tier and effort for a normal-risk route', () => {
    expect(resolveModelTier({
      executionMode: 'local-fix',
      riskFloor: { floor: 'none' },
      hostCapabilities: fullCaps,
    })).toEqual({ tier: 'code', effort: 'medium', advisoryOnly: false });
  });

  it('escalates one band on a high-risk floor, capped at smart, effort high', () => {
    // review-release is already smart — the cap must hold, no overflow.
    expect(resolveModelTier({
      executionMode: 'review-release',
      riskFloor: { floor: 'high-risk' },
      hostCapabilities: fullCaps,
    })).toEqual({ tier: 'smart', effort: 'high', advisoryOnly: false });
    // lite → code on high-risk.
    expect(resolveModelTier({
      executionMode: 'tiny-fix',
      riskFloor: { floor: 'high-risk' },
      hostCapabilities: fullCaps,
    })).toEqual({ tier: 'code', effort: 'high', advisoryOnly: false });
    // code → smart on high-risk.
    expect(resolveModelTier({
      executionMode: 'local-build',
      riskFloor: { floor: 'high-risk' },
      hostCapabilities: fullCaps,
    })).toEqual({ tier: 'smart', effort: 'high', advisoryOnly: false });
  });

  it('returns nulls + advisoryOnly for an unknown execution mode', () => {
    expect(resolveModelTier({
      executionMode: 'warp',
      riskFloor: { floor: 'none' },
      hostCapabilities: fullCaps,
    })).toEqual({ tier: null, effort: null, advisoryOnly: true });
  });

  it('marks the decision advisoryOnly when host capabilities are missing', () => {
    const resolved = resolveModelTier({
      executionMode: 'local-fix',
      riskFloor: { floor: 'none' },
    });
    expect(resolved.advisoryOnly).toBe(true);
    expect(resolved.tier).toBe('code');
    expect(resolved.effort).toBe('medium');
  });

  it('marks advisoryOnly when the host cannot bind model or effort', () => {
    for (const hostCapabilities of [
      { canBindModel: false, canBindEffort: true },
      { canBindModel: true, canBindEffort: false },
      { canBindModel: false, canBindEffort: false },
    ]) {
      const resolved = resolveModelTier({
        executionMode: 'local-fix',
        riskFloor: { floor: 'none' },
        hostCapabilities,
      });
      expect(resolved.advisoryOnly, JSON.stringify(hostCapabilities)).toBe(true);
      expect(resolved.tier).toBe('code');
    }
  });

  it('treats missing or unknown riskFloor as none', () => {
    for (const riskFloor of [undefined, null, {}, { floor: 'bogus' }]) {
      expect(resolveModelTier({
        executionMode: 'local-fix',
        riskFloor,
        hostCapabilities: fullCaps,
      })).toEqual({ tier: 'code', effort: 'medium', advisoryOnly: false });
    }
  });

  it('maps every contract mode to a tier inside ROUTE_EFFORTS vocabulary', () => {
    expect(ROUTE_EFFORTS).toEqual(new Set(['low', 'medium', 'high']));
    for (const executionMode of EXECUTION_MODE_ORDER) {
      const resolved = resolveModelTier({ executionMode, hostCapabilities: fullCaps });
      expect(resolved.tier).not.toBeNull();
      expect(ROUTE_EFFORTS.has(resolved.effort)).toBe(true);
      expect(resolved.advisoryOnly).toBe(false);
    }
  });
});

// FR-002: the resolved route emits execution.effort resolved via the v2 table.
describe('execution.effort emission (FR-002)', () => {
  const stageOnSummary = (overrides = {}) => buildRouteSummary({
    routingContext: {
      taskType: 'simple',
      intentMode: null,
      executionMode: 'local-fix',
      promptText: 'fix the typo in the label',
      lastExplicitUserPromptText: 'fix the typo in the label',
      ...overrides.routingContext,
    },
    routeSchemaStage: 'shadow',
    ...overrides,
  });

  it('emits execution.effort in ROUTE_EFFORTS and passes validation', () => {
    const summary = stageOnSummary();
    expect(ROUTE_EFFORTS.has(summary.execution.effort)).toBe(true);
    expect(summary.execution.effort).toBe('medium');
    expect(summary.execution.modelTier).toBe('code');
    expect(validateResolvedRoute(summary).valid).toBe(true);
  });

  it('escalates execution.modelTier and effort on a high-risk floor', () => {
    const summary = stageOnSummary({
      routingContext: {
        executionMode: 'local-build',
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042_drop_sessions.sql',
      },
      runtimeConfig: { routing: { rigor: { stage: 'shadow' } } },
    });
    expect(summary.riskFloor.floor).toBe('high-risk');
    expect(summary.execution.modelTier).toBe('smart');
    expect(summary.execution.effort).toBe('high');
    expect(validateResolvedRoute(summary).valid).toBe(true);
  });

  it('emits null effort for a modeless route and still validates', () => {
    const summary = stageOnSummary({
      routingContext: { executionMode: null },
    });
    expect(summary.execution.effort).toBeNull();
    expect(summary.execution.modelTier).toBeNull();
    expect(validateResolvedRoute(summary).valid).toBe(true);
  });

  it('validator accepts every effort value and rejects unknown ones', () => {
    for (const effort of ['low', 'medium', 'high', null]) {
      const route = JSON.parse(JSON.stringify(stageOnSummary()));
      route.execution.effort = effort;
      expect(validateResolvedRoute(route).valid, `effort=${effort}`).toBe(true);
    }
    const bad = JSON.parse(JSON.stringify(stageOnSummary()));
    bad.execution.effort = 'extreme';
    const result = validateResolvedRoute(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.startsWith('execution.effort'))).toBe(true);
  });
});
