// §4: gatewayDecision.json writers under controlled timing (explicit barriers, no sleeps), crash
// and filesystem faults. HOME is a tmp dir; no real owner config is touched; keys are synthetic.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ensureGatewayDecisionFile, runDecision, acquireGatewayLock } from '../../src/cli/commands/decision.js';

let home;
const dir = () => path.join(home, '.ukit', 'storage');
const file = () => path.join(dir(), 'gatewayDecision.json');
const read = async () => JSON.parse(await fs.readFile(file(), 'utf8'));
const seed = async (obj, mode = 0o600) => { await fs.mkdir(dir(), { recursive: true }); await fs.writeFile(file(), typeof obj === 'string' ? obj : JSON.stringify(obj), { mode }); await fs.chmod(file(), mode); };
const leftovers = async () => (await fs.readdir(dir()).catch(() => [])).filter((n) => n !== 'gatewayDecision.json');
const KEY = ['synthetic', 'test', 'key'].join('-');
const quiet = async (fn) => { const l = console.log; const e = console.error; console.log = () => {}; console.error = () => {}; try { return await fn(); } finally { console.log = l; console.error = e; } };
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

beforeEach(async () => { home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gwconc-')); process.exitCode = 0; });
afterEach(async () => { process.exitCode = 0; await fs.chmod(dir(), 0o700).catch(() => {}); await fs.rm(home, { recursive: true, force: true }); });

describe('two writers', () => {
  it('two concurrent installs on a missing file: one creates, the other re-merges; full template, no leftovers', async () => {
    const [a, b] = await Promise.all([ensureGatewayDecisionFile({ homeDir: home }), ensureGatewayDecisionFile({ homeDir: home })]);
    expect([a.reason, b.reason].filter(Boolean)).toEqual([]);
    expect(await read()).toMatchObject({ UKIT_EMBEDDING_MODEL: 'unic-embedding', UKIT_EMBEDDING_DIMENSION: 1024 });
    expect(await leftovers()).toEqual([]);
  });

  it('two concurrent migrations of the legacy key keep the value exactly once', async () => {
    await seed({ UKIT_DECISION_API_KEY: KEY, UKIT_ENBEDDING_MODEL: 'legacy-m', custom: { a: 1 } });
    await Promise.all([ensureGatewayDecisionFile({ homeDir: home }), ensureGatewayDecisionFile({ homeDir: home })]);
    const j = await read();
    expect(j).toMatchObject({ UKIT_DECISION_API_KEY: KEY, UKIT_EMBEDDING_MODEL: 'legacy-m', custom: { a: 1 } });
    expect(j).not.toHaveProperty('UKIT_ENBEDDING_MODEL');
    expect(await leftovers()).toEqual([]);
  });

  it('install waiting on a held lock writes only after release (barrier, no sleep) and keeps the holder\'s change', async () => {
    await seed({ UKIT_DECISION_API_KEY: 'old' });
    const release = await acquireGatewayLock(file());
    const pending = ensureGatewayDecisionFile({ homeDir: home });
    // The holder's write, atomic (tmp + rename) like every UKit writer, so a concurrent reader never sees a torn file.
    await fs.writeFile(`${file()}.holder`, JSON.stringify({ UKIT_DECISION_API_KEY: KEY })); await fs.rename(`${file()}.holder`, file());
    await release();
    expect((await pending).changed).toBe(true);
    expect(await read()).toMatchObject({ UKIT_DECISION_API_KEY: KEY, UKIT_EMBEDDING_DIMENSION: 1024 });
  });

  it('--key while a live writer holds the lock past the wait: nothing written, exit 1, file intact', async () => {
    await seed({ UKIT_DECISION_API_KEY: 'old' });
    await fs.writeFile(`${file()}.lock`, JSON.stringify({ pid: process.pid, token: 'live', at: Date.now() }));
    const gate = deferred();
    const run = quiet(() => runDecision({ projectRoot: home, argv: ['--key', KEY], homeDir: home }));
    // live holder (this pid, fresh mtime): the CLI waits ~2 s then gives up
    await run; gate.resolve();
    expect(process.exitCode).toBe(1);
    expect(await read()).toEqual({ UKIT_DECISION_API_KEY: 'old' });
  }, 10000);

  it('a live holder whose lock is older than the stale age is never taken over (no lost ownership)', async () => {
    await seed({ UKIT_DECISION_API_KEY: 'old' });
    const lock = `${file()}.lock`;
    await fs.writeFile(lock, JSON.stringify({ pid: process.pid, token: 'live-old', at: 1 }));
    const past = new Date(Date.now() - 120_000); await fs.utimes(lock, past, past);
    expect(await acquireGatewayLock(file(), { waitMs: 50 })).toBeNull();
    expect(JSON.parse(await fs.readFile(lock, 'utf8')).token).toBe('live-old');
    await fs.rm(lock);
  });

  it('an unreadable lock older than the stale age is taken over', async () => {
    await seed({ UKIT_DECISION_API_KEY: 'old' });
    const lock = `${file()}.lock`;
    await fs.writeFile(lock, '');
    const past = new Date(Date.now() - 120_000); await fs.utimes(lock, past, past);
    const release = await acquireGatewayLock(file(), { waitMs: 50 });
    expect(release).toBeTypeOf('function');
    await release();
  });

  it('a dead-pid lock is taken over; the write lands and the lock is released', async () => {
    await seed({ UKIT_DECISION_API_KEY: 'old' });
    await fs.writeFile(`${file()}.lock`, JSON.stringify({ pid: 2147483646, token: 'dead', at: 1 }));
    await quiet(() => runDecision({ projectRoot: home, argv: ['--key', KEY], homeDir: home }));
    expect((await read()).UKIT_DECISION_API_KEY).toBe(KEY);
    expect(await leftovers()).toEqual([]);
  });

  it('credential changed mid-migration by an external editor is kept (compare under the lock)', async () => {
    await seed({ UKIT_ENBEDDING_DIMENSION: 512, UKIT_DECISION_API_KEY: 'old' });
    await quiet(() => runDecision({ projectRoot: home, argv: ['--scheme', 'api-key'], homeDir: home, beforeWrite: () => seed({ UKIT_ENBEDDING_DIMENSION: 512, UKIT_DECISION_API_KEY: KEY }) }));
    expect(process.exitCode).toBe(1);
    expect(await read()).toEqual({ UKIT_ENBEDDING_DIMENSION: 512, UKIT_DECISION_API_KEY: KEY });
    expect(await leftovers()).toEqual([]);
  });
});

describe('crash and filesystem faults', () => {
  it('crash before commit (writer throws after taking the lock): file untouched, lock released, no tmp', async () => {
    await seed({ UKIT_DECISION_API_KEY: KEY });
    const r = await ensureGatewayDecisionFile({ homeDir: home, beforeWrite: () => { throw new Error('killed'); } });
    expect(r.changed).toBe(false);
    expect(await read()).toEqual({ UKIT_DECISION_API_KEY: KEY });
    expect(await leftovers()).toEqual([]);
  });

  it('after commit: the result is the full file (rename is the commit point) and the owner bits are kept, group/other dropped', async () => {
    await seed({ UKIT_DECISION_API_KEY: KEY }, 0o640);
    await ensureGatewayDecisionFile({ homeDir: home });
    if (process.platform !== 'win32') expect((await fs.stat(file())).mode & 0o777).toBe(0o600);
    expect(await read()).toMatchObject({ UKIT_DECISION_API_KEY: KEY, UKIT_EMBEDDING_REVISION: '' });
  });

  it('a new file is created 0600', async () => {
    await ensureGatewayDecisionFile({ homeDir: home });
    if (process.platform !== 'win32') expect((await fs.stat(file())).mode & 0o777).toBe(0o600);
  });

  it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')('read-only directory: reports, file intact, no tmp leak, never throws', async () => {
    await seed({ UKIT_DECISION_API_KEY: KEY });
    await fs.chmod(dir(), 0o500);
    try {
      const r = await ensureGatewayDecisionFile({ homeDir: home });
      expect(r.changed).toBe(false);
      expect(JSON.stringify(r)).not.toContain(KEY);
    } finally { await fs.chmod(dir(), 0o700); }
    expect(await read()).toEqual({ UKIT_DECISION_API_KEY: KEY });
    expect(await leftovers()).toEqual([]);
  });

  it('invalid JSON is never rewritten by install', async () => {
    await seed('{bad');
    expect(await ensureGatewayDecisionFile({ homeDir: home })).toEqual({ changed: false, reason: 'unreadable' });
    expect(await fs.readFile(file(), 'utf8')).toBe('{bad');
  });
});

describe('--scheme alone', () => {
  it('saves the scheme (was silently treated as --status)', async () => {
    await seed({ UKIT_DECISION_API_KEY: KEY, UKIT_DECISION_SCHEME: 'auth-token' });
    await quiet(() => runDecision({ projectRoot: home, argv: ['--scheme', 'api-key'], homeDir: home }));
    expect(await read()).toMatchObject({ UKIT_DECISION_API_KEY: KEY, UKIT_DECISION_SCHEME: 'api-key' });
  });
});

describe('--status field sources (R-569bb00e)', () => {
  const status = async (env) => {
    const prev = { ...process.env };
    for (const k of Object.keys(process.env)) if (/^UKIT_(INDEX_EMBED|DECISION|EMBEDDING)/.test(k)) delete process.env[k];
    Object.assign(process.env, env);
    const logs = []; const l = console.log; console.log = (x) => logs.push(x);
    const realFetch = globalThis.fetch; let fetched = 0; globalThis.fetch = async () => { fetched += 1; throw new Error('no'); };
    try { await runDecision({ projectRoot: home, argv: ['--status'], homeDir: home }); } finally { console.log = l; process.env = prev; globalThis.fetch = realFetch; }
    return { out: JSON.parse(logs.join('')), text: logs.join(''), fetched };
  };
  it('an invalid env dimension is reported as ignored, with the default value', async () => {
    await seed({ UKIT_DECISION_API_KEY: KEY });
    const { out, text, fetched } = await status({ UKIT_EMBEDDING_DIMENSION: 'abc' });
    expect(out.embedding).toMatchObject({ dimension: 1024, dimensionSource: 'default (invalid env value ignored)' });
    expect(text).not.toContain(KEY);
    expect(fetched).toBe(0);
  });
  it('an invalid file dimension is reported as ignored; a valid one names the file', async () => {
    await seed({ UKIT_DECISION_API_KEY: KEY, UKIT_EMBEDDING_DIMENSION: -3 });
    expect((await status({})).out.embedding.dimensionSource).toBe('default (invalid gatewayDecision.json value ignored)');
    await seed({ UKIT_DECISION_API_KEY: KEY, UKIT_EMBEDDING_DIMENSION: 512 });
    expect((await status({})).out.embedding).toMatchObject({ dimension: 512, dimensionSource: 'gatewayDecision.json' });
  });
  it('lane off (no key) still shows model and dimension, never a key', async () => {
    await seed({ UKIT_EMBEDDING_MODEL: 'alias-from-file' });
    const { out } = await status({});
    expect(out.embedding).toMatchObject({ model: 'alias-from-file', modelSource: 'gatewayDecision.json', endpointSource: 'off', keyConfigured: false });
  });
});
