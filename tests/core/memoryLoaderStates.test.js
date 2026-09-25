import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readRecordStore } from '../../src/core/memory/recordStore.js';
import { loadRecords, loadRecordsDetailed } from '../../src/core/memory/storeV2.js';
import { loadV2Records } from '../../src/core/memory/storeV2Loader.js';
import { loadUserRecordsDetailed } from '../../src/core/memory/userMemory.js';
import { createRecord } from '../../src/core/memory/records.js';

let tmpDir;
const memDir = () => path.join(tmpDir, '.ukit', 'storage', 'memory');
const recordsPath = () => path.join(memDir(), 'v2', 'records.json');
const configPath = () => path.join(tmpDir, '.ukit', 'storage', 'config.json');

async function writeConfig(config) {
  await fs.mkdir(path.dirname(configPath()), { recursive: true });
  await fs.writeFile(configPath(), JSON.stringify(config, null, 2));
}

async function writeRecordsDoc(doc) {
  await fs.mkdir(path.dirname(recordsPath()), { recursive: true });
  await fs.writeFile(recordsPath(), JSON.stringify(doc));
}

function validRawRecord() {
  return createRecord({
    type: 'derived_fact',
    scope: 'repo',
    text: 'uses vitest',
    createdBy: 'tester',
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-loader-states-'));
  await fs.mkdir(memDir(), { recursive: true });
  // Pin autoMigrate off so the lazy v1→v2 migration never races these fixtures.
  await writeConfig({ memoryV2: { autoMigrate: false } });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('typed loader result states (M01-03)', () => {
  it('case 1: valid records.json → state ok across all loaders', async () => {
    await writeRecordsDoc({ schemaVersion: 2, records: [validRawRecord()] });

    const direct = await readRecordStore(recordsPath());
    expect(direct.state).toBe('ok');
    expect(direct.records).toHaveLength(1);

    const detailed = await loadRecordsDetailed(tmpDir);
    expect(detailed.state).toBe('ok');
    expect(detailed.records).toHaveLength(1);

    const viaLoader = await loadV2Records(tmpDir, {});
    expect(viaLoader.state).toBe('ok');
    expect(viaLoader.records).toHaveLength(1);

    // Legacy signature preserved: loadRecords still returns a bare array.
    expect(await loadRecords(tmpDir)).toHaveLength(1);
  });

  it('case 2: ENOENT records.json → state missing, records []', async () => {
    const direct = await readRecordStore(recordsPath());
    expect(direct).toMatchObject({ state: 'missing', records: [], invalidSkipped: 0 });

    const detailed = await loadRecordsDetailed(tmpDir);
    // ST-001: generation is a legitimate additive field on loader results —
    // match the shape, then assert the field explicitly instead of
    // exact-shape toEqual failing on it.
    expect(detailed).toMatchObject({ state: 'missing', records: [] });
    expect(detailed.generation ?? 0).toBeGreaterThanOrEqual(0);

    const viaLoader = await loadV2Records(tmpDir, {});
    expect(viaLoader).toMatchObject({ state: 'missing', records: [] });
    expect(viaLoader.generation).toBeGreaterThanOrEqual(0);
  });

  it('case 3: malformed JSON → state corrupt, records [], file bytes unchanged', async () => {
    await fs.mkdir(path.dirname(recordsPath()), { recursive: true });
    const bytes = Buffer.from('{not json');
    await fs.writeFile(recordsPath(), bytes);

    const direct = await readRecordStore(recordsPath());
    expect(direct.state).toBe('corrupt');
    expect(direct.records).toEqual([]);

    const detailed = await loadRecordsDetailed(tmpDir);
    expect(detailed).toMatchObject({ state: 'corrupt', records: [] });
    expect(detailed.generation ?? 0).toBeGreaterThanOrEqual(0);

    const viaLoader = await loadV2Records(tmpDir, {});
    expect(viaLoader).toMatchObject({ state: 'corrupt', records: [] });
    expect(viaLoader.generation).toBeGreaterThanOrEqual(0);

    // Read path must never write: corrupt bytes stay byte-identical.
    const after = await fs.readFile(recordsPath());
    expect(after.equals(bytes)).toBe(true);
  });

  it('case 4: parsed doc with zero usable records → state empty', async () => {
    await writeRecordsDoc({ schemaVersion: 2, records: [] });

    const direct = await readRecordStore(recordsPath());
    expect(direct).toMatchObject({ state: 'empty', records: [] });

    const detailed = await loadRecordsDetailed(tmpDir);
    expect(detailed).toMatchObject({ state: 'empty', records: [] });
    expect(detailed.generation ?? 0).toBeGreaterThanOrEqual(0);

    const viaLoader = await loadV2Records(tmpDir, {});
    expect(viaLoader).toMatchObject({ state: 'empty', records: [] });
    expect(viaLoader.generation).toBeGreaterThanOrEqual(0);
  });

  it('case 5: memoryV2.enabled:false → loadV2Records state disabled', async () => {
    await writeRecordsDoc({ schemaVersion: 2, records: [validRawRecord()] });
    await writeConfig({ memoryV2: { enabled: false, autoMigrate: false } });

    const detailed = await loadRecordsDetailed(tmpDir);
    expect(detailed).toMatchObject({ state: 'disabled', records: [] });
    // 'disabled' short-circuits before the store read — generation may be
    // absent; where defined it is still a non-negative additive field.
    expect(detailed.generation ?? 0).toBeGreaterThanOrEqual(0);

    const viaLoader = await loadV2Records(tmpDir, {});
    expect(viaLoader).toMatchObject({ state: 'disabled', records: [] });
    expect(viaLoader.generation).toBeGreaterThanOrEqual(0);
  });

  it('case 6: loadUserRecordsDetailed propagates ok/missing/corrupt', async () => {
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-user-states-'));
    try {
      const userRecordsPath = path.join(
        homeDir, '.ukit', 'storage', 'memory', 'v2', 'records.json',
      );

      // missing
      expect(await loadUserRecordsDetailed({ homeDir }))
        .toEqual({ state: 'missing', records: [] });

      // corrupt
      await fs.mkdir(path.dirname(userRecordsPath), { recursive: true });
      await fs.writeFile(userRecordsPath, '{not json');
      expect(await loadUserRecordsDetailed({ homeDir }))
        .toEqual({ state: 'corrupt', records: [] });

      // ok
      await fs.writeFile(userRecordsPath, JSON.stringify({
        schemaVersion: 2,
        records: [validRawRecord()],
      }));
      const ok = await loadUserRecordsDetailed({ homeDir });
      expect(ok.state).toBe('ok');
      expect(ok.records).toHaveLength(1);
    } finally {
      await fs.rm(homeDir, { recursive: true, force: true });
    }
  });
});
