// embed-index.mjs lock, pending marker and budget. Child process against a tiny local http server
// (127.0.0.1, random port); HOME is a tmp dir so no real gateway file or key is read.
import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { acquireEmbedLock, releaseEmbedLock, pidAlive } from '../../src/index/semanticLane.js';

const run = promisify(execFile);
const SCRIPT = path.resolve('template_project/.claude/ukit/index/embed-index.mjs');

let server;
let port;
let requests;
let onFirstRequest;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      const parsed = JSON.parse(body || '{}');
      requests.push(parsed.input);
      if (requests.length === 1 && onFirstRequest) await onFirstRequest();
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: parsed.input.map((_, index) => ({ index, embedding: [1, 0, 0, 0] })) }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
afterAll(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });

let root;
const idx = (n = '') => path.join(root, '.cache', 'index', n);
const env = (extra = {}) => ({
  ...process.env, HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_URL: `http://127.0.0.1:${port}/v1`, UKIT_INDEX_EMBED_MODEL: 'm',
  UKIT_INDEX_EMBED_AUTO: '', UKIT_EMBEDDING_MAX_AUTO: '', ...extra,
});
const embed = (args = [], extra = {}) => run(process.execPath, [SCRIPT, '--root', root, ...args], { env: env(extra) });
const OPT = { UKIT_INDEX_EMBED_AUTO: '1' }; // explicit opt-in for direct --background runs
const exists = (p) => fs.access(p).then(() => true, () => false);

beforeEach(async () => {
  requests = []; onFirstRequest = null;
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-embedlock-'));
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'package.json'), '{"name":"embedlock","version":"1.0.0"}\n');
  for (let i = 0; i < 3; i += 1) await fs.writeFile(path.join(root, `src/m${i}.js`), `// module ${i}\nexport const m${i} = ${i};\n`);
  await buildCodeIndex({ rootDir: root });
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('lock helpers', () => {
  it('acquire writes {pid, token, at}; release only succeeds with the matching token', async () => {
    const token = acquireEmbedLock(idx());
    const held = JSON.parse(await fs.readFile(idx('embed.lock'), 'utf8'));
    expect(held).toMatchObject({ pid: process.pid, token });
    expect(typeof held.at).toBe('number');
    expect(releaseEmbedLock(idx(), 'wrong-token')).toBe(false);
    expect(await exists(idx('embed.lock'))).toBe(true);
    expect(releaseEmbedLock(idx(), token)).toBe(true);
    expect(await exists(idx('embed.lock'))).toBe(false);
  });

  it('a live holder is never stolen, even when the lock is ancient', async () => {
    await fs.writeFile(idx('embed.lock'), JSON.stringify({ pid: process.pid, token: 't', at: 1 }));
    expect(pidAlive(process.pid)).toBe(true);
    expect(acquireEmbedLock(idx())).toBeNull();
    expect(JSON.parse(await fs.readFile(idx('embed.lock'), 'utf8')).token).toBe('t');
  });

  it('a dead holder or an unreadable lock is stolen', async () => {
    await fs.writeFile(idx('embed.lock'), JSON.stringify({ pid: 2147483646, token: 't', at: Date.now() }));
    const a = acquireEmbedLock(idx());
    expect(a).toBeTruthy();
    releaseEmbedLock(idx(), a);
    await fs.writeFile(idx('embed.lock'), '{not json');
    const old = new Date(Date.now() - 60_000);
    await fs.utimes(idx('embed.lock'), old, old);
    const b = acquireEmbedLock(idx());
    expect(b).toBeTruthy();
    expect((await fs.readdir(idx())).filter((n) => n.startsWith('embed.lock.'))).toEqual([]);
  });

  it('a young empty/unparseable lock (O_EXCL writer mid-create) is treated as held, not stolen', async () => {
    await fs.writeFile(idx('embed.lock'), '');
    expect(acquireEmbedLock(idx())).toBeNull();
    expect(await fs.readFile(idx('embed.lock'), 'utf8')).toBe('');
  });

  it('a dead reaper mutex is cleared atomically (rename) and no grave file is left', async () => {
    await fs.writeFile(idx('embed.lock'), JSON.stringify({ pid: 2147483646, token: 'dead', at: 1 }));
    await fs.writeFile(idx('embed.lock.reap'), JSON.stringify({ pid: 2147483645, token: 'deadreaper', at: 1 }));
    expect(acquireEmbedLock(idx())).toBeNull(); // yields this start, clears the dead mutex
    expect((await fs.readdir(idx())).filter((n) => n.startsWith('embed.lock.'))).toEqual([]);
    const t = acquireEmbedLock(idx());
    expect(t).toBeTruthy();
    releaseEmbedLock(idx(), t);
  });

  it('a live reaper mutex is never cleared', async () => {
    await fs.writeFile(idx('embed.lock'), JSON.stringify({ pid: 2147483646, token: 'dead', at: 1 }));
    await fs.writeFile(idx('embed.lock.reap'), JSON.stringify({ pid: process.pid, token: 'live', at: 1 }));
    expect(acquireEmbedLock(idx())).toBeNull();
    expect(JSON.parse(await fs.readFile(idx('embed.lock.reap'), 'utf8')).token).toBe('live');
  });
});

describe('embed-index.mjs process behaviour', () => {
  it('a live lock: start exits without requests and leaves embed.pending; background exits 0', async () => {
    await fs.writeFile(idx('embed.lock'), JSON.stringify({ pid: process.pid, token: 't', at: 1 }));
    await expect(embed()).rejects.toMatchObject({ stderr: expect.stringMatching(/another embed build/) });
    expect(await exists(idx('embed.pending'))).toBe(true);
    await fs.rm(idx('embed.pending'));
    await embed(['--background'], OPT);
    expect(await exists(idx('embed.pending'))).toBe(true);
    expect(requests).toHaveLength(0);
    expect(JSON.parse(await fs.readFile(idx('embed.lock'), 'utf8')).token).toBe('t');
  });

  it('a dead holder is stolen; the lock is released afterwards', async () => {
    await fs.writeFile(idx('embed.lock'), JSON.stringify({ pid: 2147483646, token: 't', at: Date.now() }));
    await embed(['--background'], OPT);
    expect(JSON.parse(await fs.readFile(idx('semantic.json'), 'utf8')).v).toBe(2);
    expect(await exists(idx('embed.lock'))).toBe(false);
  });

  it('foreground run marks the manifest optIn; a later background build keeps it; background alone does not', async () => {
    await embed(['--background'], OPT);
    expect(JSON.parse(await fs.readFile(idx('semantic.json'), 'utf8')).optIn).toBe(false);
    await fs.rm(idx('semantic.json'));
    await embed();
    expect(JSON.parse(await fs.readFile(idx('semantic.json'), 'utf8')).optIn).toBe(true);
    await fs.writeFile(path.join(root, 'src/extra.js'), '// extra\nexport const x = 1;\n');
    await buildCodeIndex({ rootDir: root });
    await embed(['--background'], OPT);
    expect(JSON.parse(await fs.readFile(idx('semantic.json'), 'utf8')).optIn).toBe(true);
  });

  it('embed.pending written during a build causes exactly one follow-up pass and is removed', async () => {
    onFirstRequest = () => fs.writeFile(idx('embed.pending'), '1');
    await embed(['--background'], OPT);
    // pass 1: one batch of descriptors; pass 2 (follow-up): store is current, background
    // no-change pass sends nothing at all (not even the probe)
    expect(requests).toHaveLength(1);
    const passes = (await fs.readFile(idx('embed.log'), 'utf8')).split('\n').filter((l) => /\d+ embedded, \d+ reused/.test(l));
    expect(passes).toHaveLength(2);
    expect(passes[1]).toMatch(/^.*0 embedded/);
    expect(await exists(idx('embed.pending'))).toBe(false);
    expect(await exists(idx('embed.lock'))).toBe(false);
  });

  it('background over UKIT_EMBEDDING_MAX_AUTO exits 0 without requests and logs; foreground ignores the budget', async () => {
    await embed(['--background'], { UKIT_EMBEDDING_MAX_AUTO: '1', UKIT_INDEX_EMBED_AUTO: '1' });
    expect(requests).toHaveLength(0);
    expect(await exists(idx('semantic.json'))).toBe(false);
    expect(await fs.readFile(idx('embed.log'), 'utf8')).toMatch(/UKIT_EMBEDDING_MAX_AUTO=1/);
    await embed([], { UKIT_EMBEDDING_MAX_AUTO: '1' });
    expect(requests.length).toBeGreaterThan(0);
    expect(await exists(idx('semantic.json'))).toBe(true);
  });

  it('direct --background without opt-in (or with AUTO=0 over an opt-in) sends nothing and writes no store', async () => {
    await embed(['--background']);
    expect(requests).toHaveLength(0);
    expect(await exists(idx('semantic.json'))).toBe(false);
    await fs.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ index: { semanticEmbed: true } }));
    await embed(['--background'], { UKIT_INDEX_EMBED_AUTO: '0' });
    expect(requests).toHaveLength(0);
    await embed(['--background']);
    expect(requests.length).toBeGreaterThan(0);
  });

  it('--rebuild re-embeds everything', async () => {
    await embed();
    requests = [];
    await embed(['--rebuild']);
    expect(requests.flat().length).toBeGreaterThanOrEqual(3);
  });
});
