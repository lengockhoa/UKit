// @test-size small
// V5-14:219 — the shipped VM decision node (createVmClassifyFn) reuses its recorded model decision while the evidence is unchanged, asks
// again when any of it changes, and never keeps a fallback. Driven through the real client, classifier and VM engine;
// only the HTTP transport is counted. 5 cases.
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDecisionClient } from '../../../src/decision/client.js';
import { createVmClassifyFn } from '../../../src/decision/runtimeDecide.js';
import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { createVmEngine } from '../../../src/core/agentRuntime/vmEngine.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';

const PLANE = { decisionPlane: { enabled: true, stage: 'shadow', checkpoints: { default: 'unic-decision/laya-multilingual', english: 'unic-decision/laya' }, timeoutMs: 2000, circuitBreaker: { failureThreshold: 50, cooldownMs: 30_000 } } };
const ENV = { ANTHROPIC_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'token-abc' };
const EVENT = { eventType: 'mystery.event', eventId: 'e1', seq: 1, observedAt: '2026-12-22T00:00:00.000Z', safePayload: { silentMs: 100 } };
const CTX = { planInstanceId: 'p1', nodeId: 'n1', node: { id: 'n1' } };
const KEY = 'runtime.node_route.v1';

let dir;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-b48-l7-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

function gateway(name, value) {
  const state = { value, fail: false };
  const transport = vi.fn(async () => {
    if (state.fail) return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify({ value: state.value, confidence: 0.95 }) } }] } }] }) };
  });
  return { state, transport, client: createDecisionClient({ config: PLANE, transport, projectRoot: dir, homeDir: dir, env: ENV }) };
}

describe('V5-14:219 recorded decision reuse', () => {
  it('a redelivered unchanged event returns the recorded decision without a second gateway call', async () => {
    const g = gateway(KEY, 'completed');
    const classify = createVmClassifyFn({ client: g.client });
    const first = await classify(EVENT, CTX);
    expect(first).toEqual({ action: 'route', outcome: 'completed', decisionKey: KEY });
    g.state.value = 'escalate'; // a second question would answer differently
    const again = await classify({ ...EVENT, eventId: 'e2', seq: 9, observedAt: '2026-12-22T00:01:00.000Z' }, CTX);
    expect(again).toEqual({ ...first, reused: true });
    expect(g.transport).toHaveBeenCalledTimes(1);
    again.outcome = 'tampered';
    expect((await classify(EVENT, CTX)).outcome).toBe('completed');
  });

  it.each([
    ['payload', { ...EVENT, safePayload: { silentMs: 900 } }, CTX],
    ['event type', { ...EVENT, eventType: 'other.event' }, CTX],
    ['node', EVENT, { ...CTX, nodeId: 'n2' }],
    ['plan', EVENT, { ...CTX, planInstanceId: 'p2' }],
    ['candidates', EVENT, { ...CTX, node: { question: { candidates: ['escalate', 'failed'] } } }],
    ['instruction', EVENT, { ...CTX, node: { question: { instruction: 'Choose again.' } } }],
  ])('changed %s asks the gateway again and yields the new decision', async (_n, event, ctx) => {
    const g = gateway(KEY, 'completed');
    const classify = createVmClassifyFn({ client: g.client });
    await classify(EVENT, CTX);
    g.state.value = 'escalate';
    expect(await classify(event, ctx)).toEqual({ action: 'escalate', decisionKey: KEY });
    expect(g.transport).toHaveBeenCalledTimes(2);
  });

  it('a fallback is never recorded: the next identical event reaches the gateway and gets the real decision', async () => {
    const g = gateway(KEY, 'completed');
    const classify = createVmClassifyFn({ client: g.client });
    g.state.fail = true;
    expect((await classify(EVENT, CTX)).fallbackCode).toBeTruthy();
    const failed = g.transport.mock.calls.length;
    g.state.fail = false;
    expect(await classify(EVENT, CTX)).toEqual({ action: 'route', outcome: 'completed', decisionKey: KEY });
    expect(g.transport.mock.calls.length).toBeGreaterThan(failed);
  });

  it('a recorded decision expires and the store stays bounded', async () => {
    const g = gateway(KEY, 'completed');
    let clock = 1_000;
    const classify = createVmClassifyFn({ client: g.client, now: () => clock });
    await classify(EVENT, CTX);
    clock += 10 * 60 * 1000 - 1;
    expect((await classify(EVENT, CTX)).reused).toBe(true);
    clock += 1;
    expect((await classify(EVENT, CTX)).reused).toBeUndefined();
    for (let i = 0; i < 64; i += 1) await classify(EVENT, { ...CTX, nodeId: `other-${i}` });
    const calls = g.transport.mock.calls.length;
    expect((await classify(EVENT, CTX)).reused).toBeUndefined();
    expect(g.transport).toHaveBeenCalledTimes(calls + 1);
  });

  it('the VM engine routes a redelivered unknown event from the recorded decision', async () => {
    const g = gateway('runtime.node_route.v1', 'escalate');
    const engine = createVmEngine({ dir, startFn: vi.fn(async () => {}), config: buildDefaultRuntimeConfig({ decisionRuntime: { vm: { stage: 'default' } } }), decisionClient: g.client });
    const plan = Object.freeze({ planVersion: 'pv', nodes: new Map([['n1', { id: 'n1', op: 'WAIT_EVENT', deps: [], selector: { eventType: 'task.done' }, timeoutMs: 60_000 }], ['n2', { id: 'n2', op: 'COMPLETE', deps: ['n1'] }]]), entryNodes: ['n1'], order: ['n1', 'n2'] });
    const { planInstanceId } = await engine.start(plan);
    const op = `${planInstanceId}:n1`;
    const ev = (seq) => ({ eventId: `evt-${seq}`, operationId: op, seq, eventType: 'mystery.event', observedAt: new Date(seq * 1000).toISOString(), producerVersion: '1', contractVersion: CONTRACT_VERSION, privacyClass: 'internal', artifactRefs: [], safePayload: {} });
    const r1 = await engine.deliver(ev(3));
    const r2 = await engine.deliver(ev(4));
    expect([r1.code, r2.code]).toEqual(['escalated', 'escalated']);
    expect(g.transport).toHaveBeenCalledTimes(1);
    await engine.close();
  });
});
