/**
 * agentRuntime/eventStore.js — decision-first-runtime G1 storage prototype
 * (SPEC §4, §5 G1-FR03/05/06, §6 crash windows).
 *
 * Layout under `dir`:
 *   events/<operationId>.jsonl  append-only SemanticEvent journal (truth)
 *   state/<operationId>.json    guarded operation state (cache — replay wins)
 *   continuations.jsonl         durable continuation registrations
 *   consumptions.jsonl          durable consumptionKey records
 *
 * Crash windows (SPEC §6):
 *   - continuation registration: appended to continuations.jsonl BEFORE the
 *     operation is started — the API has no "start"; a registered continuation
 *     whose operation journal never appears is `orphaned` and never auto-fires.
 *   - event append: a crash mid-line leaves a truncated tail; readers discard
 *     the tail and the last good seq remains the cursor.
 *   - transition commit: state file is a cache; replay derives state from the
 *     journal — no event is ever lost to a missing state write.
 *   - consumption commit: consumptionKey records are checked before
 *     consumption; a re-delivery of the same consuming event is an idempotent
 *     no-op (duplicate), never a second consumption.
 *   - migration: output is written to temp files then atomically renamed;
 *     corrupt input fails closed before any output is produced.
 *
 * Prototype scope (omp, flag-gated by TASK-004 — this module performs no
 * config reads and writes nothing unless called).
 */

import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

import { withFileLock } from '../fileOps.js';

import { writeRunArtifact } from './artifacts.js';

import {
  CONTRACT_VERSION,
  OPERATION_STATES,
  validateSemanticEvent,
  validateEventOrder,
} from './contract.js';

export class EventStoreError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'EventStoreError';
    this.code = code;
  }
}

const JOURNAL_DIR = 'events';
const STATE_DIR = 'state';
const CONTINUATIONS_FILE = 'continuations.jsonl';
const CONSUMPTIONS_FILE = 'consumptions.jsonl';

// W2-B2: operationId becomes a filename via path.join — anything outside a
// strict filename charset, or containing a `..` segment (even 'a..b'), can
// write or read a journal/state file OUTSIDE the store. Reject typed before
// any path math. `:` is kept: engine opIds are `<planInstanceId>:<nodeId>`
// (vmEngine/shadowRun) and it is not a path separator on any shipped host.
// Exported (W2-A03): this is the ONE canonical opId rule — CLI surfaces
// (telemetry export-run) must validate with it, never re-derive a copy.
const OPERATION_ID_RE = /^[A-Za-z0-9._:-]+$/;

export const isValidOperationId = (id) =>
  typeof id === 'string' && OPERATION_ID_RE.test(id) && !id.includes('..');

function assertOperationId(id) {
  if (!isValidOperationId(id)) {
    throw new EventStoreError('invalid_operation_id', `unsafe operationId ${JSON.stringify(id)}`);
  }
}

const journalPath = (dir, operationId) => {
  assertOperationId(operationId);
  return path.join(dir, JOURNAL_DIR, `${operationId}.jsonl`);
};
const statePath = (dir, operationId) => {
  assertOperationId(operationId);
  return path.join(dir, STATE_DIR, `${operationId}.json`);
};

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/** Atomic write: temp file + fsync + rename (SPEC §6 migration/state windows). */
async function writeFileAtomic(target, data) {
  // C90-15: pid-only tmp names collide between concurrent writers in one
  // process (second rename ENOENTs the first writer's tmp). Per-call UUID
  // makes each atomic write private.
  const tmp = `${target}.tmp-${process.pid}-${crypto.randomUUID()}`;
  const handle = await fs.open(tmp, 'w');
  try {
    await handle.writeFile(data, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(tmp, target);
}

/**
 * A crash mid-append leaves a last line with no newline. Appending straight after
 * it glues two records into one terminated, unparseable line, which every later
 * read rejects. Finish the line when it is a whole record (readers keep it),
 * else drop it (readers discard it).
 */
async function closeTornTail(file) {
  let handle;
  try {
    handle = await fs.open(file, 'r');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  try {
    const { size } = await handle.stat();
    const last = Buffer.alloc(1);
    if (size === 0 || ((await handle.read(last, 0, 1, size - 1)).bytesRead === 1 && last[0] === 10)) return;
  } finally {
    await handle.close();
  }
  const raw = await fs.readFile(file);
  const keep = raw.lastIndexOf(10) + 1;
  try {
    JSON.parse(raw.toString('utf8', keep));
  } catch {
    await fs.truncate(file, keep);
    return;
  }
  await fs.appendFile(file, '\n');
}

/** Append one line and fsync. Callers hold the file's lock. */
async function appendLine(file, obj) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await closeTornTail(file);
  const handle = await fs.open(file, 'a');
  try {
    await handle.writeFile(`${JSON.stringify(obj)}\n`, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Parse raw JSONL text. A final line without a terminating newline that fails
 * to parse is a crash-truncated tail → discarded, `truncatedTail: true`
 * (logged by caller). A malformed line mid-file is corruption → throws
 * journal_corrupt. Shared by journal files and JSONL sidecars so both follow
 * the same torn-tail/fail-closed contract.
 */
function parseJsonLines(raw, label) {
  const endsWithNewline = raw.endsWith('\n');
  const lines = raw.split('\n');
  if (endsWithNewline) lines.pop(); // trailing empty segment

  const records = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === '') continue;
    const isLast = i === lines.length - 1;
    try {
      records.push(JSON.parse(line));
    } catch {
      if (isLast && !endsWithNewline) {
        // crash mid-write: truncated tail is recoverable
        return { records, truncatedTail: true };
      }
      throw new EventStoreError(
        'journal_corrupt',
        `corrupt journal line ${i + 1} in ${label}`,
      );
    }
  }
  return { records, truncatedTail: false };
}

/**
 * Parse a journal file. Returns `{ events, truncatedTail }`:
 * - a final line without a terminating newline or with unparseable JSON is a
 *   crash-truncated tail → discarded, `truncatedTail: true` (logged by caller).
 * - a malformed line mid-file is corruption → throws journal_corrupt.
 */
async function parseJournalFile(file) {
  if (!(await pathExists(file))) return { events: [], truncatedTail: false };
  const raw = await fs.readFile(file, 'utf8');
  if (raw.length === 0) return { events: [], truncatedTail: false };
  const { records: events, truncatedTail } = parseJsonLines(raw, file);
  return { events, truncatedTail };
}

/**
 * Scan the journal and build the ordering cursor. Mirrors readJournal's
 * semantics: truncated tail is skipped; mid-file corruption throws.
 */
async function loadCursor(dir, operationId) {
  const { events, truncatedTail } = await parseJournalFile(journalPath(dir, operationId));
  if (truncatedTail) {
    // eslint-disable-next-line no-console
    console.warn(`eventStore: discarded truncated tail line in journal for ${operationId}`);
  }
  const cursor = { lastSeq: 0, seenEventIds: new Set() };
  for (const event of events) {
    const v = validateEventOrder(event, cursor);
    if (!v.ok) {
      throw new EventStoreError(v.code, `journal seq violation at seq ${event.seq}`);
    }
  }
  return cursor;
}

/**
 * Append a validated SemanticEvent to the operation journal. Envelope and
 * ordering are validated against contract.js; duplicate eventId is an
 * idempotent no-op; a seq collision with a DIFFERENT eventId rejects
 * out_of_order; a future seq rejects out_of_order. The line is fsync'd
 * before returning — once this resolves, the event survives a crash.
 *
 * The loadCursor→appendLine pair runs under a per-journal `withFileLock`:
 * without it two writers can both validate against the same cursor and
 * commit two records at one seq, permanently corrupting the journal.
 * Lock-wait expiry fails closed with `journal_lock_timeout` — the append is
 * never run unlocked.
 *
 * @param {string} dir store root
 * @param {object} event SemanticEvent (contract v1)
 * @param {object} [opts] `{ hooks: { afterAppend }, lockStaleMs, lockMaxWaitMs }`
 *   — hooks for test fault injection; lock knobs default to fileOps policy
 * @returns {Promise<{seq:number, duplicate?:boolean}>}
 */
export async function appendEvent(dir, event, opts = {}) {
  const shape = validateSemanticEvent(event);
  if (!shape.ok) throw new EventStoreError(shape.code, shape.code);

  const jPath = journalPath(dir, event.operationId);
  const result = await withFileLock(jPath, async () => {
    const cursor = await loadCursor(dir, event.operationId);
    const order = validateEventOrder(event, cursor);
    if (!order.ok) throw new EventStoreError(order.code, order.code);
    if (order.duplicate) {
      // contract.js pins `seq <= lastSeq` → duplicate for journal replay, but
      // for appends a seq collision with an UNSEEN eventId is a conflicting
      // write, not an idempotent re-delivery — reject it instead of letting
      // a second writer believe its (uncommitted) event landed
      if (!cursor.seenEventIds.has(event.eventId)) {
        throw new EventStoreError('out_of_order', `seq ${event.seq} already committed`);
      }
      return { seq: event.seq, duplicate: true };
    }

    await appendLine(jPath, event);
    return { seq: event.seq };
  }, { staleMs: opts.lockStaleMs, maxWaitMs: opts.lockMaxWaitMs });
  if (result === undefined) {
    // withFileLock fail-closed: the wait expired and the append was skipped —
    // surface it typed so callers never mistake a dropped write for success
    throw new EventStoreError('journal_lock_timeout', event.operationId);
  }
  if (!result.duplicate) await opts.hooks?.afterAppend?.(event);
  return result;
}

/**
 * Read an operation journal in seq order. Truncated tail lines are discarded
 * (crash-mid-write); mid-file corruption throws journal_corrupt.
 *
 * @param {string} dir
 * @param {string} operationId
 * @returns {AsyncIterable<object>}
 */
export async function* readJournal(dir, operationId) {
  const { events, truncatedTail } = await parseJournalFile(journalPath(dir, operationId));
  if (truncatedTail) {
    // eslint-disable-next-line no-console
    console.warn(`eventStore: discarded truncated tail line in journal for ${operationId}`);
  }
  for (const event of events) {
    const shape = validateSemanticEvent(event);
    if (!shape.ok) {
      throw new EventStoreError('journal_corrupt', `invalid event envelope at seq ${event?.seq}`);
    }
    yield event;
  }
}

// --- V-06 support-bundle excerpt surface -----------------------------------
// The privacy whitelist lives on the event itself (single convention —
// diagnostics.js and the support-bundle assembler share these constants).
// Values must match CODE_RE to surface; anything else is dropped silently,
// so free text can never ride a summary into a bundle.

const EXCERPT_STATE_SET = new Set(OPERATION_STATES);

/** Bounded code pattern — states, codes, digests only; never free text. */
const CODE_RE = /^[a-z0-9_.:-]{1,64}$/;

/** Whitelisted safePayload fields whose values are enumerated codes. */
const CODE_FIELDS = Object.freeze(['code', 'reason', 'status', 'kind', 'attempt']);
const NUMERIC_FIELDS = Object.freeze(['seq', 'step', 'attempt', 'count', 'durationMs']);

function codeValue(v) {
  return typeof v === 'string' && CODE_RE.test(v) ? v : null;
}

/**
 * Build a sanitized one-line summary from eventType + enumerated code
 * fields only. `from`/`to` are emitted only when they are known contract
 * states; raw `safePayload` text is NEVER copied.
 */
export function summarizeEvent(event) {
  const parts = [event.eventType];
  const p = event.safePayload;
  if (p !== null && typeof p === 'object' && !Array.isArray(p)) {
    for (const f of ['from', 'to']) {
      if (EXCERPT_STATE_SET.has(p[f])) parts.push(`${f}=${p[f]}`);
    }
    for (const f of CODE_FIELDS) {
      const v = codeValue(p[f]);
      if (v !== null) parts.push(`${f}=${v}`);
    }
    for (const f of NUMERIC_FIELDS) {
      if (Number.isFinite(p[f]) && !['from', 'to'].includes(f) && !CODE_FIELDS.includes(f)) {
        parts.push(`${f}=${p[f]}`);
      }
    }
  }
  return parts.join(' ');
}

/**
 * Sanitized journal excerpt (V-06): a bounded, content-free view of one
 * operation journal for support-bundle assembly. Unlike `readJournal`
 * this API NEVER throws — every failure mode becomes a typed status plus
 * a `gaps` marker so the bundle can declare the hole instead of failing:
 *
 *   status 'ok'         — journal parsed; `entries` may still be empty
 *   status 'missing'    — no journal file for this operation
 *   status 'corrupt'    — mid-file invalid line or malformed event;
 *                         entries before the bad line are kept
 *   status 'unreadable' — io failure opening/reading the file
 *
 * `truncated` flags a crash-torn final line (same tail rule as
 * `readJournal`). `gaps` entries are `{seq, code}` with bounded codes —
 * free-text failure details never reach the caller.
 *
 * @param {string} dir store root
 * @param {string} operationId
 * @param {object} [opts] `{ maxEntries }` (default 512, clamped ≥1)
 * @returns {Promise<{ operationId: string, status: string, truncated: boolean,
 *   entries: Array, gaps: Array }>}
 */
export async function readJournalExcerpt(dir, operationId, opts = {}) {
  const maxEntries = Number.isInteger(opts.maxEntries) ? Math.max(1, opts.maxEntries) : 512;
  const file = journalPath(dir, operationId);
  const gaps = [];
  const entries = [];
  let truncated = false;

  const excerpt = (e) => ({
    seq: e.seq,
    eventType: e.eventType,
    observedAt: e.observedAt,
    summary: summarizeEvent(e),
    artifactRefs: (Array.isArray(e.artifactRefs) ? e.artifactRefs : [])
      .filter((r) => typeof r === 'string'),
  });

  if (!(await pathExists(file))) {
    gaps.push({ seq: 0, code: 'journal_missing' });
    return { operationId, status: 'missing', truncated, entries, gaps };
  }

  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      gaps.push({ seq: 0, code: 'journal_missing' });
      return { operationId, status: 'missing', truncated, entries, gaps };
    }
    gaps.push({ seq: 0, code: 'journal_unreadable' });
    return { operationId, status: 'unreadable', truncated, entries, gaps };
  }

  // Line-by-line tolerant parse: unlike readJournal's all-or-nothing
  // parseJournalFile, the excerpt keeps the good prefix of a corrupt
  // journal and marks the hole — same torn-tail rule (unterminated or
  // unparseable final line is a crash artifact, never corruption).
  truncated = !raw.endsWith('\n');
  const lines = raw.split('\n');
  if (!truncated) lines.pop();
  let lastSeq = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === '') continue;
    const isLast = i === lines.length - 1;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      if (isLast && truncated) break; // torn tail — discarded silently
      gaps.push({ seq: lastSeq, code: 'journal_corrupt' });
      return { operationId, status: 'corrupt', truncated, entries, gaps };
    }
    const shape = validateSemanticEvent(event);
    if (!shape.ok) {
      gaps.push({
        seq: Number.isInteger(event?.seq) ? event.seq : lastSeq,
        code: codeValue(shape.code) ?? 'journal_corrupt',
      });
      return { operationId, status: 'corrupt', truncated, entries, gaps };
    }
    if (entries.length >= maxEntries) {
      gaps.push({ seq: event.seq ?? lastSeq, code: 'excerpt_truncated' });
      break;
    }
    entries.push(excerpt(event));
    lastSeq = Number.isInteger(event.seq) ? event.seq : lastSeq;
  }

  return { operationId, status: 'ok', truncated, entries, gaps };
}

/**
 * Write the guarded operation state file (cache only — the journal is truth).
 * Atomic temp+rename+fsync.
 *
 * @param {string} dir
 * @param {string} operationId
 * @param {object} state `{ state, ...meta }`
 * @param {object} [opts] `{ hooks: { beforeWrite } }` — test fault injection
 */
export async function writeOperationState(dir, operationId, state, opts = {}) {
  await opts.hooks?.beforeWrite?.();
  const file = statePath(dir, operationId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeFileAtomic(file, `${JSON.stringify({ operationId, ...state, contractVersion: CONTRACT_VERSION })}\n`);
}

/**
 * Derive operation state by replaying `operation.transition` events. Proves
 * the state file is a cache: a crash between event append and state write
 * loses nothing.
 *
 * @returns {Promise<{state:string|null, lastSeq:number}>}
 */
export async function deriveOperationState(dir, operationId) {
  let state = null;
  let lastSeq = 0;
  for await (const event of readJournal(dir, operationId)) {
    lastSeq = event.seq;
    if (event.eventType === 'operation.transition' && event.safePayload?.to) {
      state = event.safePayload.to;
    }
  }
  return { operationId, state, lastSeq };
}

/** appendLine for a shared sidecar: tail repair must not cut another writer's line. */
async function appendSidecar(file, record) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const written = await withFileLock(file, async () => {
    await appendLine(file, record);
    return true;
  });
  if (written === undefined) throw new EventStoreError('journal_lock_timeout', path.basename(file));
}

/**
 * Durably register a continuation BEFORE the operation it waits on can be
 * started (register-before-start invariant — this module exposes no "start"
 * API, so registration always precedes any operation activity a caller
 * performs). Appended fsync'd to continuations.jsonl.
 *
 * @param {string} dir
 * @param {object} continuation `{continuationId, planVersion, nodeId, operationId, afterSeq, selector, consumptionKey}`
 */
export async function registerContinuation(dir, continuation) {
  for (const f of ['continuationId', 'operationId', 'nodeId', 'consumptionKey']) {
    if (typeof continuation?.[f] !== 'string' || continuation[f] === '') {
      throw new EventStoreError('malformed_continuation', `missing ${f}`);
    }
  }
  const record = { ...continuation, status: 'registered' };
  await appendSidecar(path.join(dir, CONTINUATIONS_FILE), record);
  return record;
}

/**
 * Read a JSONL sidecar (continuations/consumptions). Same contract as
 * parseJournalFile: a crash-torn final line is discarded; mid-file
 * corruption throws journal_corrupt — never a raw SyntaxError.
 */
async function readRecords(file) {
  if (!(await pathExists(file))) return [];
  const raw = await fs.readFile(file, 'utf8');
  if (raw.length === 0) return [];
  const { records, truncatedTail } = parseJsonLines(raw, file);
  if (truncatedTail) {
    // eslint-disable-next-line no-console
    console.warn(`eventStore: discarded truncated tail line in ${path.basename(file)}`);
  }
  return records;
}

/**
 * Recovery pass: registered continuations whose operation journal never
 * appeared are marked `orphaned` and never auto-fire (SPEC §6 row 1).
 *
 * @returns {Promise<object[]>} continuations with resolved status
 */
export async function recoverContinuations(dir) {
  const records = await readRecords(path.join(dir, CONTINUATIONS_FILE));
  const out = [];
  for (const c of records) {
    const hasJournal = await pathExists(journalPath(dir, c.operationId));
    out.push({ ...c, status: hasJournal ? c.status : 'orphaned' });
  }
  return out;
}

/**
 * Consume a continuation for a delivered event. Idempotent on
 * `consumptionKey` plus the consuming event's `eventId`: a re-delivery of the
 * same event is a duplicate no-op even if the crash window hit between
 * consumption and the key record (SPEC §6 row 4).
 *
 * @returns {Promise<{consumed:boolean, duplicate?:boolean}>}
 */
export async function consumeContinuation(dir, continuationId, event) {
  const records = await readRecords(path.join(dir, CONTINUATIONS_FILE));
  const cont = records.find((c) => c.continuationId === continuationId);
  if (!cont) throw new EventStoreError('unknown_continuation', continuationId);
  if (cont.status === 'orphaned') {
    throw new EventStoreError('orphaned_continuation', continuationId);
  }

  const consumptionFile = path.join(dir, CONSUMPTIONS_FILE);
  const consumed = await readRecords(consumptionFile);
  const hit = consumed.find(
    (r) => r.consumptionKey === cont.consumptionKey || r.eventId === event.eventId,
  );
  if (hit) return { consumed: false, duplicate: true };

  await appendSidecar(consumptionFile, {
    continuationId,
    consumptionKey: cont.consumptionKey,
    eventId: event.eventId,
    seq: event.seq,
    consumedAt: new Date().toISOString(),
  });
  return { consumed: true };
}

/**
 * Migration prototype v0→v1. Reads a v0 journal dir (`<op>.jsonl` files with
 * `{id,op,n,kind,at,data}` lines), emits contract-v1 SemanticEvent JSONL files
 * in `outDir`. Deterministic: key order fixed, file order sorted → N runs on
 * the same input are byte-identical. Corrupt input fails closed BEFORE any
 * output is written; output lands via temp file + atomic rename per journal.
 *
 * @param {string} fromDir directory containing v0 `<op>.jsonl` files
 * @param {string} outDir output directory
 * @param {object} opts `{ from: 0, to: 1 }`
 * @returns {Promise<{migrated:number}>}
 */
export async function migrateJournal(fromDir, outDir, opts = {}) {
  const { from = 0, to = CONTRACT_VERSION } = opts;
  if (from !== 0 || to !== CONTRACT_VERSION) {
    throw new EventStoreError('unsupported_migration', `v${from}→v${to}`);
  }

  let names;
  try {
    names = (await fs.readdir(fromDir)).filter((n) => n.endsWith('.jsonl')).sort();
  } catch {
    throw new EventStoreError('journal_missing', fromDir);
  }

  // Phase 1: fully transform all input in memory — fail closed before any
  // output write (no partial migration state).
  const outputs = [];
  for (const name of names) {
    // raced unlink between readdir and read → typed error, not raw fs error
    let raw;
    try {
      raw = await fs.readFile(path.join(fromDir, name), 'utf8');
    } catch (err) {
      throw new EventStoreError('journal_missing', `${name}: ${err.message}`);
    }
    const lines = raw.split('\n').filter((l) => l !== '');
    const events = [];
    for (let i = 0; i < lines.length; i += 1) {
      let rec;
      try {
        rec = JSON.parse(lines[i]);
      } catch {
        throw new EventStoreError('journal_corrupt', `${name} line ${i + 1}`);
      }
      if (
        typeof rec?.id !== 'string' || typeof rec?.op !== 'string'
        || !Number.isInteger(rec?.n) || typeof rec?.kind !== 'string'
        || typeof rec?.at !== 'string'
      ) {
        throw new EventStoreError('journal_corrupt', `${name} line ${i + 1}: malformed v0 record`);
      }
      events.push({
        eventId: rec.id,
        operationId: rec.op,
        seq: rec.n,
        eventType: rec.kind === 'transition' ? 'operation.transition' : rec.kind,
        observedAt: rec.at,
        producerVersion: 'migrated-v0',
        contractVersion: CONTRACT_VERSION,
        privacyClass: 'internal',
        artifactRefs: [],
        safePayload: rec.data ?? {},
      });
      const shape = validateSemanticEvent(events[events.length - 1]);
      if (!shape.ok) {
        throw new EventStoreError('journal_corrupt', `${name} line ${i + 1}: ${shape.code}`);
      }
    }
    outputs.push({ name, body: events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '') });
  }

  // Phase 2: write each output via temp + atomic rename.
  await fs.mkdir(outDir, { recursive: true });
  for (const { name, body } of outputs) {
    await writeFileAtomic(path.join(outDir, name), body);
  }
  return { migrated: outputs.reduce((n, o) => n + (o.body ? o.body.trimEnd().split('\n').length : 0), 0) };
}

// --- C89-003: bounded run-artifact resolution (SPEC §5) --------------------
// `resolveRunArtifact` is the ONLY path that turns an envelope/journal ref
// back into bytes. Authorization and honesty rules:
//   - caller must name the run it is entitled to (`caller.runId`); a ref
//     tagged for another runId resolves `cross_run` and is never read;
//   - `sensitivity:'sensitive'` refs resolve only for `caller.role:'owner'`
//     (support/reviewer lanes get `redacted` — the ref may be named but the
//     content never leaks);
//   - the lexical path AND the physical realpath must stay inside runRoot —
//     `..`, absolute escapes, and symlinks out of the run dir all resolve
//     `path_escape` before a byte is read;
//   - `sha256` is mandatory on the ref: without it the bytes are
//     unverifiable, so the ref is `malformed_ref` rather than trusted;
//   - success returns `{bytes, sha256}` (frozen signature); every failure is
//     `{status:'unavailable', reason}` — typed, never a throw for ordinary
//     missing/corrupt evidence so the caller can mark the result `partial`.

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

const isNonEmptyString = (v) => typeof v === 'string' && v.length > 0;
const isPlainRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// W2-B3: artifacts are bounded at write time (~4 MiB) but the READ side was
// unbounded — a stale/crafted ref named any in-root file and readFile
// allocated the whole thing. Stat before read and refuse over the cap.
const DEFAULT_MAX_RESOLVE_BYTES = 64 * 1024 * 1024;

const unavailable = (reason) => ({ status: 'unavailable', reason });

/**
 * Resolve a bounded run-artifact ref for an authorized caller.
 *
 * @param {object} ref `{path, sha256, bytes?, runId?, truncated?, sensitivity?}`
 * @param {object} scope `{runRoot, caller:{runId, role?}, maxBytes?}` —
 *   `maxBytes` bounds the read (default 64 MiB); over-cap → `too_large`
 * @returns {Promise<{bytes:Uint8Array, sha256:string, truncated?:boolean}
 *           |{status:'unavailable', reason:string}>}
 */
export async function resolveRunArtifact(ref, { runRoot, caller, maxBytes } = {}) {
  if (!isPlainRecord(caller) || !isNonEmptyString(caller.runId)) {
    return unavailable('unauthorized');
  }
  if (!isPlainRecord(ref) || !isNonEmptyString(ref.path)) {
    return unavailable('malformed_ref');
  }
  if (isNonEmptyString(ref.runId) && ref.runId !== caller.runId) {
    return unavailable('cross_run');
  }
  if (ref.sensitivity === 'sensitive' && caller.role !== 'owner') {
    return unavailable('redacted');
  }
  if (!SHA256_HEX_RE.test(ref.sha256)) {
    return unavailable('malformed_ref');
  }
  if (typeof runRoot !== 'string' || runRoot === '') {
    return unavailable('unavailable');
  }
  const root = path.resolve(runRoot);
  const resolved = path.isAbsolute(ref.path)
    ? path.resolve(ref.path)
    : path.resolve(root, ref.path);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    return unavailable('path_escape');
  }
  let real;
  try {
    // realpath BOTH sides: tmp dirs and CI roots can themselves be reached
    // through symlinks (/var → /private/var on macOS), so compare physical
    // paths — this is also what catches a symlink inside the run dir
    // pointing outside it.
    const [realResolved, realRoot] = await Promise.all([
      fs.realpath(resolved),
      fs.realpath(root),
    ]);
    real = realResolved;
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
      return unavailable('path_escape');
    }
  } catch (err) {
    if (err && err.code === 'ENOENT') return unavailable('missing');
    return unavailable('unreadable');
  }
  // W2-B3: size-check BEFORE the read — stat is cheap, readFile of a
  // multi-GB stale/crafted target is not. `isFile` also short-circuits
  // directories that would otherwise hit readFile's EISDIR as 'unreadable'.
  const cap = Number.isInteger(maxBytes) && maxBytes >= 0 ? maxBytes : DEFAULT_MAX_RESOLVE_BYTES;
  let stat;
  try {
    stat = await fs.stat(real);
  } catch (err) {
    if (err && err.code === 'ENOENT') return unavailable('missing');
    return unavailable('unreadable');
  }
  if (!stat.isFile()) return unavailable('unreadable');
  if (stat.size > cap) return unavailable('too_large');
  if (Number.isInteger(ref.bytes) && ref.bytes !== stat.size) {
    return unavailable('bytes_mismatch');
  }
  let bytes;
  try {
    bytes = await fs.readFile(real);
  } catch (err) {
    if (err && err.code === 'ENOENT') return unavailable('missing');
    return unavailable('unreadable');
  }
  if (Number.isInteger(ref.bytes) && ref.bytes !== bytes.length) {
    return unavailable('bytes_mismatch');
  }
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== ref.sha256) {
    return unavailable('checksum_mismatch');
  }
  const out = { bytes, sha256 };
  if (ref.truncated === true) out.truncated = true;
  return out;
}

// --- C89-006: context-manifest persistence (SPEC §7) ------------------------
// `persistContextManifestRef` lands a built ContextManifest inside the
// existing journal + artifact machinery: the full manifest goes to the run
// directory as a checksummed artifact (original retrievable through
// `resolveRunArtifact` for authorized callers) and a compact `context.manifest`
// event records only the ref + selection counts in safePayload — item
// bodies never ride the journal, so secrets stay behind the ref boundary.

const CONTEXT_MANIFEST_EVENT = 'context.manifest';
const CONTEXT_MANIFEST_PRODUCER = 'ukit-context-manifest';
const MANIFEST_NAME_RE = /[^A-Za-z0-9._-]/g;

/**
 * Persist a ContextManifest as a run artifact and journal a compact
 * `context.manifest` event against `operationId`.
 *
 * Commit order: artifact first, then the event — a crash between them leaves
 * an orphaned artifact (harmless), never an event pointing at a missing
 * original.
 *
 * @param {string} dir store root (same layout as appendEvent)
 * @param {object} args `{manifest, operationId, runId?, eventId?, now?}`
 * @returns {Promise<{seq:number, manifestRef:object}>}
 * @throws {EventStoreError} 'malformed_manifest' before any I/O; journal
 *   errors propagate typed from appendEvent.
 */
export async function persistContextManifestRef(dir, {
  manifest,
  operationId,
  runId,
  eventId,
  now,
} = {}) {
  const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isPlain(manifest) || manifest.version !== 1 || !Array.isArray(manifest.items)
    || typeof operationId !== 'string' || operationId === '') {
    throw new EventStoreError('malformed_manifest', 'manifest must be a v1 ContextManifest');
  }
  const effectiveRunId = isNonEmptyString(runId)
    ? runId
    : (isNonEmptyString(manifest.runId) ? manifest.runId : operationId);

  const bytes = Buffer.from(JSON.stringify(manifest), 'utf8');
  const name = `context-manifest-${operationId.replace(MANIFEST_NAME_RE, '_')}.json`;
  const artRef = await writeRunArtifact(dir, name, bytes);
  // Tag the ref for this run so cross-run resolution is denied at the
  // resolveRunArtifact boundary (never read, never leaked).
  const manifestRef = { ...artRef, runId: effectiveRunId, version: 1 };

  const cursor = await loadCursor(dir, operationId);
  const event = {
    eventId: isNonEmptyString(eventId)
      ? eventId
      : `ctx-manifest-${operationId}-${crypto.randomUUID()}`,
    operationId,
    seq: cursor.lastSeq + 1,
    eventType: CONTEXT_MANIFEST_EVENT,
    observedAt: typeof now === 'function' ? now() : new Date().toISOString(),
    producerVersion: CONTEXT_MANIFEST_PRODUCER,
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [artRef.path],
    safePayload: {
      runId: effectiveRunId,
      mode: isNonEmptyString(manifest.mode) ? manifest.mode : 'unknown',
      policyVersion: isNonEmptyString(manifest.policyVersion)
        ? manifest.policyVersion : 'unknown',
      itemCount: manifest.items.length,
      includedCount: manifest.items.filter((i) => i && i.included === true).length,
      excludedCount: manifest.items.filter((i) => i && i.included !== true).length,
      tokensUsed: Number.isInteger(manifest.tokensUsed) ? manifest.tokensUsed : null,
      manifestRef,
    },
  };
  const { seq } = await appendEvent(dir, event);
  return { seq, manifestRef };
}
