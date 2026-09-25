import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  isTombstoned,
  mutateRecordStore,
  readRecordStore,
  writeRecordStore,
} from '../../src/core/memory/recordStore.js';
import { createRecord } from '../../src/core/memory/records.js';

let tmpDir;
const recordsPath = () => path.join(tmpDir, 'records.json');
const quarantineDir = () => path.join(tmpDir, 'quarantine');

function validRawRecord(text = 'uses vitest') {
  return createRecord({
    type: 'derived_fact',
    scope: 'repo',
    text,
    createdBy: 'tester',
  });
}

async function writeRaw(content) {
  await fs.mkdir(tmpDir, { recursive: true });
  await fs.writeFile(recordsPath(), content);
}

async function quarantineFiles() {
  try {
    return await fs.readdir(quarantineDir());
  } catch {
    return [];
  }
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-store-durability-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('record store durability (M02-02 + M02-03b)', () => {
  it('case 1: writeRecordStore ×2 bumps generation 1→2, preserves tombstones, roundtrips records', async () => {
    const record = validRawRecord();
    const tombstones = [{ id: 'gone-1', fingerprint: 'fp-1', purged_at: '2026-01-01T00:00:00Z' }];

    await writeRecordStore(recordsPath(), [record], { generation: 0, tombstones });
    let doc = await readRecordStore(recordsPath());
    expect(doc.generation).toBe(1);
    expect(doc.tombstones).toEqual(tombstones);
    expect(doc.records).toHaveLength(1);
    expect(doc.records[0].text).toBe('uses vitest');

    await writeRecordStore(recordsPath(), [record], { generation: doc.generation, tombstones: doc.tombstones });
    doc = await readRecordStore(recordsPath());
    expect(doc.generation).toBe(2);
    expect(doc.tombstones).toEqual(tombstones);
    expect(doc.records).toHaveLength(1);
  });

  it('case 2: mutateRecordStore on malformed JSON quarantines (mode 0600), keeps original bytes, throws store-corrupt', async () => {
    const garbage = '{ not json !!!';
    await writeRaw(garbage);

    let thrown;
    await mutateRecordStore(recordsPath(), (records) => ({ result: 'x', records })).catch((e) => { thrown = e; });
    expect(thrown).toBeDefined();
    expect(thrown.code).toBe('store-corrupt');
    expect(thrown.message).not.toContain('not json');

    const files = await quarantineFiles();
    expect(files).toHaveLength(1);
    const qPath = path.join(quarantineDir(), files[0]);
    expect(files[0]).toMatch(/^records\.json-\d+\.json$/);
    const stat = await fs.stat(qPath);
    expect(stat.mode & 0o777).toBe(0o600);
    expect(await fs.readFile(qPath, 'utf8')).toBe(garbage);
    expect(thrown.message).toContain(qPath);

    // Original bytes untouched — never overwritten.
    expect(await fs.readFile(recordsPath(), 'utf8')).toBe(garbage);
  });

  it('case 3: schemaVersion 3 → unsupported-schema on read; mutate quarantines + throws unsupported-schema, no empty-proceed', async () => {
    const doc = { schemaVersion: 3, records: [validRawRecord()] };
    await writeRaw(JSON.stringify(doc));

    const read = await readRecordStore(recordsPath());
    expect(read.state).toBe('unsupported-schema');
    expect(read.records).toEqual([]);

    let thrown;
    await mutateRecordStore(recordsPath(), (records) => ({ result: 'x', records }), { onCorrupt: 'quarantine-empty' })
      .catch((e) => { thrown = e; });
    expect(thrown).toBeDefined();
    expect(thrown.code).toBe('unsupported-schema');
    expect(await quarantineFiles()).toHaveLength(1);
    // Doc never rewritten.
    expect(JSON.parse(await fs.readFile(recordsPath(), 'utf8')).schemaVersion).toBe(3);
  });

  it('case 4: missing proceeds (fresh doc written); corrupt quarantines — distinct handling', async () => {
    // missing → mutate writes a fresh doc
    const result = await mutateRecordStore(recordsPath(), (records) => ({
      result: 'added',
      records: [...records, validRawRecord('fresh')],
    }));
    expect(result).toBe('added');
    const doc = await readRecordStore(recordsPath());
    expect(doc.records).toHaveLength(1);
    expect(await quarantineFiles()).toHaveLength(0);

    // corrupt → quarantine + throw
    await writeRaw('[[[corrupt');
    await expect(
      mutateRecordStore(recordsPath(), (records) => ({ result: 'x', records })),
    ).rejects.toMatchObject({ code: 'store-corrupt' });
    expect(await quarantineFiles()).toHaveLength(1);
  });

  it("case 5: onCorrupt:'quarantine-empty' quarantines AND proceeds on an empty doc", async () => {
    await writeRaw('garbage{');

    const result = await mutateRecordStore(
      recordsPath(),
      (records) => ({ result: records.length, records: [validRawRecord('restored')] }),
      { onCorrupt: 'quarantine-empty' },
    );
    expect(result).toBe(0);
    expect(await quarantineFiles()).toHaveLength(1);
    const doc = await readRecordStore(recordsPath());
    expect(doc.records).toHaveLength(1);
    expect(doc.records[0].text).toBe('restored');
  });

  it('case 6: isTombstoned matches on id OR fingerprint', () => {
    const doc = {
      tombstones: [{ id: 'id-1', fingerprint: 'fp-1', purged_at: '2026-01-01T00:00:00Z' }],
    };
    expect(isTombstoned(doc, { id: 'id-1', fingerprint: 'other' })).toBe(true);
    expect(isTombstoned(doc, { id: 'other', fingerprint: 'fp-1' })).toBe(true);
    expect(isTombstoned(doc, { id: 'other', fingerprint: 'other' })).toBe(false);
    expect(isTombstoned({ tombstones: [] }, { id: 'id-1' })).toBe(false);
    expect(isTombstoned({}, { id: 'id-1' })).toBe(false);
  });

  it('case 7: tombstone array trimmed FIFO at 512 on write', async () => {
    const tombstones = Array.from({ length: 513 }, (_, i) => ({
      id: `id-${i}`,
      fingerprint: `fp-${i}`,
      purged_at: '2026-01-01T00:00:00Z',
    }));
    await writeRecordStore(recordsPath(), [], { tombstones });
    const doc = await readRecordStore(recordsPath());
    expect(doc.tombstones).toHaveLength(512);
    expect(doc.tombstones[0].id).toBe('id-1'); // oldest dropped
    expect(doc.tombstones[511].id).toBe('id-512');
  });
});
