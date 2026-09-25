// memory-flags.mjs — read-only mirror of src/core/memory/memoryFlags.js
// (SPEC §5 FR-005). Self-contained: mirrors cannot import src/, so the stage
// resolution is duplicated here and pinned by tests/consistency/
// memoryFlagsParity.test.js. Receipts are NOT emitted from mirrors — this is
// a read-only label used to suppress v2 memory lines on 'off'/killSwitch.

const VALID_ROUTE_STAGES = new Set(['off', 'shadow', 'canary', 'default']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Same semantics as resolveConfigStage in src/core/runtimeConfig.js: absent
// config, absent key, non-object intermediate, or malformed stage value all
// resolve 'off' — a bad config can never promote a feature.
function resolveConfigStage(config, path) {
  const keys = String(path ?? '').split('.');
  let node = config;
  for (const key of keys) {
    if (!isPlainObject(node)) return 'off';
    node = node[key];
  }
  return VALID_ROUTE_STAGES.has(node) ? node : 'off';
}

/**
 * resolveMemoryStage(config, plane, { projectId } = {})
 *   → 'off'|'shadow'|'canary'|'default'
 * plane: 'eligibility'|'writer'|'index'|'decision'. killSwitch → 'off';
 * malformed/missing → 'off'; 'canary' + unlisted project → 'off'.
 */
export function resolveMemoryStage(config, plane, { projectId } = {}) {
  const memoryV2 = config?.memoryV2;
  if (!isPlainObject(memoryV2)) {
    return 'off';
  }
  if (memoryV2.killSwitch === true) {
    return 'off';
  }
  const stage = resolveConfigStage(config, `memoryV2.${plane}.stage`);
  if (stage === 'canary') {
    const list = Array.isArray(memoryV2.canaryProjects) ? memoryV2.canaryProjects : [];
    return projectId != null && list.includes(projectId) ? 'canary' : 'off';
  }
  return stage;
}

/** 'canary'|'default' → the new path is live for this project. */
export function isMemoryPlaneLive(stage) {
  return stage === 'canary' || stage === 'default';
}
