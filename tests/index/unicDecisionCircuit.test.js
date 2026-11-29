// TASK-004 (SPEC §5 FR-004, BUG-4): file-backed decision-plane circuit breaker
// in unic-decision.mjs requestBatch + the route shadow spawn skip.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const loadCliModule = () => import('../../template_project/.claude/ukit/index/unic-decision.mjs');
const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

const QUESTIONS = [
  {
    decisionKey: 'route.intent-kind.v1',
    kind: 'choice',
    instruction: 'Pick the intent kind.',
    candidates: ['informational', 'mutation', 'investigation', 'review', 'delivery'],
  },
];

const env = {
  UKIT_DECISION_BASE_URL: 'https://unic.example.test',
  UKIT_DECISION_API_KEY: 'tok',
};
const batch = () => ({
  batchId: 'b1',
  statePacket: { stateVersion: 1, taskClass: 'fix' },
  questions: QUESTIONS,
});
const okBody = JSON.stringify({
  choices: [{
    finish_reason: 'tool_calls',
    message: {
      role: 'assistant',
      content: null,
      tool_calls: [{
        id: 'c1',
        type: 'function',
        function: { name: 'route.intent-kind.v1', arguments: JSON.stringify({ value: 'mutation' }) },
      }],
    },
  }],
});
const T0 = 1_800_000_000_000;

let workRoot;
let homeDir;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-circuit-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-circuit-home-'));
});
afterEach(async () => {
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

const circuitPath = (root = workRoot) =>
  path.join(root, '.ukit', 'storage', 'cache', 'decision-circuit.json');
async function writeCircuit(value, root = workRoot) {
  const p = circuitPath(root);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
  return p;
}
const readCircuit = async (root = workRoot) => JSON.parse(await fs.readFile(circuitPath(root), 'utf8'));
const openState = (extra = {}) => ({
  schemaVersion: 1,
  consecutiveFailures: 3,
  openedAt: T0,
  lastFallbackCode: 'transport-error',
  updatedAt: T0,
  ...extra,
});
function spyTransport(impl) {
  const spy = async (...args) => {
    spy.calls += 1;
    return impl(...args);
  };
  spy.calls = 0;
  return spy;
}
const failing = () =>
  spyTransport(async () => {
    throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' });
  });
const succeeding = () =>
  spyTransport(async () => ({ ok: true, status: 200, text: async () => okBody }));
const opts = (transport, now, extra = {}) => ({
  transport, env, homeDir, projectRoot: workRoot, now: () => now, ...extra,
});

describe('requestBatch persisted circuit breaker (FR-004)', () => {
  it('after 3 transport failures the 4th requestBatch makes zero transport calls', async () => {
    const { requestBatch } = await loadCliModule();
    const transport = failing();
    for (let i = 0; i < 3; i += 1) {
      const r = await requestBatch(batch(), opts(transport, T0));
      expect(['timeout', 'unavailable']).toContain(r.status);
      expect(r.fallbackCode).not.toBe('circuit-open');
    }
    const before = transport.calls;
    expect(before).toBeGreaterThan(0);
    const fourth = await requestBatch(batch(), opts(transport, T0));
    expect(fourth).toMatchObject({ status: 'unavailable', fallbackCode: 'circuit-open' });
    expect(transport.calls).toBe(before);
    const state = await readCircuit();
    expect(state.consecutiveFailures).toBeGreaterThanOrEqual(3);
    expect(Number.isFinite(state.openedAt)).toBe(true);
  });

  it('after cooldownMs one half-open probe passes and success closes the circuit', async () => {
    const { requestBatch } = await loadCliModule();
    await writeCircuit(openState());
    const transport = succeeding();
    const r = await requestBatch(batch(), opts(transport, T0 + 30_001));
    expect(transport.calls).toBe(1);
    expect(r.fallbackCode).not.toBe('circuit-open');
    const state = await readCircuit();
    expect(state.consecutiveFailures).toBe(0);
    expect(state.openedAt).toBeNull();
  });

  it('a failed half-open probe re-opens with a fresh openedAt', async () => {
    const { requestBatch } = await loadCliModule();
    await writeCircuit(openState());
    const probeAt = T0 + 30_001;
    const transport = failing();
    await requestBatch(batch(), opts(transport, probeAt));
    expect(transport.calls).toBeGreaterThan(0);
    expect((await readCircuit()).openedAt).toBe(probeAt);
    const before = transport.calls;
    const next = await requestBatch(batch(), opts(transport, probeAt));
    expect(next.fallbackCode).toBe('circuit-open');
    expect(transport.calls).toBe(before);
  });

  it.each([
    ['{not json'],
    ['[]'],
    ['{"openedAt":"x"}'],
  ])('corrupt / wrongly-typed decision-circuit.json (%s) is treated as closed and never throws', async (bad) => {
    const { requestBatch } = await loadCliModule();
    await writeCircuit(bad);
    const transport = succeeding();
    const r = await requestBatch(batch(), opts(transport, T0));
    expect(transport.calls).toBe(1);
    expect(r.fallbackCode).not.toBe('circuit-open');
  });

  it('requestBatch without projectRoot never opens a circuit', async () => {
    const { requestBatch } = await loadCliModule();
    const transport = failing();
    for (let i = 0; i < 5; i += 1) {
      const r = await requestBatch(batch(), {
        transport, env, homeDir, now: () => T0,
      });
      expect(r.fallbackCode).not.toBe('circuit-open');
    }
    // 5 calls x (1 attempt + 1 retry)
    expect(transport.calls).toBe(10);
    const entries = await fs.readdir(workRoot);
    expect(entries).toEqual([]);
    expect(await fs.readdir(homeDir)).toEqual([]);
  });

  it('HTTP 400 (endpoint-rejected) neither increments nor resets; HTTP 401 (auth-rejected) counts', async () => {
    const { requestBatch } = await loadCliModule();
    await writeCircuit(openState({ consecutiveFailures: 2, openedAt: null }));
    const t400 = spyTransport(async () => ({ ok: false, status: 400, text: async () => '{}' }));
    const r400 = await requestBatch(batch(), opts(t400, T0));
    expect(r400.fallbackCode).toBe('endpoint-rejected');
    expect((await readCircuit()).consecutiveFailures).toBe(2);

    const root2 = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-circuit-b-'));
    try {
      const t401 = spyTransport(async () => ({ ok: false, status: 401, text: async () => '{}' }));
      for (let i = 0; i < 3; i += 1) {
        const r = await requestBatch(batch(), opts(t401, T0, { projectRoot: root2 }));
        expect(r.fallbackCode).toBe('auth-rejected');
      }
      const before = t401.calls;
      const fourth = await requestBatch(batch(), opts(t401, T0, { projectRoot: root2 }));
      expect(fourth).toMatchObject({
        status: 'unavailable', fallbackCode: 'circuit-open', circuitCause: 'auth-rejected',
      });
      expect(t401.calls).toBe(before);
    } finally {
      await fs.rm(root2, { recursive: true, force: true });
    }
  });

  it('disabled / empty-batch / no-transport outcomes are returned even while open and never touch the file', async () => {
    const { requestBatch } = await loadCliModule();
    const p = await writeCircuit(openState());
    const old = new Date('2020-01-01T00:00:00Z');
    await fs.utimes(p, old, old);
    const mtime = (await fs.stat(p)).mtimeMs;
    const transport = succeeding();

    const disabled = await requestBatch(batch(), opts(transport, T0 + 1, {
      config: { decisionPlane: { enabled: false } },
    }));
    expect(disabled.fallbackCode).toBe('decision-plane-disabled');
    const empty = await requestBatch({ ...batch(), questions: [] }, opts(transport, T0 + 1));
    expect(empty.fallbackCode).toBe('empty-batch');
    // endpoint-unconfigured is unreachable here (resolveDecisionBaseUrl always
    // falls back to DEFAULT_DECISION_BASE_URL); no-transport is the other
    // pre-network local validation outcome.
    const noTransport = await requestBatch(batch(), opts(null, T0 + 1));
    expect(noTransport.fallbackCode).toBe('no-transport');

    expect(transport.calls).toBe(0);
    expect((await fs.stat(p)).mtimeMs).toBe(mtime);
  });

  it('clock moving backwards or a future/corrupt openedAt is treated as closed', async () => {
    const { readDecisionCircuit, isDecisionCircuitOpen } = await loadCliModule();
    await writeCircuit(openState({ openedAt: T0 + 10_000 }));
    expect(readDecisionCircuit(workRoot, { now: () => T0 }).state).toBe('closed');
    expect(isDecisionCircuitOpen(workRoot, { now: () => T0 })).toBe(false);
    await writeCircuit(openState({ openedAt: 'nope' }));
    expect(isDecisionCircuitOpen(workRoot, { now: () => T0 })).toBe(false);
    await writeCircuit(openState());
    expect(readDecisionCircuit(workRoot, { now: () => T0 + 1000 }).state).toBe('open');
    expect(readDecisionCircuit(workRoot, { now: () => T0 + 30_000 }).state).toBe('half-open');
    expect(isDecisionCircuitOpen(workRoot, { now: () => T0 + 30_000 })).toBe(false);
  });

  it('honours config failureThreshold / cooldownMs and falls back on invalid values', async () => {
    const { readDecisionCircuit } = await loadCliModule();
    await writeCircuit(openState());
    const cfg = { decisionPlane: { circuitBreaker: { failureThreshold: 3, cooldownMs: 5000 } } };
    expect(readDecisionCircuit(workRoot, { config: cfg, now: () => T0 + 5000 }).state).toBe('half-open');
    const bad = { decisionPlane: { circuitBreaker: { cooldownMs: 0 } } };
    expect(readDecisionCircuit(workRoot, { config: bad, now: () => T0 + 5000 }).state).toBe('open');
  });
});

describe('runRouteDecisionShadow circuit skip (FR-004)', () => {
  const config = {
    decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 },
      enabled: true,
      stage: 'shadow',
      families: { route: { stage: 'off' }, rigor: { stage: 'shadow' } },
    },
  };
  const spawnOk = () => ({
    status: 0,
    stdout: JSON.stringify({ status: 'accepted', answers: [] }),
  });

  it('skips spawnImpl while the circuit is open', async () => {
    const { runRouteDecisionShadow } = await loadRouteTaskModule();
    let spawns = 0;
    const spawnImpl = () => { spawns += 1; return spawnOk(); };
    const receipt = await runRouteDecisionShadow({
      rootDir: workRoot,
      config,
      routeSummary: { execution: { rigor: 'R2' } },
      spawnImpl,
      appendDecisionImpl: async () => {},
      now: () => T0,
    });
    expect(spawns).toBe(1);
    expect(receipt.fallbackCode).not.toBe('circuit-open');

    await writeCircuit(openState());
    spawns = 0;
    const skipped = await runRouteDecisionShadow({
      rootDir: workRoot,
      config,
      routeSummary: { execution: { rigor: 'R2' } },
      spawnImpl,
      appendDecisionImpl: async () => {},
      now: () => T0 + 1000,
    });
    expect(spawns).toBe(0);
    expect(skipped.fallbackCode).toBe('circuit-open');

    // Half-open does not skip: the CLI claims the probe.
    spawns = 0;
    await runRouteDecisionShadow({
      rootDir: workRoot,
      config,
      routeSummary: { execution: { rigor: 'R2' } },
      spawnImpl,
      appendDecisionImpl: async () => {},
      now: () => T0 + 31_000,
    });
    expect(spawns).toBe(1);
  });
});

describe('runRouteDecisionShadow timeout budget', () => {
  const config = {
    decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow', timeoutMs: 5000 },
  };
  const capture = async (extra) => {
    const { runRouteDecisionShadow } = await loadRouteTaskModule();
    const seen = {};
    await runRouteDecisionShadow({
      rootDir: workRoot,
      config,
      routeSummary: { execution: { rigor: 'R2' } },
      spawnImpl: (_n, _a, opts) => {
        seen.timeout = opts.timeout;
        seen.deadlineMs = JSON.parse(opts.input).deadlineMs;
        return { status: 0, stdout: JSON.stringify({ status: 'accepted', answers: [] }) };
      },
      appendDecisionImpl: async () => {},
      now: () => T0,
      ...extra,
    });
    return seen;
  };

  it('inline path keeps the 3s cap', async () => {
    expect(await capture({})).toEqual({ timeout: 4000, deadlineMs: 3000 });
  });

  it('detached path honours configured timeoutMs', async () => {
    expect(await capture({ timeoutCapMs: 8000 })).toEqual({ timeout: 6000, deadlineMs: 5000 });
  });
});
