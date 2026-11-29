// Per-repo opt-in for the automatic background embed, content filter, and no-store query.
// No network: fetch is stubbed / spawn is injected; HOME is a tmp dir.
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { scanText } from '../../src/core/sensitiveValueScanner.js';
import {
  buildSemanticVectors, semanticCandidates, spawnBackgroundEmbed, descriptorHasSecret, embedSourceLabel, embedConfig, embedOptedIn,
} from '../../src/index/semanticLane.js';
import { descriptorHasSecret as tplHasSecret } from '../../template_project/.claude/ukit/index/lib/semantic-lane.mjs';

let root;
const baseEnv = () => ({ HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:9/v1', UKIT_INDEX_EMBED_MODEL: 'm' });
const spawnStub = () => vi.fn(() => ({ pid: 1234, on() {}, unref() {} }));
const write = async (rel, text) => { await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true }); await fs.writeFile(path.join(root, rel), text); };

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-semopt-'));
  await write('package.json', '{"name":"semopt","version":"1.0.0"}\n');
  await write('.claude/ukit/index/embed-index.mjs', '// stub\n');
  await write('src/store.js', '// Keeps the vault.\nexport function openVault(n) { return n; }\n');
});
afterEach(async () => { vi.unstubAllGlobals(); await fs.rm(root, { recursive: true, force: true }); });

describe('spawnBackgroundEmbed opt-in', () => {
  it('endpoint without opt-in: not started, spawn not called, no fetch', () => {
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy);
    const spawnImpl = spawnStub();
    expect(spawnBackgroundEmbed({ rootDir: root, env: baseEnv(), spawnImpl })).toMatchObject({ started: false, reason: 'not-opted-in' });
    expect(spawnImpl).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('no endpoint resolves: reason off even with AUTO=1', () => {
    const spawnImpl = spawnStub();
    const env = { HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_AUTO: '1' };
    expect(spawnBackgroundEmbed({ rootDir: root, env, spawnImpl })).toMatchObject({ started: false, reason: 'off' });
    expect(spawnImpl).not.toHaveBeenCalled();
  });

  it('UKIT_INDEX_EMBED_AUTO=1 starts the script with --background', () => {
    const spawnImpl = spawnStub();
    const r = spawnBackgroundEmbed({ rootDir: root, env: { ...baseEnv(), UKIT_INDEX_EMBED_AUTO: '1' }, spawnImpl });
    expect(r).toMatchObject({ started: true, pid: 1234 });
    expect(spawnImpl.mock.calls[0][1]).toEqual(expect.arrayContaining(['--background']));
  });

  it('index.semanticEmbed === true in the project config starts; a truthy non-true value does not', async () => {
    const spawnImpl = spawnStub();
    await write('.ukit/storage/config.json', JSON.stringify({ index: { semanticEmbed: 'yes' } }));
    expect(spawnBackgroundEmbed({ rootDir: root, env: baseEnv(), spawnImpl }).started).toBe(false);
    await write('.ukit/storage/config.json', JSON.stringify({ index: { semanticEmbed: true } }));
    expect(spawnBackgroundEmbed({ rootDir: root, env: baseEnv(), spawnImpl }).started).toBe(true);
  });

  it('a manifest with optIn:true starts; a legacy store without the marker does not', async () => {
    const spawnImpl = spawnStub();
    await write('.cache/index/semantic.json', JSON.stringify({ v: 1, model: 'm', dims: 1, order: [] }));
    expect(spawnBackgroundEmbed({ rootDir: root, env: baseEnv(), spawnImpl })).toMatchObject({ started: false, reason: 'not-opted-in' });
    await write('.cache/index/semantic.json', JSON.stringify({ v: 2, model: 'm', dims: 1, order: [] }));
    expect(spawnBackgroundEmbed({ rootDir: root, env: baseEnv(), spawnImpl }).started).toBe(false);
    await write('.cache/index/semantic.json', JSON.stringify({ v: 2, optIn: true, model: 'm', dims: 1, order: [] }));
    expect(spawnBackgroundEmbed({ rootDir: root, env: baseEnv(), spawnImpl }).started).toBe(true);
  });

  it('UKIT_INDEX_EMBED_AUTO=0 wins over every opt-in', async () => {
    const spawnImpl = spawnStub();
    await write('.ukit/storage/config.json', JSON.stringify({ index: { semanticEmbed: true } }));
    await write('.cache/index/semantic.json', JSON.stringify({ v: 2, optIn: true, model: 'm', dims: 1, order: [] }));
    expect(spawnBackgroundEmbed({ rootDir: root, env: { ...baseEnv(), UKIT_INDEX_EMBED_AUTO: '0' }, spawnImpl })).toMatchObject({ started: false, reason: 'auto-off' });
    expect(spawnImpl).not.toHaveBeenCalled();
  });

  it('source label names the real source and host only, never the key or path', () => {
    const gw = { HOME: root, USERPROFILE: root, UKIT_DECISION_API_KEY: 'not-a-real-key', UKIT_DECISION_BASE_URL: 'https://gw.example/v1' };
    const label = embedSourceLabel(embedConfig(gw));
    expect(label).toBe('decision-gateway (gw.example)');
    expect(label).not.toMatch(/not-a-real|UKIT_INDEX_EMBED_URL/);
    expect(embedSourceLabel(embedConfig(baseEnv()))).toBe('env URL (127.0.0.1:9)');
    const r = spawnBackgroundEmbed({ rootDir: root, env: { ...gw, UKIT_INDEX_EMBED_AUTO: '1' }, spawnImpl: spawnStub() });
    expect(r.source).toBe('decision-gateway (gw.example)');
  });
});

describe('content filter', () => {
  const awsKey = `AKIA${'ABCDEFGHIJKLMNOP'}`;
  const skToken = `sk-${'a1B2c3D4e5F6g7H8i9J0k1'}`;
  const pemMarker = `-----BEGIN RSA ${'PRIVATE'} KEY-----`;

  it('the inlined patterns agree with scanText().hasSecret (src and template mirror)', () => {
    const samples = [awsKey, skToken, `ghp_${'a'.repeat(36)}`, `xoxb-${'1234567890'}-abc`, 'password = "abcdefghijklmnop1234"',
      pemMarker, 'plain description of a file', 'src/config.js\nloadConfig', 'AKIAshort'];
    for (const t of samples) {
      expect(descriptorHasSecret(t)).toBe(scanText(t).hasSecret);
      expect(tplHasSecret(t)).toBe(scanText(t).hasSecret);
    }
  });

  it('a normally named file whose descriptor holds a secret is never sent', async () => {
    await write('src/config.js', `// aws key ${awsKey}\nexport const cfg = 1;\n`);
    await write('src/tokens.js', `// token ${skToken}\nexport const t = 1;\n`);
    await buildCodeIndex({ rootDir: root });
    const bodies = [];
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      const { input } = JSON.parse(init.body); bodies.push(...input);
      return { ok: true, json: async () => ({ data: input.map((_, index) => ({ index, embedding: [1, 0, 0, 0] })) }) };
    }));
    const r = await buildSemanticVectors({ rootDir: root, env: baseEnv(), optIn: true });
    const sent = bodies.join('\n');
    expect(sent).toContain('src/store.js');
    expect(sent).not.toContain(awsKey);
    expect(sent).not.toContain(skToken);
    expect(sent).not.toContain('src/config.js');
    const m = JSON.parse(await fs.readFile(path.join(root, '.cache/index/semantic.json'), 'utf8'));
    expect(m.order.map(([f]) => f)).not.toContain('src/config.js');
    expect(r.files).toBe(m.order.length);
  });
});

describe('query without a store', () => {
  it('makes no fetch call', async () => {
    await buildCodeIndex({ rootDir: root });
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy);
    expect(await semanticCandidates({ rootDir: root, query: 'where is the vault kept here', env: baseEnv() })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('query secret gate', () => {
  it('a query containing a secret never reaches fetch and returns null', async () => {
    await buildCodeIndex({ rootDir: root });
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy);
    const q = 'why does the token sk-ABCDEF0123456789ABCDEF0123456789 fail to log in here';
    expect(descriptorHasSecret(q)).toBe(true);
    expect(await semanticCandidates({ rootDir: root, query: q, env: baseEnv() })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('embedOptedIn', () => {
  it('AUTO=0 wins even over a config opt-in; AUTO=1 opts in', async () => {
    await write('.ukit/storage/config.json', JSON.stringify({ index: { semanticEmbed: true } }));
    expect(embedOptedIn(root, { UKIT_INDEX_EMBED_AUTO: '0' })).toBe(false);
    expect(embedOptedIn(root, {})).toBe(true);
    expect(embedOptedIn(root, { UKIT_INDEX_EMBED_AUTO: '1' })).toBe(true);
  });
});
