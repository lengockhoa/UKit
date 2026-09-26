/**
 * agentRuntime/diagnostics.js — decision-first-runtime G7 (DR-10),
 * explainable trace/replay readers (SPEC §2 G7-FR01/02, §4, §5, §7).
 *
 * Two pure readers over the operation journal:
 *   renderOperationTimeline → deterministic frozen SanitizedTimeline
 *   replayOperation         → read-only frozen ReplayResult
 * Privacy contract (SPEC §5): `summary` strings are assembled from the
 * eventType plus a whitelist of enumerated code/state fields — raw
 * `safePayload` text is NEVER copied into output. Values must match a
 * bounded code pattern; anything else is dropped silently.
 *
 * Read-only guarantee (readers): the two readers perform no writes,
 * spawns, signals, or enqueues. Journal + contract are the only inputs.
 *
 * DF2-FR07 (TASK-008): this module is ALSO the diagnostics-side emit
 * surface — `emitModelAttempt` and `emitVerificationCompleted` turn a
 * finished model attempt / verification gate outcome into canonical
 * recorder records parented onto the caller's run span ctx. Emit helpers
 * are synchronous, never throw, and never write to journals — the
 * read-only contract above still holds for the two readers.
 *
 * V-06: `exportSupportBundle` is the one WRITER in this module — a
 * stage-gated (`decisionRuntime.diagnostics`) sanitized support-bundle
 * assembler; see the section comment above its definition. It resolves
 * the injected config's stage rather than reading config itself.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  CONTRACT_VERSION,
  OPERATION_STATES,
  isTerminal,
  validateTransition,
} from './contract.js';
import {
  readJournal,
  readJournalExcerpt,
  summarizeEvent,
  EventStoreError,
} from './eventStore.js';
import {
  makeSpanContext,
  emitSpanRecord,
  typedResource,
  registryCode,
  buildTraceExcerpt,
  projectRootFromRuntimeDir,
} from './telemetry.js';
import { resolveDecisionRuntimeStage } from '../runtimeConfig.js';
import { scanText } from '../sensitiveValueScanner.js';
import { writeFileAtomic } from '../fileOps.js';
import { ioReason } from '../observability/segments/internal.js';
import { resolveSupportDir } from '../observability/support/paths.js';
import { buildManifest } from '../observability/support/manifest.js';
import { projectDirName } from '../observability/support/projector.js';
import { redactString } from '../observability/privacy/redaction.js';

export class DiagnosticsError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'DiagnosticsError';
    this.code = code;
  }
}

const JOURNAL_DIR = 'events';
const STATE_SET = new Set(OPERATION_STATES);

const journalPath = (dir, operationId) =>
  path.join(dir, JOURNAL_DIR, `${operationId}.jsonl`);

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

// The privacy whitelist (CODE_RE/code fields) and summarizeEvent live in
// eventStore.js — one convention shared by the timeline reader and the
// support-bundle journal excerpt.
/**
 * Read + validate the journal; throws DiagnosticsError('journal_missing')
 * when absent and detects the truncated-tail flag the reader discards.
 */
async function loadJournal(dir, operationId) {
  const file = journalPath(dir, operationId);
  if (!(await pathExists(file))) {
    throw new DiagnosticsError('journal_missing', `no journal for ${operationId}`);
  }
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new DiagnosticsError('journal_missing', `no journal for ${operationId}`);
    }
    throw new DiagnosticsError('journal_unreadable', err && err.code ? err.code : 'read_failed');
  }
  const truncatedTail = !raw.endsWith('\n');
  const events = [];
  try {
    for await (const e of readJournal(dir, operationId)) events.push(e);
  } catch (err) {
    if (err instanceof EventStoreError) {
      throw new DiagnosticsError('malformed_event', err.code);
    }
    if (err && err.code === 'ENOENT') {
      // file raced away after the guarded pre-read — same contract as :102
      throw new DiagnosticsError('journal_missing', `no journal for ${operationId}`);
    }
    if (err && typeof err.code === 'string' && err.code !== '') {
      // fs failure inside readJournal's own readFile (e.g. EACCES/EIO) —
      // the DiagnosticsError contract covers the whole loadJournal surface
      throw new DiagnosticsError('journal_unreadable', err.code);
    }
    throw err;
  }
  for (const e of events) {
    if (e.contractVersion !== CONTRACT_VERSION) {
      throw new DiagnosticsError(
        'unsupported_contract_version',
        `event seq ${e.seq} contractVersion ${e.contractVersion}`,
      );
    }
  }
  return { events, truncatedTail };
}

const gap = (seq, code, detail) => Object.freeze({ seq, code, detail });

/**
 * Fold transition events through validateTransition. Returns
 * { derivedState, lastSeq, gaps, boundarySeq } — folding stops at the
 * first replay boundary; events after it are recorded as gaps, never
 * used to infer state (SPEC §7).
 */
function foldTransitions(events) {
  const gaps = [];
  let state = null;
  let lastSeq = 0;
  let boundarySeq = null;

  for (const e of events) {
    lastSeq = e.seq;
    if (/^(model\.|tool\.)/.test(e.eventType)) {
      gaps.push(gap(e.seq, 'external_input', `${e.eventType} output is nondeterministic; not re-derived`));
      continue;
    }
    if (boundarySeq !== null) {
      // everything past the boundary is display-only, never inferred
      if (e.eventType === 'operation.transition') {
        gaps.push(gap(e.seq, 'replay_boundary', 'transition after recovery boundary ignored'));
      }
      continue;
    }
    if (e.eventType !== 'operation.transition') continue;
    const to = e.safePayload?.to;
    if (!STATE_SET.has(to)) {
      gaps.push(gap(e.seq, 'replay_boundary', 'transition missing target state'));
      boundarySeq = e.seq;
      continue;
    }
    const prev = state === null ? (STATE_SET.has(e.safePayload?.from) ? e.safePayload.from : 'queued') : state;
    const ctx = { fencingEpoch: Number.isInteger(e.safePayload?.fencingEpoch) ? e.safePayload.fencingEpoch : e.seq };
    const v = validateTransition(prev, to, ctx);
    if (!v.ok) {
      gaps.push(gap(e.seq, 'replay_boundary', `transition ${prev}→${to} rejected: ${v.code}`));
      boundarySeq = e.seq;
      continue;
    }
    state = to;
    if (to === 'recovery_required') {
      gaps.push(gap(e.seq, 'recovery_boundary', 'recovery_required is never resolved by replay alone'));
      boundarySeq = e.seq;
    }
  }
  return { derivedState: state, lastSeq, gaps, boundarySeq };
}

function classifyReplayable(derivedState, gaps, events) {
  if (derivedState === null) {
    return events.length === 0 ? 'none' : 'partial'; // start_unconfirmed window
  }
  if (isTerminal(derivedState) && gaps.length === 0) return 'full';
  return 'partial';
}

/**
 * G7-FR01 — deterministic frozen SanitizedTimeline.
 *
 * @param {string} dir store root
 * @param {string} operationId
 * @returns {Promise<object>} SanitizedTimeline (SPEC §4)
 */
export async function renderOperationTimeline(dir, operationId, _opts = {}) {
  const { events, truncatedTail } = await loadJournal(dir, operationId);
  const steps = events.map((e) => Object.freeze({
    seq: e.seq,
    eventType: e.eventType,
    observedAt: e.observedAt,
    summary: summarizeEvent(e),
    artifactRefs: Object.freeze(
      (Array.isArray(e.artifactRefs) ? e.artifactRefs : []).filter((r) => typeof r === 'string'),
    ),
  }));
  const { derivedState, gaps } = foldTransitions(events);
  return Object.freeze({
    version: 1,
    operationId,
    steps: Object.freeze(steps),
    terminalState: isTerminal(derivedState) ? derivedState : null,
    journalTruncated: truncatedTail,
    gaps: Object.freeze(gaps),
  });
}

/**
 * G7-FR02 — read-only logical replay. MUST NOT spawn, signal, write, or
 * enqueue; the returned frozen object is the only output (SPEC §7).
 *
 * @param {string} dir store root
 * @param {string} operationId
 * @returns {Promise<object>} ReplayResult (SPEC §4)
 */
export async function replayOperation(dir, operationId, _opts = {}) {
  const { events } = await loadJournal(dir, operationId);
  const { derivedState, lastSeq, gaps } = foldTransitions(events);
  const replayable = classifyReplayable(derivedState, gaps, events);
  return Object.freeze({
    version: 1,
    operationId,
    derivedState: derivedState ?? 'unknown',
    lastSeq,
    replayable,
    gaps: Object.freeze(gaps),
  });
}

// --- DF2-FR07: model.* / verification.completed emit helpers ---------------
// The emit surface lives here (not on the read path): callers that own a
// model attempt or a verification gate call these with the run's span ctx
// (from supervisor.start().telemetry or a parent's ctx) so every record
// lands on the run's trace_id with a resolvable parent_span_id.
// DF-FR08 resource honesty is enforced by typedResource — absent usage
// is {value:null, source:'UNKNOWN'} + telemetry_complete:false, never 0.

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeDurationMs(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.max(value, 1e-6)
    : null;
}

/**
 * Emit a `model.started` + `model.completed`/`model.failed` span pair for
 * one model attempt. `ctx` is the parent (run) span ctx — the attempt
 * span is a child of it. Returns the child ctx; null when ctx missing.
 *
 * @param {object} recorder live recorder (emit only — never flushed here)
 * @param {object} args
 * @param {object} args.ctx parent span ctx {trace_id, span_id, execution_id, agent_id?, nowNs?}
 * @param {boolean} [args.ok=true] whether the attempt succeeded
 * @param {number} [args.durationMs] caller-measured attempt duration (ms)
 * @param {number} [args.attemptIndex] 1-based attempt index (retries >1)
 * @param {{value:number|null, source:string}} [args.resource] DF-FR08 usage
 * @param {string} [args.errorCode] registry reason code for failures
 */
export function emitModelAttempt(recorder, {
  ctx,
  ok = true,
  durationMs: duration,
  attemptIndex,
  resource,
  errorCode,
} = {}) {
  if (recorder == null || typeof recorder.emit !== 'function' || !isPlainObject(ctx)) {
    return null;
  }
  const telemetry = { recorder };
  const span = makeSpanContext(ctx);
  const payload = { operation: 'model' };
  if (Number.isInteger(attemptIndex)) payload.attempt_index = attemptIndex;
  emitSpanRecord(telemetry, span, 'model.started', payload);
  const end = { ...payload };
  const measured = safeDurationMs(duration);
  if (measured !== null) end.duration_ms = measured;
  const typed = typedResource(resource);
  end.resource = typed.resource;
  end.telemetry_complete = typed.complete;
  if (ok !== true) end.error_code = registryCode(errorCode);
  emitSpanRecord(telemetry, span, ok === true ? 'model.completed' : 'model.failed', end);
  return span;
}

/**
 * Emit `verification.completed` for a verification gate that ran to a
 * verdict — outcome is the gate's typed verdict string (never raw
 * output), reason_code only from the frozen registry.
 *
 * @param {object} recorder
 * @param {object} args
 * @param {object} args.ctx parent span ctx
 * @param {string} args.outcome verdict code ('passed'|'failed'|'indeterminate'|gate verdict)
 * @param {number} [args.durationMs] gate duration in ms when measured
 * @param {string} [args.reasonCode] registry code explaining the outcome
 * @param {number} [args.attempt] verification attempt count
 */
export function emitVerificationCompleted(recorder, {
  ctx,
  outcome,
  durationMs: duration,
  reasonCode,
  attempt,
} = {}) {
  if (recorder == null || typeof recorder.emit !== 'function' || !isPlainObject(ctx)) {
    return null;
  }
  const telemetry = { recorder };
  const span = makeSpanContext(ctx);
  const payload = {
    operation: 'verification',
    outcome: typeof outcome === 'string' && outcome.length > 0 ? outcome : 'unknown',
  };
  const measured = safeDurationMs(duration);
  if (measured !== null) payload.duration_ms = measured;
  if (reasonCode != null) payload.reason_code = registryCode(reasonCode);
  if (Number.isInteger(attempt)) payload.attempt = attempt;
  emitSpanRecord(telemetry, span, 'verification.completed', payload);
  return span;
}


// --- V-06: support-bundle export -------------------------------------------
// One sanitized bundle per operation: a privacy-gated trace excerpt plus a
// sanitized journal excerpt, materialized inside the Data Foundation
// support layout — `Documents/UKit Support/proj-<sha256>/run-<sha256>/`
// (or an explicit outDir). Same ownership rules as the projector: flat
// `ukit-support/1` file set, manifest.json written LAST as the commit
// point, sha256 checksums + byte sizes in the manifest so
// `ukit telemetry import` can verify a received bundle.
//
// Privacy contract (SPEC §5, never loosened):
//   - stage gate: `decisionRuntime.diagnostics` 'off' → zero writes.
//   - redaction BEFORE persist: every string passes redactString
//     (secrets, absolute paths, PII, control chars) with the secret
//     scanner as a second signal; trace records additionally pass the
//     independent sanitizeForSupport gate.
//   - no raw content: payloads are allowlist-pruned — prompts, diffs,
//     argv, output, paths can never appear (DENIED fields never even
//     reach the excerpt).
//   - final belt: the assembled file set is re-scanned; any residual
//     secret blocks ALL writes (degraded, redaction_incomplete).
//   - bounded: a hard maxBytes cap trims excerpt lines deterministically
//     (journal tail first, then trace tail) and declares truncation in
//     the manifest coverage — never a silent overflow.

const BUNDLE_CAPS = Object.freeze({ maxBytes: 256 * 1024 });
const BUNDLE_FILES = Object.freeze(['README.md', 'journal.jsonl', 'trace.jsonl', 'SUMMARY.md', 'manifest.json']);

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/** Deterministic within-bundle id pseudonym — deterministic for tests. */
function bundlePseudonym(value, kind) {
  return `${kind.slice(0, 8)}-${sha256Hex(`v06:${String(value)}`).slice(0, 12)}`;
}

/** Deep string redaction over plain JSON-shaped structures. */
function redactDeep(value, ctx) {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'boolean') return value;
  if (t === 'number') return Number.isFinite(value) ? value : null;
  if (t === 'string') return redactString(value, ctx);
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, ctx));
  if (isPlainObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v, ctx);
    return out;
  }
  return null;
}

function renderBundleReadme() {
  return [
    '# UKit run support bundle',
    '',
    'This directory was written by `ukit telemetry export-run` (V-06).',
    'It contains a privacy-sanitized trace excerpt and journal excerpt',
    'for one agent-runtime operation: codes, states, counts and timings',
    'only — never prompts, diffs, paths, output or secrets.',
    '',
    'Share it by zipping the whole run-* directory. A maintainer can',
    'validate it with `ukit telemetry import <path>`.',
    '',
  ].join('\n');
}

function renderBundleSummary({ generatedAt, opPseudonym, journal, trace, caps }) {
  return [
    '# VM run bundle summary',
    '',
    `generated_at: ${generatedAt}`,
    `operation: ${opPseudonym}`,
    `journal_status: ${journal.status}`,
    `journal_entries: ${journal.entries.length}`,
    `journal_truncated: ${journal.truncated}`,
    `trace_status: ${trace.status}`,
    `trace_kept: ${trace.stats.kept}`,
    `trace_rejected: ${trace.stats.rejected}`,
    `caps.maxBytes: ${caps.maxBytes}`,
    '',
    'Gaps are declared in manifest.json coverage; a missing or corrupt',
    'journal still produces a bundle — the hole is marked, never hidden.',
    '',
  ].join('\n');
}

/**
 * Export one operation's sanitized support bundle (V-06).
 *
 * @param {string} dir agent-runtime store root (events/, state/)
 * @param {string} operationId
 * @param {object} [opts]
 * @param {object} [opts.config] runtime config — `decisionRuntime.diagnostics`
 *   stage 'off' (or absent/malformed) returns `{status:'skipped',
 *   reason:'stage_off'}` with zero writes.
 * @param {string} [opts.outDir] bundle target directory; absent →
 *   `Documents/UKit Support/proj-<sha256(projectKey)>/run-<sha256(op)>/`
 *   via resolveSupportDir + projectDirName.
 * @param {string} [opts.projectKey] project-key input for the proj dir
 *   name (defaults to projectRootFromRuntimeDir(dir), then operationId).
 * @param {Array}  [opts.trace] SemanticRecords for the trace excerpt.
 * @param {string} [opts.traceRoot] canonical segment root; when given and
 *   `trace` is absent, records are read from segments.
 * @param {string} [opts.traceId] restrict a traceRoot read to one trace.
 * @param {number} [opts.maxBytes] bundle byte cap (default 256 KiB).
 * @param {number} [opts.now] injectable clock for deterministic output.
 * @returns {Promise<{status:string, reason?:string, dir?:string,
 *   files?:string[], bytes?:number, coverage?:object}>}
 */
export async function exportSupportBundle(dir, operationId, opts = {}) {
  const none = { status: 'skipped', bytes: 0 };

  // Stage gate first — 'off' must produce zero writes.
  if (resolveDecisionRuntimeStage(opts.config ?? null, 'diagnostics') === 'off') {
    return { ...none, reason: 'stage_off' };
  }

  const opId = typeof operationId === 'string' && operationId.length > 0
    ? operationId
    : 'unknown';
  const caps = {
    maxBytes: Number.isInteger(opts.maxBytes) && opts.maxBytes > 0
      ? opts.maxBytes
      : BUNDLE_CAPS.maxBytes,
  };
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const generatedAt = new Date(now).toISOString();
  const opPseudonym = `op-${sha256Hex(`v06:op:${opId}`).slice(0, 16)}`;

  // --- resolve bundle dir -------------------------------------------------
  let outDir = typeof opts.outDir === 'string' && opts.outDir.length > 0
    ? opts.outDir
    : null;
  if (outDir === null) {
    const resolved = await resolveSupportDir({
      homeDir: opts.homeDir,
      env: opts.env,
      platform: opts.platform,
    });
    if (!resolved.ok) {
      return { status: 'degraded', reason: resolved.reason, bytes: 0 };
    }
    const projectKey = typeof opts.projectKey === 'string' && opts.projectKey.length > 0
      ? opts.projectKey
      : (projectRootFromRuntimeDir(dir) ?? `standalone:${opId}`);
    outDir = path.join(
      resolved.dir,
      projectDirName(projectKey),
      `run-${sha256Hex(`v06:run:${opId}`).slice(0, 12)}`,
    );
  }

  // --- journal excerpt (sanitized at the store boundary) -------------------
  const journal = await readJournalExcerpt(dir, opId, { maxEntries: opts.maxJournalEntries });

  // --- trace excerpt --------------------------------------------------------
  let traceRecords = Array.isArray(opts.trace) ? opts.trace : null;
  let traceReadFailed = false;
  if (traceRecords === null && typeof opts.traceRoot === 'string' && opts.traceRoot.length > 0) {
    try {
      const { readSegments } = await import('../observability/segments/readSegments.js');
      traceRecords = [];
      for await (const record of readSegments(opts.traceRoot, { limit: 4096 })) {
        const match = typeof opts.traceId === 'string' && opts.traceId.length > 0
          ? record?.trace_id === opts.traceId
          : record?.payload?.operation === opId;
        if (match) traceRecords.push(record);
      }
    } catch {
      traceReadFailed = true;
      traceRecords = null;
    }
  }
  const trace = buildTraceExcerpt(traceRecords, {
    maxRecords: opts.maxTraceRecords,
    pseudonymize: bundlePseudonym,
  });
  const traceStatus = traceReadFailed ? 'unreadable'
    : traceRecords === null ? 'absent'
      : trace.stats.kept === 0 && trace.stats.in === 0 ? 'empty' : 'ok';
  trace.status = traceStatus;

  // --- redact journal excerpt strings (artifact refs are op filenames) ------
  const redactCtx = { scanner: scanText, maxChars: 1024 };
  const journalEntries = journal.entries.map((e) => redactDeep(e, redactCtx));

  // --- assemble the file set ------------------------------------------------
  const files = {};
  files['README.md'] = renderBundleReadme();

  const journalLines = journalEntries.map((e) => JSON.stringify(e));
  for (const g of journal.gaps) {
    journalLines.push(JSON.stringify({ gap: g.code, seq: g.seq }));
  }
  if (journal.truncated) {
    journalLines.push(JSON.stringify({ gap: 'journal_truncated', seq: 0 }));
  }

  const traceLines = [
    ...trace.entries.map((e) => JSON.stringify(e)),
    ...trace.gaps.map((g) => JSON.stringify({ gap: g.code, index: g.index })),
  ];

  const coverage = () => ({
    journal: {
      status: journal.status,
      entries: journalEntries.length,
      truncated: journal.truncated,
      gaps: journal.gaps,
    },
    trace: {
      status: traceStatus,
      in: trace.stats.in,
      kept: trace.stats.kept,
      rejected: trace.stats.rejected,
      truncated: trace.stats.truncated,
      gaps: trace.gaps.length,
    },
    dropped_lines: 0,
  });

  // Byte budget: drop excerpt lines deterministically (journal tail first —
  // the oldest-marked data loses before the self-description does), then
  // trace tail, and finally declare the bundle unwritable rather than
  // exceed the cap.
  let dropped = 0;
  const assemble = () => {
    files['journal.jsonl'] = `${journalLines.join('\n')}\n`;
    if (traceLines.length > 0) files['trace.jsonl'] = `${traceLines.join('\n')}\n`;
    else delete files['trace.jsonl'];
    files['SUMMARY.md'] = renderBundleSummary({
      generatedAt, opPseudonym, journal: { ...journal, entries: journalEntries }, trace, caps,
    });
    const cov = coverage();
    cov.dropped_lines = dropped;
    files['manifest.json'] = `${JSON.stringify(buildManifest({
      files,
      generated_at: generatedAt,
      operation_ref_pseudonym: opPseudonym,
      coverage: cov,
      caps,
    }), null, 2)}\n`;
    return Object.entries(files).reduce((s, [, c]) => s + Buffer.byteLength(c, 'utf8'), 0);
  };

  let total = assemble();
  while (total > caps.maxBytes && (journalLines.length > 0 || traceLines.length > 0)) {
    if (journalLines.length > 0) journalLines.pop();
    else traceLines.pop();
    dropped += 1;
    total = assemble();
  }
  if (total > caps.maxBytes) {
    return { status: 'degraded', reason: 'bundle_over_cap', bytes: 0 };
  }

  // --- final belt: re-scan assembled bytes; any residual secret blocks all --
  for (const content of Object.values(files)) {
    const scan = scanText(content);
    if (scan.hasSecret) {
      return { status: 'degraded', reason: 'redaction_incomplete', bytes: 0 };
    }
  }

  // --- fs safety: refuse foreign files, symlinks and non-regular targets ----
  try {
    const st = await fs.lstat(outDir).catch((err) => {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    });
    if (st !== null) {
      if (st.isSymbolicLink()) return { ...none, reason: 'support_path_symlink' };
      if (!st.isDirectory()) return { ...none, reason: 'support_path_not_directory' };
      const listing = await fs.readdir(outDir);
      for (const name of listing) {
        if (!BUNDLE_FILES.includes(name)) return { ...none, reason: 'bundle_dir_foreign' };
      }
    }
    for (const name of Object.keys(files)) {
      const target = path.join(outDir, name);
      const t = await fs.lstat(target).catch((err) => {
        if (err && err.code === 'ENOENT') return null;
        throw err;
      });
      if (t !== null && (t.isSymbolicLink() || !t.isFile())) {
        return { status: 'skipped', reason: 'bundle_file_blocked', bytes: 0 };
      }
    }
    await fs.mkdir(outDir, { recursive: true });
    // manifest.json is written last — it is the commit point.
    for (const name of BUNDLE_FILES) {
      if (files[name] === undefined) continue;
      await writeFileAtomic(path.join(outDir, name), files[name]);
    }
  } catch (err) {
    return { status: 'degraded', reason: ioReason(err), bytes: 0 };
  }

  return {
    status: 'written',
    dir: outDir,
    files: Object.keys(files),
    bytes: total,
    coverage: JSON.parse(files['manifest.json']).coverage,
  };
}