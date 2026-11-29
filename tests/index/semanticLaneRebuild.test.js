import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { buildSemanticVectors, semanticCandidates, spawnBackgroundEmbed } from '../../src/index/semanticLane.js';

const run = promisify(execFile);
const EMBED_SCRIPT = path.resolve('template_project/.claude/ukit/index/embed-index.mjs');
const LANE_LIB = path.resolve('template_project/.claude/ukit/index/lib/semantic-lane.mjs');

// Fake endpoint: vector size is switchable to simulate the provider swapping the model
// behind the same name (e.g. 1536 -> 1024).
let server;
let baseUrl;
let dimsOut = 8;
let mode = 'ok';
let requests = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      requests.push(parsed.input);
      if (mode === 'http500') { res.statusCode = 500; res.end('boom'); return; }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        data: parsed.input.map((t, index) => {
          const v = new Array(dimsOut).fill(0);
          v[/vault/i.test(t) ? 0 : 1] = 1;
          return { index, embedding: v };
        }),
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
});

let root;
const isolated = () => {
  const e = { ...process.env, HOME: root, USERPROFILE: root };
  for (const k of ['UKIT_INDEX_EMBED_URL', 'UKIT_INDEX_EMBED_KEY', 'UKIT_DECISION_BASE_URL', 'UKIT_DECISION_API_KEY', 'UKIT_DECISION_SCHEME']) delete e[k];
  return e;
};
const env = () => ({ ...isolated(), UKIT_INDEX_EMBED_URL: baseUrl, UKIT_INDEX_EMBED_MODEL: 'fake-model', UKIT_INDEX_EMBED_AUTO: '1' });
const indexDir = () => path.join(root, '.cache', 'index');
const readManifest = async () => JSON.parse(await fs.readFile(path.join(indexDir(), 'semantic.json'), 'utf8'));

beforeEach(async () => {
  dimsOut = 8; mode = 'ok'; requests = [];
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-semrebuild-'));
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'package.json'), '{"name":"semrebuild","version":"1.0.0"}\n');
  await fs.writeFile(path.join(root, 'src/store.js'), '// Keeps the vault.\nexport function openVault(n) { return n; }\n');
  await fs.writeFile(path.join(root, 'src/render.js'), '// Draws widgets.\nexport function drawWidget(k) { return k; }\n');
  await buildCodeIndex({ rootDir: root });
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('semantic store rebuild when the endpoint vector size changes', () => {
  it('records sourceDims and rebuilds every file when the endpoint size changes', async () => {
    const first = await buildSemanticVectors({ rootDir: root, env: env() });
    expect(first.rebuilt).toBe(false);
    expect((await readManifest()).sourceDims).toBe(8);

    dimsOut = 4;
    requests = [];
    const second = await buildSemanticVectors({ rootDir: root, env: env() });
    expect(second.rebuilt).toBe(true);
    expect(second.reused).toBe(0);
    expect(second.embedded).toBe(second.files);
    const manifest = await readManifest();
    expect(manifest.dims).toBe(4);
    expect(manifest.sourceDims).toBe(4);
    // constant-text probe (vector not stored) + one input per file
    expect(requests.flat()).toHaveLength(second.files + 1);
  });

  it('rebuilds a pre-3.5.38 store (no sourceDims) built at a larger size', async () => {
    dimsOut = 12;
    await buildSemanticVectors({ rootDir: root, env: env() });
    const legacy = await readManifest();
    delete legacy.sourceDims;
    await fs.writeFile(path.join(indexDir(), 'semantic.json'), JSON.stringify(legacy));

    dimsOut = 8;
    const r = await buildSemanticVectors({ rootDir: root, env: env() });
    expect(r.rebuilt).toBe(true);
    expect((await readManifest()).dims).toBe(8);
  });

  it('keeps a --dims truncated store when the endpoint size is unchanged', async () => {
    await buildSemanticVectors({ rootDir: root, env: env(), dims: 4 });
    expect((await readManifest()).sourceDims).toBe(8);
    const again = await buildSemanticVectors({ rootDir: root, env: env(), dims: 4 });
    expect(again.rebuilt).toBe(false);
    expect(again.embedded).toBe(0);
  });

  it('query falls back (null) on a store whose source size no longer matches; works after rebuild', async () => {
    await buildSemanticVectors({ rootDir: root, env: env(), dims: 4 });
    dimsOut = 6; // still >= stored dims, but a different model space
    const q = 'where do we keep the protected stuff';
    expect(await semanticCandidates({ rootDir: root, query: q, env: env() })).toBeNull();
    await buildSemanticVectors({ rootDir: root, env: env(), dims: 4 });
    const after = await semanticCandidates({ rootDir: root, query: 'where is the vault kept here', env: env() });
    expect(after?.[0]?.filePath).toBe('src/store.js');
  });

  it('UKIT_EMBEDDING_DIMENSION caps the stored size; a target above the endpoint size keeps the native size', async () => {
    const r = await buildSemanticVectors({ rootDir: root, env: { ...env(), UKIT_EMBEDDING_DIMENSION: '4' } });
    expect(r.dims).toBe(4);
    expect((await readManifest()).sourceDims).toBe(8);
    const again = await buildSemanticVectors({ rootDir: root, env: { ...env(), UKIT_EMBEDDING_DIMENSION: '1024' } });
    expect(again.dims).toBe(8);
    expect(again.rebuilt).toBe(true);
  });

  it('a failing probe leaves the existing store untouched', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const binName = (await readManifest()).bin;
    const before = await fs.readFile(path.join(indexDir(), binName));
    mode = 'http500';
    await expect(buildSemanticVectors({ rootDir: root, env: env() })).rejects.toThrow(/HTTP 500/);
    expect(await fs.readFile(path.join(indexDir(), binName))).toEqual(before);
    expect((await readManifest()).bin).toBe(binName);
  });
});

describe('background embed start', () => {
  it('does nothing without UKIT_INDEX_EMBED_URL or with UKIT_INDEX_EMBED_AUTO=0', () => {
    const base = isolated();
    expect(spawnBackgroundEmbed({ rootDir: root, env: base })).toMatchObject({ started: false, reason: 'off' });
    expect(spawnBackgroundEmbed({ rootDir: root, env: { ...env(), UKIT_INDEX_EMBED_AUTO: '0' } }))
      .toMatchObject({ started: false, reason: 'auto-off' });
    // opted in (AUTO=1) but no installed script
    expect(spawnBackgroundEmbed({ rootDir: root, env: { ...env(), UKIT_INDEX_EMBED_AUTO: '1' } })).toMatchObject({ started: false, reason: 'no-script' });
  });

  it('embed-index --background builds the store, logs to embed.log and releases its lock', async () => {
    const scriptDir = path.join(root, '.claude', 'ukit', 'index');
    await fs.mkdir(path.join(scriptDir, 'lib'), { recursive: true });
    await fs.copyFile(EMBED_SCRIPT, path.join(scriptDir, 'embed-index.mjs'));
    await fs.copyFile(LANE_LIB, path.join(scriptDir, 'lib', 'semantic-lane.mjs'));
    await run(process.execPath, [path.join(scriptDir, 'embed-index.mjs'), '--root', root, '--background'], { env: env() });
    expect((await readManifest()).order.length).toBeGreaterThan(0);
    expect(await fs.readFile(path.join(indexDir(), 'embed.log'), 'utf8')).toMatch(/embedded/);
    await expect(fs.access(path.join(indexDir(), 'embed.lock'))).rejects.toThrow();
  });

  it('a live lock makes a second --background run exit quietly without calling the endpoint', async () => {
    const scriptDir = path.join(root, '.claude', 'ukit', 'index');
    await fs.mkdir(path.join(scriptDir, 'lib'), { recursive: true });
    await fs.copyFile(EMBED_SCRIPT, path.join(scriptDir, 'embed-index.mjs'));
    await fs.copyFile(LANE_LIB, path.join(scriptDir, 'lib', 'semantic-lane.mjs'));
    await fs.writeFile(path.join(indexDir(), 'embed.lock'), JSON.stringify({ pid: process.pid, at: Date.now() }));
    requests = [];
    await run(process.execPath, [path.join(scriptDir, 'embed-index.mjs'), '--root', root, '--background'], { env: env() });
    expect(requests).toHaveLength(0);
    // a foreground run reports the conflict instead of silently succeeding
    await expect(run(process.execPath, [path.join(scriptDir, 'embed-index.mjs'), '--root', root], { env: env() }))
      .rejects.toMatchObject({ stderr: expect.stringMatching(/another embed build/) });
  });

  it('takes over a stale lock (dead pid) and removes it afterwards', async () => {
    const scriptDir = path.join(root, '.claude', 'ukit', 'index');
    await fs.mkdir(path.join(scriptDir, 'lib'), { recursive: true });
    await fs.copyFile(EMBED_SCRIPT, path.join(scriptDir, 'embed-index.mjs'));
    await fs.copyFile(LANE_LIB, path.join(scriptDir, 'lib', 'semantic-lane.mjs'));
    await fs.writeFile(path.join(indexDir(), 'embed.lock'), JSON.stringify({ pid: 2147483646, at: Date.now() }));
    await run(process.execPath, [path.join(scriptDir, 'embed-index.mjs'), '--root', root, '--background'], { env: env() });
    expect((await readManifest()).order.length).toBeGreaterThan(0);
    const left = (await fs.readdir(indexDir())).filter((n) => n.startsWith('embed.lock'));
    expect(left).toEqual([]);
  });
});
