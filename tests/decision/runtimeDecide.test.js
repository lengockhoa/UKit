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
  createRuntimeDecider,
  RUNTIME_DECISIONS,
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

const AMBIGUOUS_STALL = {
  action: 'model_decision',
  priority: 'decision',
  decisionKey: 'runtime.stall_action.v1',
  reason: 'ambiguous_stall:stalled',
};

const AMBIGUOUS_RETRY = {
  action: 'model_decision',
  priority: 'decision',
  decisionKey: 'runtime.safe_retry.v1',
  reason: 'unknown_event_type:operation.retry_hint',
};

const AMBIGUOUS_WAKE = {
  action: 'model_decision',
  priority: 'decision',
  decisionKey: 'runtime.wake_needed.v1',
  reason: 'unparseable_payload',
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

let tmpDir;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rdecide-'));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function makeDecider({ transport, client, confidenceFloor } = {}) {
  const resolvedClient =
    client ??
    createDecisionClient({
      config: BASE_CONFIG,
      transport,
      projectRoot: tmpDir,
      homeDir: tmpDir,
      env: {
        ANTHROPIC_BASE_URL: 'https://unic.example.test',
        UKIT_DECISION_API_KEY: 'token-abc',
      },
    });
  return createRuntimeDecider({ client: resolvedClient, confidenceFloor });
}

describe('createRuntimeDecider — decide', () => {
  it('returns a TypedDecision with the chosen candidate and receipt fields on accepted outcome', async () => {
    const transport = async () =>
      okResponse([
        toolCall('runtime.stall_action.v1', {
          value: 'continue_observe',
          probabilities: { continue_observe: 0.9 },
          confidence: 0.92,
        }),
      ]);
    const decider = makeDecider({ transport });
    const result = await decider.decide(AMBIGUOUS_STALL);

    expect(result.decidedBy).toBe('model');
    expect(result.decisionKey).toBe('runtime.stall_action.v1');
    expect(result.action).toBe('continue_observe');
    expect(result.value).toBe('continue_observe');
    expect(result.confidence).toBe(0.92);
    expect(result.checkpoint).toBe('unic-decision/laya');
    expect(result.requestFingerprint).toBeTruthy();
    expect(result.circuitState).toBe('closed');
  });

  it('never calls the gateway for non-model_decision items (transport spy)', async () => {
    let calls = 0;
    const transport = async () => {
      calls += 1;
      return okResponse([]);
    };
    const decider = makeDecider({ transport });
    const localItem = {
      action: 'local_transition',
      priority: 'critical',
      reason: 'terminal_transition:completed',
    };

    const result = await decider.decide(localItem);
    expect(calls).toBe(0);
    expect(result.decidedBy).not.toBe('fallback');
    expect(result.action).toBe('local_transition');
  });

  it('maps a transport timeout to a typed conservative Fallback per decisionKey', async () => {
    const transport = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      });
    const decider = makeDecider({ transport });

    const stall = await decider.decide(AMBIGUOUS_STALL);
    expect(stall).toMatchObject({
      decidedBy: 'fallback',
      code: 'timeout',
      action: 'continue_observe',
    });

    const retry = await decider.decide(AMBIGUOUS_RETRY);
    expect(retry).toMatchObject({
      decidedBy: 'fallback',
      code: 'timeout',
      action: 'no_retry',
    });
  });

  it('maps malformed gateway responses to code:invalid Fallback', async () => {
    const transport = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'sorry?' } }] }),
    });
    const decider = makeDecider({ transport });
    const result = await decider.decide(AMBIGUOUS_STALL);
    expect(result.decidedBy).toBe('fallback');
    expect(result.code).toBe('invalid');
    expect(result.action).toBe('continue_observe');
  });

  it('maps an out-of-enum answer to code:invalid Fallback', async () => {
    const transport = async () =>
      okResponse([
        toolCall('runtime.stall_action.v1', { value: 'kill_it', confidence: 0.9 }),
      ]);
    const decider = makeDecider({ transport });
    const result = await decider.decide(AMBIGUOUS_STALL);
    expect(result).toMatchObject({ decidedBy: 'fallback', code: 'invalid' });
  });

  it('maps circuit-open / unavailable outcomes to code:unavailable Fallback', async () => {
    const client = {
      requestBatch: async () => ({
        status: 'unavailable',
        fallbackCode: 'circuit-open',
        answers: [],
      }),
    };
    const decider = makeDecider({ client });
    const result = await decider.decide(AMBIGUOUS_STALL);
    expect(result).toMatchObject({
      decidedBy: 'fallback',
      code: 'unavailable',
      action: 'continue_observe',
    });
  });

  it('maps an abstained outcome to code:abstained Fallback (wake → escalate)', async () => {
    const transport = async () => okResponse([]);
    const decider = makeDecider({ transport });
    const result = await decider.decide(AMBIGUOUS_WAKE);
    expect(result).toMatchObject({
      decidedBy: 'fallback',
      code: 'abstained',
      action: 'escalate',
    });
  });

  it('P-358: a valid combined `decide` answer with no confidence is a model decision, not a low_confidence fallback', async () => {
    const transport = async () =>
      okResponse([toolCall('decide', { 'runtime.safe_retry.v1': 'retry' })]);
    const result = await makeDecider({ transport }).decide(AMBIGUOUS_RETRY);
    expect(result).toMatchObject({ decidedBy: 'model', action: 'retry', confidence: null });
  });

  it('P-358: a combined answer missing the asked key falls back (never read as an answer)', async () => {
    const transport = async () => okResponse([toolCall('decide', { other: 'retry' })]);
    const result = await makeDecider({ transport }).decide(AMBIGUOUS_RETRY);
    expect(result).toMatchObject({ decidedBy: 'fallback', code: 'invalid', action: 'no_retry' });
  });

  it('maps below-confidenceFloor answers to code:low_confidence Fallback', async () => {
    const transport = async () =>
      okResponse([
        toolCall('runtime.safe_retry.v1', { value: 'retry', confidence: 0.2 }),
      ]);
    const decider = makeDecider({ transport });
    const result = await decider.decide(AMBIGUOUS_RETRY);
    expect(result).toMatchObject({
      decidedBy: 'fallback',
      code: 'low_confidence',
      action: 'no_retry',
    });
  });

  it('honours a per-key confidenceFloor override', async () => {
    const transport = async () =>
      okResponse([
        toolCall('runtime.safe_retry.v1', { value: 'retry', confidence: 0.5 }),
      ]);
    const decider = makeDecider({
      transport,
      confidenceFloor: { 'runtime.safe_retry.v1': 0.4 },
    });
    const result = await decider.decide(AMBIGUOUS_RETRY);
    expect(result.decidedBy).toBe('model');
    expect(result.action).toBe('retry');
  });

  it('converts a throwing client into a Fallback instead of propagating', async () => {
    const client = {
      requestBatch: async () => {
        throw new Error('boom');
      },
    };
    const decider = makeDecider({ client });
    const result = await decider.decide(AMBIGUOUS_STALL);
    expect(result.decidedBy).toBe('fallback');
    expect(result.action).toBe('continue_observe');
  });

  it('falls back conservatively for an unregistered decisionKey', async () => {
    let calls = 0;
    const decider = makeDecider({
      transport: async () => {
        calls += 1;
        return okResponse([]);
      },
    });
    const result = await decider.decide({
      action: 'model_decision',
      decisionKey: 'runtime.not_registered.v1',
      reason: 'x',
    });
    expect(result.decidedBy).toBe('fallback');
    expect(result.code).toBe('invalid');
    expect(calls).toBe(0);
  });
});

describe('RUNTIME_DECISIONS catalog', () => {
  it('composes into a registry over the shipped catalog and validates clean', () => {
    const registry = createDecisionRegistry([
      ...DECISION_REGISTRY,
      ...RUNTIME_DECISIONS,
    ]);
    expect(registry.validateRegistry().valid).toBe(true);
    for (const key of [
      'runtime.stall_action.v1',
      'runtime.wake_needed.v1',
      'runtime.safe_retry.v1',
    ]) {
      expect(registry.getDecision(key)?.decisionKey).toBe(key);
    }
  });

  it('rejects a duplicate decisionKey on composition', () => {
    const registry = createDecisionRegistry([
      ...DECISION_REGISTRY,
      ...RUNTIME_DECISIONS,
      { ...RUNTIME_DECISIONS[0] },
    ]);
    const validation = registry.validateRegistry();
    expect(validation.valid).toBe(false);
    expect(
      validation.errors.some((e) => /duplicate decisionKey/.test(e)),
    ).toBe(true);
  });

  it('does not mutate the shipped DECISION_REGISTRY', () => {
    const keys = DECISION_REGISTRY.map((e) => e.decisionKey);
    expect(keys.some((k) => k.startsWith('runtime.'))).toBe(false);
    expect(Object.isFrozen(RUNTIME_DECISIONS)).toBe(true);
  });
});
