import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
const state = (kind = 'CODE_IMPLEMENTATION') => ({ sessionId: 'source-session', taskInstanceId: 'source-task', requestKey: 'source-request', routingContext: { mutationOrder: true }, routeSummary: { executionMode: 'shared-edit', expectedSourceFiles: ['src/target.js'], executionContract: { taskKind: kind, completionEvidence: ['write-evidence', 'verification-evidence', ...(kind === 'MIXED' ? ['operation-verification'] : [])] } } });
const ledger = (file, verificationSucceeded = false) => ({ sessionId: 'source-session', sessionKey: 'source-session', taskInstanceId: 'source-task', requestKey: 'source-request', writeSucceeded: Boolean(file), verificationSucceeded, bankedWrites: file ? { [crypto.createHash('sha256').update(file).digest('hex').slice(0, 16)]: true } : {}, receipts: [] });
describe('semantic task categories preserve source obligations', () => {
  it('read-only scoped observation needs the requested target but no artificial write', () => {
    const readOnly = state('READ_ONLY');
    readOnly.routeSummary.executionContract.completionEvidence = ['impact-evidence'];
    expect(evaluateCompletion({ state: readOnly, ledger: { ...ledger(null), sourceSucceeded: true, sourceFiles: ['scratch.js'] } }).complete).not.toBe(true);
    expect(evaluateCompletion({ state: readOnly, ledger: { ...ledger(null), sourceSucceeded: true, sourceFiles: ['src/target.js'] } }).complete).toBe(true);
  });
  it('missing source write remains incomplete', () => expect(evaluateCompletion({ state: state(), ledger: ledger(null, true) }).complete).not.toBe(true));
  it('missing verification remains incomplete', () => expect(evaluateCompletion({ state: state(), ledger: ledger('src/target.js') }).complete).not.toBe(true));
  it('dummy unrelated write cannot satisfy the requested source scope', () => expect(evaluateCompletion({ state: state(), ledger: ledger('scratch.js', true) }).complete).not.toBe(true));
  it('targeted banked write plus verification can complete', () => expect(evaluateCompletion({ state: state(), ledger: ledger('src/target.js', true) }).complete).toBe(true));
  it('mixed source proof alone cannot satisfy operation obligations', () => expect(evaluateCompletion({ state: state('MIXED'), ledger: ledger('src/target.js', true) }).complete).not.toBe(true));
  it('mixed completion requires both native operation proof and source proof', () => {
    const mixed = state('MIXED');
    mixed.routeSummary.executionContract.operationGoal = { domain: 'scheduled-job', scope: 'session:source-session', target: 'abcd1234', desiredState: 'absent', completionSemantics: 'execute-and-verify' };
    const proof = (role, sequence) => ({ success: true, toolUseId: `native-${role}`, taskInstanceId: 'source-task', sessionKey: 'source-session', sequence,
      operation: { domain: 'scheduled-job', scope: 'session:source-session', role, target: role === 'mutation' ? 'abcd1234' : null,
        ...(role === 'state' ? { state: 'absent', presentTargets: [], complete: true } : {}) } });
    const operationBank = { attempt: { mutation: proof('mutation', 1) }, observation: { state: proof('state', 2) } };
    expect(evaluateCompletion({ state: mixed, ledger: { ...ledger(null), operationBank } }).complete).not.toBe(true);
    expect(evaluateCompletion({ state: mixed, ledger: { ...ledger('src/target.js', true), operationBank } }).complete).toBe(true);
  });
  it.each(['create', 'review', 'neutral'])('handoff phase %s cannot release an explicit source obligation', (phase) => {
    expect(evaluateCompletion({ state: state(), ledger: ledger(null), phase }).complete).not.toBe(true);
    expect(evaluateCompletion({ state: state(), ledger: ledger(null), phase }).gateRelease).not.toBe('planning-only');
  });
  it('foreign task evidence cannot satisfy source obligations', () => expect(evaluateCompletion({ state: state(), ledger: { ...ledger('src/target.js', true), taskInstanceId: 'previous-task' } }).complete).not.toBe(true));
});
