// ensureGatewayDecisionFile: install/update completes ~/.ukit/storage/gatewayDecision.json with every
// template key (embedding model + dimension included) without touching existing values.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ensureGatewayDecisionFile, runDecision, gatewayHooks } from '../../src/cli/commands/decision.js';

let home;
const file = () => path.join(home, '.ukit', 'storage', 'gatewayDecision.json');
const read = async () => JSON.parse(await fs.readFile(file(), 'utf8'));
beforeEach(async () => { home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gwensure-')); });
afterEach(async () => { gatewayHooks.beforeWrite = null; await fs.rm(home, { recursive: true, force: true }); });

describe('ensureGatewayDecisionFile', () => {
  it('creates the full template when the file is missing', async () => {
    const r = await ensureGatewayDecisionFile({ homeDir: home });
    expect(r.changed).toBe(true);
    expect(await read()).toMatchObject({ UKIT_DECISION_BASE_URL: '', UKIT_DECISION_API_KEY: '', UKIT_DECISION_SCHEME: 'auth-token', UKIT_EMBEDDING_MODEL: 'unic-embedding', UKIT_EMBEDDING_DIMENSION: 1024 });
  });

  it('adds only missing keys, keeps user values, and is idempotent', async () => {
    await fs.mkdir(path.dirname(file()), { recursive: true });
    await fs.writeFile(file(), JSON.stringify({ UKIT_DECISION_BASE_URL: 'https://gw/v1', UKIT_DECISION_API_KEY: 'k', UKIT_DECISION_SCHEME: 'api-key', extra: 1 }));
    const r = await ensureGatewayDecisionFile({ homeDir: home });
    expect(r.added).toEqual(expect.arrayContaining(['_help', 'UKIT_EMBEDDING_MODEL', 'UKIT_EMBEDDING_DIMENSION']));
    expect(await read()).toMatchObject({ UKIT_DECISION_BASE_URL: 'https://gw/v1', UKIT_DECISION_API_KEY: 'k', UKIT_DECISION_SCHEME: 'api-key', extra: 1, UKIT_EMBEDDING_DIMENSION: 1024 });
    expect((await ensureGatewayDecisionFile({ homeDir: home })).changed).toBe(false);
  });

  it('migrates the UKIT_ENBEDDING_* misspelling to the canonical key', async () => {
    await fs.mkdir(path.dirname(file()), { recursive: true });
    await fs.writeFile(file(), JSON.stringify({ UKIT_DECISION_API_KEY: 'k', UKIT_ENBEDDING_MODEL: 'm', UKIT_ENBEDDING_DIMENSION: 768 }));
    await ensureGatewayDecisionFile({ homeDir: home });
    const j = await read();
    expect(j).toMatchObject({ UKIT_EMBEDDING_MODEL: 'm', UKIT_EMBEDDING_DIMENSION: 768 });
    expect(j).not.toHaveProperty('UKIT_ENBEDDING_MODEL');
  });

  it('leaves a malformed file alone', async () => {
    await fs.mkdir(path.dirname(file()), { recursive: true });
    await fs.writeFile(file(), '{bad');
    expect((await ensureGatewayDecisionFile({ homeDir: home })).changed).toBe(false);
    expect(await fs.readFile(file(), 'utf8')).toBe('{bad');
  });

  const seed = async (content) => { await fs.mkdir(path.dirname(file()), { recursive: true }); await fs.writeFile(file(), content); };

  it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')('EACCES: unreadable file is untouched, reason unreadable, no content leaked', async () => {
    await seed('{"UKIT_DECISION_API_KEY":"sekret-value"}');
    await fs.chmod(file(), 0o000);
    try {
      const r = await ensureGatewayDecisionFile({ homeDir: home });
      expect(r).toEqual({ changed: false, reason: 'unreadable' });
      expect(JSON.stringify(r)).not.toContain('sekret');
    } finally { await fs.chmod(file(), 0o600); }
    expect(await fs.readFile(file(), 'utf8')).toBe('{"UKIT_DECISION_API_KEY":"sekret-value"}');
  });

  it('EISDIR: path is a directory -> unreadable, untouched', async () => {
    await fs.mkdir(file(), { recursive: true });
    expect(await ensureGatewayDecisionFile({ homeDir: home })).toEqual({ changed: false, reason: 'unreadable' });
    expect((await fs.stat(file())).isDirectory()).toBe(true);
  });

  it('corrupt JSON and non-object JSON stay untouched with reason unreadable', async () => {
    for (const raw of ['{bad', '[1,2]', '"str"', 'null']) {
      await seed(raw);
      expect(await ensureGatewayDecisionFile({ homeDir: home })).toEqual({ changed: false, reason: 'unreadable' });
      expect(await fs.readFile(file(), 'utf8')).toBe(raw);
    }
  });

  it('keeps unknown keys and empty decision key/url stay empty', async () => {
    await seed(JSON.stringify({ custom: { a: 1 }, UKIT_DECISION_API_KEY: '', UKIT_DECISION_BASE_URL: '' }));
    await ensureGatewayDecisionFile({ homeDir: home });
    expect(await read()).toMatchObject({ custom: { a: 1 }, UKIT_DECISION_API_KEY: '', UKIT_DECISION_BASE_URL: '' });
  });

  it('typo conflict: both non-empty and different keeps canonical and leaves the legacy key', async () => {
    await seed(JSON.stringify({ UKIT_EMBEDDING_MODEL: 'canon', UKIT_ENBEDDING_MODEL: 'typo' }));
    await ensureGatewayDecisionFile({ homeDir: home });
    expect(await read()).toMatchObject({ UKIT_EMBEDDING_MODEL: 'canon', UKIT_ENBEDDING_MODEL: 'typo' });
  });

  it('typo with equal canonical value is dropped; empty canonical takes the legacy value', async () => {
    await seed(JSON.stringify({ UKIT_EMBEDDING_MODEL: 'same', UKIT_ENBEDDING_MODEL: 'same', UKIT_EMBEDDING_DIMENSION: '', UKIT_ENBEDDING_DIMENSION: 512 }));
    await ensureGatewayDecisionFile({ homeDir: home });
    const j = await read();
    expect(j).not.toHaveProperty('UKIT_ENBEDDING_MODEL');
    expect(j).toMatchObject({ UKIT_EMBEDDING_MODEL: 'same', UKIT_EMBEDDING_DIMENSION: 512 });
  });

  it('adds UKIT_EMBEDDING_REVISION (empty) and documents it; reinstall is idempotent', async () => {
    const r1 = await ensureGatewayDecisionFile({ homeDir: home });
    expect(r1.changed).toBe(true);
    const j = await read();
    expect(j.UKIT_EMBEDDING_REVISION).toBe('');
    expect(j._help).toContain('UKIT_EMBEDDING_REVISION');
    const r2 = await ensureGatewayDecisionFile({ homeDir: home });
    expect(r2.changed).toBe(false);
    expect(await read()).toEqual(j);
  });

  it('a credential edited between read and write is not overwritten', async () => {
    await seed(JSON.stringify({ UKIT_DECISION_API_KEY: 'old' }));
    gatewayHooks.beforeWrite = () => fs.writeFile(file(), JSON.stringify({ UKIT_DECISION_API_KEY: 'user-new' }));
    expect(await ensureGatewayDecisionFile({ homeDir: home })).toEqual({ changed: false, reason: 'changed-concurrently' });
    expect(await read()).toEqual({ UKIT_DECISION_API_KEY: 'user-new' });
  });

  it('a file that appears after ENOENT is never overwritten', async () => {
    gatewayHooks.beforeWrite = () => seed(JSON.stringify({ UKIT_DECISION_API_KEY: 'appeared' }));
    expect(await ensureGatewayDecisionFile({ homeDir: home })).toEqual({ changed: false, reason: 'changed-concurrently' });
    expect(await read()).toEqual({ UKIT_DECISION_API_KEY: 'appeared' });
  });

  it('a file holding only the legacy key is migrated without losing the value', async () => {
    await seed(JSON.stringify({ UKIT_ENBEDDING_MODEL: 'legacy-m' }));
    await ensureGatewayDecisionFile({ homeDir: home });
    const j = await read();
    expect(j.UKIT_EMBEDDING_MODEL).toBe('legacy-m');
    expect(j).not.toHaveProperty('UKIT_ENBEDDING_MODEL');
  });

  describe('--set path', () => {
    const quiet = async (argv) => { const l = console.log; const e = console.error; console.log = () => {}; console.error = () => {}; try { await runDecision({ projectRoot: home, argv, homeDir: home }); } finally { console.log = l; console.error = e; } };
    it('writes key + migrates the legacy key', async () => {
      await seed(JSON.stringify({ UKIT_ENBEDDING_DIMENSION: 512 }));
      await quiet(['--key', 'abc']);
      expect(await read()).toMatchObject({ UKIT_DECISION_API_KEY: 'abc', UKIT_EMBEDDING_DIMENSION: 512 });
      expect(await read()).not.toHaveProperty('UKIT_ENBEDDING_DIMENSION');
    });
    it('concurrent edit between read and write is not overwritten; creation never replaces an appeared file', async () => {
      await seed(JSON.stringify({ UKIT_DECISION_API_KEY: 'old' }));
      gatewayHooks.beforeWrite = () => fs.writeFile(file(), JSON.stringify({ UKIT_DECISION_API_KEY: 'user-new' }));
      process.exitCode = 0;
      await quiet(['--key', 'mine']);
      expect(process.exitCode).toBe(1); process.exitCode = 0;
      expect(await read()).toEqual({ UKIT_DECISION_API_KEY: 'user-new' });
      await fs.rm(file());
      gatewayHooks.beforeWrite = () => seed(JSON.stringify({ UKIT_DECISION_API_KEY: 'appeared' }));
      await quiet(['--key', 'mine']);
      process.exitCode = 0;
      expect(await read()).toEqual({ UKIT_DECISION_API_KEY: 'appeared' });
    });
  });

  it('--status shows the unpaired embedding reason without the key', async () => {
    await seed(JSON.stringify({ UKIT_DECISION_API_KEY: 'filekey-secret' }));
    const prev = { ...process.env };
    process.env.UKIT_DECISION_BASE_URL = 'https://env.test'; delete process.env.UKIT_DECISION_API_KEY; delete process.env.UKIT_INDEX_EMBED_URL;
    const logs = []; const l = console.log; console.log = (x) => logs.push(x);
    try { await runDecision({ projectRoot: home, argv: ['--status'], homeDir: home }); } finally { console.log = l; process.env = prev; }
    const out = JSON.parse(logs.join(''));
    expect(out.embedding.endpointSource).toBe('unpaired: env URL needs env key');
    expect(logs.join('')).not.toContain('filekey-secret');
  });

  it('--status reports repo opt-in and store contract state without a provider call', async () => {
    await seed(JSON.stringify({ UKIT_DECISION_API_KEY: 'filekey-secret' }));
    const idx = path.join(home, '.cache', 'index');
    await fs.mkdir(idx, { recursive: true });
    await fs.writeFile(path.join(idx, 'semantic.json'), JSON.stringify({ model: 'unic-embedding', dims: 256, order: [['a.js']] }));
    const prev = { ...process.env };
    for (const k of ['UKIT_DECISION_BASE_URL', 'UKIT_DECISION_API_KEY', 'UKIT_INDEX_EMBED_URL', 'UKIT_INDEX_EMBED_AUTO']) delete process.env[k];
    const realFetch = globalThis.fetch; let fetched = 0; globalThis.fetch = async () => { fetched += 1; throw new Error('no'); };
    const logs = []; const l = console.log; console.log = (x) => logs.push(x);
    try { await runDecision({ projectRoot: home, argv: ['--status'], homeDir: home }); } finally { console.log = l; process.env = prev; globalThis.fetch = realFetch; }
    const out = JSON.parse(logs.join(''));
    expect(fetched).toBe(0);
    expect(out.embeddingRepo).toMatchObject({ optedIn: false, optInSource: 'not opted in', store: { version: 1, dims: 256, files: 1 } });
    expect(out.embeddingRepo.store.contract).toMatch(/^legacy-v1/);
    expect(logs.join('')).not.toContain('filekey-secret');
  });
});
