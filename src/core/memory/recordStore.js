// Record-document store core — SPEC §3 / FR-007.
// Path-agnostic read/write of the v2 records document
// ({ schemaVersion: 2, records: [...] }) so both the project store
// (storeV2.js) and the user store (userMemory.js) share one implementation.
// Writes go through fileOps.writeJson (tmp+rename).

import { readJsonIfExists, writeJson, withFileLock } from '../fileOps.js';
import { normalizeRecord } from './records.js';

const SCHEMA_VERSION = 2;

export const PATCHABLE_FIELDS = ['type', 'scope', 'text', 'provenance', 'confidence',
  'valid_until', 'status', 'project_id', 'meta', 'source_fingerprint'];

export function isRawRecord(input) {
  return input && typeof input === 'object' && typeof input.id === 'string'
    && typeof input.status === 'string';
}

/**
 * readRecordStore(recordsPath) → { records, invalidSkipped, state }
 * Typed states (M01-03): 'missing' (ENOENT/null doc), 'corrupt' (parse
 * failure), 'empty' (parsed, zero usable records), 'ok' (≥1 record).
 * Tolerant: per-record normalizeRecord skip. Read path never writes —
 * corrupt bytes stay byte-identical.
 */
export async function readRecordStore(recordsPath) {
  let doc;
  try {
    doc = await readJsonIfExists(recordsPath);
  } catch {
    return { records: [], invalidSkipped: 1, state: 'corrupt' };
  }
  if (!doc) return { records: [], invalidSkipped: 0, state: 'missing' };

  const rawRecords = Array.isArray(doc.records) ? doc.records : [];
  const records = [];
  let invalidSkipped = Array.isArray(doc.records) ? 0 : 1;
  for (const raw of rawRecords) {
    const normalized = normalizeRecord(raw);
    if (normalized) records.push(normalized);
    else invalidSkipped += 1;
  }
  return { records, invalidSkipped, state: records.length > 0 ? 'ok' : 'empty' };
}

/**
 * writeRecordStore(recordsPath, records) → void
 * Atomic write; drops unrecoverable entries.
 */
export async function writeRecordStore(recordsPath, records) {
  const normalized = (Array.isArray(records) ? records : [])
    .map((raw) => normalizeRecord(raw))
    .filter(Boolean);
  await writeJson(recordsPath, {
    schemaVersion: SCHEMA_VERSION,
    records: normalized,
  });
}

/**
 * applyRecordPatch(records, id, patch) → { record, records } | null
 * Patches PATCHABLE_FIELDS on the record with `id`, re-normalizes, and returns
 * the updated list (caller persists). Throws when the patch is unrecoverable.
 */
export function applyRecordPatch(records, id, patch = {}) {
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
    throw new Error(`applyRecordPatch: patch produces an invalid record (id ${id})`);
  }
  const updated = [...records];
  updated[index] = normalized;
  return { record: normalized, records: updated };
}

/**
 * mutateRecordStore(recordsPath, mutate) → mutate's result | null
 * Serializes a read-modify-write cycle on the records document under the
 * shared file lock (fileOps.withFileLock) so concurrent add/update flows —
 * in-process or across hook processes — never lose each other's writes.
 * `mutate(records)` returns { result, records } to persist, or null to skip
 * the write (e.g. id not found). Throws when the lock wait expires: a
 * silently dropped mutation would corrupt caller state worse than an error.
 */
export async function mutateRecordStore(recordsPath, mutate) {
  const outcome = await withFileLock(recordsPath, async () => {
    const { records } = await readRecordStore(recordsPath);
    const mutation = await mutate(records);
    if (!mutation) return null;
    await writeRecordStore(recordsPath, mutation.records);
    return mutation.result ?? null;
  });
  if (outcome === undefined) {
    throw new Error(`mutateRecordStore: lock wait expired for ${recordsPath} — mutation skipped`);
  }
  return outcome;
}
