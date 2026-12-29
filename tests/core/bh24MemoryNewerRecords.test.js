import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { applyRecordPatch, mutateRecordStore } from '../../src/core/memory/recordStore.js';

const base = { type: 'project_rule', scope: 'repo', status: 'active', created_at: 1, created_by: 'x', text: 't' };
const NEWER = [
  { ...base, id: 'mem_000000000002', type: 'new_type' },
  { ...base, id: 'mem_000000000003', schema_version: 3, new_field: 'n' },
  { ...base, id: 'mem_000000000004', scope: 'team' },
  { ...base, id: 'mem_000000000005', reason: 'merged', added: 1 },
  { ...base, id: 'mem_000000000006', trust_tier: 'signed' },
];

describe('records a newer UKit wrote into a shared store', () => {
  let dir;
  let file;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-newer-'));
    file = path.join(dir, 'records.json');
    await fs.writeFile(file, JSON.stringify({ schemaVersion: 2, generation: 1, tombstones: [], future: 'f', records: NEWER }));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const read = async () => JSON.parse(await fs.readFile(file, 'utf8'));
  const find = (doc, id) => doc.records.find((r) => r.id === id);
  const add = (records) => ({ records: [...records, { ...base, id: 'mem_00000000000a' }], result: true });

  it('keeps them as they are through an unrelated write', async () => {
    await mutateRecordStore(file, add);
    const doc = await read();
    expect(doc.future).toBe('f');
    expect(doc.records).toHaveLength(NEWER.length + 1);
    for (const raw of NEWER) expect(find(doc, raw.id)).toEqual(raw);
  });

  it('writes a real change over one without losing its other fields', async () => {
    await mutateRecordStore(file, (records) => ({
      ...applyRecordPatch(records, 'mem_000000000003', { status: 'archived', reason: 'forgotten' }), result: true,
    }));
    const changed = find(await read(), 'mem_000000000003');
    expect(changed.status).toBe('archived');
    expect(changed.reason).toBe('forgotten');
    expect(changed.new_field).toBe('n');
    expect(changed.schema_version).toBe(3);
  });

  it('lets a removed or tombstoned one go', async () => {
    await mutateRecordStore(file, (records) => ({
      records: records.filter((r) => r.id !== 'mem_000000000004'),
      tombstones: [{ id: 'mem_000000000002' }],
      result: true,
    }));
    const doc = await read();
    expect(find(doc, 'mem_000000000004')).toBeUndefined();
    expect(find(doc, 'mem_000000000002')).toBeUndefined();
  });

  it('keeps values of a new type and ids in a new format raw', async () => {
    const changed = [
      { ...base, id: 'mem_000000000007', confidence: 'high', valid_until: '2027-01-01', provenance: { by: 'x' }, created_at: '2026-01-01' },
      { ...base, id: 'rec-2026-1' },
    ];
    await fs.writeFile(file, JSON.stringify({ schemaVersion: 2, generation: 1, tombstones: [], records: changed }));
    await mutateRecordStore(file, add);
    const doc = await read();
    for (const raw of changed) expect(find(doc, raw.id)).toEqual(raw);
  });

  it('purges and forgets a record it cannot read', async () => {
    const target = { kind: 'user', homeDir: dir };
    const store = path.join(dir, '.ukit', 'storage', 'memory', 'v2', 'records.json');
    await fs.mkdir(path.dirname(store), { recursive: true });
    await fs.writeFile(store, await fs.readFile(file, 'utf8'));
    const purged = await mutateMemory(target, { op: 'purge', payload: { id: 'mem_000000000002' }, confirmScope: 'user' });
    const forgotten = await mutateMemory(target, { op: 'forget', payload: { id: 'mem_000000000006' } });
    const doc = JSON.parse(await fs.readFile(store, 'utf8'));
    expect([purged.status, forgotten.status]).toEqual(['ok', 'ok']);
    expect(find(doc, 'mem_000000000002')).toBeUndefined();
    expect(doc.tombstones.map((t) => t.id)).toContain('mem_000000000002');
    expect(find(doc, 'mem_000000000006')).toMatchObject({ status: 'archived', reason: 'forgotten', trust_tier: 'signed' });
  });

  it('keeps one quarantine copy of a store however often it refuses it', async () => {
    await fs.writeFile(file, JSON.stringify({ schemaVersion: 3, records: [] }));
    for (let i = 0; i < 3; i += 1) await expect(mutateRecordStore(file, add)).rejects.toThrow('unsupported schema');
    expect(await fs.readdir(path.join(dir, 'quarantine'))).toHaveLength(1);
  });
});
