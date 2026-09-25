import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import {
  buildRelatedTestLookups,
  clearRelatedTestArtifactCache,
  inferRelatedTestsFromArtifacts,
  loadRelatedTestArtifacts,
} from '../../src/index/relatedTests.js';
import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';

let tmpDir;
let indexDir;

async function writeArtifact(name, value) {
  const content = typeof value === 'string' ? value : JSON.stringify(value);
  await fs.writeFile(path.join(indexDir, name), content);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-related-robust-'));
  indexDir = path.join(tmpDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
});

afterEach(async () => {
  clearRelatedTestArtifactCache();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('relatedTests artifact robustness', () => {
  it('skips null analog rows inside an analogs entry (inferRelatedTestsFromArtifacts)', async () => {
    await writeArtifact('analogs.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        {
          filePath: 'src/core/nullGuard.js',
          analogs: [
            { filePath: 'src/core/twinGuard.js', score: 0.9, reason: 'similar guard' },
            null,
          ],
        },
      ],
    });
    await writeArtifact('relations.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/twinGuard.js', relations: { tests: ['tests/core/twinGuard.test.js'] } },
      ],
    });

    const { analogsMap, relationsMap } = await loadRelatedTestArtifacts({ rootDir: tmpDir });
    const suggestions = inferRelatedTestsFromArtifacts({
      candidateFiles: ['src/core/nullGuard.js'],
      analogsMap,
      relationsMap,
      limit: 5,
    });

    expect(suggestions.map((s) => s.filePath)).toContain('tests/core/twinGuard.test.js');
  });

  it('skips null item rows in analogs.json and relations.json lookups', async () => {
    await writeArtifact('analogs.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        null,
        { filePath: 'src/core/nullGuard.js', analogs: [{ filePath: 'src/core/twinGuard.js', score: 0.5 }] },
      ],
    });
    await writeArtifact('relations.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        null,
        { filePath: 'src/core/twinGuard.js', relations: { tests: ['tests/core/twinGuard.test.js'] } },
      ],
    });

    const { analogsMap, relationsMap } = await loadRelatedTestArtifacts({ rootDir: tmpDir });

    expect(analogsMap.has('src/core/nullGuard.js')).toBe(true);
    expect(analogsMap.has(undefined)).toBe(false);
    expect(relationsMap.has('src/core/twinGuard.js')).toBe(true);
    expect(relationsMap.has(undefined)).toBe(false);
  });

  it('normalizes non-array items to an empty lookup instead of throwing', async () => {
    await writeArtifact('analogs.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: 'corrupted' });
    await writeArtifact('relations.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: 42 });

    const { analogsMap, relationsMap } = await loadRelatedTestArtifacts({ rootDir: tmpDir });

    expect(analogsMap.size).toBe(0);
    expect(relationsMap.size).toBe(0);
  });

  it('buildRelatedTestLookups tolerates raw artifacts with null rows', () => {
    const { analogsMap, relationsMap } = buildRelatedTestLookups({
      analogsArtifact: { items: [null, { filePath: 'src/a.js', analogs: [] }] },
      relationsArtifact: { items: 'corrupted' },
    });

    expect(analogsMap.has('src/a.js')).toBe(true);
    expect(analogsMap.has(undefined)).toBe(false);
    expect(relationsMap.size).toBe(0);
  });
  it('coerces a non-array analogs field on a valid item row instead of throwing', async () => {
    await writeArtifact('analogs.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/corrupt.js', analogs: 'corrupted' },
        { filePath: 'src/core/ok.js', analogs: [{ filePath: 'src/core/twinGuard.js', score: 0.5 }] },
      ],
    });
    await writeArtifact('relations.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/twinGuard.js', relations: { tests: ['tests/core/twinGuard.test.js'] } },
      ],
    });

    const { analogsMap, relationsMap } = await loadRelatedTestArtifacts({ rootDir: tmpDir });

    expect(analogsMap.get('src/core/corrupt.js')).toEqual([]);

    const suggestions = inferRelatedTestsFromArtifacts({
      candidateFiles: ['src/core/corrupt.js', 'src/core/ok.js'],
      analogsMap,
      relationsMap,
      limit: 5,
    });

    expect(suggestions.map((s) => s.filePath)).toContain('tests/core/twinGuard.test.js');
  });

  it('normalizes non-array relations fields so consumers never throw', async () => {
    await writeArtifact('analogs.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [] });
    await writeArtifact('relations.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/corrupt.js', relations: { tests: 42, siblings: 'corrupted' } },
        { filePath: 'src/core/ok.js', relations: { tests: ['tests/core/ok.test.js'] } },
      ],
    });

    const { analogsMap, relationsMap } = await loadRelatedTestArtifacts({ rootDir: tmpDir });

    const suggestions = inferRelatedTestsFromArtifacts({
      candidateFiles: ['src/core/corrupt.js', 'src/core/ok.js'],
      analogsMap,
      relationsMap,
      limit: 5,
    });

    expect(suggestions.map((s) => s.filePath)).toEqual(['tests/core/ok.test.js']);
  });

  it('inferRelatedTestsFromArtifacts tolerates a foreign analogsMap with non-array values', () => {
    const suggestions = inferRelatedTestsFromArtifacts({
      candidateFiles: ['src/a.js'],
      analogsMap: new Map([['src/a.js', 'corrupted']]),
      relationsMap: new Map([['src/a.js', { tests: ['tests/a.test.js'] }]]),
      limit: 5,
    });

    expect(suggestions.map((s) => s.filePath)).toEqual(['tests/a.test.js']);
  });
});
