import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createRecord,
  validateRecord,
  normalizeRecord,
  isRecordUsable,
  RECORD_TYPES,
  RECORD_SCOPES,
  RECORD_STATUSES,
} from '../../src/core/memory/records.js';
import {
  loadRecords,
  saveRecords,
  addRecord,
  updateRecord,
  getRecord,
  queryRecords,
  stats,
} from '../../src/core/memory/storeV2.js';

describe('memory v2 records', () => {
  it('createRecord fills defaults (id mem_*, status active, created_at, confidence 1.0)', () => {
    const rec = createRecord({
      type: 'episode',
      scope: 'session',
      text: 'did X',
      provenance: 'legacy:session',
      createdBy: 'migration',
    });
    expect(rec.id).toMatch(/^mem_[0-9a-f]{12}$/);
    expect(rec.status).toBe('active');
    expect(typeof rec.created_at).toBe('number');
    expect(rec.confidence).toBe(1.0);
    expect(rec.valid_until).toBeNull();
    expect(rec.meta).toEqual({});
    expect(validateRecord(rec).ok).toBe(true);
  });

  it('createRecord rejects empty text / bad type / confidence >1', () => {
    expect(() => createRecord({ type: 'bogus', scope: 'repo', text: 'x', createdBy: 'user' })).toThrow();
    expect(() => createRecord({ type: 'episode', scope: 'repo', text: '', createdBy: 'user' })).toThrow();
    expect(() => createRecord({ type: 'episode', scope: 'repo', text: 'x', createdBy: 'user', confidence: 2 })).toThrow();
  });

  it('normalizeRecord on garbage returns null; on partial coerces', () => {
    expect(normalizeRecord(null)).toBeNull();
    expect(normalizeRecord('x')).toBeNull();
    expect(normalizeRecord(42)).toBeNull();
    expect(normalizeRecord({})).toBeNull();
    const rec = normalizeRecord({ type: 'episode', text: 'x' });
    expect(rec).not.toBeNull();
    expect(rec.type).toBe('episode');
    expect(rec.status).toBe('active');
    expect(rec.id).toMatch(/^mem_/);
    expect(validateRecord(rec).ok).toBe(true);
  });

  it('isRecordUsable false for stale/archived and past valid_until', () => {
    const base = createRecord({ type: 'episode', scope: 'session', text: 'x', createdBy: 'user' });
    expect(isRecordUsable(base)).toBe(true);
    expect(isRecordUsable({ ...base, status: 'stale' })).toBe(false);
    expect(isRecordUsable({ ...base, status: 'archived' })).toBe(false);
    expect(isRecordUsable({ ...base, status: 'contradicted' })).toBe(false);
    const now = Date.now();
    expect(isRecordUsable({ ...base, valid_until: now - 1 }, now)).toBe(false);
    expect(isRecordUsable({ ...base, valid_until: now + 1000 }, now)).toBe(true);
  });

  it('enums are frozen', () => {
    expect(Object.isFrozen(RECORD_TYPES)).toBe(true);
    expect(Object.isFrozen(RECORD_SCOPES)).toBe(true);
    expect(Object.isFrozen(RECORD_STATUSES)).toBe(true);
    expect(RECORD_TYPES).toContain('episode');
    expect(RECORD_SCOPES).toContain('session');
    expect(RECORD_STATUSES).toContain('active');
  });
});

describe('memory v2 store (SPEC §3)', () => {
  let tmpDir;
  const memDir = () => path.join(tmpDir, '.ukit', 'storage', 'memory');
  const recordsPath = () => path.join(memDir(), 'v2', 'records.json');

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memv2-store-'));
    await fs.mkdir(memDir(), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('addRecord→loadRecords round-trip persists all fields', async () => {
    const created = await addRecord(tmpDir, {
      type: 'derived_fact',
      scope: 'repo',
      text: 'uses vitest',
      provenance: 'test',
      sourceFingerprint: 'fp1',
      confidence: 0.8,
      createdBy: 'tester',
      projectId: 'p1',
      meta: { a: 1 },
    });
    const loaded = await loadRecords(tmpDir);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toEqual(created);
    const doc = JSON.parse(await fs.readFile(recordsPath(), 'utf8'));
    expect(doc.schemaVersion).toBe(2);
    expect(doc.records).toHaveLength(1);
  });

  it('corrupt records.json → loadRecords returns [] and stats does not crash', async () => {
    await fs.mkdir(path.dirname(recordsPath()), { recursive: true });
    await fs.writeFile(recordsPath(), 'not-json');
    await expect(loadRecords(tmpDir)).resolves.toEqual([]);
    const s = await stats(tmpDir);
    expect(s.total).toBe(0);
    expect(s.invalidSkipped).toBeGreaterThan(0);
  });

  it('updateRecord on missing id → null; on existing → patch applied', async () => {
    expect(await updateRecord(tmpDir, 'mem_000000000000', { status: 'stale' })).toBeNull();
    const rec = await addRecord(tmpDir, {
      type: 'project_rule',
      scope: 'repo',
      text: 'rule',
      createdBy: 'tester',
    });
    const patched = await updateRecord(tmpDir, rec.id, { status: 'stale', confidence: 0.5 });
    expect(patched.status).toBe('stale');
    expect(patched.confidence).toBe(0.5);
    expect(patched.text).toBe('rule');
    const loaded = await getRecord(tmpDir, rec.id);
    expect(loaded.status).toBe('stale');
  });

  it('queryRecords filters by type/scope/status/projectId; stats aggregates', async () => {
    await addRecord(tmpDir, { type: 'project_rule', scope: 'repo', text: 'a', createdBy: 't', projectId: 'p1' });
    await addRecord(tmpDir, { type: 'derived_fact', scope: 'user', text: 'b', createdBy: 't' });
    const archived = await addRecord(tmpDir, { type: 'episode', scope: 'session', text: 'c', createdBy: 't', projectId: 'p1' });
    await updateRecord(tmpDir, archived.id, { status: 'archived' });

    expect(await queryRecords(tmpDir, { type: 'project_rule' })).toHaveLength(1);
    expect(await queryRecords(tmpDir, { scope: 'user' })).toHaveLength(1);
    expect(await queryRecords(tmpDir, { status: 'archived' })).toHaveLength(1);
    expect(await queryRecords(tmpDir, { projectId: 'p1' })).toHaveLength(2);
    expect(await queryRecords(tmpDir, {})).toHaveLength(3);

    const s = await stats(tmpDir);
    expect(s.total).toBe(3);
    expect(s.byType.project_rule).toBe(1);
    expect(s.byStatus.archived).toBe(1);
    expect(s.invalidSkipped).toBe(0);
  });

  it('saveRecords skips invalid entries via normalizeRecord', async () => {
    const good = createRecord({ type: 'episode', scope: 'session', text: 'ok', createdBy: 't' });
    await saveRecords(tmpDir, [good, { garbage: true }, null]);
    const loaded = await loadRecords(tmpDir);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(good.id);
    const s = await stats(tmpDir);
    expect(s.invalidSkipped).toBe(0);
  });
});
