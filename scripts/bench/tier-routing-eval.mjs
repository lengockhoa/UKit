#!/usr/bin/env node
// Executor-tier evaluation (deterministic, no LLM): for every labeled case of the route corpus,
// which cost tier actually performs the work, given the main session's model?
// Usage: node scripts/bench/tier-routing-eval.mjs [--main opus|sonnet|haiku] [--json]
// "Executor" = the tier of whoever does the edit/answer: the main session when the lane stays inline
// (or no lane applies), the worker's tier when the lane instructs a hand-off.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { V3_ROUTE_CORPUS } from '../../tests/fixtures/v3RouteCorpus.js';
import { buildTierLane, classifyModelTier } from '../../template_project/.claude/ukit/index/tier-lane.mjs';
import { EXECUTION_CONTRACTS, resolveModelTier } from '../../src/core/executionContracts.js';

export function executorTier(lane, mainTier) {
  if (!lane) return mainTier;
  if (lane.executorTier !== undefined && lane.executorTier !== null) return lane.executorTier;
  if (!lane.instruction) return mainTier;
  if (lane.directionTier) return mainTier; // direction-only hand-off: main implements
  return /^Work inline unless/.test(lane.instruction) ? mainTier : lane.tier;
}

export function evaluate(mainModel) {
  const mainTier = classifyModelTier(mainModel);
  const rows = V3_ROUTE_CORPUS.map((c) => {
    const mode = c.expectedMode;
    const contract = EXECUTION_CONTRACTS[mode] ?? null;
    const riskFloor = { floor: c.expectedRiskFloor ?? 'none' };
    const { tier } = resolveModelTier({ executionMode: mode, riskFloor });
    const lane = contract ? buildTierLane({
      modelTier: tier, mainTier, mainTierSource: 'bench', delegationPolicy: contract.delegationPolicy,
      executionMode: mode, riskHigh: riskFloor.floor === 'high-risk',
    }) : null;
    return { name: c.name, mode, routedTier: tier, executor: executorTier(lane, mainTier), handoff: Boolean(lane?.instruction), smartDirection: lane?.directionTier === 'smart' || (lane?.instruction == null && lane?.tier === 'smart') };
  });
  const routine = rows.filter((r) => r.mode !== 'review-release');
  const count = (list, t) => list.filter((r) => r.executor === t).length;
  return {
    mainModel, mainTier, cases: rows.length,
    smartExecutorRoutine: count(routine, 'smart'), routineCases: routine.length,
    smartExecutorReview: count(rows.filter((r) => r.mode === 'review-release'), 'smart'),
    handoffs: rows.filter((r) => r.handoff).length,
    smartJudgment: rows.filter((r) => r.smartDirection || r.executor === 'smart').length, // cases where Tier 3 reasoning is used at all
    byTier: { lite: count(rows, 'lite'), code: count(rows, 'code'), smart: count(rows, 'smart') },
    rows,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const i = process.argv.indexOf('--main');
  const res = evaluate(i > 0 ? process.argv[i + 1] : 'opus');
  if (process.argv.includes('--json')) console.log(JSON.stringify(res, null, 2));
  else {
    const { rows, ...summary } = res;
    console.log(JSON.stringify(summary));
  }
}
