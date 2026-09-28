import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import {
  getRecord,
  loadRecords,
  addRecord,
  updateRecord,
  saveRecords,
} from '../../src/core/memory/storeV2.js';
import {
  addUserRecord,
  getUserRecord,
  loadUserRecords,
  removeUserRecord,
  saveUserRecords,
} from '../../src/core/memory/userMemory.js';
import { readRecordStore } from '../../src/core/memory/recordStore.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';
import { buildUserPaths } from '../../src/core/userPaths.js';

let projectRoot;
let homeDir;

const projectTarget = () => ({ kind: 'project', projectRoot });
const userTarget = () => ({ kind: 'user', homeDir });
const recordsPath = () => buildRuntimePaths(projectRoot).memoryV2RecordsPath;
const userRecordsPath = () => buildUserPaths({ homeDir }).memoryV2RecordsPath;
const journalPath = () => path.join(buildRuntimePaths(projectRoot).memoryV2Dir, 'mutation-journal.json');

async function writeConfig(config) {
  const configPath = buildRuntimePaths(projectRoot).configPath;
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config));
}

const addPayload = (text = 'uses vitest') => ({
  type: 'derived_fact', scope: 'repo', text, createdBy: 'tester',
});

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mutate-proj-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mutate-user-'));
  await writeConfig({ memoryV2: { autoMigrate: false } });
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('mutateMemory — single guarded write entry (M02-01)', () => {
  it('case 1: add → get roundtrip on project and user targets', async () => {
    const res = await mutateMemory(projectTarget(), { op: 'add', payload: addPayload() });
    expect(res.status).toBe('ok');
    expect(res.record.id).toMatch(/^mem_[0-9a-f]{12}$/);
    expect(await getRecord(projectRoot, res.record.id)).toEqual(res.record);

    const ures = await mutateMemory(userTarget(), {
      op: 'add',
      payload: { type: 'procedure', scope: 'user', text: 'always rebase', createdBy: 'tester' },
    });
    expect(ures.status).toBe('ok');
    expect(await getUserRecord(ures.record.id, { homeDir })).toEqual(ures.record);
  });

  it('case 2: stale expectedRevision / expectedGeneration → conflict, store unchanged', async () => {
    const added = await mutateMemory(projectTarget(), { op: 'add', payload: addPayload() });
    const conflict = await mutateMemory(projectTarget(), {
      op: 'update',
      payload: { id: added.record.id, patch: { text: 'changed' } },
      expectedRevision: added.record.revision + 5,
    });
    expect(conflict.status).toBe('conflict');
    expect((await getRecord(projectRoot, added.record.id)).text).toBe('uses vitest');

    const genConflict = await mutateMemory(projectTarget(), {
      op: 'add',
      payload: addPayload('other'),
      expectedGeneration: 99,
    });
    expect(genConflict.status).toBe('conflict');
    expect(await loadRecords(projectRoot)).toHaveLength(1);
  });

  it('case 3: same idempotencyKey add twice → duplicate; exactly one record', async () => {
    const first = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload(), idempotencyKey: 'k-1',
    });
    expect(first.status).toBe('ok');
    // Simulated crash-retry: journal persisted, retry the same key.
    const second = await mutateMemory(projectTarget(), {
      op: 'add', payload: addPayload(), idempotencyKey: 'k-1',
    });
    expect(second.status).toBe('duplicate');
    expect(second.record.id).toBe(first.record.id);
    expect(await loadRecords(projectRoot)).toHaveLength(1);

    const journal = JSON.parse(await fs.readFile(journalPath(), 'utf8'));
    expect(journal.entries['k-1'].recordId).toBe(first.record.id);
    expect(JSON.stringify(journal)).not.toContain('uses vitest');
  });

  it('case 4: purge then add with same source_fingerprint → rejected tombstoned', async () => {
    const added = await mutateMemory(projectTarget(), {
      op: 'add',
      payload: { ...addPayload(), sourceFingerprint: 'fp-abc' },
    });
    const purged = await mutateMemory(projectTarget(), {
      op: 'purge', payload: { id: added.record.id },
    });
    expect(purged.status).toBe('ok');

    const readd = await mutateMemory(projectTarget(), {
      op: 'add',
      payload: { ...addPayload('resurrect'), sourceFingerprint: 'fp-abc' },
    });
    expect(readd.status).toBe('rejected');
    expect(readd.reason).toBe('tombstoned');
    expect(await loadRecords(projectRoot)).toHaveLength(0);
  });

  it('case 5: user-target purge without confirmScope → rejected; record intact', async () => {
    const added = await mutateMemory(userTarget(), {
      op: 'add',
      payload: { type: 'procedure', scope: 'user', text: 'keep me', createdBy: 't' },
    });
    const res = await mutateMemory(userTarget(), {
      op: 'purge', payload: { id: added.record.id },
    });
    expect(res.status).toBe('rejected');
    expect(res.reason).toBe('scope-confirm-required');
    expect(await getUserRecord(added.record.id, { homeDir })).not.toBeNull();

    const ok = await mutateMemory(userTarget(), {
      op: 'purge', payload: { id: added.record.id }, confirmScope: 'user',
    });
    expect(ok.status).toBe('ok');
    expect(await getUserRecord(added.record.id, { homeDir })).toBeNull();
  });

  it('case 6: memoryV2.enabled:false → disabled, no write', async () => {
    await writeConfig({ memoryV2: { enabled: false, autoMigrate: false } });
    const res = await mutateMemory(projectTarget(), { op: 'add', payload: addPayload() });
    expect(res.status).toBe('disabled');
    expect((await readRecordStore(recordsPath())).state).toBe('missing');
  });

  it('case 7: corrupt records.json + add → corrupt; quarantine copy; bytes unchanged', async () => {
    await fs.mkdir(path.dirname(recordsPath()), { recursive: true });
    await fs.writeFile(recordsPath(), 'not-json{{{');
    const res = await mutateMemory(projectTarget(), { op: 'add', payload: addPayload() });
    expect(res.status).toBe('corrupt');
    expect(await fs.readFile(recordsPath(), 'utf8')).toBe('not-json{{{');
    const dir = await fs.readdir(path.dirname(recordsPath()));
    expect(dir.some((f) => f.includes('corrupt') || f.includes('quarantine'))).toBe(true);
  });

  it('case 8: parallel adds + expectedGeneration retry → both records, no lost update', async () => {
    const [a, b] = await Promise.all([
      mutateMemory(projectTarget(), { op: 'add', payload: addPayload('alpha') }),
      mutateMemory(projectTarget(), { op: 'add', payload: addPayload('beta') }),
    ]);
    expect(a.status).toBe('ok');
    expect(b.status).toBe('ok');
    const records = await loadRecords(projectRoot);
    expect(records).toHaveLength(2);

    // Counter-style update: read generation, retry on conflict.
    let prior = await readRecordStore(recordsPath());
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await mutateMemory(projectTarget(), {
        op: 'add', payload: addPayload('gamma'), expectedGeneration: prior.generation,
      });
      if (res.status === 'ok') break;
      expect(res.status).toBe('conflict');
      prior = await readRecordStore(recordsPath());
    }
    expect(await loadRecords(projectRoot)).toHaveLength(3);
  });

  it('case 9: restore merges with fingerprint dedupe + tombstone skip', async () => {
    const kept = await mutateMemory(projectTarget(), {
      op: 'add', payload: { ...addPayload('kept'), sourceFingerprint: 'fp-keep' },
    });
    const doomed = await mutateMemory(projectTarget(), {
      op: 'add', payload: { ...addPayload('doomed'), sourceFingerprint: 'fp-dead' },
    });
    await mutateMemory(projectTarget(), { op: 'purge', payload: { id: doomed.record.id } });

    const res = await mutateMemory(projectTarget(), {
      op: 'restore',
      payload: {
        records: [
          { ...addPayload('kept-dup'), source_fingerprint: 'fp-keep' },
          { ...addPayload('dead-dup'), source_fingerprint: 'fp-dead' },
          { ...addPayload('fresh'), source_fingerprint: 'fp-new' },
        ],
      },
    });
    expect(res.status).toBe('ok');
    const texts = (await loadRecords(projectRoot)).map((r) => r.text);
    expect(texts).toContain('kept');
    expect(texts).toContain('fresh');
    expect(texts).not.toContain('kept-dup');
    expect(texts).not.toContain('dead-dup');
    expect(kept.record.id).toBeTruthy();
  });

  it('rewired store APIs route through the guarded entry', async () => {
    const rec = await addRecord(projectRoot, addPayload('via addRecord'));
    expect(await getRecord(projectRoot, rec.id)).toEqual(rec);
    const patched = await updateRecord(projectRoot, rec.id, { confidence: 0.5 });
    expect(patched.confidence).toBe(0.5);
    expect(patched.revision).toBe(rec.revision + 1);

    await saveRecords(projectRoot, [rec]);
    expect(await loadRecords(projectRoot)).toHaveLength(1);

    const urec = await addUserRecord(
      { type: 'procedure', scope: 'user', text: 'u', createdBy: 't' }, { homeDir });
    const removed = await removeUserRecord(urec.id, { homeDir });
    expect(removed.id).toBe(urec.id);
    expect(await loadUserRecords({ homeDir })).toHaveLength(0);
    // purge tombstones: re-adding the same fingerprint is rejected
    const readd = await mutateMemory(userTarget(), {
      op: 'add',
      payload: { type: 'procedure', scope: 'user', text: 'u2', createdBy: 't',
        sourceFingerprint: urec.source_fingerprint ?? undefined, id: urec.id },
    });
    expect(readd.status).toBe('rejected');

    await saveUserRecords([urec], { homeDir });
    // tombstoned id must not resurrect via restore
    expect(await loadUserRecords({ homeDir })).toHaveLength(0);
  });
});

// FR-001 (C79-01): a fully-deduped restore must be a true no-op — the store
// doc stays byte-identical (no write, no generation bump, zero record loss).
describe('mutateMemory restore — no-op + dedupe semantics (FR-001)', () => {
  const storeBytes = () => fs.readFile(recordsPath());

  it('restore with new unique records appends them and reports added=N', async () => {
    const res = await mutateMemory(projectTarget(), {
      op: 'restore',
      payload: {
        records: [
          { ...addPayload('r-one'), source_fingerprint: 'fp-r1' },
          { ...addPayload('r-two'), source_fingerprint: 'fp-r2' },
        ],
      },
    });
    expect(res.status).toBe('ok');
    expect(res.added).toBe(2);
    const texts = (await loadRecords(projectRoot)).map((r) => r.text);
    expect(texts).toContain('r-one');
    expect(texts).toContain('r-two');
  });

  it('fully-deduped restore re-run leaves records.json byte-identical', async () => {
    const first = await mutateMemory(projectTarget(), {
      op: 'restore',
      payload: {
        records: [
          { ...addPayload('r-one'), source_fingerprint: 'fp-r1' },
          { ...addPayload('r-two'), source_fingerprint: 'fp-r2' },
          { ...addPayload('r-three'), source_fingerprint: 'fp-r3' },
        ],
      },
    });
    expect(first.added).toBe(3);

    const beforeBytes = await storeBytes();
    const beforeGen = (await readRecordStore(recordsPath())).generation;

    const second = await mutateMemory(projectTarget(), {
      op: 'restore',
      payload: {
        records: [
          { ...addPayload('r-one'), source_fingerprint: 'fp-r1' },
          { ...addPayload('r-two'), source_fingerprint: 'fp-r2' },
          { ...addPayload('r-three'), source_fingerprint: 'fp-r3' },
        ],
      },
    });
    expect(second.status).toBe('ok');
    expect(second.added).toBe(0);

    // The no-op branch must skip writeRecordStore entirely: identical bytes,
    // unbumped generation, all three original records still present.
    expect(await storeBytes()).toEqual(beforeBytes);
    expect((await readRecordStore(recordsPath())).generation).toBe(beforeGen);
    expect(await loadRecords(projectRoot)).toHaveLength(3);
  });

  it('partially-deduped restore appends only the new records', async () => {
    await mutateMemory(projectTarget(), {
      op: 'restore',
      payload: {
        records: [
          { ...addPayload('r-one'), source_fingerprint: 'fp-r1' },
          { ...addPayload('r-two'), source_fingerprint: 'fp-r2' },
        ],
      },
    });
    const before = await loadRecords(projectRoot);

    const res = await mutateMemory(projectTarget(), {
      op: 'restore',
      payload: {
        records: [
          { ...addPayload('r-one-dup'), source_fingerprint: 'fp-r1' },
          { ...addPayload('r-two-dup'), source_fingerprint: 'fp-r2' },
          { ...addPayload('r-new'), source_fingerprint: 'fp-r4' },
        ],
      },
    });
    expect(res.status).toBe('ok');
    expect(res.added).toBe(1);

    const after = await loadRecords(projectRoot);
    expect(after).toHaveLength(3);
    // Existing records untouched — same ids, same text.
    expect(after.slice(0, 2)).toEqual(before);
    expect(after.map((r) => r.text)).toContain('r-new');
    expect(after.map((r) => r.text)).not.toContain('r-one-dup');
    expect(after.map((r) => r.text)).not.toContain('r-two-dup');
  });
});

// W3-F6: patternCandidates on the legacy project file grew without bound —
// resolved entries were never evicted. On write, candidates are pruned by
// age (resolved older than memory.archiveAfterDays drop) then capped at
// memory.maxPatternCandidates, evicting resolved-before-pending, oldest first.
describe('legacy patternCandidates pruning (W3-F6)', () => {
  const projectFile = () =>
    path.join(buildRuntimePaths(projectRoot).projectsDir, 'demo.json');
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  async function seedLegacy(candidates, maxPatternCandidates = 3) {
    await writeConfig({
      memoryV2: { enabled: false },
      memory: { maxPatternCandidates, archiveAfterDays: 30 },
    });
    await fs.mkdir(buildRuntimePaths(projectRoot).projectsDir, { recursive: true });
    await fs.writeFile(projectFile(), JSON.stringify({
      id: 'demo', name: 'demo', conventions: [], sessions: [],
      patternCandidates: candidates,
    }));
  }

  it('cap evicts resolved-before-pending oldest-first; aged resolved drop (W3-F6)', async () => {
    const { proposePatternCandidate } = await import('../../src/core/memory/store.js');
    await seedLegacy([
      { id: 'pc_old_res', text: 'ancient resolved', status: 'approved', detectedAt: now - 40 * DAY },
      { id: 'pc_old_pen', text: 'ancient pending', status: 'pending', detectedAt: now - 40 * DAY },
      { id: 'pc_res1', text: 'res1', status: 'rejected', detectedAt: now - 10 * DAY },
      { id: 'pc_res2', text: 'res2', status: 'approved', detectedAt: now - 9 * DAY },
      { id: 'pc_pen1', text: 'pen1', status: 'pending', detectedAt: now - 8 * DAY },
    ]);

    const entry = await proposePatternCandidate(projectRoot, 'demo', { text: 'fresh rule' });

    const saved = JSON.parse(await fs.readFile(projectFile(), 'utf8'));
    const ids = saved.patternCandidates.map((c) => c.id);
    expect(ids).toHaveLength(3);
    expect(ids).not.toContain('pc_old_res');
    expect(ids).not.toContain('pc_res1');
    expect(ids).not.toContain('pc_res2');
    // Pending entries outlive resolved ones under the cap.
    expect(ids).toContain('pc_old_pen');
    expect(ids).toContain('pc_pen1');
    expect(ids).toContain(entry.id);
  });

  it('runProjectHygiene prunes candidates too', async () => {
    const { runProjectHygiene } = await import('../../src/core/memory/store.js');
    await seedLegacy([
      { id: 'pc_a', text: 'a', status: 'approved', detectedAt: now - 100 * DAY },
      { id: 'pc_b', text: 'b', status: 'rejected', detectedAt: now - 5 * DAY },
      { id: 'pc_c', text: 'c', status: 'pending', detectedAt: now - 4 * DAY },
      { id: 'pc_d', text: 'd', status: 'approved', detectedAt: now - 3 * DAY },
    ], 2);

    await runProjectHygiene(projectRoot, 'demo');

    const saved = JSON.parse(await fs.readFile(projectFile(), 'utf8'));
    const ids = saved.patternCandidates.map((c) => c.id);
    expect(ids).toHaveLength(2);
    expect(ids).toContain('pc_c'); // pending outlives resolved under the cap
    expect(ids).toContain('pc_d');
  });
});
