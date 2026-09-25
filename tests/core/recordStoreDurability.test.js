import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

describe('guarded RMW contract (TASK-002 / M04-J1a)', () => {
  it('case 1 (guard): no module outside recordStore.js/mutateMemory.js writes the records path', async () => {
    const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
    const files = [];
    const walk = async (dir) => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (entry.name.endsWith('.js')) files.push(full);
      }
    };
    await walk(srcRoot);

    const ALLOW_WRITE_RECORD_STORE = new Set(['src/core/memory/recordStore.js']);
    const ALLOW_MUTATE_RECORD_STORE = new Set([
      'src/core/memory/recordStore.js',
      'src/core/memory/mutateMemory.js',
    ]);
    // writeJson on the journal/marker/legacy files is fine — only a write
    // whose argument resolves to the records document path is a bypass.
    const RECORDS_PATH_ARG = /recordsPath|memoryV2RecordsPath|v2\/records\.json/;
    const WRITE_CALL = /\b(?:writeJson|writeFile|writeFileAtomic|writeFileSync|writeRecordStore)\s*\(/;

    const violations = [];
    for (const file of files) {
      const rel = path.relative(srcRoot, file).split(path.sep).join('/');
      const relFromRepo = `src/${rel}`;
      const text = await fs.readFile(file, 'utf8');
      for (const [lineNo, line] of text.split('\n').entries()) {
        if (/\bwriteRecordStore\s*\(/.test(line) && !/export async function writeRecordStore/.test(line)
          && !ALLOW_WRITE_RECORD_STORE.has(relFromRepo)) {
          violations.push(`${relFromRepo}:${lineNo + 1} writeRecordStore`);
        }
        if (/\bmutateRecordStore\s*\(/.test(line) && !/export async function mutateRecordStore/.test(line)
          && !/import/.test(line)
          && !ALLOW_MUTATE_RECORD_STORE.has(relFromRepo)) {
          violations.push(`${relFromRepo}:${lineNo + 1} mutateRecordStore`);
        }
        if (WRITE_CALL.test(line) && RECORDS_PATH_ARG.test(line)
          && !ALLOW_WRITE_RECORD_STORE.has(relFromRepo)) {
          violations.push(`${relFromRepo}:${lineNo + 1} direct write to records path`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('case 2 (generation): two sequential persisted mutations bump generation by exactly 1 each', async () => {
    const record = validRawRecord('first');
    await mutateRecordStore(recordsPath(), async (records) => ({
      result: 'a', records: [...records, record],
    }));
    let doc = await readRecordStore(recordsPath());
    expect(doc.generation).toBe(1);

    await mutateRecordStore(recordsPath(), async (records) => ({
      result: 'b', records: [...records, validRawRecord('second')],
    }));
    doc = await readRecordStore(recordsPath());
    expect(doc.generation).toBe(2);
    expect(doc.records).toHaveLength(2);
  });

  it('case 2b (generation): caller-supplied backwards generation never regresses the doc', async () => {
    await writeRecordStore(recordsPath(), [validRawRecord()], { generation: 4, tombstones: [] });
    let doc = await readRecordStore(recordsPath());
    expect(doc.generation).toBe(5);

    // A stale caller passes generation:0 — the write must still land at 6.
    await writeRecordStore(recordsPath(), [validRawRecord('again')], { generation: 0, tombstones: [] });
    doc = await readRecordStore(recordsPath());
    expect(doc.generation).toBe(6);
  });
});
