/**
 * rollout.js (TASK-015, SPEC §5 DF-FR13 / §13) — per-seam staged rollout.
 *
 *   SEAM_MIN_STAGE = { recorder: 'shadow', analytics: 'shadow',
 *                      projector: 'canary', evaluation: 'default' }
 *   resolveSeamStages(config) → { recorder, analytics, projector, evaluation }
 *   resolveSeamConfig(config, seam) → live config view bound to that seam
 *   killSwitch(config, seam?) → config
 *
 * The single global flag `observability.stage` promotes off → shadow →
 * canary → default; each seam activates at its own minimum stage, so the
 * ladder is: shadow records only (and unlocks the derived analytics lane —
 * rebuildIndex/renderStoreDigest over retained segments), canary adds the
 * support projection, default adds the evaluation surface. A seam whose
 * effective stage falls below its minimum resolves to 'off' — the value
 * existing consumers (createRecorder, projectSupport) already treat as
 * their kill switch.
 *
 * Per-seam overrides live at `observability.seams.<seam>.stage` and are
 * RESTRICTIVE-ONLY: the effective stage is min(global, override) clamped
 * to the seam minimum. An override can disable or lower a seam; it can
 * never raise one above the global stage, so a global 'off' is absolute.
 * Malformed overrides resolve to 'off' for that seam only — a bad value
 * can never promote anything.
 *
 * killSwitch(config) writes 'off' to the global stage AND pins every seam
 * override to 'off', so re-raising the global stage later cannot silently
 * revive a seam — re-enabling after a kill is an explicit per-seam act.
 * killSwitch(config, seam) pins only that seam. Both mutate the config in
 * place and return it.
 *
 * resolveSeamConfig returns a live view (the `observability` node is a
 * getter, not a snapshot): mutations via killSwitch or direct config edits
 * are respected on the consumer's next call, matching the recorder's
 * live-read contract. A view is tagged so killSwitch(view) redirects to
 * the source config with the bound seam — killing through a bound view
 * kills that seam, never a different one.
 */

import { resolveStage } from './emit/config.js';

const STAGE_RANK = { off: 0, shadow: 1, canary: 2, default: 3 };

export const SEAM_NAMES = Object.freeze(['recorder', 'analytics', 'projector', 'evaluation']);

export const SEAM_MIN_STAGE = Object.freeze({
  recorder: 'shadow',
  analytics: 'shadow',
  projector: 'canary',
  evaluation: 'default',
});

const BOUND = Symbol('ukit.rollout.bound');

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidStage(value) {
  return typeof value === 'string' && value in STAGE_RANK;
}

function seamOverride(config, seam) {
  const seams = isPlainObject(config) && isPlainObject(config.observability)
    ? config.observability.seams
    : undefined;
  if (!isPlainObject(seams)) return undefined;
  const node = seams[seam];
  if (!isPlainObject(node)) return undefined;
  // Present-but-malformed is an explicit 'off' for this seam; absent is
  // undefined so the global stage applies.
  return node.stage === undefined ? undefined : (isValidStage(node.stage) ? node.stage : 'off');
}

function effectiveStage(config, seam) {
  const global = resolveStage(config);
  const override = seamOverride(config, seam);
  const rank = Math.min(STAGE_RANK[global], override === undefined ? STAGE_RANK[global] : STAGE_RANK[override]);
  const stage = Object.keys(STAGE_RANK).find((s) => STAGE_RANK[s] === rank);
  return rank >= STAGE_RANK[SEAM_MIN_STAGE[seam]] ? stage : 'off';
}

/**
 * @param {object} [config] — project runtime config (reads observability.*)
 * @returns {{ recorder: string, projector: string, evaluation: string }}
 */
export function resolveSeamStages(config = null) {
  const out = {};
  for (const seam of SEAM_NAMES) out[seam] = effectiveStage(config, seam);
  return out;
}

/**
 * Live per-seam config view for existing consumers that read
 * `observability.stage` (createRecorder, projectSupport). The view's
 * `observability` getter re-resolves on every access, so a kill switch or
 * config edit is honored on the consumer's next call.
 *
 * @param {object} config
 * @param {string} seam — one of SEAM_NAMES
 * @returns {object} config view; `observability.stage` = effective seam stage
 */
export function resolveSeamConfig(config, seam) {
  if (!SEAM_NAMES.includes(seam)) {
    throw new RangeError(`resolveSeamConfig: unknown seam ${JSON.stringify(seam)}`);
  }
  const source = isPlainObject(config) ? config : {};
  const view = { ...source };
  Object.defineProperty(view, 'observability', {
    enumerable: true,
    get() {
      const base = isPlainObject(source.observability) ? source.observability : {};
      return { ...base, stage: effectiveStage(source, seam) };
    },
  });
  Object.defineProperty(view, BOUND, { value: { source, seam } });
  return view;
}

/**
 * Kill switch. `killSwitch(config)` disables every seam absolutely (global
 * 'off' + all seam overrides pinned 'off'); `killSwitch(config, seam)`
 * disables one seam. Mutates and returns the config. Passing a view from
 * resolveSeamConfig redirects to its source config and bound seam.
 *
 * @param {object} config
 * @param {string} [seam] — one of SEAM_NAMES; omit for a global kill
 * @returns {object} the mutated config
 */
export function killSwitch(config, seam) {
  let target = config;
  let targetSeam = seam;
  if (isPlainObject(config) && config[BOUND]) {
    target = config[BOUND].source;
    targetSeam = seam === undefined ? config[BOUND].seam : seam;
  }
  if (!isPlainObject(target)) {
    throw new TypeError('killSwitch: config must be a plain object');
  }
  if (targetSeam !== undefined && !SEAM_NAMES.includes(targetSeam)) {
    throw new RangeError(`killSwitch: unknown seam ${JSON.stringify(targetSeam)}`);
  }
  if (!isPlainObject(target.observability)) target.observability = {};
  if (targetSeam === undefined) {
    target.observability.stage = 'off';
    if (!isPlainObject(target.observability.seams)) target.observability.seams = {};
    for (const name of SEAM_NAMES) {
      if (!isPlainObject(target.observability.seams[name])) target.observability.seams[name] = {};
      target.observability.seams[name].stage = 'off';
    }
  } else {
    if (!isPlainObject(target.observability.seams)) target.observability.seams = {};
    if (!isPlainObject(target.observability.seams[targetSeam])) {
      target.observability.seams[targetSeam] = {};
    }
    target.observability.seams[targetSeam].stage = 'off';
  }
  return target;
}
