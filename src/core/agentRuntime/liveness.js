// src/core/agentRuntime/liveness.js
// Pure observation classifier for the owned-process supervisor (SPEC §4, §6).
// Classifies one sampled observation into a *non-operation-terminal* state:
//   'live_progressing' | 'silent_live' | 'stalled' | 'exited' | 'timeout'
// 'exited'/'timeout' describe the sample, not the operation — the supervisor
// owns the real terminal transition via validateTransition.
// No I/O, no clock: every time value is passed in via the sample.

const CLASSES = Object.freeze([
  'live_progressing',
  'silent_live',
  'stalled',
  'exited',
  'timeout',
]);

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * @param {object} sample  { processAlive, bytesWritten, lastOutputAt, startedAt, now }
 * @param {object} [prev]  previous sample (bytesWritten used for delta)
 * @param {object} [policy] { silentAfterMs, stallTimeoutMs, wallTimeoutMs, stallAction }
 * @returns {'live_progressing'|'silent_live'|'stalled'|'exited'|'timeout'}
 */
export function classifyObservation(sample, prev, policy) {
  if (sample == null || typeof sample !== 'object') return 'silent_live';

  const now = num(sample.now);
  const startedAt = num(sample.startedAt);
  const lastOutputAt = num(sample.lastOutputAt);
  const bytes = num(sample.bytesWritten);
  const alive = sample.processAlive !== false;

  const p = policy && typeof policy === 'object' ? policy : {};
  const wallTimeoutMs = num(p.wallTimeoutMs) ?? Number.POSITIVE_INFINITY;
  const stallTimeoutMs = num(p.stallTimeoutMs) ?? Number.POSITIVE_INFINITY;
  const silentAfterMs = num(p.silentAfterMs) ?? Number.POSITIVE_INFINITY;

  // Malformed clock fields → conservative non-terminal observation.
  if (now == null) return 'silent_live';

  // Wall-clock timeout dominates every other observation, including exit.
  if (startedAt != null && now - startedAt >= wallTimeoutMs) return 'timeout';

  if (!alive) return 'exited';

  // Progress: byte delta vs previous sample, or provably fresh output.
  const prevBytes = prev && typeof prev === 'object' ? num(prev.bytesWritten) : null;
  if (bytes != null && prevBytes != null && bytes > prevBytes) return 'live_progressing';

  // Silence age unknown → treat as fresh (still within the silent window).
  const silenceAge = lastOutputAt != null ? Math.max(0, now - lastOutputAt) : 0;
  if (silenceAge >= stallTimeoutMs) return 'stalled';
  if (silenceAge >= silentAfterMs) return 'silent_live';
  return 'live_progressing';
}

export const LIVENESS_CLASSES = CLASSES;
