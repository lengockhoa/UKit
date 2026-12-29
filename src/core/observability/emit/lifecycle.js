/**
 * lifecycle.js (TASK-005) — the live recorder for a `ukit` process, under .ukit/storage/observability/segments.
 *   - getRecorder memoizes one recorder per project root for the process; the FIRST config object is the one it resolves
 *     against, so pass the live config for the kill switch to work. No/invalid root → a memoized DISABLED recorder.
 *   - emit() only queues: a short-lived process drains with flushAllRecorders before it exits, bounded by a deadline.
 *   - recorderHealth() returns the recorder's counters.
 * No LLM, no daemon, no sync fs on the hot path. The module never throws.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRecorder } from './recorder.js';

const DEFAULT_EXIT_DEADLINE_MS = 2_000;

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
let disabledRecorder = null;
let lastProjectRoot = null;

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
    project_root: key,
  };
}

/**
 * flushAllRecorders({ deadlineMs }) — bounded drain of every memoized
 * recorder. emit() only queues, so a short-lived CLI entry point must flush
 * before exit. Never throws; a failed/late flush keeps the recorder's own error policy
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

/** Test/reset seam: drop all memoized recorders. */
export function resetForTests() {
  recorders.clear();
  disabledRecorder = null;
  lastProjectRoot = null;
}
