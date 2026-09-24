/**
 * config.js (TASK-007, SPEC §8 / §13) — observability stage gate.
 *
 *   resolveStage(config) → 'off' | 'shadow' | 'canary' | 'default'
 *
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
