// Deterministic resource-pressure policy for runtime event emission (G6 / TASK-002).
// Pure module: no I/O, no runtimeConfig reads, no adapter/context imports.
// Maps {cpuPressure, eventClass, queueDepth} to a frozen ResourceDecision —
// {action:'emit'|'coalesce'|'defer', maxDeferMs?, reason:string}.
//
// DR-FR09 invariant: terminal, failure, permission and user-input events are
// NEVER dropped or deferred — they always `emit` under any pressure or queue
// depth. Only `progress`-class observations may be coalesced/deferred, and
// deferral is always bounded (maxDeferMs) — there is no 'drop' action.
// Unknown event class or malformed input resolves `emit` (fail open for
// correctness, not throughput); this function never throws.

export const RESOURCE_ACTIONS = Object.freeze(['emit', 'coalesce', 'defer']);

export const EVENT_CLASSES = Object.freeze([
  'terminal',
  'failure',
  'permission',
  'user-input',
  'progress',
]);

export const PRESSURE_LEVELS = Object.freeze(['normal', 'elevated', 'critical']);

// Bounded deferral ceilings (literal config values, ms). Coalescing may batch
// for up to this window; deferral may postpone emission by up to this window.
const MAX_DEFER_MS = Object.freeze({ elevated: 500, critical: 2000 });

// Queue depth below which pressure alone does not justify deferral — coalesce
// is the cheaper backpressure signal and is preferred first.
const DEFER_QUEUE_DEPTH = 8;

const CRITICAL_CLASSES = new Set(['terminal', 'failure', 'permission', 'user-input']);
const PRESSURE_SET = new Set(PRESSURE_LEVELS);

const freeze = (action, reason, extra) =>
  Object.freeze({ action, reason, ...extra });

/**
 * selectResourcePolicy({cpuPressure, eventClass, queueDepth}) → frozen
 * ResourceDecision. Never throws; never returns `drop`.
 */
export function selectResourcePolicy(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return freeze('emit', 'malformed');
  }

  const { cpuPressure, eventClass, queueDepth } = input;

  if (typeof eventClass !== 'string' || !EVENT_CLASSES.includes(eventClass)) {
    // Any non-string or unrecognized class — including missing fields on a
    // structurally valid object — fails open.
    if (typeof eventClass === 'string' && eventClass.length > 0) {
      return freeze('emit', 'class:unknown');
    }
    return freeze('emit', 'malformed');
  }

  // DR-FR09: critical classes always emit, regardless of pressure/depth.
  if (CRITICAL_CLASSES.has(eventClass)) {
    return freeze('emit', 'class:critical');
  }

  // eventClass === 'progress' from here.
  if (!PRESSURE_SET.has(cpuPressure) || typeof queueDepth !== 'number' || !Number.isFinite(queueDepth) || queueDepth < 0) {
    return freeze('emit', 'malformed');
  }

  if (cpuPressure === 'normal') {
    return freeze('emit', 'pressure:normal');
  }

  const maxDeferMs = MAX_DEFER_MS[cpuPressure];
  if (cpuPressure === 'critical' || queueDepth >= DEFER_QUEUE_DEPTH) {
    return freeze('defer', 'pressure:defer', { maxDeferMs });
  }
  return freeze('coalesce', 'pressure:coalesce', { maxDeferMs });
}
