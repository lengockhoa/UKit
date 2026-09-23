// Memory v2 store — SPEC §3.
// Single atomic JSON document at <memoryRoot>/v2/records.json
// ({ schemaVersion: 2, records: [...] }); writes via fileOps.writeJson (tmp+rename).
// Read ops call ensureMigrated() first so every consumer triggers the lazy
// v1→v2 migration (SPEC §4); migrate.js is lazy-imported to break the
// storeV2↔migrate import cycle (runMigration writes via saveRecords).
// The record-document read/write core lives in recordStore.js (FR-007) so the
// user-level store (userMemory.js) shares it without the migration flow.

import fs from 'node:fs/promises';
import { buildRuntimePaths } from '../runtimePaths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { createRecord, normalizeRecord } from './records.js';
import {
  readRecordStore,
  writeRecordStore,
  applyRecordPatch,
  isRawRecord,
} from './recordStore.js';

// Per-process memoization for ensureMigrated — one-shot check per projectRoot.
const migratedRoots = new Set();

async function ensureMigrated(projectRoot) {
  const key = String(projectRoot);
  if (migratedRoots.has(key)) return;
  migratedRoots.add(key); // mark first: a failed/again migration must not loop
  try {
    const paths = buildRuntimePaths(projectRoot);
    let recordsExists = false;
    try {
      await fs.access(paths.memoryV2RecordsPath);
      recordsExists = true;
    } catch {
      recordsExists = false;
    }
    if (recordsExists) return;

    const config = await loadRuntimeConfig(projectRoot);
    if (config?.memoryV2?.autoMigrate === false) return;

    const migrate = await import('./migrate.js');
    if (await migrate.needsMigration(projectRoot)) {
      await migrate.runMigration(projectRoot);
    }
  } catch {
    // Lazy migration is best-effort: a failed auto-run must not break reads.
  }
}

/**
 * loadRecords(projectRoot) → record[] — tolerant: invalid entries skipped.
 */
export async function loadRecords(projectRoot) {
  await ensureMigrated(projectRoot);
  const { records } = await readStore(projectRoot);
  return records;
}

async function readStore(projectRoot) {
  const paths = buildRuntimePaths(projectRoot);
  return readRecordStore(paths.memoryV2RecordsPath);
}

/**
 * saveRecords(projectRoot, records) → void — atomic write; drops unrecoverable entries.
 */
export async function saveRecords(projectRoot, records) {
  const paths = buildRuntimePaths(projectRoot);
  await writeRecordStore(paths.memoryV2RecordsPath, records);
}

/**
 * addRecord(projectRoot, recordInput) → record
 * Accepts either createRecord-style input or a full raw record (normalized).
 */
export async function addRecord(projectRoot, recordInput) {
  const record = isRawRecord(recordInput)
    ? normalizeRecord(recordInput)
    : createRecord(recordInput);
  if (!record) {
    throw new Error('addRecord: input could not be normalized into a valid record');
  }
  const { records } = await readStore(projectRoot);
  await saveRecords(projectRoot, [...records, record]);
  return record;
}

/**
 * updateRecord(projectRoot, id, patch) → record | null
 */
export async function updateRecord(projectRoot, id, patch = {}) {
  await ensureMigrated(projectRoot);
  const paths = buildRuntimePaths(projectRoot);
  const { records } = await readRecordStore(paths.memoryV2RecordsPath);
  const result = applyRecordPatch(records, id, patch);
  if (!result) return null;
  await writeRecordStore(paths.memoryV2RecordsPath, result.records);
  return result.record;
}

/**
 * getRecord(projectRoot, id) → record | null
 */
export async function getRecord(projectRoot, id) {
  await ensureMigrated(projectRoot);
  const { records } = await readStore(projectRoot);
  return records.find((r) => r.id === id) ?? null;
}

/**
 * queryRecords(projectRoot, { type?, scope?, status?, projectId? }) → record[]
 */
export async function queryRecords(projectRoot, { type, scope, status, projectId } = {}) {
  const records = await loadRecords(projectRoot);
  return records.filter((r) => (type == null || r.type === type)
    && (scope == null || r.scope === scope)
    && (status == null || r.status === status)
    && (projectId == null || r.project_id === projectId));
}

/**
 * stats(projectRoot) → { total, byType, byStatus, invalidSkipped }
 */
export async function stats(projectRoot) {
  await ensureMigrated(projectRoot);
  const { records, invalidSkipped } = await readStore(projectRoot);
  const byType = {};
  const byStatus = {};
  for (const r of records) {
    byType[r.type] = (byType[r.type] ?? 0) + 1;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  }
  return { total: records.length, byType, byStatus, invalidSkipped };
}
