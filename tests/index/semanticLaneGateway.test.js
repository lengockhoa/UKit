// embedConfig endpoint resolution: explicit UKIT_INDEX_EMBED_URL, 'off', and fallback to the
// user's configured unic-decision gateway (env UKIT_DECISION_* or ~/.ukit/storage/gatewayDecision.json).
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { embedConfig as srcConfig } from '../../src/index/semanticLane.js';
import { embedConfig as tplConfig } from '../../template_project/.claude/ukit/index/lib/semantic-lane.mjs';

let home;
beforeEach(async () => { home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-semgw-')); });
afterEach(async () => { await fs.rm(home, { recursive: true, force: true }); });

const writeGateway = async (obj) => {
  await fs.mkdir(path.join(home, '.ukit', 'storage'), { recursive: true });
  await fs.writeFile(path.join(home, '.ukit', 'storage', 'gatewayDecision.json'), JSON.stringify(obj));
};

describe.each([['src', srcConfig], ['template', tplConfig]])('embedConfig (%s)', (_n, embedConfig) => {
  it('is off with nothing configured, and never borrows the shared ANTHROPIC token', () => {
    expect(embedConfig({ HOME: home })).toBeNull();
    expect(embedConfig({ HOME: home, ANTHROPIC_AUTH_TOKEN: 't', ANTHROPIC_BASE_URL: 'https://x' })).toBeNull();
  });

  it('uses gatewayDecision.json (URL + key + scheme) with the unic-embedding model', async () => {
    await writeGateway({ UKIT_DECISION_BASE_URL: 'https://gw.example/v1/', UKIT_DECISION_API_KEY: 'dk', UKIT_DECISION_SCHEME: 'api-key' });
    expect(embedConfig({ HOME: home })).toEqual({ url: 'https://gw.example/v1', key: 'dk', scheme: 'api-key', source: 'decision-gateway', model: 'unic-embedding', dims: 1024 });
  });

  it('appends /v1 to a bare host and ignores a file without a key', async () => {
    await writeGateway({ UKIT_DECISION_BASE_URL: 'https://gw.example', UKIT_DECISION_API_KEY: 'dk' });
    expect(embedConfig({ HOME: home }).url).toBe('https://gw.example/v1');
    await writeGateway({ UKIT_DECISION_BASE_URL: 'https://gw.example/v1', UKIT_DECISION_API_KEY: '' });
    expect(embedConfig({ HOME: home })).toBeNull();
  });

  it('env UKIT_DECISION_* outranks the file; UKIT_INDEX_EMBED_URL outranks both; "off" disables', async () => {
    await writeGateway({ UKIT_DECISION_BASE_URL: 'https://file/v1', UKIT_DECISION_API_KEY: 'fk' });
    const viaEnv = embedConfig({ HOME: home, UKIT_DECISION_BASE_URL: 'https://env/v1', UKIT_DECISION_API_KEY: 'ek' });
    expect(viaEnv).toMatchObject({ url: 'https://env/v1', key: 'ek', scheme: 'auth-token' });
    expect(embedConfig({ HOME: home, UKIT_INDEX_EMBED_URL: 'https://own/v1/embeddings' })).toMatchObject({ url: 'https://own/v1', source: 'env' });
    expect(embedConfig({ HOME: home, UKIT_INDEX_EMBED_URL: 'off' })).toBeNull();
  });

  it('empty base URL uses the default UNIC endpoint; model/dimension come from the file (numeric or string, legacy ENBEDDING spelling)', async () => {
    await writeGateway({ UKIT_DECISION_BASE_URL: '', UKIT_DECISION_API_KEY: 'dk', UKIT_EMBEDDING_MODEL: 'm2', UKIT_EMBEDDING_DIMENSION: 768 });
    expect(embedConfig({ HOME: home })).toMatchObject({ url: 'https://openai.unicjsc.com/v1', model: 'm2', dims: 768 });
    await writeGateway({ UKIT_DECISION_API_KEY: 'dk', UKIT_ENBEDDING_MODEL: 'm3', UKIT_ENBEDDING_DIMENSION: '512' });
    expect(embedConfig({ HOME: home })).toMatchObject({ model: 'm3', dims: 512 });
    await writeGateway({ UKIT_DECISION_API_KEY: 'dk', UKIT_EMBEDDING_DIMENSION: 'abc' });
    expect(embedConfig({ HOME: home }).dims).toBe(1024);
  });

  it('a malformed gateway file is ignored (null, no throw)', async () => {
    await fs.mkdir(path.join(home, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(home, '.ukit', 'storage', 'gatewayDecision.json'), '{not json');
    expect(embedConfig({ HOME: home })).toBeNull();
  });
});
