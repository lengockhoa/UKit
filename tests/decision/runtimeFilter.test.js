// tests/decision/runtimeFilter.test.js
// C65 G3-FR01 — deterministic runtime event pre-filter (TASK-001).

import { describe, it, expect } from 'vitest';
import { classifyRuntimeEvent } from '../../src/decision/runtimeFilter.js';

function makeEvent(overrides = {}) {
  return {
    eventId: 'evt-1',
    operationId: 'op-1',
    seq: 1,
    eventType: 'operation.observation',
    observedAt: '2026-09-25T00:00:00.000Z',
    producerVersion: 1,
    contractVersion: 1,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: {},
    ...overrides,
  };
}

describe('terminal transitions', () => {
  for (const to of ['completed', 'failed', 'cancelled']) {
    it(`operation.transition → ${to} is critical local_transition, never coalesced`, () => {
      const r = classifyRuntimeEvent(
        makeEvent({ eventType: 'operation.transition', safePayload: { from: 'running', to } }),
      );
      expect(r.action).toBe('local_transition');
      expect(r.priority).toBe('critical');
      expect(r.coalesceKey).toBeUndefined();
      expect(r.decisionKey).toBeUndefined();
      expect(typeof r.reason).toBe('string');
    });
  }

  it('non-terminal transition stays local (known signal, no model)', () => {
    const r = classifyRuntimeEvent(
      makeEvent({ eventType: 'operation.transition', safePayload: { from: 'queued', to: 'running' } }),
    );
    expect(r.action).toBe('local_transition');
    expect(r.action).not.toBe('model_decision');
  });
});

describe('operation.observation classes', () => {
  it.each(['live_progressing', 'silent_live'])(
    '%s → local_observation, progress priority, stable coalesceKey per operationId',
    (cls) => {
      const a = classifyRuntimeEvent(makeEvent({ safePayload: { class: cls } }));
      const b = classifyRuntimeEvent(
        makeEvent({ seq: 2, eventId: 'evt-2', safePayload: { class: cls } }),
      );
      const other = classifyRuntimeEvent(
        makeEvent({ operationId: 'op-2', safePayload: { class: cls } }),
      );
      expect(a.action).toBe('local_observation');
      expect(a.priority).toBe('progress');
      expect(a.coalesceKey).toBeDefined();
      expect(a.coalesceKey).toBe(b.coalesceKey); // stable across seq/eventId
      expect(a.coalesceKey).not.toBe(other.coalesceKey); // keyed by operationId
    },
  );

  it.each(['stalled', 'timeout'])(
    '%s with policy stallAction:"cancel" → local_action (policy decides, no model)',
    (cls) => {
      const r = classifyRuntimeEvent(makeEvent({ safePayload: { class: cls } }), {
        stallAction: 'cancel',
      });
      expect(r.action).toBe('local_action');
      expect(r.priority).toBe('critical');
      expect(r.decisionKey).toBeUndefined();
    },
  );

  it.each(['stalled', 'timeout'])(
    '%s without policy → model_decision runtime.stall_action.v1',
    (cls) => {
      const r = classifyRuntimeEvent(makeEvent({ safePayload: { class: cls } }));
      expect(r.action).toBe('model_decision');
      expect(r.priority).toBe('decision');
      expect(r.decisionKey).toBe('runtime.stall_action.v1');
      expect(r.decisionKey).toMatch(/^runtime\.[a-z0-9_-]+\.v1$/);
    },
  );

  it('exited observation is critical and never dropped', () => {
    const r = classifyRuntimeEvent(makeEvent({ safePayload: { class: 'exited' } }));
    expect(r.priority).toBe('critical');
    expect(r.action).not.toBe('ignore');
  });

  it('unrecognized observation class → model_decision', () => {
    const r = classifyRuntimeEvent(makeEvent({ safePayload: { class: '<unknown>' } }));
    expect(r.action).toBe('model_decision');
    expect(r.priority).toBe('decision');
    expect(r.decisionKey).toMatch(/^runtime\..*\.v1$/);
  });

  it('unparseable/non-object safePayload → model_decision', () => {
    const r = classifyRuntimeEvent(makeEvent({ safePayload: 42 }));
    expect(r.action).toBe('model_decision');
    expect(r.decisionKey).toMatch(/^runtime\..*\.v1$/);
  });
});

describe('permission / user-input signals', () => {
  it.each([
    { eventType: 'operation.permission_required', safePayload: {} },
    { eventType: 'operation.observation', safePayload: { class: 'permission_required' } },
    { eventType: 'operation.observation', safePayload: { class: 'user_input_required' } },
  ])('%j → escalate, critical, never ignored', (payload) => {
    const r = classifyRuntimeEvent(makeEvent(payload));
    expect(r.action).toBe('escalate');
    expect(r.priority).toBe('critical');
    expect(r.coalesceKey).toBeUndefined();
  });
});

describe('malformed events', () => {
  it.each([null, undefined, 42, 'evt', [], {}, { safePayload: {} }, { eventType: 7 }])(
    '%j → deterministic ignore, no throw',
    (bad) => {
      const r = classifyRuntimeEvent(bad);
      expect(r.action).toBe('ignore');
      expect(typeof r.reason).toBe('string');
    },
  );
});

describe('unknown eventType', () => {
  it('recognized envelope but unrecognized eventType → model_decision', () => {
    const r = classifyRuntimeEvent(makeEvent({ eventType: 'operation.weird' }));
    expect(r.action).toBe('model_decision');
    expect(r.decisionKey).toMatch(/^runtime\..*\.v1$/);
  });
});

describe('purity', () => {
  it('result shape matches SPEC §4 contract fields only', () => {
    const r = classifyRuntimeEvent(makeEvent());
    for (const k of Object.keys(r)) {
      expect(['action', 'priority', 'coalesceKey', 'decisionKey', 'reason']).toContain(k);
    }
  });
});
