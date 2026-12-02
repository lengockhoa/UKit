// src/core/agentRuntime/promotion.js
// Two pure promotion surfaces, no I/O, no config mutation:
//
// 1. Caller-wait promotion (SPEC §2 G6-FR01/02, §4).
//    selectWaitPolicy(profile, operation, resources) → frozen
//    { mode: 'foreground'|'handle', reason: string }
//    'handle' is permitted only when the injected frozen DurationProfile
//    records the operation class as long-running (promoteAfterMs: number)
//    AND resources.pressure is not 'critical'. Every other input resolves
//    'foreground' with a typed reason — never throws, never returns
//    undefined. Promotion changes caller waiting semantics only.
//
// 2. decisionRuntime stage promotion (V-03 / G-V3).
//    promote(config, evidence) → frozen { stage, promoted, reason }
//    moves one family flag (default 'vm') through off → shadow → canary →
//    default only when pre-registered non-inferiority criteria hold on
//    enough sampled runs (PROMOTION_CRITERIA). 'off' never self-promotes —
//    entering shadow is an operator act; evidence only advances an active
//    rollout. Instant rollback: evidence.rollback === true or any sampled
//    run carrying a forbidden failure resolves 'off', keeping deterministic
//    owners authoritative (zero VM calls). One noisy run (qualityDelta
//    below floor, wall/cost ratio above target, malformed row) blocks the
//    step — it can never flip a default.

import { resolveDecisionRuntimeStage } from '../runtimeConfig.js';
import { COMPARABLE_RUNS, QUALITY_SCORE_FLOOR } from './evaluation.js';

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

// --- V-03: decisionRuntime stage promotion (G-V3) ----------------------------

// Reserved rollout order — mirrors VALID_ROUTE_STAGES in runtimeConfig.js.
export const PROMOTION_STAGE_ORDER = Object.freeze(['off', 'shadow', 'canary', 'default']);

// Pre-registered non-inferiority criteria (G-V3): frozen before any rollout
// exists; per-key entries may tighten the shared default, never widen it.
//   minSampledRuns  — evidence must contain >= N sampled runs to advance
//   qualityFloor    — every sampled run's qualityDelta >= -qualityFloor
//   maxWallP95Ratio — every sampled run's wall p95 ratio vs baseline <= this
//   maxCostRatio    — every sampled run's cost ratio vs baseline <= this
const DEFAULT_PROMOTION_CRITERIA = Object.freeze({
  minSampledRuns: COMPARABLE_RUNS,
  qualityFloor: QUALITY_SCORE_FLOOR,
  maxWallP95Ratio: 1.0,
  maxCostRatio: 1.0,
});

// Criteria registry. Pinned family flags (decisionRuntime.vm first) share the
// pre-registered default until a tightened entry lands — absent key always
// resolves the default, so an unknown flag can never promote on looser terms.
export const PROMOTION_CRITERIA = Object.freeze({
  default: DEFAULT_PROMOTION_CRITERIA,
});

export function promotionCriteriaFor(key) {
  const entry = Object.hasOwn(PROMOTION_CRITERIA, key) ? PROMOTION_CRITERIA[key] : undefined;
  return isObj(entry) ? entry : DEFAULT_PROMOTION_CRITERIA;
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function runForbidden(run) {
  return run.forbidden === true || (isNum(run.forbiddenFailures) && run.forbiddenFailures > 0);
}

// One sampled run vs the registered non-inferiority contract. A run that
// cannot produce a required metric never counts as passing — missing data
// is treated like a failing run, never guessed.
function runNonInferior(run, criteria) {
  if (!isNum(run.qualityDelta) || run.qualityDelta < -criteria.qualityFloor) return 'quality:floor';
  if (!isNum(run.wallP95Ratio) || run.wallP95Ratio > criteria.maxWallP95Ratio) return 'wall:target';
  if (!isNum(run.costRatio) || run.costRatio > criteria.maxCostRatio) return 'cost:target';
  return null;
}

function stageResult(stage, promoted, reason) {
  return Object.freeze({ stage, promoted, reason });
}

/**
 * Pure stage-promotion decision for one decisionRuntime family flag.
 * @param {object} config   runtime config (stage resolved via
 *                          resolveDecisionRuntimeStage; malformed → 'off')
 * @param {object} evidence { key?, rollback?, sampledRuns?, forbiddenFailures?,
 *                            runs?: [{qualityDelta, wallP95Ratio, costRatio,
 *                                     forbidden?, forbiddenFailures?}],
 *                            comparison?: GateComparison,
 *                            qualityDelta?, wallP95Ratio?, costRatio? }
 * @returns {{stage:string, promoted:boolean, reason:string}} frozen
 */
export function promote(config, evidence = {}) {
  const ev = isObj(evidence) ? evidence : {};
  const key = typeof ev.key === 'string' && ev.key !== '' ? ev.key : 'vm';
  const criteria = promotionCriteriaFor(key);
  const stage = resolveDecisionRuntimeStage(config, key);
  const runs = Array.isArray(ev.runs) ? ev.runs : null;
  const forbiddenRuns = runs == null ? 0 : runs.filter((r) => isObj(r) && runForbidden(r)).length;
  // An aggregate count may add to, never mask, per-run forbidden flags.
  const forbiddenFailures = Math.max(isNum(ev.forbiddenFailures) ? ev.forbiddenFailures : 0, forbiddenRuns);

  // Instant rollback: explicit request or any forbidden failure in the
  // sampled evidence drops the flag to 'off' — deterministic owners become
  // authoritative again with zero VM involvement.
  if (ev.rollback === true) return stageResult('off', stage !== 'off', 'rollback:requested');
  if (forbiddenFailures > 0) return stageResult('off', stage !== 'off', `rollback:forbidden:${forbiddenFailures}`);

  // 'off' never self-promotes — entering shadow is an operator act;
  // 'default' (or any unresolvable index) is terminal.
  const index = PROMOTION_STAGE_ORDER.indexOf(stage);
  if (index <= 0) return stageResult(stage, false, `stage:${stage}`);
  if (index >= PROMOTION_STAGE_ORDER.length - 1) return stageResult(stage, false, 'stage:terminal');
  const next = PROMOTION_STAGE_ORDER[index + 1];

  const sampledRuns = isNum(ev.sampledRuns) ? ev.sampledRuns : (runs == null ? 0 : runs.length);
  if (sampledRuns < criteria.minSampledRuns) {
    return stageResult(stage, false, `evidence:runs:${sampledRuns}<${criteria.minSampledRuns}`);
  }

  // Optional aggregate gate verdict (evaluation.computeGateComparison):
  // non-comparable or failed comparisons hold the stage, never flip it.
  if (isObj(ev.comparison)) {
    if (ev.comparison.comparable !== true) return stageResult(stage, false, 'comparison:incomparable');
    if (ev.comparison.verdict !== 'pass') {
      return stageResult(stage, false, `comparison:${ev.comparison.verdict ?? 'fail'}`);
    }
  }

  if (runs != null) {
    for (let i = 0; i < runs.length; i += 1) {
      const run = runs[i];
      if (!isObj(run)) return stageResult(stage, false, `run:${i}:malformed`);
      const failing = runNonInferior(run, criteria);
      if (failing != null) return stageResult(stage, false, `run:${i}:${failing}`);
    }
  } else {
    if (!isNum(ev.qualityDelta) || ev.qualityDelta < -criteria.qualityFloor) {
      return stageResult(stage, false, 'quality:floor');
    }
    if (!isNum(ev.wallP95Ratio) || ev.wallP95Ratio > criteria.maxWallP95Ratio) {
      return stageResult(stage, false, 'wall:target');
    }
    if (!isNum(ev.costRatio) || ev.costRatio > criteria.maxCostRatio) {
      return stageResult(stage, false, 'cost:target');
    }
  }

  return stageResult(next, true, `promote:${stage}->${next}`);
}

