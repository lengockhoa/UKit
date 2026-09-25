import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { clearIndexArtifactCache, queryCodeIndex } from '../../src/index/queryIndex.js';
import { clearRelatedTestArtifactCache, loadRelatedTestArtifacts } from '../../src/index/relatedTests.js';
import { triageBug } from '../../src/bug/triageBug.js';
import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';

let tmpDir;
let indexDir;

async function writeArtifact(name, value) {
  const content = typeof value === 'string' ? value : JSON.stringify(value);
  await fs.writeFile(path.join(indexDir, name), content);
}

async function seedWellFormedIndex() {
  await writeArtifact('files.json', {
    schemaVersion: INDEX_SCHEMA_VERSION,
    items: [
      { filePath: 'src/core/nullGuard.js' },
      { filePath: 'src/core/quokkaHandler.js' },
    ],
  });
  await writeArtifact('symbols.json', {
    schemaVersion: INDEX_SCHEMA_VERSION,
    items: [
      { filePath: 'src/core/nullGuard.js', name: 'nullGuard', type: 'callable', line: 3, signature: 'function nullGuard(value)' },
    ],
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-query-robust-'));
  indexDir = path.join(tmpDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
});

afterEach(async () => {
  clearIndexArtifactCache();
  clearRelatedTestArtifactCache();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('queryCodeIndex artifact robustness', () => {
  it('returns ranked results for well-formed artifacts', async () => {
    await seedWellFormedIndex();

    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].filePath).toBe('src/core/nullGuard.js');
  });

  it('skips null rows in files.json instead of crashing the hot loop', async () => {
    await writeArtifact('files.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/nullGuard.js' },
        null,
        { filePath: 'src/core/quokkaHandler.js' },
      ],
    });
    await writeArtifact('symbols.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        null,
        { filePath: 'src/core/nullGuard.js', name: 'nullGuard', type: 'callable', line: 3, signature: 'function nullGuard(value)' },
      ],
    });

    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].filePath).toBe('src/core/nullGuard.js');
  });

  it('survives non-array items in analogs/relations artifacts during triage', async () => {
    await seedWellFormedIndex();
    await writeArtifact('analogs.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: 'corrupted' });
    await writeArtifact('relations.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: 'corrupted' });

    const related = await loadRelatedTestArtifacts({ rootDir: tmpDir });
    expect(related.analogsMap.size).toBe(0);
    expect(related.relationsMap.size).toBe(0);

    const report = await triageBug({ rootDir: tmpDir, signature: 'nullGuard returns undefined' });
    expect(report).toBeTruthy();
    expect(Array.isArray(report.suspectFiles)).toBe(true);
  });

  it('recovers after a failed artifact load once the file is fixed', async () => {
    await writeArtifact('files.json', '{ this is not valid json');
    await writeArtifact('symbols.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [] });

    const degraded = await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });
    expect(degraded).toEqual([]);

    await seedWellFormedIndex();
    clearIndexArtifactCache(tmpDir);

    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].filePath).toBe('src/core/nullGuard.js');
  });
});
