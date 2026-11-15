import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { queryCodeIndex as queryFromSrc } from '../../src/index/queryIndex.js';

const coreUrl = pathToFileURL(path.resolve('template_project/.claude/ukit/index/lib/index-core.mjs')).href;
const { queryCodeIndex: queryFromCore } = await import(coreUrl);

// Opt-in RRF lane fusion in the index query: default OFF, gated to weak multi-token queries,
// emits one retriever-lanes.jsonl event (query as sha256) only when it actually re-ranks.

const QUERY = 'where do we normalise things before they ship out';
let root;

async function writeArtifact(name, payload) {
  const dir = path.join(root, '.cache', 'index');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }));
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-fusion-'));
  const paths = ['src/widget/payload.js', 'src/widget/dispatch.js', 'src/misc/normalize.js', 'src/other/thing.js'];
  await writeArtifact('files.json', { items: paths.map((filePath) => ({ filePath, ext: '.js', mtimeMs: 1, size: 10 })) });
  await writeArtifact('symbols.json', {
    items: [
      { filePath: 'src/misc/normalize.js', name: 'normalise', type: 'function', line: 1, exported: true },
      { filePath: 'src/widget/payload.js', name: 'widgetPayload', type: 'function', line: 1, exported: true },
      { filePath: 'src/widget/dispatch.js', name: 'dispatch', type: 'function', line: 1, exported: true },
    ],
  });
  for (const name of ['imports.json', 'hotspots.json', 'tests-map.json']) await writeArtifact(name, { items: [] });
});

afterEach(async () => {
  delete process.env.UKIT_INDEX_FUSION;
  await fs.rm(root, { recursive: true, force: true });
});

const lanesFile = () => path.join(root, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');

describe.each([['src', queryFromSrc], ['index-core', queryFromCore]])('fusion flag (%s)', (_name, query) => {
  it('is off by default: identical results and no telemetry', async () => {
    const a = await query({ rootDir: root, query: QUERY, limit: 5 });
    process.env.UKIT_INDEX_FUSION = '0';
    const b = await query({ rootDir: root, query: `${QUERY} `, limit: 5 });
    expect(b.map((r) => r.filePath)).toEqual(a.map((r) => r.filePath));
    await expect(fs.access(lanesFile())).rejects.toThrow();
  });

  it('never runs on the contentLane:false (hook/resolveContext) path', async () => {
    process.env.UKIT_INDEX_FUSION = '1';
    await query({ rootDir: root, query: QUERY, limit: 5, contentLane: false });
    await expect(fs.access(lanesFile())).rejects.toThrow();
  });

  it('does not touch short or confident queries even when enabled', async () => {
    process.env.UKIT_INDEX_FUSION = '1';
    await query({ rootDir: root, query: 'widgetPayload', limit: 5 });
    await expect(fs.access(lanesFile())).rejects.toThrow();
  });

  it('when enabled via env, a weak natural query emits one rrf lane event with a hashed query', async () => {
    process.env.UKIT_INDEX_FUSION = '1';
    const results = await query({ rootDir: root, query: QUERY, limit: 5 });
    expect(results.length).toBeGreaterThan(0);
    const lines = (await fs.readFile(lanesFile(), 'utf8')).trim().split('\n');
    expect(lines).toHaveLength(1);
    const event = JSON.parse(lines[0]);
    expect(event.query).toBe(createHash('sha256').update(QUERY).digest('hex'));
    expect(event.merge).toBe('rrf');
    expect(event.mode).toBe('index-query');
    expect(event.lanes.index.hits).toBeGreaterThan(0);
    expect(event.lanes.vector.weightUsed).toBe(1);
    expect(event.mergedPaths[0]).toBe(results[0].filePath);
  });

  it('config.json index.fusion=true enables it', async () => {
    await fs.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ index: { fusion: true } }));
    await query({ rootDir: root, query: `${QUERY} now`, limit: 5 });
    await expect(fs.access(lanesFile())).resolves.toBeUndefined();
  });
});

describe('index.fusion config convention', () => {
  it('defaults to false, validates as boolean, and ships the same key in the template config', async () => {
    const { buildDefaultRuntimeConfig, validateRuntimeConfig } = await import('../../src/core/runtimeConfig.js');
    const config = buildDefaultRuntimeConfig();
    expect(config.index).toEqual({ fusion: false });
    expect(validateRuntimeConfig(config).valid).toBe(true);
    expect(validateRuntimeConfig({ ...config, index: { fusion: 'yes' } }).errors).toContain('index.fusion must be boolean.');
    expect(validateRuntimeConfig({ ...config, index: 'on' }).errors).toContain('index must be an object.');
    const template = JSON.parse(await fs.readFile(path.resolve('template_project/ukit/storage/config.json'), 'utf8'));
    expect(template.index).toEqual({ fusion: false });
  });
});

describe('fusion parity', () => {
  it('src and index-core re-rank identically when enabled', async () => {
    process.env.UKIT_INDEX_FUSION = '1';
    const a = await queryFromSrc({ rootDir: root, query: QUERY, limit: 5 });
    const b = await queryFromCore({ rootDir: root, query: QUERY, limit: 5 });
    expect(b.map((r) => r.filePath)).toEqual(a.map((r) => r.filePath));
  });
});
