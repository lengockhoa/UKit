import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { compilePlan } from '../../../src/core/agentRuntime/planCompiler.js';
import { createVmEngine } from '../../../src/core/agentRuntime/vmEngine.js';

// G4 fault-injection suite: exercises the REAL composed path
// compilePlan -> createVmEngine -> start/deliver/resume. No VM mocks;
// crashes land via injected hooks at the event-append / consume /
// state-write boundaries and by dropping the engine instance entirely.

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vmfault-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const now = () => new Date('2026-09-25T00:00:00.000Z');
const opId = (pi, nodeId) => `${pi}:${nodeId}`;
const journalPath = (pi, nodeId) => path.join(dir, 'events', `${opId(pi, nodeId)}.jsonl`);

function irLinear() {
  return {
    nodes: [
      {
        id: 'n1', op: 'RUN', deps: [], timeoutMs: 1000,
        spec: { sideEffects: ['idempotent_write'], cmd: 'one' },
        retry: { sideEffectClass: 'idempotent_write', maxAttempts: 2 },
        selector: { eventType: 'task.done' },
      },
      {
        id: 'n2', op: 'RUN', deps: ['n1'], timeoutMs: 1000,
        spec: { sideEffects: ['idempotent_write'], cmd: 'two' },
        retry: { sideEffectClass: 'idempotent_write', maxAttempts: 2 },
        selector: { eventType: 'task.done' },
      },
      { id: 'n3', op: 'COMPLETE', deps: ['n2'] },
    ],
  };
}

// 5-node DAG with a BRANCH: n1 -> n2(BRANCH) -> {n3|n4} -> n5 COMPLETE.
function irBranch() {
  return {
    nodes: [
      {
        id: 'n1', op: 'RUN', deps: [], timeoutMs: 1000,
        spec: { sideEffects: ['pure'] },
        retry: { sideEffectClass: 'pure', maxAttempts: 1 },
        selector: { eventType: 'task.done' },
      },
      {
        id: 'n2', op: 'BRANCH', deps: ['n1'],
        selector: { eventType: 'branch.selected', field: 'choice' },
        branches: { a: 'n3', b: 'n4' },
      },
      {
        id: 'n3', op: 'RUN', deps: ['n2'], timeoutMs: 1000,
        spec: { sideEffects: ['pure'] },
        retry: { sideEffectClass: 'pure', maxAttempts: 1 },
        selector: { eventType: 'task.done' },
      },
      {
        id: 'n4', op: 'RUN', deps: ['n2'], timeoutMs: 1000,
        spec: { sideEffects: ['pure'] },
        retry: { sideEffectClass: 'pure', maxAttempts: 1 },
        selector: { eventType: 'task.done' },
      },
      { id: 'n5', op: 'COMPLETE', deps: ['n3', 'n4'] },
    ],
  };
}

function evt(pi, nodeId, seq, overrides = {}) {
  return {
    eventId: `evt-${nodeId}-${seq}-${Math.random().toString(36).slice(2, 8)}`,
    operationId: opId(pi, nodeId),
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

function compileOrThrow(ir) {
  const res = compilePlan(ir);
  expect(res.ok, JSON.stringify(res.errors)).toBe(true);
  return res.plan;
}

describe('vmFaultInjection — real composed compilePlan + vmEngine path', () => {
  it('compiled 3-node plan runs to COMPLETE via real deliver() calls, zero classify', async () => {
    const plan = compileOrThrow(irLinear());
    const startFn = vi.fn(async () => {});
    const classifyFn = vi.fn(async () => null);
    const vm = createVmEngine({ dir, now, startFn, classifyFn });

    const { planInstanceId: pi } = await vm.start(plan);
    expect(startFn).toHaveBeenCalledTimes(1);

    const r1 = await vm.deliver(evt(pi, 'n1', 3));
    expect(r1.consumed).toBe(true);
    expect(startFn).toHaveBeenCalledTimes(2); // n2 activated

    const r2 = await vm.deliver(evt(pi, 'n2', 3));
    expect(r2.consumed).toBe(true);

    const st = await vm.state(pi);
    expect(st.status).toBe('completed');
    expect(st.nodes.n1.state).toBe('completed');
    expect(st.nodes.n2.state).toBe('completed');
    expect(st.nodes.n3.state).toBe('completed');
    expect(classifyFn).not.toHaveBeenCalled();
  });

  it('compiled 5-node branch plan completes: branch routes, loser cancelled, zero classify', async () => {
    const plan = compileOrThrow(irBranch());
    const startFn = vi.fn(async () => {});
    const classifyFn = vi.fn(async () => null);
    const vm = createVmEngine({ dir, now, startFn, classifyFn });

    const { planInstanceId: pi } = await vm.start(plan);
    await vm.deliver(evt(pi, 'n1', 3));
    await vm.deliver(evt(pi, 'n2', 3, {
      eventType: 'branch.selected',
      safePayload: { choice: 'a' },
    }));
    // n3 activated by branch; n4 cancelled -> n5 can never complete.
    const mid = await vm.state(pi);
    expect(mid.nodes.n3.state).toBe('running');
    expect(mid.nodes.n4.state).toBe('cancelled');
    expect(mid.nodes.n5.state).toBe('cancelled'); // dep-cancel cascades

    await vm.deliver(evt(pi, 'n3', 3));
    const st = await vm.state(pi);
    expect(st.nodes.n3.state).toBe('completed');
    expect(st.status).toBe('cancelled'); // terminal fold: cancelled branch
    expect(startFn).toHaveBeenCalledTimes(2); // n1 + n3 only
    expect(classifyFn).not.toHaveBeenCalled();
  });

  it('crash after continuation registered, before event: rebuild + resume keeps node waiting, startFn=0', async () => {
    const plan = compileOrThrow(irLinear());
    const startFn = vi.fn(async () => {});
    const vm1 = createVmEngine({ dir, now, startFn });
    const { planInstanceId: pi } = await vm1.start(plan);

    // drop the engine instance (process crash), rebuild on same dir
    const vm2 = createVmEngine({ dir, now, startFn });
    const report = await vm2.resume(pi);
    expect(report.status).toBe('running');

    const st = await vm2.state(pi);
    expect(st.nodes.n1.state).toBe('running'); // re-armed from journal, not lost
    expect(st.nodes.n2.state).toBe('queued');  // waiting, never activated
    expect(st.nodes.n3.state).toBe('queued');
    expect(startFn).toHaveBeenCalledTimes(1); // n1 fired once pre-crash; never re-fired

    // plan still consumable after rebuild: n1 completes, n2 activates
    const r = await vm2.deliver(evt(pi, 'n1', 3));
    expect(r.consumed).toBe(true);
    const r2 = await vm2.deliver(evt(pi, 'n2', 3));
    expect(r2.consumed).toBe(true);
    expect((await vm2.state(pi)).status).toBe('completed');
  });

  it('crash after event appended, before consume commit: resume re-consumes idempotently', async () => {
    const plan = compileOrThrow(irLinear());
    const startFn = vi.fn(async () => {});
    let armed = true;
    const hooks = {
      afterEventAppend: async (event) => {
        // kill the process only on the DELIVERED semantic event for n1 —
        // engine transition records pass through unharmed
        if (armed && event.eventType === 'task.done') {
          armed = false;
          throw new Error('crash:after_append');
        }
      },
    };
    const vm1 = createVmEngine({ dir, now, startFn, hooks });
    const { planInstanceId: pi } = await vm1.start(plan);
    const e1 = evt(pi, 'n1', 3);

    await expect(vm1.deliver(e1)).rejects.toThrow('crash:after_append');
    // event is durable in the journal; consumption record + outcome fold never happened
    const journal = await fs.readFile(journalPath(pi, 'n1'), 'utf8');
    expect(journal).toContain(e1.eventId);

    const vm2 = createVmEngine({ dir, now, startFn });
    const report = await vm2.resume(pi);
    expect(report.recovered).toContain('n1');

    const st = await vm2.state(pi);
    expect(st.nodes.n1.state).toBe('completed'); // exactly one transition applied
    expect(st.nodes.n2.state).toBe('running');
    expect(startFn).toHaveBeenCalledTimes(1); // activation record suppresses second side-effect
  });

  it('crash after consume, before plan-state write: resume derives state from journal, file is cache', async () => {
    const plan = compileOrThrow(irLinear());
    const startFn = vi.fn(async () => {});
    let armed = false;
    const hooks = {
      beforePlanWrite: async () => {
        if (armed) { armed = false; throw new Error('crash:before_state_write'); }
      },
    };
    const vm1 = createVmEngine({ dir, now, startFn, hooks });
    const { planInstanceId: pi } = await vm1.start(plan);
    armed = true; // kill only the post-deliver persist — consume already committed

    await expect(vm1.deliver(evt(pi, 'n1', 3))).rejects.toThrow('crash:before_state_write');

    // state file is stale (pre-deliver); journal holds the truth
    const stale = JSON.parse(await fs.readFile(path.join(dir, 'plans', `${pi}.json`), 'utf8'));
    expect(stale.nodes.n1.state).not.toBe('completed');

    const vm2 = createVmEngine({ dir, now, startFn });
    await vm2.resume(pi);
    const st = await vm2.state(pi);
    expect(st.nodes.n1.state).toBe('completed');
    expect(startFn).toHaveBeenCalledTimes(2); // n1 + n2 (n2 fired inside crashed deliver)
  });

  it('duplicate + out-of-order interleaved with crash: typed no-ops, zero second side-effects', async () => {
    const plan = compileOrThrow(irLinear());
    const startFn = vi.fn(async () => {});
    const vm1 = createVmEngine({ dir, now, startFn });
    const { planInstanceId: pi } = await vm1.start(plan);

    const e1 = evt(pi, 'n1', 3);
    await vm1.deliver(e1); // n1 completed, n2 running (startFn=2)

    // duplicate delivery — typed no-op
    const dup = await vm1.deliver(e1);
    expect(dup.consumed).toBe(false);
    expect(dup.code).toBe('duplicate');

    // out-of-order seq for n2 — typed no-op, state unchanged
    const ooo = await vm1.deliver(evt(pi, 'n2', 0));
    expect(ooo.consumed).toBe(false);
    expect(ooo.code).toBe('out_of_order');

    // crash mid-deliver for n2: event journaled, consume never committed.
    // The hooked engine delivers on behalf of the live instance? No — the
    // crash IS the dropped process: rebuild, resume, then re-deliver.
    const vm2 = createVmEngine({ dir, now, startFn });
    await vm2.resume(pi);

    // after resume: dup + OOO still typed no-ops on the rebuilt engine
    const dup2 = await vm2.deliver(e1);
    expect(dup2.consumed).toBe(false);
    expect(dup2.code).toBe('duplicate');
    const ooo2 = await vm2.deliver(evt(pi, 'n2', 0));
    expect(ooo2.consumed).toBe(false);
    expect(ooo2.code).toBe('out_of_order');

    // valid delivery completes the plan across the crash boundary
    const ok = await vm2.deliver(evt(pi, 'n2', 3));
    expect(ok.consumed).toBe(true);
    const st = await vm2.state(pi);
    expect(st.status).toBe('completed');
    expect(startFn).toHaveBeenCalledTimes(2); // n1 + n2, no re-fire across resume
  });

  it('ambiguous crash window on non-idempotent node fails closed: recovery_required, never replayed', async () => {
    const ir = {
      nodes: [{
        id: 'n1', op: 'RUN', deps: [], timeoutMs: 1000,
        spec: { sideEffects: ['write'], cmd: 'charge-card' },
        retry: { sideEffectClass: 'write', maxAttempts: 1 },
        selector: { eventType: 'task.done' },
      }],
    };
    const plan = compileOrThrow(ir);
    const startFn = vi.fn(async () => {});
    const vm1 = createVmEngine({ dir, now, startFn });
    const { planInstanceId: pi } = await vm1.start(plan);
    expect(startFn).toHaveBeenCalledTimes(1); // side effect may have fired

    // crash, rebuild, resume: journal proves activation but no outcome
    const vm2 = createVmEngine({ dir, now, startFn });
    const report = await vm2.resume(pi);
    expect(report.recoveryRequired).toContain('n1');
    expect(report.status).toBe('recovery_required');

    const st = await vm2.state(pi);
    expect(st.nodes.n1.state).toBe('recovery_required');
    expect(st.recoveryReason).toMatch(/crash_window|write/);
    expect(startFn).toHaveBeenCalledTimes(1); // NEVER auto-replayed
  });

  it('truncated journal tail: resume fails closed, never replays non-idempotent node', async () => {
    const ir = {
      nodes: [{
        id: 'n1', op: 'RUN', deps: [], timeoutMs: 1000,
        spec: { sideEffects: ['write'], cmd: 'charge-card' },
        retry: { sideEffectClass: 'write', maxAttempts: 1 },
        selector: { eventType: 'task.done' },
      }],
    };
    const plan = compileOrThrow(ir);
    const startFn = vi.fn(async () => {});
    const vm1 = createVmEngine({ dir, now, startFn });
    const { planInstanceId: pi } = await vm1.start(plan);

    // torn write at journal tail (crash mid-append of a later line)
    const jf = journalPath(pi, 'n1');
    await fs.appendFile(jf, '{"eventId":"torn","seq":3,"eve');

    const vm2 = createVmEngine({ dir, now, startFn });
    const report = await vm2.resume(pi);
    expect(report.status).toBe('recovery_required');
    expect(report.recoveryRequired).toContain('n1');
    expect(startFn).toHaveBeenCalledTimes(1);
  });

  it('mid-file journal corruption: resume fails closed with typed journal_corrupt', async () => {
    const ir = {
      nodes: [{
        id: 'n1', op: 'RUN', deps: [], timeoutMs: 1000,
        spec: { sideEffects: ['write'], cmd: 'charge-card' },
        retry: { sideEffectClass: 'write', maxAttempts: 1 },
        selector: { eventType: 'task.done' },
      }],
    };
    const plan = compileOrThrow(ir);
    const startFn = vi.fn(async () => {});
    const vm1 = createVmEngine({ dir, now, startFn });
    const { planInstanceId: pi } = await vm1.start(plan);

    // corrupt the FIRST journal line (mid-file from the reader's view)
    const jf = journalPath(pi, 'n1');
    const lines = (await fs.readFile(jf, 'utf8')).split('\n');
    lines[0] = '{"eventId":"corrupt';
    await fs.writeFile(jf, lines.join('\n'), 'utf8');

    const vm2 = createVmEngine({ dir, now, startFn });
    await expect(vm2.resume(pi)).rejects.toMatchObject({ code: 'journal_corrupt' });
    expect(startFn).toHaveBeenCalledTimes(1);
  });
});

// IR v2 fan-out plan: PARALLEL 'fan' contains idempotent RUN 'a' and
// WAIT_EVENT 'b'; 'done' waits on the join.
function irParallel() {
  return {
    planVersion: 'v2',
    nodes: [
      { id: 'fan', op: 'PARALLEL', deps: [], children: ['a', 'b'] },
      {
        id: 'a', op: 'RUN', deps: ['fan'], timeoutMs: 1000,
        spec: { sideEffects: ['idempotent_write'], cmd: 'A' },
        retry: { sideEffectClass: 'idempotent_write', maxAttempts: 2 },
        selector: { eventType: 'task.done' },
      },
      {
        id: 'b', op: 'WAIT_EVENT', deps: ['fan'], timeoutMs: 1000,
        selector: { eventType: 'task.done' },
      },
      { id: 'done', op: 'COMPLETE', deps: ['fan'] },
    ],
  };
}

describe('vmFaultInjection — IR v2 PARALLEL/TIMEOUT', () => {
  it('crash between fan-out and join: resume folds from child journals, completed child never re-runs', async () => {
    const plan = compileOrThrow(irParallel());
    const startFn = vi.fn(async () => {});
    let armed = true;
    const hooks = {
      // kill the process right after a's 'completed' transition record is
      // durable — the parallel join records never get written
      afterEventAppend: async (event) => {
        if (armed && event.eventType === 'operation.transition'
          && event.operationId.endsWith(':a')
          && event.safePayload?.to === 'completed') {
          armed = false;
          throw new Error('crash:fanout_join');
        }
      },
    };
    const vm1 = createVmEngine({ dir, now, startFn, hooks });
    const { planInstanceId: pi } = await vm1.start(plan);
    expect(startFn).toHaveBeenCalledTimes(1); // fan-out fired a exactly once

    await expect(vm1.deliver(evt(pi, 'a', 3))).rejects.toThrow('crash:fanout_join');
    // the child-completion record is durable; the fan join fold never journaled
    const ajournal = await fs.readFile(journalPath(pi, 'a'), 'utf8');
    expect(ajournal).toContain('"to":"completed"');

    const vm2 = createVmEngine({ dir, now, startFn });
    const report = await vm2.resume(pi);
    let st = await vm2.state(pi);
    expect(st.nodes.a.state).toBe('completed'); // replayed, NOT re-run
    expect(st.nodes.fan.state).toBe('running'); // join still waits on b
    expect(startFn).toHaveBeenCalledTimes(1); // no re-run across the crash

    const r = await vm2.deliver(evt(pi, 'b', 3));
    expect(r.consumed).toBe(true);
    st = await vm2.state(pi);
    expect(st.nodes.fan.state).toBe('completed');
    expect(st.nodes.done.state).toBe('completed');
    expect(st.status).toBe('completed');
  });

  it('crash leaves a non-idempotent child mid-run: recovery_required propagates to the wrapper', async () => {
    const ir = irParallel();
    ir.nodes[1].spec = { sideEffects: ['write'], cmd: 'charge-card' };
    ir.nodes[1].retry = { sideEffectClass: 'write', maxAttempts: 1 };
    const plan = compileOrThrow(ir);
    const startFn = vi.fn(async () => {});
    const vm1 = createVmEngine({ dir, now, startFn });
    const { planInstanceId: pi } = await vm1.start(plan);
    expect(startFn).toHaveBeenCalledTimes(1); // side effect may have fired

    const vm2 = createVmEngine({ dir, now, startFn });
    const report = await vm2.resume(pi);
    expect(report.recoveryRequired).toContain('a');
    expect(report.status).toBe('recovery_required');

    const st = await vm2.state(pi);
    expect(st.nodes.a.state).toBe('recovery_required');
    expect(st.nodes.fan.state).toBe('recovery_required'); // never joins over ambiguity
    expect(st.nodes.b.state).toBe('running'); // wait child unaffected
    expect(st.nodes.done.state).toBe('queued');
    expect(startFn).toHaveBeenCalledTimes(1); // NEVER re-run
  });

  it('duplicate delivery of a child event is a consume no-op across a crash', async () => {
    const plan = compileOrThrow(irParallel());
    const startFn = vi.fn(async () => {});
    const vm1 = createVmEngine({ dir, now, startFn });
    const { planInstanceId: pi } = await vm1.start(plan);

    const e = evt(pi, 'a', 3);
    expect((await vm1.deliver(e)).consumed).toBe(true);

    // crash + rebuild: cursor and consumption records recover from disk
    const vm2 = createVmEngine({ dir, now, startFn });
    await vm2.resume(pi);
    const dup = await vm2.deliver({ ...e });
    expect(dup.consumed).toBe(false);
    expect(dup.code).toBe('duplicate');

    const st = await vm2.state(pi);
    expect(st.nodes.a.state).toBe('completed');
    expect(st.nodes.fan.state).toBe('running');
    expect(startFn).toHaveBeenCalledTimes(1); // no second side-effect
  });
});

// IR v2 deadline plan: TIMEOUT 't' wraps WAIT_EVENT 'w' under an 'escalate'
// policy; 'done' waits on the wrapper.
function irTimeoutEscalate() {
  return {
    planVersion: 'v2',
    nodes: [
      { id: 't', op: 'TIMEOUT', deps: [], node: 'w', deadlineMs: 1000, onTimeout: 'escalate' },
      {
        id: 'w', op: 'WAIT_EVENT', deps: ['t'], timeoutMs: 5000,
        selector: { eventType: 'task.done' },
      },
      { id: 'done', op: 'COMPLETE', deps: ['t'] },
    ],
  };
}

describe('vmFaultInjection — IR v2 TIMEOUT + join idempotency', () => {
  it('TIMEOUT fires mid-node on deliver: deadline wins, deterministic escalate', async () => {
    let nowMs = Date.parse('2026-09-25T00:00:00.000Z');
    const startFn = vi.fn(async () => {});
    const vm = createVmEngine({ dir, now: () => new Date(nowMs), startFn });
    const { planInstanceId: pi } = await vm.start(compileOrThrow(irTimeoutEscalate()));
    let st = await vm.state(pi);
    expect(st.nodes.t.state).toBe('running');
    expect(st.nodes.w.state).toBe('running'); // wrapped node mid-flight

    // clock crosses the deadline while w is still running; the next deliver
    // (for w itself) must sweep the deadline BEFORE evaluating the event
    nowMs += 5000;
    const r = await vm.deliver(evt(pi, 'w', 99)); // seq > swept transitions' journal seq
    expect(r.consumed).toBe(false);
    expect(r.code).toBe('escalated'); // event lands on a parked node — escalated, never consumed

    st = await vm.state(pi);
    expect(st.nodes.t.state).toBe('completed'); // escalated wrapper completes
    expect(st.nodes.w.state).toBe('recovery_required'); // mid-flight child parked, never blind-recompleted
    expect(st.nodes.done.state).toBe('queued');
    expect(st.status).toBe('recovery_required');
    expect(st.recoveryReason).toMatch(/escalated|unclassifiable/); // fireTimeout escalated; late event overwritten
    expect(startFn).not.toHaveBeenCalled();

    // deterministic replay: rebuilt engine folds the same way from the journal
    const vm2 = createVmEngine({ dir, now: () => new Date(nowMs), startFn });
    const report = await vm2.resume(pi);
    expect(report.status).toBe('recovery_required');
    st = await vm2.state(pi);
    expect(st.nodes.t.state).toBe('completed');
    expect(st.nodes.w.state).toBe('recovery_required');
  });

  it('duplicate delivery at the join is idempotent: completed plan survives crash + redelivery', async () => {
    const plan = compileOrThrow(irParallel());
    const startFn = vi.fn(async () => {});
    const vm1 = createVmEngine({ dir, now, startFn });
    const { planInstanceId: pi } = await vm1.start(plan);

    const ea = evt(pi, 'a', 3);
    expect((await vm1.deliver(ea)).consumed).toBe(true);
    const eb = evt(pi, 'b', 3);
    expect((await vm1.deliver(eb)).consumed).toBe(true);
    expect((await vm1.state(pi)).status).toBe('completed'); // join folded, done completed

    // crash + rebuild: resume folds nothing twice; redelivery is a typed no-op
    const vm2 = createVmEngine({ dir, now, startFn });
    const report = await vm2.resume(pi);
    expect(report.status).toBe('completed');
    expect(report.recovered).not.toContain('fan');
    const dup = await vm2.deliver({ ...eb });
    expect(dup.consumed).toBe(false);
    expect(dup.code).toBe('duplicate');

    const st = await vm2.state(pi);
    expect(st.nodes.fan.state).toBe('completed');
    expect(st.nodes.done.state).toBe('completed');
    expect(startFn).toHaveBeenCalledTimes(1); // child a fired exactly once, ever

    // exactly ONE join fold in the fan journal — no double-complete records
    const fanJournal = await fs.readFile(journalPath(pi, 'fan'), 'utf8');
    expect(fanJournal.split('\n').filter((l) => l.includes('"to":"completed"'))).toHaveLength(1);
  });
});
