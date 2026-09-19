// Memory v2 store — SPEC §3.
// Single atomic JSON document at <memoryRoot>/v2/records.json
// ({ schemaVersion: 2, records: [...] }); writes via fileOps.writeJson (tmp+rename).
// Read ops call ensureMigrated() first so every consumer triggers the lazy
// v1→v2 migration (SPEC §4); migrate.js is lazy-imported to break the
// storeV2↔migrate import cycle (runMigration writes via saveRecords).

import fs from 'node:fs/promises';
import { buildRuntimePaths } from '../runtimePaths.js';
import { readJsonIfExists, writeJson } from '../fileOps.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { createRecord, normalizeRecord } from './records.js';

const SCHEMA_VERSION = 2;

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

function isRawRecord(input) {
  return input && typeof input === 'object' && typeof input.id === 'string'
    && typeof input.status === 'string';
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
  let doc;
  try {
    doc = await readJsonIfExists(paths.memoryV2RecordsPath);
  } catch {
    return { records: [], invalidSkipped: 1 };
  }
  if (!doc) return { records: [], invalidSkipped: 0 };

  const rawRecords = Array.isArray(doc.records) ? doc.records : [];
  const records = [];
  let invalidSkipped = Array.isArray(doc.records) ? 0 : 1;
  for (const raw of rawRecords) {
    const normalized = normalizeRecord(raw);
    if (normalized) records.push(normalized);
    else invalidSkipped += 1;
  }
  return { records, invalidSkipped };
}

/**
 * saveRecords(projectRoot, records) → void — atomic write; drops unrecoverable entries.
 */
export async function saveRecords(projectRoot, records) {
  const paths = buildRuntimePaths(projectRoot);
  const normalized = (Array.isArray(records) ? records : [])
    .map((raw) => normalizeRecord(raw))
    .filter(Boolean);
  await writeJson(paths.memoryV2RecordsPath, {
    schemaVersion: SCHEMA_VERSION,
    records: normalized,
  });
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

const PATCHABLE_FIELDS = ['type', 'scope', 'text', 'provenance', 'confidence',
  'valid_until', 'status', 'project_id', 'meta', 'source_fingerprint'];

/**
 * updateRecord(projectRoot, id, patch) → record | null
 */
export async function updateRecord(projectRoot, id, patch = {}) {
  await ensureMigrated(projectRoot);
  const { records } = await readStore(projectRoot);
  const index = records.findIndex((r) => r.id === id);
  if (index === -1) return null;

  const next = { ...records[index] };
  for (const field of PATCHABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) {
      next[field] = patch[field];
    }
  }
  const normalized = normalizeRecord(next);
  if (!normalized) {
    throw new Error(`updateRecord: patch produces an invalid record (id ${id})`);
  }
  records[index] = normalized;
  await saveRecords(projectRoot, records);
  return normalized;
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
