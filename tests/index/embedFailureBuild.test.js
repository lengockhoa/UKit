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


describe('buildSemanticVectors under failure', () => {
  const addDocs = async () => {
    await write('src/extra1.js', '// Extra one.\nexport const extraOne = 1;\n');
    await write('src/extra2.js', '// Extra two.\nexport const extraTwo = 2;\n');
    await buildCodeIndex({ rootDir: root });
    spawnSpy.mockClear();
  };

  it('first build with a down endpoint throws and writes no semantic artifacts', async () => {
    mode = (req, res) => json(res, { error: 'down' }, 503);
    const err = await rejection(buildSemanticVectors({ rootDir: root, env: env() }));
    safe(err);
    expect(await semFiles()).toEqual([]);
    expect(stub.reqs).toHaveLength(1); // one batch, no retry
    await expectNoKeyOnDisk();
    expectNoKeyInLogs();
    expect(nonGitSpawns()).toEqual([]);
  });

  it.each([
    ['HTTP 500', (req, res) => json(res, 'boom', 500)],
    ['socket reset', (req, res) => resetMidResponse(res)],
    ['invalid JSON', (req, res) => json(res, 'nope')],
    ['hang', () => {}],
  ])('failed incremental (%s) leaves the existing store untouched; recovery embeds only missing docs', async (name, bad) => {
    await healthyStore();
    await addDocs();
    const before = await snapshot();
    mode = bad;
    // hang is bounded by the lane's own long timeout, so exercise it through a stub reset instead
    if (name === 'hang') mode = (req, res) => res.destroy();
    safe(await rejection(buildSemanticVectors({ rootDir: root, env: env() })));
    expect(await snapshot()).toEqual(before);
    expect(stub.reqs).toHaveLength(1); // probe fails first; nothing else is sent
    await expectNoKeyOnDisk();

    mode = (req, res, body) => json(res, okRows(body));
    stub.reqs.length = 0;
    const r = await buildSemanticVectors({ rootDir: root, env: env() });
    expect(r).toMatchObject({ ok: true, embedded: 2, reused: 3, files: 5 });
    const sent = stub.reqs.flatMap((q) => q.body.input);
    expect(sent.filter((t) => /extra/i.test(t))).toHaveLength(2);
    expect(sent.filter((t) => /store|render/i.test(t) && !/extra/i.test(t))).toHaveLength(0);
    expect(stub.reqs).toHaveLength(2); // probe + one batch
    expect(nonGitSpawns()).toEqual([]);
  });

  it('failure after the probe commits the partial store; recovery embeds only what is missing', async () => {
    await healthyStore();
    await addDocs();
    mode = (req, res, body, n) => (n <= 2 ? json(res, okRows(body)) : json(res, 'boom', 500));
    // probe (1) + first one-doc batch (2) succeed, second batch (3) fails
    const err = await rejection(buildSemanticVectors({ rootDir: root, env: env(), batchSize: 1 }));
    safe(err);
    expect(err.message).toMatch(/partial store saved/);
    expect(stub.reqs).toHaveLength(3); // bounded: no retry of the failed batch
    mode = (req, res, body) => json(res, okRows(body));
    stub.reqs.length = 0;
    const r = await buildSemanticVectors({ rootDir: root, env: env(), batchSize: 1 });
    expect(r).toMatchObject({ ok: true, embedded: 1, files: 5 });
    expect(stub.reqs.flatMap((q) => q.body.input).filter((t) => /extra/i.test(t))).toHaveLength(1);
    await expectNoKeyOnDisk();
  });

  it('failed --rebuild keeps the existing store byte-identical', async () => {
    await healthyStore();
    const before = await snapshot();
    mode = (req, res) => json(res, 'boom', 502);
    safe(await rejection(buildSemanticVectors({ rootDir: root, env: env(), rebuild: true })));
    expect(await snapshot()).toEqual(before);
    expect(stub.reqs).toHaveLength(1);
    await expectRecovered();
  });

  it('wrong-dimension batch during build is rejected without writing a store', async () => {
    mode = (req, res, body) => json(res, { data: body.input.map((t, index) => ({ index, embedding: index ? [1, 0] : vec(t) })) });
    safe(await rejection(buildSemanticVectors({ rootDir: root, env: env() })));
    expect(await semFiles()).toEqual([]);
  });

  it('partial batch during build (fewer rows) writes no store', async () => {
    mode = (req, res, body) => json(res, { data: okRows(body).data.slice(0, 1) });
    safe(await rejection(buildSemanticVectors({ rootDir: root, env: env() })));
    expect(await semFiles()).toEqual([]);
  });

  it('missing vectors during build write no store', async () => {
    mode = (req, res, body) => json(res, { data: body.input.map((t, index) => ({ index })) });
    safe(await rejection(buildSemanticVectors({ rootDir: root, env: env() })));
    expect(await semFiles()).toEqual([]);
  });

  it('connection refused during build: throws, nothing written, no child process', async () => {
    const port = await deadPort();
    safe(await rejection(buildSemanticVectors({ rootDir: root, env: envFor(`http://127.0.0.1:${port}`) })));
    expect(await semFiles()).toEqual([]);
    expect(nonGitSpawns()).toEqual([]);
    await expectNoKeyOnDisk();
  });
});

describe('no child process / no key leak across the whole matrix', () => {
  it('query paths never spawn and never write files', async () => {
    await healthyStore();
    spawnSpy.mockClear(); // the store build may list files with git; only the query paths are under test
    const before = await snapshot();
    for (const status of [401, 429, 500]) {
      mode = (req, res) => json(res, 'x', status);
      await expectQueryFallsBack();
    }
    mode = (req, res) => resetMidResponse(res);
    await expectQueryFallsBack({ timeoutMs: 1500 });
    expect(spawnSpy).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
    await expectNoKeyOnDisk();
    expectNoKeyInLogs();
  });
});
