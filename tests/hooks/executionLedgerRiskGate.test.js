import { describe, it, expect } from 'vitest';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// TASK-005 / SPEC §5 FR-006 — Stop-gate re-check on high risk escalation (M01.4' tail).
// When the persisted route carries `riskEscalation.level === 'high'`, requiredEvidence
// must additionally demand 'verification-evidence' — even when the route's own contract
// only asks for write evidence (e.g. tiny-fix). The ledger reads the route state it
// already loads: no config read, no new I/O. Absent/malformed/non-high fields are a no-op.
// C48 FR-004: a persisted `stage: 'shadow'` suppresses the demand (advisory only);
// 'canary'/'default' enforce, and a missing or malformed stage fails closed (enforcing)
// so pre-C48 records keep re-verifying until re-stamped.

const TINY_FIX_STATE = {
  requestKey: 'req-risk-gate',
  routeSummary: {
    executionMode: 'tiny-fix',
    executionContract: { completionEvidence: ['write-evidence'] },
    completionState: { missingEvidence: ['write-evidence'] },
  },
};

const WRITE_DONE_LEDGER = {
  requestKey: 'req-risk-gate',
  writeSucceeded: true,
};

function stateWithEscalation(riskEscalation) {
  return {
    ...TINY_FIX_STATE,
    routeSummary: { ...TINY_FIX_STATE.routeSummary, riskEscalation },
  };
}

describe('FR-006: high risk escalation re-checks verification at Stop', () => {
  it('high escalation adds verification-evidence to the required set', () => {
    const state = stateWithEscalation({ level: 'high', sources: ['risk-floor'] });
    const result = evaluateCompletion({ state, ledger: WRITE_DONE_LEDGER });

    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('verification-evidence');
    expect(result.missingEvidence).not.toContain('write-evidence');
  });

  it('a satisfied verification releases the high-escalation route', () => {
    const state = stateWithEscalation({ level: 'high', sources: ['risk-floor'] });
    const result = evaluateCompletion({
      state,
      ledger: { ...WRITE_DONE_LEDGER, verificationSucceeded: true },
    });

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
    expect(result.missingEvidence).toEqual([]);
  });

  it('absent riskEscalation leaves the required set unchanged (backward compat)', () => {
    const result = evaluateCompletion({ state: TINY_FIX_STATE, ledger: WRITE_DONE_LEDGER });

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
    expect(result.missingEvidence).toEqual([]);
  });

  it('elevated level does not add verification-evidence', () => {
    const state = stateWithEscalation({ level: 'elevated', sources: ['stuck-risk'] });
    const result = evaluateCompletion({ state, ledger: WRITE_DONE_LEDGER });

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
    expect(result.missingEvidence).toEqual([]);
  });

  it('a malformed riskEscalation field is ignored without throwing', () => {
    const state = stateWithEscalation('high');
    let result;
    expect(() => {
      result = evaluateCompletion({ state, ledger: WRITE_DONE_LEDGER });
    }).not.toThrow();

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
    expect(result.missingEvidence).toEqual([]);
  });

  it('stage shadow suppresses the verification-evidence demand (advisory only)', () => {
    const state = stateWithEscalation({ level: 'high', sources: ['risk-floor'], stage: 'shadow' });
    const result = evaluateCompletion({ state, ledger: WRITE_DONE_LEDGER });

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
    expect(result.missingEvidence).not.toContain('verification-evidence');
    expect(result.missingEvidence).toEqual([]);
  });

  it.each(['canary', 'default'])('stage %s still enforces the verification-evidence demand', (stage) => {
    const state = stateWithEscalation({ level: 'high', sources: ['risk-floor'], stage });
    const result = evaluateCompletion({ state, ledger: WRITE_DONE_LEDGER });

    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('verification-evidence');
  });

  it.each(['loud', 42])('a malformed stage %p fails closed — still enforces', (stage) => {
    const state = stateWithEscalation({ level: 'high', sources: ['risk-floor'], stage });
    let result;
    expect(() => {
      result = evaluateCompletion({ state, ledger: WRITE_DONE_LEDGER });
    }).not.toThrow();

    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('verification-evidence');
  });
});
