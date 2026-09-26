import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { createVmEngine } from '../../../src/core/agentRuntime/vmEngine.js';
import { readJournal } from '../../../src/core/agentRuntime/eventStore.js';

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

// IR v2 literal plans (vmEngine MUST NOT import planCompiler): a PARALLEL
// wrapper contains RUN/WAIT_EVENT children whose deps === [wrapper id];
// a TIMEOUT wrapper contains exactly one wrapped node.
function parallelPlan() {
  const nodes = new Map([
    ['fan', { id: 'fan', op: 'PARALLEL', deps: [], children: ['a', 'b'], join: 'all' }],
    ['a', {
      id: 'a', op: 'RUN', deps: ['fan'],
      retry: { sideEffectClass: 'pure', maxAttempts: 1, backoffMs: 0 },
      selector: { eventType: 'task.done' },
      spec: { cmd: 'A' },
    }],
    ['b', {
      id: 'b', op: 'WAIT_EVENT', deps: ['fan'],
      selector: { eventType: 'task.done' },
    }],
    ['done', { id: 'done', op: 'COMPLETE', deps: ['fan'] }],
  ]);
  return Object.freeze({
    planVersion: 'pv-parallel',
    nodes,
    entryNodes: ['fan'],
    order: ['fan', 'a', 'b', 'done'],
  });
}

function timeoutPlan(onTimeout = 'fail') {
  const nodes = new Map([
    ['t', {
      id: 't', op: 'TIMEOUT', deps: [],
      node: 'w', deadlineMs: 1000, onTimeout,
    }],
    ['w', {
      id: 'w', op: 'WAIT_EVENT', deps: ['t'],
      selector: { eventType: 'task.done' },
    }],
    ['done', { id: 'done', op: 'COMPLETE', deps: ['t'] }],
  ]);
  return Object.freeze({
    planVersion: 'pv-timeout',
    nodes,
    entryNodes: ['t'],
    order: ['t', 'w', 'done'],
  });
}

describe('vmEngine — IR v2: PARALLEL', () => {
  it('fan-out activates every child; all-completed folds to completed, zero classify', async () => {
    const startFn = vi.fn(async () => {});
    const classifyFn = vi.fn();
    const engine = createVmEngine({ dir, startFn, classifyFn });
    const { planInstanceId: pi } = await engine.start(parallelPlan());

    let st = await engine.state(pi);
    expect(st.nodes.fan.state).toBe('running');
    expect(st.nodes.a.state).toBe('running');
    expect(st.nodes.b.state).toBe('running');
    expect(st.nodes.done.state).toBe('queued');
    expect(startFn).toHaveBeenCalledTimes(1); // RUN child only; WAIT_EVENT never fires

    await engine.deliver(evt(opId(pi, 'a'), 3, { eventId: 'e-a' }));
    st = await engine.state(pi);
    expect(st.nodes.fan.state).toBe('running'); // join waits for ALL children
    expect(st.nodes.done.state).toBe('queued');

    await engine.deliver(evt(opId(pi, 'b'), 3, { eventId: 'e-b' }));
    st = await engine.state(pi);
    expect(st.nodes.a.state).toBe('completed');
    expect(st.nodes.b.state).toBe('completed');
    expect(st.nodes.fan.state).toBe('completed');
    expect(st.nodes.done.state).toBe('completed');
    expect(st.status).toBe('completed');
    expect(classifyFn).not.toHaveBeenCalled();
    await engine.close();
  });

  it('first child failure propagates after join: parallel fails once all children are terminal', async () => {
    const startFn = vi.fn(async () => {});
    const engine = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engine.start(parallelPlan());

    await engine.deliver(evt(opId(pi, 'a'), 3, {
      eventId: 'e-afail',
      safePayload: { outcome: 'failed' },
    }));
    let st = await engine.state(pi);
    expect(st.nodes.a.state).toBe('failed');
    expect(st.nodes.fan.state).toBe('running'); // 'all' join still waits on b

    await engine.deliver(evt(opId(pi, 'b'), 3, { eventId: 'e-b' }));
    st = await engine.state(pi);
    expect(st.nodes.fan.state).toBe('failed');
    expect(st.recoveryReason).toContain('node_failed:a'); // first failure reason propagates
    expect(st.status).toBe('failed');
    expect(st.nodes.done.state).toBe('queued'); // failed wrapper never activates dependents
    await engine.close();
  });
});

describe('vmEngine — IR v2: TIMEOUT', () => {
  it('elapsed deadline fires first: wrapped node fails with deadline_exceeded', async () => {
    let nowMs = Date.parse('2026-09-25T00:00:00.000Z');
    const engine = createVmEngine({ dir, now: () => new Date(nowMs), startFn: vi.fn(async () => {}) });
    const { planInstanceId: pi } = await engine.start(timeoutPlan('fail'));

    let st = await engine.state(pi);
    expect(st.nodes.t.state).toBe('running');
    expect(st.nodes.w.state).toBe('running');

    nowMs += 5000; // clock advances past deadlineMs before any child event
    await engine.resume(pi); // deadline sweep fires inside resume's post-pass

    st = await engine.state(pi);
    expect(st.nodes.w.state).toBe('failed');
    expect(st.nodes.t.state).toBe('failed');
    expect(st.recoveryReason).toContain('deadline_exceeded');
    expect(st.status).toBe('failed');
    expect(st.nodes.done.state).toBe('queued');
    await engine.close();
  });

  it('wrapped node completing before the deadline resolves TIMEOUT completed', async () => {
    let nowMs = Date.parse('2026-09-25T00:00:00.000Z');
    const engine = createVmEngine({ dir, now: () => new Date(nowMs), startFn: vi.fn(async () => {}) });
    const { planInstanceId: pi } = await engine.start(timeoutPlan('fail'));

    await engine.deliver(evt(opId(pi, 'w'), 3, { eventId: 'e-w' }));
    let st = await engine.state(pi);
    expect(st.nodes.w.state).toBe('completed');
    expect(st.nodes.t.state).toBe('completed'); // wrapper folds on child completion
    expect(st.nodes.done.state).toBe('completed');
    expect(st.status).toBe('completed');

    nowMs += 5000; // a later sweep must NOT touch a resolved wrapper
    await engine.resume(pi);
    st = await engine.state(pi);
    expect(st.nodes.t.state).toBe('completed');
    expect(st.status).toBe('completed');
    await engine.close();
  });

  it("onTimeout 'escalate' routes the deadline to ESCALATE semantics", async () => {
    let nowMs = Date.parse('2026-09-25T00:00:00.000Z');
    const engine = createVmEngine({ dir, now: () => new Date(nowMs), startFn: vi.fn(async () => {}) });
    const { planInstanceId: pi } = await engine.start(timeoutPlan('escalate'));

    nowMs += 5000;
    await engine.resume(pi);

    const st = await engine.state(pi);
    expect(st.nodes.t.state).toBe('completed'); // escalated wrapper completes
    expect(st.nodes.w.state).toBe('recovery_required'); // ambiguous window parked
    expect(st.status).toBe('recovery_required');
    expect(st.recoveryReason).toBe('escalated');
    await engine.close();
  });
});

describe('vmEngine — plan-file + continuation corruption guards', () => {
  const planFile = (pi) => path.join(dir, 'plans', `${pi}.json`);

  it('rehydrates a running instance from a valid plan file after process drop', async () => {
    const startFn = vi.fn(async () => {});
    const engineA = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engineA.start(linearPlan());
    // simulate owning-process drop: no close(), fresh engine on same dir
    const engineB = createVmEngine({ dir, startFn });

    const r = await engineB.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-rehyd' }));
    expect(r.consumed).toBe(true);
    const st = await engineB.state(pi);
    expect(st.nodes.n1.state).toBe('completed');
    expect(st.nodes.n2.state).toBe('running');
    await engineB.close();
  });

  it('corrupt plans/<id>.json: deliver -> unroutable, resume -> unknown_plan', async () => {
    const startFn = vi.fn(async () => {});
    const engineA = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engineA.start(linearPlan());
    await fs.writeFile(planFile(pi), '{invalid', 'utf8');

    const engineB = createVmEngine({ dir, startFn });
    const r = await engineB.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-corrupt' }));
    expect(r.consumed).toBe(false);
    expect(r.code).toBe('unroutable');
    await expect(engineB.resume(pi)).rejects.toMatchObject({
      name: 'VmEngineError', code: 'unknown_plan',
    });
    await expect(engineB.state(pi)).rejects.toMatchObject({
      name: 'VmEngineError', code: 'unknown_plan',
    });
  });

  it('non-object plans/<id>.json: state() throws VmEngineError unknown_plan', async () => {
    const startFn = vi.fn(async () => {});
    const engineA = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engineA.start(linearPlan());
    await fs.writeFile(planFile(pi), '42', 'utf8');

    const engineB = createVmEngine({ dir, startFn });
    await expect(engineB.state(pi)).rejects.toMatchObject({
      name: 'VmEngineError', code: 'unknown_plan',
    });
    // corrupt shape must not poison recovery either
    const r = await engineB.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-shape' }));
    expect(r.consumed).toBe(false);
    expect(r.code).toBe('unroutable');
  });

  it('one torn continuations.jsonl line skips it but keeps valid continuations', async () => {
    const startFn = vi.fn(async () => {});
    const engineA = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engineA.start(linearPlan());
    // settle n1 so resume does not mark its running write-node crash window
    await engineA.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-n1' }));

    // torn write: truncated JSON line appended after the valid records
    const contFile = path.join(dir, 'continuations.jsonl');
    await fs.appendFile(contFile, '{"continuationId":"cont-torn","oper', 'utf8');

    // owning process dropped. ensureInst replays the file WHILE torn:
    // the torn line must be skipped, valid lines still recovered.
    const engineB = createVmEngine({ dir, startFn });
    const report = await engineB.resume(pi);
    expect(report.planInstanceId).toBe(pi);

    // operator trims the torn tail (the durable store's own line guard is
    // TASK-001); the recovered continuation id must still be attached —
    // without per-line recovery it is lost and consume throws.
    const clean = (await fs.readFile(contFile, 'utf8'))
      .split('\n').filter(Boolean).slice(0, -1).join('\n');
    await fs.writeFile(contFile, `${clean}\n`, 'utf8');
    const r = await engineB.deliver(evt(opId(pi, 'n2'), 3, { eventId: 'e-n2' }));
    expect(r.consumed).toBe(true);
    const st = await engineB.state(pi);
    expect(st.nodes.n2.state).toBe('completed');
    await engineB.close();
  });
});
describe('vmEngine — journal integrity guards (C79-02/03/08)', () => {
  const journalFile = (operationId) => path.join(dir, 'events', `${operationId}.jsonl`);
  const readAll = async (iter) => {
    const out = [];
    for await (const e of iter) out.push(e);
    return out;
  };
  // selector-less RUN: findWaiting can never match a selector, so only the
  // classifyFn route-verdict path can deliver to it — and it has no
  // registered continuation (start() registers only for selector nodes)
  function noSelectorPlan() {
    const nodes = new Map([
      ['n1', {
        id: 'n1', op: 'RUN', deps: [],
        retry: { sideEffectClass: 'write', maxAttempts: 1, backoffMs: 0 },
        spec: { cmd: 'one' },
      }],
    ]);
    return Object.freeze({
      planVersion: 'pv-nosel',
      nodes,
      entryNodes: ['n1'],
      order: ['n1'],
    });
  }

  it('deliver to a running node WITH continuation journals then transitions', async () => {
    const startFn = vi.fn(async () => {});
    const engine = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engine.start(linearPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-ok' }));
    expect(r).toMatchObject({ consumed: true });
    expect(r.transitions).toEqual(
      expect.arrayContaining([expect.objectContaining({ node: 'n1', to: 'completed' })]),
    );

    // the delivered event itself is durable in the node's journal
    const journal = await readAll(readJournal(dir, opId(pi, 'n1')));
    expect(journal.map((e) => e.eventId)).toContain('e-ok');
    const st = await engine.state(pi);
    expect(st.nodes.n1.state).toBe('completed');
    expect(st.nodes.n2.state).toBe('running');
    await engine.close();
  });

  it('classifyFn routes to a node WITHOUT continuation: escalates pre-journal, no divergence', async () => {
    const startFn = vi.fn(async () => {});
    const classifyFn = vi.fn(async () => ({ action: 'route', outcome: 'x' }));
    const engine = createVmEngine({ dir, startFn, classifyFn });
    const { planInstanceId: pi } = await engine.start(noSelectorPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-nocont' }));
    expect(r).toEqual({ consumed: false, code: 'escalated' });

    // the event was never journaled — disk cannot claim delivery that memory
    // rejected (pre-fix: appendEvent committed, then consumeContinuation
    // threw unknown_continuation)
    const journal = await readAll(readJournal(dir, opId(pi, 'n1')));
    expect(journal.map((e) => e.eventId)).not.toContain('e-nocont');
    const st = await engine.state(pi);
    expect(st.status).toBe('recovery_required');
    await engine.close();
  });

  it('unreadable continuations.jsonl (EACCES) rethrows instead of dropping every registration', async () => {
    const startFn = vi.fn(async () => {});
    const engineA = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engineA.start(linearPlan());
    await engineA.close();

    const contFile = path.join(dir, 'continuations.jsonl');
    const realRead = fs.readFile;
    const spy = vi.spyOn(fs, 'readFile').mockImplementation(async (p, ...rest) => {
      if (String(p) === contFile) {
        const err = new Error('EACCES: permission denied');
        err.code = 'EACCES';
        throw err;
      }
      return realRead(p, ...rest);
    });
    try {
      const engineB = createVmEngine({ dir, startFn });
      // EACCES is a transient fs fault, not "no file": it must surface, never
      // silently hydrate inst.continuations = {} (which chains into the
      // C79-02 divergence above)
      await expect(engineB.resume(pi)).rejects.toMatchObject({ code: 'EACCES' });
      await engineB.close();
    } finally {
      spy.mockRestore();
    }
  });

  it('missing continuations.jsonl (ENOENT) hydrates with no continuations and deliver escalates pre-journal', async () => {
    const startFn = vi.fn(async () => {});
    const engineA = createVmEngine({ dir, startFn });
    const { planInstanceId: pi } = await engineA.start(noSelectorPlan());
    await engineA.close();
    // ENOENT boundary: no continuations file on disk at all
    expect(await pathExists2(path.join(dir, 'continuations.jsonl'))).toBe(false);

    const classifyFn = vi.fn(async () => ({ action: 'route', outcome: 'x' }));
    const engineB = createVmEngine({ dir, startFn, classifyFn });
    // ENOENT is tolerated: ensureInst hydrates with zero continuations, so the
    // routed node hits the pre-journal escalation instead of journaling then
    // throwing unknown_continuation (pre-fix behavior)
    const r = await engineB.deliver(evt(opId(pi, 'n1'), 3, { eventId: 'e-enoent' }));
    expect(r).toEqual({ consumed: false, code: 'escalated' });
    const journal = await readAll(readJournal(dir, opId(pi, 'n1')));
    expect(journal.map((e) => e.eventId)).not.toContain('e-enoent');
    const st = await engineB.state(pi);
    expect(st.status).toBe('recovery_required');
    await engineB.close();
  });
});

async function pathExists2(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
