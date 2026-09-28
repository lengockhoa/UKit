import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { clearIndexArtifactCache, getFileOutline, queryAnalog, queryCodeIndex } from '../../src/index/queryIndex.js';
import { clearRelatedTestArtifactCache, loadRelatedTestArtifacts } from '../../src/index/relatedTests.js';
import { triageBug } from '../../src/bug/triageBug.js';
import { resolveContext } from '../../src/index/resolveContext.js';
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

  it('coerces a non-array analogs field in queryAnalog instead of throwing', async () => {
    await writeArtifact('analogs.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/corrupt.js', analogs: 42 },
        { filePath: 'src/core/strCorrupt.js', analogs: 'corrupted' },
        { filePath: 'src/core/ok.js', analogs: [{ filePath: 'src/core/twinGuard.js', score: 0.9 }] },
      ],
    });

    expect(await queryAnalog({ rootDir: tmpDir, filePath: 'src/core/corrupt.js' })).toEqual([]);
    expect(await queryAnalog({ rootDir: tmpDir, filePath: 'src/core/strCorrupt.js' })).toEqual([]);
    expect((await queryAnalog({ rootDir: tmpDir, filePath: 'src/core/ok.js' })).map((a) => a.filePath))
      .toEqual(['src/core/twinGuard.js']);
  });

  it('coerces a non-array relations.styles field in resolveContext', async () => {
    await writeArtifact('relations.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/corrupt.js', relations: { styles: 42, tests: ['tests/core/corrupt.test.js'] } },
        { filePath: 'src/core/strCorrupt.js', relations: { styles: 'corrupted' } },
      ],
    });

    const corrupt = await resolveContext({ rootDir: tmpDir, targetFile: 'src/core/corrupt.js', intent: 'fix typo' });
    expect(corrupt.styleFiles).toEqual([]);
    expect(corrupt.relatedTests).toEqual(['tests/core/corrupt.test.js']);

    const strCorrupt = await resolveContext({ rootDir: tmpDir, targetFile: 'src/core/strCorrupt.js', intent: 'fix typo' });
    expect(strCorrupt.styleFiles).toEqual([]);
  });

  it('skips files.json entries with non-string filePath instead of throwing', async () => {
    await writeArtifact('files.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: null },
        { filePath: 42 },
        { filePath: 'src/core/nullGuard.js' },
      ],
    });
    await writeArtifact('symbols.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/nullGuard.js', name: 'nullGuard', type: 'callable', line: 3, signature: 'function nullGuard(value)' },
      ],
    });

    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });

    expect(results.map((entry) => entry.filePath)).toEqual(['src/core/nullGuard.js']);
  });

  it('skips imports.json edges with non-string from/to and keeps resolving valid edges', async () => {
    await writeArtifact('files.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { filePath: 'src/core/nullGuard.js' },
        { filePath: 'src/app/importer.js' },
      ],
    });
    await writeArtifact('symbols.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [] });
    await writeArtifact('imports.json', {
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [
        { to: 42, from: null },
        { from: 'src/app/consumer.js', to: 42 },
        { from: 42, to: './nullGuard.js' },
        { from: 42, to: '/src/core/nullGuard.js' },
        { from: 'src/app/importer.js', to: '../core/nullGuard.js' },
      ],
    });

    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });

    const filePaths = results.map((entry) => entry.filePath);
    expect(filePaths).toContain('src/core/nullGuard.js');
    expect(filePaths).toContain('src/app/importer.js');
    expect(filePaths).not.toContain(42);
  });

  it('invalidates cached query results for roots whose path contains control characters', async () => {
    const exoticRoot = `${tmpDir}${'\n'}tail`;
    const exoticIndexDir = path.join(exoticRoot, '.cache', 'index');
    await fs.mkdir(exoticIndexDir, { recursive: true });
    await fs.writeFile(path.join(exoticIndexDir, 'files.json'), JSON.stringify({
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [{ filePath: 'src/alpha/zebra.js' }],
    }));
    await fs.writeFile(path.join(exoticIndexDir, 'symbols.json'), JSON.stringify({
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [],
    }));

    const first = await queryCodeIndex({ rootDir: exoticRoot, query: 'zebra', limit: 5 });
    expect(first.map((entry) => entry.filePath)).toEqual(['src/alpha/zebra.js']);

    await fs.writeFile(path.join(exoticIndexDir, 'files.json'), JSON.stringify({
      schemaVersion: INDEX_SCHEMA_VERSION,
      items: [{ filePath: 'src/beta/yak.js' }],
    }));
    clearIndexArtifactCache(exoticRoot);

    const rebuilt = await queryCodeIndex({ rootDir: exoticRoot, query: 'zebra', limit: 5 });
    expect(rebuilt).toEqual([]);

    await fs.rm(exoticRoot, { recursive: true, force: true });
  });

  // C92-B-03 consumer symmetry (case 8): getFileOutline already refuses
  // schema-mismatched symbols.json; queryCodeIndex must apply the same
  // contract instead of happily ranking an old-schema artifact set while the
  // outline silently disappears (the audit's "healthy query, missing outline"
  // repro).
  it('refuses schema-mismatched artifacts in both queryCodeIndex and getFileOutline', async () => {
    await seedWellFormedIndex();

    // Sanity: both consumers answer on the schema-current set.
    expect((await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 })).length).toBeGreaterThan(0);
    expect((await getFileOutline({ rootDir: tmpDir, filePath: 'src/core/nullGuard.js' })).length).toBeGreaterThan(0);

    // Downgrade every artifact in place — the set a newer-schema reader faces
    // after a package upgrade.
    for (const name of await fs.readdir(indexDir)) {
      if (!name.endsWith('.json')) continue;
      const artifactPath = path.join(indexDir, name);
      const artifact = JSON.parse(await fs.readFile(artifactPath, 'utf8'));
      artifact.schemaVersion = INDEX_SCHEMA_VERSION - 1;
      await fs.writeFile(artifactPath, JSON.stringify(artifact));
    }
    clearIndexArtifactCache(tmpDir);

    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });
    const outline = await getFileOutline({ rootDir: tmpDir, filePath: 'src/core/nullGuard.js' });

    // Both refuse together: queryCodeIndex never scores artifacts whose schema
    // getFileOutline would reject.
    expect(results).toEqual([]);
    expect(outline).toEqual([]);
  });

  it('refuses newer-schema artifacts the same way (package downgrade direction)', async () => {
    await seedWellFormedIndex();

    for (const name of await fs.readdir(indexDir)) {
      if (!name.endsWith('.json')) continue;
      const artifactPath = path.join(indexDir, name);
      const artifact = JSON.parse(await fs.readFile(artifactPath, 'utf8'));
      artifact.schemaVersion = INDEX_SCHEMA_VERSION + 1;
      await fs.writeFile(artifactPath, JSON.stringify(artifact));
    }
    clearIndexArtifactCache(tmpDir);

    expect(await queryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 })).toEqual([]);
    expect(await getFileOutline({ rootDir: tmpDir, filePath: 'src/core/nullGuard.js' })).toEqual([]);
  });

});
