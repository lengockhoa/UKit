// Record-document store core — SPEC §3 / FR-007.
// Path-agnostic read/write of the v2 records document
// ({ schemaVersion: 2, generation: int, tombstones: [...], records: [...] })
// so both the project store (storeV2.js) and the user store (userMemory.js)
// share one implementation. Writes go through fileOps.writeJson (tmp+rename,
// fsync before rename).

import fs from 'node:fs/promises';
import path from 'node:path';

import { copyFileRawExclusive, readJsonIfExists, writeJson, withFileLock } from '../fileOps.js';
import { normalizeRecord } from './records.js';
import { emitMemoryWrite } from './memoryEmit.js';

const SCHEMA_VERSION = 2;
const TOMBSTONE_MAX = 512;

/**
 * Thrown by mutateRecordStore when the on-disk doc is corrupt or carries an
 * unsupported schema. `code` is 'store-corrupt' or 'unsupported-schema';
 * the message carries the quarantine path, never file content.
 */
export class StoreCorruptError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'StoreCorruptError';
    this.code = code;
  }
}

export const PATCHABLE_FIELDS = ['type', 'scope', 'text', 'provenance', 'confidence',
  'valid_until', 'status', 'project_id', 'meta', 'source_fingerprint', 'revision',
  'supersedes', 'superseded_by', 'reason', 'evidence', 'trust_tier'];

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
    return { records: [], invalidSkipped: 1, state: 'corrupt', generation: 0, tombstones: [] };
  }
  if (!doc) return { records: [], invalidSkipped: 0, state: 'missing', generation: 0, tombstones: [] };

  // Newer/foreign schema: never yield records — a newer build may have written
  // fields this build cannot roundtrip (SPEC §14).
  if (typeof doc.schemaVersion !== 'number' || doc.schemaVersion > SCHEMA_VERSION) {
    return { records: [], invalidSkipped: 0, state: 'unsupported-schema', generation: 0, tombstones: [] };
  }

  const rawRecords = Array.isArray(doc.records) ? doc.records : [];
  const records = [];
  const unread = [];
  const storedIds = [];
  let invalidSkipped = Array.isArray(doc.records) ? 0 : 1;
  for (const raw of rawRecords) {
    const normalized = normalizeRecord(raw);
    if (normalized) {
      records.push(normalized);
      storedIds.push(String(raw.id ?? normalized.id));
    } else {
      invalidSkipped += 1;
      if (typeof raw?.id === 'string') unread.push(raw);
    }
  }
  const generation = Number.isInteger(doc.generation) && doc.generation >= 0 ? doc.generation : 0;
  const tombstones = Array.isArray(doc.tombstones) ? doc.tombstones : [];
  // `unread`: records on disk this build cannot read; only forget and purge act on them, by raw id.
  const read = { records, unread, invalidSkipped, state: records.length > 0 ? 'ok' : 'empty', generation, tombstones };
  // The id of records[i] as written on disk (an older spelling reads as a mem_ id).
  return Object.defineProperty(read, 'storedIds', { value: storedIds });
}

/**
 * A record this build reads only in part (a newer UKit sharing the store may have written it): a
 * field it does not know, or a value it had to reset or replace to read the record.
 */
function isForeign(raw, read) {
  return Object.keys(raw).some((key) => !Object.hasOwn(read, key)
    || (raw[key] != null && JSON.stringify(raw[key]) !== JSON.stringify(read[key])));
}

/**
 * The records to persist. What was read only in part keeps its bytes on disk, apart from the fields
 * this write really changed; what could not be read at all stays unless it was tombstoned.
 * `rawPatch` = {rawId: fields} changes such a record in place.
 */
function keepForeign(records, priorRaw, tombstones, rawPatch = {}) {
  const readable = new Map(); // id as read -> [[raw, read]]
  const unread = [];
  for (const raw of priorRaw) {
    if (!raw || typeof raw !== 'object') continue;
    const read = normalizeRecord(raw);
    if (read) {
      if (!readable.has(read.id)) readable.set(read.id, []);
      readable.get(read.id).push([raw, read]);
    } else if (typeof raw.id === 'string' && !isTombstoned({ tombstones }, { id: raw.id })) {
      unread.push(Object.hasOwn(rawPatch, raw.id) ? { ...raw, ...rawPatch[raw.id] } : raw);
    }
  }
  const written = records.map((next) => {
    const [raw, read] = readable.get(next.id)?.shift() ?? [];
    if (!raw || !isForeign(raw, read)) return next;
    // created_at is never patched; reading a value in another form stamps the current time.
    const changed = Object.keys(next).filter((key) => key !== 'created_at'
      && JSON.stringify(next[key]) !== JSON.stringify(read[key]));
    // status and reason only mean something together.
    if (changed.includes('status') || changed.includes('reason')) changed.push('status', 'reason');
    return { ...raw, ...Object.fromEntries(changed.map((key) => [key, next[key]])) };
  });
  return [...written, ...unread];
}

/**
 * writeRecordStore(recordsPath, records, {generation?, tombstones?,
 * telemetry?}) → {generation, recordCount} of the persisted doc.
 * `telemetry` = {projectRoot, config, op} → one metadata-only memory.write
 * record after the rename lands (DF2-FR08); absent → no emit.
 * Atomic write. New entries this build cannot read are dropped; ones already on disk are kept
 * (see keepForeign), as are unknown top-level fields.
 *
 * Generation is strictly monotonic (SPEC §5 FR-005): the persisted value is
 * `max(supplied, on-disk prior) + 1`, so a caller that passes a stale or
 * backwards generation can never regress the doc. The prior re-read is cheap
 * (one stat+parse) and keeps this function safe even when invoked outside
 * mutateRecordStore's lock.
 */
export async function writeRecordStore(recordsPath, records, { generation, tombstones, telemetry, rawPatch } = {}) {
  const normalized = (Array.isArray(records) ? records : [])
    .map((raw) => normalizeRecord(raw))
    .filter(Boolean);
  const prior = await readRecordStore(recordsPath);
  const supplied = Number.isInteger(generation) && generation >= 0 ? generation : 0;
  const baseGeneration = Math.max(supplied, prior.generation);
  const baseTombstones = tombstones === undefined ? prior.tombstones : tombstones;
  const nextTombstones = (Array.isArray(baseTombstones) ? baseTombstones : []).slice(-TOMBSTONE_MAX);
  const nextGeneration = baseGeneration + 1;
  const priorDoc = prior.state === 'ok' || prior.state === 'empty'
    ? await readJsonIfExists(recordsPath).catch(() => null) : null;
  await writeJson(recordsPath, {
    ...priorDoc,
    schemaVersion: SCHEMA_VERSION,
    generation: nextGeneration,
    tombstones: nextTombstones,
    records: keepForeign(normalized, Array.isArray(priorDoc?.records) ? priorDoc.records : [], nextTombstones, rawPatch),
  }, { fsync: true });
  // TASK-007 (DF2-FR08): one memory.write record per persisted doc write,
  // emitted only after the tmp+rename lands. Metadata-only (op, counts,
  // kind buckets, sha256 refs); O(1) no-op when the stage is off and
  // never-throw — telemetry can never fail the write.
  if (telemetry != null) {
    emitMemoryWrite({
      ...telemetry,
      recordCount: normalized.length,
      tombstoneCount: nextTombstones.length,
    });
  }
  return { generation: nextGeneration, recordCount: normalized.length };
}

/**
 * isTombstoned(doc, {id, fingerprint}) → boolean
 * `doc` is a readRecordStore result or any `{ tombstones }` shape. A record
 * matches when its id OR fingerprint equals a tombstone entry.
 */
export function isTombstoned(doc, { id, fingerprint } = {}) {
  const tombstones = Array.isArray(doc?.tombstones) ? doc.tombstones : [];
  return tombstones.some((t) => t != null && typeof t === 'object'
    && ((id !== undefined && t.id === id)
      || (fingerprint !== undefined && t.fingerprint === fingerprint)));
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
 * `mutate(records, prior)` returns:
 *   - null → skip the write entirely (result null);
 *   - { result } → skip the write but return `result` (typed no-op);
 *   - { result, records, tombstones?, postWrite? } → persist records
 *     (tombstones defaults to prior's), then run `postWrite()` inside the
 *     same lock after the doc write (journal appends).
 * Throws when the lock wait expires: a silently dropped mutation would
 * corrupt caller state worse than an error.
 */
export async function mutateRecordStore(recordsPath, mutate, opts = {}) {
  let cause;
  const outcome = await withFileLock(recordsPath, async () => {
    const prior = await readRecordStore(recordsPath);
    let { records } = prior;
    if (prior.state === 'corrupt' || prior.state === 'unsupported-schema') {
      const quarantinePath = await quarantineStoreFile(recordsPath);
      if (prior.state === 'unsupported-schema') {
        // Never proceed empty on a newer-schema doc — that would destroy data
        // written by a newer build. No onCorrupt escape hatch.
        throw new StoreCorruptError(
          'unsupported-schema',
          `mutateRecordStore: unsupported schema in ${recordsPath} — quarantined to ${quarantinePath}`,
        );
      }
      if (opts.onCorrupt !== 'quarantine-empty') {
        throw new StoreCorruptError(
          'store-corrupt',
          `mutateRecordStore: corrupt records doc ${recordsPath} — quarantined to ${quarantinePath}`,
        );
      }
      // Explicit restore path: quarantine preserved the bytes; proceed empty.
      records = [];
    }
    const mutation = await mutate(records, prior);
    if (!mutation) return null;
    if (mutation.records !== undefined) {
      // Generation contract: pass the generation read under THIS lock —
      // writeRecordStore persists prior.generation + 1 (and clamps against
      // the on-disk doc, so a stale caller can never regress it).
      await writeRecordStore(recordsPath, mutation.records, {
        generation: prior.generation,
        tombstones: mutation.tombstones ?? prior.tombstones,
        rawPatch: mutation.rawPatch,
        // Emit contract (TASK-007): the caller supplies the observability
        // binding once ({projectRoot, config}); the subject — the record(s)
        // this write changed — is derived from the mutation's own result so
        // every op emits exactly one record for one persisted write.
        telemetry: opts.telemetry == null ? undefined : {
          ...opts.telemetry,
          subject: mutation.result?.record ?? mutation.result?.records,
        },
      });
      // Test-only crash-injection hook (TASK-002): UKIT_TEST_CRASH_AT=
      // 'post-doc-write' kills the process after the doc rename but before
      // postWrite (journal append), proving crash recovery never duplicates.
      if (process.env.UKIT_TEST_CRASH_AT === 'post-doc-write') process.exit(1);
      if (typeof mutation.postWrite === 'function') await mutation.postWrite();
    }
    return mutation.result ?? null;
  }, { onDrop: (dropped) => { cause = dropped?.cause; } });
  if (outcome === undefined) {
    const why = cause ? `could not write the lock (${cause})` : 'lock wait expired';
    throw new Error(`mutateRecordStore: ${why} for ${recordsPath} — mutation skipped`);
  }
  return outcome;
}

/**
 * Copy the corrupt doc aside for manual review — never overwrite, never
 * delete the original. Exclusive-create destination + 0600 mode (the copy
 * may contain secrets — same boundary as the canonical store, SPEC §14).
 * Best-effort: a failed copy still yields the error path, with the attempted
 * path in the message.
 */
async function quarantineStoreFile(recordsPath) {
  const quarantinePath = path.join(
    path.dirname(recordsPath),
    'quarantine',
    `${path.basename(recordsPath)}-${Date.now()}.json`,
  );
  try {
    // A refused write is retried again and again: one copy per content is enough.
    const bytes = await fs.readFile(recordsPath);
    const names = await fs.readdir(path.dirname(quarantinePath)).catch(() => []);
    for (const name of names.filter((n) => n.startsWith(`${path.basename(recordsPath)}-`))) {
      const kept = path.join(path.dirname(quarantinePath), name);
      if (bytes.equals(await fs.readFile(kept))) return kept;
    }
    await copyFileRawExclusive(recordsPath, quarantinePath);
    await fs.chmod(quarantinePath, 0o600).catch(() => {});
  } catch {
    // Quarantine copy failed — still fail closed; the original stays untouched.
  }
  return quarantinePath;
}
