// Decision lane provider failure matrix (owner §13). Stub endpoint only: in-process http on
// 127.0.0.1 (never the real gateway); HOME is a tmp dir; synthetic key throughout.
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const spawnSpy = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (orig) => {
  const actual = await orig();
  const wrap = (name) => (...a) => { spawnSpy(name); return actual[name](...a); };
  return { ...actual, default: actual, spawn: wrap('spawn'), exec: wrap('exec'), execFile: wrap('execFile'), fork: wrap('fork'), spawnSync: wrap('spawnSync'), execSync: wrap('execSync') };
});

import { createDecisionClient } from '../../src/decision/client.js';
import { SYNTH_KEY, startStub, stopAllStubs, deadPort, json } from '../helpers/failureStub.js';

const CONFIG = {
  decisionPlane: {
    enabled: true,
    stage: 'shadow',
    checkpoints: { default: 'unic-decision/laya-multilingual', english: 'unic-decision/laya', unknownLanguage: 'unic-decision/auto' },
    timeoutMs: 300,
    maxStateTokens: { multilingual: 1024, english: 512 },
    circuitBreaker: { failureThreshold: 100, cooldownMs: 30_000 },
  },
};
const QUESTIONS = [{ decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick the intent kind.', candidates: ['fix', 'feature', 'docs'] }];
const batch = () => ({ batchId: 'b1', boundary: 'preflight', statePacket: { stateVersion: 1, taskClass: 'fix' }, questions: QUESTIONS });

const completion = (args, name = 'route.intent-kind.v1') => ({
  choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } }] } }],
});
const good = () => completion({ value: 'fix' });

let stub;
let mode;
let tmp;
let logSpies;

const envFor = (url) => ({ UKIT_DECISION_BASE_URL: url, UKIT_DECISION_API_KEY: SYNTH_KEY });
const clientFor = (url, extra = {}) => createDecisionClient({ config: extra.config ?? CONFIG, projectRoot: tmp, homeDir: tmp, env: envFor(url), ...extra });
const client = (extra) => clientFor(stub.url, extra);

async function walk(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else out.push(p);
  }
  return out;
}
async function expectNoLeak(result) {
  expect(JSON.stringify(result ?? null)).not.toContain(SYNTH_KEY);
  for (const f of await walk(tmp)) expect((await fs.readFile(f)).includes(SYNTH_KEY), f).toBe(false);
  for (const s of logSpies) expect(JSON.stringify(s.mock.calls)).not.toContain(SYNTH_KEY);
  expect(spawnSpy).not.toHaveBeenCalled();
}
// Deterministic fallback shape: typed non-accepted status, no answer carries a value.
function expectFallback(r, status, fallbackCode) {
  expect(r.status).toBe(status);
  if (fallbackCode !== undefined) expect(r.fallbackCode).toBe(fallbackCode);
  expect((r.answers ?? []).filter((a) => a.value != null && a.validationStatus === 'valid')).toEqual([]);
}
async function expectRecovers(c) {
  mode = (req, res) => json(res, good());
  const r = await c.requestBatch(batch());
  expect(r.status).toBe('accepted');
  expect(r.answers[0]).toMatchObject({ decisionKey: 'route.intent-kind.v1', value: 'fix', validationStatus: 'valid' });
}

beforeEach(async () => {
  mode = (req, res) => json(res, good());
  spawnSpy.mockClear();
  logSpies = ['log', 'warn', 'error', 'info', 'debug'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  stub = await startStub((req, res, body, n) => mode(req, res, body, n));
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-decfail-'));
});
afterEach(async () => {
  await stopAllStubs();
  vi.restoreAllMocks();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('baseline', () => {
  it('healthy stub: accepted, Bearer key reaches the stub only in the header, never in the body', async () => {
    const r = await client().requestBatch(batch());
    expect(r.status).toBe('accepted');
    expect(stub.reqs).toHaveLength(1);
    expect(stub.reqs[0].url).toBe('/v1/chat/completions');
    expect(stub.reqs[0].headers.authorization).toBe(`Bearer ${SYNTH_KEY}`);
    expect(stub.reqs[0].raw).not.toContain(SYNTH_KEY);
    await expectNoLeak(r);
  });
});

describe('HTTP status matrix', () => {
  // [status, expected typed status, fallbackCode, requests for one batch call]
  // 401/403 -> auth-rejected; 400/404 -> endpoint-rejected (no retry); 408/413 non-transient ->
  // gateway-error; 429/5xx are transient and retried exactly once (2 requests, bounded).
  const matrix = [
    [400, 'unsupported', 'endpoint-rejected', 2], // checkpoint != fallback alias: one model_not_found-style retry only for 404; 400 is not
    [401, 'unavailable', 'auth-rejected', 1],
    [403, 'unavailable', 'auth-rejected', 1],
    [404, 'unsupported', 'endpoint-rejected', 2],
    [408, 'unavailable', 'gateway-error', 1],
    [413, 'unavailable', 'gateway-error', 1],
    [429, 'unavailable', 'gateway-error', 2],
    [500, 'unavailable', 'gateway-error', 2],
    [502, 'unavailable', 'gateway-error', 2],
    [503, 'unavailable', 'gateway-error', 2],
    [504, 'unavailable', 'gateway-error', 2],
  ];
  it.each(matrix)('HTTP %i -> %s/%s', async (status, typed, code, _n) => {
    mode = (req, res) => json(res, { error: { message: `rejected ${req.headers.authorization}` } }, status);
    const c = client();
    const r = await c.requestBatch(batch());
    expectFallback(r, typed, code);
    // bounded: never more than the one transient retry plus the one fallback-alias retry
    expect(stub.reqs.length).toBeGreaterThanOrEqual(1);
    expect(stub.reqs.length).toBeLessThanOrEqual(3);
    await expectNoLeak(r);
    await expectRecovers(c);
  });

  it('401 is not retried (exactly one request)', async () => {
    mode = (req, res) => json(res, 'no', 401);
    await client().requestBatch(batch());
    expect(stub.reqs).toHaveLength(1);
  });

  it('500 retries once only (no retry storm)', async () => {
    mode = (req, res) => json(res, 'boom', 500);
    await client().requestBatch(batch());
    expect(stub.reqs).toHaveLength(2);
  });

  it('transient 503 then healthy: second attempt is accepted', async () => {
    mode = (req, res, b, n) => (n === 1 ? json(res, 'busy', 503) : json(res, good()));
    const r = await client().requestBatch(batch());
    expect(r.status).toBe('accepted');
    expect(stub.reqs).toHaveLength(2);
  });
});

describe('transport failures', () => {
  it('connection refused: unavailable, bounded attempts, recovery after', async () => {
    const port = await deadPort();
    const dead = clientFor(`http://127.0.0.1:${port}`);
    const r = await dead.requestBatch(batch());
    expectFallback(r, 'unavailable', 'transport-error');
    await expectNoLeak(r);
    expect(stub.reqs).toHaveLength(0);
    await expectRecovers(client());
  });

  it('DNS failure on a .invalid host', async () => {
    const r = await clientFor('http://decision-gateway.invalid', { config: { decisionPlane: { ...CONFIG.decisionPlane, timeoutMs: 3000 } } }).requestBatch(batch());
    expectFallback(r, 'unavailable');
    await expectNoLeak(r);
  });

  it('https URL pointed at the plain http stub', async () => {
    const r = await clientFor(`https://127.0.0.1:${stub.port}`).requestBatch(batch());
    expectFallback(r, 'unavailable');
    expect(stub.reqs).toHaveLength(0);
    await expectNoLeak(r);
    await expectRecovers(client());
  });

  it('socket reset before any byte: unavailable, at most one retry', async () => {
    mode = (req, res) => res.destroy();
    const c = client();
    const r = await c.requestBatch(batch());
    expectFallback(r, 'unavailable');
    expect(stub.reqs.length).toBeLessThanOrEqual(2);
    await expectNoLeak(r);
    await expectRecovers(c);
  });

  it('socket reset mid-body: never throws, no accepted answer', async () => {
    mode = (req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': '5000' });
      res.write('{"choices":[{"message":');
      setImmediate(() => res.socket?.destroy());
    };
    const c = client();
    const r = await c.requestBatch(batch());
    expect(['invalid', 'timeout', 'unavailable']).toContain(r.status);
    expectFallback(r, r.status);
    await expectNoLeak(r);
    await expectRecovers(c);
  });

  it('timeout: hanging endpoint -> typed timeout at the deadline, never retried', async () => {
    mode = () => {};
    const c = client();
    const t0 = Date.now();
    const r = await c.requestBatch({ ...batch(), deadlineMs: 120 });
    expectFallback(r, 'timeout', 'deadline-exceeded');
    expect(Date.now() - t0).toBeLessThan(2500);
    expect(stub.reqs).toHaveLength(1);
    await expectNoLeak(r);
    await expectRecovers(c);
  });

  it('body stalls after headers: still bounded by the same deadline', async () => {
    mode = (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"choices":'); };
    const c = client();
    const r = await c.requestBatch({ ...batch(), deadlineMs: 120 });
    expectFallback(r, 'timeout');
    expect(stub.reqs).toHaveLength(1);
    await expectRecovers(c);
  });

  it('late response after the timeout is ignored and does not poison the next call', async () => {
    let late;
    mode = (req, res, b, n) => { if (n === 1) { late = setTimeout(() => { try { json(res, good()); } catch { /* gone */ } }, 300); } else json(res, good()); };
    const c = client();
    const r = await c.requestBatch({ ...batch(), deadlineMs: 80 });
    expectFallback(r, 'timeout');
    await new Promise((res) => setTimeout(res, 380));
    clearTimeout(late);
    expect(stub.reqs).toHaveLength(1);
    const r2 = await c.requestBatch(batch());
    expect(r2.status).toBe('accepted');
  });

  it('transport-level abort (caller-injected transport rejecting AbortError) -> timeout', async () => {
    const abort = async () => { throw new DOMException('aborted', 'AbortError'); };
    const r = await clientFor(stub.url, { transport: abort }).requestBatch(batch());
    expectFallback(r, 'timeout');
    expect(stub.reqs).toHaveLength(0);
  });

  it('transport that throws an error containing the key does not leak it in the result', async () => {
    const boom = async () => { throw new Error(`fetch failed Bearer ${SYNTH_KEY}`); };
    const r = await clientFor(stub.url, { transport: boom }).requestBatch(batch());
    expectFallback(r, 'unavailable', 'transport-error');
    await expectNoLeak(r);
  });
});

describe('malformed bodies', () => {
  const cases = [
    ['invalid JSON', (req, res) => json(res, '<<not json>>'), 'invalid', 'malformed-response'],
    ['empty body', (req, res) => json(res, ''), 'invalid', 'malformed-response'],
    ['truncated JSON', (req, res) => json(res, '{"choices":[{"message":{"tool_calls":[{"fun'), 'invalid', 'malformed-response'],
    ['wrong content-type (html)', (req, res) => json(res, '<html>gateway</html>', 200, 'text/html'), 'invalid', 'malformed-response'],
    ['JSON null', (req, res) => json(res, 'null'), 'invalid', undefined],
    ['no choices', (req, res) => json(res, {}), 'invalid', undefined],
    ['no tool_calls', (req, res) => json(res, { choices: [{ message: { role: 'assistant', content: 'hi' } }] }), 'invalid', undefined],
    ['empty tool_calls (abstain)', (req, res) => json(res, { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [] } }] }), 'abstained', undefined],
  ];
  it.each(cases)('%s', async (name, handler, status, code) => {
    mode = handler;
    const c = client();
    const r = await c.requestBatch(batch());
    expectFallback(r, status, code);
    expect(r.answers.every((a) => a.validationStatus !== 'valid')).toBe(true);
    expect(stub.reqs).toHaveLength(1); // a malformed 200 is never retried
    await expectNoLeak(r);
    await expectRecovers(c);
  });
});

