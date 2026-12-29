// ingest.js (TASK-006, SPEC §5 DF2-FR06, §8) — turns stored `.ukit/storage/` telemetry into canonical SemanticRecords.
// Sources are read-only and reading never throws:
//   hook_latency       cache/hook-latency/*.jsonl -> adaptHookTelemetryEvent
//   routes             cache/route-audit.json joined to cache/exec-ledger/*.json on requestKey -> adaptRouteOutcomes
//   decisions          memory/rollout-receipts.jsonl -> the decisionAdapter shape
//   decision_receipts  decisions.tsv, only phase `decision-plane` rows -> adaptDecisionReceipts; other rows are rejected/skipped
//   context            cache/retriever-lanes.jsonl, each event's mergedPaths -> adaptContextItems
//
//   ingestStoredTelemetry({ projectRoot, recorder, deadlineMs?, sources?, now?, flush? })
//     → Promise<{ ok:true, status:'complete'|'partial'|'degraded', last_cursors,
//                  coverage: { <source>: { read, emitted, rejected, skipped, reason? } } }
//             | { ok:false, reason:'invalid_args'|'ingest_lock_timeout' }>
//
// `rejected` = malformed lines, null adapter output and recorder drops; `skipped` = rows left when the deadline fired.
// Cursors: `observability/ingest-cursors.json` (atomic): byte offsets per JSONL, a bounded seen-set for route rows. A lost
// cursor re-reads rows: a rare duplicate is accepted over blocking. With a `flush`, a cursor moves only past rows the store
// wrote, so a write that keeps failing cannot grow the store. A row written in part keeps `done` with its digest. `feedback-manual.jsonl` is NOT read: TASK-013 already
// emits `outcome.observed` at write-time, so reading it would count twice.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { adaptHookTelemetryEvent } from './hookTelemetryAdapter.js';
import { adaptRouteOutcomes } from './routeAdapter.js';
import { adaptDecisionReceipts } from './decisionAdapter.js';
import { adaptContextItems } from './contextAdapter.js';
import { createAdapterContext, isPlainObject } from './common.js';
import { listLedgerFiles } from '../../../diagnostics/ledgerFiles.js';
import { withFileLock } from '../../fileOps.js';

const STORAGE_REL = path.join('.ukit', 'storage');
const CACHE_REL = path.join(STORAGE_REL, 'cache');
const HOOK_LATENCY_DIR_REL = path.join(CACHE_REL, 'hook-latency');
const ROUTE_AUDIT_REL = path.join(CACHE_REL, 'route-audit.json');
const EXEC_LEDGER_DIR_REL = path.join(CACHE_REL, 'exec-ledger');
const ROLLOUT_RECEIPTS_REL = path.join(STORAGE_REL, 'memory', 'rollout-receipts.jsonl');
const DECISIONS_TSV_REL = path.join(STORAGE_REL, 'decisions.tsv');
const RETRIEVER_LANES_REL = path.join(CACHE_REL, 'retriever-lanes.jsonl');
const CURSOR_REL = path.join(STORAGE_REL, 'observability', 'ingest-cursors.json');

// Bounded cursor state: hook-latency keeps ≤200 files by owner sweep and
// the route seen-set only needs to outlive the audit window plus the
// ledger dir cap — these caps cover both with headroom.
const MAX_FILE_CURSORS = 512;
const MAX_ROUTE_SEEN = 4096;
const MAX_HOOK_FILES = 256;
const DEFAULT_LIMIT_LEDGERS = 500;

const LF = 0x0a;
// Bytes before a stored offset whose hash proves the file is still the one the cursor was taken from.
const MARK_BYTES = 128;
// Widest single source row (a retriever-lane line adapts to 32 records): flush before the queue can evict.
const QUEUE_HEADROOM = 40;
const UTF8_BOM = '\uFEFF';

function zeroCoverage() {
  return { read: 0, emitted: 0, rejected: 0, skipped: 0 };
}

function emptyCursors() {
  return { version: 1, sources: {} };
}

function boundedMapSet(map, key, value) {
  map.delete(key); // refresh insertion order so pruning is oldest-first
  map.set(key, value);
  while (map.size > MAX_FILE_CURSORS) map.delete(map.keys().next().value);
}

async function readJsonSafe(filePath) {
  try {
    return { doc: JSON.parse(await fs.readFile(filePath, 'utf8')), error: null };
  } catch (error) {
    return { doc: null, error: error?.code === 'ENOENT' ? null : 'malformed_doc' };
  }
}

async function loadCursors(projectRoot) {
  const file = path.join(projectRoot, CURSOR_REL);
  try {
    const doc = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!isPlainObject(doc) || !isPlainObject(doc.sources)) {
      return { cursors: emptyCursors(), reset: true };
    }
    return { cursors: { version: 1, sources: doc.sources }, reset: false };
  } catch (error) {
    return { cursors: emptyCursors(), reset: error?.code !== 'ENOENT' };
  }
}

async function saveCursors(projectRoot, cursors) {
  const file = path.join(projectRoot, CURSOR_REL);
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(tmp, `${JSON.stringify(cursors)}\n`, 'utf8');
  try {
    await fs.rename(tmp, file);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

// Split a buffer tail into lines with byte-accurate next-offsets. A
// trailing partial line (torn write) is returned too — like the segment
// reader it is a permanent reject, so the cursor may advance past it
// rather than blocking forever on a dead byte tail.
function splitLines(buf, start) {
  const lines = [];
  let pos = start;
  while (pos < buf.length) {
    const nl = buf.indexOf(LF, pos);
    const end = nl === -1 ? buf.length : nl;
    lines.push({ offset: pos, next: nl === -1 ? buf.length : nl + 1, raw: buf.subarray(pos, end) });
    pos = lines[lines.length - 1].next;
  }
  return lines;
}

function markAt(buf, offset) {
  return crypto.createHash('sha1')
    .update(buf.subarray(Math.max(0, offset - MARK_BYTES), offset))
    .digest('hex');
}

// A cursor without a mark (older cursor file) can only be checked by size.
function cursorFits(buf, offset, mark) {
  return offset <= buf.length && (typeof mark !== 'string' || markAt(buf, offset) === mark);
}

// Hash of the two lines that end at `end` (a line start), or null when there are not two.
function tailAt(buf, end) {
  const last = end >= 2 ? buf.lastIndexOf(LF, end - 2) : -1;
  if (last < 0 || buf[end - 1] !== LF) return null;
  const from = last === 0 ? 0 : buf.lastIndexOf(LF, last - 1) + 1;
  return crypto.createHash('sha1').update(buf.subarray(from, end)).digest('hex');
}

// A rewrite that kept the newest lines (hook telemetry, retriever lanes) still holds the last lines read: the offset
// right after them, or 0. When they occur more than once any choice could skip unread rows, so that reads from 0 too.
function offsetAfterTail(buf, tail) {
  if (typeof tail !== 'string') return 0;
  let found = 0;
  for (let nl = buf.indexOf(LF); nl !== -1; nl = buf.indexOf(LF, nl + 1)) {
    if (tailAt(buf, nl + 1) !== tail) continue;
    if (found > 0) return 0;
    found = nl + 1;
  }
  return found;
}

function parses(buf, from, end, parseLine) {
  try {
    const text = buf.subarray(from, end).toString('utf8').trim();
    return parseLine(from === 0 && text.startsWith(UTF8_BOM) ? text.slice(1) : text) != null;
  } catch {
    return false;
  }
}

// A last line that was still being written is counted and passed like any dead line, and `tornFrom` remembers where it
// began: once the file grows it is read again if it is now a row, or still has no line end.
function resumeTorn(buf, offset, tornFrom, parseLine) {
  if (!Number.isInteger(tornFrom) || tornFrom < 0 || tornFrom >= offset || buf.length <= offset) return offset;
  const nl = buf.indexOf(LF, tornFrom);
  return nl === -1 || parses(buf, tornFrom, nl, parseLine) ? tornFrom : offset;
}

/**
 * Consume an append-only JSONL file from its stored byte cursor.
 * `rowFn(line)` adapts+emits one parsed row and updates `cov` itself;
 * the consumer owns `read`, malformed-line `rejected`, deadline `skipped`,
 * and cursor advancement. A file that was rotated or rewritten (smaller than
 * the stored offset, or different bytes before it) is first finished from its
 * `.1` generation when that still matches the cursor, then read from 0. One cut
 * down to its newest lines goes on after the last lines already read.
 */
async function consumeJsonlFile(filePath, cursorEntry, cov, rowFn, expired, parseLine = JSON.parse) {
  let buf;
  try {
    buf = await fs.readFile(filePath);
  } catch (error) {
    return error?.code === 'ENOENT' ? {} : { error: 'io_read' };
  }
  let offset = cursorEntry?.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) offset = 0;
  if (offset > 0 && !cursorFits(buf, offset, cursorEntry.mark)) {
    const older = await fs.readFile(`${filePath}.1`).catch(() => null);
    if (older && typeof cursorEntry.mark === 'string' && cursorFits(older, offset, cursorEntry.mark)) {
      const tail = await consumeLines(older, offset, cov, rowFn, expired, parseLine, cursorEntry);
      if (tail.partial) return tail;
    }
    offset = older ? 0 : offsetAfterTail(buf, cursorEntry.tail);
  } else if (offset > 0) {
    offset = resumeTorn(buf, offset, cursorEntry.tornFrom, parseLine);
  }
  if (offset === buf.length) {
    // No new bytes. A rewrite that kept only lines already read still moves the cursor to its new place.
    if (offset > 0 && offset !== cursorEntry?.offset) return { entry: cursorAt(buf, offset) };
    // A rotation that left an empty file must still move the cursor, or the `.1` tail re-emits.
    return offset === 0 && cursorEntry?.offset > 0 ? { entry: { offset: 0, size: 0 } } : {};
  }
  return consumeLines(buf, offset, cov, rowFn, expired, parseLine, offset === cursorEntry?.offset ? cursorEntry : null);
}

function rowDigest(buf, at) {
  const nl = buf.indexOf(LF, at);
  return crypto.createHash('sha1').update(buf.subarray(at, nl === -1 ? buf.length : nl)).digest('hex');
}

// The cursor that stops on the row at `at`, `done` of whose records are written.
function rowCursorAt(buf, at, done) {
  return { ...cursorAt(buf, at), ...(done > 0 ? { done, row: rowDigest(buf, at) } : {}) };
}

// `held`: the cursor entry that stopped on the row at `offset`; its `done` counts only while that row is the same.
async function consumeLines(buf, offset, cov, rowFn, expired, parseLine, held = null) {
  const done = held?.done > 0 && held.row === rowDigest(buf, offset) ? held.done : 0;
  const lines = splitLines(buf, offset);
  let consumed = offset;
  let partial = false;
  let tornFrom = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (expired()) {
      cov.skipped += lines.length - i;
      partial = true;
      break;
    }
    cov.read += 1;
    let text = line.raw.toString('utf8').trim();
    if (line.offset === 0 && text.startsWith(UTF8_BOM)) text = text.slice(1);
    if (text.length > 0) {
      let parsed = null;
      try {
        parsed = parseLine(text);
      } catch {
        /* malformed line → permanent reject below */
      }
      if (parsed === undefined) {
        cov.read -= 1; // parseLine asked to skip silently (e.g. TSV header)
      } else if (parsed === null) {
        cov.rejected += 1;
        if (line.next === buf.length && buf[buf.length - 1] !== LF) tornFrom = line.offset;
      } else if (await rowFn(parsed, { buf, at: line.offset, skip: line.offset === offset ? done : 0 }) === 'skipped') {
        cov.read -= 1;
        cov.skipped += lines.length - i;
        partial = true;
        break;
      }
    }
    // Blank and malformed lines are dead space — the cursor advances past
    // them; only a rowFn('skipped') stop leaves the cursor behind.
    consumed = line.next;
  }
  const entry = consumed === offset ? rowCursorAt(buf, offset, done) : cursorAt(buf, consumed);
  if (tornFrom !== null) {
    const tail = tailAt(buf, tornFrom);
    Object.assign(entry, { tornFrom }, tail ? { tail } : {});
  }
  return { partial, entry };
}

function cursorAt(buf, offset) {
  const tail = tailAt(buf, offset);
  return { offset, size: buf.length, mark: markAt(buf, offset), ...(tail ? { tail } : {}) };
}

// --- source: routes -----------------------------------------------------------

// Join route-audit entries to exec-ledger docs on requestKey — identical
// discipline to collectRouteOutcomes (last audit entry per key wins,
// ledgers ordered mtime-desc, non-ledger filenames excluded), but kept at
// row granularity: adaptRouteOutcomes consumes {audit, ledger} pairs and
// the owner's public surface returns aggregates only.

// Deterministic serialization for the dedup fingerprint: object keys sort
// so a same-content write in a different key order cannot masquerade as a
// mutation. Values are ledger doc fields only — JSON.parse output, never
// cyclic.
function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stableValue(value[key]);
    return out;
  }
  return value;
}

// Ledger docs are mutated in place (execution-ledger.mjs bumps updatedAt on
// every mutation and appends receipts). The dedup key must reflect the doc
// version, not just its identity: updatedAt is the fast signal, and a
// digest of the stabilized doc catches mutations that reuse or lack a
// distinct timestamp (same-millisecond writes, hand-edited docs). An absent
// ledger fingerprints as '0'.
function ledgerFingerprint(doc) {
  if (!isPlainObject(doc)) return '0';
  const digest = crypto
    .createHash('sha1')
    .update(JSON.stringify(stableValue(doc)))
    .digest('hex')
    .slice(0, 12);
  return `${Number.isFinite(doc.updatedAt) ? doc.updatedAt : 0}:${digest}`;
}

async function collectRouteRows(projectRoot, { limitLedgers, errors }) {
  const { doc: auditDoc, error: auditError } = await readJsonSafe(
    path.join(projectRoot, ROUTE_AUDIT_REL),
  );
  if (auditError) errors.push('malformed_audit');
  const auditEntries = Array.isArray(auditDoc?.entries) ? auditDoc.entries : [];

  const ledgerDir = path.join(projectRoot, EXEC_LEDGER_DIR_REL);
  const names = await listLedgerFiles(ledgerDir, limitLedgers);
  const ledgers = [];
  for (const name of names) {
    const { doc, error } = await readJsonSafe(path.join(ledgerDir, name));
    if (error) {
      errors.push('malformed_ledger');
      continue;
    }
    if (isPlainObject(doc)) ledgers.push({ name, doc });
  }

  const auditByKey = new Map();
  for (const entry of auditEntries) {
    if (isPlainObject(entry) && typeof entry.requestKey === 'string' && entry.requestKey) {
      auditByKey.set(entry.requestKey, entry);
    }
  }
  const ledgerByKey = new Map();
  for (const { name, doc } of ledgers) {
    if (typeof doc.requestKey === 'string' && doc.requestKey && !ledgerByKey.has(doc.requestKey)) {
      ledgerByKey.set(doc.requestKey, { name, doc });
    }
  }

  const rows = [];
  const matched = new Set();
  for (const audit of auditByKey.values()) {
    const hit = ledgerByKey.get(audit.requestKey);
    if (hit) matched.add(hit.name);
    // The dedup key embeds the ledger fingerprint (updatedAt + digest of
    // the doc), so a ledger arriving after its audit — or mutated in place
    // (execution-ledger.mjs rewrites the same file as the run progresses) —
    // re-emits as the newer row instead of deduping against the stale key.
    rows.push({
      key: `a|${audit.ts ?? ''}|${audit.requestKey}|${hit ? ledgerFingerprint(hit.doc) : 0}`,
      row: { audit, ledger: hit?.doc ?? {} },
    });
  }
  for (const { name, doc } of ledgers) {
    if (matched.has(name)) continue;
    if (typeof doc.requestKey !== 'string' || !doc.requestKey) continue;
    rows.push({
      key: `l|${name}|${doc.requestKey}|${ledgerFingerprint(doc)}`,
      row: { audit: {}, ledger: doc },
    });
  }
  return rows;
}

function decisionReceiptShape(line) {
  // rollout-receipts.jsonl rows carry {ts, plane, stage, outcome, code,
  // latencyBand} (memoryFlags.RECEIPT_FIELDS). Map onto the adapter's
  // provenance shape: plane → experiment, outcome → outcomeClass,
  // code → fallbackCode, latencyBand → latencyClass.
  if (!isPlainObject(line)) return null;
  return {
    ts: line.ts,
    stage: line.stage,
    experiment: line.plane,
    outcomeClass: line.outcome,
    fallbackCode: line.code,
    latencyClass: line.latencyBand,
  };
}

const DECISION_TSV_HEADER = 'ts\tphase\tdecision\twhy\tevidence\tresult';

// decisions.tsv line → row object. undefined = header (skip silently);
// null = malformed (wrong column count). Cell formats mirror
// appendDecisionReceipt in execution-ledger.mjs.
function parseDecisionTsvLine(text) {
  if (text === DECISION_TSV_HEADER) return undefined;
  const cells = text.split('\t');
  if (cells.length !== 6) return null;
  const [ts, phase, decision, why, evidence, result] = cells;
  return { ts, phase, decision, why, evidence, result };
}

function decisionTsvShape(row) {
  if (!isPlainObject(row) || row.phase !== 'decision-plane') return null;
  // decision = `<boundary>-<kind>`; multi-word kinds (gate-release,
  // review-policy) must not be split on their own dash.
  const KINDS = ['review-policy', 'gate-release', 'applied', 'fallback', 'shadow'];
  const kind = KINDS.find((k) => row.decision === k || row.decision.endsWith(`-${k}`)) ?? null;
  // evidence = `<checkpoint> [batch=<id>] [route=<fp>] <latencyClass> keys=<k,..>`
  // (route-shadow rows carry batch/route tokens inside the checkpoint cell).
  const ev = row.evidence.split(' ').filter(Boolean);
  const keysAt = ev.findIndex((t) => t.startsWith('keys='));
  const latencyToken = keysAt > 1 ? ev[keysAt - 1] : null;
  const res = row.result.split(' ').filter(Boolean);
  const tokenOf = (tokens, prefix) => {
    const hit = tokens.find((t) => t.startsWith(prefix));
    return hit ? hit.slice(prefix.length) : null;
  };
  const keys = tokenOf(ev, 'keys=');
  const fallback = tokenOf(res, 'fallback=');
  const agree = tokenOf(res, 'agree=');
  return {
    ts: row.ts,
    stage: row.why.startsWith('stage=') ? row.why.slice(6) : null,
    experiment: 'decision-plane',
    outcomeClass: res[0] && !res[0].includes('=') ? res[0] : null,
    fallbackCode: fallback && fallback !== 'none' ? fallback : null,
    latencyClass: latencyToken && !latencyToken.includes('=') ? latencyToken : null,
    decisionKeys: keys && keys !== 'none' ? keys.split(',') : [],
    checkpoint: ev[0] ?? null,
    batchId: tokenOf(ev, 'batch='),
    agreement: agree ? { value: agree } : null,
    ...(kind === 'applied' ? { status: 'applied' } : {}),
  };
}

function contextItemShapes(line) {
  // A retriever-lane event's mergedPaths are the items that entered the
  // episode context. `referenced` stays false — nothing on disk observes a
  // later reference, and the adapter marks the record a heuristic signal
  // (evaluator_caveat), never a verdict.
  if (!isPlainObject(line) || !Array.isArray(line.mergedPaths)) return [];
  const items = [];
  for (const ref of line.mergedPaths.slice(0, 32)) {
    if (typeof ref !== 'string' || ref.length === 0) continue;
    items.push({
      kind: 'retrieval',
      ref,
      ts: line.ts,
      selected: true,
      injected: true,
      referenced: false,
    });
  }
  return items;
}

/**
 * Emit one adapted record through the recorder and count it. The recorder
 * contract: 'accepted' queues the record; 'queue-full' still queues the
 * incoming record (the OLDEST queued one is evicted — the new row lands);
 * every other status is a drop this lane counts as rejected, keeping the
 * recorder's typed reason (e.g. 'stage-off', 'sampled-out') on coverage.
 */
function emitCounted(recorder, cov, record) {
  let res = null;
  try {
    res = recorder.emit(record);
  } catch {
    res = { status: 'dropped', reason: 'emit_threw' };
  }
  if (res && (res.status === 'accepted' || res.status === 'queue-full')) {
    cov.emitted += 1;
    return true;
  }
  cov.rejected += 1;
  cov.last_drop_reason = res?.reason ?? 'emit_rejected';
  return false;
}

export async function ingestStoredTelemetry({
  projectRoot,
  recorder,
  deadlineMs,
  sources,
  now,
  limitLedgers,
  flush,
} = {}) {
  if (
    typeof projectRoot !== 'string' ||
    projectRoot.length === 0 ||
    !recorder ||
    typeof recorder.emit !== 'function'
  ) {
    return { ok: false, reason: 'invalid_args' };
  }

  // C90-10: the whole loadCursors → emit → saveCursors transaction runs
  // under the per-cursor-file withFileLock. Two overlapping collectors used
  // to read the same cursor snapshot and double-emit every row, then
  // last-writer-wins the cursor file. An expired lock wait fails closed:
  // the collect is dropped (journaled by fileOps), never run unlocked.
  const cursorFile = path.join(projectRoot, CURSOR_REL);
  let result;
  try {
    result = await withFileLock(cursorFile, () =>
      ingestOnce({ projectRoot, recorder, deadlineMs, sources, now, limitLedgers, flush }));
  } catch (error) {
    // Lock protocol itself failed (e.g. EACCES making the lock dir) —
    // typed failure, never an unlocked run.
    return { ok: false, reason: error?.code ?? 'ingest_lock_error' };
  }
  return result === undefined ? { ok: false, reason: 'ingest_lock_timeout' } : result;
}

async function ingestOnce({
  projectRoot,
  recorder,
  deadlineMs,
  sources,
  now,
  limitLedgers,
  flush,
}) {
  const nowFn = typeof now === 'function' ? now : () => Date.now();
  const start = nowFn();
  const deadline = Number.isFinite(deadlineMs) ? start + deadlineMs : null;
  const expired = () => deadline !== null && nowFn() >= deadline;
  const wanted = Array.isArray(sources) && sources.length > 0 ? new Set(sources) : null;
  const enabled = (name) => wanted === null || wanted.has(name);

  const { cursors, reset: cursorReset } = await loadCursors(projectRoot);
  const coverage = {};
  let degraded = false;
  let partial = false;


  // The recorder queue is bounded and evicts its oldest record when full, so a
  // backlog wider than the queue must be flushed while it is being emitted.
  // false = the queue could not be drained; the row stays behind the cursor.
  let drained = null;
  const noteFlush = (res) => {
    if (!res) return;
    const worst = [drained?.status, res.status].includes('error') ? 'error' : res.status;
    drained = drained
      ? { ...res, status: worst, reason: res.reason ?? drained.reason,
        written: (drained.written ?? 0) + (res.written ?? 0),
        dropped: (drained.dropped ?? 0) + (res.dropped ?? 0) }
      : res;
  };
  const queueDepth = () => (typeof recorder.health === 'function' ? recorder.health()?.queue_depth : 0) || 0;
  const queueNearlyFull = () => {
    const health = typeof recorder.health === 'function' ? recorder.health() : null;
    return Boolean(health) && health.queue_depth > 0
      && health.queue_depth + QUEUE_HEADROOM > health.queue_bound;
  };

  // Rows emitted since the last good flush, oldest first; `foreign` = records that were queued before this collect.
  let undelivered = [];
  let foreign = queueDepth();
  let stalled = false;
  const undos = [];
  const settle = async () => {
    const res = await flush();
    noteFlush(res);
    if (res?.status === 'ok' && !(res.remaining > 0)) {
      undelivered = [];
      foreign = 0;
      return true;
    }
    stalled = true;
    let written = Math.max(0, (res?.written ?? 0) - foreign);
    // A record the store calls invalid is dropped for good: trying its row again would never get further.
    let poison = res?.reason === 'invalid_record';
    for (const { accepted, undo } of undelivered) {
      if (written >= accepted.length) {
        written -= accepted.length;
        continue;
      }
      const at = poison ? written + 1 : written;
      poison = false;
      written = 0;
      if (at < accepted.length) undos.push(() => undo(accepted[at]));
    }
    undelivered = [];
    if (foreign === 0) recorder.discard?.();
    return false;
  };
  const makeRoom = async () => (typeof flush !== 'function' || !queueNearlyFull() ? true : settle());

  // Emits one row's records, past the `skip` already written. `undo(done)` puts the cursor back on this row.
  const emitRow = (cov, records, skip, undo) => {
    const accepted = [];
    for (let i = skip; i < records.length; i += 1) {
      if (emitCounted(recorder, cov, records[i])) accepted.push(i);
    }
    if (accepted.length > 0) undelivered.push({ accepted, undo });
  };

  const runSource = async (name, fn) => {
    const cov = zeroCoverage();
    coverage[name] = cov;
    if (!enabled(name)) {
      cov.reason = 'not_requested';
      return;
    }
    if (expired()) {
      partial = true;
      cov.reason = 'deadline';
      return;
    }
    if (stalled) {
      partial = true;
      cov.reason = 'flush_failed';
      return;
    }
    try {
      await fn(cov);
    } catch {
      degraded = true;
      cov.errors = ['source_error'];
      cov.reason = 'source_error';
    }
    if (cov.deadlineHit) {
      partial = true;
      cov.reason = stalled ? 'flush_failed' : 'deadline';
    }
    if (cov.errors && !cov.reason) cov.reason = cov.errors[0];
    if (cov.last_drop_reason && !cov.reason) cov.reason = cov.last_drop_reason;
  };

  // --- hook_latency ---
  await runSource('hook_latency', async (cov) => {
    const dir = path.join(projectRoot, HOOK_LATENCY_DIR_REL);
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return; // missing/unreadable dir → zero coverage, not an error
    }
    const files = entries
      .filter((e) => e.isFile() && e.name.endsWith('.jsonl'))
      .map((e) => e.name)
      .sort()
      .slice(0, MAX_HOOK_FILES);
    const stored = cursors.sources.hook_latency;
    const fileCursors = new Map(
      Object.entries(isPlainObject(stored?.files) ? stored.files : {}),
    );
    const ctx = createAdapterContext({ writerId: 'ingest-hook-latency' });
    const rowCursor = (name, buf, at) => (done) => {
      cursors.sources.hook_latency.files[name] = rowCursorAt(buf, at, done);
    };
    for (const name of files) {
      if (expired()) {
        cov.deadlineHit = true;
        break;
      }
      const outcome = await consumeJsonlFile(
        path.join(dir, name),
        fileCursors.get(name),
        cov,
        async (row, { buf, at, skip }) => {
          if (!await makeRoom()) return 'skipped';
          const record = adaptHookTelemetryEvent(row, ctx);
          if (!record) {
            cov.rejected += 1;
            return 'consumed';
          }
          emitRow(cov, [record], skip, rowCursor(name, buf, at));
          return 'consumed';
        },
        expired,
      );
      if (outcome.error) {
        degraded = true;
        (cov.errors ??= []).push(outcome.error);
      }
      if (outcome.entry) boundedMapSet(fileCursors, name, outcome.entry);
      if (outcome.partial) {
        cov.deadlineHit = true;
        break;
      }
    }
    cursors.sources.hook_latency = { files: Object.fromEntries(fileCursors) };
  });

  // --- routes ---
  await runSource('routes', async (cov) => {
    const joinErrors = [];
    const rows = await collectRouteRows(projectRoot, {
      limitLedgers:
        Number.isInteger(limitLedgers) && limitLedgers > 0 ? limitLedgers : DEFAULT_LIMIT_LEDGERS,
      errors: joinErrors,
    });
    if (joinErrors.length > 0) {
      degraded = true;
      cov.errors = joinErrors;
    }
    const stored = cursors.sources.routes;
    const seen = new Set(Array.isArray(stored?.seen) ? stored.seen : []);
    const ctxOpts = { writerId: 'ingest-routes' };
    for (let i = 0; i < rows.length; i += 1) {
      if (expired()) {
        cov.skipped += rows.length - i;
        cov.deadlineHit = true;
        break;
      }
      const { key, row } = rows[i];
      if (seen.has(key)) continue;
      if (!await makeRoom()) {
        cov.skipped += rows.length - i;
        cov.deadlineHit = true;
        break;
      }
      cov.read += 1;
      const records = adaptRouteOutcomes([row], ctxOpts);
      if (records.length === 0) {
        cov.rejected += 1;
      }
      emitRow(cov, records, stored?.held?.key === key ? stored.held.done : 0, (done) => {
        const saved = cursors.sources.routes;
        saved.seen = saved.seen.filter((k) => k !== key);
        if (done > 0) saved.held = { key, done };
      });
      seen.add(key);
    }
    // Bounded tail: dedup only needs to outlive the input window.
    const all = [...seen];
    cursors.sources.routes = {
      seen: all.length > MAX_ROUTE_SEEN ? all.slice(-MAX_ROUTE_SEEN) : all,
      ...(all.length > MAX_ROUTE_SEEN ? { seen_truncated: true } : {}),
    };
  });

  // --- decisions ---
  await runSource('decisions', async (cov) => {
    const stored = cursors.sources.decisions;
    const ctxOpts = { writerId: 'ingest-decisions' };
    const outcome = await consumeJsonlFile(
      path.join(projectRoot, ROLLOUT_RECEIPTS_REL),
      isPlainObject(stored?.entry) ? stored.entry : null,
      cov,
      async (line, { buf, at, skip }) => {
        if (!await makeRoom()) return 'skipped';
        const shaped = decisionReceiptShape(line);
        const records = shaped ? adaptDecisionReceipts([shaped], ctxOpts) : [];
        if (records.length === 0) {
          cov.rejected += 1;
          return 'consumed';
        }
        emitRow(cov, records, skip, (done) => {
          cursors.sources.decisions = { entry: rowCursorAt(buf, at, done) };
        });
        return 'consumed';
      },
      expired,
    );
    if (outcome.error) {
      degraded = true;
      (cov.errors ??= []).push(outcome.error);
    }
    if (outcome.entry) cursors.sources.decisions = { entry: outcome.entry };
    if (outcome.partial) cov.deadlineHit = true;
  });

  // --- decision_receipts ---
  await runSource('decision_receipts', async (cov) => {
    const stored = cursors.sources.decision_receipts;
    const ctxOpts = { writerId: 'ingest-decision-receipts' };
    const outcome = await consumeJsonlFile(
      path.join(projectRoot, DECISIONS_TSV_REL),
      isPlainObject(stored?.entry) ? stored.entry : null,
      cov,
      async (row, { buf, at, skip }) => {
        if (!await makeRoom()) return 'skipped';
        const shaped = decisionTsvShape(row);
        const records = shaped ? adaptDecisionReceipts([shaped], ctxOpts) : [];
        if (records.length === 0) {
          cov.rejected += 1;
          return 'consumed';
        }
        emitRow(cov, records, skip, (done) => {
          cursors.sources.decision_receipts = { entry: rowCursorAt(buf, at, done) };
        });
        return 'consumed';
      },
      expired,
      parseDecisionTsvLine,
    );
    if (outcome.error) {
      degraded = true;
      (cov.errors ??= []).push(outcome.error);
    }
    if (outcome.entry) cursors.sources.decision_receipts = { entry: outcome.entry };
    if (outcome.partial) cov.deadlineHit = true;
  });

  // --- context ---
  await runSource('context', async (cov) => {
    const stored = cursors.sources.context;
    const ctxOpts = { writerId: 'ingest-context' };
    const outcome = await consumeJsonlFile(
      path.join(projectRoot, RETRIEVER_LANES_REL),
      isPlainObject(stored?.entry) ? stored.entry : null,
      cov,
      async (line, { buf, at, skip }) => {
        if (!await makeRoom()) return 'skipped';
        const records = adaptContextItems(contextItemShapes(line), ctxOpts);
        if (records.length === 0) {
          cov.rejected += 1;
          return 'consumed';
        }
        emitRow(cov, records, skip, (done) => {
          cursors.sources.context = { entry: rowCursorAt(buf, at, done) };
        });
        return 'consumed';
      },
      expired,
    );
    if (outcome.error) {
      degraded = true;
      (cov.errors ??= []).push(outcome.error);
    }
    if (outcome.entry) cursors.sources.context = { entry: outcome.entry };
    if (outcome.partial) cov.deadlineHit = true;
  });

  // Cursor persist is the atomic commit point (tmp+rename). A failed write
  // leaves the LAST good cursor on disk — the next collect re-emits those
  // rows as bounded duplicates rather than claiming delivery it never made.
  // The caller's `flush` runs before that point. A store that did not take
  // every row moves the cursors up to what was written and no further.
  if (typeof flush === 'function' && !stalled) await settle();
  const flushed = drained;
  let cursorError = null;
  for (const undo of undos.reverse()) undo();
  try {
    await saveCursors(projectRoot, cursors);
  } catch (error) {
    cursorError = error?.code ?? 'cursor_persist_failed';
    degraded = true;
  }

  return {
    ok: true,
    status: degraded ? 'degraded' : partial ? 'partial' : 'complete',
    coverage,
    last_cursors: cursors,
    ...(flushed ? { flush: flushed } : {}),
    ...(cursorReset ? { cursor_reset: true } : {}),
    ...(cursorError ? { cursor_error: cursorError } : {}),
  };
}
