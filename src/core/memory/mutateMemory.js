// mutateMemory — single guarded write entry for project + user stores
// (SPEC §5 FR-011..FR-015). Every public write (add/update/archive/forget/
// purge/restore) funnels through here so tombstone checks, optimistic
// version checks, write-guard rejection, and the idempotency journal run
// inside the same locked read-modify-write — no unguarded bypass remains.
//
// Domain failures are typed results, never throws. Lock-timeout and
// unexpected I/O errors still propagate per the mutateRecordStore
// fail-closed contract; StoreCorruptError is caught and mapped to
// {status:'corrupt'} (quarantine already happened inside the lock).

import crypto from 'node:crypto';
import path from 'node:path';

import { readJsonIfExists, writeJson } from '../fileOps.js';
import { buildRuntimePaths } from '../runtimePaths.js';
import { buildUserPaths } from '../userPaths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import {
  mutateRecordStore,
  isTombstoned,
  applyRecordPatch,
  isRawRecord,
  StoreCorruptError,
} from './recordStore.js';
import { createRecord, normalizeRecord, recordIdFor, RECORD_TYPES, RECORD_SCOPES, RECORD_STATUSES } from './records.js';
import { guardWritePayload, redactWritePayload } from './writeGuard.js';
import { classifyWrite, mergeEvidence, REVIEW_QUEUE_MAX } from './writeClassification.js';
import { checkRecordWrite } from './writeGate.js';
import { resolveMemoryStage, appendRolloutReceipt, latencyBandForMs } from './memoryFlags.js';
import { resolveProjectIdentity } from './projectIdentity.js';
import { captureAnchors } from '../../../template_project/.claude/ukit/runtime/memory-validity.mjs';

const JOURNAL_MAX = 256;
const OPS = new Set(['add', 'update', 'archive', 'forget', 'purge', 'restore', 'relocate']);

function sha1(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex');
}

function resolveTarget(target) {
  if (target?.kind === 'project') {
    const paths = buildRuntimePaths(target.projectRoot);
    return { paths, recordsPath: paths.memoryV2RecordsPath };
  }
  if (target?.kind === 'user') {
    const paths = buildUserPaths({ homeDir: target.homeDir });
    return { paths, recordsPath: paths.memoryV2RecordsPath };
  }
  throw new Error(`mutateMemory: unknown target kind ${target?.kind}`);
}

async function readJournal(journalPath) {
  const doc = await readJsonIfExists(journalPath);
  const entries = doc && typeof doc.entries === 'object' && doc.entries ? doc.entries : {};
  return { entries };
}

async function appendJournal(journalPath, key, entry) {
  const journal = await readJournal(journalPath);
  // FIFO cap: delete-then-set reorders the key to newest before trimming.
  delete journal.entries[key];
  journal.entries[key] = entry;
  const keys = Object.keys(journal.entries);
  while (keys.length > JOURNAL_MAX) {
    delete journal.entries[keys.shift()];
  }
  await writeJson(journalPath, journal, { fsync: true });
}

function payloadFingerprint(payload) {
  if (!payload || typeof payload !== 'object') return undefined;
  return payload.source_fingerprint ?? payload.sourceFingerprint
    ?? (typeof payload.text === 'string' ? sha1(payload.text) : undefined);
}

function buildRecord(payload, idempotencyKey) {
  const record = isRawRecord(payload) ? normalizeRecord(payload) : createRecord(payload);
  if (!record) return null;
  if (idempotencyKey) record.meta = { ...record.meta, idem: idempotencyKey };
  return record;
}

function findRecord(records, payload) {
  const id = payload?.id ?? payload?.recordId;
  return id ? records.find((r) => r.id === id) : undefined;
}

/**
 * mutateMemory(target, envelope, {classifyAdd, guard, sink} = {}) → Promise<result>
 * op 'relocate' (payload {ids}): moves records out of the live store without a
 * tombstone, so they stay restorable. `sink(records)` is required and runs
 * inside the lock BEFORE the removal; if it throws, nothing is removed.
 * Result {status:'ok', relocated, remaining}.
 * target = {kind:'project', projectRoot} | {kind:'user', homeDir}
 * envelope = {op, payload?, idempotencyKey?, expectedRevision?,
 *             expectedGeneration?, actor?, confirmScope?}
 * result = {status:'ok'|'conflict'|'rejected'|'duplicate'|'not-found'|
 *           'corrupt'|'disabled'|'review-queue-full', record?, reason?, labels?}
 */
export async function mutateMemory(target, envelope = {}, { classifyAdd, guard, sink } = {}) {
  const { recordsPath, paths } = resolveTarget(target);
  const journalPath = path.join(paths.memoryV2Dir, 'mutation-journal.json');
  const { op, payload, idempotencyKey, expectedRevision, expectedGeneration,
    confirmScope, actor } = envelope;
  if (!OPS.has(op)) {
    return { status: 'rejected', reason: `unknown-op:${String(op)}` };
  }
  if (op === 'relocate' && typeof sink !== 'function') {
    return { status: 'rejected', reason: 'relocate-sink-required' };
  }
  let config = null;
  let receiptStage = null;
  let projectId = null;
  if (target.kind === 'project') {
    try {
      config = await loadRuntimeConfig(target.projectRoot, { homeDir: target.homeDir });
      if (config?.memoryV2?.enabled === false) return { status: 'disabled' };
    } catch {
      // unreadable config → default enabled, keep going
    }
    // M06 rollout flag (SPEC §5 FR-003): writer stage 'off' (incl. killSwitch
    // or an unlisted canary project) disables the write lane entirely —
    // flags only reduce capability. 'shadow' runs the same write and emits
    // a bounded content-free receipt; 'canary'/'default' are live.
    const identity = await resolveProjectIdentity(target.projectRoot, {
      homeDir: target.homeDir, mint: false,
    }).catch(() => null);
    projectId = identity?.projectId ?? null;
    const writerStage = resolveMemoryStage(config, 'writer', { projectId });
    if (writerStage === 'off') {
      return { status: 'disabled', reason: 'rollout-stage' };
    }
    receiptStage = writerStage === 'shadow' ? 'shadow' : null;
  }
  // 3.5.4 write gate (writeGate.js), memory.writeGate: 'strict' (default) | 'off'
  // (false is accepted as off). Strict = evidence + near-duplicate + size, applied
  // to agent writes (envelope.actor 'agent', i.e. the CLI) and to EVERY write to
  // the user store, with or without an actor (it is cross-project, so a duplicate
  // there is the costliest). Other library callers (storeV2, tests, tools) get
  // the size cap only. 'off' disables the whole gate. The user store has no
  // project config, so the CLI passes the project's mode in envelope.writeGate.
  const gateMode = envelope.writeGate !== undefined ? envelope.writeGate : config?.memory?.writeGate;
  const gateOn = gateMode !== false && gateMode !== 'off';
  // The user store has no project root, so file evidence is not required there
  // (writeGate.js skips it); size, secrets and near-duplicates still apply.
  const gateStrict = gateOn && (actor === 'agent' || target.kind === 'user');
  const guardFn = guard ?? ((p) => guardWritePayload(p, { config, projectId }));

  try {
    const startedAt = receiptStage ? Date.now() : 0;
    // Forget and purge act on every record stored under the typed id, including ones this version cannot
    // read (their text is on disk all the same). They refuse only when the typed text could mean records
    // stored under different ids.
    const forgetOrPurge = (records, prior) => {
      const id = String(payload?.id ?? payload?.recordId ?? '');
      const storedId = (i) => prior.storedIds?.[i] ?? records[i].id;
      const found = id ? records.map((record, i) => ({ record, storedId: storedId(i) }))
        .filter((r) => r.storedId === id || r.record.id === id || r.record.id === recordIdFor(id)) : [];
      const storedIds = new Set(found.map((r) => r.storedId));
      const unread = id ? (prior.unread ?? [])
        .filter((r) => r.id === id || storedIds.has(r.id) || r.id === recordIdFor(id) || recordIdFor(r.id) === id) : [];
      for (const r of unread) storedIds.add(r.id);
      const matches = [...found.map((r) => r.record), ...unread.map((r) => ({ ...r, unreadable: true }))];
      if (matches.length === 0) return { result: { status: 'not-found' } };
      if (storedIds.size > 1) {
        // Two ids can read as one; the stored spelling is what tells the listed records apart.
        const listed = [...found.map((r) => ({ ...r.record, storedId: r.storedId })), ...matches.slice(found.length)];
        return { result: { status: 'rejected', reason: 'ambiguous-id', id, matches: listed } };
      }
      if (expectedRevision !== undefined && found[0]?.record.revision !== expectedRevision) {
        return { result: { status: 'conflict', reason: 'revision-mismatch' } };
      }
      const postWrite = idempotencyKey
        ? async () => appendJournal(journalPath, idempotencyKey, { op, recordId: matches[0].id, at: Date.now() })
        : null;

      if (op === 'forget') {
        const forgotten = { status: 'archived', reason: 'forgotten' };
        let next;
        try {
          next = records.map((record) => (found.some((r) => r.record === record)
            ? applyRecordPatch([record], record.id, { ...forgotten, revision: (record.revision ?? 1) + 1 }).record
            : record));
        } catch {
          return { result: { status: 'rejected', reason: 'invalid-record' } };
        }
        const changed = next.find((record, i) => record !== records[i]);
        return {
          result: { status: 'ok', record: changed ?? unread[0], matches },
          records: next,
          rawPatch: Object.fromEntries(unread.map((r) => [r.id, forgotten])),
          postWrite,
        };
      }

      if (target.kind === 'user' && confirmScope !== 'user') {
        return { result: { status: 'rejected', reason: 'scope-confirm-required' } };
      }
      const tombstones = matches.map((r) => ({
        id: r.id,
        fingerprint: r.source_fingerprint ?? (typeof r.text === 'string' ? sha1(r.text) : undefined),
        purged_at: Date.now(),
      }));
      const gone = new Set(found.map((r) => r.record.id));
      return {
        result: { status: 'ok', record: matches[0], matches },
        records: records.filter((r) => !gone.has(r.id)),
        tombstones: [...(prior.tombstones ?? []), ...tombstones],
        postWrite,
      };
    };

    const result = await mutateRecordStore(recordsPath, async (records, prior) => {
      // 2. Idempotency — journal hit or a record already stamped meta.idem.
      if (idempotencyKey) {
        const journal = await readJournal(journalPath);
        const hit = journal.entries[idempotencyKey];
        if (hit) {
          return { result: { status: 'duplicate', record: records.find((r) => r.id === hit.recordId) } };
        }
        const stamped = records.find((r) => r.meta?.idem === idempotencyKey);
        if (stamped) return { result: { status: 'duplicate', record: stamped } };
      }

      // 3. Tombstone check — add/restore must never resurrect purged data.
      if (op === 'add' && isTombstoned(prior, {
        id: payload?.id, fingerprint: payloadFingerprint(payload),
      })) {
        return { result: { status: 'rejected', reason: 'tombstoned' } };
      }

      // 4. Optimistic checks.
      if (expectedGeneration !== undefined && expectedGeneration !== prior.generation) {
        return { result: { status: 'conflict', reason: 'generation-mismatch' } };
      }
      if (op === 'relocate') {
        const wanted = new Set(Array.isArray(payload?.ids) ? payload.ids : []);
        const moving = records.filter((r) => wanted.has(r.id));
        if (moving.length === 0) {
          return { result: { status: 'ok', relocated: 0, remaining: records.length } };
        }
        await sink(moving);
        const keep = records.filter((r) => !wanted.has(r.id));
        return {
          result: { status: 'ok', relocated: moving.length, remaining: keep.length },
          records: keep,
        };
      }
      if (op === 'forget' || op === 'purge') {
        return forgetOrPurge(records, prior);
      }
      const existing = op === 'add' || op === 'restore' ? undefined : findRecord(records, payload);
      if (op !== 'add' && op !== 'restore' && !existing) {
        return { result: { status: 'not-found' } };
      }
      if (expectedRevision !== undefined) {
        if (!existing || existing.revision !== expectedRevision) {
          return { result: { status: 'conflict', reason: 'revision-mismatch' } };
        }
      }

      const postWrite = idempotencyKey
        ? async () => appendJournal(journalPath, idempotencyKey, {
          op, recordId: appliedRecordId, at: Date.now(),
        })
        : null;
      let appliedRecordId;

      // 5-7. Per-op apply.
      if (op === 'add') {
        const classify = classifyAdd ?? ((p, recs) => classifyWrite(p, recs));
        const decision = await classify(payload, records);
        if (decision?.action === 'NOOP') {
          const target = decision.targetId
            ? records.find((r) => r.id === decision.targetId)
            : findRecord(records, payload);
          return { result: { status: 'duplicate', record: target } };
        }
        if (decision?.action === 'REVIEW') {
          const pending = records.filter((r) => r.meta?.review_status === 'pending').length;
          if (pending >= REVIEW_QUEUE_MAX) {
            return { result: { status: 'review-queue-full' } };
          }
        }
        const guarded = guardFn(payload);
        if (guarded && guarded.ok === false) {
          return { result: { status: 'rejected', reason: guarded.reason ?? 'secret-detected', labels: guarded.labels } };
        }
        // REVIEW records must persist even when the candidate itself is
        // malformed (e.g. self-supersede) — strip the offending field so the
        // quarantined record validates instead of crashing the write.
        const recordPayload = decision?.action === 'REVIEW'
          ? { ...payload, supersedes: [] }
          : payload;
        let record;
        try {
          record = buildRecord(recordPayload, idempotencyKey);
        } catch {
          record = null;
        }
        if (!record) return { result: { status: 'rejected', reason: 'invalid-record' } };
        if (decision?.action === 'REVIEW') {
          record.status = 'archived';
          record.meta = { ...record.meta, review_status: 'pending', review_reason: decision.reason };
          appliedRecordId = record.id;
          return { result: { status: 'ok', record, reason: 'review' }, records: [...records, record], postWrite };
        }
        if (gateOn && decision?.action !== 'ENRICH') {
          const gate = await checkRecordWrite({
            record,
            records,
            projectRoot: target.kind === 'project' ? target.projectRoot : null,
            op: 'add',
            strict: gateStrict,
            replaces: decision?.targetIds ?? (decision?.targetId ? [decision.targetId] : []),
          });
          if (!gate.ok) return { result: { status: 'rejected', reason: gate.reason, code: gate.code } };
        }
        if (decision?.action === 'ENRICH' && decision.targetId) {
          const targetRec = records.find((r) => r.id === decision.targetId);
          if (targetRec) {
            const patched = applyRecordPatch(records, targetRec.id, {
              evidence: mergeEvidence(targetRec.evidence, record.evidence),
              revision: (targetRec.revision ?? 1) + 1,
            });
            appliedRecordId = patched.record.id;
            return {
              result: { status: 'ok', record: patched.record, reason: 'enriched' },
              records: patched.records,
              postWrite,
            };
          }
        }
        if (decision?.action === 'SUPERSEDE') {
          const targetIds = decision.targetIds
            ?? (decision.targetId ? [decision.targetId] : []);
          let next = records;
          for (const id of targetIds) {
            const patched = applyRecordPatch(next, id, {
              status: 'archived', superseded_by: record.id, reason: 'superseded',
            });
            if (patched) next = patched.records;
          }
          appliedRecordId = record.id;
          return { result: { status: 'ok', record }, records: [...next, record], postWrite };
        }
        appliedRecordId = record.id;
        return { result: { status: 'ok', record }, records: [...records, record], postWrite };
      }

      if (op === 'update' || op === 'archive') {
        const patch = op === 'update' ? { ...(payload?.patch ?? payload) } : { status: 'archived' };
        delete patch.id;
        // normalizeRecord coerces an unknown scope to 'repo' and archives an unknown status, so a typo in
        // `--scope`/`--status` was reported as "Updated" while silently changing something else.
        if ((patch.status != null && !RECORD_STATUSES.includes(patch.status))
          || (patch.type != null && !RECORD_TYPES.includes(patch.type))
          || (patch.scope != null && !RECORD_SCOPES.includes(patch.scope))) {
          return { result: { status: 'rejected', reason: 'invalid-record' } };
        }
        const guarded = op === 'update' ? guardFn(patch) : { ok: true };
        if (guarded && guarded.ok === false) {
          return { result: { status: 'rejected', reason: guarded.reason ?? 'secret-detected', labels: guarded.labels } };
        }
        if (gateOn && op === 'update') {
          const gate = await checkRecordWrite({
            record: { ...existing, ...patch },
            records,
            projectRoot: target.kind === 'project' ? target.projectRoot : null,
            op: 'update',
            strict: gateStrict,
            patch,
            replaces: [existing.id],
          });
          if (!gate.ok) return { result: { status: 'rejected', reason: gate.reason, code: gate.code } };
        }
        let patched;
        try {
          patched = applyRecordPatch(records, existing.id, {
            ...patch, revision: (existing.revision ?? 1) + 1,
          });
        } catch {
          return { result: { status: 'rejected', reason: 'invalid-record' } };
        }
        appliedRecordId = patched.record.id;
        return { result: { status: 'ok', record: patched.record }, records: patched.records, postWrite };
      }

      // op === 'restore' — explicit migrate/restore path: fingerprint dedupe,
      // tombstone precedence, guard in redact-mode.
      const incoming = Array.isArray(payload?.records) ? payload.records : [];
      const fingerprints = new Set(records.map((r) => r.source_fingerprint).filter(Boolean));
      const ids = new Set(records.map((r) => r.id));
      const additions = [];
      for (const raw of incoming) {
        const redacted = redactWritePayload(raw, { config }).payload;
        const record = normalizeRecord(redacted);
        if (!record) continue;
        const fp = record.source_fingerprint ?? sha1(record.text);
        if (ids.has(record.id) || fingerprints.has(fp)) continue;
        if (isTombstoned(prior, { id: record.id, fingerprint: fp })) continue;
        ids.add(record.id);
        fingerprints.add(fp);
        additions.push(record);
      }
      appliedRecordId = additions[0]?.id;
      // No-op restore: nothing to add → normally skip the write entirely so
      // a re-run leaves the doc byte-identical (no generation bump). The
      // exception is a missing store: a completed restore — and lazy v1→v2
      // migration through this path — must still materialize an
      // authoritative records.json, or a fully-skipped/empty legacy store
      // silently strands the project on the pre-v2 facade. A corrupt doc is
      // never overwritten by an empty restore — corrupt bytes stay
      // byte-identical and reads keep reporting typed 'corrupt'.
      if (additions.length === 0) {
        if (prior.state === 'missing') {
          return {
            result: { status: 'ok', added: 0, records: [] },
            records,
          };
        }
        return { result: { status: 'ok', added: 0, records: [] } };
      }
      return {
        result: { status: 'ok', added: additions.length, records: additions },
        records: [...records, ...additions],
        postWrite,
      };
    }, {
      onCorrupt: op === 'restore' ? 'quarantine-empty' : undefined,
      // TASK-007 (DF2-FR08): binds the memoized recorder to this project —
      // recordStore emits one memory.write per persisted doc write. User
      // targets carry no projectRoot → the disabled recorder no-ops.
      telemetry: { op, projectRoot: target.projectRoot, config },
    });
    if (receiptStage) {
      // Shadow receipt (FR-004): outcome/code/latency band only — never the
      // record body. Swallowed internally; cannot break the write.
      await appendRolloutReceipt(target.projectRoot, {
        plane: 'writer',
        stage: receiptStage,
        outcome: result.status === 'ok' ? 'ok' : result.status === 'rejected' ? 'deny' : 'error',
        code: result.status,
        latencyBand: latencyBandForMs(Date.now() - startedAt),
      });
    }
    // 3.5.3: anchor a freshly written note to the files it names (sidecar only,
    // outside the store lock, never fails the write).
    if (result?.status === 'ok' && op === 'add' && target.kind === 'project' && result.record && result.reason !== 'review') {
      await captureAnchors(target.projectRoot, [{
        id: `record:${result.record.id}`, type: result.record.type, provenance: result.record.provenance,
        text: result.record.text, evidence: result.record.evidence,
      }]).catch(() => 0);
    }
    return result;
  } catch (error) {
    if (error instanceof StoreCorruptError || error?.name === 'StoreCorruptError') {
      return { status: 'corrupt', reason: error.code };
    }
    throw error;
  }
}
