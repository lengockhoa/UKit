/**
 * config.js (TASK-007, SPEC §8 / §13) — observability stage gate.
 *
 *   resolveStage(config) → 'off' | 'shadow' | 'canary' | 'default'
 *   resolveSampling(config) → { policy_version, rates } | null   (DF2-FR02)
 *   samplingConfigInvalid() → boolean — one-shot latch, true after a
 *     malformed `observability.sampling` node was seen (once per boot).
 * Reads `observability.stage` from the project runtime config object.
 * Stages promote off → shadow → canary → default; the kill switch is
 * setting the value back to 'off'. Absent config, absent key, non-object
 * intermediate, or malformed stage value all resolve to 'off' — a bad
 * config can never promote the recorder.
 *
 * Same semantics as resolveConfigStage(config, 'observability.stage') in
 * src/core/runtimeConfig.js; kept dependency-free here so the emit hot
 * path never pulls the runtime-config module graph (and its package.json
 * read) into a hook deadline. VALID_ROUTE_STAGES is the frozen vocabulary
 * this mirrors — a stage rename is a breaking config change either way.
 */

const VALID_STAGES = new Set(['off', 'shadow', 'canary', 'default']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function resolveStage(config = null) {
  const node = isPlainObject(config) ? config.observability : undefined;
  const stage = isPlainObject(node) ? node.stage : undefined;
  return VALID_STAGES.has(stage) ? stage : 'off';
}

// --- DF2-FR02: sampling policy -------------------------------------------
//
// `observability.sampling = { policy_version, rates }` where rates keys are
// the frozen IMPORTANCE_LEVELS vocabulary (low|normal|high|critical) with
// values in [0, 1]; absent levels default to 1.0 (keep everything at that
// level). resolveSampling mirrors resolveStage's fail-safe posture:
// absent sampling node → null (feature off); ANY malformed part — wrong
// type, unknown rate key, rate outside [0,1], missing/oversize
// policy_version — → null AND latches the CONFIG_INVALID flag so the
// recorder can report the configuration failure exactly once per boot
// (telemetry.dropped{reason_code:'CONFIG_INVALID'}). Guessing at a partial
// policy would silently drop data the operator never asked to drop, so a
// bad config disables sampling wholesale.

const SAMPLING_RATE_KEYS = new Set(['low', 'normal', 'high', 'critical']);
const MAX_POLICY_VERSION_CHARS = 128;

// Process-wide latches: a recorder boot is a process, so "once per boot" is
// module-level — the same granularity resolveStage operates at. The REPORT
// latch is separate from the SEEN latch (TASK-C91-015, W3-OB2): consumers
// like observability-emit.mjs create a fresh recorder per emit, so a per-recorder
// `config_invalid_reported` flag re-reported the aggregate every time.
let samplingConfigInvalidSeen = false;
let samplingConfigInvalidReportedFlag = false;

export function samplingConfigInvalid() {
  return samplingConfigInvalidSeen;
}

/** True when the CONFIG_INVALID aggregate was already queued in this process. */
export function samplingConfigInvalidReported() {
  return samplingConfigInvalidReportedFlag;
}

/** Mark the CONFIG_INVALID aggregate as emitted — call before queueing it. */
export function markSamplingConfigInvalidReported() {
  samplingConfigInvalidReportedFlag = true;
}

// Test/secondary-consumer hook: the flags are boot-scoped observations, not
// stateful policy — clearing them re-arms the one-shot report.
export function resetSamplingConfigInvalid() {
  samplingConfigInvalidSeen = false;
  samplingConfigInvalidReportedFlag = false;
}

export function resolveSampling(config = null) {
  const node = isPlainObject(config) ? config.observability : undefined;
  if (!isPlainObject(node)) return null;
  const sampling = node.sampling;
  if (sampling === undefined || sampling === null) return null; // absent: off

  const invalid = () => {
    samplingConfigInvalidSeen = true;
    return null;
  };

  if (!isPlainObject(sampling)) return invalid();
  const { policy_version, rates } = sampling;
  if (
    typeof policy_version !== 'string'
    || policy_version.length === 0
    || policy_version.length > MAX_POLICY_VERSION_CHARS
  ) {
    return invalid();
  }
  if (!isPlainObject(rates)) return invalid();
  const out = {};
  for (const [key, value] of Object.entries(rates)) {
    if (!SAMPLING_RATE_KEYS.has(key)) return invalid();
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      return invalid();
    }
    out[key] = value;
  }
  for (const level of SAMPLING_RATE_KEYS) {
    if (out[level] === undefined) out[level] = 1;
  }
  return { policy_version, rates: out };
}
