import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import {
  fingerprintText,
  fingerprintRecord,
  fingerprintFile,
  findAnalogies,
} from '../../src/core/codeintel/analogy.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-analogy-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeIndexArtifact(rootDir, name, payload) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, name),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }, null, 2),
  );
}

async function writeV2Records(rootDir, records) {
  const dir = path.join(rootDir, '.ukit', 'storage', 'memory', 'v2');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'records.json'),
    JSON.stringify({ schemaVersion: 2, records }, null, 2),
  );
}

function procedureRecord(id, text, meta = {}) {
  return {
    id,
    type: 'procedure',
    scope: 'repo',
    text,
    provenance: null,
    source_fingerprint: null,
    confidence: 1,
    created_by: 'test',
    created_at: Date.now(),
    valid_until: null,
    status: 'active',
    project_id: null,
    meta,
  };
}

describe('fingerprintText', () => {
  it('normalizes: lowercase, stopwords stripped, tokens <3 chars dropped, sorted-unique, deterministic', () => {
    const fp = fingerprintText('Route the Task to Files!');
    expect(fp).toEqual(['files', 'route']);
    expect(fingerprintText('Route the Task to Files!')).toEqual(fp);
    expect(fingerprintText('route ROUTE files')).toEqual(['files', 'route']);
  });

  it('splits camelCase and path punctuation into sub-features', () => {
    const fp = fingerprintText('routeTaskFiles src/routing.js');
    expect(fp).toEqual(expect.arrayContaining(['route', 'files', 'routing', 'routing.js']));
    expect(fp).not.toContain('task'); // stopword
    expect(fp).not.toContain('js'); // <3 chars
  });
});

describe('fingerprintRecord / fingerprintFile', () => {
  it('fingerprintRecord returns null for non-procedure records', () => {
    expect(fingerprintRecord({ type: 'episode', text: 'something' })).toBeNull();
    expect(fingerprintRecord(null)).toBeNull();
    const fp = fingerprintRecord(procedureRecord('mem_abc123def456', 'route task to files'));
    expect(fp).toEqual(expect.arrayContaining(['route', 'files']));
  });

  it('fingerprintFile combines path tokens and symbol names', () => {
    const fp = fingerprintFile({
      filePath: 'src/routing.js',
      symbols: [{ name: 'routeTaskFiles' }],
    });
    expect(fp).toEqual(expect.arrayContaining(['routing', 'routing.js', 'route', 'files']));
  });
});

describe('findAnalogies', () => {
  it('ranks procedure + code candidates by Jaccard; kind/ref/score/matched populated', async () => {
    await writeV2Records(tmpDir, [
      procedureRecord('mem_aaaabbbbcccc', 'route the task to the right files'),
      procedureRecord('mem_ddddeeeeffff', 'database backup retention policy'),
    ]);
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [
        { filePath: 'src/routing.js', ext: '.js', mtimeMs: 1, size: 10 },
        { filePath: 'src/db.js', ext: '.js', mtimeMs: 1, size: 10 },
      ],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [{ filePath: 'src/routing.js', name: 'routeTaskFiles', type: 'function', line: 1 }],
    });

    const { analogies } = await findAnalogies(tmpDir, 'route task to files');
    expect(analogies.length).toBeGreaterThan(0);
    expect(analogies[0].kind).toBe('procedure');
    expect(analogies[0].ref).toBe('mem_aaaabbbbcccc');
    expect(analogies[0].score).toBeGreaterThan(0);
    expect(analogies[0].matched).toEqual(expect.arrayContaining(['route', 'files']));
    expect(analogies[0].matched.length).toBeLessThanOrEqual(8);
    const codeHit = analogies.find((a) => a.kind === 'code');
    expect(codeHit).toBeTruthy();
    expect(codeHit.path).toBe('src/routing.js');
    // unrelated record/file never appears (zero overlap excluded)
    expect(analogies.some((a) => a.ref === 'mem_ddddeeeeffff')).toBe(false);
    expect(analogies.some((a) => a.path === 'src/db.js')).toBe(false);
  });

  it('empty root (no records, no index) → { analogies: [], omitted: [...] }, never throws', async () => {
    const result = await findAnalogies(tmpDir, 'anything at all');
    expect(result.analogies).toEqual([]);
    expect(result.omitted.length).toBeGreaterThan(0);
  });

  it('memoryV2 disabled → code analogies still returned, omitted notes memory lane', async () => {
    const storageDir = path.join(tmpDir, '.ukit', 'storage');
    await fs.mkdir(storageDir, { recursive: true });
    await fs.writeFile(
      path.join(storageDir, 'config.json'),
      JSON.stringify({ memoryV2: { enabled: false } }),
    );
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'src/routing.js', ext: '.js', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const { analogies, omitted } = await findAnalogies(tmpDir, 'routing helpers');
    expect(analogies.every((a) => a.kind === 'code')).toBe(true);
    expect(analogies.some((a) => a.path === 'src/routing.js')).toBe(true);
    expect(omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ what: 'analogy-lane', why: 'memory-unavailable' })]),
    );
  });

  it('corrupt records.json → degrades gracefully, code analogies still returned', async () => {
    const dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'records.json'), 'not-json{{{');
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'src/routing.js', ext: '.js', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const { analogies, omitted } = await findAnalogies(tmpDir, 'routing helpers');
    expect(analogies.some((a) => a.kind === 'code' && a.path === 'src/routing.js')).toBe(true);
    expect(omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ what: 'analogy-lane', why: 'memory-unavailable' })]),
    );
  });

  it('Jaccard floor: zero-overlap candidates excluded; matched capped at 8 features', async () => {
    const shared = 'alpha beta gamma delta epsilon zeta theta iota kappa lambda';
    await writeV2Records(tmpDir, [
      procedureRecord('mem_aaaabbbbcccc', `${shared} plus extra words mu nu`),
      procedureRecord('mem_ddddeeeeffff', 'completely unrelated xenon yield zircon'),
    ]);
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'docs/unrelated-quartz.md', ext: '.md', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const { analogies } = await findAnalogies(tmpDir, shared);
    expect(analogies.length).toBe(1);
    expect(analogies[0].ref).toBe('mem_aaaabbbbcccc');
    expect(analogies[0].matched.length).toBeLessThanOrEqual(8);
    for (const feature of analogies[0].matched) {
      expect(shared.split(' ')).toContain(feature);
    }
  });
});
