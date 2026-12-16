// @test-size small
// b27 lane D — the normal decision adapter (createRuntimeDecider over the real decision client) and the next-action
// dispatcher (createVmEngine.deliver): a disabled stage never reaches the gateway transport and keeps the
// deterministic action; a transport timeout falls back to the conservative action with no invented confidence.
// Real client + real engine state dir; only the HTTP transport is a spy. 2 cases.
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDecisionClient } from '../../../src/decision/client.js';
import { createRuntimeDecider } from '../../../src/decision/runtimeDecide.js';
import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { createVmEngine } from '../../../src/core/agentRuntime/vmEngine.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';

const PLANE = (over = {}) => ({
  decisionPlane: {
    enabled: true, stage: 'shadow',
    checkpoints: { default: 'unic-decision/laya-multilingual', english: 'unic-decision/laya' },
    timeoutMs: 50, circuitBreaker: { failureThreshold: 3, cooldownMs: 30_000 }, ...over,
  },
});
const ENV = { ANTHROPIC_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'token-abc' };
const STALL = { action: 'model_decision', priority: 'decision', decisionKey: 'runtime.stall_action.v1', reason: 'ambiguous_stall:stalled' };

let dir;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-b27d-rt-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

const client = (transport, plane = PLANE()) => createDecisionClient({ config: plane, transport, projectRoot: dir, homeDir: dir, env: ENV });
const timeoutTransport = (spy) => (_url, init) => {
  spy();
  return new Promise((_res, rej) => { init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
};
const answerTransport = (spy, value) => async () => {
  spy();
  return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null,
    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'runtime.node_route.v1', arguments: JSON.stringify({ value, confidence: 0.95 }) } }] } }] }) };
};
const waitPlan = () => Object.freeze({
  planVersion: 'pv-wait',
  nodes: new Map([
    ['n1', { id: 'n1', op: 'WAIT_EVENT', deps: [], selector: { eventType: 'task.done' }, timeoutMs: 60_000 }],
    ['n2', { id: 'n2', op: 'COMPLETE', deps: ['n1'] }],
  ]),
  entryNodes: ['n1'], order: ['n1', 'n2'],
});
const mystery = (operationId) => ({
  eventId: `evt-${operationId}`, operationId, seq: 3, eventType: 'mystery.event', observedAt: '2026-09-27T00:00:00.000Z',
  producerVersion: '3.1.9', contractVersion: CONTRACT_VERSION, privacyClass: 'internal', artifactRefs: [], safePayload: {},
});
const vm = (stage, c) => createVmEngine({ dir, startFn: vi.fn(async () => {}), config: buildDefaultRuntimeConfig({ decisionRuntime: { vm: { stage } } }), decisionClient: c });

describe('decision adapter and next-action dispatcher with the plane off or the gateway failing', () => {
  it('[D-271] a disabled decision plane or off stage never reaches the gateway transport: the adapter and the dispatcher keep the deterministic action', async () => {
    const hits = vi.fn();
    const off = client(answerTransport(hits, 'completed'), PLANE({ enabled: false }));
    const decider = createRuntimeDecider({ client: off });
    expect(await decider.decide(STALL)).toMatchObject({ decidedBy: 'fallback', code: 'unavailable', action: 'continue_observe' });
    const local = { action: 'local_transition', priority: 'critical', reason: 'terminal_transition:completed' };
    expect((await decider.decide(local)).action).toBe('local_transition');
    // dispatcher: stage off installs no classifier, so the unrouted event takes the deterministic escalation lane.
    const engine = vm('off', client(answerTransport(hits, 'completed')));
    const { planInstanceId: pi } = await engine.start(waitPlan());
    expect(await engine.deliver(mystery(`${pi}:n1`))).toMatchObject({ consumed: false, code: 'escalated' });
    await engine.close();
    expect(hits).not.toHaveBeenCalled();
    // counterfactual: the same dispatcher with the stage on does reach the transport once and routes the node.
    const on = vm('default', client(answerTransport(hits, 'completed')));
    const started = await on.start(waitPlan());
    expect((await on.deliver(mystery(`${started.planInstanceId}:n1`))).consumed).toBe(true);
    expect(hits).toHaveBeenCalledTimes(1);
    expect((await on.state(started.planInstanceId)).nodes.n1.state).toBe('completed');
    await on.close();
  });

  it('[D-272] a gateway timeout gives the conservative action without an invented confidence, in the adapter and in the dispatcher', async () => {
    const hits = vi.fn();
    const decider = createRuntimeDecider({ client: client(timeoutTransport(hits)) });
    const r = await decider.decide(STALL);
    expect(r).toMatchObject({ decidedBy: 'fallback', code: 'timeout', action: 'continue_observe' });
    expect(r.confidence).toBeUndefined();
    expect(r.probabilities).toBeUndefined();
    expect(hits).toHaveBeenCalled();
    // dispatcher: the timed-out classification never completes the node; the run is parked for recovery.
    const before = hits.mock.calls.length;
    const engine = vm('default', client(timeoutTransport(hits), PLANE({ circuitBreaker: { failureThreshold: 9, cooldownMs: 30_000 } })));
    const { planInstanceId: pi } = await engine.start(waitPlan());
    expect(await engine.deliver(mystery(`${pi}:n1`))).toMatchObject({ consumed: false, code: 'escalated' });
    expect(hits.mock.calls.length).toBeGreaterThan(before);
    const st = await engine.state(pi);
    expect(st.status).toBe('recovery_required');
    expect(st.nodes.n1.state).not.toBe('completed');
    await engine.close();
  });
});
