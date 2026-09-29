import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

import { CONTRACT_VERSION, validateRetry } from '../../../src/core/agentRuntime/contract.js';
import {
  appendEvent,
  readJournal,
  writeOperationState,
  deriveOperationState,
} from '../../../src/core/agentRuntime/eventStore.js';
import { reconcileOwnedOperations } from '../../../src/core/agentRuntime/recovery.js';
import { createSupervisor } from '../../../src/core/agentRuntime/supervisor.js';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-recovery-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function validEvent(operationId, seq, overrides = {}) {
  return {
    eventId: `evt-${operationId}-${seq}-${Math.random().toString(36).slice(2)}`,
    operationId,
    seq,
    eventType: 'operation.transition',
    observedAt: '2026-09-25T00:00:00.000Z',
    producerVersion: '3.0.8',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { from: 'queued', to: 'starting' },
    ...overrides,
  };
}

const transition = (operationId, seq, from, to, extra = {}) =>
  validEvent(operationId, seq, { safePayload: { from, to, ...extra } });

async function readAll(operationId) {
  const out = [];
  for await (const e of readJournal(dir, operationId)) out.push(e);
  return out;
}

const ctx = (over = {}) => ({
  runtimeDir: dir,
  processTable: {},
  fencingEpoch: 5,
  launchDisabled: false,
  ...over,
});

describe('SPEC §5 crash windows — reconcileOwnedOperations', () => {
  it('crash between terminal exit and terminal event commit → single idempotent terminal append', async () => {
    // journal proves running; process exited while supervisor was down;
    // exit status was recorded in the state cache before the crash.
    await appendEvent(dir, transition('op-exit', 1, 'queued', 'starting'));
    await appendEvent(dir, transition('op-exit', 2, 'starting', 'running'));
    await writeOperationState(dir, 'op-exit', {
      state: 'running', pid: 4242, processStartTime: 111, exitStatus: 0,
    });

    const report = await reconcileOwnedOperations(ctx());
    const r = report.results.find((x) => x.operationId === 'op-exit');
    expect(r.resolution).toBe('terminal_appended');
    expect(r.code).toBe('exited_unconfirmed');

    const events = await readAll('op-exit');
    expect(events).toHaveLength(3);
    expect(events[2].safePayload.to).toBe('completed');
    expect((await deriveOperationState(dir, 'op-exit')).state).toBe('completed');

    // idempotent on seq: second reconcile appends nothing
    const report2 = await reconcileOwnedOperations(ctx());
    expect(report2.results.find((x) => x.operationId === 'op-exit').resolution)
      .toBe('already_terminal');
    expect(await readAll('op-exit')).toHaveLength(3);
  });

  it('journal running, recorded PID alive but startTime mismatch (PID reuse) → recovery_required, zero kill calls', async () => {
    await appendEvent(dir, transition('op-reuse', 1, 'queued', 'starting'));
    await appendEvent(dir, transition('op-reuse', 2, 'starting', 'running'));
    await writeOperationState(dir, 'op-reuse', {
      state: 'running', pid: 31337, processStartTime: 999,
    });

    const killImpl = async () => { throw new Error('must never be called'); };
    const report = await reconcileOwnedOperations(ctx({
      // live process reusing the PID — different boot/start time: not ours
      processTable: { 31337: { alive: true, startTime: 12345 } },
      killImpl,
    }));

    const r = report.results.find((x) => x.operationId === 'op-reuse');
    expect(r.resolution).toBe('recovery_required');
    expect(r.code).toBe('live_mismatch');
    expect((await deriveOperationState(dir, 'op-reuse')).state).toBe('recovery_required');
  });

  it('crash after spawn, before PID/state record → orphan_possible, never kill, never spawn', async () => {
    // spawn side effect committed in the state cache but the PID record was
    // lost with the supervisor: a foreign/live PID cannot be proven ours.
    await writeOperationState(dir, 'op-orphan', {
      state: 'starting', spawned: true, fencingEpoch: 5, leaseEpoch: 5,
    });

    let spawned = 0;
    let killed = 0;
    const report = await reconcileOwnedOperations(ctx({
      processTable: { 777: { alive: true, startTime: 42 } },
      spawnImpl: async () => { spawned += 1; },
      killImpl: async () => { killed += 1; },
    }));

    const r = report.results.find((x) => x.operationId === 'op-orphan');
    expect(r.resolution).toBe('recovery_required');
    expect(r.code).toBe('orphan_possible');
    expect(spawned).toBe(0);
    expect(killed).toBe(0);
  });

  it('crash after start resolves, before operation.started flush → start_unconfirmed, never re-spawn', async () => {
    // state cache knows the launch was requested but the journal has no
    // start proof — journal is truth.
    await writeOperationState(dir, 'op-unconf', {
      state: 'starting', sideEffectClass: 'write',
    });

    const report = await reconcileOwnedOperations(ctx());
    const r = report.results.find((x) => x.operationId === 'op-unconf');
    expect(r.resolution).toBe('recovery_required');
    expect(r.code).toBe('start_unconfirmed');
    expect((await deriveOperationState(dir, 'op-unconf')).state).toBe('recovery_required');
  });

  it('journal running with no live owned process → recovery_required, no auto re-run', async () => {
    await appendEvent(dir, transition('op-dead', 1, 'queued', 'starting'));
    await appendEvent(dir, transition('op-dead', 2, 'starting', 'running'));
    await writeOperationState(dir, 'op-dead', {
      state: 'running', pid: 9999, processStartTime: 55,
    });

    let spawned = 0;
    const report = await reconcileOwnedOperations(ctx({
      processTable: {}, // nothing alive — and nothing provably ours
      spawnImpl: async () => { spawned += 1; },
    }));

    const r = report.results.find((x) => x.operationId === 'op-dead');
    expect(r.resolution).toBe('recovery_required');
    expect(r.code).toBe('exited_unconfirmed');
    expect(spawned).toBe(0);
  });

  it('stale owner: lower fencingEpoch → stale_owner reject before any durable write', async () => {
    await appendEvent(dir, transition('op-fence', 1, 'queued', 'starting'));
    await appendEvent(dir, transition('op-fence', 2, 'starting', 'running'));

    const before = await readAll('op-fence');
    const report = await reconcileOwnedOperations(ctx({ fencingEpoch: 2, ownerEpoch: 5 }));

    const r = report.results.find((x) => x.operationId === 'op-fence');
    expect(r.resolution).toBe('stale_owner');
    expect(await readAll('op-fence')).toHaveLength(before.length);
    expect((await deriveOperationState(dir, 'op-fence')).state).toBe('running');
  });

  it('kill switch at restart: zero launches, pending ops → recovery_required(launch_disabled)', async () => {
    await appendEvent(dir, transition('op-pending', 1, 'queued', 'starting'));

    let spawned = 0;
    const report = await reconcileOwnedOperations(ctx({
      launchDisabled: true,
      spawnImpl: async () => { spawned += 1; },
    }));

    const r = report.results.find((x) => x.operationId === 'op-pending');
    expect(r.resolution).toBe('recovery_required');
    expect(r.code).toBe('launch_disabled');
    expect(spawned).toBe(0);
    expect((await deriveOperationState(dir, 'op-pending')).state).toBe('recovery_required');
  });

  it('live owned process with matching (pid, processStartTime) resumes observation only', async () => {
    const child = spawn('sleep', ['5'], { detached: true });
    try {
      await appendEvent(dir, transition('op-live', 1, 'queued', 'starting'));
      await appendEvent(dir, transition('op-live', 2, 'starting', 'running'));
      const startTime = Date.now();
      await writeOperationState(dir, 'op-live', {
        state: 'running', pid: child.pid, processStartTime: startTime, leaseEpoch: 5,
      });

      const report = await reconcileOwnedOperations(ctx({
        processTable: { [child.pid]: { alive: true, startTime } },
      }));

      const r = report.results.find((x) => x.operationId === 'op-live');
      expect(r.resolution).toBe('resumed');
      expect((await deriveOperationState(dir, 'op-live')).state).toBe('running');
      // no events appended for a resume — observation only
      expect(await readAll('op-live')).toHaveLength(2);
    } finally {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already reaped */ }
    }
  });

  it.each([[1], [-1]])('nonzero integer exitStatus %i → single failed transition, never cancelled', async (code) => {
    const opId = `op-fail-${code}`;
    await appendEvent(dir, transition(opId, 1, 'queued', 'starting'));
    await appendEvent(dir, transition(opId, 2, 'starting', 'running'));
    await writeOperationState(dir, opId, {
      state: 'running', pid: 5150, processStartTime: 7, exitStatus: code,
    });

    const report = await reconcileOwnedOperations(ctx());
    const r = report.results.find((x) => x.operationId === opId);
    expect(r.resolution).toBe('terminal_appended');
    const events = await readAll(opId);
    expect(events).toHaveLength(3);
    expect(events[2].safePayload.to).toBe('failed');
  });

  it("string 'cancelled' exitStatus is not a recorded exit code → recovery_required, no terminal append", async () => {
    await appendEvent(dir, transition('op-str', 1, 'queued', 'starting'));
    await appendEvent(dir, transition('op-str', 2, 'starting', 'running'));
    await writeOperationState(dir, 'op-str', {
      state: 'running', pid: 6161, processStartTime: 9, exitStatus: 'cancelled',
    });

    const report = await reconcileOwnedOperations(ctx());
    const r = report.results.find((x) => x.operationId === 'op-str');
    expect(r.resolution).toBe('recovery_required');
    expect(r.code).toBe('exited_unconfirmed');
    expect((await deriveOperationState(dir, 'op-str')).state).toBe('recovery_required');
  });

  it('live owned PID wins over stale recorded exitStatus → resumed, no terminal append', async () => {
    const child = spawn('sleep', ['5'], { detached: true });
    try {
      await appendEvent(dir, transition('op-stale', 1, 'queued', 'starting'));
      await appendEvent(dir, transition('op-stale', 2, 'starting', 'running'));
      const startTime = Date.now();
      await writeOperationState(dir, 'op-stale', {
        state: 'running', pid: child.pid, processStartTime: startTime,
        exitStatus: 0, leaseEpoch: 5,
      });

      const report = await reconcileOwnedOperations(ctx({
        processTable: { [child.pid]: { alive: true, startTime } },
      }));

      const r = report.results.find((x) => x.operationId === 'op-stale');
      expect(r.resolution).toBe('resumed');
      expect((await deriveOperationState(dir, 'op-stale')).state).toBe('running');
      expect(await readAll('op-stale')).toHaveLength(2);
    } finally {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already reaped */ }
    }
  });
});

describe('no unsafe replay — G2-FR06', () => {
  it.each([
    ['write'],
    ['network'],
    ['destructive'],
    ['unknown-class'],
  ])('post-crash %s class → recovery_required; validateRetry forbids replay', async (klass) => {
    await appendEvent(dir, transition(`op-${klass}`, 1, 'queued', 'starting'));
    await appendEvent(dir, transition(`op-${klass}`, 2, 'starting', 'running'));
    await writeOperationState(dir, `op-${klass}`, {
      state: 'running', pid: 6000, processStartTime: 1, sideEffectClass: klass,
    });

    const report = await reconcileOwnedOperations(ctx());
    const r = report.results.find((x) => x.operationId === `op-${klass}`);
    expect(r.resolution).toBe('recovery_required');
    // even if a caller tried, replay of these classes is typed-rejected
    expect(validateRetry(klass, 2).ok).toBe(false);
  });

  it('a full reconcile performs zero spawn and zero unproven kills across the whole matrix', async () => {
    for (const [opId, to] of [['a', 'starting'], ['b', 'running'], ['c', 'cancel_pending']]) {
      await appendEvent(dir, transition(`op-m-${opId}`, 1, 'queued', 'starting'));
      if (to !== 'starting') {
        await appendEvent(dir, transition(`op-m-${opId}`, 2, 'starting', to));
      }
    }

    let spawned = 0;
    let killed = 0;
    const report = await reconcileOwnedOperations(ctx({
      processTable: { 424242: { alive: true, startTime: 0 } },
      spawnImpl: async () => { spawned += 1; },
      killImpl: async () => { killed += 1; },
    }));

    expect(report.results).toHaveLength(3);
    for (const r of report.results) expect(r.resolution).toBe('recovery_required');
    expect(spawned).toBe(0);
    expect(killed).toBe(0);
  });
});

describe('writer→reader integration — supervisor-persisted launch metadata (C92-E-03)', () => {
  it('a real supervisor running record reconciles as resumed/alive_owned, not exited_unconfirmed', async () => {
    const proc = new EventEmitter();
    proc.pid = 8123;
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();

    const sup = createSupervisor({
      runtimeDir: dir,
      config: { enabled: true },
      spawnImpl: () => proc,
      killImpl: () => {},
      limits: { pollIntervalMs: 60_000 },
    });
    const handle = await sup.start(
      { operationId: 'op-live', command: 'sleep 30', sideEffectClass: 'pure', attempt: 1 },
      {},
    );
    expect(handle.state).toBe('running');

    const rec = JSON.parse(await fs.readFile(path.join(dir, 'state', 'op-live.json'), 'utf8'));
    expect(rec.pid).toBe(8123);
    expect(Number.isFinite(rec.processStartTime)).toBe(true);

    // Fresh owner + process table that proves the recorded pid alive.
    const report = await reconcileOwnedOperations(ctx({
      processTable: { 8123: { alive: true, startTime: rec.processStartTime } },
    }));
    const r = report.results.find((x) => x.operationId === 'op-live');
    expect(r.resolution).toBe('resumed');
    expect(r.code).toBe('alive_owned');
    await sup.close();
  });
});
