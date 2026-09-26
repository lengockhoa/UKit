import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { compilePlan } from '../../../src/core/agentRuntime/planCompiler.js';
import { createVmEngine } from '../../../src/core/agentRuntime/vmEngine.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vmdecnode-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

// WAIT_EVENT selector requires eventType 'task.done' — delivering a
// 'mystery.event' leaves the IR unable to route: the classify path.
function waitPlan(extra = {}) {
  const nodes = new Map([
    ['n1', {
      id: 'n1', op: 'WAIT_EVENT', deps: [],
      selector: { eventType: 'task.done' },
      timeoutMs: 60_000,
      ...extra,
    }],
    ['n2', { id: 'n2', op: 'COMPLETE', deps: ['n1'] }],
  ]);
  return Object.freeze({
    planVersion: 'pv-wait',
    nodes,
    entryNodes: ['n1'],
    order: ['n1', 'n2'],
  });
}

function evt(operationId, seq, overrides = {}) {
  return {
    eventId: `evt-${operationId}-${seq}`,
    operationId,
    seq,
    eventType: 'mystery.event',
    observedAt: '2026-09-27T00:00:00.000Z',
    producerVersion: '3.1.9',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: {},
    ...overrides,
  };
}

const opId = (pi, nodeId) => `${pi}:${nodeId}`;

const configAt = (stage) =>
  buildDefaultRuntimeConfig({ decisionRuntime: { vm: { stage } } });

function batchClient(result) {
  return { requestBatch: vi.fn(async () => result) };
}

function accepted(value) {
  return {
    status: 'accepted',
    checkpoint: 'unic-decision',
    finishReason: 'tool_calls',
    answers: [
      {
        decisionKey: 'runtime.node_route.v1',
        kind: 'choice',
        value,
        validationStatus: 'valid',
        confidence: 0.95,
      },
    ],
  };
}

describe('vmEngine decision nodes (V-05)', () => {
  it('stage default → unclassifiable event routes via a bounded unic-decision batch', async () => {
    const decisionClient = batchClient(accepted('completed'));
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: configAt('default'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r.consumed).toBe(true);
    expect(decisionClient.requestBatch).toHaveBeenCalledTimes(1);
    const batch = decisionClient.requestBatch.mock.calls[0][0];
    expect(batch.questions).toHaveLength(1);
    expect(batch.questions[0].decisionKey).toBe('runtime.node_route.v1');
    expect(batch.questions[0].kind).toBe('choice');
    expect(batch.questions[0].candidates).toEqual(
      expect.arrayContaining(['completed', 'failed', 'cancelled', 'escalate']),
    );
    const st = await engine.state(pi);
    expect(st.nodes.n1.state).toBe('completed');
    expect(st.status).toBe('completed');
    await engine.close();
  });

  it('shadow stage → adapter consults the model; model escalate keeps the deterministic lane', async () => {
    const decisionClient = batchClient(accepted('escalate'));
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: configAt('shadow'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(decisionClient.requestBatch).toHaveBeenCalledTimes(1);
    expect(r.consumed).toBe(false);
    expect(r.code).toBe('escalated');
    const st = await engine.state(pi);
    expect(st.status).toBe('recovery_required');
    await engine.close();
  });

  it('stage off → zero decision calls, deterministic escalate (byte-identical lane)', async () => {
    const decisionClient = batchClient(accepted('completed'));
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: configAt('off'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r).toMatchObject({ consumed: false, code: 'escalated' });
    expect(decisionClient.requestBatch).not.toHaveBeenCalled();
    await engine.close();
  });

  it('absent config → zero decision calls (flag off by default)', async () => {
    const decisionClient = batchClient(accepted('completed'));
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r).toMatchObject({ consumed: false, code: 'escalated' });
    expect(decisionClient.requestBatch).not.toHaveBeenCalled();
    await engine.close();
  });

  it('model unavailable → deterministic escalation, never a hard failure', async () => {
    const decisionClient = batchClient({
      status: 'unavailable',
      fallbackCode: 'circuit-open',
      answers: [],
    });
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: configAt('default'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r).toMatchObject({ consumed: false, code: 'escalated' });
    const st = await engine.state(pi);
    expect(st.status).toBe('recovery_required');
    await engine.close();
  });

  it('malformed batch result → escalate, no throw', async () => {
    const decisionClient = batchClient(null);
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: configAt('default'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r).toMatchObject({ consumed: false, code: 'escalated' });
    await engine.close();
  });

  it('outcome answers route failed nodes through the deterministic table', async () => {
    const decisionClient = batchClient(accepted('failed'));
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: configAt('default'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r.consumed).toBe(true);
    const st = await engine.state(pi);
    expect(st.nodes.n1.state).toBe('failed');
    await engine.close();
  });

  it('node question block selects runtime.node_classify.v1 with declared candidates', async () => {
    const decisionClient = batchClient({
      status: 'accepted',
      checkpoint: 'unic-decision',
      finishReason: 'tool_calls',
      answers: [
        {
          decisionKey: 'runtime.node_classify.v1',
          kind: 'choice',
          value: 'cancelled',
          validationStatus: 'valid',
          confidence: 0.9,
        },
      ],
    });
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: configAt('default'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan({
      question: {
        decisionKey: 'runtime.node_classify.v1',
        instruction: 'Classify this event.',
        candidates: ['completed', 'cancelled', 'escalate'],
      },
    }));

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(decisionClient.requestBatch).toHaveBeenCalledTimes(1);
    const q = decisionClient.requestBatch.mock.calls[0][0].questions[0];
    expect(q.decisionKey).toBe('runtime.node_classify.v1');
    expect(q.candidates).toEqual(['completed', 'cancelled', 'escalate']);
    expect(r.consumed).toBe(true);
    const st = await engine.state(pi);
    expect(st.nodes.n1.state).toBe('cancelled');
    await engine.close();
  });

  it('decision answers are data only — no tool dispatch surface on the verdict path', async () => {
    // Even if a rogue client smuggles a tool_calls envelope into the batch
    // result, the adapter reads answers only: consumed routes carry no call.
    const decisionClient = batchClient({
      status: 'accepted',
      checkpoint: 'unic-decision',
      finishReason: 'tool_calls',
      tool_calls: [{ function: { name: 'rm', arguments: '{}' } }],
      answers: [
        {
          decisionKey: 'runtime.node_route.v1',
          kind: 'choice',
          value: 'completed',
          validationStatus: 'valid',
          confidence: 0.9,
        },
      ],
    });
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: configAt('default'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r.consumed).toBe(true);
    // nothing in the delivered result exposes a dispatchable call
    expect(JSON.stringify(r)).not.toContain('tool_calls');
    await engine.close();
  });

  it('an injected classifyFn always wins over the decision adapter (stage on)', async () => {
    const decisionClient = batchClient(accepted('completed'));
    const classifyFn = vi.fn(async () => ({ action: 'route', outcome: 'failed' }));
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      classifyFn,
      config: configAt('default'),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(classifyFn).toHaveBeenCalledTimes(1);
    expect(decisionClient.requestBatch).not.toHaveBeenCalled();
    expect(r.consumed).toBe(true);
    const st = await engine.state(pi);
    expect(st.nodes.n1.state).toBe('failed');
    await engine.close();
  });

  it('a throwing classifyFn escalates deterministically — never hard-fails deliver', async () => {
    const classifyFn = vi.fn(async () => {
      throw new Error('judge exploded');
    });
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      classifyFn,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r).toMatchObject({ consumed: false, code: 'escalated' });
    const st = await engine.state(pi);
    expect(st.status).toBe('recovery_required');
    await engine.close();
  });

  it('malformed stage value stays off — adapter never installed', async () => {
    const decisionClient = batchClient(accepted('completed'));
    const engine = createVmEngine({
      dir,
      startFn: vi.fn(async () => {}),
      config: buildDefaultRuntimeConfig({ decisionRuntime: { vm: { stage: 'bogus' } } }),
      decisionClient,
    });
    const { planInstanceId: pi } = await engine.start(waitPlan());

    const r = await engine.deliver(evt(opId(pi, 'n1'), 3));

    expect(r).toMatchObject({ consumed: false, code: 'escalated' });
    expect(decisionClient.requestBatch).not.toHaveBeenCalled();
    await engine.close();
  });
});

describe('planCompiler question block (V-05)', () => {
  it('compiles and deep-freezes a node question block', () => {
    const { plan, errors } = compilePlan({
      nodes: [
        {
          id: 'n1',
          op: 'WAIT_EVENT',
          deps: [],
          selector: { eventType: 'task.done' },
          timeoutMs: 1000,
          question: {
            decisionKey: 'runtime.node_classify.v1',
            instruction: 'Classify this event.',
            candidates: ['a', 'escalate'],
          },
        },
        { id: 'n2', op: 'COMPLETE', deps: ['n1'] },
      ],
      entryNodes: ['n1'],
    });

    expect(errors).toBeUndefined();
    const node = plan.nodes.get('n1');
    expect(node.question).toEqual({
      decisionKey: 'runtime.node_classify.v1',
      instruction: 'Classify this event.',
      candidates: ['a', 'escalate'],
    });
    expect(Object.isFrozen(node.question)).toBe(true);
  });

  it('rejects a malformed question block', () => {
    const { plan, errors } = compilePlan({
      nodes: [
        {
          id: 'n1',
          op: 'WAIT_EVENT',
          deps: [],
          selector: { eventType: 'task.done' },
          timeoutMs: 1000,
          question: { candidates: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] },
        },
        { id: 'n2', op: 'COMPLETE', deps: ['n1'] },
      ],
      entryNodes: ['n1'],
    });

    expect(plan).toBeUndefined();
    expect(errors.map((e) => e.code)).toContain('malformed_question');
  });
});
