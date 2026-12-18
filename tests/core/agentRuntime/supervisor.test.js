import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { createSupervisor } from '../../../src/core/agentRuntime/supervisor.js';
import { appendEvent, deriveOperationState, readJournal } from '../../../src/core/agentRuntime/eventStore.js';
import { isTerminal } from '../../../src/core/agentRuntime/contract.js';
import { reconcileOwnedOperations } from '../../../src/core/agentRuntime/recovery.js';

const PRODUCER = 'supervisor-test';

async function tmpdir(prefix = 'ukit-sup-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function collectEvents(runtimeDir, operationId) {
  const events = [];
  for await (const e of readJournal(runtimeDir, operationId)) events.push(e);
  return events;
}

async function waitForTerminal(runtimeDir, operationId, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { state } = await deriveOperationState(runtimeDir, operationId);
    if (state && isTerminal(state)) return state;
    if (Date.now() > deadline) throw new Error(`timed out waiting terminal state, last=${state}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** The usage record is emitted at the terminal boundary, which can trail the derived terminal state under load. */
async function waitForUsageRecords(emitted, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const records = emitted.filter((record) => record.semantic_name === 'subagent.usage');
    if (records.length > 0 || Date.now() > deadline) return records;
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** Poll the persisted state file until it reports a terminal state. */
async function waitForStateFile(runtimeDir, operationId, timeoutMs = 15_000) {
  const file = path.join(runtimeDir, 'state', `${operationId}.json`);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const rec = JSON.parse(await fs.readFile(file, 'utf8'));
      if (rec.state && isTerminal(rec.state)) return rec;
    } catch {
      // File not yet written — keep polling.
    }
    if (Date.now() > deadline) throw new Error(`timed out waiting terminal state file for ${operationId}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** Fake clock: manual now + collectable timers; fire() awaits callbacks. */
function fakeClock(startNow = 1_000_000) {
  const timers = new Map();
  let id = 0;
  const clock = {
    now: startNow,
    setTimeout(cb, ms) {
      const t = { cb, at: clock.now + ms, cleared: false };
      timers.set(++id, t);
      return id;
    },
    clearTimeout(tid) {
      const t = timers.get(tid);
      if (t) t.cleared = true;
    },
    async fire(toNow) {
      clock.now = toNow;
      for (const t of [...timers.values()]) {
        if (!t.cleared && t.at <= clock.now) {
          timers.delete([...timers.entries()].find(([, v]) => v === t)[0]);
          await t.cb();
        }
      }
    },
  };
  return clock;
}

/** Fake spawnImpl producing a controllable child. */
function fakeSpawn() {
  const calls = [];
  const impl = (argv, opts) => {
    const proc = new EventEmitter();
    proc.pid = 4000 + calls.length;
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.killed = false;
    proc.exitCode = null;
    calls.push({ argv, opts, proc });
    queueMicrotask(() => {});
    return proc;
  };
  impl.calls = calls;
  return impl;
}

describe('supervisor (TASK-003)', () => {
  it('start fast read-only command → completed terminal event; journal has valid seq chain', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        limits: { pollIntervalMs: 60_000 },
      });
      const handle = await sup.start(
        { operationId: 'op-fast', command: 'echo ok', sideEffectClass: 'read_only', attempt: 1 },
        {},
      );
      expect(handle.operationId).toBe('op-fast');
      expect(typeof handle.pid).toBe('number');

      const state = await waitForTerminal(runtimeDir, 'op-fast');
      expect(state).toBe('completed');

      const events = await collectEvents(runtimeDir, 'op-fast');
      expect(events.length).toBeGreaterThanOrEqual(3);
      events.forEach((e, i) => expect(e.seq).toBe(i + 1));
      const terminal = events.at(-1);
      expect(terminal.eventType).toBe('operation.transition');
      expect(terminal.safePayload.to).toBe('completed');
      expect(terminal.artifactRefs.some((r) => r.stream === 'stdout')).toBe(true);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('start slow command → handle state running, then one persisted terminal event', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = createSupervisor({ runtimeDir, config: { enabled: true }, limits: { pollIntervalMs: 20 } });
      const handle = await sup.start(
        { operationId: 'op-slow', command: 'sleep 0.15', sideEffectClass: 'read_only', attempt: 1 },
        {},
      );
      expect(handle.state).toBe('running');
      const state = await waitForTerminal(runtimeDir, 'op-slow');
      expect(state).toBe('completed');
      const events = await collectEvents(runtimeDir, 'op-slow');
      const terminals = events.filter((e) => isTerminal(e.safePayload?.to));
      expect(terminals).toHaveLength(1);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('silent-live process stays running, never killed; ≤1 observation per tier', async () => {
    const runtimeDir = await tmpdir();
    const clock = fakeClock();
    const spawnImpl = fakeSpawn();
    const killCalls = [];
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        clock,
        spawnImpl,
        killImpl: (sig, target) => killCalls.push({ sig, target }),
        limits: { pollIntervalMs: 1000 },
      });
      const handle = await sup.start(
        {
          operationId: 'op-silent',
          argv: ['fake-sleep'],
          sideEffectClass: 'pure',
          attempt: 1,
          wallTimeoutMs: 60_000,
          stallTimeoutMs: 30_000,
        },
        { silentAfterMs: 5_000 },
      );
      expect(handle.state).toBe('running');

      // Advance well past silentAfterMs; several ticks, no output.
      for (let i = 1; i <= 10; i++) await clock.fire(1_000_000 + i * 1000);

      expect(killCalls).toHaveLength(0);
      const events = await collectEvents(runtimeDir, 'op-silent');
      const observations = events.filter((e) => e.eventType === 'operation.observation');
      const silentObs = observations.filter((e) => e.safePayload?.class === 'silent_live');
      expect(silentObs.length).toBeLessThanOrEqual(1);
      const { state } = await deriveOperationState(runtimeDir, 'op-silent');
      expect(state).toBe('running');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('wall timeout → cancel_pending → cancelled; process group fully reaped via -pgid', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = createSupervisor({ runtimeDir, config: { enabled: true }, limits: { pollIntervalMs: 20, killGraceMs: 50 } });
      const handle = await sup.start(
        {
          operationId: 'op-timeout',
          command: "sleep 30 & sleep 30",
          sideEffectClass: 'pure',
          attempt: 1,
          wallTimeoutMs: 80,
        },
        {},
      );
      expect(handle.state).toBe('running');
      const pgid = handle.pid; // detached → child is its own group leader

      const state = await waitForTerminal(runtimeDir, 'op-timeout');
      expect(state).toBe('cancelled');

      const events = await collectEvents(runtimeDir, 'op-timeout');
      const tos = events.filter((e) => e.eventType === 'operation.transition').map((e) => e.safePayload.to);
      expect(tos).toEqual(['starting', 'running', 'cancel_pending', 'cancelled']);

      // Group reaped: signal 0 on the negative pgid must fail.
      let alive = true;
      try {
        process.kill(-pgid, 0);
      } catch {
        alive = false;
      }
      expect(alive).toBe(false);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('disableLaunches → start() returns typed launch_disabled; zero fs writes; enable resumes', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = createSupervisor({ runtimeDir, config: { enabled: true }, limits: { pollIntervalMs: 20 } });
      sup.disableLaunches();
      const res = await sup.start(
        { operationId: 'op-blocked', command: 'echo no', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      expect(res).toEqual({ unsupported: true, code: 'launch_disabled' });
      // No journal/state files created for refused launch.
      await expect(fs.stat(path.join(runtimeDir, 'events', 'op-blocked.jsonl'))).rejects.toMatchObject({ code: 'ENOENT' });

      sup.enableLaunches();
      const handle = await sup.start(
        { operationId: 'op-after', command: 'echo ok', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      expect(handle.operationId).toBe('op-after');
      await waitForTerminal(runtimeDir, 'op-after');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('invalid spec → typed invalid_spec, no spawn', async () => {
    const runtimeDir = await tmpdir();
    const spawnImpl = fakeSpawn();
    try {
      const sup = createSupervisor({ runtimeDir, config: { enabled: true }, spawnImpl });
      const res = await sup.start({ operationId: 'op-bad', attempt: 1 }, {});
      expect(res).toEqual({ unsupported: true, code: 'invalid_spec' });
      expect(spawnImpl.calls).toHaveLength(0);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('N ticks with no transition → zero journal/state appends (no per-tick writes)', async () => {
    const runtimeDir = await tmpdir();
    const clock = fakeClock();
    const spawnImpl = fakeSpawn();
    const appends = [];
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        clock,
        spawnImpl,
        limits: { pollIntervalMs: 1000 },
        appendEventImpl: async (dir, ev, opts) => {
          appends.push(ev);
          const { appendEvent } = await import('../../../src/core/agentRuntime/eventStore.js');
          return appendEvent(dir, ev, opts);
        },
      });
      await sup.start(
        { operationId: 'op-quiet', argv: ['x'], sideEffectClass: 'pure', attempt: 1, wallTimeoutMs: 600_000 },
        {},
      );
      const before = appends.length; // starting + running
      for (let i = 1; i <= 3; i++) await clock.fire(1_000_000 + i * 1000); // within silentAfterMs default? none set → live_progressing
      expect(appends.length).toBe(before);
      const { state } = await deriveOperationState(runtimeDir, 'op-quiet');
      expect(state).toBe('running');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('ENOSPC on artifact write → typed failed event with code, no retry-storm, journal valid', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        limits: { pollIntervalMs: 60_000 },
        artifactDeps: {
          writeImpl: async () => {
            const err = new Error('no space');
            err.code = 'ENOSPC';
            throw err;
          },
        },
      });
      const handle = await sup.start(
        { operationId: 'op-enospc', command: 'echo hello', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      expect(handle.operationId).toBe('op-enospc');
      const state = await waitForTerminal(runtimeDir, 'op-enospc');
      expect(state).toBe('failed');

      const events = await collectEvents(runtimeDir, 'op-enospc');
      const terminal = events.at(-1);
      expect(terminal.safePayload.to).toBe('failed');
      expect(terminal.safePayload.error?.code).toBe('enospc');
      events.forEach((e, i) => expect(e.seq).toBe(i + 1));
      // No restart: journal has exactly one 'failed' transition.
      expect(events.filter((e) => e.safePayload?.to === 'failed')).toHaveLength(1);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('kill switch mid-restart-reconcile → no launch, evidence preserved, reconcile resolves safely', async () => {
    const runtimeDir = await tmpdir();
    try {
      // Evidence: a prior operation's journal stays intact under the switch.
      const sup1 = createSupervisor({ runtimeDir, config: { enabled: true }, limits: { pollIntervalMs: 20 } });
      await sup1.start(
        { operationId: 'op-evidence', command: 'echo keep', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      await waitForTerminal(runtimeDir, 'op-evidence');
      await sup1.close();

      const sup2 = createSupervisor({ runtimeDir, config: { enabled: true }, limits: { pollIntervalMs: 20 } });
      sup2.disableLaunches();
      const report = await sup2.reconcile();
      expect(report).toHaveProperty('results');
      const res = await sup2.start(
        { operationId: 'op-during-reconcile', command: 'echo x', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      expect(res).toEqual({ unsupported: true, code: 'launch_disabled' });

      const events = await collectEvents(runtimeDir, 'op-evidence');
      expect(events.at(-1).safePayload.to).toBe('completed');
      await sup2.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('starting journal append failure → start() rejects, spawn never released (C90-08)', async () => {
    const runtimeDir = await tmpdir();
    const spawnImpl = fakeSpawn();
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        spawnImpl,
        appendEventImpl: async () => {
          const err = new Error('journal write failed');
          err.code = 'EIO';
          throw err;
        },
      });
      await expect(sup.start(
        { operationId: 'op-journal-fail', command: 'echo ok', sideEffectClass: 'read_only', attempt: 1 },
        {},
      )).rejects.toThrow('journal write failed');
      // The side effect must never be released without a durable start record.
      expect(spawnImpl.calls).toHaveLength(0);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('traversal operationId → start() rejects typed invalid_operation_id, nothing escapes (W2-B2)', async () => {
    const runtimeDir = await tmpdir();
    const spawnImpl = fakeSpawn();
    const escaped = `c91-escape-${process.pid}.jsonl`;
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        spawnImpl,
      });
      await expect(sup.start(
        { operationId: `../../${escaped.replace(/\.jsonl$/, '')}`, command: 'echo ok', sideEffectClass: 'read_only', attempt: 1 },
        {},
      )).rejects.toMatchObject({ code: 'invalid_operation_id' });
      expect(spawnImpl.calls).toHaveLength(0);
      await expect(fs.stat(path.join(runtimeDir, '..', escaped))).rejects.toMatchObject({ code: 'ENOENT' });
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      await fs.rm(path.join(runtimeDir, '..', escaped), { force: true });
    }
  });
});

describe('C92 regressions — kill target, spawn-fail edge, launch metadata', () => {
  it('cancel of a running op signals the owned group (-pgid), never target 0', async () => {
    const runtimeDir = await tmpdir();
    const spawnImpl = fakeSpawn();
    const killCalls = [];
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        spawnImpl,
        killImpl: (signal, target) => killCalls.push({ signal, target }),
        limits: { pollIntervalMs: 60_000, killGraceMs: 30 },
      });
      const handle = await sup.start(
        { operationId: 'op-killgroup', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      expect(handle.state).toBe('running');
      const pgid = spawnImpl.calls[0].proc.pid;

      const res = await sup.cancel('op-killgroup');
      expect(res).toEqual({ ok: true });

      const term = killCalls.find((c) => c.signal === 'SIGTERM');
      expect(term).toBeTruthy();
      expect(term.target).toBe(-pgid);
      expect(killCalls.some((c) => c.target === 0 || Object.is(c.target, -0))).toBe(false);

      spawnImpl.calls[0].proc.emit('exit', 143, 'SIGTERM');
      expect(await waitForTerminal(runtimeDir, 'op-killgroup')).toBe('cancelled');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('cancel in the pre-spawn window never targets pgid 0 (C92-E-01)', async () => {
    const runtimeDir = await tmpdir();
    const spawnImpl = fakeSpawn();
    const killCalls = [];
    try {
      // Hold the 'starting' journal append so op.state === 'starting' AND
      // op.pgid === null while cancel() runs — the deterministic window.
      let releaseStart;
      const startingGate = new Promise((resolve) => { releaseStart = resolve; });
      const appendEventImpl = async (dir, event) => {
        if (event.eventType === 'operation.transition' && event.safePayload?.to === 'starting') {
          await startingGate;
        }
        return appendEvent(dir, event);
      };
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        spawnImpl,
        appendEventImpl,
        killImpl: (signal, target) => killCalls.push({ signal, target }),
      });

      const startP = sup.start(
        { operationId: 'op-prespawn', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      await Promise.resolve(); // start() commits 'starting' and suspends on the gate

      const res = await sup.cancel('op-prespawn');
      expect(res).toEqual({ ok: true });
      // C92-E-01: no call path may reach killImpl with 0/-0 — that would
      // signal the supervisor's OWN process group.
      expect(killCalls.some((c) => c.target === 0 || Object.is(c.target, -0))).toBe(false);

      releaseStart();
      await startP;
      // A child spawned after the cancel must still be reaped — by ITS OWN
      // group id, not by group 0.
      const pgid = spawnImpl.calls[0].proc.pid;
      spawnImpl.calls[0].proc.emit('exit', 137, 'SIGKILL');
      expect(await waitForTerminal(runtimeDir, 'op-prespawn')).toBe('cancelled');
      expect(killCalls.some((c) => c.signal === 'SIGKILL' && c.target === -pgid)).toBe(true);
      expect(killCalls.some((c) => c.target === 0 || Object.is(c.target, -0))).toBe(false);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('spawnImpl throwing lands the op in terminal failed (C92-E-02)', async () => {
    const runtimeDir = await tmpdir();
    const killCalls = [];
    try {
      // Default spawnImpl IS the production failure mode: Node throws
      // ERR_INVALID_ARG_VALUE synchronously on a NUL-bearing argv element.
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        killImpl: (signal, target) => killCalls.push({ signal, target }),
      });
      const res = await sup.start(
        { operationId: 'op-spawnfail', argv: ['/bin/echo', 'bad\0arg'], sideEffectClass: 'read_only', attempt: 1 },
        {},
      );
      expect(res).toEqual({ ok: false, code: 'spawn_failed' });

      const events = await collectEvents(runtimeDir, 'op-spawnfail');
      const tos = events.filter((e) => e.eventType === 'operation.transition').map((e) => e.safePayload.to);
      expect(tos).toEqual(['starting', 'failed']);

      const rec = JSON.parse(await fs.readFile(path.join(runtimeDir, 'state', 'op-spawnfail.json'), 'utf8'));
      expect(rec.state).toBe('failed');
      expect(isTerminal(rec.state)).toBe(true);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('close() after a spawn failure kills nothing (C92-E-02)', async () => {
    const runtimeDir = await tmpdir();
    const killCalls = [];
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        killImpl: (signal, target) => killCalls.push({ signal, target }),
      });
      const res = await sup.start(
        { operationId: 'op-closefail', argv: ['/bin/echo', 'bad\0arg'], sideEffectClass: 'read_only', attempt: 1 },
        {},
      );
      expect(res).toEqual({ ok: false, code: 'spawn_failed' });
      await sup.close();
      // Op is terminal → close() sees no live child → zero kill calls.
      expect(killCalls).toHaveLength(0);
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('close() during the pre-spawn window lands a spawn throw terminal cancelled (C92-E-02 close window)', async () => {
    const runtimeDir = await tmpdir();
    const killCalls = [];
    try {
      // Same gate as the cancel() window test: hold the 'starting' journal
      // append so close() runs while op.state === 'starting' AND
      // op.pgid === null — the deterministic window the reviewer flagged.
      let releaseStart;
      const startingGate = new Promise((resolve) => { releaseStart = resolve; });
      const appendEventImpl = async (dir, event) => {
        if (event.eventType === 'operation.transition' && event.safePayload?.to === 'starting') {
          await startingGate;
        }
        return appendEvent(dir, event);
      };
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        spawnImpl: () => {
          const err = new Error("The argument 'args[1]' must be a string without null bytes.");
          err.code = 'ERR_INVALID_ARG_VALUE';
          throw err;
        },
        appendEventImpl,
        killImpl: (signal, target) => killCalls.push({ signal, target }),
      });

      const startP = sup.start(
        { operationId: 'op-closethrow', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      await Promise.resolve(); // start() commits 'starting' and suspends on the gate

      const closeP = sup.close();
      releaseStart();

      // close() must claim the op via starting → cancel_pending, so the
      // spawn throw resolves through the legal cancel_pending → cancelled
      // edge instead of being rejected as illegal starting → cancelled.
      expect(await startP).toEqual({ ok: false, code: 'spawn_failed' });
      await closeP;

      const events = await collectEvents(runtimeDir, 'op-closethrow');
      const tos = events.filter((e) => e.eventType === 'operation.transition').map((e) => e.safePayload.to);
      expect(tos).toEqual(['starting', 'cancel_pending', 'cancelled']);

      const rec = await waitForStateFile(runtimeDir, 'op-closethrow');
      expect(rec.state).toBe('cancelled');
      // The spawn threw — nothing was ever owned, so nothing may be signalled.
      expect(killCalls).toHaveLength(0);
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('close() during the pre-spawn window reaps a successful spawn on its own pgid (C92-E-02 close window)', async () => {
    const runtimeDir = await tmpdir();
    const spawnImpl = fakeSpawn();
    const killCalls = [];
    try {
      let releaseStart;
      const startingGate = new Promise((resolve) => { releaseStart = resolve; });
      const appendEventImpl = async (dir, event) => {
        if (event.eventType === 'operation.transition' && event.safePayload?.to === 'starting') {
          await startingGate;
        }
        return appendEvent(dir, event);
      };
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        spawnImpl,
        appendEventImpl,
        killImpl: (signal, target) => killCalls.push({ signal, target }),
        limits: { pollIntervalMs: 60_000 },
      });

      const startP = sup.start(
        { operationId: 'op-closespawn', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      await Promise.resolve(); // start() commits 'starting' and suspends on the gate

      const closeP = sup.close();
      releaseStart();
      const handle = await startP;

      // close() claimed the op cancel_pending — the 'running' edge is never
      // committed — and the child spawned in the gap is reaped by its REAL
      // group id on the post-spawn path.
      expect(handle.state).toBe('cancel_pending');
      const pgid = spawnImpl.calls[0].proc.pid;
      expect(killCalls).toEqual([{ signal: 'SIGKILL', target: -pgid }]);

      spawnImpl.calls[0].proc.emit('exit', 137, 'SIGKILL');
      expect(await waitForTerminal(runtimeDir, 'op-closespawn')).toBe('cancelled');
      await closeP;

      const events = await collectEvents(runtimeDir, 'op-closespawn');
      const tos = events.filter((e) => e.eventType === 'operation.transition').map((e) => e.safePayload.to);
      expect(tos).toEqual(['starting', 'cancel_pending', 'cancelled']);

      const rec = await waitForStateFile(runtimeDir, 'op-closespawn');
      expect(rec.state).toBe('cancelled');
      expect(rec.pid).toBe(pgid);
      expect(killCalls.some((c) => c.target === 0 || Object.is(c.target, -0))).toBe(false);
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('persisted running record carries pid + processStartTime and reconciles as alive_owned (C92-E-03)', async () => {
    const runtimeDir = await tmpdir();
    try {
      // Real detached child so the launch metadata is genuinely produced.
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        limits: { pollIntervalMs: 60_000 },
      });
      const handle = await sup.start(
        { operationId: 'op-live-meta', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      expect(handle.state).toBe('running');

      const rec = JSON.parse(await fs.readFile(path.join(runtimeDir, 'state', 'op-live-meta.json'), 'utf8'));
      expect(rec.state).toBe('running');
      expect(rec.pid).toBe(handle.pid);
      expect(Number.isFinite(rec.processStartTime)).toBe(true);

      // Fresh owner, process table proves the recorded pid alive.
      const report = await reconcileOwnedOperations({
        runtimeDir,
        processTable: { [handle.pid]: { alive: true, startTime: rec.processStartTime } },
        fencingEpoch: 5,
        launchDisabled: false,
      });
      const r = report.results.find((x) => x.operationId === 'op-live-meta');
      expect(r.code).not.toBe('exited_unconfirmed');
      expect(r.resolution).toBe('resumed');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('terminal transition does not clobber launch metadata; exitStatus lands (C92-E-03)', async () => {
    const runtimeDir = await tmpdir();
    const spawnImpl = fakeSpawn();
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        spawnImpl,
        killImpl: () => {},
        limits: { pollIntervalMs: 60_000 },
      });
      const handle = await sup.start(
        { operationId: 'op-meta', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      const running = JSON.parse(await fs.readFile(path.join(runtimeDir, 'state', 'op-meta.json'), 'utf8'));
      expect(running.state).toBe('running');
      expect(running.pid).toBe(handle.pid);
      expect(Number.isFinite(running.processStartTime)).toBe(true);

      spawnImpl.calls[0].proc.emit('exit', 0, null);
      expect(await waitForTerminal(runtimeDir, 'op-meta')).toBe('completed');
      // close() drains the op chain — the terminal state-file write (which
      // lands after the journal append inside the same enqueued step) is
      // flushed before we read it.
      await sup.close();

      const done = JSON.parse(await fs.readFile(path.join(runtimeDir, 'state', 'op-meta.json'), 'utf8'));
      expect(done.state).toBe('completed');
      // writeOperationState is a full overwrite — launch fields must survive.
      expect(done.pid).toBe(handle.pid);
      expect(done.processStartTime).toBe(running.processStartTime);
      expect(done.exitStatus).toBe(0);
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('two ops, one failing to spawn — survivor is cancelled on its own pgid (C92-E-01+E-02)', async () => {
    const runtimeDir = await tmpdir();
    const killCalls = [];
    try {
      const inner = fakeSpawn();
      const spawnImpl = (argv, opts) => {
        if (argv.some((a) => String(a).includes('\0'))) {
          const err = new Error("The argument 'args[1]' must be a string without null bytes.");
          err.code = 'ERR_INVALID_ARG_VALUE';
          throw err;
        }
        return inner(argv, opts);
      };
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        spawnImpl,
        killImpl: (signal, target) => killCalls.push({ signal, target }),
        limits: { pollIntervalMs: 60_000, killGraceMs: 30 },
      });

      const a = await sup.start(
        { operationId: 'op-a', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 },
        {},
      );
      expect(a.state).toBe('running');
      const b = await sup.start(
        { operationId: 'op-b', argv: ['/bin/echo', 'bad\0arg'], sideEffectClass: 'read_only', attempt: 1 },
        {},
      );
      expect(b).toEqual({ ok: false, code: 'spawn_failed' });

      const bEvents = await collectEvents(runtimeDir, 'op-b');
      const bTos = bEvents.filter((e) => e.eventType === 'operation.transition').map((e) => e.safePayload.to);
      expect(bTos).toEqual(['starting', 'failed']);
      // A failed-spawn op contributes no kill call — it owns nothing.
      expect(killCalls).toHaveLength(0);

      const res = await sup.cancel('op-a');
      expect(res).toEqual({ ok: true });
      const pgidA = inner.calls[0].proc.pid;
      inner.calls[0].proc.emit('exit', 143, 'SIGTERM');
      expect(await waitForTerminal(runtimeDir, 'op-a')).toBe('cancelled');
      await sup.close();

      // Every kill targets the survivor's own group; nothing else exists.
      expect(killCalls.length).toBeGreaterThan(0);
      for (const c of killCalls) expect(c.target).toBe(-pgidA);
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
describe('supervisor subagent usage provenance', () => {
  it('emits one subagent usage record from typed spec provenance on completion', async () => {
    const runtimeDir = await tmpdir();
    const emitted = [];
    const recorder = { emit(record) { emitted.push(record); return { status: 'accepted' }; } };
    try {
      const config = buildDefaultRuntimeConfig({
        subagentOrchestrator: { telemetry: { stage: 'shadow' } },
      });
      const sup = createSupervisor({
        runtimeDir,
        config: { ...config, enabled: true },
        telemetry: { recorder, projectRoot: runtimeDir },
      });
      await sup.start({
        operationId: 'op-subagent-usage',
        command: 'echo ok',
        sideEffectClass: 'read_only',
        attempt: 1,
        subagentUsage: { components: [{ ref: 'f1', text: 'abc' }, { ref: 'f1', text: 'abc' }] },
        parentRunId: 'run-parent',
      });
      expect(await waitForTerminal(runtimeDir, 'op-subagent-usage')).toBe('completed');
      const records = await waitForUsageRecords(emitted);
      expect(records).toHaveLength(1);
      expect(records[0].payload.kind).toBe('child-run');
      expect(records[0].payload.components).toHaveLength(1);
      expect(records[0].payload.components[0].count).toBe(2);
      expect(records[0].payload.parent_run_ref).toBe('run-parent');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('emits empty subagent provenance rather than fabricating absent inputs', async () => {
    const runtimeDir = await tmpdir();
    const emitted = [];
    const recorder = { emit(record) { emitted.push(record); return { status: 'accepted' }; } };
    try {
      const config = buildDefaultRuntimeConfig({
        subagentOrchestrator: { telemetry: { stage: 'shadow' } },
      });
      const sup = createSupervisor({
        runtimeDir,
        config: { ...config, enabled: true },
        telemetry: { recorder, projectRoot: runtimeDir },
      });
      await sup.start({ operationId: 'op-subagent-absent', command: 'echo ok', sideEffectClass: 'read_only', attempt: 1 });
      expect(await waitForTerminal(runtimeDir, 'op-subagent-absent')).toBe('completed');
      const records = await waitForUsageRecords(emitted);
      expect(records).toHaveLength(1);
      expect(records[0].payload.components).toEqual([]);
      expect(records[0].payload.parent_run_ref).toBeNull();
      expect(records[0].payload.count).toBe(0);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('emits one subagent usage record for a cancelled operation', async () => {
    const runtimeDir = await tmpdir();
    const emitted = [];
    const recorder = { emit(record) { emitted.push(record); return { status: 'accepted' }; } };
    const config = buildDefaultRuntimeConfig({ subagentOrchestrator: { telemetry: { stage: 'shadow' } } });
    const sup = createSupervisor({
      runtimeDir,
      config: { ...config, enabled: true },
      telemetry: { recorder, projectRoot: runtimeDir },
      limits: { pollIntervalMs: 20, killGraceMs: 50 },
    });
    try {
      await sup.start({ operationId: 'op-subagent-cancel', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 });
      expect((await sup.cancel('op-subagent-cancel')).ok).toBe(true);
      expect(await waitForTerminal(runtimeDir, 'op-subagent-cancel')).toBe('cancelled');
      const deadline = Date.now() + 2_000;
      while (!emitted.some((record) => record.semantic_name === 'subagent.usage') && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(emitted.filter((record) => record.semantic_name === 'subagent.usage')).toHaveLength(1);
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
