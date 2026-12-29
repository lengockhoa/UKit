#!/usr/bin/env node
// TASK-006 (C52 M04.1, SPEC §5 FR-012..FR-014): the compact resumable run record
// (C10). One versioned, bounded, redacted record per taskId persisted under
// `.ukit/storage/runs/<safeTaskId>.json` so a compacted/interrupted run can
// resume phase/nextAction/hypotheses without rereading master docs.
//
// Persistence reuses the ledger's fail-closed discipline (TASK-027): every write
// goes through withAsyncLock with a bounded deadline; on timeout/abort the record
// is journaled to `<target>.journal` (JSONL, bounded, newest-wins snapshots) and
// NEVER written unlocked — the next acquired lock drains the journal first and
// lands the newest record in one atomic tmp+rename write.
//
// Freshness: `sourceSnapshot` carries source/index/config FINGERPRINTS (never
// file copies). A material change on read marks the record `stale` and
// selectively invalidates dependent plans (hypotheses/nextAction, decisions on
// config change) while completed receipts (evidenceRefs, workflow.completedBlocks)
// are kept. Corrupt state degrades to `invalid` with one concrete warning.
//
// Dual-read tolerance: unknown/newer fields are ignored by readers and preserved
// by validation; records with a higher schemaVersion still validate so an older
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { withAsyncLock, LOCK_MAX_SLICE_MS } from './async-lock.mjs';
import { scanText } from './sensitive-value-scanner.mjs';
import { buildRuntimePaths, readJson } from './token-utils.mjs';

// Deadline policy lives at the hook entry point (reinject-context.mjs arms
// UKIT_HOOK_DEADLINE_MS and announces via §8 systemMessage). A library module
// must never arm its own process.exit timer at import time — it raced the
// importer's announcing deadline and produced silent exit-0 (BUG-C23-04 class).

export const RESUMABLE_RUN_SCHEMA_VERSION = 1;

// C10 bounds (SPEC §7): hypotheses ≤8, decisions ≤12, evidenceRefs ≤24,
// escalationHistory ≤8. invariants/unresolvedFailures/completedBlocks get the
// same bounded treatment so the record can never grow without limit.
const ARRAY_BOUNDS = {
  invariants: 16,
  hypotheses: 8,
  decisions: 12,
  evidenceRefs: 24,
  escalationHistory: 8,
  unresolvedFailures: 8,
};
const MAX_COMPLETED_BLOCKS = 32;
const MAX_STRING_LENGTH = 512;
const MAX_SNAPSHOT_KEYS = 16;
const MAX_SERIALIZED_BYTES = 64 * 1024;
const RUN_JOURNAL_MAX_RECORDS = 32;
const RUN_JOURNAL_LOCK_BUDGET_MS = 400;

// Redaction: a record must never carry prompt bodies, source text, or secrets.
// Key names are matched normalized (lowercase, separators stripped) so
// `promptText`, `prompt_text`, `api-key` all hit the same rule. `token` alone is
// deliberately absent — budget fields legitimately count tokens; the value
// scanner below still catches real secret VALUES anywhere in the record.
const FORBIDDEN_KEY_NAMES = new Set([
  'prompt', 'prompttext', 'rawprompt', 'userprompt', 'systemprompt',
  'secret', 'password', 'passwd', 'credential', 'credentials',
  'apikey', 'apisecret', 'accesstoken', 'authtoken', 'refreshtoken',
  'sessiontoken', 'bearertoken', 'privatekey', 'signingkey',
  'sourcetext', 'sourcecode', 'rawsource', 'filecontent', 'filecontents',
]);

// Selective invalidation map (FR-014): a material source/index change invalidates
// plan-shaped sections only; a config change additionally invalidates decisions.
// Completed receipts (evidenceRefs, workflow.completedBlocks) are never touched —
// they are facts, not plans.
const INVALIDATION_CODES = {
  plans: ['hypotheses', 'nextAction'],
  decisions: ['decisions'],
  receipts: ['evidenceRefs'],
  escalations: ['escalationHistory'],
  failures: ['unresolvedFailures'],
};
const CHANGED_KEY_TO_CODES = {
  source: ['plans'],
  index: ['plans'],
  config: ['plans', 'decisions'],
};

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Filesystem-safe taskId segment: strips path separators, traversal dots, and
// control characters; bounded length so the filename stays portable.
export function safeTaskId(taskId) {
  const cleaned = String(taskId ?? '')
    .replace(/[\\/]/g, '_')
    .replace(/\.+/g, '_')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || 'task';
}

export function resumableRunPath(projectRoot, taskId) {
  return path.join(
    buildRuntimePaths(projectRoot).storageRoot,
    'runs',
    `${safeTaskId(taskId)}.json`,
  );
}

function runJournalPathFor(target) {
  return `${target}.journal`;
}

// --- validation ---------------------------------------------------------------

function collectRedactionErrors(value, pathLabel, errors) {
  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) {
      errors.push(`${pathLabel} exceeds the ${MAX_STRING_LENGTH}-char bound.`);
    }
    const scan = scanText(value);
    if (scan.hasSecret) {
      errors.push(`${pathLabel} carries a secret-shaped value (${scan.labels.join(', ')}).`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectRedactionErrors(item, `${pathLabel}[${index}]`, errors));
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      const childPath = pathLabel ? `${pathLabel}.${key}` : key;
      if (FORBIDDEN_KEY_NAMES.has(normalized)) {
        errors.push(`${childPath} is a forbidden field (prompt/secret/source-shaped).`);
        continue; // do not descend — the field itself is the violation
      }
      collectRedactionErrors(child, childPath, errors);
    }
  }
}

function requireObjectField(record, field, shape, errors) {
  const value = record[field];
  if (!isPlainObject(value)) {
    errors.push(`${field} must be an object.`);
    return;
  }
  for (const [subField, kind] of Object.entries(shape)) {
    const sub = value[subField];
    if (kind === 'string' && typeof sub !== 'string') {
      errors.push(`${field}.${subField} must be a string.`);
    } else if (kind === 'number' && (typeof sub !== 'number' || !Number.isFinite(sub))) {
      errors.push(`${field}.${subField} must be a finite number.`);
    } else if (kind === 'string[]' && (!Array.isArray(sub) || sub.some((v) => typeof v !== 'string'))) {
      errors.push(`${field}.${subField} must be an array of strings.`);
    }
  }
}

/**
 * Validate a C10 record. Returns { valid, errors } — errors name the offending
 * field and the violated bound. Unknown fields are tolerated (dual-read), but
 * every known field must be well-typed, bounded, and free of prompt/secret
 * material.
 */
export function validateResumableRun(record) {
  const errors = [];
  if (!isPlainObject(record)) {
    return { valid: false, errors: ['record must be a plain object.'] };
  }

  if (!Number.isInteger(record.schemaVersion) || record.schemaVersion < 1) {
    errors.push('schemaVersion must be an integer >= 1.');
  }
  if (typeof record.taskId !== 'string' || record.taskId.length === 0) {
    errors.push('taskId must be a non-empty string.');
  }
  if (typeof record.taskBoundary !== 'string' || record.taskBoundary.length === 0) {
    errors.push('taskBoundary must be a non-empty string.');
  }

  requireObjectField(record, 'route', {
    routeVersion: 'string',
    mode: 'string',
    rigor: 'string',
    contractVersion: 'string',
  }, errors);
  requireObjectField(record, 'budget', {
    policyVersion: 'string',
    consumed: 'number',
    remaining: 'number',
  }, errors);
  requireObjectField(record, 'workflow', {
    workflowId: 'string',
    workflowVersion: 'string',
    phase: 'string',
    completedBlocks: 'string[]',
  }, errors);
  if (Array.isArray(record.workflow?.completedBlocks)
    && record.workflow.completedBlocks.length > MAX_COMPLETED_BLOCKS) {
    errors.push(`workflow.completedBlocks exceeds the ${MAX_COMPLETED_BLOCKS}-entry bound.`);
  }

  for (const [field, bound] of Object.entries(ARRAY_BOUNDS)) {
    const value = record[field];
    if (!Array.isArray(value)) {
      errors.push(`${field} must be an array.`);
      continue;
    }
    if (value.length > bound) {
      errors.push(`${field} exceeds the ${bound}-entry bound (${value.length} entries).`);
    }
  }

  if (record.nextAction !== null && typeof record.nextAction !== 'string') {
    errors.push('nextAction must be a string or null.');
  }

  // sourceSnapshot = fingerprints, not file copies: flat string→string map only.
  if (!isPlainObject(record.sourceSnapshot)) {
    errors.push('sourceSnapshot must be an object of fingerprints.');
  } else {
    const entries = Object.entries(record.sourceSnapshot);
    if (entries.length > MAX_SNAPSHOT_KEYS) {
      errors.push(`sourceSnapshot exceeds the ${MAX_SNAPSHOT_KEYS}-key bound.`);
    }
    for (const [key, value] of entries) {
      if (typeof value !== 'string') {
        errors.push(`sourceSnapshot.${key} must be a fingerprint string, not a file copy.`);
      }
    }
  }

  collectRedactionErrors(record, '', errors);

  if (errors.length === 0) {
    try {
      const size = Buffer.byteLength(JSON.stringify(record), 'utf8');
      if (size > MAX_SERIALIZED_BYTES) {
        errors.push(`record exceeds the ${MAX_SERIALIZED_BYTES}-byte serialized bound.`);
      }
    } catch {
      errors.push('record is not serializable.');
    }
  }

  return { valid: errors.length === 0, errors };
}

// --- persistence ---------------------------------------------------------------

async function readStageConfig(projectRoot) {
  const config = await readJson(buildRuntimePaths(projectRoot).configPath, null);
  const stage = config?.continuity?.resumableRun?.stage;
  return typeof stage === 'string' ? stage : 'off';
}

let atomicWriteCounter = 0;

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${atomicWriteCounter++}`;
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    try {
      await fs.rename(tempPath, filePath);
    } catch (renameError) {
      // EXDEV: tmp and destination on different mounts — copy UP to a sibling
      // temp on the destination's mount and publish with a second, same-layer
      // rename. A direct copy onto the live record is the last resort only:
      // it is non-atomic, and a crash mid-copy truncates the live record.
      if (renameError?.code !== 'EXDEV') throw renameError;
      const exdevPath = `${filePath}.exdev-${process.pid}-${Date.now()}-${atomicWriteCounter++}`;
      try {
        await fs.copyFile(tempPath, exdevPath);
        try {
          await fs.rename(exdevPath, filePath);
        } catch (secondRenameError) {
          // Union/bind mount where even same-dir rename is refused: the direct
          // copy below is non-atomic, but the record must not be silently lost.
          if (secondRenameError?.code !== 'EXDEV') throw secondRenameError;
          await fs.copyFile(tempPath, filePath);
        }
      } finally {
        await fs.rm(exdevPath, { force: true }).catch(() => {});
      }
      await fs.rm(tempPath, { force: true });
    }
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch {
      // best-effort cleanup
    }
    throw error;
  }
}

// Append a dropped record to the per-target JSONL journal under a journal-local
// lock (the record lock is unavailable — that is why this path runs). Bounded:
// snapshots are newest-wins, so a full journal trims the oldest entries rather
// than rejecting the newest state.
async function appendRunJournal(target, record) {
  const journalPath = runJournalPathFor(target);
  try {
    const outcome = await withAsyncLock(
      journalPath,
      { deadlineMs: RUN_JOURNAL_LOCK_BUDGET_MS },
      async () => {
        let lines = [];
        try {
          lines = (await fs.readFile(journalPath, 'utf8'))
            .split('\n')
            .filter((line) => line.trim());
        } catch (error) {
          if (error?.code !== 'ENOENT') return false;
        }
        lines.push(JSON.stringify({ v: 1, ts: Date.now(), record }));
        if (lines.length > RUN_JOURNAL_MAX_RECORDS) {
          lines = lines.slice(lines.length - RUN_JOURNAL_MAX_RECORDS);
        }
        await fs.writeFile(journalPath, `${lines.join('\n')}\n`, 'utf8');
        return true;
      },
    );
    return outcome?.ok === true && outcome.value === true;
  } catch {
    return false; // journaling is best-effort; never resurrect the write over it
  }
}

// Read every journaled record for this target. A torn trailing line is skipped,
// never applied — the next lock retries it only if the writer journaled again.
async function drainRunJournal(target) {
  const journalPath = runJournalPathFor(target);
  let text;
  try {
    text = await fs.readFile(journalPath, 'utf8');
  } catch {
    return [];
  }
  const records = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line);
      if (isPlainObject(parsed?.record)) records.push(parsed.record);
    } catch {
      // torn line — skip
    }
  }
  return records;
}
// W3-RR1: the journal's drain→rm window is one locked section under the SAME
// journal-local lock appendRunJournal serializes on — a checkpoint appended
// between the drain and the rm was silently deleted. `update` runs while the
// record lock is already held; `applied: true` means it landed the target
// write, so the journal can be consumed. When the journal lock itself is
// contended the update still runs (the record lock serializes this section),
// but the journal is kept: an in-flight append has not been observed and the
// next holder re-merges idempotently. Lock order is record→journal only;
// appenders never hold the journal while waiting on the record lock, so this
// cannot deadlock.
async function runJournalUpdate(target, update) {
  const journalPath = runJournalPathFor(target);
  const lockedOutcome = await withAsyncLock(
    journalPath,
    { deadlineMs: RUN_JOURNAL_LOCK_BUDGET_MS },
    async () => {
      const result = await update();
      if (result?.applied === true) {
        try {
          await fs.rm(journalPath, { force: true });
        } catch {
          // a leftover journal re-applies idempotently on the next lock
        }
      }
      return result;
    },
  );
  if (lockedOutcome?.ok === true) return lockedOutcome.value;
  return update();
}


function recordTimestamp(record) {
  return Number.isFinite(record?.updatedAt) ? record.updatedAt : 0;
}

/**
 * Persist a C10 record. Fail-closed: invalid or redacted-failing records are
 * never written; a busy lock journals the record instead of writing unlocked.
 * Gated on `continuity.resumableRun.stage` (absence = off) unless the caller
 * injects `{ config }` — wiring (TASK-007) passes the resolved stage.
 *
 * @returns {Promise<{ok:true, path:string} | {ok:false, reason:string, journaled?:boolean, errors?:string[]}>}
 */
export async function writeResumableRun(projectRoot, record, {
  signal,
  deadlineMs = LOCK_MAX_SLICE_MS,
  config,
} = {}) {
  const stage = config !== undefined
    ? (config?.continuity?.resumableRun?.stage ?? 'off')
    : await readStageConfig(projectRoot);
  if (stage === 'off' || typeof stage !== 'string') {
    return { ok: false, reason: 'stage-off' };
  }

  const validation = validateResumableRun(record);
  if (!validation.valid) {
    return { ok: false, reason: 'invalid', errors: validation.errors };
  }

  const target = resumableRunPath(projectRoot, record.taskId);
  const stamped = {
    ...record,
    schemaVersion: record.schemaVersion ?? RESUMABLE_RUN_SCHEMA_VERSION,
    recordedAt: Number.isFinite(record.recordedAt) ? record.recordedAt : Date.now(),
    // A caller-provided updatedAt is honored so reconciliation ordering is
    // deterministic: the newest stamped record wins, whether it arrives through
    // this write or was journaled by an earlier busy one.
    updatedAt: Number.isFinite(record.updatedAt) ? record.updatedAt : Date.now(),
  };

  const outcome = await withAsyncLock(target, { signal, deadlineMs }, async () => {
    // Reconcile first: journaled snapshots from earlier busy writes are
    // candidates alongside the incoming record; the newest updatedAt wins and
    // lands in ONE atomic write. The journal is removed only after the write
    // lands, so a crash mid-section leaves the records re-appliable — and the
    // drain+rm runs under the journal lock (W3-RR1) so an append racing the
    // rm can never lose a checkpoint.
    const result = await runJournalUpdate(target, async () => {
      const journaled = await drainRunJournal(target);
      const candidates = [...journaled, stamped];
      const winner = candidates.reduce((a, b) => (recordTimestamp(b) >= recordTimestamp(a) ? b : a));
      await writeJsonAtomic(target, winner);
      return { applied: true, value: winner };
    });
    return result.value;
  });

  if (outcome?.ok === true) {
    return { ok: true, path: target };
  }
  const journaled = await appendRunJournal(target, stamped);
  return { ok: false, reason: outcome?.reason ?? 'busy', journaled };
}

// --- resume / freshness --------------------------------------------------------

function changedSnapshotKeys(snapshot, fingerprint) {
  if (fingerprint === undefined || fingerprint === null) return [];
  const source = isPlainObject(snapshot) ? snapshot : {};
  if (typeof fingerprint === 'string') {
    return source.source === fingerprint ? [] : ['source'];
  }
  if (!isPlainObject(fingerprint)) return [];
  return Object.keys(fingerprint).filter((key) => source[key] !== fingerprint[key]);
}

function applyInvalidationCodes(record, codes) {
  const fields = new Set();
  for (const code of codes) {
    for (const field of INVALIDATION_CODES[code] ?? []) fields.add(field);
  }
  const next = { ...record };
  for (const field of fields) {
    next[field] = field === 'nextAction' ? null : [];
  }
  return { record: next, invalidated: [...fields] };
}

/**
 * Read the C10 record for a task. Never throws on corrupt state.
 *
 * @returns {Promise<{status:'fresh'|'stale'|'invalid'|'absent', record:object|null,
 *   invalidated?:string[], changed?:string[], warnings:string[]}>}
 *   `changed` lists the source/index/config snapshot keys that diverged from the
 *   live fingerprint — the state-verify evidence the session-pickup playbook
 *   consumes (BL-024). Only present once the fingerprint check ran.
 */
export async function readResumableRun(projectRoot, {
  taskId,
  taskBoundary,
  sourceFingerprint,
} = {}) {
  const target = resumableRunPath(projectRoot, taskId);
  let text;
  try {
    text = await fs.readFile(target, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return { status: 'absent', record: null, warnings: [] };
    return {
      status: 'invalid',
      record: null,
      warnings: [`resumable run record unreadable: ${error?.code ?? error?.message}`],
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      status: 'invalid',
      record: null,
      warnings: [`resumable run record at ${target} is corrupt JSON: ${error.message}`],
    };
  }

  const validation = validateResumableRun(parsed);
  if (!validation.valid) {
    return {
      status: 'invalid',
      record: null,
      warnings: [`resumable run record at ${target} failed validation: ${validation.errors[0]}`],
    };
  }

  // The filename is a lossy sanitization of taskId (path chars normalized, length
  // truncated to 80), so distinct task ids can share one record file. A record
  // whose stored taskId is not the exact requested id belongs to another task and
  // must never be borrowed — its evidence and failures are not this task's.
  if (taskId !== undefined && parsed.taskId !== taskId) {
    return { status: 'absent', record: null, warnings: [] };
  }

  // A new explicit task boundary resets the record — the persisted state belongs
  // to a different logical task.
  if (typeof taskBoundary === 'string' && taskBoundary.length > 0
    && parsed.taskBoundary !== taskBoundary) {
    return { status: 'absent', record: null, warnings: [] };
  }

  const changed = changedSnapshotKeys(parsed.sourceSnapshot, sourceFingerprint);
  if (changed.length > 0) {
    const codes = changed.flatMap((key) => CHANGED_KEY_TO_CODES[key] ?? ['plans']);
    const { record, invalidated } = applyInvalidationCodes(parsed, codes);
    return {
      status: 'stale',
      record,
      invalidated,
      changed,
      warnings: [`source/index fingerprint changed (${changed.join(', ')}); dependent plans invalidated`],
    };
  }

  return { status: 'fresh', record: parsed, changed, warnings: [] };
}

// --- suspend (TASK-C86-024, BL-024, CENSUS PB-U20) ----------------------------

/**
 * The suspend half of the session-pickup contract: checkpoint progress into a
 * record the pickup `read` consumes. Same merge semantics as route finalize —
 * the just-completed phase lands in workflow.completedBlocks, plans and
 * completed receipts carry forward, and a fresh live fingerprint is stamped so
 * the next resume starts clean. An omitted taskBoundary preserves the existing
 * record's boundary; an explicit new one starts a fresh record (a different
 * logical task). Stage 'off' stays fail-closed — suspending writes nothing.
 */
export async function suspendResumableRun(projectRoot, {
  taskId,
  taskBoundary = null,
  phase = 'suspended',
  nextAction = null,
  completedBlocks = [],
  signal,
  deadlineMs = LOCK_MAX_SLICE_MS,
} = {}) {
  const boundaryProvided = typeof taskBoundary === 'string' && taskBoundary.length > 0;
  const resumed = boundaryProvided
    ? await readResumableRun(projectRoot, { taskId, taskBoundary })
    : await readResumableRun(projectRoot, { taskId });
  const previous = resumed.status === 'fresh' || resumed.status === 'stale'
    ? resumed.record
    : null;
  const boundary = boundaryProvided
    ? taskBoundary
    : (previous?.taskBoundary ?? 'suspended');

  const carried = [...(previous?.workflow?.completedBlocks ?? [])];
  const previousPhase = previous?.workflow?.phase;
  if (previousPhase && previousPhase !== phase && !carried.includes(previousPhase)) {
    carried.push(previousPhase);
  }
  const checkpoint = Array.isArray(completedBlocks) ? completedBlocks : [];
  const merged = [...new Set([...carried, ...checkpoint])].slice(-MAX_COMPLETED_BLOCKS);

  const fingerprint = await resumableRunSourceFingerprint(projectRoot);
  const record = {
    schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
    taskId,
    taskBoundary: boundary,
    route: previous?.route ?? {
      routeVersion: 'suspend-cli',
      mode: 'suspend',
      rigor: 'unresolved',
      contractVersion: 'suspend-cli',
    },
    budget: previous?.budget ?? { policyVersion: 'suspend-cli', consumed: 0, remaining: 0 },
    workflow: {
      workflowId: previous?.workflow?.workflowId ?? 'session-pickup',
      workflowVersion: previous?.workflow?.workflowVersion ?? 'v1',
      phase: String(phase ?? 'suspended'),
      completedBlocks: merged,
    },
    invariants: previous?.invariants ?? [],
    hypotheses: previous?.hypotheses ?? [],
    decisions: previous?.decisions ?? [],
    evidenceRefs: previous?.evidenceRefs ?? [],
    escalationHistory: previous?.escalationHistory ?? [],
    unresolvedFailures: previous?.unresolvedFailures ?? [],
    nextAction: typeof nextAction === 'string' && nextAction !== ''
      ? nextAction.slice(0, MAX_STRING_LENGTH)
      : null,
    sourceSnapshot: { ...(previous?.sourceSnapshot ?? {}), ...fingerprint },
  };

  const write = await writeResumableRun(projectRoot, record, { signal, deadlineMs });
  return {
    ok: write.ok === true,
    status: write.ok ? 'written' : (write.journaled ? 'journaled' : 'skipped'),
    reason: write.ok || write.journaled ? null : (write.reason ?? 'unknown'),
    errors: write.errors,
    journaled: write.journaled === true,
    path: write.ok ? write.path : resumableRunPath(projectRoot, taskId),
    record,
  };
}

/**
 * Selectively invalidate sections of a persisted record by code
 * ('plans' | 'decisions' | 'receipts' | 'escalations' | 'failures'). Locked like
 * a write; a busy lock journals nothing (invalidation is safe to retry).
 */
export async function invalidateResumableRun(projectRoot, taskId, codes, {
  signal,
  deadlineMs = LOCK_MAX_SLICE_MS,
} = {}) {
  const target = resumableRunPath(projectRoot, taskId);
  const codeList = Array.isArray(codes) ? codes : [codes];

  const outcome = await withAsyncLock(target, { signal, deadlineMs }, async () => {
    // Reconcile the journal first so invalidation applies to the newest known
    // state, not a superseded on-disk record. The drain+rm runs under the
    // journal lock (W3-RR1) — same convention as the write path.
    const result = await runJournalUpdate(target, async () => {
      const journaled = await drainRunJournal(target);
      let parsed;
      try {
        parsed = JSON.parse(await fs.readFile(target, 'utf8'));
      } catch (error) {
        if (error?.code !== 'ENOENT') return { applied: false, value: { ok: false, reason: 'invalid' } };
        parsed = null;
      }
      const candidates = [...journaled, ...(parsed ? [parsed] : [])];
      if (candidates.length === 0) return { applied: false, value: { ok: false, reason: 'absent' } };
      const base = candidates.reduce((a, b) => (recordTimestamp(b) >= recordTimestamp(a) ? b : a));
      const { record, invalidated } = applyInvalidationCodes(base, codeList);
      record.updatedAt = Date.now();
      await writeJsonAtomic(target, record);
      return { applied: true, value: { ok: true, invalidated } };
    });
    return result.value;
  });

  if (outcome?.ok === true) return outcome.value;
  return { ok: false, reason: outcome?.reason ?? 'busy' };
}

/**
 * The shared resume-side fingerprint (TASK-007, FR-014/FR-015): the two keys a
 * consumer can recompute cheaply at resume time — `index` (the code-index meta
 * artifact's generatedAt stamp; a rebuild always changes it) and `config` (a
 * content hash of the raw project runtime config). Producers MAY snapshot more
 * keys (e.g. a project-verification `source` fingerprint); readers only compare
 * the keys they pass in. `indexGeneratedAtMs` lets the route path pass the value
 * it already computed instead of re-reading the artifact.
 */
export async function resumableRunSourceFingerprint(projectRoot, { indexGeneratedAtMs } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  let index = indexGeneratedAtMs;
  if (index === undefined) {
    const meta = await readJson(
      path.join(projectRoot, '.cache', 'index', 'meta.json'),
      null,
    );
    const parsed = Date.parse(String(meta?.generatedAt ?? ''));
    index = Number.isNaN(parsed) ? null : parsed;
  }
  let configText = null;
  try {
    configText = await fs.readFile(runtimePaths.configPath, 'utf8');
  } catch {
    configText = null;
  }
  return {
    index: index === null || index === undefined ? 'none' : String(index),
    config: configText === null
      ? 'none'
      : crypto.createHash('sha256').update(configText).digest('hex').slice(0, 32),
  };
}

// --- per-task execution claims (goal-loop duplicate-execution guard) -----------
//
// A goal-level run-all loop resumes by re-reading persisted state; without a
// claim book, a stale resume (or two parallel resumes after a compact) can
// execute the same task twice. A claim is `{ owner, heartbeat, ttlMs }` recorded
// per safeTaskId in `.ukit/storage/runs/claims.json` — a SEPARATE file, so
// previously written C10 records stay byte-compatible and their validation and
// journaling semantics are untouched. Heartbeats keep a claim alive; a claim
// whose heartbeat is older than its TTL may be taken over. Every mutation is
// lock-scoped through the same withAsyncLock discipline as the record itself
// and published with the atomic tmp+rename write. A lock-busy acquisition fails
// CLOSED (no claim = no execution right): two claimers must never both proceed
// on a contended lock.

export const TASK_CLAIMS_SCHEMA_VERSION = 1;
export const DEFAULT_TASK_CLAIM_TTL_MS = 15 * 60 * 1000;
const CLAIM_OWNER_MAX = 128;

export function taskClaimsPath(projectRoot) {
  return path.join(buildRuntimePaths(projectRoot).storageRoot, 'runs', 'claims.json');
}

function normalizeClaimOwner(owner) {
  const token = typeof owner === 'string' && owner.trim()
    ? owner.trim().slice(0, CLAIM_OWNER_MAX)
    : `pid-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
  return token;
}

function claimActive(claim, now) {
  const heartbeat = Number(claim?.heartbeat);
  const ttl = Number(claim?.ttlMs);
  return Number.isFinite(heartbeat) && Number.isFinite(ttl) && ttl >= 0
    ? now - heartbeat <= ttl
    : false;
}

// Cycle identity (stale-claim across cycles hardening): task ids restart per
// cycle, so a bare task id names BOTH the archived cycle's task and the live
// cycle's task. A run pins its cycle with the additive `Cycle:` field in
// RUN.md (the same identity stop-coordinator's parseRunCycle defines); claims
// stamped with it let acquire/renew tell a PREVIOUS cycle's ghost from the
// CURRENT cycle's live worker. Normalized `cycle-NN`; anything unparseable →
// null (no stamp → the legacy, cycle-blind behavior).
export function normalizeClaimCycle(value) {
  const raw = String(value ?? '').trim();
  const m = raw.match(/^(?:cycle-)?(\d+)(?:\s+#.*)?$/i);
  return m ? `cycle-${m[1].padStart(2, '0')}` : null;
}

// True only when BOTH sides carry a cycle stamp and they differ — the only
// provably-stale shape. Unstamped (legacy) claims always take the legacy path,
// so an upgraded install never preempts a worker it cannot reason about.
function claimCycleDiffers(existing, incoming) {
  return Boolean(existing?.cycle) && Boolean(incoming) && existing.cycle !== incoming;
}

// True when the live claim's cycle is strictly newer than the incoming (stale) one.
function claimCycleOlder(existing, incoming) {
  if (!existing?.cycle || !incoming) return false;
  const a = Number(String(existing.cycle).replace(/\D/g, ''));
  const b = Number(String(incoming).replace(/\D/g, ''));
  return Number.isFinite(a) && Number.isFinite(b) && b < a;
}

// A claim stamped with an OLDER cycle is a ghost (may be superseded) only when that cycle is PROVEN
// archived for THIS task. Proof is not a path: every component of docs/AI_HANDOFF/<ARCHIVE|archive>/
// cycle-NN must be a real non-symlink directory, and the archive's INDEX.md snapshot (written at
// archive time, before INDEX is reset) must be a readable, well-formed, non-symlink file with a
// terminal row for the claimed task — `done`, or `cancelled_superseded` resolved by a terminal
// `<root>-R<n>` successor in the same snapshot. Empty dir, regular file, symlink, malformed,
// unreadable, missing row or nonterminal row all deny (false). Unknown never supersedes.
const SAFE_DIR_ERRNO = new Set(['ENOENT']);

async function realDirectoryOrAbsent(target) {
  try {
    const st = await fs.lstat(target);
    return st.isDirectory() && !st.isSymbolicLink() ? 'dir' : 'unsafe';
  } catch (error) {
    return SAFE_DIR_ERRNO.has(error?.code) ? 'absent' : 'unsafe';
  }
}

function snapshotDeclaredSuccessors(fileCell) {
  const m = String(fileCell ?? '').match(/(?:→|->)\s*(.*)$/s);
  if (!m) return [];
  const id = 'TASK-[A-Za-z0-9._-]*[A-Za-z0-9]';
  const list = m[1].trim().replace(/[.;]+$/, '');
  if (!new RegExp(`^${id}(?:\\s*,\\s*${id})*$`, 'i').test(list)) return [];
  return [...new Set(list.split(',').map((x) => x.trim().toLowerCase()))];
}

// `\|` is a literal pipe inside a markdown cell, not a column break. A row that has its 8 columns only when every pipe
// separates (a cell ending in a backslash, such as `C:\|`) is read that way. Exported for the other row readers.
export function rowCells(row, columns = 8) {
  const cut = (by) => row.split(by).slice(1, -1).map((c) => c.trim());
  const cells = cut(/(?<!\\)\|/);
  if (cells.length === columns) return cells;
  const plain = cut('|');
  return plain.length === columns ? plain : cells;
}

function parseArchiveSnapshotStatuses(text) {
  const map = new Map();
  const successors = new Map();
  for (const line of String(text).split('\n')) {
    const row = line.trim();
    if (!/^\|\s*TASK-/i.test(row)) continue;
    const cells = rowCells(row);
    if (!row.startsWith('|') || !row.endsWith('|') || cells.length !== 8) return null;
    const key = cells[0].toLowerCase();
    if (map.has(key)) return null;
    map.set(key, cells[4].toLowerCase());
    successors.set(key, snapshotDeclaredSuccessors(cells[7]));
  }
  Object.defineProperty(map, 'successors', { value: successors, enumerable: false });
  return map;
}

function snapshotTaskTerminal(key, statuses, seen = new Set()) {
  if (seen.has(key)) return false;
  seen.add(key);
  try {
    const st = statuses.get(key);
    if (st === 'done') return true;
    if (st !== 'cancelled_superseded') return false;
    const root = key.replace(/-r\d+$/, '');
    const currentRepair = BigInt(key.match(/-r(\d+)$/)?.[1] ?? '0');
    for (const [other, ost] of statuses) {
      if (!other.startsWith(`${root}-r`) || !/^\d+$/.test(other.slice(root.length + 2))) continue;
      if (BigInt(other.slice(root.length + 2)) <= currentRepair) continue;
      if (ost === 'done' || (ost === 'cancelled_superseded' && snapshotTaskTerminal(other, statuses, seen))) return true;
    }
    const declared = statuses.successors?.get(key) || [];
    return declared.length > 0
      && declared.every((s) => s !== key && statuses.has(s) && snapshotTaskTerminal(s, statuses, seen));
  } finally {
    seen.delete(key);
  }
}

export function archiveSnapshotTaskTerminal(snapshotText, taskId) {
  const statuses = parseArchiveSnapshotStatuses(snapshotText);
  return statuses !== null && snapshotTaskTerminal(goalKey(taskId), statuses);
}

async function claimCycleFinalized(projectRoot, cycle, taskId) {
  if (!cycle || !/^cycle-\d+$/.test(cycle) || !taskId) return false;
  const ai = path.join(projectRoot, 'docs', 'AI_HANDOFF');
  for (const parent of [path.join(projectRoot, 'docs'), ai]) {
    if ((await realDirectoryOrAbsent(parent)) !== 'dir') return false;
  }
  let proven = false;
  for (const name of ['ARCHIVE', 'archive']) {
    const base = path.join(ai, name);
    const baseState = await realDirectoryOrAbsent(base);
    if (baseState === 'unsafe') return false;
    if (baseState === 'absent') continue;
    const cycleDir = path.join(base, cycle);
    const cycleState = await realDirectoryOrAbsent(cycleDir);
    if (cycleState === 'unsafe') return false;
    if (cycleState === 'absent') continue;
    // Snapshot must be a regular, non-symlink file that is readable and well-formed.
    let raw;
    try {
      const st = await fs.lstat(path.join(cycleDir, 'INDEX.md'));
      if (!st.isFile() || st.isSymbolicLink()) return false;
      raw = await fs.readFile(path.join(cycleDir, 'INDEX.md'), 'utf8');
    } catch {
      return false;
    }
    const statuses = parseArchiveSnapshotStatuses(raw);
    if (statuses === null) return false;
    if (snapshotTaskTerminal(goalKey(taskId), statuses)) proven = true;
    else return false;
  }
  return proven;
}

function goalKey(taskId) {
  return String(taskId ?? '').trim().toLowerCase();
}

// True when the incoming cycle is strictly newer than the live claim's stamped cycle.
function claimCycleNewer(incoming, existing) {
  if (!existing?.cycle || !incoming) return false;
  const a = Number(String(existing.cycle).replace(/\D/g, ''));
  const b = Number(String(incoming).replace(/\D/g, ''));
  return Number.isFinite(a) && Number.isFinite(b) && b > a;
}

// Read the claims map. Missing file → empty map; corrupt file → `ok:false`
// (callers fail closed on mutations, report honestly on reads).
async function readClaimsMap(projectRoot) {
  try {
    const parsed = JSON.parse(await fs.readFile(taskClaimsPath(projectRoot), 'utf8'));
    const claims = isPlainObject(parsed?.claims) ? parsed.claims : {};
    return { ok: true, claims };
  } catch (error) {
    if (error?.code === 'ENOENT') return { ok: true, claims: {} };
    return { ok: false, reason: 'claims-unreadable' };
  }
}

async function writeClaimsMap(projectRoot, claims) {
  const target = taskClaimsPath(projectRoot);
  await fs.mkdir(path.dirname(target), { recursive: true });
  let delegations = {};
  try {
    const stored = JSON.parse(await fs.readFile(target, 'utf8'));
    if (stored.delegations !== undefined && !isPlainObject(stored.delegations)) throw new Error('invalid delegations');
    delegations = stored.delegations || {};
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  let delegationCount = Object.keys(delegations).length;
  for (const [taskId, claim] of Object.entries(claims)) {
    if (!claim.grantId || !String(claim.owner).startsWith('deleg:')) continue;
    const key = `${claim.owner}/${taskId}`;
    // Immutable launch tuple: a reused owner must never retarget an old completion.
    // Never evict an original identity: a delayed completion could otherwise retarget a
    // reused tool id. Real dispatch refuses saturation; low-level callers retain lease-only metadata.
    if (!delegations[key] && delegationCount < 4096) {
      delegations[key] = { taskId, owner: claim.owner, cycle: claim.cycle ?? null,
        generation: claim.generation, grantId: claim.grantId, sessionId: claim.sessionId ?? null };
      delegationCount++;
    }
  }
  await writeJsonAtomic(target, { schemaVersion: TASK_CLAIMS_SCHEMA_VERSION, claims, delegations });
  return delegations;
}

/**
 * Claim exclusive execution of `taskId`. Idempotent for the SAME owner (the
 * heartbeat is refreshed); a second owner inside the TTL gets
 * `{ ok: false, reason: 'active-claim' }`; an expired claim can be taken over.
 * `cycle` (the run's `Cycle:` from RUN.md, normalized `cycle-NN`) stamps the
 * claim. A different owner can retire an ACTIVE older-cycle claim only with
 * valid archived delivery proof for that task; a cycle change alone is not proof.
 * Same-owner newer-cycle grants bump generation; stale older-cycle acquires deny.
 * Same-cycle and unstamped different-owner claims remain protected until expiry.
 * `requireTermination` is mandatory for real dispatch: a delegated grant is never
 * replaced using expiry or archived delivery status. Its immutable launch identity
 * must have registry capacity and must not have been used by a previous grant.
 * Low-level callers leaving this false must enforce their own write/landing fence.
 *
 * @returns {Promise<{ok:true, claim:{owner,heartbeat,ttlMs}, refreshed?:boolean, tookOver?:boolean}
 *   | {ok:false, reason:string, claim?:object}>}
 */
export async function acquireTaskClaim(projectRoot, taskId, {
  owner = null,
  sessionId = null,
  cycle = null,
  ttlMs = DEFAULT_TASK_CLAIM_TTL_MS,
  now = Date.now(),
  deadlineMs = RUN_JOURNAL_LOCK_BUDGET_MS,
  requireTermination = false,
} = {}) {
  const key = safeTaskId(taskId);
  const ownerToken = normalizeClaimOwner(owner);
  const claimCycle = normalizeClaimCycle(cycle);
  const ttl = Number.isFinite(ttlMs) && ttlMs >= 0 ? ttlMs : DEFAULT_TASK_CLAIM_TTL_MS;
  try {
    const outcome = await withAsyncLock(taskClaimsPath(projectRoot), { deadlineMs }, async () => {
      const read = await readClaimsMap(projectRoot);
      if (!read.ok) return { ok: false, reason: read.reason };
      const claims = read.claims;
      const existing = claims[key];
      // Expiry revokes lease authority, not the worker's filesystem access. Real dispatch
      // must not start a competing writer until a terminal handback removed this grant.
      // Keep the low-level lease API compatible for callers that enforce their own fence.
      if (requireTermination && isPlainObject(existing)
        && String(existing.owner).startsWith('deleg:')
        && (!claimActive(existing, now)
          || (existing.owner === ownerToken && claimCycleNewer(claimCycle, existing)))) {
        return { ok: false, reason: 'termination-unconfirmed', claim: { ...existing } };
      }
      if (isPlainObject(existing) && claimActive(existing, now)) {
        if (existing.owner !== ownerToken) {
          // A different owner's ACTIVE claim is never displaced by a different cycle alone: a
          // freshly acquired live worker has not renewed yet, so "not renewed" does not prove it
          // dead. Its lease expires by TTL. Sole exception: the claim is stamped with an OLDER
          // cycle that has since been archived (completed-only), so that worker is finished and a
          // reused task id must not wait out the TTL. Unknown/unreadable → keep the deny.
          const ghost = !(requireTermination && String(existing.owner).startsWith('deleg:'))
            && claimCycleNewer(claimCycle, existing)
            && await claimCycleFinalized(projectRoot, existing.cycle, taskId);
          if (!ghost) return { ok: false, reason: 'active-claim', claim: { ...existing } };
          // ghost: fall through to the takeover below (generation bump fences the old owner)
        } else if (claimCycleOlder(existing, claimCycle)) {
          // Same owner, but the incoming acquire is from an OLDER cycle than the live grant:
          // a late/stale acquire must not regress the newer cycle's claim.
          return { ok: false, reason: 'stale-cycle', claim: { ...existing } };
        } else if (!claimCycleDiffers(existing, claimCycle)) {
          // Same owner, same cycle (or unstamped legacy): refresh the heartbeat in place.
          claims[key] = {
            ...existing,
            heartbeat: now,
            ttlMs: existing.ttlMs ?? ttl,
            ...(claimCycle ? { cycle: claimCycle } : {}),
          };
          await writeClaimsMap(projectRoot, claims);
          return { ok: true, claim: { ...claims[key] }, refreshed: true };
        }
        // Same owner, NEWER cycle: a new grant for the new cycle. Falls through to the takeover
        // below, so the generation bumps and the old cycle's token is fenced.
      }
      if (requireTermination && ownerToken.startsWith('deleg:')) {
        // Never launch a worker whose immutable handback tuple cannot be persisted.
        // Do not evict old identities: a delayed notification must not target a new grant.
        let delegations = {};
        try {
          const stored = JSON.parse(await fs.readFile(taskClaimsPath(projectRoot), 'utf8'));
          if (stored.delegations !== undefined && !isPlainObject(stored.delegations)) {
            return { ok: false, reason: 'claims-unreadable' };
          }
          delegations = stored.delegations || {};
        } catch (error) {
          if (error?.code !== 'ENOENT') return { ok: false, reason: 'claims-unreadable' };
        }
        if (delegations[`${ownerToken}/${key}`]) {
          return { ok: false, reason: 'delegation-identity-reused' };
        }
        if (Object.keys(delegations).length >= 4096) {
          return { ok: false, reason: 'delegation-registry-full' };
        }
      }
      // `generation` is the fencing token: every fresh grant or takeover bumps it, so a result
      // committed by an owner whose claim lapsed can be told apart from the current holder's.
      const generation = (Number(existing?.generation) || 0) + 1;
      const claim = {
        owner: ownerToken,
        heartbeat: now,
        claimedAt: now,
        grantId: crypto.randomUUID(),
        ttlMs: ttl,
        generation,
        ...(claimCycle ? { cycle: claimCycle } : {}),
        ...(sessionId ? { sessionId: String(sessionId) } : {}),
      };
      claims[key] = claim;
      const delegations = await writeClaimsMap(projectRoot, claims);
      return {
        ok: true,
        claim: { ...claim },
        ...(ownerToken.startsWith('deleg:') && !delegations[`${ownerToken}/${key}`]
          ? { completionRecovery: 'lease-only' } : {}),
        ...(isPlainObject(existing) ? { tookOver: true } : {}),
      };
    });
    // withAsyncLock wraps the callback result as { ok, value } — unwrap it; a
    // lock failure (ok:false, no value) fails closed below.
    if (outcome?.ok === true && isPlainObject(outcome.value)) return outcome.value;
    return { ok: false, reason: outcome?.value?.reason ?? outcome?.reason ?? 'busy' };
  } catch {
    return { ok: false, reason: 'busy' }; // fail closed: no claim, no execution right
  }
}

/** Refresh the heartbeat of a claim this owner still holds. Never creates one. */
export async function heartbeatTaskClaim(projectRoot, taskId, {
  owner = null,
  cycle = null,
  generation = null,
  now = Date.now(),
  deadlineMs = RUN_JOURNAL_LOCK_BUDGET_MS,
} = {}) {
  const key = safeTaskId(taskId);
  const ownerToken = normalizeClaimOwner(owner);
  const beatCycle = normalizeClaimCycle(cycle);
  try {
    const outcome = await withAsyncLock(taskClaimsPath(projectRoot), { deadlineMs }, async () => {
      const read = await readClaimsMap(projectRoot);
      if (!read.ok) return { ok: false, reason: read.reason };
      const existing = read.claims[key];
      if (!isPlainObject(existing)) return { ok: false, reason: 'no-claim' };
      if (existing.owner !== ownerToken) return { ok: false, reason: 'owner-mismatch' };
      // Same fences as release: an old-cycle / superseded-generation holder must not keep a
      // newer grant alive.
      if (claimCycleDiffers(existing, beatCycle)) return { ok: false, reason: 'cycle-mismatch' };
      if (generation !== null && Number(existing.generation) !== Number(generation)) {
        return { ok: false, reason: 'generation-mismatch' };
      }
      read.claims[key] = { ...existing, heartbeat: now };
      await writeClaimsMap(projectRoot, read.claims);
      return { ok: true, claim: { ...read.claims[key] } };
    });
    if (outcome?.ok === true && isPlainObject(outcome.value)) return outcome.value;
    return { ok: false, reason: outcome?.value?.reason ?? outcome?.reason ?? 'busy' };
  } catch {
    return { ok: false, reason: 'busy' };
  }
}

// Notifications name the original tool-use-id, not the worker's task-id.
export async function releaseCompletedDelegation(projectRoot, toolUseId, sessionId) {
  if (!toolUseId || !sessionId) return;
  let grants;
  let legacy = {};
  try {
    const store = JSON.parse(await fs.readFile(taskClaimsPath(projectRoot), 'utf8'));
    grants = store.delegations || {};
    if (isPlainObject(store.claims)) legacy = store.claims;
  } catch { return; }
  if (!isPlainObject(grants)) return;
  // Pre-grant claims (written before grant ids existed) have no registry entry. The same
  // authenticated handback (original tool-use id + session) still ends them; a claim that
  // carries a grantId is only ever released through its registered grant above.
  for (const [taskId, claim] of Object.entries(legacy)) {
    if (!isPlainObject(claim) || (claim.grantId !== undefined && claim.grantId !== null) || claim.owner !== `deleg:${toolUseId}`
      || claim.sessionId !== sessionId || !Number.isInteger(claim.generation)) continue;
    await releaseTaskClaim(projectRoot, taskId, { owner: claim.owner, cycle: claim.cycle, generation: claim.generation });
  }
  for (const grant of Object.values(grants)) {
    if (!isPlainObject(grant) || typeof grant.owner !== 'string' || !grant.owner.startsWith('deleg:')
      || typeof grant.taskId !== 'string' || !grant.taskId.trim()
      || !Number.isInteger(grant.generation) || grant.generation < 1
      || typeof grant.grantId !== 'string' || !grant.grantId
      || grant.owner !== `deleg:${toolUseId}` || grant.sessionId !== sessionId) continue;
    await releaseTaskClaim(projectRoot, grant.taskId, { owner: grant.owner, cycle: grant.cycle,
      generation: grant.generation, grantId: grant.grantId });
  }
}

/** Release a claim. Only the owner can remove it; absent claims release clean. */
export async function releaseTaskClaim(projectRoot, taskId, {
  owner = null,
  cycle = null,
  generation = null,
  grantId = null,
  deadlineMs = RUN_JOURNAL_LOCK_BUDGET_MS,
} = {}) {
  const key = safeTaskId(taskId);
  const ownerToken = normalizeClaimOwner(owner);
  const releaseCycle = normalizeClaimCycle(cycle);
  try {
    const outcome = await withAsyncLock(taskClaimsPath(projectRoot), { deadlineMs }, async () => {
      const read = await readClaimsMap(projectRoot);
      if (!read.ok) return { ok: false, reason: read.reason };
      const existing = read.claims[key];
      if (!isPlainObject(existing)) return { ok: true, released: false };
      if (existing.owner !== ownerToken) return { ok: false, reason: 'owner-mismatch' };
      // Cycle + generation fences: a late release from an older cycle, or by a holder whose
      // generation was superseded, must not delete the current claim.
      if (claimCycleDiffers(existing, releaseCycle)) return { ok: false, reason: 'cycle-mismatch' };
      if (generation !== null && Number(existing.generation) !== Number(generation)) {
        return { ok: false, reason: 'generation-mismatch' };
      }
      if (grantId !== null && existing.grantId !== grantId) return { ok: false, reason: 'grant-mismatch' };
      delete read.claims[key];
      await writeClaimsMap(projectRoot, read.claims);
      return { ok: true, released: true };
    });
    if (outcome?.ok === true && isPlainObject(outcome.value)) return outcome.value;
    return { ok: false, reason: outcome?.value?.reason ?? outcome?.reason ?? 'busy' };
  } catch {
    return { ok: false, reason: 'busy' };
  }
}

/**
 * Read one claim: `{ claimed: true, active, claim }` when present, else
 * `{ claimed: false }`. Lock-free read — the atomic publish means a reader sees
 * the old or the new map, never a torn one.
 */
export async function readTaskClaim(projectRoot, taskId, { now = Date.now() } = {}) {
  const read = await readClaimsMap(projectRoot);
  if (!read.ok) return { claimed: false, unreadable: true };
  const existing = read.claims[safeTaskId(taskId)];
  if (!isPlainObject(existing)) return { claimed: false };
  return { claimed: true, active: claimActive(existing, now), claim: { ...existing } };
}

// ─── delegation → claim wiring ──────────────────────────────────────────────
// The PreToolUse delegation guard acquires, the PostToolUse receipt hook releases. Only
// write-capable executor agents claim (a reviewer/planner touching the same task must not
// be blocked by — or block — the executor), and only a task id that names ONE task: the
// FIRST `TASK-…` in the delegation text is the primary task (later ids are dependencies).
export const CLAIMING_AGENT_TYPES = new Set(['feature-implementer', 'bug-debugger']);
export const DELEGATED_CLAIM_TTL_MS = 30 * 60 * 1000;
// Parent activity is not proof that a delegated worker is still alive.
export const DELEGATED_CLAIM_MAX_RENEWAL_MS = 8 * DELEGATED_CLAIM_TTL_MS;
const DELEGATED_TASK_ID_RE = /\bTASK-(?:C\d+-)?\d+\b/gi;
// A TASK id directly after an execution verb is the delegation's primary task; ids elsewhere in
// the text are dependencies or context ("after TASK-001", "see TASK-004").
const DELEGATED_PRIMARY_RE = /\b(?:execute|implement|run|do|fix|complete|finish|work\s+on|resume|retry|start)\s+(?:the\s+)?(?:task\s+)?(TASK-(?:C\d+-)?\d+)\b/i;

function structuredTaskId(source) {
  const meta = isPlainObject(source?.metadata) ? source.metadata : {};
  const raw = source?.task_id ?? source?.taskId ?? meta.task_id ?? meta.taskId;
  return typeof raw === 'string' && /^TASK-(?:C\d+-)?\d+$/i.test(raw.trim()) ? raw.trim().toUpperCase() : null;
}

/**
 * Resolve the ONE task a delegation executes. Authority order: structured id field > id after an
 * execution verb > the sole distinct id > (several ids, no verb) the first id the caller can
 * validate against the task store. Anything unresolvable claims nothing rather than guessing.
 */
function resolveDelegatedTaskId(entry, isKnownTask) {
  if (entry.structured) return entry.structured;
  const verbLed = DELEGATED_PRIMARY_RE.exec(entry.text);
  if (verbLed) return verbLed[1].toUpperCase();
  const ids = [...new Set((entry.text.match(DELEGATED_TASK_ID_RE) || []).map((id) => id.toUpperCase()))];
  if (ids.length === 1) return ids[0];
  if (ids.length > 1 && typeof isKnownTask === 'function') return ids.find((id) => isKnownTask(id)) ?? null;
  return null;
}

/** @returns {Array<{taskId:string, agent:string}>} */
export function delegatedClaimTargets(toolInput, { isKnownTask = null } = {}) {
  const input = isPlainObject(toolInput) ? toolInput : {};
  const entries = Array.isArray(input.tasks) && input.tasks.length
    ? input.tasks.map((t) => ({
      agent: t?.agent || t?.subagent_type,
      structured: structuredTaskId(t) || structuredTaskId(input),
      text: [t?.task, t?.name, t?.prompt, t?.description].filter((v) => typeof v === 'string').join('\n'),
    }))
    : [{
      agent: input.subagent_type || input.agent || input.agent_type,
      structured: structuredTaskId(input),
      text: [input.prompt, input.description, input.task].filter((v) => typeof v === 'string').join('\n'),
    }];
  const targets = [];
  const seen = new Set();
  for (const entry of entries) {
    const agent = String(entry.agent ?? '').toLowerCase();
    if (!CLAIMING_AGENT_TYPES.has(agent)) continue;
    const taskId = resolveDelegatedTaskId(entry, isKnownTask);
    if (taskId && !seen.has(taskId)) {
      seen.add(taskId);
      targets.push({ taskId, agent });
    }
  }
  return targets;
}

/** Stable owner token for one delegation; a session id cannot identify siblings. */
export function delegatedClaimOwner(payload) {
  const id = payload?.tool_use_id;
  return typeof id === 'string' && id ? `deleg:${id}` : null;
}

/**
 * Lease renewal: a delegated agent that runs longer than the claim TTL keeps its claim alive
 * through its own session activity. Any tool event of the owning session (the parent's hooks
 * fire for subagent tool calls too) refreshes that session's active claims, so a LIVE task is
 * never handed to a second agent by TTL alone; only a session that went silent for a full TTL
 * loses its claim. `cycle` (the run's current `Cycle:`) scopes the renewal to this run: a
 * claim stamped with a DIFFERENT cycle is a previous cycle's ghost on a reused task id, and
 * the session's continued activity must not keep it alive — it expires by its TTL instead.
 * Unstamped claims renew as before. Lock-free pre-check keeps the common call (nothing due)
 * free of I/O writes.
 */
export async function renewSessionClaims(projectRoot, sessionId, {
  cycle = null,
  now = Date.now(),
  deadlineMs = RUN_JOURNAL_LOCK_BUDGET_MS,
} = {}) {
  const sid = typeof sessionId === 'string' ? sessionId : '';
  if (!sid) return { renewed: 0 };
  const currentCycle = normalizeClaimCycle(cycle);
  const due = (claim) => isPlainObject(claim) && claim.sessionId === sid && claimActive(claim, now)
    && (!String(claim.owner || '').startsWith('deleg:')
      || now - Number(claim.claimedAt ?? claim.heartbeat) < DELEGATED_CLAIM_MAX_RENEWAL_MS)
    && now - Number(claim.heartbeat) > Number(claim.ttlMs) / 10
    // A provably foreign-cycle claim is never renewed: the ghost ages out.
    && !(currentCycle && claim.cycle && claim.cycle !== currentCycle);
  const peek = await readClaimsMap(projectRoot);
  if (!peek.ok || !Object.values(peek.claims).some(due)) return { renewed: 0 };
  try {
    const outcome = await withAsyncLock(taskClaimsPath(projectRoot), { deadlineMs }, async () => {
      const read = await readClaimsMap(projectRoot);
      if (!read.ok) return { renewed: 0 };
      let renewed = 0;
      for (const [key, claim] of Object.entries(read.claims)) {
        if (due(claim)) {
          read.claims[key] = { ...claim, heartbeat: now, claimedAt: claim.claimedAt ?? claim.heartbeat };
          renewed += 1;
        }
      }
      if (renewed) await writeClaimsMap(projectRoot, read.claims);
      return { renewed };
    });
    return outcome?.ok === true && isPlainObject(outcome.value) ? outcome.value : { renewed: 0 };
  } catch {
    return { renewed: 0 };
  }
}

/**
 * Fence check for result commits: true only while `owner` still holds an ACTIVE claim on the
 * task (and, when given, at the same generation). An owner whose lease lapsed and was taken over
 * must not commit — the new holder's generation differs.
 */
export async function verifyTaskClaimFence(projectRoot, taskId, { owner, generation = null, grantId = null, now = Date.now() } = {}) {
  const read = await readTaskClaim(projectRoot, taskId, { now });
  if (!read.claimed || !read.active) return false;
  if (read.claim.owner !== owner) return false;
  if (grantId !== null && read.claim.grantId !== grantId) return false;
  return generation === null || read.claim.generation === generation;
}

/**
 * Count the ACTIVE claims in the registry — the `agents:none-running` exit
 * predicate's input. Returns null only when the registry exists but cannot be
 * read (unknown state must read as unmet, never as "none running").
 */
export async function countActiveTaskClaims(projectRoot, { now = Date.now() } = {}) {
  const read = await readClaimsMap(projectRoot);
  if (!read.ok) return null;
  return Object.values(read.claims).filter((claim) => claimActive(claim, now)).length;
}

// --- Archive-time status snapshot ---------------------------------------------------
// INDEX.md owns the task lifecycle; a task file's own `- Status:` header is executor-written
// and goes stale (`ready`) once the task is archived. `archiveCycleSnapshot` persists the
// current INDEX rows beside the archived task files (`ARCHIVE/cycle-NN/INDEX.md`),
// which is what the Stop predicate (stop-coordinator `evalFinalizedCycles`) reads. Idempotent,
// crash-safe (run it BEFORE the INDEX reset; a retry after a partial archive just re-derives),
// and fail-closed: a non-terminal live row is recorded as-is, never promoted.

const TERMINAL_TASK_STATUSES = new Set(['done', 'cancelled_superseded']);

function indexRows(text) {
  const rows = new Map();
  for (const line of String(text).split('\n')) {
    const row = line.trim();
    if (!/^\|\s*TASK-/i.test(row)) continue;
    const cells = rowCells(row); // keep empty cells: columns must not shift
    rows.set(String(cells[0]).toUpperCase(), { cells, status: String(cells[4] || '').toLowerCase() });
  }
  return rows;
}

/**
 * Snapshot the live INDEX rows of tasks already moved into `ARCHIVE/cycle-<NN>/`
 * (or an existing legacy lowercase cycle) and stamp each archived task
 * header with its terminal INDEX status. Returns `{ ok, cycle, snapshotted, stamped, unchanged }`.
 */
export async function archiveCycleSnapshot(projectRoot, cycle) {
  const nn = String(cycle).padStart(2, '0');
  if (!/^\d{2,}$/.test(nn)) return { ok: false, reason: 'bad-cycle' };
  const ai = path.join(projectRoot, 'docs', 'AI_HANDOFF');
  let dir = path.join(ai, 'ARCHIVE', `cycle-${nn}`);
  // Recovery of an already-moved legacy cycle must not lose its task records on
  // case-sensitive hosts. New cycles are created by F3 under ARCHIVE only.
  try {
    await fs.access(dir);
  } catch (error) {
    if (error?.code !== 'ENOENT') return { ok: false, reason: 'archive-unreadable' };
    const legacy = path.join(ai, 'archive', `cycle-${nn}`);
    try { await fs.access(legacy); dir = legacy; } catch (legacyError) {
      if (legacyError?.code !== 'ENOENT') return { ok: false, reason: 'legacy-archive-unreadable' };
    }
  }
  // Archive writes must never follow a project record symlink into another workspace.
  for (const target of [path.join(projectRoot, 'docs'), ai, path.dirname(dir), dir, path.join(dir, 'INDEX.md')]) {
    try {
      if ((await fs.lstat(target)).isSymbolicLink()) return { ok: false, reason: 'archive-symlink' };
    } catch (error) {
      if (error?.code !== 'ENOENT') return { ok: false, reason: 'archive-unreadable' };
    }
  }
  const snapPath = path.join(dir, 'INDEX.md');
  let live = new Map();
  try { live = indexRows(await fs.readFile(path.join(ai, 'INDEX.md'), 'utf8')); } catch { /* header-only / missing → rely on prior snapshot */ }
  let prior = new Map();
  try {
    const priorText = await fs.readFile(snapPath, 'utf8');
    const taskRows = priorText.split('\n').map((line) => line.trim()).filter((line) => /^\|\s*TASK-/i.test(line));
    if (taskRows.length === 0 || taskRows.some((row) => !row.endsWith('|') || rowCells(row).length !== 8)) {
      return { ok: false, reason: 'prior-snapshot-malformed' };
    }
    prior = indexRows(priorText);
    if (prior.size !== taskRows.length) return { ok: false, reason: 'prior-snapshot-malformed' };
  } catch (error) {
    if (error?.code !== 'ENOENT') return { ok: false, reason: 'prior-snapshot-unreadable' };
  }
  // Only task files already inside THIS cycle's archive folder are snapshotted (F3 moves them
  // first). Task ids restart per cycle, so the live `tasks/` and live INDEX rows of a LATER
  // cycle must never be attributed here: an existing snapshot row is immutable (prior wins);
  // a live row only fills an id that has no snapshot row yet.
  const ids = new Set();
  const taskFiles = new Map();
  try {
    for (const f of await fs.readdir(dir)) {
      if (!/^TASK-[\w.-]+\.md$/i.test(f)) continue;
      if ((await fs.lstat(path.join(dir, f))).isSymbolicLink()) return { ok: false, reason: 'archive-symlink' };
      const id = f.replace(/\.md$/i, '').toUpperCase();
      ids.add(id);
      if (!taskFiles.has(id)) taskFiles.set(id, []);
      taskFiles.get(id).push(f);
    }
  } catch (error) {
    return { ok: false, reason: error?.code === 'ENOENT' ? 'no-task-files' : 'archive-unreadable' };
  }
  if (ids.size === 0) return { ok: false, reason: 'no-task-files' };
  const merged = new Map();
  for (const id of [...ids].sort()) {
    const row = prior.get(id) || live.get(id);
    // A row of any other width would be written into a snapshot that no later read accepts.
    if (row && row.cells.length !== 8) return { ok: false, reason: 'index-row-malformed', task: id };
    if (row) merged.set(id, row);
  }
  const header = '# Archived INDEX snapshot (cycle ' + nn + ')\n\n'
    + '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n'
    + '|----|-------|----------|------|--------|-------|----------|------|\n';
  const body = [...merged.values()].map((r) => `| ${r.cells.join(' | ')} |`).join('\n');
  const next = `${header}${body}${body ? '\n' : ''}`;
  let unchanged = true;
  let current = null;
  try { current = await fs.readFile(snapPath, 'utf8'); } catch { /* none */ }
  if (merged.size > 0 && current !== next) {
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${snapPath}.${process.pid}.tmp`;
    await fs.writeFile(tmp, next, 'utf8');
    await fs.rename(tmp, snapPath);
    unchanged = false;
  }
  let stamped = 0;
  for (const [id, row] of merged) {
    if (!TERMINAL_TASK_STATUSES.has(row.status)) continue;
    for (const filename of taskFiles.get(id)) {
      const file = path.join(dir, filename);
      let text;
      try { text = await fs.readFile(file, 'utf8'); } catch { continue; }
      const m = text.match(/^(-\s*Status:\s*`?)([\w-]+)(`?)/im);
      if (!m || m[2].toLowerCase() === row.status) continue;
      await fs.writeFile(file, text.replace(m[0], `${m[1]}${row.status}${m[3]}`), 'utf8');
      stamped += 1;
    }
  }
  return { ok: true, cycle: nn, snapshotted: merged.size, stamped, unchanged: unchanged && stamped === 0 };
}

// --- CLI (diagnostics) ---------------------------------------------------------

function parseCliFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const match = /^--([\w-]+)$/.exec(argv[i]);
    if (match) {
      // A following `--flag` is the next flag, never this flag's value.
      const next = argv[i + 1];
      const hasValue = next !== undefined && !/^--[\w-]+$/.test(next);
      flags[match[1]] = hasValue ? next : '';
      if (hasValue) i += 1;
    }
  }
  return flags;
}

async function main() {
  const [command, rootArg, taskId, ...rest] = process.argv.slice(2);
  const projectRoot = path.resolve(rootArg || process.cwd());
  const flags = parseCliFlags(rest);
  if (command === 'read' && taskId) {
    // BL-024 (session-pickup): the pickup path's state-verify receipt — compare
    // the recorded fingerprints against the live index/config so a stale
    // record reports the divergence instead of being trusted silently.
    const sourceFingerprint = await resumableRunSourceFingerprint(projectRoot);
    const result = await readResumableRun(projectRoot, {
      taskId,
      taskBoundary: typeof flags.boundary === 'string' && flags.boundary !== ''
        ? flags.boundary
        : undefined,
      sourceFingerprint,
    });
    const output = {
      ...result,
      stateVerify: {
        result: result.status === 'fresh' ? 'pass' : 'fail',
        changed: result.changed ?? [],
        cursor: result.record
          ? {
              phase: result.record.workflow?.phase ?? null,
              completedBlocks: result.record.workflow?.completedBlocks ?? [],
              nextAction: result.record.nextAction ?? null,
            }
          : null,
      },
    };
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return;
  }
  if (command === 'suspend' && taskId) {
    // BL-024 (PB-U20 suspend half): checkpoint progress into a record the
    // pickup `read` above consumes — persist + report, never write unlocked.
    const result = await suspendResumableRun(projectRoot, {
      taskId,
      taskBoundary: typeof flags.boundary === 'string' && flags.boundary !== ''
        ? flags.boundary
        : null,
      phase: flags.phase,
      nextAction: typeof flags.next === 'string' && flags.next !== '' ? flags.next : null,
      completedBlocks: typeof flags.completed === 'string' && flags.completed !== ''
        ? flags.completed.split(',').map((entry) => entry.trim()).filter(Boolean)
        : [],
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok && !result.journaled) process.exitCode = 3;
    return;
  }
  if (command === 'archive-cycle' && taskId) {
    const result = await archiveCycleSnapshot(projectRoot, taskId);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok) process.exitCode = 3;
    return;
  }
  if (command === 'queue-status') {
    // Read-only queued/ lifecycle inventory (eligible / excluded / invalid) — the same classifier
    // the Stop gate uses. Lazy import: the coordinator is only needed for this command.
    const { classifyQueuedBlueprints, parseScopeQueue } = await import(new URL('./stop-coordinator.mjs', import.meta.url).href);
    const qflags = parseCliFlags([taskId, ...rest].filter((v) => v !== undefined));
    const scope = typeof qflags.scope === 'string' ? parseScopeQueue(qflags.scope) : null;
    const result = await classifyQueuedBlueprints(projectRoot, { scope });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok) process.exitCode = 3;
    return;
  }
  if ((command === 'claim' || command === 'release') && taskId) {
    // Main-agent participation in the existing claim registry (no second scheduler): the
    // orchestrator that must run a task itself claims it first; the guard honours `main:<session>`.
    const owner = typeof flags.owner === 'string' && flags.owner ? flags.owner : null;
    if (!owner) {
      // A random owner token would never match the guard's `main:<session>` check and could
      // not be released — refuse instead of minting an unusable claim.
      process.stderr.write('claim|release requires --owner <main:session>\n');
      process.exitCode = 2;
      return;
    }
    const result = command === 'claim'
      ? await acquireTaskClaim(projectRoot, taskId.toUpperCase(), {
        owner,
        sessionId: owner.includes(':') ? owner.slice(owner.indexOf(':') + 1) : null,
        ttlMs: DELEGATED_CLAIM_TTL_MS,
        requireTermination: true,
        // Optional cycle stamp (`--cycle 2`) so a main-agent claim participates
        // in the same cross-cycle reconcile the delegation path uses.
        cycle: typeof flags.cycle === 'string' ? flags.cycle : null,
      })
      : await releaseTaskClaim(projectRoot, taskId.toUpperCase(), {
        owner,
        cycle: typeof flags.cycle === 'string' ? flags.cycle : null,
        generation: typeof flags.generation === 'string' ? flags.generation : null,
      });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.ok === false) process.exitCode = 3;
    return;
  }
  process.stderr.write(
    'usage: resumable-run.mjs read <projectRoot> <taskId> [--boundary <id>]\n'
    + '       resumable-run.mjs archive-cycle <projectRoot> <NN>\n'
    + '       resumable-run.mjs queue-status <projectRoot> [--scope <slug,slug|none>]\n'
    + '       resumable-run.mjs claim|release <projectRoot> <taskId> --owner <main:session> [--cycle <NN>] [--generation <N>]\n'
    + '       resumable-run.mjs suspend <projectRoot> <taskId> [--boundary <id>] '
    + '[--phase <phase>] [--next <action>] [--completed <a,b,...>]\n',
  );
  process.exitCode = 2;
}

function isDirectRun() {
  const argvPath = process.argv[1];
  if (!argvPath) return Promise.resolve(false);
  // Compare real paths: a project under a symlinked root makes import.meta.url
  // resolve to the real path while argv[1] keeps the symlinked spelling.
  return fs.realpath(argvPath)
    .then((real) => real === fileURLToPath(import.meta.url))
    .catch(() => false);
}

isDirectRun().then((direct) => {
  if (direct) return main();
  return undefined;
});
