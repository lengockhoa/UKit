// 3.5.39 Sol round-2 regressions for the semantic lane: consent at the commit point, foreground grant
// vs a NEW revocation, dimension/revision pinning, upgrade-time rollback checksum, untruncated secret
// scan, now-ignored files, checkpoint fencing, recheck marker race, empty reaper mutex.
// Fake endpoint on 127.0.0.1 only; HOME and repo are tmp dirs; secret-shaped values built at runtime.
import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, utimesSync } from 'node:fs';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { buildSemanticVectors, restoreSemanticGeneration, embedRepoStatus, acquireEmbedLock, releaseEmbedLock } from '../../src/index/semanticLane.js';

let server; let port; let behavior; let calls;
const DIMS = 8;
const vec = () => { const v = new Array(DIMS).fill(0); v[1] = 1; return v; };

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      calls.push(parsed.input);
      behavior.onCall?.(calls.length, parsed.input);
      if (behavior.failFrom && calls.length >= behavior.failFrom) { res.statusCode = 500; res.end('boom'); return; }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: parsed.input.map((_, index) => ({ index, embedding: vec() })) }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
afterAll(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });

let root;
const env = (extra = {}) => ({ HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_AUTO: '1', UKIT_INDEX_EMBED_URL: `http://127.0.0.1:${port}/v1`, UKIT_INDEX_EMBED_MODEL: 'fake-model', ...extra });
const noAuto = (extra = {}) => env({ UKIT_INDEX_EMBED_AUTO: '', ...extra });
const idx = (n = '') => path.join(root, '.cache', 'index', n);
const write = (rel, text) => fs.writeFile(path.join(root, rel), text);
const manifest = async () => JSON.parse(await fs.readFile(idx('semantic.json'), 'utf8'));
const setConfig = (obj) => { mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true }); writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(obj)); };
const addFiles = async (prefix, n) => { for (let i = 0; i < n; i += 1) await write(`src/${prefix}${i}.js`, `// ${prefix} ${i}\nexport const ${prefix}${i} = ${i};\n`); await buildCodeIndex({ rootDir: root }); };

beforeEach(async () => {
  behavior = {}; calls = [];
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-semr2-'));
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await write('src/a.js', '// Alpha.\nexport function alpha() {}\n');
  await write('src/b.js', '// Beta.\nexport function beta() {}\n');
  await buildCodeIndex({ rootDir: root });
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('consent at the commit point (F-1a6c30f9)', () => {
  it('a revocation that lands after the last request: no manifest is published, no bin left behind', async () => {
    behavior.onCall = (n, input) => { if (input.length > 1 || n === 1) setConfig({ index: { semanticEmbed: false } }); };
    await expect(buildSemanticVectors({ rootDir: root, env: noAuto(), optIn: false, batchSize: 64 })).rejects.toThrow();
    await expect(fs.access(idx('semantic.json'))).rejects.toThrow();
    expect((await fs.readdir(idx())).filter((n) => /^semantic\..*\.bin$/.test(n))).toEqual([]);
  });

  it('foreground run started under a revocation: a NEW revocation (rewritten config) still stops it', async () => {
    setConfig({ index: { semanticEmbed: false } });
    behavior.onCall = (n) => { if (n === 1) setConfig({ index: { semanticEmbed: false }, note: 'revoked again' }); };
    await expect(buildSemanticVectors({ rootDir: root, env: noAuto(), optIn: true, batchSize: 1 })).rejects.toMatchObject({ code: 'CONSENT_REVOKED' });
    expect(calls).toHaveLength(1);
    await expect(fs.access(idx('semantic.json'))).rejects.toThrow();
  });

  it('foreground run started under an unchanged revocation still completes (explicit grant)', async () => {
    setConfig({ index: { semanticEmbed: false } });
    const r = await buildSemanticVectors({ rootDir: root, env: noAuto(), optIn: true });
    expect(r.ok).toBe(true);
  });
});

describe('dimension and revision are part of the pinned destination (F-f693c521)', () => {
  it('a revision change mid-run stops the run before the next dispatch', async () => {
    const e = env();
    behavior.onCall = (n) => { if (n === 1) e.UKIT_EMBEDDING_REVISION = 'r2'; };
    await expect(buildSemanticVectors({ rootDir: root, env: e, batchSize: 1 })).rejects.toMatchObject({ code: 'CONFIG_CHANGED' });
    expect(calls).toHaveLength(1);
  });

  it('a dimension change mid-run stops the run before the next dispatch', async () => {
    const e = env();
    behavior.onCall = (n) => { if (n === 1) e.UKIT_EMBEDDING_DIMENSION = '4'; };
    await expect(buildSemanticVectors({ rootDir: root, env: e, batchSize: 1 })).rejects.toMatchObject({ code: 'CONFIG_CHANGED' });
  });

  it('--status reports a mismatch when only the dimension target changed', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    expect(embedRepoStatus(root, env()).store.contract).toBe('match');
    expect(embedRepoStatus(root, env({ UKIT_EMBEDDING_DIMENSION: '4' })).store.contract).toMatch(/^mismatch/);
  });
});

describe('rollback target from a pre-3.5.39 store (F-e6a0c5dc)', () => {
  it('the first commit over a manifest without binSha records the checksum; same-size corruption is refused', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const m1 = await manifest();
    delete m1.binSha; // as written by 3.5.38
    await fs.writeFile(idx('semantic.json'), JSON.stringify(m1));
    await addFiles('n', 1);
    await buildSemanticVectors({ rootDir: root, env: env() });
    const prev = JSON.parse(await fs.readFile(idx((await manifest()).prevManifest), 'utf8'));
    expect(typeof prev.binSha).toBe('string');
    const b = await fs.readFile(idx(m1.bin)); b[5] ^= 0xff; await fs.writeFile(idx(m1.bin), b);
    expect(await restoreSemanticGeneration(root)).toEqual({ ok: false, reason: 'no-previous-generation' });
  });
});

describe('what is sent (F-0d52ca7c)', () => {
  it('a secret split by the descriptor cut is still detected and the file is not sent', async () => {
    const fake = ['sk', 'proj', 'Q'.repeat(40)].join('-');
    // Leading comment pushes the secret across the 100-char lead cut.
    await write('src/c.js', `// ${'x'.repeat(90)} ${fake}\nexport const c = 1;\n`);
    await buildCodeIndex({ rootDir: root });
    await buildSemanticVectors({ rootDir: root, env: env() });
    expect(JSON.stringify(calls)).not.toContain('sk-proj-QQQ');
    expect((await manifest()).order.map(([f]) => f)).not.toContain('src/c.js');
  });

  it('a file ignored after the last index build is not sent (live git view)', async () => {
    execFileSync('git', ['init', '-q'], { cwd: root });
    await write('src/private.js', '// PRIVATE_MARKER_77\nexport const p = 1;\n');
    await buildCodeIndex({ rootDir: root });
    await write('.gitignore', 'src/private.js\n');
    await buildSemanticVectors({ rootDir: root, env: env() });
    expect(JSON.stringify(calls)).not.toContain('PRIVATE_MARKER_77');
    expect(JSON.stringify(calls)).toContain('src/a.js');
  });
});

describe('round 3 (F-ad77121a, F-8a161878, F-cc0738de)', () => {
  it('a revocation after the manifest tmp is written but before its rename: old manifest unchanged', async () => {
    await buildSemanticVectors({ rootDir: root, env: noAuto(), optIn: true });
    setConfig({ index: { semanticEmbed: true } });
    const before = await fs.readFile(idx('semantic.json'), 'utf8');
    await addFiles('t', 1);
    const realOpen = fs.open;
    // Revoke the moment the manifest tmp file is opened (its write, sync and close follow).
    fs.open = async (p, ...rest) => { if (String(p).includes('semantic.json.tmp-')) setConfig({ index: { semanticEmbed: false } }); return realOpen(p, ...rest); };
    try {
      await expect(buildSemanticVectors({ rootDir: root, env: noAuto() })).rejects.toMatchObject({ code: 'CONSENT_REVOKED' });
    } finally { fs.open = realOpen; }
    expect(await fs.readFile(idx('semantic.json'), 'utf8')).toBe(before);
    expect((await fs.readdir(idx())).filter((n) => n.includes('.tmp-'))).toEqual([]);
  });

  it('a file ignored while an earlier batch is in flight is never sent', async () => {
    execFileSync('git', ['init', '-q'], { cwd: root });
    await write('src/z.js', '// LATE_IGNORED_91\nexport const z = 1;\n');
    await buildCodeIndex({ rootDir: root });
    behavior.onCall = (n) => { if (n === 2) writeFileSync(path.join(root, '.gitignore'), 'src/z.js\n'); };
    await expect(buildSemanticVectors({ rootDir: root, env: env(), batchSize: 1 })).rejects.toMatchObject({ code: 'SCOPE_CHANGED' });
    expect(JSON.stringify(calls)).not.toContain('LATE_IGNORED_91');
  });

  it('a root nested inside a git work tree (monorepo package) still honours a newer ignore rule', async () => {
    const outer = root;
    execFileSync('git', ['init', '-q'], { cwd: outer });
    const pkg = path.join(outer, 'pkg');
    await fs.mkdir(path.join(pkg, 'src'), { recursive: true });
    await fs.writeFile(path.join(pkg, 'src', 'a.js'), '// Alpha.\nexport const a = 1;\n');
    await fs.writeFile(path.join(pkg, 'src', 'p.js'), '// NESTED_PRIVATE_55\nexport const p = 1;\n');
    await buildCodeIndex({ rootDir: pkg });
    await fs.writeFile(path.join(outer, '.gitignore'), 'pkg/src/p.js\n');
    await buildSemanticVectors({ rootDir: pkg, env: env() });
    expect(JSON.stringify(calls)).not.toContain('NESTED_PRIVATE_55');
    expect(JSON.stringify(calls)).toContain('src/a.js');
  });

  it('a git repo whose file list cannot be read sends nothing', async () => {
    await fs.mkdir(path.join(root, '.git')); // not a valid repo: git ls-files fails
    await expect(buildSemanticVectors({ rootDir: root, env: env() })).rejects.toMatchObject({ code: 'SCOPE_UNVERIFIED' });
    expect(calls).toEqual([]);
  });

  it('a v1 previous generation with its recorded checksum is refused after same-size corruption', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    const m = await manifest();
    // Re-shape the committed store as a 3.5.37-era v1 store (semantic.bin, no gen/binSha).
    await fs.rename(idx(m.bin), idx('semantic.bin'));
    await fs.writeFile(idx('semantic.json'), JSON.stringify({ v: 1, dims: m.dims, order: m.order, model: m.model, createdAt: m.createdAt }));
    await addFiles('v', 1);
    await buildSemanticVectors({ rootDir: root, env: env() });
    const prev = JSON.parse(await fs.readFile(idx((await manifest()).prevManifest), 'utf8'));
    expect(prev.v).toBe(1);
    expect(typeof prev.binSha).toBe('string');
    const b = await fs.readFile(idx('semantic.bin')); b[5] ^= 0xff; await fs.writeFile(idx('semantic.bin'), b);
    expect(await restoreSemanticGeneration(root)).toEqual({ ok: false, reason: 'no-previous-generation' });
  });
});

describe('checkpoint fencing (F-b2d7d737)', () => {
  it('a failed contract change does not publish a checkpoint while another committer holds the lock', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    await addFiles('q', 3);
    calls = [];
    const token = acquireEmbedLock(idx(), 'semantic.commit.lock');
    behavior.failFrom = 3;
    try {
      await expect(buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r9' }), batchSize: 1 })).rejects.toThrow(/checkpoint not saved/);
    } finally { releaseEmbedLock(idx(), token, 'semantic.commit.lock'); }
    await expect(fs.access(idx('semantic.staging.json'))).rejects.toThrow();
  });

  it('a checkpoint replaced by another build during the run is not overwritten (staging gen check)', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    await addFiles('u', 3);
    calls = [];
    behavior.failFrom = 3;
    behavior.onCall = (n) => {
      // Another build publishes its own checkpoint while this one is mid-run.
      if (n === 2) { writeFileSync(idx('semantic.staging.other-1.bin'), ''); writeFileSync(idx('semantic.staging.json'), JSON.stringify({ v: 2, gen: 'other-1', bin: 'semantic.staging.other-1.bin', dims: 8, order: [], staging: true })); }
    };
    await expect(buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r9' }), batchSize: 1 })).rejects.toThrow(/checkpoint not saved/);
    expect(JSON.parse(await fs.readFile(idx('semantic.staging.json'), 'utf8')).gen).toBe('other-1');
    await expect(fs.access(idx('semantic.staging.other-1.bin'))).resolves.toBeUndefined();
  });

  it('every remaining manifest names an existing bin after a checkpoint is saved', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    await addFiles('r', 3);
    calls = [];
    behavior.failFrom = 3;
    await expect(buildSemanticVectors({ rootDir: root, env: env({ UKIT_EMBEDDING_REVISION: 'r9' }), batchSize: 1 })).rejects.toThrow(/checkpoint saved/);
    for (const name of ['semantic.json', 'semantic.staging.json']) {
      const m = JSON.parse(await fs.readFile(idx(name), 'utf8'));
      await expect(fs.access(idx(m.bin))).resolves.toBeUndefined();
    }
  });
});

describe('recheck marker and reaper mutex (F-3167783d, F-4d85ba1b)', () => {
  it('a marker rewritten between the compare and the delete survives (rename-aside clear)', async () => {
    await buildSemanticVectors({ rootDir: root, env: env() });
    await fs.writeFile(idx('embed.recheck'), 'old');
    await addFiles('s', 1);
    // Rewritten during the last request, i.e. after the build read 'old' and before the commit clears.
    behavior.onCall = (n, input) => { if (input[0] !== 'ukit-embedding-probe') writeFileSync(idx('embed.recheck'), 'newer'); };
    await buildSemanticVectors({ rootDir: root, env: env() });
    expect(await fs.readFile(idx('embed.recheck'), 'utf8')).toBe('newer');
  });

  it('an empty reaper mutex older than the grace period is recovered; a young one is kept', () => {
    const dir = idx();
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'embed.lock'), JSON.stringify({ pid: 2 ** 22 + 4321, token: 'dead' }));
    writeFileSync(path.join(dir, 'embed.lock.reap'), '');
    expect(acquireEmbedLock(dir)).toBeNull(); // young empty mutex: a writer mid-create
    const past = new Date(Date.now() - 60_000);
    utimesSync(path.join(dir, 'embed.lock.reap'), past, past);
    expect(acquireEmbedLock(dir)).toBeNull(); // this attempt clears the dead mutex and yields
    const t = acquireEmbedLock(dir);
    expect(t).toBeTruthy();
    releaseEmbedLock(dir, t);
  });
});
