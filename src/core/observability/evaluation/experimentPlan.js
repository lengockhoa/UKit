/**
 * experimentPlan — pure staged controlled-experiment planner (GAP-c).
 *
 * Maps a KB optimization entry + a `computeGateComparison` GateComparison to
 * staged rollout ACTIONS over the seam ladder. The planner EMITS intent only:
 * it never mutates config, never calls killSwitch/resolveSeamConfig, and never
 * touches fs. Execution (if any) is a separate operator-owned act.
 *
 * Rules:
 * - gate must be a real GateComparison (verdict in pass|non-inferior|unknown);
 *   anything else → TypeError (a fabricated gate can never plan a promotion).
 * - abort flag (operator rollback_criterion met) → kill 'abort-requested'.
 * - gate.forbiddenFailures > 0 → kill 'forbidden-failures' prepended.
 * - verdict !== 'pass' → hold (reason = verdict). 'non-inferior' means the
 *   variant FAILED the pre-registered gate.
 * - verdict 'pass' + non-empty controlled_rollout.evidence_refs → one promote
 *   action per seam in stage-rank order (shadow → canary → default), each
 *   carrying requires_evidence_refs:true. Missing refs → hold
 *   'missing-controlled-rollout-evidence': promotion never fires on the
 *   quality signal alone.
 */

import { SEAM_MIN_STAGE } from '../rollout.js';

export const ROLLOUT_ACTIONS = Object.freeze(['promote', 'hold', 'kill']);

const GATE_VERDICTS = new Set(['pass', 'non-inferior', 'unknown']);

const STAGE_RANK = { shadow: 1, canary: 2, default: 3 };

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyStringList(value) {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((v) => typeof v === 'string' && v.length > 0)
  );
}

/**
 * @param {{optimization?: object, gate?: object, abort?: boolean}} input
 * @returns {{actions: object[]}} frozen action list
 */
export function planControlledRollout(input = {}) {
  const { optimization, gate, abort } = isPlainObject(input) ? input : {};

  if (!isPlainObject(gate) || !GATE_VERDICTS.has(gate.verdict)) {
    throw new TypeError(
      'experimentPlan: gate must be a GateComparison with verdict in pass|non-inferior|unknown',
    );
  }

  const actions = [];

  if (abort === true) {
    actions.push({ type: 'kill', reason: 'abort-requested' });
  }
  if (gate.forbiddenFailures > 0) {
    actions.push({ type: 'kill', reason: 'forbidden-failures' });
  }

  if (gate.verdict !== 'pass') {
    actions.push({ type: 'hold', reason: gate.verdict });
    return { actions: Object.freeze(actions) };
  }

  if (actions.length > 0) {
    // pass + forbiddenFailures is unreachable from real computeGateComparison
    // output (forbidden → non-inferior hard gate); defend the shape anyway.
    return { actions: Object.freeze(actions) };
  }

  const rollout = isPlainObject(optimization) ? optimization.controlled_rollout : undefined;
  const evidenceRefs = isPlainObject(rollout) ? rollout.evidence_refs : undefined;
  if (!isNonEmptyStringList(evidenceRefs)) {
    return {
      actions: Object.freeze([{ type: 'hold', reason: 'missing-controlled-rollout-evidence' }]),
    };
  }

  // Order from the shared seam contract (read-only): each seam promotes at the
  // stage it unlocks, lowest stage rank first.
  const seams = Object.entries(SEAM_MIN_STAGE)
    .map(([seam, stage]) => ({ seam, stage }))
    .sort((a, b) => STAGE_RANK[a.stage] - STAGE_RANK[b.stage] || a.seam.localeCompare(b.seam));

  for (const { seam, stage } of seams) {
    actions.push({ type: 'promote', seam, stage, requires_evidence_refs: true });
  }

  return { actions: Object.freeze(actions) };
}
