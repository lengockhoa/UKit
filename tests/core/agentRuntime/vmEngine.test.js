import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { createVmEngine } from '../../../src/core/agentRuntime/vmEngine.js';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vmengine-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

// Literal ValidatedPlan fixtures per SPEC §4 — vmEngine MUST NOT import planCompiler.
function linearPlan() {
  const nodes = new Map([
    ['n1', {
      id: 'n1', op: 'RUN', deps: [],
      retry: { sideEffectClass: 'write', maxAttempts: 1, backoffMs: 0 },
      selector: { eventType: 'task.done' },
      spec: { cmd: 'one' },
    }],
    ['n2', {
      id: 'n2', op: 'RUN', deps: ['n1'],
      retry: { sideEffectClass: 'idempotent_write', maxAttempts: 2, backoffMs: 0 },
      selector: { eventType: 'task.done' },
      spec: { cmd: 'two' },
    }],
    ['n3', { id: 'n3', op: 'COMPLETE', deps: ['n2'] }],
  ]);
  return Object.freeze({
    planVersion: 'pv-linear',
    nodes,
    entryNodes: ['n1'],
    order: ['n1', 'n2', 'n3'],
  });
}

function branchPlan() {
  const nodes = new Map([
    ['n1', {
      id: 'n1', op: 'RUN', deps: [],
      retry: { sideEffectClass: 'pure', maxAttempts: 1, backoffMs: 0 },
      selector: { eventType: 'task.done' },
      spec: { cmd: 'one' },
    }],
    ['n2', {
      id: 'n2', op: 'BRANCH', deps: ['n1'],
      selector: { eventType: 'branch.selected', field: 'choice' },
      branches: { a: 'n3', b: 'n4' },
    }],
    ['n3', {
      id: 'n3', op: 'RUN', deps: ['n2'],
      retry: { sideEffectClass: 'pure', maxAttempts: 1, backoffMs: 0 },
      selector: { eventType: 'task.done' },
      spec: { cmd: 'three' },
    }],
    ['n4', {
      id: 'n4', op: 'RUN', deps: ['n2'],
      retry: { sideEffectClass: 'pure', maxAttempts: 1, backoffMs: 0 },
      selector: { eventType: 'task.done' },
      spec: { cmd: 'four' },
    }],
  ]);
  return Object.freeze({
    planVersion: 'pv-branch',
    nodes,
    entryNodes: ['n1'],
    order: ['n1', 'n2', 'n3', 'n4'],
  });
}

function evt(operationId, seq, overrides = {}) {
  return {
    eventId: `evt-${operationId}-${seq}-${Math.random().toString(36).slice(2, 8)}`,
    operationId,
    seq,
    eventType: 'task.done',
    observedAt: '2026-09-25T00:00:00.000Z',
    producerVersion: '3.0.8',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { outcome: 'completed' },
    ...overrides,
  };
}

const opId = (pi, nodeId) => `${pi}:${nodeId}`;

async function continuationsExist() {
  try {
    const raw = await fs.readFile(path.join(dir, 'continuations.jsonl'), 'utf8');
    return raw.split('\n').filter(Boolean).length;
  } catch {
    return 0;
  }
}

describe('vmEngine', () => {
  it('start() registers cursor+continuations before first startFn call', async () => {
    const order = [];
    const startFn = vi.fn(async () => {
      // structural: continuations must already be durable when the first
      // side-effecting start runs
      order.push(`startFn@${await continuationsExist()}`);
    });
    const engine = createVmEngine({ dir, startFn });
    const { planInstanceId } = await engine.start(linearPlan());

    expect(planInstanceId).toBeTruthy();
    expect(startFn).toHaveBeenCalledTimes(1); // only n1 activated
    expect(order[0]).not.toBe('startFn@0');
    const st = await engine.state(planInstanceId);
    expect(st.status).toBe('running');
    expect(st.nodes.n1.state).toBe('running');
    expect(st.nodes.n2.state).toBe('queued');
    await engine.close();
  });

  it('routine linear plan completes with zero classifyFn calls', async () => {
    const startFn = vi.fn(async () => {});
    const classifyFn = vi.fn();
    const engine = createVmEngine({ dir, startFn, classifyFn });
    const { planInstanceId: pi } = await engine.start(linearPlan());

    const r1 = await engine.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-n1' }));
    // n1 journal: seq1 starting, seq2 running (from activation) -> event at seq3
    expect(r1.consumed).toBe(true);
    let st = await engine.state(pi);
    expect(st.nodes.n1.state).toBe('completed');
    expect(st.nodes.n2.state).toBe('running');
    expect(startFn).toHaveBeenCalledTimes(2);

    const r2 = await engine.deliver(evt(opId(pi, 'n2'), 3, { eventId: 'e-n2' }));
    expect(r2.consumed).toBe(true);
    st = await engine.state(pi);
    expect(st.nodes.n2.state).toBe('completed');
    expect(st.nodes.n3.state).toBe('completed');
    expect(st.status).toBe('completed');
    expect(classifyFn).not.toHaveBeenCalled();
    await engine.close();
  });

  it('duplicate eventId re-delivery is a typed no-op with no second side-effect', async () => {
    const startFn = vi.fn(async () => {});
    const engine = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engine.start(linearPlan());

    const e = evt(opId(pi, 'n1'), 3, { eventId: 'e-dup' });
    expect((await engine.deliver(e)).consumed).toBe(true);
    const calls = startFn.mock.calls.length;

    const dup = await engine.deliver({ ...e });
    expect(dup.consumed).toBe(false);
    expect(dup.code).toBe('duplicate');
    expect(startFn).toHaveBeenCalledTimes(calls); // no second side-effect
    const st = await engine.state(pi);
    expect(st.nodes.n1.state).toBe('completed');
    await engine.close();
  });

  it('stale seq -> out_of_order; undeclared outcome on write node -> recovery_required', async () => {
    const startFn = vi.fn(async () => {});
    const engine = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engine.start(linearPlan());

    await engine.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-n1' }));
    // stale producer seq vs journal cursor, fresh eventId -> out_of_order
    const stale = await engine.deliver(evt(opId(pi, 'n1'), 1, { eventId: 'e-stale' }));
    expect(stale.consumed).toBe(false);
    expect(stale.code).toBe('out_of_order');

    // undeclared outcome on non-idempotent RUN node -> recovery_required, no retry
    const bad = await engine.deliver(evt(opId(pi, 'n2'), 3, {
      eventId: 'e-bad',
      safePayload: { outcome: 'exploded' },
    }));
    expect(bad.consumed).toBe(true);
    const st = await engine.state(pi);
    expect(st.nodes.n2.state).toBe('recovery_required');
    expect(st.status).toBe('recovery_required');
    expect(st.recoveryReason).toBeTruthy();
    expect(startFn).toHaveBeenCalledTimes(2); // zero retry
    await engine.close();
  });

  it('BRANCH routes on typed safePayload field; unknown value -> recovery_required', async () => {
    const startFn = vi.fn(async () => {});
    const engine = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engine.start(branchPlan());

    await engine.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-n1' }));
    const routed = await engine.deliver(evt(opId(pi, 'n2'), 3, {
      eventId: 'e-br',
      eventType: 'branch.selected',
      safePayload: { choice: 'b' },
    }));
    expect(routed.consumed).toBe(true);
    let st = await engine.state(pi);
    expect(st.nodes.n2.state).toBe('completed');
    expect(st.nodes.n4.state).toBe('running');
    expect(st.nodes.n3.state).toBe('cancelled');
    expect(startFn).toHaveBeenCalledTimes(2); // n1 + n4

    // second engine: unknown branch value fails closed
    const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vmengine2-'));
    try {
      const engine2 = createVmEngine({ dir: dir2, startFn: vi.fn(async () => {}) });
      const { planInstanceId: pi2 } = await engine2.start(branchPlan());
      await engine2.deliver(evt(opId(pi2, 'n1'), 3, { eventId: 'e-n1' }));
      const bad = await engine2.deliver(evt(opId(pi2, 'n2'), 3, {
        eventId: 'e-br2',
        eventType: 'branch.selected',
        safePayload: { choice: 'z' },
      }));
      expect(bad.consumed).toBe(true);
      const st2 = await engine2.state(pi2);
      expect(st2.nodes.n2.state).toBe('recovery_required');
      expect(st2.status).toBe('recovery_required');
      await engine2.close();
    } finally {
      await fs.rm(dir2, { recursive: true, force: true });
    }
    await engine.close();
  });

  it('cancel mid-plan cancels dependents; consumed continuations stay consumed; close() clean', async () => {
    const startFn = vi.fn(async () => {});
    const engine = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engine.start(linearPlan());

    await engine.deliver(evt(opId(pi, 'n1'), 3, {
      eventId: 'e-cancel',
      safePayload: { outcome: 'cancelled' },
    }));
    const st = await engine.state(pi);
    expect(st.nodes.n1.state).toBe('cancelled');
    expect(st.nodes.n2.state).toBe('cancelled');
    expect(st.nodes.n3.state).toBe('cancelled');
    expect(st.status).toBe('cancelled');

    // consumed continuation stays consumed: re-delivering same eventId -> duplicate
    const dup = await engine.deliver(evt(opId(pi, 'n1'), 9, { eventId: 'e-cancel' }));
    expect(dup.consumed).toBe(false);
    expect(dup.code).toBe('duplicate');
    await expect(engine.close()).resolves.toBeUndefined();
  });

  it('unclassifiable event: classifyFn absent -> escalate; present -> verdict honored', async () => {
    // absent classifyFn -> ESCALATE terminal-record, no throw
    const engine = createVmEngine({ dir, startFn: vi.fn(async () => {}) });
    const { planInstanceId: pi } = await engine.start(linearPlan());
    const r = await engine.deliver(evt(opId(pi, 'n1'), 3, {
      eventId: 'e-weird',
      eventType: 'mystery.signal',
      safePayload: { outcome: 'completed' },
    }));
    expect(r.code).toBe('escalated');
    const st = await engine.state(pi);
    expect(st.status).toBe('recovery_required');
    await engine.close();

    // present classifyFn -> route verdict honored
    const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vmengine3-'));
    try {
      const classifyFn = vi.fn(async () => ({ action: 'route', outcome: 'completed' }));
      const engine2 = createVmEngine({ dir: dir2, startFn: vi.fn(async () => {}), classifyFn });
      const { planInstanceId: pi2 } = await engine2.start(linearPlan());
      const r2 = await engine2.deliver(evt(opId(pi2, 'n1'), 3, {
        eventId: 'e-weird2',
        eventType: 'mystery.signal',
        safePayload: {},
      }));
      expect(r2.consumed).toBe(true);
      expect(classifyFn).toHaveBeenCalledTimes(1);
      const st2 = await engine2.state(pi2);
      expect(st2.nodes.n1.state).toBe('completed');
      await engine2.close();
    } finally {
      await fs.rm(dir2, { recursive: true, force: true });
    }
  });
});
