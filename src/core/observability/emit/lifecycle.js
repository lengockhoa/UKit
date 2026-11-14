/**
 * lifecycle.js (TASK-005, SPEC §5 DF2-FR05, §6, §10) — the live recorder
 * for a `ukit` process.
 *
 *   getRecorder({ projectRoot, config, recorderOpts? }) → recorder
 *   startLifecycle({ projectRoot, config, recorder?, flushIntervalMs?,
 *                    exitDeadlineMs?, registerCrashCapture?,
 *                    projectionIntervalMs?, refreshSupport? }) → { stop() }
 *   recorderHealth({ projectRoot? }?) → counters
 *   resetForTests()
 *
 * Layout under the project (all bounded, covered by the existing `/.ukit/`
 * gitignore rule — no new ignore machinery):
 *
 *   .ukit/storage/observability/          observability root (crashes/)
 *   .ukit/storage/observability/segments/ segment root (active.jsonl + sealed)
 *
 * Contracts (SPEC §8):
 *   - getRecorder memoizes one recorder per (segment root, boot_id): the
 *     memo key is the resolved projectRoot and a recorder lives for the
 *     process boot, so the pair is one entry. The config object supplied
 *     on the FIRST call for a root is the one the recorder resolves
 *     against — pass the live runtime config object so stage flips (the
 *     kill switch) take effect; later calls with different config objects
 *     do not re-create the recorder.
 *   - Missing/invalid projectRoot → a memoized DISABLED recorder: emit()
 *     → { status:'dropped', reason:'recorder-disabled' }, flush() a typed
 *     no-op, health() zeroed. Callers (CLI, ingest, doctor) never special-
 *     case a null recorder.
 *   - startLifecycle wires an unref'd interval flush (default 30s, no
 *     deadline — reliability over latency), a `beforeExit` flush bounded
 *     by exitDeadlineMs (default 2s, runs at most once per start), and
 *     crash capture under the observability root. stop() clears every
 *     handle and awaits any in-flight flush so no timer/handler can leak
 *     or pin the event loop.
 *   - DF2-FR12 (TASK-012): startLifecycle also wires a second unref'd
 *     interval (default 15min — `observability.projector.min_interval_ms`
 *     lengthens it; `projectionIntervalMs` overrides wholesale for tests;
 *     the stamp gate in schedule.js always enforces the ≥15min floor
 *     between writes) calling the support-projection seam:
 *     `refreshSupport` when injected, else `maybeRefreshSupport` from
 *     ../support/schedule.js via dynamic import so the emit hot path
 *     never eagerly loads the projector graph. Refresh ticks are
 *     serialized by projectionInFlight and awaited by stop() like the
 *     flush lane.
 *   - Crash capture is stage-gated at start: with stage 'off' nothing is
 *     written anywhere — "off" is the kill switch for disk too. (A later
 *     runtime promotion mid-process does not retro-install capture; the
 *     stage is read at startLifecycle time.)
 *   - The exit flush is serialized through recorder.flush() itself, so a
 *     slow writer can only consume the deadline — the process never hangs
 *     on telemetry. The beforeExit handler self-guards against re-entry
 *     (beforeExit re-emits whenever an async handler keeps the loop alive,
 *     so an unguarded handler would flush forever and prevent exit).
 *   - recorderHealth() merges the recorder's own counters with lifecycle
 *     state and flat aliases: emitted (=accepted into queue), dropped
 *     (all drop counters summed), flushed (=written to disk). All values
 *     are 'unknown'-friendly: absent recorder → zeroed counters.
 *
 * No LLM, no daemon, no sync fs on the hot path. The module never throws.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRecorder } from './recorder.js';
import { registerCrashCapture } from './crash.js';
import { resolveStage } from './config.js';

const DEFAULT_FLUSH_INTERVAL_MS = 30_000;
const DEFAULT_EXIT_DEADLINE_MS = 2_000;

// Mirrors MIN_PROJECTION_INTERVAL_MS in ../support/schedule.js — kept local
// so the emit hot path never eagerly loads the projector graph (the refresh
// seam itself is reached via dynamic import inside the timer tick).
const PROJECTION_FLOOR_INTERVAL_MS = 15 * 60 * 1000;

function projectionIntervalOf(config, overrideMs) {
  if (Number.isFinite(overrideMs) && overrideMs > 0) return overrideMs;
  const node = config && typeof config === 'object' ? config.observability : undefined;
  const projector = node && typeof node === 'object' && !Array.isArray(node)
    ? node.projector
    : undefined;
  const raw = projector && typeof projector === 'object' && !Array.isArray(projector)
    ? projector.min_interval_ms
    : undefined;
  const interval = Number.isFinite(raw) && raw > 0 ? raw : PROJECTION_FLOOR_INTERVAL_MS;
  return Math.max(interval, PROJECTION_FLOOR_INTERVAL_MS);
}

/** `<projectRoot>/.ukit/storage/observability` — crashes + diagnostics. */
export function observabilityRoot(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'observability');
}

/** `<projectRoot>/.ukit/storage/observability/segments` — recorder root. */
export function segmentsRoot(projectRoot) {
  return path.join(observabilityRoot(projectRoot), 'segments');
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

// --- FR-003 (BL-005): shared semantic names + record builder --------------
//
// The parity-locked pair src/core/observability/emit/sessionBoot.js ↔
// template_project/.claude/ukit/runtime/observability-emit.mjs emits the
// same record shape the recorder's startSpan() produces (recorder.js) —
// these names are the single canonical vocabulary for both emit paths.

export const SEMANTIC_EXECUTION_STARTED = 'execution.started';
export const SEMANTIC_EXECUTION_COMPLETED = 'execution.completed';
export const SEMANTIC_EXECUTION_FAILED = 'execution.failed';
export const SEMANTIC_EXECUTION_BLOCKED = 'execution.blocked';
export const SEMANTIC_OUTCOME_OBSERVED = 'outcome.observed';

/**
 * Deterministic session-boot join key. `payload.request_key` on the boot
 * record is derived (not random) so terminal emitters can recompute the
 * same key for the session: sha256('<projectRoot>\n<sessionId>'), 24 hex.
 */
export function sessionBootRequestKey({ projectRoot, sessionId } = {}) {
  const digest = crypto
    .createHash('sha256')
    .update(`${String(projectRoot ?? '')}\n${String(sessionId ?? '')}`)
    .digest('hex')
    .slice(0, 24);
  return `session-boot-${digest}`;
}

/**
 * The ONE session-boot `execution.started` record shape. Same field
 * ordering contract as the recorder's own span-root emit: fresh
 * trace/span/execution ids, caller's session/engine stamped in both the
 * envelope and the payload, wall-clock `ts` echoed inside payload for the
 * join tooling that never parses envelope timestamps.
 * Returns null for a missing projectRoot (callers must never fabricate
 * a storage root) — the emit layer maps that to a typed drop.
 */
export function buildSessionBootRecord({
  projectRoot,
  engine,
  sessionId,
  nowMs = Date.now(),
} = {}) {
  if (!isNonEmptyString(projectRoot)) return null;
  const trace_id = `trace-${crypto.randomUUID()}`;
  return {
    semantic_name: SEMANTIC_EXECUTION_STARTED,
    trace_id,
    span_id: `span-${crypto.randomUUID()}`,
    parent_span_id: null,
    execution_id: `exec-${crypto.randomUUID()}`,
    session_id: isNonEmptyString(sessionId) ? sessionId : undefined,
    project_ref: `proj-${crypto
      .createHash('sha256')
      .update(String(path.resolve(projectRoot)))
      .digest('hex')
      .slice(0, 12)}`,
    payload: {
      operation: 'session-boot',
      duration_ms: null,
      engine: isNonEmptyString(engine) ? engine : 'unknown',
      sessionId: isNonEmptyString(sessionId) ? sessionId : 'unknown',
      ts: new Date(nowMs).toISOString(),
      request_key: sessionBootRequestKey({ projectRoot, sessionId }),
    },
  };
}

// --- disabled recorder (SPEC §8: missing root → emit→dropped/recorder-disabled)

function makeDisabledRecorder() {
  const noop = () => {};
  const health = () => ({
    stage: 'off',
    queue_depth: 0,
    queue_bound: 0,
    accepted: 0,
    written: 0,
    dropped_stage_off: 0,
    dropped_invalid: 0,
    dropped_sanitized: 0,
    dropped_oldest: 0,
    dropped_write: 0,
    write_failures: 0,
    dropped_sampled: 0,
    invalid_spans: 0,
    flushes: 0,
    last_flush: null,
    last_error: null,
  });
  return {
    emit: () => ({ status: 'dropped', reason: 'recorder-disabled' }),
    startSpan: () => ({ ended: true }),
    endSpan: noop,
    flush: async () => ({ status: 'ok', written: 0, dropped: 0, remaining: 0, elapsed_ms: 0 }),
    health,
    // Contract marker so downstream surfaces can distinguish a disabled
    // recorder from a staged one without guessing from counters.
    disabled: true,
  };
}

// --- module state ------------------------------------------------------------

const recorders = new Map(); // projectRoot → recorder
const DISABLED_KEY = Symbol('disabled');
let disabledRecorder = null;
let lastProjectRoot = null;

const lifecycle = {
  running: false,
  interval: null,
  clearIntervalFn: null,
  beforeExit: null,
  capture: null,
  recorder: null,
  inFlight: null,
  exitFlushed: false,
  projection: null,
  projectionInFlight: null,
};

export function getRecorder({ projectRoot, config, recorderOpts } = {}) {
  if (!isNonEmptyString(projectRoot)) {
    if (disabledRecorder === null) disabledRecorder = makeDisabledRecorder();
    return disabledRecorder;
  }
  const key = path.resolve(projectRoot);
  lastProjectRoot = key;
  const existing = recorders.get(key);
  if (existing) return existing;
  const opts = recorderOpts && typeof recorderOpts === 'object' ? recorderOpts : {};
  const recorder = createRecorder({
    ...opts,
    root: segmentsRoot(key),
    config,
  });
  recorders.set(key, recorder);
  return recorder;
}

function detachLifecycle() {
  if (lifecycle.interval !== null) {
    (lifecycle.clearIntervalFn || clearInterval)(lifecycle.interval);
  }
  clearInterval(lifecycle.projection);
  if (lifecycle.beforeExit !== null) {
    process.removeListener('beforeExit', lifecycle.beforeExit);
  }
  if (lifecycle.capture && typeof lifecycle.capture.dispose === 'function') {
    try { lifecycle.capture.dispose(); } catch {}
  }
  lifecycle.interval = null;
  lifecycle.clearIntervalFn = null;
  lifecycle.projection = null;
  lifecycle.projectionInFlight = null;
  lifecycle.beforeExit = null;
  lifecycle.capture = null;
  lifecycle.recorder = null;
  lifecycle.exitFlushed = false;
  lifecycle.running = false;
}

export function startLifecycle({
  projectRoot,
  config,
  recorder,
  flushIntervalMs,
  exitDeadlineMs,
  registerCrashCapture: captureImpl,
  projectionIntervalMs,
  refreshSupport,
} = {}) {
  // Idempotent restart: a second start replaces the wiring rather than
  // stacking listeners/timers.
  detachLifecycle();
  const rec = recorder || getRecorder({ projectRoot, config });
  if (isNonEmptyString(projectRoot)) lastProjectRoot = path.resolve(projectRoot);

  const intervalMs = Number.isFinite(flushIntervalMs) && flushIntervalMs > 0
    ? flushIntervalMs
    : DEFAULT_FLUSH_INTERVAL_MS;
  const deadlineMs = Number.isFinite(exitDeadlineMs) && exitDeadlineMs > 0
    ? exitDeadlineMs
    : DEFAULT_EXIT_DEADLINE_MS;
  const installCapture = typeof captureImpl === 'function' ? captureImpl : registerCrashCapture;

  // Reliability lane: the periodic flush has no deadline — it drains at
  // the writer's own pace and is serialized with any other in-flight pump.
  const onTick = () => {
    const run = rec.flush();
    lifecycle.inFlight = run;
    run.finally(() => {
      if (lifecycle.inFlight === run) lifecycle.inFlight = null;
    });
    // fire-and-forget: pump() never rejects, belt-and-suspenders anyway
    run.catch(() => {});
  };
  const interval = setInterval(onTick, intervalMs);
  if (typeof interval.unref === 'function') interval.unref();

  // Exit lane: bounded flush. beforeExit re-fires while an async handler
  // keeps work alive, so run it at most once — a slow writer must not
  // turn telemetry into an exit hang.
  const onBeforeExit = () => {
    if (lifecycle.exitFlushed) return;
    lifecycle.exitFlushed = true;
    const run = rec.flush({ deadlineMs });
    lifecycle.inFlight = run;
    run.finally(() => {
      if (lifecycle.inFlight === run) lifecycle.inFlight = null;
    });
    run.catch(() => {});
  };
  process.on('beforeExit', onBeforeExit);

  // Crash capture is diagnostics, not emission — but stage 'off' means
  // zero disk writes (the kill switch extends to disk), so it installs
  // only when the stage is live at start time.
  let capture = null;
  if (resolveStage(config) !== 'off') {
    try {
      const ids = rec.health();
      capture = installCapture({
        root: observabilityRoot(path.resolve(projectRoot)),
        writerId: ids.writer_id,
        bootId: ids.boot_id,
      });
    } catch {
      capture = null; // best-effort: capture failure never breaks lifecycle
    }
  }

  // DF2-FR12 scheduled support refresh: unref'd timer on the same lifecycle
  // — the emit hot path stays free of the projector graph because the
  // default seam is a dynamic import resolved on the first tick. Ticks
  // overlap-guard via projectionInFlight (a slow projection skips the next
  // tick rather than stacking concurrent writes).
  const projectionMs = projectionIntervalOf(config, projectionIntervalMs);
  const refreshImpl =
    typeof refreshSupport === 'function'
      ? refreshSupport
      : async (opts) => {
          const { maybeRefreshSupport } = await import('../support/schedule.js');
          return maybeRefreshSupport(opts);
        };
  const onProjectionTick = () => {
    if (lifecycle.projectionInFlight) return;
    const run = Promise.resolve()
      .then(() => refreshImpl({ projectRoot, config, recorder: rec }))
      .catch(() => {});
    lifecycle.projectionInFlight = run;
    run.finally(() => {
      if (lifecycle.projectionInFlight === run) lifecycle.projectionInFlight = null;
    });
  };
  const projection = setInterval(onProjectionTick, projectionMs);
  if (typeof projection.unref === 'function') projection.unref();

  lifecycle.running = true;
  lifecycle.interval = interval;
  lifecycle.clearIntervalFn = clearInterval;
  lifecycle.beforeExit = onBeforeExit;
  lifecycle.capture = capture;
  lifecycle.recorder = rec;
  lifecycle.projection = projection;

  async function stop() {
    const pending = lifecycle.inFlight;
    const pendingProjection = lifecycle.projectionInFlight;
    detachLifecycle();
    if (pending) {
      try { await pending; } catch {}
    }
    if (pendingProjection) {
      try { await pendingProjection; } catch {}
    }
  }

  return { stop };
}

export function recorderHealth({ projectRoot } = {}) {
  const key = isNonEmptyString(projectRoot)
    ? path.resolve(projectRoot)
    : lastProjectRoot;
  const base = key && recorders.get(key) ? recorders.get(key).health() : makeDisabledRecorder().health();
  const dropped = (base.dropped_stage_off || 0)
    + (base.dropped_invalid || 0)
    + (base.dropped_sanitized || 0)
    + (base.dropped_oldest || 0)
    + (base.dropped_write || 0)
    + (base.dropped_sampled || 0);
  return {
    ...base,
    emitted: base.accepted || 0,
    dropped,
    flushed: base.written || 0,
    running: lifecycle.running === true,
    project_root: key,
    // Async handle for awaiting a lifecycle-triggered drain (tests, CLI
    // status right after collect) — lifecycle state, not a counter.
    in_flight: lifecycle.inFlight,
  };
}

/**
 * flushAllRecorders({ deadlineMs }) — bounded drain of every memoized
 * recorder. For short-lived CLI processes that never call startLifecycle:
 * emit() only queues, so the entry point must flush before exit. Never
 * throws; a failed/late flush keeps the recorder's own error policy
 * (counters + last_error), and the deadline bounds the exit delay.
 */
export async function flushAllRecorders({ deadlineMs = DEFAULT_EXIT_DEADLINE_MS } = {}) {
  const runs = [];
  for (const [key, rec] of recorders) {
    try {
      if (rec.health().queue_depth > 0) {
        // appendRecord's root check realpaths the segment root's PARENT, which
        // a fresh project lacks (io_enoent would drop the whole queue).
        runs.push(
          fs.promises
            .mkdir(observabilityRoot(key), { recursive: true })
            .catch(() => {})
            .then(() => rec.flush({ deadlineMs }))
            .catch(() => {}),
        );
      }
    } catch {
      // never-throw
    }
  }
  if (runs.length > 0) await Promise.all(runs);
}

/** Test/reset seam: detach every handle and drop all memoized recorders. */
export function resetForTests() {
  detachLifecycle();
  lifecycle.inFlight = null;
  recorders.clear();
  disabledRecorder = null;
  lastProjectRoot = null;
}
