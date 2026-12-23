import { describe, expect, it } from 'vitest';
import { DECISION_REGISTRY, createDecisionRegistry, validateRegistry } from '../../src/decision/registry.js';

describe('advisory-only decision keys are explicit', () => {
  const advisory = DECISION_REGISTRY.filter((e) => e.applyClass === 'advisory');
  it('every advisory key is counted: 25 keys are advisory and each declares advisoryReason', () => {
    expect(advisory).toHaveLength(25);
    for (const e of advisory) expect(e.advisoryReason.length).toBeGreaterThan(10);
  });
  it('apply keys carry no advisoryReason requirement and registry is valid', () => {
    expect(validateRegistry().valid).toBe(true);
  });
  it('rejects an advisory entry without advisoryReason', () => {
    const bad = { ...advisory[0], decisionKey: 'x.y.v1', advisoryReason: undefined };
    const r = createDecisionRegistry([bad]).validateRegistry();
    expect(r.valid).toBe(false);
    expect(r.errors.join()).toMatch(/advisoryReason/);
  });
});
