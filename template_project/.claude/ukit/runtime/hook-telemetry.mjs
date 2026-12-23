#!/usr/bin/env node
// hook-telemetry.mjs — shared, versioned, redacted hook latency telemetry.
//
// TASK-019: direct Claude hooks previously had no per-hook latency rows, so a
// slow or silent hook was indistinguishable from a gateway stall. This module
// is the ONE append API for both hook paths:
//   - OMP rows: hook-chain-runner.mjs (per chain, taxonomy outcomes)
//   - direct rows: hook-telemetry.sh + the `--finish` CLI below (per hook)
// Both write `.ukit/storage/cache/hook-latency/<safeName(session)>.jsonl`.
//
// Redaction contract: rows are METADATA ONLY. buildTimingRow copies a fixed
// allowlist of fields — payload bodies, tool_input, stdout/stderr, detected
// secrets, or any unknown key can never reach a row. Session ids pass through
// safeName (same sanitizer the chain runner has always used) so a hostile id
// cannot escape the telemetry directory.
//
// Advisory contract: every entry point swallows failures and returns a
// boolean. Telemetry must never delay, block, or change a hook verdict.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Installed trees are frequently reached through a symlink (macOS /var ->
// /private/var, /tmp -> /private/tmp, versioned install dirs). Node realpathes
// import.meta.url but not process.argv[1], so BOTH spellings must match or the
// --finish CLI silently becomes a no-op — exactly what main-detection is for.
function invokedAsMain() {
  if (!process.argv[1]) return false;
  const argvPath = path.resolve(process.argv[1]);
  if (import.meta.url === pathToFileURL(argvPath).href) return true;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(argvPath)).href;
  } catch {
    return false;
  }
}

export const TELEMETRY_VERSION = 1;

// Per-session file cap (TASK-019 boundary): rotation keeps roughly the newest
// half whenever an append would overflow. Env-tunable and clamped like the
// chain budgets (TASK-018) so operators and tests can scale it without
// editing code; the per-call override wins over the env value.
const DEFAULT_MAX_BYTES = 512 * 1024;
const MIN_MAX_BYTES = 1024;
const MAX_MAX_BYTES = 8 * 1024 * 1024;

function capBytes(override) {
  const raw = Number(override ?? process.env.UKIT_HOOK_TELEMETRY_MAX_BYTES);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_MAX_BYTES;
  return Math.min(MAX_MAX_BYTES, Math.max(MIN_MAX_BYTES, raw));
}

export function safeName(value) {
  return String(value || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'unknown';
}

function shortString(value, limit) {
  const s = String(value ?? '');
  return s ? s.slice(0, limit) : null;
}

function normalizeElapsedMs(value) {
  if (!Number.isFinite(value)) return null;
  return Math.max(0, Math.round(value));
}

// Allowlist builder — the ONLY place row fields are chosen. `elapsedMs` may be
// null when the caller genuinely could not measure it (e.g. the hook exited
// before its stdin envelope was staged); unknown stays unknown, never zero.
//
// O3 (SPEC §FR-009): `stageMs` splits that elapsed window into the part the hook
// spent waiting on stdin staging and the part it spent executing. It is OPTIONAL
// — omitted entirely when unmeasurable — so a v1 reader's key set is unchanged
// for a row that has no stage data, and `TELEMETRY_VERSION` stays 1.
const SPAN_KEYS = ['traceId', 'spanId', 'parentSpanId', 'goalId', 'missionId'];
function spanFields(entry) {
  const out = {};
  for (const k of SPAN_KEYS) {
    const v = shortString(entry[k], 96);
    if (v) out[k] = v;
  }
  return out;
}

export function buildTimingRow(entry = {}) {
  const stageMs = normalizeElapsedMs(entry.stageMs);
  return {
    v: TELEMETRY_VERSION,
    ts: Number.isFinite(entry.ts) ? entry.ts : Date.now(),
    hookEvent: shortString(entry.event ?? entry.hookEvent, 64),
    toolName: shortString(entry.tool ?? entry.toolName, 96),
    toolUseId: shortString(entry.toolUseId, 128),
    hook: shortString(entry.hook, 128),
    elapsedMs: normalizeElapsedMs(entry.elapsedMs),
    outcome: shortString(entry.outcome, 32) || 'ok',
    ...(stageMs === null ? {} : { stageMs }),
    // V5-19: optional trace identity (additive; absent for untraced callers).
    ...spanFields(entry),
  };
}

export function telemetryDirFor(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'cache', 'hook-latency');
}

// --- session-file lock (C90-19) ----------------------------------------------
// Synchronous variant of the `<file>.lock` convention async-lock.mjs owns for
// the async twins (mkdir is atomic, so exactly one process wins; `owner` stamps
// pid+token so stale reclaim is validated). The telemetry writers are all
// short-lived, fully-sync hook processes — the async lock would need an event
// loop these callers deliberately avoid — so the sync copy stays minimal:
// bounded spin, stale reclaim when the recorded pid is provably gone, and a
// fail-closed return (a missed budget drops the row — telemetry is advisory).
const TEL_LOCK_STALE_MS = 10_000;
const TEL_LOCK_BUDGET_MS = 300;

function isLockOwnerAlive(lockPath) {
  try {
    const owner = JSON.parse(fs.readFileSync(path.join(lockPath, 'owner'), 'utf8'));
    if (!Number.isInteger(owner?.pid) || owner.pid <= 0) return false;
    process.kill(owner.pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to another user — still alive.
    return error?.code === 'EPERM';
  }
}

function withTelemetryFileLock(filePath, fn) {
  const lockPath = `${filePath}.lock`;
  const deadline = Date.now() + TEL_LOCK_BUDGET_MS;
  let held = false;
  while (!held && Date.now() < deadline) {
    try {
      fs.mkdirSync(lockPath);
      held = true;
      try {
        fs.writeFileSync(
          path.join(lockPath, 'owner'),
          `${JSON.stringify({ pid: process.pid, token: `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`, ts: Date.now() })}\n`,
        );
      } catch {
        // Owner stamp is advisory (stale reclaim degrades to the mtime
        // threshold); failing to write it must not drop the held lock.
      }
    } catch (error) {
      if (!error || error.code !== 'EEXIST') return undefined;
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > TEL_LOCK_STALE_MS && !isLockOwnerAlive(lockPath)) {
          fs.rmSync(lockPath, { recursive: true, force: true });
          continue;
        }
      } catch {
        // stat raced away — fall through to the bounded spin
      }
      const spinUntil = Date.now() + 5;
      while (Date.now() < spinUntil) { /* bounded spin — sync callers only */ }
    }
  }
  if (!held) return undefined;
  try {
    return fn();
  } finally {
    try {
      fs.rmSync(lockPath, { recursive: true, force: true });
    } catch {
      // Leftover lock self-heals via the stale threshold above.
    }
  }
}

// Bounded work on THIS session's file only: stat, at most one read of a file
// already capped at maxBytes, one rewrite of the kept half. Directory growth is
// bounded separately by the sampled sweepTelemetryDir below (BUG-C21-10).
// C90-19: the rewrite is tmp+rename — the pre-fix in-place writeFileSync on the
// live file could expose a torn file or lose an interleaved append.
function rotateIfNeeded(filePath, incomingBytes, maxBytes) {
  let size = 0;
  try {
    size = fs.statSync(filePath).size;
  } catch {
    return; // first row for this session
  }
  if (size + incomingBytes <= maxBytes) return;
  try {
    const lines = fs.readFileSync(filePath, 'utf8').split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const keepBudget = Math.floor(maxBytes / 2);
    const keep = [];
    let kept = 0;
    for (let i = lines.length - 1; i >= 0; i--) {
      const lineBytes = Buffer.byteLength(lines[i], 'utf8') + 1;
      if (kept + lineBytes > keepBudget) break;
      keep.unshift(lines[i]);
      kept += lineBytes;
    }
    const tmpPath = `${filePath}.rot-${process.pid}-${Math.random().toString(16).slice(2)}`;
    try {
      fs.writeFileSync(tmpPath, keep.length ? `${keep.join('\n')}\n` : '', 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch (renameError) {
      try { fs.rmSync(tmpPath, { force: true }); } catch { /* best effort */ }
      if (renameError?.code !== 'EXDEV') throw renameError;
      // EXDEV: tmp and destination on different mounts — same copy-over
      // fallback token-utils writeJson carries.
      fs.writeFileSync(filePath, keep.length ? `${keep.join('\n')}\n` : '', 'utf8');
    }
  } catch {
    // Rotation failed; drop this row rather than grow past the cap.
  }
}

// --- hook-latency dir bound (BUG-C21-10, FR-006) -----------------------------
// Per-session files were byte-capped but the directory was never swept, so file
// count grew with every session. The sweep is SAMPLED off the append path
// (default ~1/16 appends, UKIT_TELEMETRY_SWEEP_PROBABILITY to force/disable)
// and BOUNDED — at most maxEntries stats and maxRemovals unlinks per sweep, so
// a pre-existing oversized dir is amortized down rather than stalling a hook.
const TELEMETRY_SWEEP_PROBABILITY_DEFAULT = 1 / 16;
const TELEMETRY_SWEEP_MAX_ENTRIES = 128;
const TELEMETRY_SWEEP_MAX_REMOVALS = 64;
const TELEMETRY_MAX_FILES = 200;
const TELEMETRY_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function telemetrySweepProbabilityFromEnv() {
  const raw = Number(process.env.UKIT_TELEMETRY_SWEEP_PROBABILITY);
  if (!Number.isFinite(raw)) return TELEMETRY_SWEEP_PROBABILITY_DEFAULT;
  return Math.min(1, Math.max(0, raw));
}

// sweepTelemetryDir(dir, {now, maxAgeMs, maxFiles, maxEntries, maxRemovals}) ->
//   { scanned, removed }
//
// Removes .jsonl entries older than maxAgeMs; while the dir exceeds maxFiles,
// removes the oldest scanned entries (bounded by maxRemovals). Fresh session
// files under the count cap are never touched.
export function sweepTelemetryDir(dir, {
  now = Date.now,
  maxAgeMs = TELEMETRY_MAX_AGE_MS,
  maxFiles = TELEMETRY_MAX_FILES,
  maxEntries = TELEMETRY_SWEEP_MAX_ENTRIES,
  maxRemovals = TELEMETRY_SWEEP_MAX_REMOVALS,
  random = Math.random,
} = {}) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return { scanned: 0, removed: 0 };
  }
  const cutoff = now() - maxAgeMs;
  // BUG-C22-11: eligible count is computed from the full name listing (bounded
  // by the single readdir, no per-name stat) so the count cap is enforceable
  // even though maxFiles > maxEntries — capping `scanned` first made
  // `entries.length` an under-count and `overflow` was always 0.
  const eligibleNames = names.filter((name) => name.endsWith('.jsonl'));
  const entries = [];
  // FR-002 (BUG-2): scan a circular window of at most maxEntries names from a
  // random start so files past the first maxEntries are eventually pruned.
  const total = eligibleNames.length;
  const rawStart = total > maxEntries ? Math.floor(random() * total) : 0;
  const start = Number.isFinite(rawStart) ? Math.min(total - 1, Math.max(0, rawStart)) : 0;
  const limit = Math.min(maxEntries, total);
  let scanned = 0;
  for (let i = 0; i < limit; i += 1) {
    const name = eligibleNames[(start + i) % total];
    scanned += 1;
    try {
      const stats = fs.statSync(path.join(dir, name));
      if (stats.isFile()) entries.push({ name, mtimeMs: stats.mtimeMs });
    } catch { /* raced away — fine */ }
  }
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest first
  // Overflow counts eligible FILES only — foreign entries (non-matching names,
  // dirs) inflate `names.length` and would evict real entries while the dir is
  // actually under the cap.
  const overflow = Math.max(0, eligibleNames.length - maxFiles);
  let removed = 0;
  for (const entry of entries) {
    if (removed >= maxRemovals) break;
    if (removed < overflow || entry.mtimeMs < cutoff) {
      try {
        fs.rmSync(path.join(dir, entry.name), { force: true });
        removed += 1;
      } catch { /* raced away — fine */ }
    }
  }
  return { scanned, removed };
}

// Sampled gate — same shape as the payload-store sweep: by default ~1 in 16
// appends pays for a bounded sweep at all.
export function maybeSweepTelemetryDir(dir, {
  probability,
  random = Math.random,
  ...options
} = {}) {
  const p = Number.isFinite(probability)
    ? Math.min(1, Math.max(0, probability))
    : telemetrySweepProbabilityFromEnv();
  if (random() >= p) return { sampled: false, scanned: 0, removed: 0 };
  return { sampled: true, ...sweepTelemetryDir(dir, { ...options, random }) };
}

// BUG-C23-10: a bare `catch {}` around the sweep swallowed every failure — a
// persistent EACCES/ENOSPC meant silent non-convergence of the dir bound.
// Announce the first failure and then every 25th, C22 rate-limit posture.
let sweepFailureCount = 0;
export function noteSweepFailure(error) {
  sweepFailureCount += 1;
  if (sweepFailureCount !== 1 && sweepFailureCount % 25 !== 0) return null;
  const message =
    `UKit hook-telemetry: latency dir sweep failed (${sweepFailureCount} failure(s) so far) — `
    + `the appended row is safe but the backlog bound may lag. Cause: ${error?.message || error}`;
  try {
    fs.writeSync(1, `${JSON.stringify({ systemMessage: message })}\n`);
  } catch { /* stdout already gone */ }
  return message;
}

// Opt-in guard (inert when UKIT_TELEMETRY_DENY_ROOT is unset): rows whose project
// root resolves to the denied directory are dropped. The UKit dev repo's vitest
// config sets it to the repo root so test runs never write into the live runtime
// storage, while tests using their own temp project roots still write normally.
function isDeniedRoot(projectRoot) {
  const deny = process.env.UKIT_TELEMETRY_DENY_ROOT;
  if (!deny) return false;
  const canon = (p) => {
    try { return fs.realpathSync(path.resolve(String(p))); } catch { return path.resolve(String(p)); }
  };
  return canon(projectRoot) === canon(deny);
}

export function appendTelemetryRow(projectRoot, sessionId, row, options = {}) {
  try {
    if (!row || typeof row !== 'object') return false;
    if (isDeniedRoot(projectRoot)) return false;
    const dir = telemetryDirFor(projectRoot);
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${safeName(sessionId)}.jsonl`);
    const line = `${JSON.stringify(row)}\n`;
    // Only a plain file is a log: opening a pipe or device here would block the hook until somebody reads it.
    if (fs.statSync(filePath, { throwIfNoEntry: false })?.isFile() === false) return false;
    // C90-19: rotation and the append run under the session-file lock — an
    // unlocked append landing between the rotator's readFileSync and its
    // rename was the lost-row window. Lock budget expiry drops the row
    // (telemetry is advisory, never a blocker).
    return withTelemetryFileLock(filePath, () => {
      rotateIfNeeded(filePath, Buffer.byteLength(line, 'utf8'), capBytes(options.maxBytes));
      fs.appendFileSync(filePath, line, 'utf8');
      // Sampled bounded dir sweep (BUG-C21-10): advisory — a sweep failure must
      // never alter the row this call just appended.
      try { maybeSweepTelemetryDir(dir); } catch (error) { noteSweepFailure(error); }
      return true;
    }) === true;
  } catch {
    // Advisory: an unwritable or corrupt telemetry target must never alter a
    // hook's verdict, output, or exit status.
    return false;
  }
}

export function recordHookTiming({
  sessionId,
  event,
  tool,
  hook,
  elapsedMs,
  stageMs,
  outcome,
  toolUseId,
  ts,
  projectRoot,
  maxBytes,
  span,
} = {}) {
  const row = buildTimingRow({ ts, event, tool, toolUseId, hook, elapsedMs, outcome, stageMs, ...(span || {}) });
  const root = projectRoot || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  return appendTelemetryRow(root, sessionId, row, { maxBytes });
}

// --- `--finish` CLI: one short-lived node process per direct hook exit ------
// Invoked by ukit_hook_telemetry_finish (hook-telemetry.sh) from the shared
// cleanup path in hook-input.sh, while the staged payload file still exists.
//
// O1 (TASK-008): the same CLI serves hooks that deliberately never stage stdin
// (gate-first fast paths). Those have no payload mtime to measure from, so the
// arm helper hands over an explicit start plus the envelope's identifying
// fields: UKIT_TEL_START_MS (epoch ms), UKIT_TEL_SESSION_ID, UKIT_TEL_EVENT.
// Every override is optional and falsy-safe, so the 18 staging hooks that set
// none of them keep byte-for-byte today's behaviour.

const FINISH_PARSE_LIMIT = 2 * 1024 * 1024; // all hooks except record-execution stage <= 2 MiB
const FINISH_HEAD_BYTES = 256 * 1024; // bounded head scan for oversized payloads

function pickEnvelope(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  return {
    session_id: payload.session_id,
    hook_event_name: payload.hook_event_name,
    tool_name: payload.tool_name,
    tool_use_id: payload.tool_use_id,
  };
}

// Strict shape: a value containing escapes or quotes never partially matches.
function envelopeField(head, name) {
  const match = head.match(new RegExp(`"${name}"\\s*:\\s*"([^"\\\\]{1,128})"`));
  return match ? match[1] : undefined;
}

function envelopeFromHead(inputFile, bytes) {
  let head = '';
  try {
    const fd = fs.openSync(inputFile, 'r');
    try {
      const buf = Buffer.alloc(Math.min(bytes, fs.fstatSync(fd).size));
      if (buf.length > 0) {
        const read = fs.readSync(fd, buf, 0, buf.length, 0);
        head = buf.subarray(0, read).toString('utf8');
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return {};
  }
  return {
    session_id: envelopeField(head, 'session_id'),
    hook_event_name: envelopeField(head, 'hook_event_name'),
    tool_name: envelopeField(head, 'tool_name'),
    tool_use_id: envelopeField(head, 'tool_use_id'),
  };
}

// Full parse keeps metadata exact for normal payloads; oversized payloads
// (record-execution stages up to 32 MiB) stay off the finish path via the
// bounded head scan. Both paths feed the same allowlisted fields.
function readEnvelope(inputFile) {
  let size = 0;
  try {
    size = fs.statSync(inputFile).size;
  } catch {
    return {};
  }
  if (size > FINISH_PARSE_LIMIT) return envelopeFromHead(inputFile, FINISH_HEAD_BYTES);
  try {
    return pickEnvelope(JSON.parse(fs.readFileSync(inputFile, 'utf8')));
  } catch {
    return envelopeFromHead(inputFile, FINISH_HEAD_BYTES);
  }
}

// Explicit arm start. Non-finite, zero, or negative values are ignored: a
// malformed marker must degrade to the staged-payload mtime (or to the honest
// null), never to a bogus "0ms" measurement.
function explicitStartMs(raw) {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

// Start reference, most explicit first: the arm helper's epoch-ms reading, the
// arm marker's mtime (the shell could not express sub-second precision on this
// host), then the staged payload's mtime. None present stays null — an armed
// hook that lost its marker must not be reported as a zero-millisecond hook.
//
// O3 (SPEC §FR-009) needs the two ends SEPARATELY, not just their difference:
// when the payload's own mtime is the start, `elapsedMs` already begins where
// staging ended, so `source` is what tells the stage split that no window is
// left to measure.
function resolveStartRef() {
  const explicit = explicitStartMs(process.env.UKIT_TEL_START_MS);
  if (explicit !== null) return { startMs: explicit, source: 'explicit' };
  const marker = process.env.UKIT_TEL_START_FILE || '';
  if (marker) {
    try {
      return { startMs: fs.statSync(marker).mtimeMs, source: 'marker' };
    } catch {
      // Marker already reaped — fall through to the staged payload.
    }
  }
  const inputFile = process.env.UKIT_INPUT_FILE || '';
  if (!inputFile) return { startMs: null, source: null };
  try {
    return { startMs: fs.statSync(inputFile).mtimeMs, source: 'payload' };
  } catch {
    return { startMs: null, source: null }; // never staged (refuse path) — unknown, not zero
  }
}

// O3 (SPEC §FR-009): the stage window = the staged payload's mtime minus the arm
// start, and only the two ARM sources qualify. A hook that deliberately skips
// stdin staging (gate-first fast paths, SPEC §14) has no payload at all, and an
// unarmed hook's start IS the payload mtime — reporting a stage from either
// would invent a window that never existed, so unmeasurable stays ABSENT.
// Clamped to the row's own elapsed window: the split attributes time inside that
// whole, it never exceeds it.
function resolveStageMs(startRef, elapsedMs) {
  if (startRef.source !== 'explicit' && startRef.source !== 'marker') return null;
  const inputFile = process.env.UKIT_INPUT_FILE || '';
  if (!inputFile) return null;
  let stagedAt;
  try {
    stagedAt = fs.statSync(inputFile).mtimeMs;
  } catch {
    return null;
  }
  const raw = stagedAt - startRef.startMs;
  if (!Number.isFinite(raw) || raw < 0) return null;
  return Math.min(raw, normalizeElapsedMs(elapsedMs) ?? raw);
}

async function finishMain() {
  try {
    // process.uptime() covers this spawn itself so the row measures the hook,
    // not the telemetry process startup.
    const spawnOverheadMs = process.uptime() * 1000;
    const inputFile = process.env.UKIT_INPUT_FILE || '';
    const startRef = resolveStartRef();
    const elapsedMs = startRef.startMs === null
      ? null
      : Date.now() - startRef.startMs - spawnOverheadMs;
    const envelope = inputFile ? readEnvelope(inputFile) : {};
    const rc = Number.parseInt(process.env.UKIT_TEL_RC ?? '', 10);
    // The wrapper resolves PROJECT_ROOT before arming; fall back to the hook
    // env's CLAUDE_PROJECT_DIR, then cwd (same resolution as the wrappers).
    const projectRoot = process.env.PROJECT_ROOT || process.env.CLAUDE_PROJECT_DIR || undefined;
    const sessionId = process.env.UKIT_TEL_SESSION_ID || envelope.session_id;
    // V5-19: direct (non-chain) hooks join the same session+goal trace as chained
    // ones. No chain span exists here, so the step carries no parentSpanId.
    // Lazy import: hook-telemetry.mjs must stay loadable alone (partial trees, recordHookTiming importers).
    let span;
    try {
      const { createHookTrace } = await import('./hook-span.mjs');
      const { parentSpanId: _p, ...own } = createHookTrace(projectRoot || process.cwd(), sessionId).step();
      span = own;
    } catch { /* advisory — row stays untraced */ }
    recordHookTiming({
      projectRoot,
      sessionId,
      span,
      event: process.env.UKIT_TEL_EVENT || envelope.hook_event_name,
      tool: envelope.tool_name,
      toolUseId: envelope.tool_use_id,
      hook: process.env.UKIT_TEL_HOOK,
      elapsedMs,
      stageMs: resolveStageMs(startRef, elapsedMs),
      // Direct rows reuse the chain taxonomy (TASK-018): a non-zero exit is a
      // verdict ('exit-code'), not a guess. Timeout/overflow kills bypass the
      // EXIT trap, so those kinds stay chain-runner-reported.
      outcome: rc === 0 ? 'ok' : 'exit-code',
    });
  } catch {
    // Advisory — never surface anything on the hook's stderr.
  }
}

if (invokedAsMain()) {
  if (process.argv[2] === '--finish') await finishMain();
}
