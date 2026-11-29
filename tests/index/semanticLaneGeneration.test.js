// Generation commit, embedding contract, fault injection and resume for the semantic lane.
// Fake endpoint only: in-process http server on 127.0.0.1 (no external network); HOME is a tmp dir.
import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { buildSemanticVectors, semanticCandidates } from '../../src/index/semanticLane.js';

let server;
let port;
let behavior;
let calls;
let dimsOut;

const vec = (t, d = dimsOut) => { const v = new Array(d).fill(0); v[/vault/i.test(t) ? 0 : 1] = 1; return v; };

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      calls.push(parsed.input);
      const n = calls.length;
      res.setHeader('content-type', 'application/json');
      const rows = (fn) => JSON.stringify({ data: parsed.input.map((t, index) => ({ index, embedding: fn(t, index) })) });
      switch (behavior.mode) {
        case 'hang': return;
        case '401': res.statusCode = 401; res.end('no'); return;
        case '429': res.statusCode = 429; res.end('slow'); return;
        case 'nan': res.end(rows((t) => vec(t).map((x, i) => (i === 0 ? null : x)))); return;
        case 'shape': res.end(JSON.stringify({ data: [] })); return;
        case 'mixed': res.end(rows((t, i) => vec(t, i === 0 ? dimsOut : dimsOut - 4))); return;
        default:
          if (behavior.failFrom && n >= behavior.failFrom) { res.statusCode = 500; res.end('boom'); return; }
          res.end(rows((t) => vec(t)));
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
afterAll(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });

let root;
const env = (extra = {}) => ({
  HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_URL: `http://127.0.0.1:${port}/v1`, UKIT_INDEX_EMBED_MODEL: 'fake-model', ...extra,
});
const idx = (n = '') => path.join(root, '.cache', 'index', n);
const manifest = async (n = 'semantic.json') => JSON.parse(await fs.readFile(idx(n), 'utf8'));
const inputs = () => calls.flat();
const write = (rel, text) => fs.writeFile(path.join(root, rel), text);
const files = async () => (await fs.readdir(idx())).filter((n) => n.startsWith('semantic') || n.startsWith('embed'));

async function addFiles(prefix, n, tag = '') {
  for (let i = 0; i < n; i += 1) await write(`src/${prefix}${i}.js`, `// ${prefix} ${i} ${tag}\nexport const ${prefix}${i} = ${i};\n`);
  await buildCodeIndex({ rootDir: root });
}

beforeEach(async () => {
  behavior = { mode: 'ok' }; calls = []; dimsOut = 8;
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-semgen-'));
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await write('package.json', '{"name":"semgen","version":"1.0.0"}\n');
  await write('src/store.js', '// Keeps the vault.\nexport function openVault(n) { return n; }\n');
  await write('src/render.js', '// Draws widgets.\nexport function drawWidget(k) { return k; }\n');
  await buildCodeIndex({ rootDir: root });
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('generation commit', () => {
  it('writes semantic.<gen>.bin then a v2 manifest naming it; no legacy bin or tmp files remain', async () => {
    const r = await buildSemanticVectors({ rootDir: root, env: env() });
    const m = await manifest();
    expect(m).toMatchObject({ v: 2, gen: r.gen, bin: `semantic.${r.gen}.bin`, prev: null, optIn: false, sourceDims: 8, dims: 8 });
    expect(m.contract).toBe(r.contract);
    expect(m.binBytes).toBe((await fs.stat(idx(m.bin))).size);
    expect(JSON.stringify(m)).not.toMatch(/\bkey\b/i);
    expect((await files()).sort()).toEqual([m.bin, 'semantic.json'].sort());
  });

  it('keeps only the current and previous generation after later commits', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const g1 = (await manifest()).bin;
    await addFiles('a', 1);
    await buildSemanticVectors({ rootDir: root, env: env() });
    const m2 = await manifest();
    expect(m2.prev).toBe(g1);
    await addFiles('b', 1);
    await buildSemanticVectors({ rootDir: root, env: env() });
    const m3 = await manifest();
    expect(m3.prev).toBe(m2.bin);
    expect((await files()).filter((n) => n.endsWith('.bin')).sort()).toEqual([m2.bin, m3.bin].sort());
  });

  it('a v1 legacy store never ranks queries (lexical fallback) and is never reused for vectors', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const m = await manifest();
    await fs.copyFile(idx(m.bin), idx('semantic.bin'));
    await fs.rm(idx(m.bin));
    await write('.cache/index/semantic.json', JSON.stringify({ v: 1, model: 'fake-model', dims: 8, sourceDims: 8, createdAt: m.createdAt, order: m.order }));
    const hits = await semanticCandidates({ rootDir: root, query: 'where is the vault kept here', env: env() });
    expect(hits).toBeNull();
    calls = [];
    const r = await buildSemanticVectors({ rootDir: root, env: env() });
    expect(r.rebuilt).toBe(true);
    expect(r.reused).toBe(0);
    expect(r.embedded).toBe(r.files);
    expect((await manifest()).v).toBe(2);
  });

  it('a manifest naming a missing or short bin yields null', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const m = await manifest();
    const q = 'where is the vault kept here';
    expect(await semanticCandidates({ rootDir: root, query: q, env: env() })).not.toBeNull();
    const bin = await fs.readFile(idx(m.bin));
    // the in-process store cache is keyed on the manifest stat; bins are immutable per generation,
    // so each corruption below is paired with a manifest rewrite (new size) like a real new commit
    await fs.writeFile(idx(m.bin), bin.subarray(0, bin.length - 3));
    await write('.cache/index/semantic.json', JSON.stringify({ ...m, note: 'short' }));
    expect(await semanticCandidates({ rootDir: root, query: q, env: env() })).toBeNull();
    await fs.rm(idx(m.bin));
    await write('.cache/index/semantic.json', JSON.stringify({ ...m, note: 'missing-bin' }));
    expect(await semanticCandidates({ rootDir: root, query: q, env: env() })).toBeNull();
    await write('.cache/index/semantic.json', JSON.stringify({ ...m, bin: '../escape.bin' }));
    expect(await semanticCandidates({ rootDir: root, query: q, env: env() })).toBeNull();
  });
});

describe('concurrent writer (sync injection)', () => {
  it('returns {deferred:true}, leaves the other manifest and no stray bin', async () => {
    const other = JSON.stringify({ v: 2, gen: 'other-writer', bin: 'semantic.other.bin', order: [], dims: 8, contract: 'x' });
    const { writeFileSync } = await import('node:fs');
    const r = await buildSemanticVectors({ rootDir: root, env: env(), onProgress: ({ done }) => { if (done === 0) writeFileSync(idx('semantic.json'), other); } });
    expect(r).toMatchObject({ deferred: true, ok: false });
    expect(await fs.readFile(idx('semantic.json'), 'utf8')).toBe(other);
    expect((await files()).filter((n) => n.endsWith('.bin'))).toEqual([]);
    await expect(fs.access(idx('embed.pending'))).resolves.toBeUndefined();
  });
});

describe('contract and rebuild', () => {
  it('a different url (same alias and dims) rebuilds everything and the old store no longer answers', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const oldEnv = env();
    const newEnv = env({ UKIT_INDEX_EMBED_URL: `http://localhost:${port}/v1` });
    calls = [];
    const r = await buildSemanticVectors({ rootDir: root, env: newEnv });
    expect(r.rebuilt).toBe(true);
    expect(r.reused).toBe(0);
    expect(r.embedded).toBe(r.files);
    const q = 'where is the vault kept here';
    expect(await semanticCandidates({ rootDir: root, query: q, env: newEnv })).not.toBeNull();
    expect(await semanticCandidates({ rootDir: root, query: q, env: oldEnv })).toBeNull();
  });

  it('a different UKIT_EMBEDDING_REVISION rebuilds and rejects the old store at query time', async () => {
    await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r1' }) });
    const q = 'where is the vault kept here';
    expect(await semanticCandidates({ rootDir: root, query: q, env: env({ UKIT_EMBEDDING_REVISION: 'r1' }) })).not.toBeNull();
    expect(await semanticCandidates({ rootDir: root, query: q, env: env({ UKIT_EMBEDDING_REVISION: 'r2' }) })).toBeNull();
    const r = await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r2' }) });
    expect(r.rebuilt).toBe(true);
    expect((await manifest()).revision).toBe('r2');
  });

  it('--rebuild ignores existing vectors; an unchanged contract otherwise reuses them', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    expect((await buildSemanticVectors({ rootDir: root, env: env() })).embedded).toBe(0);
    const r = await buildSemanticVectors({ rootDir: root, env: env(), rebuild: true });
    expect(r.embedded).toBe(r.files);
  });

  it('a batch whose vectors are not exactly sourceDims long is rejected and nothing is committed', async () => {
    behavior = { mode: 'mixed' };
    await expect(buildSemanticVectors({ rootDir: root, env: env() })).rejects.toThrow(/batch rejected|invalid/);
    await expect(fs.access(idx('semantic.json'))).rejects.toThrow();
  });

  it('progress total is constant and the last report has done === total', async () => {
    await addFiles('p', 4);
    const seen = [];
    const r = await buildSemanticVectors({ rootDir: root, env: env(), batchSize: 2, onProgress: (p) => seen.push(p) });
    expect(new Set(seen.map((p) => p.total)).size).toBe(1);
    expect(seen.at(-1)).toEqual({ done: r.files, total: r.files });
    expect(seen.length).toBeGreaterThan(2);
  });
});

describe('failure semantics', () => {
  it('contract change + failing batch: old store bytes untouched, checkpoint staged; resume embeds only the rest', async () => {
    await addFiles('c', 3);
    await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r1' }) });
    const before = await fs.readFile(idx('semantic.json'));
    const oldBin = (await manifest()).bin;
    const oldBinBytes = await fs.readFile(idx(oldBin));
    calls = [];
    behavior = { mode: 'ok', failFrom: 3 }; // probe + 1 batch ok, then 500
    await expect(buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r2' }), batchSize: 2 })).rejects.toThrow(/checkpoint saved/);
    expect(await fs.readFile(idx('semantic.json'))).toEqual(before);
    expect(await fs.readFile(idx(oldBin))).toEqual(oldBinBytes);
    const staged = await manifest('semantic.staging.json');
    expect(staged.order).toHaveLength(2);
    // resume: same new contract, endpoint healthy again
    behavior = { mode: 'ok' };
    calls = [];
    const r = await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r2' }), batchSize: 2 });
    expect(r.embedded).toBe(r.files - 2);
    expect(r.reused).toBe(2);
    expect(inputs()).toHaveLength(1 + r.files - 2); // probe + the rest
    expect((await manifest()).revision).toBe('r2');
    expect((await files()).filter((n) => n.includes('staging'))).toEqual([]);
  });

  it('incremental failure commits the partial store (old vectors kept), then throws the resume error', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const g1 = (await manifest()).gen;
    await addFiles('n', 3);
    behavior = { mode: 'ok', failFrom: calls.length + 3 }; // probe ok, first batch ok, second fails
    await expect(buildSemanticVectors({ rootDir: root, env: env(), batchSize: 1 })).rejects.toThrow(/partial store saved.*rerun to resume/);
    const m = await manifest();
    expect(m.gen).not.toBe(g1);
    expect(m.order.length).toBe(3 + 1 + 0); // 3 old files (package, store, render) + 1 new
    behavior = { mode: 'ok' };
    const r = await buildSemanticVectors({ rootDir: root, env: env(), batchSize: 1 });
    expect(r.embedded).toBe(2);
  });
});

describe('fault injection', () => {
  const q = 'where is the vault kept here';
  it.each([['401'], ['429'], ['hang'], ['nan'], ['shape']])('query with endpoint fault %s returns null', async (mode) => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    behavior = { mode };
    expect(await semanticCandidates({ rootDir: root, query: q, env: env(), timeoutMs: 150 })).toBeNull();
  });

  it.each([['401'], ['429'], ['nan'], ['shape']])('probe failure (%s) writes nothing', async (mode) => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const before = await Promise.all((await fs.readdir(idx())).sort().map(async (n) => [n, (await fs.readFile(idx(n))).toString('base64')]));
    behavior = { mode };
    await expect(buildSemanticVectors({ rootDir: root, env: env() })).rejects.toThrow();
    const after = await Promise.all((await fs.readdir(idx())).sort().map(async (n) => [n, (await fs.readFile(idx(n))).toString('base64')]));
    expect(after).toEqual(before);
  });
});

describe('hardening', () => {
  it('skips symlinks and files resolving outside the root; their content is never sent', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-semout-'));
    try {
      await fs.writeFile(path.join(outside, 'o.js'), '// OUTSIDE-MARKER vault\nexport const o = 1;\n');
      await fs.symlink(path.join(outside, 'o.js'), path.join(root, 'src', 'link.js'));
      await fs.symlink(outside, path.join(root, 'linkdir'));
      const fa = JSON.parse(await fs.readFile(idx('files.json'), 'utf8'));
      fa.items.push({ filePath: 'src/link.js' }, { filePath: 'linkdir/o.js' });
      await fs.writeFile(idx('files.json'), JSON.stringify(fa));
      const r = await buildSemanticVectors({ rootDir: root, env: env() });
      expect(inputs().join('\n')).not.toMatch(/OUTSIDE-MARKER/);
      expect((await manifest()).order.map(([f]) => f)).not.toContain('src/link.js');
      expect((await manifest()).order.map(([f]) => f)).not.toContain('linkdir/o.js');
      expect(r.files).toBe(fa.items.length - 2);
    } finally { await fs.rm(outside, { recursive: true, force: true }); }
  });

  it('an unchanged tree commits no new generation (same gen, same directory)', async () => {
    const a = await buildSemanticVectors({ rootDir: root, env: env() });
    const before = (await fs.readdir(idx())).sort();
    const b = await buildSemanticVectors({ rootDir: root, env: env() });
    expect(b.gen).toBe(a.gen);
    expect(b.embedded).toBe(0);
    expect((await fs.readdir(idx())).sort()).toEqual(before);
    expect((await manifest()).prev).toBeNull();
  });

  it('a changed tree still commits a new generation', async () => {
    const a = await buildSemanticVectors({ rootDir: root, env: env() });
    await write('src/render.js', '// Draws other widgets.\nexport function drawWidget(k) { return k; }\n');
    await buildCodeIndex({ rootDir: root });
    const b = await buildSemanticVectors({ rootDir: root, env: env() });
    expect(b.gen).not.toBe(a.gen);
  });

  it('a staging manifest pointing at a bin of another generation is ignored', async () => {
    await addFiles('c', 3);
    await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r1' }) });
    calls = [];
    behavior = { mode: 'ok', failFrom: 3 };
    await expect(buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r2' }), batchSize: 2 })).rejects.toThrow(/checkpoint saved/);
    const staged = await manifest('semantic.staging.json');
    expect(staged.bin).toBe(`semantic.staging.${staged.gen}.bin`);
    expect(await fs.stat(idx(staged.bin))).toBeTruthy();
    // crash simulation: manifest now names a same-size bin of a foreign generation
    const other = 'semantic.staging.deadbeef-1.bin';
    await fs.copyFile(idx(staged.bin), idx(other));
    await write('.cache/index/semantic.staging.json', JSON.stringify({ ...staged, bin: other }));
    behavior = { mode: 'ok' }; calls = [];
    const r = await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r2' }), batchSize: 2 });
    expect(r.reused).toBe(0); // checkpoint ignored
    expect((await files()).filter((n) => n.includes('staging'))).toEqual([]);
  });
});

describe('staging interruption and rollback', () => {
  const stage = async (rev) => {
    await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r1' }) });
    calls = [];
    behavior = { mode: 'ok', failFrom: 3 };
    await expect(buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: rev }), batchSize: 2 })).rejects.toThrow(/checkpoint saved/);
    behavior = { mode: 'ok' }; calls = [];
    return manifest('semantic.staging.json');
  };

  it('crash between bin write and manifest write: orphan bin of another contract is never reused', async () => {
    await addFiles('c', 3);
    const staged = await stage('r2');
    // a later attempt (contract r3) wrote its same-size bin, then died before the manifest write
    const orphan = 'semantic.staging.feedbeef-2.bin';
    await fs.writeFile(idx(orphan), Buffer.alloc((await fs.stat(idx(staged.bin))).size, 7));
    // current contract r3 != staged r2: nothing reusable
    const r3 = await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r3' }), batchSize: 2 });
    expect(r3.reused).toBe(0);
    expect((await manifest()).revision).toBe('r3');
    const bin = await fs.readFile(idx((await manifest()).bin));
    expect(bin.includes(Buffer.alloc(8, 7))).toBe(false);
  });

  it('same orphan with the matching contract: only the manifest-named checkpoint vectors are reused', async () => {
    await addFiles('c', 3);
    const staged = await stage('r2');
    await fs.writeFile(idx('semantic.staging.feedbeef-2.bin'), Buffer.alloc((await fs.stat(idx(staged.bin))).size, 7));
    const r = await buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r2' }), batchSize: 2 });
    expect(r.reused).toBe(staged.order.length);
    expect((await files()).filter((n) => n.includes('staging'))).toEqual([]);
  });

  it('rollback: prev names the previous generation bin, which still exists and loads', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const m1raw = await fs.readFile(idx('semantic.json'), 'utf8');
    const m1 = JSON.parse(m1raw);
    await addFiles('d', 1);
    await buildSemanticVectors({ rootDir: root, env: env() });
    const m2 = await manifest();
    expect(m2.prev).toBe(m1.bin);
    expect((await fs.stat(idx(m2.prev))).size).toBe(m1.binBytes);
    await fs.writeFile(idx('semantic.json'), m1raw); // roll back
    const hits = await semanticCandidates({ rootDir: root, query: 'where is the vault kept here', env: env() });
    expect(hits?.[0]?.filePath).toBe('src/store.js');
  });
});
