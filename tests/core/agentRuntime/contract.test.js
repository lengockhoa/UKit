import { describe, it, expect } from 'vitest';

import {
  CONTRACT_VERSION,
  OPERATION_STATES,
  TERMINAL_STATES,
  validateTransition,
  validateSemanticEvent,
  validateRetry,
  validateEventOrder,
  isTerminal,
} from '../../../src/core/agentRuntime/contract.js';

const CTX = { fencingEpoch: 3, ownerEpoch: 3 };

function chain(states) {
  const results = [];
  for (let i = 1; i < states.length; i += 1) {
    results.push(validateTransition(states[i - 1], states[i], CTX));
  }
  return results;
}

function validEvent(overrides = {}) {
  return {
    eventId: 'evt-1',
    operationId: 'op-1',
    seq: 1,
    eventType: 'operation.started',
    observedAt: '2026-09-25T00:00:00.000Z',
    producerVersion: '3.0.8',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { note: 'ok' },
    ...overrides,
  };
}

describe('contract constants', () => {
  it('exposes versioned state vocabulary', () => {
    expect(CONTRACT_VERSION).toBe(1);
    for (const s of ['queued', 'starting', 'running', 'completed', 'failed', 'cancel_pending', 'cancelled', 'retry_pending', 'recovery_required']) {
      expect(OPERATION_STATES).toContain(s);
    }
    expect(TERMINAL_STATES).toEqual(['completed', 'failed', 'cancelled']);
  });
});

describe('isTerminal', () => {
  it('flags only terminal states', () => {
    expect(isTerminal('completed')).toBe(true);
    expect(isTerminal('failed')).toBe(true);
    expect(isTerminal('cancelled')).toBe(true);
    expect(isTerminal('recovery_required')).toBe(false);
    expect(isTerminal('running')).toBe(false);
    expect(isTerminal('nonsense')).toBe(false);
  });
});

describe('validateTransition', () => {
  it('accepts queued→starting→running→completed', () => {
    for (const r of chain(['queued', 'starting', 'running', 'completed'])) {
      expect(r).toEqual({ ok: true });
    }
  });

  it('accepts cancel path running→cancel_pending→cancelled', () => {
    for (const r of chain(['running', 'cancel_pending', 'cancelled'])) {
      expect(r).toEqual({ ok: true });
    }
  });

  it('accepts bounded retry loop running→retry_pending→running', () => {
    for (const r of chain(['running', 'retry_pending', 'running'])) {
      expect(r).toEqual({ ok: true });
    }
  });

  it('accepts any non-terminal state → recovery_required', () => {
    for (const s of ['queued', 'starting', 'running', 'cancel_pending', 'retry_pending']) {
      expect(validateTransition(s, 'recovery_required', CTX)).toEqual({ ok: true });
    }
  });

  it('recovery_required resolves to exactly one terminal state', () => {
    for (const t of TERMINAL_STATES) {
      expect(validateTransition('recovery_required', t, CTX)).toEqual({ ok: true });
    }
  });

  it('recovery_required never silently re-enters running', () => {
    const r = validateTransition('recovery_required', 'running', CTX);
    expect(r.ok).toBe(false);
    expect(r.code).toBe('invalid_transition');
  });

  it('rejects terminal re-entry', () => {
    const r = validateTransition('completed', 'running', CTX);
    expect(r).toEqual({ ok: false, code: 'terminal_reentry' });
  });

  it('rejects cycles that re-enter a terminal state', () => {
    expect(validateTransition('failed', 'queued', CTX)).toEqual({ ok: false, code: 'terminal_reentry' });
    expect(validateTransition('cancelled', 'starting', CTX)).toEqual({ ok: false, code: 'terminal_reentry' });
  });

  it('rejects regression running→queued as invalid_transition', () => {
    const r = validateTransition('running', 'queued', CTX);
    expect(r).toEqual({ ok: false, code: 'invalid_transition' });
  });

  it('rejects skips and backwards moves', () => {
    expect(validateTransition('queued', 'running', CTX).ok).toBe(false);
    expect(validateTransition('starting', 'completed', CTX).ok).toBe(false);
  });

  it('rejects unknown states', () => {
    expect(validateTransition('bogus', 'running', CTX)).toEqual({ ok: false, code: 'unknown_state' });
    expect(validateTransition('running', 'bogus', CTX)).toEqual({ ok: false, code: 'unknown_state' });
  });

  it('rejects stale fencing epoch', () => {
    const r = validateTransition('queued', 'starting', { fencingEpoch: 2, ownerEpoch: 3 });
    expect(r).toEqual({ ok: false, code: 'stale_owner' });
  });

  it('rejects missing fencing epoch', () => {
    const r = validateTransition('queued', 'starting', {});
    expect(r.ok).toBe(false);
    expect(r.code).toBe('stale_owner');
  });
});

describe('validateSemanticEvent', () => {
  it('accepts a well-formed envelope', () => {
    expect(validateSemanticEvent(validEvent())).toEqual({ ok: true });
  });

  it('rejects malformed event without throwing', () => {
    const { seq, ...noSeq } = validEvent();
    const r = validateSemanticEvent(noSeq);
    expect(r.ok).toBe(false);
    expect(typeof r.code).toBe('string');
  });

  it('rejects missing required fields', () => {
    for (const field of ['eventId', 'operationId', 'eventType', 'observedAt', 'producerVersion', 'privacyClass']) {
      const e = validEvent();
      delete e[field];
      expect(validateSemanticEvent(e).ok).toBe(false);
    }
  });

  it('rejects non-integer or negative seq', () => {
    expect(validateSemanticEvent(validEvent({ seq: 1.5 })).ok).toBe(false);
    expect(validateSemanticEvent(validEvent({ seq: -1 })).ok).toBe(false);
    expect(validateSemanticEvent(validEvent({ seq: '1' })).ok).toBe(false);
  });

  it('rejects wrong contractVersion', () => {
    const r = validateSemanticEvent(validEvent({ contractVersion: 99 }));
    expect(r).toEqual({ ok: false, code: 'unsupported_contract_version' });
  });

  it('rejects non-array artifactRefs and oversized safePayload', () => {
    expect(validateSemanticEvent(validEvent({ artifactRefs: 'x' })).ok).toBe(false);
    const big = 'x'.repeat(64 * 1024);
    expect(validateSemanticEvent(validEvent({ safePayload: { blob: big } })).ok).toBe(false);
  });

  it('rejects non-object input without throwing', () => {
    for (const bad of [null, undefined, 42, 'evt', []]) {
      const r = validateSemanticEvent(bad);
      expect(r.ok).toBe(false);
    }
  });
});

describe('validateEventOrder', () => {
  const cursor = () => ({ lastSeq: 0, seenEventIds: new Set() });

  it('accepts ordered events seq 1..3 and reaches terminal once', () => {
    const c = cursor();
    const states = ['queued', 'starting', 'running', 'completed'];
    for (let i = 1; i <= 3; i += 1) {
      const e = validEvent({ eventId: `evt-${i}`, seq: i });
      expect(validateSemanticEvent(e)).toEqual({ ok: true });
      expect(validateEventOrder(e, c)).toEqual({ ok: true });
      expect(validateTransition(states[i - 1], states[i], CTX)).toEqual({ ok: true });
    }
    expect(isTerminal('completed')).toBe(true);
  });

  it('treats duplicate eventId or duplicate seq as idempotent no-op', () => {
    const c = cursor();
    const first = validEvent({ eventId: 'evt-1', seq: 1 });
    expect(validateEventOrder(first, c)).toEqual({ ok: true });

    // same eventId replayed
    expect(validateEventOrder(validEvent({ eventId: 'evt-1', seq: 1 }), c))
      .toEqual({ ok: true, duplicate: true });
    // different eventId but already-seen seq
    expect(validateEventOrder(validEvent({ eventId: 'evt-1b', seq: 1 }), c))
      .toEqual({ ok: true, duplicate: true });

    // cursor did not advance; no second terminal reachable
    expect(c.lastSeq).toBe(1);
    expect(validateTransition('completed', 'running', CTX))
      .toEqual({ ok: false, code: 'terminal_reentry' });
  });

  it('rejects out-of-order / future seq (gap)', () => {
    const c = cursor();
    expect(validateEventOrder(validEvent({ eventId: 'evt-1', seq: 1 }), c)).toEqual({ ok: true });
    expect(validateEventOrder(validEvent({ eventId: 'evt-2', seq: 2 }), c)).toEqual({ ok: true });
    // seq 5 after seq 2 — gap is never silently reordered
    expect(validateEventOrder(validEvent({ eventId: 'evt-5', seq: 5 }), c))
      .toEqual({ ok: false, code: 'out_of_order' });
    expect(c.lastSeq).toBe(2);
  });

  it('rejects malformed cursor without throwing', () => {
    for (const bad of [null, undefined, {}, { lastSeq: 'x' }, { lastSeq: -1 }]) {
      const r = validateEventOrder(validEvent(), bad);
      expect(r.ok).toBe(false);
      expect(typeof r.code).toBe('string');
    }
  });
});

describe('recovery_required resolution (case 10)', () => {
  it('enters recovery_required on ambiguous side-effect, resolves to exactly one terminal', () => {
    // op with side_effect_class 'unknown' mid-flight: crash → recovery_required
    expect(validateTransition('running', 'recovery_required', CTX)).toEqual({ ok: true });
    // explicit resolution to a terminal state is accepted
    expect(validateTransition('recovery_required', 'completed', CTX)).toEqual({ ok: true });
    expect(validateTransition('recovery_required', 'failed', CTX)).toEqual({ ok: true });
    // direct retry from recovery_required is rejected — no silent re-entry
    expect(validateTransition('recovery_required', 'running', CTX).ok).toBe(false);
    expect(validateTransition('recovery_required', 'retry_pending', CTX).ok).toBe(false);
    // and unsafe class cannot auto-retry either
    expect(validateRetry('unknown', 2, { maxAttempts: 3 }))
      .toEqual({ ok: false, code: 'retry_unsafe' });
  });
});

describe('validateRetry', () => {
  const policy = { maxAttempts: 3 };

  it('allows first attempt for every class', () => {
    for (const c of ['pure', 'read_only', 'idempotent_write', 'write', 'network', 'destructive', 'unknown']) {
      expect(validateRetry(c, 1, policy)).toEqual({ ok: true });
    }
  });

  it('allows bounded auto-retry for safe classes', () => {
    for (const c of ['pure', 'read_only', 'idempotent_write']) {
      expect(validateRetry(c, 2, policy)).toEqual({ ok: true });
    }
  });

  it('rejects unsafe retry for write class', () => {
    expect(validateRetry('write', 2, policy)).toEqual({ ok: false, code: 'retry_unsafe' });
  });

  it('rejects unsafe retry for network/destructive/unknown classes', () => {
    for (const c of ['network', 'destructive', 'unknown', 'anything-else']) {
      expect(validateRetry(c, 2, policy)).toEqual({ ok: false, code: 'retry_unsafe' });
    }
  });

  it('rejects attempts beyond policy maxAttempts', () => {
    const r = validateRetry('pure', 4, policy);
    expect(r).toEqual({ ok: false, code: 'retry_exhausted' });
  });

  it('rejects invalid attempt numbers', () => {
    expect(validateRetry('pure', 0, policy).ok).toBe(false);
    expect(validateRetry('pure', 'x', policy).ok).toBe(false);
  });
});
