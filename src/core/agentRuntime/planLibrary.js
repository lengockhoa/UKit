/**
 * agentRuntime/planLibrary.js — V4 (phase-2 plan): versioned reference-plan
 * artifacts.
 *
 * Loads the IR documents under `src/core/agentRuntime/plans/<planId>.json`,
 * compiles each through `compilePlan`, and returns an immutable catalog:
 * { planId -> { planId, description, irHash, plan } }. `irHash` is a sha256
 * over the canonical IR bytes — changing a plan bumps its version artifact
 * (the compiled `planVersion` is also content-derived inside compilePlan).
 *
 * Read-only: no writes, no host calls. Compile errors surface as
 * { ok:false, errors } entries — they never throw so a bad draft plan cannot
 * break the caller.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compilePlan } from './planCompiler.js';

const PLANS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'plans');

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

export function loadPlan(planId, { plansDir = PLANS_DIR } = {}) {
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
  const result = compilePlan(ir);
  if (!result.ok) return result;
  const irHash = createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 16);
  return {
    ok: true,
    planId,
    description: typeof ir?.description === 'string' ? ir.description : null,
    irHash,
    plan: result.plan,
  };
}

export function loadPlanLibrary({ plansDir = PLANS_DIR } = {}) {
  const catalog = {};
  for (const planId of listPlanIds({ plansDir })) {
    catalog[planId] = loadPlan(planId, { plansDir });
  }
  return Object.freeze(catalog);
}
