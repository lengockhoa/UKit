/**
 * V-02 host lane adapters (AGENT_VM_RUNTIME_PLAN item V2).
 *
 * Parity contract: the owned-runner spawn → journal → terminal sequence
 * is identical per host lane (omp / claude-code / codex); a host without
 * the required primitives reports `unsupported` + typed reason and
 * refuses launches with zero fs writes — never a faked completion.
 *
 * G-V2 honesty: no lane claims `supported` from primitives alone; live
 * host E2E is an explicit evidence declaration (`liveHostE2E`), and in
 * this environment claude-code/codex stay `unsupported-probe`.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

import {
  HOST_NAMES,
  HOST_ADAPTERS,
  HOST_SUPPORTED,
  HOST_UNSUPPORTED_PROBE,
  HOST_UNSUPPORTED,
  OWNED_COMPLETION_API,
  detectHost,
  probeHostAdapter,
  listHostAdapters,
} from '../../../src/core/agentRuntime/adapters.js';
import { buildHostCapabilityMap } from '../../../src/core/agentRuntime/runtimeSupport.js';
import { createSupervisor } from '../../../src/core/agentRuntime/supervisor.js';
import {
  deriveOperationState,
  readJournal,
  appendEvent,
  writeOperationState,
} from '../../../src/core/agentRuntime/eventStore.js';
import { reconcileOwnedOperations } from '../../../src/core/agentRuntime/recovery.js';
import { CONTRACT_VERSION, isTerminal } from '../../../src/core/agentRuntime/contract.js';

const LANES = [...HOST_NAMES, 'no-lane'];

async function tmpdir(prefix = 'ukit-host-') {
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

/** Per-lane supervisor; `no-lane` exercises the pre-V2 contract. */
function makeSupervisor(runtimeDir, lane, over = {}) {
  return createSupervisor({
    runtimeDir,
    config: { enabled: true },
    limits: { pollIntervalMs: 20 },
    ...(lane === 'no-lane' ? {} : { host: lane }),
    ...over,
  });
}

function laneSpec(lane, operationId, command) {
  return {
    operationId,
    ...(lane === 'no-lane' ? {} : { host: lane }),
    command,
    sideEffectClass: 'read_only',
    attempt: 1,
  };
}

describe('V-02 host adapter capability map', () => {
  it('every lane reports a completionApi and an honest status — never faked supported', () => {
    const map = buildHostCapabilityMap();
    expect(Object.keys(map).sort()).toEqual([...HOST_NAMES].sort());
    for (const name of HOST_NAMES) {
      const entry = map[name];
      // No engine exposes a host-owned durable completion API; every
      // lane names UKit's own journal channel.
      expect(entry.completionApi).toBe(OWNED_COMPLETION_API);
      expect([HOST_SUPPORTED, HOST_UNSUPPORTED_PROBE, HOST_UNSUPPORTED])
        .toContain(entry.supported);
      // G-V2: without live host E2E evidence a probe may never upgrade.
      expect(entry.supported).not.toBe(HOST_SUPPORTED);
      expect(entry.reason).toBeTruthy();
    }
  });

  it('unknown host → unsupported/unknown_host with no capability fields fabricated', () => {
    const p = probeHostAdapter('gemini-cli');
    expect(p.supported).toBe(HOST_UNSUPPORTED);
    expect(p.reason).toBe('unknown_host');
    expect(p.name).toBeNull();
    expect(p.completionApi).toBeNull();
    expect(probeHostAdapter('')).toEqual(p);
  });

  it('win32 → unsupported (no process-group kill) for every lane', () => {
    for (const name of HOST_NAMES) {
      const p = probeHostAdapter(name, { platform: 'win32' });
      expect(p.supported).toBe(HOST_UNSUPPORTED);
      expect(p.reason).toBe('process_group_kill_unavailable');
      expect(p.primitives.processGroupKill).toBe(false);
    }
  });

  it('missing primitives → unsupported/host_spawn_unavailable', () => {
    const p = probeHostAdapter('omp', { spawnImpl: null });
    expect(p.supported).toBe(HOST_UNSUPPORTED);
    expect(p.reason).toBe('host_spawn_unavailable');
    expect(p.primitives.spawn).toBe(false);
  });

  it('supported is reachable ONLY via explicit liveHostE2E evidence', () => {
    const p = probeHostAdapter('omp', { liveHostE2E: true });
    expect(p.supported).toBe(HOST_SUPPORTED);
    expect(p.reason).toBeNull();
  });

  it('detectHost: explicit identity wins; single marker set resolves; ambiguity → null', () => {
    expect(detectHost({ UKIT_HOST: 'codex' })).toBe('codex');
    expect(detectHost({ UKIT_AGENT_ID: 'claude-code' })).toBe('claude-code');
    expect(detectHost({ OMP_HOME: '/x' })).toBe('omp');
    expect(detectHost({ CLAUDECODE: '1' })).toBe('claude-code');
    expect(detectHost({ CODEX_SANDBOX: 'seatbelt' })).toBe('codex');
    // Ambiguous env (multiple engines' markers) → null, never a guess.
    expect(detectHost({ OMP_HOME: '/x', CODEX_SANDBOX: 'y' })).toBeNull();
    expect(detectHost({})).toBeNull();
    // Unknown explicit identity is not honored as a lane.
    expect(detectHost({ UKIT_HOST: 'not-a-host' })).toBeNull();
  });

  it('listHostAdapters returns one probe per registered lane; registry is frozen', () => {
    const all = listHostAdapters({ platform: 'win32' });
    expect(Object.keys(all).sort()).toEqual([...HOST_NAMES].sort());
    expect(Object.values(all).every((e) => e.supported === HOST_UNSUPPORTED)).toBe(true);
    expect(Object.isFrozen(HOST_ADAPTERS['claude-code'])).toBe(true);
  });
});

describe('V-02 owned-runner parity contract per host lane', () => {
  it.each(LANES)('spawn + completion contract identical on %s (real subprocess, primitive-level)', async (lane) => {
    const runtimeDir = await tmpdir();
    try {
      const sup = makeSupervisor(runtimeDir, lane);
      // Live spawn E2E at the primitive level the owned runner actually
      // uses — the same argv surface every lane shares.
      const handle = await sup.start(
        laneSpec(lane, `op-${lane}`, 'echo parity'),
        {},
      );
      expect(handle.operationId).toBe(`op-${lane}`);
      expect(typeof handle.pid).toBe('number');
      if (lane === 'no-lane') {
        expect(handle.host).toBeNull();
      } else {
        expect(handle.host).toBe(lane);
      }

      const state = await waitForTerminal(runtimeDir, `op-${lane}`);
      expect(state).toBe('completed');

      const events = await collectEvents(runtimeDir, `op-${lane}`);
      events.forEach((e, i) => expect(e.seq).toBe(i + 1));
      const tos = events
        .filter((e) => e.eventType === 'operation.transition')
        .map((e) => e.safePayload.to);
      expect(tos).toEqual(['starting', 'running', 'completed']);
      const starting = events[0].safePayload;
      if (lane === 'no-lane') {
        expect(starting.host).toBeUndefined();
      } else {
        expect(starting.host).toBe(lane);
      }
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it.each(LANES)('host process dies mid-run on %s → same liveness/exit reconciliation', async (lane) => {
    const runtimeDir = await tmpdir();
    try {
      const sup = makeSupervisor(runtimeDir, lane);
      const handle = await sup.start(
        laneSpec(lane, `op-dead-${lane}`, 'sleep 30'),
        {},
      );
      expect(handle.state).toBe('running');

      // Host/child death: SIGKILL the owned process group — the liveness
      // probe + exit path must reconcile identically on every lane.
      process.kill(-handle.pid, 'SIGKILL');

      const state = await waitForTerminal(runtimeDir, `op-dead-${lane}`);
      const events = await collectEvents(runtimeDir, `op-dead-${lane}`);
      const tos = events
        .filter((e) => e.eventType === 'operation.transition')
        .map((e) => e.safePayload.to);
      const terminal = events.at(-1).safePayload;
      // Identical contract on all lanes: exactly one terminal transition
      // after running; signalled death records the signal, never a fake
      // clean exit.
      expect(tos.slice(0, -1)).toEqual(['starting', 'running']);
      expect(isTerminal(tos.at(-1))).toBe(true);
      expect(terminal.signal).toBe('SIGKILL');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it.each(LANES)('restart reconcile after host death is lane-independent on %s', async (lane) => {
    const runtimeDir = await tmpdir();
    try {
      // Fabricate a crashed run: journal proves running, state cache
      // records a now-dead pid with a known exitStatus — reconcile must
      // append exactly one terminal event, identical under every lane's
      // supervisor (host never feeds reconcile's inputs).
      const pid = 4_000_000 + LANES.indexOf(lane); // certainly-dead pid
      await appendEvent(runtimeDir, {
        eventId: `evt-dead-${lane}-1`,
        operationId: `op-rec-${lane}`,
        seq: 1,
        eventType: 'operation.transition',
        observedAt: '2026-09-27T00:00:00.000Z',
        producerVersion: '3.0.8',
        contractVersion: CONTRACT_VERSION,
        privacyClass: 'internal',
        artifactRefs: [],
        safePayload: { from: 'queued', to: 'starting' },
      });
      await appendEvent(runtimeDir, {
        eventId: `evt-dead-${lane}-2`,
        operationId: `op-rec-${lane}`,
        seq: 2,
        eventType: 'operation.transition',
        observedAt: '2026-09-27T00:00:01.000Z',
        producerVersion: '3.0.8',
        contractVersion: CONTRACT_VERSION,
        privacyClass: 'internal',
        artifactRefs: [],
        safePayload: { from: 'starting', to: 'running' },
      });
      await writeOperationState(runtimeDir, `op-rec-${lane}`, {
        state: 'running', pid, processStartTime: 1, exitStatus: 2,
      });

      const sup = makeSupervisor(runtimeDir, lane, { fencingEpoch: 5 });
      const report = await sup.reconcile();
      const r = report.results.find((x) => x.operationId === `op-rec-${lane}`);
      expect(r.resolution).toBe('terminal_appended');
      expect(r.code).toBe('exited_unconfirmed');

      const events = await collectEvents(runtimeDir, `op-rec-${lane}`);
      expect(events).toHaveLength(3);
      expect(events[2].safePayload.to).toBe('failed');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it('spec.host overrides the configured lane for one launch', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = makeSupervisor(runtimeDir, 'codex');
      const handle = await sup.start(
        laneSpec('claude-code', 'op-override', 'echo override'),
        {},
      );
      expect(handle.host).toBe('claude-code');
      await waitForTerminal(runtimeDir, 'op-override');
      const events = await collectEvents(runtimeDir, 'op-override');
      expect(events[0].safePayload.host).toBe('claude-code');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });
});

describe('V-02 unsupported lanes refuse honestly — never dropped, never faked', () => {
  it('unknown host lane → host_unknown, zero fs writes, no spawn', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = makeSupervisor(runtimeDir, 'gemini-cli');
      const res = await sup.start(
        laneSpec('gemini-cli', 'op-unknown', 'echo never'),
        {},
      );
      expect(res.unsupported).toBe(true);
      expect(res.code).toBe('host_unknown');
      expect(res.reason).toBe('unknown_host');
      await expect(
        fs.stat(path.join(runtimeDir, 'events', 'op-unknown.jsonl')),
      ).rejects.toMatchObject({ code: 'ENOENT' });
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it('spec.host unknown while opts.host is valid → still host_unknown (spec wins)', async () => {
    const runtimeDir = await tmpdir();
    try {
      const sup = makeSupervisor(runtimeDir, 'omp');
      const res = await sup.start(
        laneSpec('not-a-host', 'op-badhost', 'echo never'),
        {},
      );
      expect(res.code).toBe('host_unknown');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it('unsupported-probe lanes still launch — evidence gap is reported, not a launch gate', async () => {
    // Capability map stays honest (unsupported-probe) while the owned
    // runner contract still executes — G-V2 distinguishes "runnable
    // primitives" from "claimed supported".
    expect(probeHostAdapter('claude-code').supported).toBe(HOST_UNSUPPORTED_PROBE);
    const runtimeDir = await tmpdir();
    try {
      const sup = makeSupervisor(runtimeDir, 'claude-code');
      const handle = await sup.start(
        laneSpec('claude-code', 'op-probe', 'echo probe'),
        {},
      );
      expect(handle.host).toBe('claude-code');
      expect(await waitForTerminal(runtimeDir, 'op-probe')).toBe('completed');
      await sup.close();
    } finally {
      await fs.rm(runtimeDir, { recursive: true, force: true });
    }
  });
});
