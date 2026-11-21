import { describe, it, expect } from 'vitest';
import { normalizeEvaluatorStdout, coordinateStopDecisions } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

// A released blocked task is not a completed task. Transport must not erase the
// evaluator's outcome; independent executable work still owns continuation.
describe('blocked completion outcome survives Stop coordination', () => {
  const message = 'UKit stopped automatic recovery: the requested action was refused before execution.';
  const completion = () => normalizeEvaluatorStdout(JSON.stringify({ systemMessage: message, outcome: 'blocked', complete: false }));

  it('preserves the structured blocked outcome, not a fabricated completion', () => {
    expect(completion()).toMatchObject({ kind: 'advisory', outcome: 'blocked', complete: false });
    expect(coordinateStopDecisions({ completion: completion() })).toMatchObject({
      decision: null, blockedOutcome: true, systemMessage: message,
    });
  });

  it('does not release an independent handoff obligation or an infrastructure failure', () => {
    const handoff = { kind: 'block', reason: 'Independent TASK-002 is ready; continue it.' };
    expect(coordinateStopDecisions({ completion: completion(), handoff })).toMatchObject({ decision: 'block', policyOwner: 'handoff-cursor' });
    expect(coordinateStopDecisions({ completion: completion(), failures: { completion: 'unavailable evaluator' } })).toMatchObject({ decision: 'block', policyOwner: 'fail-closed' });
  });

  it('does not reinterpret an ordinary advisory as a blocker', () => {
    const merged = coordinateStopDecisions({ completion: normalizeEvaluatorStdout(JSON.stringify({ systemMessage: 'Review advisory only.' })) });
    expect(merged.decision).toBeNull();
    expect(merged.blockedOutcome).not.toBe(true);
  });
});

describe('R6-1 WAIT outcome propagation', () => {
  it('a WAIT release carries waitingOn into the merged decision (never complete, never blocked)', () => {
    const completion = normalizeEvaluatorStdout(JSON.stringify({ systemMessage: 'UKit WAIT: background job bx1 is pending.', outcome: 'waiting', complete: false, waitingOn: 'bx1' }));
    expect(completion).toMatchObject({ kind: 'advisory', outcome: 'waiting', waitingOn: 'bx1' });
    const merged = coordinateStopDecisions({ completion });
    expect(merged.decision).toBeNull();
    expect(merged.waitingOn).toBe('bx1');
    expect(merged.blockedOutcome).not.toBe(true);
  });
  it('a plain advisory has no waitingOn', () => {
    const merged = coordinateStopDecisions({ completion: normalizeEvaluatorStdout(JSON.stringify({ systemMessage: 'note' })) });
    expect(merged.waitingOn).toBeUndefined();
  });
});
