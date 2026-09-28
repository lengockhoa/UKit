import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSupervisor } from '../../../src/core/agentRuntime/supervisor.js';
import { deriveOperationState, readJournal } from '../../../src/core/agentRuntime/eventStore.js';
import { isTerminal } from '../../../src/core/agentRuntime/contract.js';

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
        limits: { pollIntervalMs: 20 },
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it('ENOSPC on artifact write → typed failed event with code, no retry-storm, journal valid', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = createSupervisor({
        runtimeDir,
        config: { enabled: true },
        limits: { pollIntervalMs: 20 },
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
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
      await fs.rm(runtimeDir, { recursive: true, force: true });
      await fs.rm(path.join(runtimeDir, '..', escaped), { force: true });
    }
  });
});
