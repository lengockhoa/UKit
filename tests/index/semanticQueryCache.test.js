// §5 regression: a cached query result must never outlive the embedding contract, consent or
// store generation it was computed under. Every case checks output, attribution and the number
// of requests that reached the (in-process, fake) endpoint. No real provider, no real key.
import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { queryCodeIndex, clearIndexArtifactCache } from '../../src/index/queryIndex.js';
import { buildSemanticVectors, semanticCacheSignature } from '../../src/index/semanticLane.js';
import { queryCodeIndex as coreQuery, clearIndexArtifactCache as coreClear } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

let server; let baseUrl; let requests = []; let dimsOut = 8; let mode = 'ok';
const vectorFor = (t) => { const v = new Array(dimsOut).fill(0); v[/vault|secret/i.test(t) ? 0 : 1] = 1; return v; };
beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const p = JSON.parse(body || '{}'); requests.push(p.input);
      if (mode === 'http500') { res.statusCode = 500; res.end('x'); return; }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: p.input.map((t, index) => ({ index, embedding: vectorFor(t) })) }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
});
afterAll(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });

let root; const saved = { ...process.env };
const write = async (rel, text) => { await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true }); await fs.writeFile(path.join(root, rel), text); };
const reset = () => { clearIndexArtifactCache(root); coreClear(root); };
beforeEach(async () => {
  requests = []; dimsOut = 8; mode = 'ok';
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-semcache-'));
  await write('package.json', '{"name":"semcache","version":"1.0.0"}\n');
  await write('src/store.js', '// Keeps the vault of protected values.\nexport function openVault(name) { return name; }\n');
  await write('src/render.js', '// Draws widgets.\nexport function drawWidget(kind) { return kind; }\n');
  await buildCodeIndex({ rootDir: root });
  for (const k of Object.keys(process.env)) if (/^UKIT_(INDEX_EMBED|DECISION|EMBEDDING)/.test(k)) delete process.env[k];
  process.env.HOME = root; process.env.USERPROFILE = root;
  process.env.UKIT_INDEX_EMBED_URL = baseUrl; process.env.UKIT_INDEX_EMBED_MODEL = 'fake-model';
  reset();
});
afterEach(async () => { process.env = { ...saved }; await fs.rm(root, { recursive: true, force: true }); });

const Q = 'where do we hide the secret stuff';
const vectorHit = (rows) => rows.some((r) => r.filePath === 'src/store.js');
const optIn = () => buildSemanticVectors({ rootDir: root, env: process.env, optIn: true });

describe.each([['src', queryCodeIndex], ['index-core', coreQuery]])('semantic query cache (%s)', (_n, query) => {
  const run = () => query({ rootDir: root, query: Q, limit: 5, semantic: true });

  it('baseline: same config twice -> one query request, cached second answer', async () => {
    await optIn(); requests = [];
    expect(vectorHit(await run())).toBe(true);
    expect(vectorHit(await run())).toBe(true);
    expect(requests).toHaveLength(1);
  });

  it('URL changed to a dead endpoint: no stale semantic hit from cache', async () => {
    await optIn(); requests = [];
    expect(vectorHit(await run())).toBe(true);
    process.env.UKIT_INDEX_EMBED_URL = 'http://127.0.0.1:9/v1';
    const rows = await run();
    expect(rows.some((r) => (r.reasons ?? []).includes('semantic:vector'))).toBe(false);
    expect(requests).toHaveLength(1); // contract mismatch -> nothing sent to the dead URL either
  });

  it('model / revision change invalidates (contract mismatch, no request)', async () => {
    await optIn(); requests = [];
    await run();
    process.env.UKIT_INDEX_EMBED_MODEL = 'other-model';
    expect((await run()).some((r) => (r.reasons ?? []).includes('semantic:vector'))).toBe(false);
    process.env.UKIT_INDEX_EMBED_MODEL = 'fake-model';
    process.env.UKIT_EMBEDDING_REVISION = 'r2';
    expect((await run()).some((r) => (r.reasons ?? []).includes('semantic:vector'))).toBe(false);
    expect(requests).toHaveLength(1);
  });

  it('revoked consent (AUTO=0): no cached semantic answer and no request', async () => {
    await optIn(); requests = [];
    await run();
    process.env.UKIT_INDEX_EMBED_AUTO = '0';
    expect((await run()).some((r) => (r.reasons ?? []).includes('semantic:vector'))).toBe(false);
    expect(requests).toHaveLength(1);
  });

  it('a store without consent (legacy / background-only) never sends the query', async () => {
    await buildSemanticVectors({ rootDir: root, env: { ...process.env, UKIT_INDEX_EMBED_AUTO: '1' } }); // background-style, optIn:false
    requests = [];
    await run();
    expect(requests).toHaveLength(0);
  });

  it('a new generation invalidates; a failed query is not cached', async () => {
    await optIn(); requests = [];
    await run();
    await write('src/extra.js', '// another vault helper\nexport const vaultHelper = 1;\n');
    await buildCodeIndex({ rootDir: root }); reset();
    await optIn(); requests = [];
    await run();
    expect(requests).toHaveLength(1); // new gen -> recomputed
    mode = 'http500'; requests = [];
    await query({ rootDir: root, query: `${Q} again`, limit: 5, semantic: true });
    await query({ rootDir: root, query: `${Q} again`, limit: 5, semantic: true });
    expect(requests).toHaveLength(2); // fallback never cached
  });
});

describe('semanticCacheSignature', () => {
  it('changes with url, model, revision, consent and generation; never contains the key', async () => {
    process.env.UKIT_INDEX_EMBED_KEY = 'synthetic-not-a-key-123';
    await optIn();
    const base = await semanticCacheSignature(root, process.env);
    const sigs = new Set([base]);
    sigs.add(await semanticCacheSignature(root, { ...process.env, UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:9/v1' }));
    sigs.add(await semanticCacheSignature(root, { ...process.env, UKIT_INDEX_EMBED_MODEL: 'x' }));
    sigs.add(await semanticCacheSignature(root, { ...process.env, UKIT_EMBEDDING_REVISION: 'r9' }));
    sigs.add(await semanticCacheSignature(root, { ...process.env, UKIT_INDEX_EMBED_AUTO: '0' }));
    expect(sigs.size).toBe(5);
    expect([...sigs].join()).not.toContain('synthetic');
    expect(await semanticCacheSignature(root, {})).toBe('off');
  });
});

describe('consent at the dispatch boundary (builder)', () => {
  it('no consent: the builder throws before any request', async () => {
    requests = [];
    await expect(buildSemanticVectors({ rootDir: root, env: process.env })).rejects.toThrow(/not opted in/);
    expect(requests).toHaveLength(0);
  });

  it('config index.semanticEmbed=false revokes a manifest opt-in (query and background build)', async () => {
    await optIn(); requests = [];
    await write('.ukit/storage/config.json', JSON.stringify({ index: { semanticEmbed: false } }));
    reset();
    expect((await queryCodeIndex({ rootDir: root, query: Q, limit: 5, semantic: true })).some((r) => (r.reasons ?? []).includes('semantic:vector'))).toBe(false);
    await expect(buildSemanticVectors({ rootDir: root, env: process.env })).rejects.toThrow(/not opted in/);
    expect(requests).toHaveLength(0);
  });

  it('revocation mid-build stops before the next batch and commits nothing', async () => {
    for (let i = 0; i < 4; i += 1) await write(`src/m${i}.js`, `// module ${i}\nexport const m${i} = ${i};\n`);
    await buildCodeIndex({ rootDir: root });
    const env = { ...process.env, UKIT_INDEX_EMBED_AUTO: '1' };
    let n = 0;
    const p = buildSemanticVectors({
      rootDir: root, env, batchSize: 1,
      onProgress: ({ done }) => { n += 1; if (done === 1) env.UKIT_INDEX_EMBED_AUTO = '0'; },
    });
    await expect(p).rejects.toThrow(/consent revoked/);
    expect(requests).toHaveLength(1); // one batch went out before the revocation; none after
    await expect(fs.access(path.join(root, '.cache/index/semantic.json'))).rejects.toThrow();
    expect(n).toBeGreaterThan(0);
  });
});
