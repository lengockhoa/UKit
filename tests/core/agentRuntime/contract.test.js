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
  validateTaskContract,
  validateResultEnvelope,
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
  it('starting → failed is legal (spawn-throw recovery, C92-E-02); cancel-before-spawn routes via cancel_pending', () => {
    // A spawnImpl throw while 'starting' must reach the failed terminal —
    // without this edge the op strands non-terminal (journal says only
    // 'starting') and close() treats it as a live child.
    expect(validateTransition('starting', 'failed', CTX)).toEqual({ ok: true });
    // Cancel-before-spawn stays on the documented route starting →
    // cancel_pending → cancelled; a direct 'cancelled' edge is not legal.
    expect(validateTransition('starting', 'cancel_pending', CTX)).toEqual({ ok: true });
    expect(validateTransition('starting', 'cancelled', CTX).ok).toBe(false);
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

// --- TASK-C89-003: TaskContract v1 / ResultEnvelope v1 (SPEC §4–5) --------
// These validators return the frozen `{valid, errors[]}` contract — distinct
// from the `{ok, code}` state-machine validators above.

const VALID_CONTRACT = {
  version: 1,
  id: 'task-1',
  objective: 'summarize the evidence report',
  scope: { include: ['src/**'], exclude: [] },
  constraints: ['no network access'],
  expectedOutput: 'result-envelope',
  role: 'retriever',
};

describe('validateTaskContract', () => {
  it('accepts a minimal valid contract', () => {
    const r = validateTaskContract(VALID_CONTRACT);
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it('accepts optional fields incl. provenance-keyed knownFacts', () => {
    const r = validateTaskContract({
      ...VALID_CONTRACT,
      knownFacts: [{ statement: 'baseline at HEAD x', source: 'user' }],
      evidenceRequirement: 'artifact-refs',
      contextMode: 'curated',
      capabilities: ['read'],
      writeScope: { include: ['src/**'], exclude: ['secrets/**'] },
      budgetClass: 'small',
      stopConditions: ['budget exhausted'],
    });
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it.each([null, undefined, 'x', 3, [], true])(
    'rejects non-object input %p',
    (v) => {
      const r = validateTaskContract(v);
      expect(r.valid).toBe(false);
      expect(r.errors.length).toBeGreaterThan(0);
    },
  );

  it.each([0, 2, '1'])('rejects version %p (envelope schema is v1)', (v) => {
    const r = validateTaskContract({ ...VALID_CONTRACT, version: v });
    expect(r.valid).toBe(false);
    expect(r.errors.join(' ')).toMatch(/version/);
  });

  it.each(['id', 'objective', 'scope', 'constraints', 'expectedOutput', 'role'])(
    'rejects when required field %s is missing',
    (field) => {
      const contract = { ...VALID_CONTRACT };
      delete contract[field];
      const r = validateTaskContract(contract);
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toContain(field);
    },
  );

  it('rejects an unknown top-level key (closed v1 schema)', () => {
    const r = validateTaskContract({ ...VALID_CONTRACT, extraField: true });
    expect(r.valid).toBe(false);
    expect(r.errors.join(' ')).toMatch(/extraField|unknown/i);
  });

  it('rejects non-enum role and contextMode outside v1 modes', () => {
    expect(validateTaskContract({ ...VALID_CONTRACT, role: 'god' }).valid).toBe(false);
    expect(validateTaskContract({ ...VALID_CONTRACT, contextMode: 'fork' }).valid).toBe(false);
    expect(validateTaskContract({ ...VALID_CONTRACT, contextMode: 'fork_unavailable' }).valid).toBe(true);
  });

  it('rejects scope.include/exclude entries that are not strings', () => {
    expect(
      validateTaskContract({ ...VALID_CONTRACT, scope: { include: [1] } }).valid,
    ).toBe(false);
    expect(
      validateTaskContract({ ...VALID_CONTRACT, scope: 'src' }).valid,
    ).toBe(false);
  });

  it('rejects knownFacts without per-fact provenance source', () => {
    const r = validateTaskContract({
      ...VALID_CONTRACT,
      knownFacts: [{ statement: 'externally supplied' }],
    });
    expect(r.valid).toBe(false);
    expect(r.errors.join(' ')).toMatch(/knownFacts/);
  });
});

const VALID_ENVELOPE = {
  version: 1,
  status: 'partial',
  summary: 'covered 2 of 3 files',
  claims: [
    { statement: 'a.ts is the owner', evidenceRefs: [{ path: 'a.txt', sha256: 'a'.repeat(64), runId: 'run-1' }] },
  ],
  evidenceRefs: [],
  artifactRefs: [],
  unresolved: [{ reason: 'missing_input' }],
  provenance: { producer: 'subagent' },
};

describe('validateResultEnvelope', () => {
  it('accepts a valid envelope for every status in the v1 enum', () => {
    for (const status of [
      'complete', 'partial', 'blocked', 'needs_context',
      'needs_capability', 'needs_delegation', 'needs_review', 'failed',
    ]) {
      const r = validateResultEnvelope({ ...VALID_ENVELOPE, status });
      expect(r.valid).toBe(true);
      expect(r.errors).toEqual([]);
    }
  });

  it.each([null, undefined, 'x', 3, []])('rejects non-object input %p', (v) => {
    expect(validateResultEnvelope(v).valid).toBe(false);
  });

  it('rejects unknown status and wrong version', () => {
    expect(
      validateResultEnvelope({ ...VALID_ENVELOPE, status: 'done' }).valid,
    ).toBe(false);
    expect(
      validateResultEnvelope({ ...VALID_ENVELOPE, version: 2 }).valid,
    ).toBe(false);
  });

  it.each(['status', 'summary', 'claims', 'evidenceRefs', 'artifactRefs', 'unresolved', 'provenance'])(
    'rejects when required field %s is missing',
    (field) => {
      const env = { ...VALID_ENVELOPE };
      delete env[field];
      const r = validateResultEnvelope(env);
      expect(r.valid).toBe(false);
      expect(r.errors.join(' ')).toContain(field);
    },
  );

  it('rejects a claim missing statement or evidenceRefs array', () => {
    expect(
      validateResultEnvelope({
        ...VALID_ENVELOPE,
        claims: [{ evidenceRefs: [] }],
      }).valid,
    ).toBe(false);
    expect(
      validateResultEnvelope({
        ...VALID_ENVELOPE,
        claims: [{ statement: 'x', evidenceRefs: 'a.txt' }],
      }).valid,
    ).toBe(false);
  });

  it('rejects evidenceRefs without path or sha256', () => {
    expect(
      validateResultEnvelope({
        ...VALID_ENVELOPE,
        evidenceRefs: [{ runId: 'run-1' }],
      }).valid,
    ).toBe(false);
    expect(
      validateResultEnvelope({
        ...VALID_ENVELOPE,
        evidenceRefs: [{ path: 'a.txt', sha256: 'a'.repeat(64), runId: 'run-1' }],
      }).valid,
    ).toBe(true);
  });

  it('rejects unresolved entries without a string reason', () => {
    expect(
      validateResultEnvelope({ ...VALID_ENVELOPE, unresolved: [{}] }).valid,
    ).toBe(false);
    expect(
      validateResultEnvelope({ ...VALID_ENVELOPE, unresolved: 'oops' }).valid,
    ).toBe(false);
  });
});
