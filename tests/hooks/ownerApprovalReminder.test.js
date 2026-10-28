import { describe, it, expect } from 'vitest';
import { classifyTaskSemantics, applyTaskSemantics } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as installed, applyTaskSemantics as applyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { evaluateCompletion, reconcileStaleContract } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const reminder = 'One-shot reminder only: UKit systematic audit Round1 completed targeted/review GREEN; full-verifier allowance remains0 unless owner subsequently explicitly granted one new run. Read /tmp/ukit-release-3470-WPB65qqJ/audit-round1-final.json for checkpoint. Do NOT auto-run verifier/publish, spawn agents, mutate candidate or repeat research. If no explicit new owner allowance arrived, state waiting on allowance and leave work unchanged. This reminder is not authorization.';
const base = { completionEvidence: ['verification-evidence'] };

describe('owner approval reminder is not an order to verify', () => {
  for (const [engine, classify, apply] of [['source', classifyTaskSemantics, applyTaskSemantics], ['installed shared Claude/OMP', installed, applyInstalled]]) {
    it(`${engine}: exact incident reminder owes no verification receipt`, () => {
      const semantic = classify({ promptText: reminder });
      expect(semantic).toMatchObject({ taskKind: 'READ_ONLY' });
      expect(semantic.verificationOnly).not.toBe(true);
      expect(apply(base, semantic).completionEvidence).not.toContain('verification-evidence');
    });
    it(`${engine}: real verification order after reminder still requires evidence`, () => {
      const semantic = classify({ promptText: `${reminder}\nVerify the candidate with yarn vitest run tests/a.test.js.` });
      expect(semantic).toMatchObject({ taskKind: 'READ_ONLY', verificationOnly: true });
      expect(apply(base, semantic).completionEvidence).toContain('verification-evidence');
    });
  }
  it('repeated checkpoint stops do not manufacture verification or source operations', () => {
    const state = { taskInstanceId: 'reminder-A', routeSummary: { executionContract: applyTaskSemantics(base, classifyTaskSemantics({ promptText: reminder })) } };
    for (let i = 0; i < 4; i++) {
      const result = evaluateCompletion({ state, ledger: {} });
      expect(result.continue).toBe(false);
      expect(result.missingEvidence).toEqual([]);
    }
  });
  it('heals the already-stored incident contract before Stop, without rewriting owner state', async () => {
    const state = { contractOrigin: 'classified', taskInstanceId: 'reminder-A', routingContext: { lastExplicitUserPromptText: reminder }, routeSummary: { executionContract: { taskKind: 'READ_ONLY', completionEvidence: ['verification-evidence'] } } };
    const reconciled = await reconcileStaleContract('/unused', state);
    expect(reconciled.routeSummary.executionContract.completionEvidence).not.toContain('verification-evidence');
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['verification-evidence']);
    expect(evaluateCompletion({ state: reconciled, ledger: {} }).continue).toBe(false);
  });
  it.each(['WAITING_FOR_OWNER: full-verifier allowance = 0', 'FAILED_VERIFICATION: full-verifier allowance = 0'])('owned terminal blocker %s survives compaction and repeated Stops without claiming SUCCESS', (detail) => {
    const state = { sessionId: 's', taskInstanceId: 'A', requestKey: 'A', routeSummary: { executionContract: { taskKind: 'MIXED', completionEvidence: ['verification-evidence', 'operation-verification'] } } };
    const ledger = { sessionId: 's', taskInstanceId: 'A', requestKey: 'A', blocker: { detail, visible: true } };
    const start = performance.now();
    let continuationCount = 0;
    for (let i = 0; i < 5; i++) {
      const result = evaluateCompletion({ state: JSON.parse(JSON.stringify(state)), ledger: JSON.parse(JSON.stringify(ledger)) });
      continuationCount += Number(result.continue === true);
      expect(result).toMatchObject({ continue: false, complete: false, outcome: 'blocked' });
      expect(result.reason).toContain('allowance = 0');
    }
    expect(continuationCount).toBe(0);
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it('genuine missing verification stays blocked and a foreign blocker cannot release it', () => {
    const state = { sessionId: 's', taskInstanceId: 'B', requestKey: 'B', routeSummary: { executionContract: { taskKind: 'READ_ONLY', verificationOnly: true, completionEvidence: ['verification-evidence'] } } };
    const result = evaluateCompletion({ state, ledger: { sessionId: 's', taskInstanceId: 'A', blocker: { detail: 'Waiting on owner' } } });
    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('verification-evidence');
  });
});
