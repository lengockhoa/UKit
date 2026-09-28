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
  applyOverlay,
  registerOverlay,
  rollbackOverlay,
  listOverlays,
} from '../../src/core/memory/deltaOverlays.js';
import {
  observeLearningSignal,
  maybeCreateCandidate,
} from '../../src/core/memory/learningCandidates.js';
import { resolvePatternCandidate } from '../../src/core/memory/store.js';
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
const CONFIG_REL = path.join('.ukit', 'storage', 'config.json');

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

async function writeConfig(learning) {
  await writeJson(CONFIG_REL, { learning });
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

const basePolicy = () => ({
  contract: 'routing-policy',
  version: 'v3',
  rules: { maxTokens: 320, mode: 'safe', fallback: 'legacy' },
});

const overlay = (extra = {}) => ({
  overlayVersion: 1,
  id: 'ov_audit_1',
  scope: 'project',
  baseContract: 'routing-policy',
  baseVersion: 'v3',
  operations: [{ op: 'replace-field', field: 'rules.maxTokens', value: 512 }],
  enabled: true,
  status: 'approved',
  ...extra,
});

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
// §Test Case 4 — deltaOverlays rollback after conflicting apply restores base
// ---------------------------------------------------------------------------
describe('case 4: rollback after conflicting apply restores exact prior state', () => {
  it('conflict apply mutates nothing; rollback expires the overlay; base deep-equals prior', async () => {
    await writeConfig({ overlays: { stage: 'shadow' } });
    const base = basePolicy();
    const snapshot = structuredClone(base);
    const ov = overlay({ baseVersion: 'v3' });
    await registerOverlay(tmpDir, ov);

    // Force a conflict: base moved to v4 while overlay still targets v3.
    const moved = { ...base, version: 'v4' };
    const conflict = await applyOverlay(moved, ov, { projectRoot: tmpDir });
    expect(conflict.status).toBe('conflict');
    expect(conflict.patched).toBeUndefined();
    expect(moved).toEqual({ ...snapshot, version: 'v4' });

    const stored = (await listOverlays(tmpDir)).find((o) => o.id === ov.id);
    expect(stored.status).toBe('conflict');

    await rollbackOverlay(tmpDir, ov.id);
    const after = (await listOverlays(tmpDir)).find((o) => o.id === ov.id);
    expect(after.status).toBe('expired');
    expect(after.enabled).toBe(false);

    const reverted = await applyOverlay(base, after);
    expect(reverted.status).toBe('skipped');
    expect(base).toEqual(snapshot);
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

// D4: observeLearningSignal must bound caller-controlled text — records.json
// is a single document; an unbounded signal grows it without limit.
describe('D4: observeLearningSignal bounds caller-controlled fields', () => {
  it('oversized text/meta fields are truncated, proposedDelta stays an object', async () => {
    await writeConfig({ candidates: { stage: 'shadow' } });
    const huge = 'x'.repeat(5000);
    const record = await observeLearningSignal(tmpDir, {
      kind: 'correction',
      text: huge,
      sessionId: `s-${huge}`,
      projectId: 'p1',
      target: huge,
      condition: huge,
      evidenceRef: huge,
      proposedDelta: { field: huge, value: huge },
    });
    expect(record).not.toBeNull();
    expect(record.text.length).toBeLessThan(1024);
    expect(record.meta.signature.length).toBeLessThanOrEqual(600);
    expect(record.meta.sessionId.length).toBeLessThanOrEqual(512);
    expect(record.meta.target.length).toBeLessThanOrEqual(512);
    expect(record.meta.condition.length).toBeLessThanOrEqual(512);
    expect(record.meta.evidenceRef.length).toBeLessThanOrEqual(512);
    expect(typeof record.meta.proposedDelta).toBe('object');
    expect(record.meta.proposedDelta.field.length).toBeLessThanOrEqual(512);
    expect(record.meta.proposedDelta.value.length).toBeLessThanOrEqual(512);
  });
});

// D5: an existing candidate for group A must not starve eligible group B.
describe('D5: maybeCreateCandidate does not starve later eligible groups', () => {
  it('returns the existing candidate for A but still creates one for B', async () => {
    await writeConfig({ candidates: { stage: 'shadow', minOccurrences: 2, minSessions: 2 } });
    const signal = (text, sessionId) => observeLearningSignal(tmpDir, {
      kind: 'correction', text, sessionId, projectId: 'p1',
    });
    await signal('prefer ControlInput', 's1');
    await signal('prefer ControlInput', 's2');
    const first = await maybeCreateCandidate(tmpDir);
    expect(first).not.toBeNull();
    expect(first.meta.status).toBe('proposed');

    await signal('always validate form', 's3');
    await signal('always validate form', 's4');
    const second = await maybeCreateCandidate(tmpDir);
    expect(second).not.toBeNull();
    expect(second.id).not.toBe(first.id);
    expect(second.meta.signature).toContain('always validate form');

    const candidates = (await queryRecords(tmpDir, {}))
      .filter((r) => r.provenance === 'learning-candidate');
    expect(candidates).toHaveLength(2);
  });
});

// D6: overlay path ops must not destroy arrays — setPath/deletePath traverse
// numeric segments instead of clobbering the array into a plain object.
describe('D6: overlay operations preserve arrays', () => {
  it('replace-field on rules.0 patches the element, not the array shape', async () => {
    const base = { contract: 'c', version: 'v1', rules: ['a', 'b'] };
    const result = await applyOverlay(base, overlay({
      baseContract: 'c',
      baseVersion: 'v1',
      operations: [{ op: 'replace-field', field: 'rules.0', value: 'strict' }],
    }));
    expect(result.status).toBe('applied');
    expect(result.patched.rules).toEqual(['strict', 'b']);
    expect(base.rules).toEqual(['a', 'b']);
  });

  it('suppress on items.1 removes the element', async () => {
    const base = { contract: 'c', version: 'v1', items: ['a', 'b', 'c'] };
    const result = await applyOverlay(base, overlay({
      baseContract: 'c',
      baseVersion: 'v1',
      operations: [{ op: 'suppress', field: 'items.1' }],
    }));
    expect(result.status).toBe('applied');
    expect(result.patched.items).toEqual(['a', 'c']);
  });
});

// D7: resolvePatternCandidate must only match candidate records — an overlay
// record whose meta.id collides must not be promoted into a project_rule.
describe('D7: resolvePatternCandidate ignores non-candidate records', () => {
  it('an overlay record id is not resolvable as a pattern candidate', async () => {
    await writeConfig({ overlays: { stage: 'shadow' } });
    const ov = overlay({ id: 'ov_collision', projectId: 'p1' });
    await registerOverlay(tmpDir, ov);

    await expect(resolvePatternCandidate(tmpDir, 'p1', 'ov_collision', 'approve'))
      .rejects.toThrow(/not found/i);

    const stored = (await listOverlays(tmpDir)).find((o) => o.id === 'ov_collision');
    expect(stored).toBeDefined();
    const records = await queryRecords(tmpDir, {});
    const overlayRecord = records.find((r) => r.meta?.id === 'ov_collision');
    expect(overlayRecord.type).toBe('derived_fact');
    expect(overlayRecord.status).not.toBe('archived');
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
