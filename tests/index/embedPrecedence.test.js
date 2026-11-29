// Precedence matrix for the embedding lane (embedConfig) and the decision lane resolvers.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { embedConfig, embedConfigState } from '../../src/index/semanticLane.js';
import { resolveDecisionBaseUrl, resolveDecisionApiKey } from '../../src/core/gatewayProbe.js';

let home;
const storage = () => path.join(home, '.ukit', 'storage');
const writeFile = (name, obj) => { fs.mkdirSync(storage(), { recursive: true }); fs.writeFileSync(path.join(storage(), name), JSON.stringify(obj)); };
const env = (extra = {}) => ({ HOME: home, ...extra });
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-embprec-')); });
afterEach(() => { fs.rmSync(home, { recursive: true, force: true }); });

describe('embedConfig endpoint + key', () => {
  it('UKIT_INDEX_EMBED_URL overrides and normalises; off disables', () => {
    const c = embedConfig(env({ UKIT_INDEX_EMBED_URL: 'https://e.test/v1/embeddings/', UKIT_INDEX_EMBED_KEY: 'k' }));
    expect(c).toMatchObject({ url: 'https://e.test/v1', key: 'k', source: 'env', scheme: 'auth-token' });
    for (const off of ['off', 'OFF', '0', 'false', 'none']) {
      expect(embedConfig(env({ UKIT_INDEX_EMBED_URL: off, UKIT_DECISION_API_KEY: 'k' }))).toBeNull();
    }
  });
  it('no key -> null (shared token never used)', () => {
    expect(embedConfig(env({ ANTHROPIC_AUTH_TOKEN: 'shared' }))).toBeNull();
    writeFile('gatewayDecision.json', { UKIT_DECISION_API_KEY: '' });
    expect(embedConfig(env())).toBeNull();
  });
  it('key env beats file; file key works alone', () => {
    writeFile('gatewayDecision.json', { UKIT_DECISION_API_KEY: 'filekey' });
    expect(embedConfig(env()).key).toBe('filekey');
    expect(embedConfig(env({ UKIT_DECISION_API_KEY: 'envkey' })).key).toBe('envkey');
    expect(embedConfig(env()).source).toBe('decision-gateway');
  });
  it('scheme pairs with the key source', () => {
    writeFile('gatewayDecision.json', { UKIT_DECISION_API_KEY: 'filekey', UKIT_DECISION_SCHEME: 'api-key' });
    expect(embedConfig(env()).scheme).toBe('api-key');
    // env key: file scheme must not apply
    expect(embedConfig(env({ UKIT_DECISION_API_KEY: 'envkey' })).scheme).toBe('auth-token');
    expect(embedConfig(env({ UKIT_DECISION_API_KEY: 'envkey', UKIT_DECISION_SCHEME: 'api-key' })).scheme).toBe('api-key');
    // file key + env scheme: env scheme wins
    expect(embedConfig(env({ UKIT_DECISION_SCHEME: 'auth-token' })).scheme).toBe('auth-token');
  });
  it('base url: env > file > default, with /v1 normalisation', () => {
    expect(embedConfig(env({ UKIT_DECISION_API_KEY: 'k' })).url).toBe('https://openai.unicjsc.com/v1');
    writeFile('gatewayDecision.json', { UKIT_DECISION_API_KEY: 'k', UKIT_DECISION_BASE_URL: 'https://file.test' });
    expect(embedConfig(env()).url).toBe('https://file.test/v1');
    expect(embedConfig(env({ UKIT_DECISION_BASE_URL: 'https://env.test/v2/', UKIT_DECISION_API_KEY: 'envkey' })).url).toBe('https://env.test/v2');
    // cross-source pairing: an env base URL never receives the file's key
    expect(embedConfig(env({ UKIT_DECISION_BASE_URL: 'https://env.test/v2/' }))).toBeNull();
    writeFile('gatewayDecision.json', { UKIT_DECISION_API_KEY: 'k', UKIT_DECISION_BASE_URL: 'https://file.test/v1/embeddings' });
    expect(embedConfig(env()).url).toBe('https://file.test/v1');
  });
});

describe('embedConfig model + dimension', () => {
  const withKey = (file = {}) => writeFile('gatewayDecision.json', { UKIT_DECISION_API_KEY: 'k', ...file });
  it('model: INDEX_EMBED_MODEL > EMBEDDING_MODEL env > file > ENBEDDING file > default', () => {
    withKey();
    expect(embedConfig(env()).model).toBe('unic-embedding');
    withKey({ UKIT_ENBEDDING_MODEL: 'typo' });
    expect(embedConfig(env()).model).toBe('typo');
    withKey({ UKIT_ENBEDDING_MODEL: 'typo', UKIT_EMBEDDING_MODEL: 'file' });
    expect(embedConfig(env()).model).toBe('file');
    expect(embedConfig(env({ UKIT_EMBEDDING_MODEL: 'envm' })).model).toBe('envm');
    expect(embedConfig(env({ UKIT_EMBEDDING_MODEL: 'envm', UKIT_INDEX_EMBED_MODEL: 'idx' })).model).toBe('idx');
  });
  it('dims: env > file > 1024; invalid values fall back', () => {
    withKey();
    expect(embedConfig(env()).dims).toBe(1024);
    withKey({ UKIT_EMBEDDING_DIMENSION: 768 });
    expect(embedConfig(env()).dims).toBe(768);
    expect(embedConfig(env({ UKIT_EMBEDDING_DIMENSION: '256' })).dims).toBe(256);
    expect(embedConfig(env({ UKIT_EMBEDDING_DIMENSION: '' })).dims).toBe(768); // empty env -> file
    for (const bad of ['abc', '-5', '0']) {
      expect(embedConfig(env({ UKIT_EMBEDDING_DIMENSION: bad })).dims).toBe(1024); // invalid env falls to default, not the file
    }
    withKey({ UKIT_EMBEDDING_DIMENSION: 'nope' });
    expect(embedConfig(env()).dims).toBe(1024);
  });
});

describe('decision resolvers (homeDir param)', () => {
  it('base url sources: env / gatewayDecision-json / ukit-config-json / default', () => {
    expect(resolveDecisionBaseUrl({ homeDir: home, env: {} })).toEqual({ baseUrl: 'https://openai.unicjsc.com', source: 'default' });
    writeFile('config.json', { decisionGateway: { UKIT_DECISION_BASE_URL: 'https://cfg.test' } });
    expect(resolveDecisionBaseUrl({ homeDir: home, env: {} })).toEqual({ baseUrl: 'https://cfg.test', source: 'ukit-config-json' });
    writeFile('gatewayDecision.json', { UKIT_DECISION_BASE_URL: 'https://gw.test' });
    expect(resolveDecisionBaseUrl({ homeDir: home, env: {} })).toEqual({ baseUrl: 'https://gw.test', source: 'gatewayDecision-json' });
    expect(resolveDecisionBaseUrl({ homeDir: home, env: { UKIT_DECISION_BASE_URL: 'https://env.test' } })).toEqual({ baseUrl: 'https://env.test', source: 'env' });
  });
  it('empty gatewayDecision.json base falls through to config.json field-by-field', () => {
    writeFile('config.json', { decisionGateway: { UKIT_DECISION_BASE_URL: 'https://cfg.test' } });
    writeFile('gatewayDecision.json', { UKIT_DECISION_BASE_URL: '' });
    expect(resolveDecisionBaseUrl({ homeDir: home, env: {} }).baseUrl).toBe('https://cfg.test');
  });
  it('api key sources: env / gatewayDecision-json / ukit-config-json', () => {
    const r = (e = {}) => resolveDecisionApiKey({ projectRoot: home, homeDir: home, env: e });
    writeFile('config.json', { decisionGateway: { UKIT_DECISION_API_KEY: 'cfgk' } });
    expect(r()).toMatchObject({ value: 'cfgk', source: 'ukit-config-json' });
    writeFile('gatewayDecision.json', { UKIT_DECISION_API_KEY: 'gwk', UKIT_DECISION_SCHEME: 'api-key' });
    expect(r()).toMatchObject({ value: 'gwk', source: 'gatewayDecision-json', scheme: 'api-key' });
    expect(r({ UKIT_DECISION_API_KEY: 'envk' })).toMatchObject({ value: 'envk', source: 'env', scheme: 'auth-token' });
  });
});

describe('embedConfig credential pairing (key and URL from the same source)', () => {
  const FILE = { UKIT_DECISION_API_KEY: 'filekey', UKIT_DECISION_BASE_URL: 'https://file.test', UKIT_DECISION_SCHEME: 'api-key' };
  it('env URL without env key -> off even when the file has a key', () => {
    writeFile('gatewayDecision.json', FILE);
    const e = env({ UKIT_DECISION_BASE_URL: 'https://env.test' });
    expect(embedConfig(e)).toBeNull();
    expect(embedConfigState(e)).toMatchObject({ state: 'unpaired', reason: 'env URL needs env key' });
  });
  it('env key with a file URL -> off (key never sent to the file host)', () => {
    writeFile('gatewayDecision.json', FILE);
    const e = env({ UKIT_DECISION_API_KEY: 'envkey' });
    expect(embedConfig(e)).toBeNull();
    const st = embedConfigState(e);
    expect(st).toMatchObject({ state: 'unpaired', reason: 'env key needs env URL' });
    expect(JSON.stringify(st)).not.toContain('envkey');
  });
  it('env+env and file+file pair; the default URL matches either source', () => {
    expect(embedConfig(env({ UKIT_DECISION_API_KEY: 'k', UKIT_DECISION_BASE_URL: 'https://env.test' }))).toMatchObject({ url: 'https://env.test/v1', key: 'k' });
    writeFile('gatewayDecision.json', FILE);
    expect(embedConfig(env())).toMatchObject({ url: 'https://file.test/v1', key: 'filekey', scheme: 'api-key' });
    writeFile('gatewayDecision.json', { UKIT_DECISION_API_KEY: 'filekey' });
    expect(embedConfig(env({ UKIT_DECISION_API_KEY: 'envkey' })).url).toMatch(/unicjsc/);
    expect(embedConfig(env()).url).toMatch(/unicjsc/);
  });
  it('scheme follows the key source across hosts', () => {
    writeFile('gatewayDecision.json', FILE);
    expect(embedConfig(env({ UKIT_DECISION_API_KEY: 'e', UKIT_DECISION_BASE_URL: 'https://env.test' })).scheme).toBe('auth-token');
    expect(embedConfig(env({ UKIT_DECISION_API_KEY: 'e', UKIT_DECISION_BASE_URL: 'https://env.test', UKIT_DECISION_SCHEME: 'api-key' })).scheme).toBe('api-key');
    expect(embedConfig(env()).scheme).toBe('api-key');
  });
  it('state is off with no key and ok when paired', () => {
    expect(embedConfigState(env()).state).toBe('off');
    expect(embedConfigState(env({ UKIT_DECISION_API_KEY: 'k' })).state).toBe('ok');
  });
});
