import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createDecisionClient } from '../../src/decision/client.js';
import {
  createDecisionRegistry,
  DECISION_REGISTRY,
} from '../../src/decision/registry.js';
import {
  createVmClassifyFn,
  RUNTIME_DECISIONS,
  VM_NODE_DECISION_KEYS,
} from '../../src/decision/runtimeDecide.js';

const BASE_CONFIG = {
  decisionPlane: {
    enabled: true,
    stage: 'shadow',
    checkpoints: { default: 'unic-decision/laya-multilingual', english: 'unic-decision/laya' },
    timeoutMs: 50,
    circuitBreaker: { failureThreshold: 3, cooldownMs: 30_000 },
  },
};

function toolCall(name, args) {
  return {
    id: `call_${name}`,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  };
}

function okResponse(calls) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: { role: 'assistant', content: null, tool_calls: calls },
        },
      ],
    }),
  };
}

function event() {
  return {
    eventId: 'evt-1',
    operationId: 'pi-1:n1',
    seq: 3,
    eventType: 'mystery.event',
    observedAt: '2026-09-27T00:00:00.000Z',
    producerVersion: '3.1.9',
    contractVersion: 1,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { note: 'unmatched' },
  };
}

const ctx = { planInstanceId: 'pi-1', nodeId: 'n1', node: { op: 'WAIT_EVENT' } };

let tmpDir;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vmclassify-'));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function makeClient(transport) {
  return createDecisionClient({
    config: BASE_CONFIG,
    transport,
    projectRoot: tmpDir,
    homeDir: tmpDir,
    env: {
      ANTHROPIC_BASE_URL: 'https://unic.example.test',
      UKIT_DECISION_API_KEY: 'token-abc',
    },
  });
}

describe('createVmClassifyFn — VM decision-node adapter', () => {
  it('routes an unclassifiable event via a bounded runtime.node_route.v1 question', async () => {
    let capturedBody;
    const transport = async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return okResponse([
        toolCall('runtime.node_route.v1', { value: 'completed', confidence: 0.95 }),
      ]);
    };
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    const verdict = await classify(event(), ctx);

    expect(verdict).toMatchObject({ action: 'route', outcome: 'completed' });
    // exactly one bounded question, encoded as a tool SCHEMA (never a call)
    expect(capturedBody.tools).toHaveLength(1);
    expect(capturedBody.tools[0].type).toBe('function');
    expect(capturedBody.tools[0].function.name).toBe('decide');
    expect(capturedBody.tools[0].function.parameters.required).toEqual(['runtime.node_route.v1']);
    // tool_calls the model returned are data only — the verdict carries no
    // call envelope and nothing is dispatched
    for (const key of Object.keys(verdict)) {
      expect(['action', 'outcome', 'decisionKey', 'fallbackCode']).toContain(key);
    }
  });

  it('a combined `decide` answer (no confidence field) is used, not low_confidence', async () => {
    const transport = async () => okResponse([
      toolCall('decide', { 'runtime.node_route.v1': 'completed' }),
    ]);
    const classify = createVmClassifyFn({ client: makeClient(transport) });
    const verdict = await classify(event(), ctx);
    expect(verdict).toMatchObject({ action: 'route', outcome: 'completed' });
  });

  it('a combined `decide` answer outside the enum still falls back', async () => {
    const transport = async () => okResponse([
      toolCall('decide', { 'runtime.node_route.v1': 'rm -rf /' }),
    ]);
    const classify = createVmClassifyFn({ client: makeClient(transport) });
    const verdict = await classify(event(), ctx);
    expect(verdict.action).not.toBe('route');
  });

  it('honors a node question block (runtime.node_classify.v1 + declared candidates)', async () => {
    let capturedBody;
    const transport = async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return okResponse([
        toolCall('runtime.node_classify.v1', { value: 'fix', confidence: 0.9 }),
      ]);
    };
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    const verdict = await classify(event(), {
      planInstanceId: 'pi-1',
      nodeId: 'n1',
      node: {
        op: 'WAIT_EVENT',
        question: {
          decisionKey: 'runtime.node_classify.v1',
          instruction: 'Classify this event.',
          candidates: ['fix', 'noop', 'escalate'],
        },
      },
    });

    expect(verdict).toMatchObject({ action: 'route', outcome: 'fix' });
    const tool = capturedBody.tools[0].function;
    expect(tool.name).toBe('decide');
    expect(tool.parameters.properties['runtime.node_classify.v1'].enum).toEqual(['fix', 'noop', 'escalate']);
  });

  it('maps model-unavailable to the escalation lane with fallbackCode', async () => {
    const transport = async () => {
      throw new Error('connection refused');
    };
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    const verdict = await classify(event(), ctx);
    expect(verdict.action).toBe('escalate');
    expect(verdict.fallbackCode).toBe('unavailable');
  });

  it('maps a deadline timeout to fallbackCode timeout', async () => {
    const transport = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      });
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    const verdict = await classify(event(), ctx);
    expect(verdict).toMatchObject({ action: 'escalate', fallbackCode: 'timeout' });
  });

  it('maps a malformed model answer to fallbackCode invalid — never a hard fail', async () => {
    const transport = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'sorry?' } }] }),
    });
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    const verdict = await classify(event(), ctx);
    expect(verdict.action).toBe('escalate');
    expect(verdict.fallbackCode).toBe('invalid');
  });

  it('escalates an out-of-candidate answer instead of routing it', async () => {
    const transport = async () =>
      okResponse([
        toolCall('runtime.node_route.v1', { value: 'rm -rf /', confidence: 0.9 }),
      ]);
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    const verdict = await classify(event(), ctx);
    expect(verdict.action).toBe('escalate');
    expect(verdict.fallbackCode).toBeTruthy();
  });

  it('model escalate answer maps to escalate verdict', async () => {
    const transport = async () =>
      okResponse([
        toolCall('runtime.node_route.v1', { value: 'escalate', confidence: 0.9 }),
      ]);
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    expect(await classify(event(), ctx)).toMatchObject({ action: 'escalate' });
  });

  it('rejects a non-node decisionKey without touching the gateway', async () => {
    let calls = 0;
    const transport = async () => {
      calls += 1;
      return okResponse([]);
    };
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    for (const decisionKey of ['runtime.stall_action.v1', 'review.verdict.v1', 'nope.v1']) {
      const verdict = await classify(event(), {
        planInstanceId: 'pi-1',
        nodeId: 'n1',
        node: { op: 'WAIT_EVENT', question: { decisionKey } },
      });
      expect(verdict).toMatchObject({ action: 'escalate', fallbackCode: 'unregistered-key' });
    }
    expect(calls).toBe(0);
  });

  it('rejects a malformed question block without touching the gateway', async () => {
    let calls = 0;
    const transport = async () => {
      calls += 1;
      return okResponse([]);
    };
    const classify = createVmClassifyFn({ client: makeClient(transport) });

    const verdict = await classify(event(), {
      planInstanceId: 'pi-1',
      nodeId: 'n1',
      node: { op: 'WAIT_EVENT', question: { candidates: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] } },
    });
    expect(verdict).toMatchObject({ action: 'escalate', fallbackCode: 'malformed-question' });
    expect(calls).toBe(0);
  });

  it('no client and no decider → escalate unavailable, zero I/O', async () => {
    const classify = createVmClassifyFn();
    const verdict = await classify(event(), ctx);
    expect(verdict).toMatchObject({ action: 'escalate', fallbackCode: 'unavailable' });
  });

  it('a throwing decider maps to adapter-error — the adapter never throws', async () => {
    const classify = createVmClassifyFn({
      decider: {
        decide: async () => {
          throw new Error('boom');
        },
      },
    });
    const verdict = await classify(event(), ctx);
    expect(verdict).toMatchObject({ action: 'escalate', fallbackCode: 'adapter-error' });
  });
});

describe('VM decision-node registry keys', () => {
  it('registers runtime.node_route.v1 + runtime.node_classify.v1 (off, vmEngine-owned)', () => {
    const registry = createDecisionRegistry([...DECISION_REGISTRY, ...RUNTIME_DECISIONS]);
    expect(registry.validateRegistry().valid).toBe(true);
    for (const key of VM_NODE_DECISION_KEYS) {
      const entry = registry.getDecision(key);
      expect(entry).toBeTruthy();
      expect(entry.family).toBe('runtime');
      expect(entry.owner).toBe('vmEngine');
      expect(entry.rolloutStage).toBe('off');
      expect(entry.kind).toBe('choice');
    }
  });
});
