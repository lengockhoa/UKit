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

describe('invalid decision values (per-answer invalidation, deterministic fallback)', () => {
  const values = [
    ['out-of-enum value', completion({ value: 'deploy' })],
    ['missing value', completion({})],
    ['null value', completion({ value: null })],
    ['number where a label is required', completion({ value: 3 })],
    ['arguments not JSON', completion('{value:')],
    ['arguments empty string', completion('')],
    ['unknown tool name', completion({ value: 'fix' }, 'some.other.question')],
    ['"NaN" as value', completion({ value: 'NaN' })],
    ['Infinity probability payload', JSON.parse(JSON.stringify(completion({ value: 'deploy', probabilities: { fix: 1e999 } }))) ],
  ];
  it.each(values)('%s', async (name, body) => {
    mode = (req, res) => json(res, body);
    const c = client();
    const r = await c.requestBatch(batch());
    const mine = r.answers.find((a) => a.decisionKey === 'route.intent-kind.v1');
    expect(mine.validationStatus).not.toBe('valid');
    expect(mine.fallbackCode).toBeTruthy();
    expect(stub.reqs).toHaveLength(1);
    await expectNoLeak(r);
    await expectRecovers(c);
  });

  it('literal NaN/Infinity tokens (not valid JSON) are a malformed response', async () => {
    mode = (req, res) => json(res, '{"choices":[{"message":{"tool_calls":[{"function":{"name":"route.intent-kind.v1","arguments":"{\\"value\\":\\"fix\\"}"}}]}}],"x":NaN,"y":Infinity}');
    const r = await client().requestBatch(batch());
    expectFallback(r, 'invalid', 'malformed-response');
  });

  it('duplicate answers for one question are invalidated', async () => {
    const call = { id: 'c', type: 'function', function: { name: 'route.intent-kind.v1', arguments: '{"value":"fix"}' } };
    mode = (req, res) => json(res, { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [call, { ...call, id: 'd' }] } }] });
    const r = await client().requestBatch(batch());
    expect(r.answers[0]).toMatchObject({ validationStatus: expect.not.stringMatching(/^valid$/), fallbackCode: 'duplicate-answer' });
  });

  it('partial batch: answered question stays valid, the missing one falls back', async () => {
    const qs = [QUESTIONS[0], { decisionKey: 'route.second.v1', kind: 'choice', instruction: 'Second.', candidates: ['a', 'b'] }];
    mode = (req, res) => json(res, good());
    const r = await client().requestBatch({ ...batch(), questions: qs });
    const by = Object.fromEntries(r.answers.map((a) => [a.decisionKey, a]));
    expect(by['route.intent-kind.v1'].validationStatus).toBe('valid');
    expect(by['route.second.v1']).toMatchObject({ fallbackCode: 'missing-answer' });
    expect(by['route.second.v1'].validationStatus).not.toBe('valid');
  });
});

describe('breaker, health probe, abort and no side effects', () => {
  it('consecutive transport failures open the circuit; further calls send no requests; recovery after cooldown', async () => {
    let t = 1_000_000;
    const cfg = { decisionPlane: { ...CONFIG.decisionPlane, circuitBreaker: { failureThreshold: 2, cooldownMs: 1000 } } };
    const c = client({ config: cfg, now: () => t });
    mode = (req, res) => res.destroy();
    await c.requestBatch(batch());
    await c.requestBatch(batch());
    expect(c.circuitState()).toBe('open');
    const sent = stub.reqs.length;
    const r = await c.requestBatch(batch());
    expectFallback(r, 'unavailable', 'circuit-open');
    expect(stub.reqs).toHaveLength(sent);
    t += 1500;
    mode = (req, res) => json(res, good());
    const probe = await c.requestBatch(batch());
    expect(probe.status).toBe('accepted');
    expect(stub.reqs).toHaveLength(sent + 1); // single half-open probe
    expect(c.circuitState()).toBe('closed');
  });

  it('half-open probe that fails is a single request and re-opens the circuit', async () => {
    let t = 1_000_000;
    const cfg = { decisionPlane: { ...CONFIG.decisionPlane, circuitBreaker: { failureThreshold: 1, cooldownMs: 1000 } } };
    const c = client({ config: cfg, now: () => t });
    mode = (req, res) => json(res, 'x', 503);
    await c.requestBatch(batch());
    expect(c.circuitState()).toBe('open');
    t += 1500;
    const n = stub.reqs.length;
    await c.requestBatch(batch());
    expect(stub.reqs).toHaveLength(n + 1);
    expect(c.circuitState()).toBe('open');
  });

  it.each([401, 500])('healthProbe HTTP %i -> unavailable, never throws', async (status) => {
    mode = (req, res) => json(res, 'x', status);
    expect(await client().healthProbe()).toMatchObject({ status: 'unavailable', httpStatus: status });
  });

  it('healthProbe on connection refused / hang does not throw', async () => {
    const port = await deadPort();
    expect((await clientFor(`http://127.0.0.1:${port}`).healthProbe()).status).toBe('unavailable');
    mode = () => {};
    const slow = client({ config: { decisionPlane: { ...CONFIG.decisionPlane, timeoutMs: 100 } } });
    expect((await slow.healthProbe()).status).toBe('timeout');
  });

  it('a failing run never writes files under the fixture and never spawns a process', async () => {
    mode = (req, res) => json(res, 'x', 500);
    const r = await client().requestBatch(batch());
    expect(await fs.readdir(tmp)).toEqual([]);
    await expectNoLeak(r);
  });

  it('sensitive state is blocked before any request leaves the process', async () => {
    const r = await client().requestBatch({ ...batch(), statePacket: { stateVersion: 1, note: `token ${SYNTH_KEY}` } });
    expect(r.status).toBe('blocked-sensitive');
    expect(stub.reqs).toHaveLength(0);
  });
});
