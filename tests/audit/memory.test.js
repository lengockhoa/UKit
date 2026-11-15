// TASK-006 audit tests — core memory subsystem (src/core/memory/*.js).
//
// §Test Cases 1–5 plus one regression test per defect fixed during the audit.
// Defects are numbered D1..D8 and cross-referenced in the Executor Report.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  addRecord,
  loadRecords,
  saveRecords,
  queryRecords,
} from '../../src/core/memory/storeV2.js';
import { needsMigration, runMigration } from '../../src/core/memory/migrate.js';
import {
  resolvePatternCandidate,
  listPendingPatternCandidates,
  listMemoryItems,
  exportMemory,
} from '../../src/core/memory/store.js';
import {
  addUserRecord,
  loadUserRecords,
  removeUserRecord,
} from '../../src/core/memory/userMemory.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

let tmpDir;
const memDir = () => path.join(tmpDir, '.ukit', 'storage', 'memory');
const v2Dir = () => path.join(memDir(), 'v2');
const recordsPath = () => path.join(v2Dir(), 'records.json');
const markerPath = () => path.join(v2Dir(), 'migrated-from-v1.json');

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function writeJson(relPath, data) {
  const target = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(data, null, 2));
}


async function seedLegacyCorpus() {
  await writeJson('.ukit/storage/memory/user.json', {
    preferences: { response_style: 'concise' },
    rules: ['quality first'],
    updatedAt: 1713650000000,
  });
  await writeJson('.ukit/storage/memory/projects/p1.json', {
    id: 'p1',
    conventions: ['conventional commits'],
    activeRules: ['no console.log'],
    decisions: [],
    patternCandidates: [],
    sessions: [],
    updatedAt: 1713651000000,
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-memory-'));
  await fs.mkdir(memDir(), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// §Test Case 1 — storeV2 write→read round-trip preserves record fields exactly
// ---------------------------------------------------------------------------
describe('case 1: storeV2 write→read round-trip', () => {
  it('preserves every record field exactly', async () => {
    const created = await addRecord(tmpDir, {
      type: 'derived_fact',
      scope: 'repo',
      text: 'uses vitest',
      provenance: 'audit',
      sourceFingerprint: 'fp-1',
      confidence: 0.8,
      createdBy: 'audit',
      projectId: 'p1',
      validUntil: Date.now() + 60_000,
      meta: { nested: { a: [1, 2] }, flag: true },
    });
    const loaded = await loadRecords(tmpDir);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toEqual(created);
  });
});

// ---------------------------------------------------------------------------
// §Test Case 2 — concurrent recordStore appends lose no update (D1)
// ---------------------------------------------------------------------------
describe('case 2 / D1: concurrent addRecord appends', () => {
  it('N parallel appends → all N records present, file stays valid JSON', async () => {
    const N = 24;
    await Promise.all(
      Array.from({ length: N }, (_, i) => addRecord(tmpDir, {
        type: 'derived_fact',
        scope: 'repo',
        text: `concurrent record ${i}`,
        provenance: 'audit',
        createdBy: 'audit',
      })),
    );

    const doc = JSON.parse(await fs.readFile(recordsPath(), 'utf8'));
    expect(doc.schemaVersion).toBe(2);
    expect(doc.records).toHaveLength(N);
    const loaded = await loadRecords(tmpDir);
    expect(loaded).toHaveLength(N);
    expect(new Set(loaded.map((r) => r.text)).size).toBe(N);
  });
});

// ---------------------------------------------------------------------------
// §Test Case 3 — migrate with a corrupt record: skip is reported, rest migrate (D3)
// ---------------------------------------------------------------------------
describe('case 3 / D3: migration over corrupt legacy files', () => {
  it('corrupt project file is skipped+reported; valid files still migrate', async () => {
    await writeJson('.ukit/storage/memory/projects/good1.json', {
      id: 'good1', conventions: ['c1'], activeRules: [], decisions: [], patternCandidates: [],
    });
    await writeJson('.ukit/storage/memory/projects/good2.json', {
      id: 'good2', conventions: ['c2'], activeRules: [], decisions: [], patternCandidates: [],
    });
    const badPath = path.join(memDir(), 'projects', 'bad.json');
    await fs.writeFile(badPath, '{ not valid json !!!');

    const result = await runMigration(tmpDir);
    expect(result.migrated).toBe(2);
    expect(result.skipped).toBeGreaterThanOrEqual(1);
    expect(result.corruptFiles).toBe(1);
    expect(result.corrupt).toContain('bad.json');

    const records = await loadRecords(tmpDir);
    expect(records.map((r) => r.project_id).sort()).toEqual(['good1', 'good2']);
    // C90-02: while ANY legacy file stays corrupt the marker is withheld —
    // needsMigration stays true so the file is never silently abandoned.
    expect(await pathExists(markerPath())).toBe(false);
    expect(await needsMigration(tmpDir)).toBe(true);
  });

  it('a store whose only legacy file is corrupt still reports the skip', async () => {
    const badPath = path.join(memDir(), 'projects', 'bad.json');
    await fs.mkdir(path.dirname(badPath), { recursive: true });
    await fs.writeFile(badPath, 'not-json');

    expect(await needsMigration(tmpDir)).toBe(true);
    const result = await runMigration(tmpDir);
    expect(result.migrated).toBe(0);
    expect(result.skipped).toBeGreaterThanOrEqual(1);
    expect(result.corruptFiles).toBe(1);
    expect(await pathExists(markerPath())).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// §Test Case 5 — per-defect regression tests
// ---------------------------------------------------------------------------

// D2: addRecord on a legacy-only store must trigger migration first — a first
// v2 write must not create records.json and permanently strand v1 data.
describe('D2: addRecord triggers lazy migration before writing', () => {
  it('first v2 write on a v1 store migrates legacy data, then appends', async () => {
    await seedLegacyCorpus();
    const added = await addRecord(tmpDir, {
      type: 'derived_fact',
      scope: 'repo',
      text: 'brand new fact',
      provenance: 'audit',
      createdBy: 'audit',
    });
    const records = await loadRecords(tmpDir);
    // 2 user rules→1 + 1 pref + 1 convention + 1 activeRule = 4 migrated + 1 new
    expect(records).toHaveLength(5);
    expect(records.some((r) => r.id === added.id)).toBe(true);
    expect(records.some((r) => r.text === 'quality first')).toBe(true);
    expect(records.some((r) => r.text === 'conventional commits')).toBe(true);
  });
});

// D9 (folded into D2 fix): concurrent readers during an in-flight migration
// must await the same migration instead of reading an empty store.
describe('D2b: concurrent loadRecords during migration see migrated data', () => {
  it('parallel loadRecords calls both return migrated records', async () => {
    await seedLegacyCorpus();
    const [a, b] = await Promise.all([loadRecords(tmpDir), loadRecords(tmpDir)]);
    expect(a.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
  });
});

// D7: resolvePatternCandidate must only match candidate records — a record from
// a retired writer (3.5.6 removed deltaOverlays/learningCandidates, but user
// stores may still hold 'delta-overlay' records) whose meta.id collides must
// not be promoted into a project_rule.
describe('D7: resolvePatternCandidate ignores non-candidate records', () => {
  it('a legacy delta-overlay record id is not resolvable as a pattern candidate', async () => {
    await addRecord(tmpDir, {
      type: 'derived_fact',
      scope: 'repo',
      text: 'overlay: replace rules.maxTokens',
      provenance: 'delta-overlay',
      createdBy: 'delta-overlay',
      projectId: 'p1',
      meta: { id: 'ov_collision', status: 'approved', enabled: true },
    });

    await expect(resolvePatternCandidate(tmpDir, 'p1', 'ov_collision', 'approve'))
      .rejects.toThrow(/not found/i);

    const records = await queryRecords(tmpDir, {});
    const overlayRecord = records.find((r) => r.meta?.id === 'ov_collision');
    expect(overlayRecord.type).toBe('derived_fact');
    expect(overlayRecord.status).not.toBe('archived');
  });
});

// 3.5.6: records written by the removed writers must stay readable. Reading,
// listing, exporting and recall over delta-overlay / learning-observation /
// learning-candidate provenance must not throw, and a stored learning
// candidate still resolves through the live approve/reject path.
describe('legacy records from removed writers stay readable (3.5.6)', () => {
  const seed = (provenance, extra = {}) => addRecord(tmpDir, {
    type: 'derived_fact',
    scope: 'repo',
    text: `legacy ${provenance} record`,
    provenance,
    createdBy: provenance,
    projectId: 'p1',
    ...extra,
  });

  it('query, list, export and pending-candidate listing survive all three provenances', async () => {
    await seed('learning-observation', { meta: { signature: 'sig', sessionId: 's1' } });
    await seed('delta-overlay', { meta: { id: 'ov_x', status: 'approved' } });
    const cand = await seed('learning-candidate', {
      meta: { id: 'lc_x', status: 'proposed', proposalType: 'rule' },
    });

    const records = await queryRecords(tmpDir, {});
    expect(records.map((r) => r.provenance).sort()).toEqual(
      ['delta-overlay', 'learning-candidate', 'learning-observation'],
    );
    await expect(listMemoryItems(tmpDir)).resolves.toBeDefined();
    await expect(exportMemory(tmpDir)).resolves.toBeDefined();

    const pending = await listPendingPatternCandidates(tmpDir, 'p1');
    expect(pending.map((p) => p.id)).toContain('lc_x');

    const resolved = await resolvePatternCandidate(tmpDir, 'p1', cand.meta.id, 'approve');
    expect(resolved.status).toBe('approved');
  });
});

// D8: re-running migration with the marker removed must merge, not clobber,
// records written after the first migration.
describe('D8: runMigration merges into an existing v2 store', () => {
  it('records added after a marker-less re-run survive', async () => {
    await seedLegacyCorpus();
    await runMigration(tmpDir);

    // Plant a post-migration record directly (saveRecords bypasses migration).
    const existing = await loadRecords(tmpDir);
    await saveRecords(tmpDir, [...existing, {
      id: 'mem_abcdef012345',
      type: 'derived_fact',
      scope: 'repo',
      text: 'post-migration sentinel',
      provenance: 'audit',
      source_fingerprint: 'sentinel-fp',
      confidence: 1,
      created_by: 'audit',
      created_at: Date.now(),
      valid_until: null,
      status: 'active',
      project_id: null,
      meta: {},
    }]);

    // Marker deleted AFTER the reads above — a lazy ensureMigrated during
    // loadRecords would otherwise re-run migration and rewrite it first.
    await fs.rm(markerPath(), { force: true });

    const result = await runMigration(tmpDir);
    // ST-003 (FR-001 contract): a fully-merged corpus restores as a no-op —
    // migrated=0 is legitimate, not a regression. The real invariant is that
    // the sentinel + legacy records survive the re-run untouched.
    expect(result.migrated).toBeGreaterThanOrEqual(0);
    const records = await loadRecords(tmpDir);
    expect(records.some((r) => r.text === 'post-migration sentinel')).toBe(true);
    expect(records.some((r) => r.text === 'quality first')).toBe(true);
  });
});

// D10 (R4.5 fix round 1): `memory --user forget` used to do an unlocked
// loadUserRecords → filter → saveUserRecords RMW — a concurrent addUserRecord
// was silently clobbered (the same lost-update class as D1). removeUserRecord
// must serialize the removal under the store lock.
describe('D10: removeUserRecord serializes forget under the store lock', () => {
  const homeDir = () => path.join(tmpDir, 'home');

  it('concurrent forget + add does not lose the add', async () => {
    const doomed = await addUserRecord(
      { type: 'procedure', scope: 'user', text: 'doomed record', createdBy: 'audit' },
      { homeDir: homeDir() },
    );

    const N = 8;
    const [removed, ...added] = await Promise.all([
      removeUserRecord(doomed.id, { homeDir: homeDir() }),
      ...Array.from({ length: N }, (_, i) => addUserRecord(
        { type: 'procedure', scope: 'user', text: `concurrent add ${i}`, createdBy: 'audit' },
        { homeDir: homeDir() },
      )),
    ]);

    expect(removed).toMatchObject({ id: doomed.id });
    const records = await loadUserRecords({ homeDir: homeDir() });
    expect(records).toHaveLength(N);
    expect(records.some((r) => r.id === doomed.id)).toBe(false);
    for (const record of added) {
      expect(records.some((r) => r.id === record.id)).toBe(true);
    }
  });

  it('returns null when the id is absent and leaves the store untouched', async () => {
    const kept = await addUserRecord(
      { type: 'procedure', scope: 'user', text: 'kept record', createdBy: 'audit' },
      { homeDir: homeDir() },
    );
    expect(await removeUserRecord('mem_000000000000', { homeDir: homeDir() })).toBeNull();
    expect(await loadUserRecords({ homeDir: homeDir() })).toEqual([kept]);
  });
});
