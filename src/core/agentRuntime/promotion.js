// src/core/agentRuntime/promotion.js
// Pure caller-wait promotion decision (SPEC §2 G6-FR01/02, §4).
// selectWaitPolicy(profile, operation, resources) → frozen
//   { mode: 'foreground'|'handle', reason: string }
// 'handle' is permitted only when the injected frozen DurationProfile records
// the operation class as long-running (promoteAfterMs: number) AND
// resources.pressure is not 'critical'. Every other input resolves
// 'foreground' with a typed reason — never throws, never returns undefined.
// Promotion changes caller waiting semantics only: this module performs no
// I/O, reads no config, and never spawns/signals an OS process.

const PROFILE_VERSION = 1;

function isObj(v) {
  return v != null && typeof v === 'object';
}

function policy(mode, reason) {
  return Object.freeze({ mode, reason });
}

function foreground(reason) {
  return policy('foreground', reason);
}

/**
 * @param {object} profile   DurationProfile {version:1, classes:{<name>:{promoteAfterMs:number|null}}, fallback:'foreground'}
 * @param {object} operation {class: string}
 * @param {object} resources {pressure: 'normal'|'elevated'|'critical'}
 * @returns {{mode:'foreground'|'handle', reason:string}} frozen
 */
export function selectWaitPolicy(profile, operation, resources) {
  if (!isObj(profile) || !isObj(profile.classes)) return foreground('profile:absent');
  if (profile.version !== PROFILE_VERSION) return foreground('profile:version');

  const cls = isObj(operation) && typeof operation.class === 'string'
    ? operation.class
    : null;
  const entry = cls != null ? profile.classes[cls] : undefined;
  if (cls == null || !isObj(entry)) return foreground('class:unknown');

  const pressure = isObj(resources) && typeof resources.pressure === 'string'
    ? resources.pressure
    : 'normal';
  if (pressure === 'critical') return foreground('pressure:critical');

  const promoteAfterMs = entry.promoteAfterMs;
  if (typeof promoteAfterMs !== 'number' || !Number.isFinite(promoteAfterMs)) {
    return foreground(`class:${cls}`);
  }

  return policy('handle', `class:${cls}:promoteAfterMs:${promoteAfterMs}`);
}
