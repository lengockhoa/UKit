// Memory v2 store — SPEC §3.
// Single atomic JSON document at <memoryRoot>/v2/records.json
// ({ schemaVersion: 2, records: [...] }); writes via fileOps.writeJson (tmp+rename).
// Read ops call ensureMigrated() first so every consumer triggers the lazy
// v1→v2 migration (SPEC §4); migrate.js is lazy-imported to break the
// storeV2↔migrate import cycle. The record-document read/write core lives in
// recordStore.js (FR-007) so the user-level store (userMemory.js) shares it
// without the migration flow; all public mutations route through
// mutateMemory (mutateMemory.js) — the single guarded write entry.

import { buildRuntimePaths } from '../runtimePaths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { createRecord, normalizeRecord } from './records.js';
import {
  readRecordStore,
  isRawRecord,
} from './recordStore.js';
import { mutateMemory } from './mutateMemory.js';

// Per-process memoization for ensureMigrated — one in-flight migration per
// projectRoot. The PROMISE is cached (not a done-flag): concurrent callers
// during a migration must await the same run — a done-flag set up front let
// a second reader see an empty store mid-migration, and a writer could create
// records.json which the in-flight migration then clobbered.
const migrationPromises = new Map();



async function ensureMigrated(projectRoot, { homeDir } = {}) {
  // Keyed on root+home: the registry consulted for alias-collision checks is
  // per-home, so identical roots under different homes must not share an
  // in-flight migration.
  const key = `${String(projectRoot)}::${String(homeDir ?? '')}`;
  const existing = migrationPromises.get(key);
  if (existing) {
    await existing.promise;
    return { inFlight: true, failed: existing.failed };
  }

  const entry = { promise: null, failed: false };
  entry.promise = (async () => {
    try {
      const config = await loadRuntimeConfig(projectRoot, { homeDir });
      if (config?.memoryV2?.autoMigrate === false) return;

      const migrate = await import('./migrate.js');
      // needsMigration checks the marker — NOT records.json. Gating on
      // records.json stranded v1 data forever whenever the file existed
      // without the marker (a pre-migration write, a crashed first run).
      if (await migrate.needsMigration(projectRoot)) {
        await migrate.runMigration(projectRoot, { homeDir });
      }
    } catch {
      // Lazy migration is best-effort: a failed auto-run must not break reads.
      entry.failed = true;
    }
  })();
  migrationPromises.set(key, entry);
  try {
    await entry.promise;
  } finally {
    migrationPromises.delete(key);
  }
  return { inFlight: false, failed: entry.failed };
}

/**
 * loadRecordsDetailed(projectRoot) → { state, records }
 * Typed loader states (M01-03): 'disabled' (memoryV2.enabled===false),
 * 'migrating' (auto-migration in-flight or failed), otherwise the
 * readRecordStore state ('ok'|'empty'|'missing'|'corrupt').
 */
export async function loadRecordsDetailed(projectRoot, { homeDir } = {}) {
  try {
    const config = await loadRuntimeConfig(projectRoot, { homeDir });
    if (config?.memoryV2?.enabled === false) {
      return { state: 'disabled', records: [] };
    }
  } catch {
    // unreadable config → default enabled, keep going
  }
  const migration = await ensureMigrated(projectRoot, { homeDir });
  if (migration.failed) {
    return { state: 'migrating', records: [] };
  }
  // inFlight callers awaited the same migration promise — it has completed,
  // so fall through and read the store like a normal caller.
  const { records, state, generation } = await readStore(projectRoot);
  return { state, records, generation };
}

/**
 * loadRecords(projectRoot) → record[] — tolerant: invalid entries skipped.
 */
export async function loadRecords(projectRoot, { homeDir } = {}) {
  const { records } = await loadRecordsDetailed(projectRoot, { homeDir });
  return records;
}

async function readStore(projectRoot) {
  const paths = buildRuntimePaths(projectRoot);
  return readRecordStore(paths.memoryV2RecordsPath);
}

/**
 * saveRecords(projectRoot, records) → void — explicit restore path
 * (mutateMemory op:'restore'); drops unrecoverable entries.
 */
export async function saveRecords(projectRoot, records, { homeDir } = {}) {
  await ensureMigrated(projectRoot, { homeDir });
  const res = await mutateMemory(
    { kind: 'project', projectRoot, homeDir },
    { op: 'restore', payload: { records } },
  );
  if (res.status === 'rejected' || res.status === 'conflict' || res.status === 'corrupt') {
    throw new Error(`saveRecords: restore ${res.status} — ${res.reason ?? 'no detail'}`);
  }
}

/**
 * addRecord(projectRoot, recordInput) → record
 * Accepts either createRecord-style input or a full raw record (normalized).
 * Runs ensureMigrated first — a first v2 write must not create records.json
 * ahead of the v1→v2 migration and strand legacy data.
 */
export async function addRecord(projectRoot, recordInput, { homeDir } = {}) {
  const record = isRawRecord(recordInput)
    ? normalizeRecord(recordInput)
    : createRecord(recordInput);
  if (!record) {
    throw new Error('addRecord: input could not be normalized into a valid record');
  }
  await ensureMigrated(projectRoot, { homeDir });
  const res = await mutateMemory(
    { kind: 'project', projectRoot, homeDir },
    { op: 'add', payload: record },
  );
  if (res.status === 'ok' || res.status === 'duplicate') return res.record ?? record;
  if (res.status === 'disabled') return record;
  throw new Error(`addRecord: ${res.status} — ${res.reason ?? 'no detail'}`);
}

/**
 * updateRecord(projectRoot, id, patch) → record | null
 */
export async function updateRecord(projectRoot, id, patch = {}, { homeDir } = {}) {
  await ensureMigrated(projectRoot, { homeDir });
  const res = await mutateMemory(
    { kind: 'project', projectRoot, homeDir },
    { op: 'update', payload: { id, patch } },
  );
  if (res.status === 'ok') return res.record;
  if (res.status === 'not-found' || res.status === 'disabled') return null;
  throw new Error(`updateRecord: ${res.status} — ${res.reason ?? 'no detail'}`);
}

/**
 * getRecord(projectRoot, id) → record | null
 */
export async function getRecord(projectRoot, id, { homeDir } = {}) {
  await ensureMigrated(projectRoot, { homeDir });
  const { records } = await readStore(projectRoot);
  return records.find((r) => r.id === id) ?? null;
}

/**
 * queryRecords(projectRoot, { type?, scope?, status?, projectId?, homeDir? }) → record[]
 */
export async function queryRecords(projectRoot, { type, scope, status, projectId, homeDir } = {}) {
  const records = await loadRecords(projectRoot, { homeDir });
  return records.filter((r) => (type == null || r.type === type)
    && (scope == null || r.scope === scope)
    && (status == null || r.status === status)
    && (projectId == null || r.project_id === projectId));
}

/**
 * stats(projectRoot) → { total, byType, byStatus, invalidSkipped }
 */
export async function stats(projectRoot, { homeDir } = {}) {
  await ensureMigrated(projectRoot, { homeDir });
  const { records, invalidSkipped } = await readStore(projectRoot);
  const byType = {};
  const byStatus = {};
  for (const r of records) {
    byType[r.type] = (byType[r.type] ?? 0) + 1;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  }
  return { total: records.length, byType, byStatus, invalidSkipped };
}
