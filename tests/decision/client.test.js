// @test-serial: it asserts a wall-clock limit of a few hundred ms
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createDecisionClient,
  resolveCheckpoint,
} from '../../src/decision/client.js';

const BASE_CONFIG = {
  decisionPlane: {
    enabled: true,
    stage: 'shadow',
    checkpoints: {
      default: 'unic-decision/laya-multilingual',
      english: 'unic-decision/laya',
      unknownLanguage: 'unic-decision/auto',
    },
    timeoutMs: 200,
    maxStateTokens: { multilingual: 1024, english: 512 },
    circuitBreaker: { failureThreshold: 3, cooldownMs: 30_000 },
  },
};

const QUESTIONS = [
  {
    decisionKey: 'route.intent-kind.v1',
    kind: 'choice',
    instruction: 'Pick the intent kind.',
    candidates: ['fix', 'feature', 'docs'],
  },
];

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

function makeBatch(stateFields = { taskClass: 'fix' }) {
  return {
    batchId: 'b-test-1',
    boundary: 'preflight',
    statePacket: { stateVersion: 1, ...stateFields },
    questions: QUESTIONS,
  };
}

let tmpDir;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-decision-'));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function makeClient({ transport, env, config = BASE_CONFIG, now } = {}) {
  return createDecisionClient({
    config,
    transport,
    now,
    projectRoot: tmpDir,
    homeDir: tmpDir,
    env: env ?? {
      UKIT_DECISION_BASE_URL: 'https://unic.example.test',
      UKIT_DECISION_API_KEY: 'token-abc',
    },
  });
}

describe('resolveCheckpoint', () => {
  it('routes multilingual and unknown to the configured checkpoints', () => {
    expect(resolveCheckpoint('multilingual', BASE_CONFIG)).toBe('unic-decision/laya-multilingual');
    expect(resolveCheckpoint('unknown', BASE_CONFIG)).toBe('unic-decision/auto');
  });

  it('routes proven-English to the English checkpoint', () => {
    expect(resolveCheckpoint('english', BASE_CONFIG)).toBe('unic-decision/laya');
  });
});

describe('requestBatch', () => {
  it('posts an encoded batch and returns normalized accepted answers', async () => {
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse([
        toolCall('route.intent-kind.v1', {
          value: 'fix',
          probabilities: { fix: 0.9, feature: 0.05, docs: 0.05 },
        }),
      ]);
    };
    const client = makeClient({ transport });
    const result = await client.requestBatch(makeBatch());

    expect(result.status).toBe('accepted');
    expect(result.answers).toHaveLength(1);
    expect(result.answers[0]).toMatchObject({
      decisionKey: 'route.intent-kind.v1',
      kind: 'choice',
      value: 'fix',
      calibration: 'eligible',
      validationStatus: 'valid',
    });
    expect(result.circuitState).toBe('closed');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://unic.example.test/v1/chat/completions');
    const body = JSON.parse(calls[0].init.body);
    // English-only state + English question text → English checkpoint
    expect(body.model).toBe('unic-decision/laya');
    expect(body.tools[0].function.name).toBe('decide');
    expect(body.tools[0].function.parameters.required).toEqual(['route.intent-kind.v1']);
    expect(calls[0].init.headers.Authorization).toBe('Bearer token-abc');
  });

  it('routes Vietnamese state to the multilingual checkpoint — never English', async () => {
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse([toolCall('route.intent-kind.v1', { value: 'fix' })]);
    };
    const client = makeClient({ transport });
    const result = await client.requestBatch(
      makeBatch({ taskClass: 'fix', summary: 'Sửa lỗi đăng nhập' }),
    );
    expect(result.status).toBe('accepted');
    expect(JSON.parse(calls[0].init.body).model).toBe('unic-decision/laya-multilingual');
  });

  it('returns timeout when the transport never resolves within deadlineMs', async () => {
    const transport = (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      });
    const client = makeClient({ transport });
    const result = await client.requestBatch({ ...makeBatch(), deadlineMs: 30 });
    expect(result.status).toBe('timeout');
    expect(result.fallbackCode).toBe('deadline-exceeded');
  });

  it('opens the circuit after bounded failures and short-circuits to unavailable', async () => {
    let now = 1_000;
    let transportCalls = 0;
    const transport = async () => {
      transportCalls += 1;
      throw new Error('socket hang up');
    };
    const client = makeClient({ transport, now: () => now });

    for (let i = 0; i < 3; i += 1) {
      const r = await client.requestBatch(makeBatch());
      expect(r.status).toBe('unavailable');
    }
    expect(client.circuitState()).toBe('open');
    const callsAtOpen = transportCalls;

    // Open circuit: no new transport calls.
    const blocked = await client.requestBatch(makeBatch());
    expect(blocked.status).toBe('unavailable');
    expect(blocked.fallbackCode).toBe('circuit-open');
    expect(transportCalls).toBe(callsAtOpen);

    // After cooldown the circuit half-opens and tries again.
    now += 31_000;
    expect(client.circuitState()).toBe('half-open');
    const probe = await client.requestBatch(makeBatch());
    expect(probe.status).toBe('unavailable');
    expect(transportCalls).toBe(callsAtOpen + 1);
  });

  it('blocks secret-shaped state before any transport call', async () => {
    let transportCalls = 0;
    const transport = async () => {
      transportCalls += 1;
      return okResponse([]);
    };
    const client = makeClient({ transport });
    const result = await client.requestBatch(
      makeBatch({ summary: 'key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }),
    );
    expect(result.status).toBe('blocked-sensitive');
    expect(transportCalls).toBe(0);
  });

  it('rejects oversize state with state-too-large before transport', async () => {
    let transportCalls = 0;
    const transport = async () => {
      transportCalls += 1;
      return okResponse([]);
    };
    const client = makeClient({ transport });
    const result = await client.requestBatch(
      makeBatch({ summary: 'x'.repeat(4000) }),
    );
    expect(result.status).toBe('invalid');
    expect(result.fallbackCode).toBe('state-too-large');
    expect(transportCalls).toBe(0);
  });

  it('retries a transient failure once within the deadline', async () => {
    let transportCalls = 0;
    const transport = async () => {
      transportCalls += 1;
      if (transportCalls === 1) throw new Error('ECONNRESET');
      return okResponse([toolCall('route.intent-kind.v1', { value: 'fix' })]);
    };
    const client = makeClient({ transport });
    const result = await client.requestBatch(makeBatch());
    expect(result.status).toBe('accepted');
    expect(transportCalls).toBe(2);
  });

  it('falls back to the default UNIC decision endpoint when nothing is configured', async () => {
    const calls = [];
    const transport = async (url) => {
      calls.push(url);
      return okResponse([]);
    };
    const client = makeClient({ transport, env: { UKIT_DECISION_API_KEY: 'token-abc' } });
    const result = await client.requestBatch(makeBatch());
    // Key set, no URL anywhere → DEFAULT_DECISION_BASE_URL (openai.unicjsc.com);
    // abstained answers, never 'unsupported' — the default is always set.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe('https://openai.unicjsc.com/v1/chat/completions');
    expect(result.status).toBe('abstained');
  });

  it('returns unavailable when the decision plane is disabled', async () => {
    let transportCalls = 0;
    const client = makeClient({
      transport: async () => {
        transportCalls += 1;
        return okResponse([]);
      },
      config: { decisionPlane: { ...BASE_CONFIG.decisionPlane, enabled: false } },
    });
    const result = await client.requestBatch(makeBatch());
    expect(result.status).toBe('unavailable');
    expect(transportCalls).toBe(0);
  });

  it('returns malformed-question (never throws) for a choice question without candidates', async () => {
    let transportCalls = 0;
    const transport = async () => {
      transportCalls += 1;
      return okResponse([]);
    };
    const client = makeClient({ transport });
    const batch = makeBatch();
    batch.questions = [
      { decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick.' },
    ];
    const result = await client.requestBatch(batch);
    expect(result.status).toBe('invalid');
    expect(result.fallbackCode).toBe('malformed-question');
    expect(transportCalls).toBe(0);
  });

  it('resolves malformed input instead of rejecting — requestBatch never throws', async () => {
    const client = makeClient({ transport: async () => okResponse([]) });
    const batch = makeBatch();
    batch.questions = [
      { decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick.' },
    ];
    await expect(client.requestBatch(batch)).resolves.toMatchObject({
      status: 'invalid',
      fallbackCode: 'malformed-question',
    });
  });

  it('returns malformed-question for a cyclic statePacket — serialization never throws', async () => {
    const client = makeClient({ transport: async () => okResponse([]) });
    const batch = makeBatch();
    batch.statePacket.self = batch.statePacket;
    const result = await client.requestBatch(batch);
    expect(result.status).toBe('invalid');
    expect(result.fallbackCode).toBe('malformed-question');
  });
});

describe('requestBatch — deadline + retry budget (TASK-C91-011)', () => {
  it('bounds a stalled response body by the deadline once headers arrived', async () => {
    const transport = async () => ({
      ok: true,
      status: 200,
      // Headers resolve but the body stream never completes.
      text: () => new Promise(() => {}),
    });
    const client = makeClient({ transport });
    const verdict = await Promise.race([
      client.requestBatch({ ...makeBatch(), deadlineMs: 60 }),
      new Promise((r) => setTimeout(() => r('HUNG'), 1000)),
    ]);
    expect(verdict).not.toBe('HUNG');
    expect(verdict.status).toBe('timeout');
    expect(verdict.fallbackCode).toBe('deadline-exceeded');
  });

  it('charges retries against the cumulative caller budget, not a fresh deadline', async () => {
    let transportCalls = 0;
    const transport = async (url, init) => {
      transportCalls += 1;
      if (transportCalls === 1) {
        await new Promise((r) => setTimeout(r, 80));
        throw new Error('ECONNRESET');
      }
      await new Promise((r) => setTimeout(r, 80));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [] } }],
        }),
      };
    };
    const client = makeClient({ transport });
    const t0 = Date.now();
    const result = await client.requestBatch({ ...makeBatch(), deadlineMs: 100 });
    const elapsed = Date.now() - t0;
    expect(transportCalls).toBe(2);
    // Old code re-armed the full deadline per attempt → >=160ms + body read.
    expect(elapsed).toBeLessThan(150);
    expect(result.status).toBe('timeout');
    expect(result.fallbackCode).toBe('deadline-exceeded');
  });

  it('fingerprints the bytes actually sent after a checkpoint fallback', async () => {
    const bodies = [];
    const transport = async (url, init) => {
      bodies.push(init.body);
      if (bodies.length === 1) {
        return {
          ok: false,
          status: 400,
          clone() {
            return {
              text: async () => JSON.stringify({
                error: { code: 'model_not_found', message: 'no such model' },
              }),
            };
          },
        };
      }
      return okResponse([toolCall('route.intent-kind.v1', { value: 'fix' })]);
    };
    const client = makeClient({ transport });
    const result = await client.requestBatch(makeBatch());
    expect(result.status).toBe('accepted');
    expect(bodies).toHaveLength(2);
    const sentFingerprint = createHash('sha256')
      .update(bodies[1])
      .digest('hex')
      .slice(0, 16);
    const staleFingerprint = createHash('sha256')
      .update(bodies[0])
      .digest('hex')
      .slice(0, 16);
    expect(sentFingerprint).not.toBe(staleFingerprint);
    expect(result.requestFingerprint).toBe(sentFingerprint);
  });

  it('joins multi-frame SSE tool_call deltas into one completion', async () => {
    const frames = [
      'data: {"id":"x","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"route.intent-kind.v1","arguments":"{\\"val"}}]}}]}',
      'data: {"id":"x","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ue\\":\\"fix\\"}"}}]}}]}',
      'data: {"id":"x","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}',
      'data: [DONE]',
      '',
    ].join('\n');
    const transport = async () => ({ ok: true, status: 200, text: async () => frames });
    const client = makeClient({ transport });
    const result = await client.requestBatch(makeBatch());
    expect(result.status).toBe('accepted');
    expect(result.answers[0]).toMatchObject({ value: 'fix', validationStatus: 'valid' });
  });

  it('returns malformed-response for SSE frames that cannot join — no hang', async () => {
    const frames = [
      'data: not-json-at-all',
      'data: [DONE]',
      '',
    ].join('\n');
    const transport = async () => ({ ok: true, status: 200, text: async () => frames });
    const client = makeClient({ transport });
    const result = await client.requestBatch(makeBatch());
    expect(result.status).toBe('invalid');
    expect(result.fallbackCode).toBe('malformed-response');
  });
});

describe('auth header by key source', () => {
  it('uses Authorization: Bearer for the default auth-token scheme', async () => {
    const calls = [];
    const client = makeClient({
      transport: async (url, init) => {
        calls.push(init);
        return okResponse([toolCall('route.intent-kind.v1', { value: 'fix' })]);
      },
      env: {
        UKIT_DECISION_BASE_URL: 'https://unic.example.test',
        UKIT_DECISION_API_KEY: 'tok-1',
      },
    });
    await client.requestBatch(makeBatch());
    expect(calls[0].headers.Authorization).toBe('Bearer tok-1');
    expect(calls[0].headers['x-api-key']).toBeUndefined();
  });

  it('uses x-api-key for UKIT_DECISION_SCHEME=api-key', async () => {
    const calls = [];
    const client = makeClient({
      transport: async (url, init) => {
        calls.push(init);
        return okResponse([toolCall('route.intent-kind.v1', { value: 'fix' })]);
      },
      env: {
        UKIT_DECISION_BASE_URL: 'https://unic.example.test',
        UKIT_DECISION_API_KEY: 'key-1',
        UKIT_DECISION_SCHEME: 'api-key',
      },
    });
    await client.requestBatch(makeBatch());
    expect(calls[0].headers['x-api-key']).toBe('key-1');
    expect(calls[0].headers.Authorization).toBeUndefined();
  });
});

describe('healthProbe', () => {
  it('posts a no-tools request and reports ok', async () => {
    const calls = [];
    const client = makeClient({
      transport: async (url, init) => {
        calls.push({ url, init });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ finish_reason: 'stop', message: { content: 'pong' } }],
          }),
        };
      },
    });
    const result = await client.healthProbe();
    expect(result.status).toBe('ok');
    const body = JSON.parse(calls[0].init.body);
    expect(body.tools).toBeUndefined();
  });
});
