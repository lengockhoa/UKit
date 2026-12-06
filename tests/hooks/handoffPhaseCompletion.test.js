import { describe, it, expect } from 'vitest';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

describe('non-gated mode warning precision (Defect 2)', () => {
  const st = { sessionId: 'n', requestKey: 'r', source: 'skill-router', routeSummary: { line: 'task=review-release', executionMode: 'review-release', executionContract: { completionEvidence: ['verification-evidence'], modelTier: 'smart' } } };
  it('no write attempted → advisory wording, not the gate message', () => {
    const r = evaluateCompletion({ state: st, ledger: {} });
    expect(r.continue).toBe(false);
    expect(r.gateRelease).toBe('advisory-no-write');
    expect(r.reason).not.toMatch(/missing verification-evidence/);
  });
  it('a write without verification keeps the gate message', () => {
    const r = evaluateCompletion({ state: st, ledger: { writeAttempted: true, writeSucceeded: true, receipts: [{ kind: 'write', file: 'src/a.js' }] } });
    expect(r.reason).toMatch(/missing verification-evidence/);
  });
});
