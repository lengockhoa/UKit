// Embedding lane provider failure matrix (owner §13). Stub endpoint only: in-process http on
// 127.0.0.1 (never the real gateway); HOME is a tmp dir; a synthetic key is used throughout.
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const spawnSpy = vi.hoisted(() => vi.fn());
// The build may run `git` (local file listing for the ignore-rule check); any other process is a failure.
const nonGitSpawns = () => spawnSpy.mock.calls.filter(([, cmd]) => cmd !== 'git');
vi.mock('node:child_process', async (orig) => {
  const actual = await orig();
  const wrap = (name) => (...a) => { spawnSpy(name, a[0]); return actual[name](...a); };
  return { ...actual, default: actual, spawn: wrap('spawn'), exec: wrap('exec'), execFile: wrap('execFile'), fork: wrap('fork'), spawnSync: wrap('spawnSync'), execSync: wrap('execSync') };
});

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { embedTexts, buildSemanticVectors, semanticCandidates } from '../../src/index/semanticLane.js';
import { SYNTH_KEY, startStub, stopAllStubs, deadPort, json, resetMidResponse } from '../helpers/failureStub.js';

const DIMS = 8;
const vec = (t) => { const v = new Array(DIMS).fill(0); v[/vault/i.test(t) ? 0 : 1] = 1; return v; };
const okRows = (body) => ({ data: body.input.map((t, index) => ({ index, embedding: vec(t) })) });

let stub;
let mode;
let root;
let timers;
let logSpies;
const QUERY = 'where is the vault kept here';

const envFor = (url) => ({
  HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_AUTO: '1', UKIT_INDEX_EMBED_URL: `${url}/v1`, UKIT_INDEX_EMBED_MODEL: 'fake-model', UKIT_INDEX_EMBED_KEY: SYNTH_KEY,
});
const env = () => envFor(stub.url);
const cfg = () => ({ url: `${stub.url}/v1`, model: 'fake-model', key: SYNTH_KEY, scheme: 'auth-token' });
const idx = (n = '') => path.join(root, '.cache', 'index', n);
const write = (rel, text) => fs.writeFile(path.join(root, rel), text);
const semFiles = async () => (await fs.readdir(idx())).filter((n) => n.startsWith('semantic') || n.startsWith('embed')).sort();
const snapshot = async () => Object.fromEntries(await Promise.all((await semFiles()).map(async (n) => [n, (await fs.readFile(idx(n))).toString('base64')])));
const delay = (ms, fn) => timers.push(setTimeout(fn, ms));

async function walk(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else out.push(p);
  }
  return out;
}
async function expectNoKeyOnDisk() {
  for (const f of await walk(root)) expect((await fs.readFile(f)).includes(SYNTH_KEY), f).toBe(false);
}
function expectNoKeyInLogs() {
  for (const s of logSpies) expect(JSON.stringify(s.mock.calls)).not.toContain(SYNTH_KEY);
}
async function rejection(promise) {
  try { await promise; } catch (e) { return e; }
  return null;
}
function safe(err) {
  expect(err).toBeInstanceOf(Error);
  const text = `${err.message}\n${err.stack ?? ''}\n${JSON.stringify(err, Object.getOwnPropertyNames(err))}`;
  expect(text).not.toContain(SYNTH_KEY);
}

// mode: (req, res, body, n) => void
beforeEach(async () => {
  mode = (req, res, body) => json(res, okRows(body));
  timers = [];
  spawnSpy.mockClear();
  logSpies = ['log', 'warn', 'error', 'info', 'debug'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  stub = await startStub((req, res, body, n) => mode(req, res, body, n));
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-embfail-'));
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await write('package.json', '{"name":"embfail","version":"1.0.0"}\n');
  await write('src/store.js', '// Keeps the vault.\nexport function openVault(n) { return n; }\n');
  await write('src/render.js', '// Draws widgets.\nexport function drawWidget(k) { return k; }\n');
  await buildCodeIndex({ rootDir: root });
  spawnSpy.mockClear(); // indexing itself may call git; only the embedding paths are under test
});
afterEach(async () => {
  timers.forEach(clearTimeout);
  await stopAllStubs();
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

// Builds a healthy store, then lets the caller break the provider.
async function healthyStore() {
  const r = await buildSemanticVectors({ rootDir: root, env: env() });
  stub.reqs.length = 0;
  return r;
}
async function expectQueryFallsBack(extra = {}) {
  expect(await semanticCandidates({ rootDir: root, query: QUERY, env: env(), timeoutMs: 400, ...extra })).toBeNull();
}
async function expectRecovered() {
  mode = (req, res, body) => json(res, okRows(body));
  const hits = await semanticCandidates({ rootDir: root, query: QUERY, env: env(), timeoutMs: 2000 });
  expect(hits?.[0]?.filePath).toBe('src/store.js');
}

describe('HTTP status matrix (embedTexts rejects, semanticCandidates -> null, one request each)', () => {
  it('sends the synthetic key to the stub only as a Bearer header', async () => {
    await embedTexts(['a'], cfg());
    expect(stub.reqs[0].headers.authorization).toBe(`Bearer ${SYNTH_KEY}`);
    expect(stub.reqs[0].raw).not.toContain(SYNTH_KEY);
  });

  it.each([400, 401, 403, 404, 408, 413, 429, 500, 502, 503, 504])('HTTP %i', async (status) => {
    await healthyStore();
    // The error body echoes the credential header: it must never reach the thrown message.
    mode = (req, res) => json(res, { error: { message: `bad auth ${req.headers.authorization}` } }, status);
    const err = await rejection(embedTexts(['x'], cfg()));
    safe(err);
    expect(err.message).toContain(`HTTP ${status}`);
    expect(stub.reqs).toHaveLength(1);
    await expectQueryFallsBack();
    expect(stub.reqs).toHaveLength(2); // exactly one request per failing query: no retry storm
    expectNoKeyInLogs();
    await expectRecovered();
  });
});

describe('transport failures', () => {
  it('connection refused', async () => {
    await healthyStore();
    const port = await deadPort();
    const e = envFor(`http://127.0.0.1:${port}`);
    safe(await rejection(embedTexts(['x'], { ...cfg(), url: `http://127.0.0.1:${port}/v1` })));
    expect(await semanticCandidates({ rootDir: root, query: QUERY, env: e, timeoutMs: 400 })).toBeNull();
    expect(stub.reqs).toHaveLength(0);
    await expectRecovered();
  });

  it('DNS failure on a .invalid host', async () => {
    await healthyStore();
    const e = envFor('http://embed-gateway.invalid');
    safe(await rejection(embedTexts(['x'], { ...cfg(), url: 'http://embed-gateway.invalid/v1' }, { timeoutMs: 3000 })));
    expect(await semanticCandidates({ rootDir: root, query: QUERY, env: e, timeoutMs: 3000 })).toBeNull();
    await expectRecovered();
  });

  it('https URL pointed at the plain http stub (TLS handshake failure)', async () => {
    await healthyStore();
    const https = `https://127.0.0.1:${stub.port}`;
    safe(await rejection(embedTexts(['x'], { ...cfg(), url: `${https}/v1` }, { timeoutMs: 1500 })));
    expect(await semanticCandidates({ rootDir: root, query: QUERY, env: envFor(https), timeoutMs: 1500 })).toBeNull();
    expect(stub.reqs).toHaveLength(0); // no application request ever parsed
    await expectRecovered();
  });

  it('socket reset mid-response', async () => {
    await healthyStore();
    mode = (req, res) => resetMidResponse(res);
    safe(await rejection(embedTexts(['x'], cfg(), { timeoutMs: 1500 })));
    await expectQueryFallsBack({ timeoutMs: 1500 });
    expect(stub.reqs).toHaveLength(2);
    await expectRecovered();
  });

  it('socket destroyed before any response byte', async () => {
    await healthyStore();
    mode = (req, res) => res.destroy();
    safe(await rejection(embedTexts(['x'], cfg(), { timeoutMs: 1500 })));
    await expectQueryFallsBack({ timeoutMs: 1500 });
    await expectRecovered();
  });

  it('timeout: a hanging endpoint is cut at the deadline (abort), one request', async () => {
    await healthyStore();
    mode = () => {};
    const t0 = Date.now();
    const err = await rejection(embedTexts(['x'], cfg(), { timeoutMs: 120 }));
    safe(err);
    expect(Date.now() - t0).toBeLessThan(2500);
    await expectQueryFallsBack({ timeoutMs: 120 });
    expect(stub.reqs).toHaveLength(2);
    await expectRecovered();
  });

  it('late response after the timeout is ignored; recovery then succeeds', async () => {
    await healthyStore();
    mode = (req, res, body) => delay(350, () => { try { json(res, okRows(body)); } catch { /* client gone */ } });
    await expectQueryFallsBack({ timeoutMs: 100 });
    await new Promise((r) => setTimeout(r, 450)); // let the late reply land on the dead socket
    expect(logSpies.every((s) => s.mock.calls.length === 0)).toBe(true);
    await expectRecovered();
  });

  it('cancel: the client aborts the in-flight request at the deadline (server sees the socket close)', async () => {
    await healthyStore();
    let closed;
    const seen = new Promise((r) => { closed = r; });
    mode = (req) => { req.socket.on('close', closed); };
    await expectQueryFallsBack({ timeoutMs: 80 });
    await seen;
    expect(stub.reqs).toHaveLength(1);
    await expectRecovered();
  });
});

describe('malformed / wrong-contract bodies', () => {
  const cases = {
    'invalid JSON': (req, res) => json(res, '<<not json>>'),
    'empty body': (req, res) => json(res, ''),
    'truncated JSON': (req, res) => json(res, '{"data":[{"index":0,"embedding":[0.1,0.2'),
    'wrong content-type with html body': (req, res) => json(res, '<html>502 gateway</html>', 200, 'text/html'),
    'missing data field': (req, res) => json(res, { object: 'list' }),
    'missing vector (no embedding key)': (req, res) => json(res, { data: [{ index: 0 }] }),
    'embedding is a string': (req, res) => json(res, { data: [{ index: 0, embedding: 'abc' }] }),
    'null element (NaN encoded as null)': (req, res) => json(res, { data: [{ index: 0, embedding: [0, null, 0, 0, 0, 0, 0, 0] }] }),
    'string "NaN" element': (req, res) => json(res, { data: [{ index: 0, embedding: ['NaN', 0, 0, 0, 0, 0, 0, 0] }] }),
    'Infinity (1e999)': (req, res) => json(res, '{"data":[{"index":0,"embedding":[1e999,0,0,0,0,0,0,0]}]}'),
    'zero-length vector': (req, res) => json(res, { data: [{ index: 0, embedding: [] }] }),
  };
  it.each(Object.keys(cases))('%s', async (name) => {
    await healthyStore();
    mode = cases[name];
    safe(await rejection(embedTexts(['x'], cfg())));
    await expectQueryFallsBack();
    expect(stub.reqs).toHaveLength(2);
    await expectRecovered();
  });

  it('wrong dims versus the committed store: query returns null', async () => {
    await healthyStore();
    mode = (req, res) => json(res, { data: [{ index: 0, embedding: [1, 0, 0, 0] }] });
    await expectQueryFallsBack();
    mode = (req, res) => json(res, { data: [{ index: 0, embedding: new Array(DIMS + 4).fill(0.1) }] });
    await expectQueryFallsBack(); // larger than the contract: static contract mismatch, still no throw
    await expectRecovered();
  });

  it('partial batch (fewer rows than inputs) is rejected', async () => {
    mode = (req, res, body) => json(res, { data: okRows(body).data.slice(0, 1) });
    safe(await rejection(embedTexts(['a', 'b', 'c'], cfg())));
    expect(stub.reqs).toHaveLength(1);
  });

  it('mixed vector sizes inside one batch are rejected', async () => {
    mode = (req, res) => json(res, { data: [{ index: 0, embedding: [1, 0] }, { index: 1, embedding: [1, 0, 0] }] });
    safe(await rejection(embedTexts(['a', 'b'], cfg())));
  });

  it('out-of-order indices are re-sorted to input order', async () => {
    mode = (req, res) => json(res, { data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }] });
    expect(await embedTexts(['a', 'b'], cfg())).toEqual([[1, 0], [0, 1]]);
  });

  // Duplicate or out-of-range indices would misalign rows with inputs: rejected.
  it('duplicate indices in one batch are rejected', async () => {
    mode = (req, res) => json(res, { data: [{ index: 0, embedding: [1, 0] }, { index: 0, embedding: [0, 1] }] });
    safe(await rejection(embedTexts(['a', 'b'], cfg())));
  });
  it('out-of-range indices are rejected', async () => {
    mode = (req, res) => json(res, { data: [{ index: 5, embedding: [1, 0] }, { index: 7, embedding: [0, 1] }] });
    safe(await rejection(embedTexts(['a', 'b'], cfg())));
  });
});

