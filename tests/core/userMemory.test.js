import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  loadUserRecords,
  saveUserRecords,
  addUserRecord,
  updateUserRecord,
  getUserRecord,
  queryUserRecords,
  userMemoryStats,
  loadMergedRecords,
} from '../../src/core/memory/userMemory.js';
import { saveRecords } from '../../src/core/memory/storeV2.js';
import { buildUserPaths } from '../../src/core/userPaths.js';

describe('user memory store (SPEC FR-008)', () => {
  let homeDir;
  const recordsPath = () => buildUserPaths({ homeDir }).memoryV2RecordsPath;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-user-mem-'));
  });

  afterEach(async () => {
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  it('user CRUD round-trip: add → load → get → update persists', async () => {
    const created = await addUserRecord(
      { type: 'procedure', scope: 'user', text: 'always rebase', createdBy: 'tester' },
      { homeDir },
    );
    expect(created.id).toMatch(/^mem_[0-9a-f]{12}$/);
    expect(created.scope).toBe('user');

    const loaded = await loadUserRecords({ homeDir });
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toEqual(created);

    expect(await getUserRecord(created.id, { homeDir })).toEqual(created);
    expect(await getUserRecord('mem_000000000000', { homeDir })).toBeNull();

    const patched = await updateUserRecord(created.id, { status: 'archived' }, { homeDir });
    expect(patched.status).toBe('archived');
    expect(patched.text).toBe('always rebase');
    const reloaded = await getUserRecord(created.id, { homeDir });
    expect(reloaded.status).toBe('archived');

    expect(await updateUserRecord('mem_000000000000', { status: 'stale' }, { homeDir }))
      .toBeNull();
  });

  it('absent records.json → loadUserRecords [] and stats total 0, no throw', async () => {
    await expect(loadUserRecords({ homeDir })).resolves.toEqual([]);
    const s = await userMemoryStats({ homeDir });
    expect(s.total).toBe(0);
    expect(s.invalidSkipped).toBe(0);
    expect(await getUserRecord('mem_000000000000', { homeDir })).toBeNull();
  });

  it('corrupt records.json → loadUserRecords [] and stats counts invalidSkipped', async () => {
    await fs.mkdir(path.dirname(recordsPath()), { recursive: true });
    await fs.writeFile(recordsPath(), 'not-json');
    await expect(loadUserRecords({ homeDir })).resolves.toEqual([]);
    const s = await userMemoryStats({ homeDir });
    expect(s.total).toBe(0);
    expect(s.invalidSkipped).toBeGreaterThan(0);
  });

  it('saveUserRecords writes {schemaVersion:2} doc atomically; query/stats work', async () => {
    await addUserRecord({ type: 'procedure', scope: 'user', text: 'a', createdBy: 't' }, { homeDir });
    const archived = await addUserRecord(
      { type: 'derived_fact', scope: 'user', text: 'b', createdBy: 't' }, { homeDir });
    await updateUserRecord(archived.id, { status: 'archived' }, { homeDir });

    const doc = JSON.parse(await fs.readFile(recordsPath(), 'utf8'));
    expect(doc.schemaVersion).toBe(2);
    expect(doc.records).toHaveLength(2);

    expect(await queryUserRecords({ type: 'procedure' }, { homeDir })).toHaveLength(1);
    expect(await queryUserRecords({ status: 'archived' }, { homeDir })).toHaveLength(1);
    expect(await queryUserRecords({}, { homeDir })).toHaveLength(2);

    const s = await userMemoryStats({ homeDir });
    expect(s.total).toBe(2);
    expect(s.byType.procedure).toBe(1);
    expect(s.byStatus.archived).toBe(1);
  });

  it('saveUserRecords drops unrecoverable entries via normalizeRecord', async () => {
    await saveUserRecords(
      [{ type: 'procedure', scope: 'user', text: 'ok', id: 'mem_aaaaaaaaaaaa', status: 'active' },
        { garbage: true }, null],
      { homeDir },
    );
    const loaded = await loadUserRecords({ homeDir });
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('mem_aaaaaaaaaaaa');
  });
});

describe('loadMergedRecords (SPEC FR-008)', () => {
  let projectRoot;
  let homeDir;

  beforeEach(async () => {
    projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-merged-proj-'));
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-merged-home-'));
  });

  afterEach(async () => {
    await fs.rm(projectRoot, { recursive: true, force: true });
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  it('project ++ user; user record wins on id collision', async () => {
    const shared = {
      id: 'mem_bbbbbbbbbbbb', type: 'procedure', scope: 'user', status: 'active',
    };
    await saveRecords(projectRoot, [
      { ...shared, text: 'project copy' },
      { id: 'mem_cccccccccccc', type: 'project_rule', scope: 'repo',
        text: 'project only', status: 'active' },
    ]);
    await saveUserRecords([{ ...shared, text: 'user copy' }], { homeDir });

    const merged = await loadMergedRecords(projectRoot, { homeDir });
    expect(merged).toHaveLength(2);
    const byId = new Map(merged.map((r) => [r.id, r]));
    expect(byId.get('mem_bbbbbbbbbbbb').text).toBe('user copy');
    expect(byId.get('mem_cccccccccccc').text).toBe('project only');
  });

  it('empty user store → merged equals project records', async () => {
    await saveRecords(projectRoot, [
      { id: 'mem_dddddddddddd', type: 'episode', scope: 'session',
        text: 'proj', status: 'active' },
    ]);
    const merged = await loadMergedRecords(projectRoot, { homeDir });
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('mem_dddddddddddd');
  });
});
