// User-scope memory store — SPEC FR-008.
// Canonical user-level memory API at ~/.ukit/storage/memory/v2/records.json,
// shared across projects. Same v2 record document as the project store but
// with NO v1→v2 migration (the user layer starts at v2). All functions take
// `{homeDir}={}` and resolve paths via buildUserPaths.

import { buildUserPaths } from '../userPaths.js';
import { createRecord, normalizeRecord } from './records.js';
import {
  readRecordStore,
  isRawRecord,
} from './recordStore.js';
import { mutateMemory } from './mutateMemory.js';
import { loadRecords } from './storeV2.js';

function userRecordsPath(homeDir) {
  return buildUserPaths({ homeDir }).memoryV2RecordsPath;
}

/**
 * loadUserRecords({homeDir}={}) → record[] — tolerant: invalid entries skipped.
 */
export async function loadUserRecords({ homeDir } = {}) {
  const { records } = await readRecordStore(userRecordsPath(homeDir));
  return records;
}

/**
 * loadUserRecordsDetailed({homeDir}={}) → { state, records }
 * Typed loader states (M01-03) via readRecordStore: 'ok'|'empty'|'missing'|
 * 'corrupt'. No 'disabled'/'migrating' — the user layer has no v1 migration.
 */
export async function loadUserRecordsDetailed({ homeDir } = {}) {
  const { records, state } = await readRecordStore(userRecordsPath(homeDir));
  return { state, records };
}

/**
 * saveUserRecords(records, {homeDir}={}) → void — atomic write.
 */
export async function saveUserRecords(records, { homeDir } = {}) {
  const res = await mutateMemory(
    { kind: 'user', homeDir },
    { op: 'restore', payload: { records } },
  );
  if (res.status === 'rejected' || res.status === 'conflict' || res.status === 'corrupt') {
    throw new Error(`saveUserRecords: restore ${res.status} — ${res.reason ?? 'no detail'}`);
  }
}

/**
 * addUserRecord(recordInput, {homeDir}={}) → record
 * Accepts either createRecord-style input or a full raw record (normalized).
 */
export async function addUserRecord(recordInput, { homeDir } = {}) {
  const record = isRawRecord(recordInput)
    ? normalizeRecord(recordInput)
    : createRecord(recordInput);
  if (!record) {
    throw new Error('addUserRecord: input could not be normalized into a valid record');
  }
  const res = await mutateMemory(
    { kind: 'user', homeDir },
    { op: 'add', payload: record },
  );
  if (res.status === 'ok' || res.status === 'duplicate') return res.record ?? record;
  throw new Error(`addUserRecord: ${res.status} — ${res.reason ?? 'no detail'}`);
}

/**
 * updateUserRecord(id, patch, {homeDir}={}) → record | null
 */
export async function updateUserRecord(id, patch = {}, { homeDir } = {}) {
  const res = await mutateMemory(
    { kind: 'user', homeDir },
    { op: 'update', payload: { id, patch } },
  );
  if (res.status === 'ok') return res.record;
  if (res.status === 'not-found') return null;
  throw new Error(`updateUserRecord: ${res.status} — ${res.reason ?? 'no detail'}`);
}

/**
 * removeUserRecord(id, {homeDir}={}) → record | null
 * Deletes the record with `id` under the shared store lock — a concurrent
 * add/update cannot be clobbered by the removal. Returns the removed record,
 * or null when the id is absent.
 */
export async function removeUserRecord(id, { homeDir } = {}) {
  const res = await mutateMemory(
    { kind: 'user', homeDir },
    { op: 'purge', payload: { id }, confirmScope: 'user' },
  );
  if (res.status === 'ok') return res.record;
  if (res.status === 'not-found') return null;
  throw new Error(`removeUserRecord: ${res.status} — ${res.reason ?? 'no detail'}`);
}

/**
 * getUserRecord(id, {homeDir}={}) → record | null
 */
export async function getUserRecord(id, { homeDir } = {}) {
  const { records } = await readRecordStore(userRecordsPath(homeDir));
  return records.find((r) => r.id === id) ?? null;
}

/**
 * queryUserRecords({ type?, scope?, status?, projectId? }, {homeDir}={}) → record[]
 */
export async function queryUserRecords({ type, scope, status, projectId } = {}, { homeDir } = {}) {
  const records = await loadUserRecords({ homeDir });
  return records.filter((r) => (type == null || r.type === type)
    && (scope == null || r.scope === scope)
    && (status == null || r.status === status)
    && (projectId == null || r.project_id === projectId));
}

/**
 * userMemoryStats({homeDir}={}) → { total, byType, byStatus, invalidSkipped }
 */
export async function userMemoryStats({ homeDir } = {}) {
  const { records, invalidSkipped } = await readRecordStore(userRecordsPath(homeDir));
  const byType = {};
  const byStatus = {};
  for (const r of records) {
    byType[r.type] = (byType[r.type] ?? 0) + 1;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  }
  return { total: records.length, byType, byStatus, invalidSkipped };
}

/**
 * loadMergedRecords(projectRoot, {homeDir}={}) → record[]
 * Project records ++ user records; the user record wins on id collision.
 */
export async function loadMergedRecords(projectRoot, { homeDir } = {}) {
  const [projectRecords, userRecords] = await Promise.all([
    loadRecords(projectRoot, { homeDir }),
    loadUserRecords({ homeDir }),
  ]);
  const merged = new Map();
  for (const r of projectRecords) merged.set(r.id, r);
  for (const r of userRecords) merged.set(r.id, r);
  return [...merged.values()];
}
