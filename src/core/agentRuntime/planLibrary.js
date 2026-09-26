/**
 * agentRuntime/planLibrary.js — V4 (phase-2 plan): versioned reference-plan
 * artifacts.
 *
 * Loads the IR documents under `src/core/agentRuntime/plans/<planId>.json`,
 * compiles each through `compilePlan`, and returns an immutable catalog:
 * { planId -> { ok, planId, description, specText, irHash, planVersion, plan } }.
 * `irHash` is a sha256 over the raw artifact bytes; `planVersion` is the
 * content-derived hash inside the compiled ValidatedPlan. Each plan JSON
 * carries a `specText` field — the human-authored spec the IR was compiled
 * from — so spec → artifact stays in one file and edits bump `irHash`.
 *
 * Release pinning: `PLAN_PINS` records the compiled planVersion of each
 * shipped plan. Editing a plan's nodes changes its planVersion, so a plan
 * that drifts from its pin fails load with `plan_version_mismatch` instead
 * of silently shipping a different workflow. Bump the pin in the same
 * commit that changes the plan — that re-pin is the release review point.
 *
 * Read-only: no writes, no host calls. Compile errors surface as
 * { ok:false, errors } entries — they never throw so a bad draft plan cannot
 * break the caller.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';


import { resolveDecisionRuntimeStage } from '../runtimeConfig.js';
import { compilePlan } from './planCompiler.js';

const PLANS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'plans');

/** planId -> compiled planVersion pinned at ship time. */
export const PLAN_PINS = Object.freeze({
  'bugfix-loop': '959c23b0a834b022',
  'flag-promotion': 'c7af6411d4be570b',
  'handoff-review-batch': 'bb3194edfc33ea0e',
  'release-check': 'b59e5be91a205aa2',
});

export function listPlanIds({ plansDir = PLANS_DIR } = {}) {
  let entries;
  try {
    entries = fs.readdirSync(plansDir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => e.name.slice(0, -'.json'.length))
    .sort();
}

export function loadPlan(planId, { plansDir = PLANS_DIR, pins = PLAN_PINS, config = null } = {}) {
  if (typeof planId !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(planId)) {
    return { ok: false, errors: [{ code: 'invalid_plan_id', planId }] };
  }
  const file = path.join(plansDir, `${planId}.json`);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return { ok: false, errors: [{ code: 'plan_not_found', planId }] };
  }
  let ir;
  try {
    ir = JSON.parse(raw);
  } catch {
    return { ok: false, errors: [{ code: 'plan_malformed', planId }] };
  }
  // V-01 flag gate: a non-'off' decisionRuntime.vm stage enables IR v2 op
  // parsing for every loaded plan; 'off' (or absent config) compiles v1-only
  // unless the plan artifact itself declares planVersion:'v2'.
  const irVersion = resolveDecisionRuntimeStage(config, 'vm') === 'off' ? 'v1' : 'v2';
  const result = compilePlan(ir, { irVersion });
  if (!result.ok) return result;
  const pinned = pins?.[planId];
  if (pinned !== undefined && pinned !== result.plan.planVersion) {
    return {
      ok: false,
      errors: [{
        code: 'plan_version_mismatch',
        planId,
        expected: pinned,
        actual: result.plan.planVersion,
      }],
    };
  }
  const irHash = createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 16);
  return {
    ok: true,
    planId,
    description: typeof ir?.description === 'string' ? ir.description : null,
    specText: typeof ir?.specText === 'string' ? ir.specText : null,
    irHash,
    planVersion: result.plan.planVersion,
    plan: result.plan,
  };
}

export function loadPlanLibrary({ plansDir = PLANS_DIR, pins = PLAN_PINS, config = null } = {}) {
  const catalog = {};
  for (const planId of listPlanIds({ plansDir })) {
    catalog[planId] = loadPlan(planId, { plansDir, pins, config });
  }
  return Object.freeze(catalog);
}
