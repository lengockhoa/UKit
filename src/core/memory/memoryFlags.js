// memoryFlags — unified memoryV2 rollout control (SPEC §5 FR-002/FR-004).
//
// Four planes (eligibility/writer/index/decision) share the generic
// resolveConfigStage machinery: off → shadow → canary → default. Flags only
// ever REDUCE capability — malformed/missing resolves 'off', killSwitch is
// absolute, and 'canary' without an opted-in projectId resolves 'off'.
// The `decision` plane is reserved for the memoryV2 candidate-classification
// lane (registry key `learn.candidate-class.v1`, family 'learn'). Note the
// decision-plane stage namespace is separate: promotion gates that key via
// `decisionPlane.families.learn.stage`, NOT `memoryV2.decision.stage` — this
// flag only guards the memoryV2 lane itself. Zero consumers today — do not
// remove; user configs may pin its stage key.
//
// Shadow receipts are the only telemetry: bounded JSONL of counts/codes/
// latency bands — never record text, prompt bodies, or secrets.

import fs from 'node:fs/promises';
import path from 'node:path';

import { withFileLock } from '../fileOps.js';
import { resolveConfigStage } from '../runtimeConfig.js';

export const MEMORY_PLANES = Object.freeze(['eligibility', 'writer', 'index', 'decision']);

const RECEIPT_MAX_BYTES = 64 * 1024;
const RECEIPT_KEEP_LINES = 200;
const RECEIPT_FIELDS = ['plane', 'stage', 'outcome', 'code', 'latencyBand'];

/**
 * resolveMemoryStage(config, plane, { projectId } = {})
 *   → 'off'|'shadow'|'canary'|'default'
 * Pure, no I/O. Resolution order: killSwitch → 'off'; malformed/missing →
 * 'off'; 'canary' + projectId not in canaryProjects → 'off'.
 */
export function resolveMemoryStage(config, plane, { projectId } = {}) {
  const memoryV2 = config?.memoryV2;
  if (memoryV2 === null || typeof memoryV2 !== 'object' || Array.isArray(memoryV2)) {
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

/** Latency band for receipt telemetry — bands only, never raw timings. */
export function latencyBandForMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'over';
  if (ms < 50) return 'p50';
  if (ms < 200) return 'p95';
  if (ms < 1000) return 'p99';
  return 'over';
}

/**
 * appendRolloutReceipt(root, receipt) → Promise<void>
 * Bounded JSONL at .ukit/storage/memory/rollout-receipts.jsonl; rotates to
 * the last 200 lines once the file exceeds 64KB. Only the whitelisted fields
 * are written — content fields are stripped, never persisted. All failures
 * are swallowed: telemetry must never break the operation it measures.
 */
export async function appendRolloutReceipt(root, receipt = {}) {
  try {
    const line = { ts: Date.now() };
    for (const field of RECEIPT_FIELDS) {
      if (receipt[field] !== undefined) line[field] = receipt[field];
    }
    const dir = path.join(root, '.ukit', 'storage', 'memory');
    const file = path.join(dir, 'rollout-receipts.jsonl');
    await fs.mkdir(dir, { recursive: true });
    // C79-13: append→stat→rotate is one read-modify-write mutation. Unlocked,
    // a concurrent writer's truncating rewrite silently ate sibling appends
    // and a mid-rotation death left a torn JSONL. withFileLock serializes the
    // whole mutation across processes and async flows; an expired wait drops
    // THIS receipt whole (journaled) — never a torn file.
    await withFileLock(file, async () => {
      await fs.appendFile(file, `${JSON.stringify(line)}\n`, 'utf8');
      const stat = await fs.stat(file);
      if (stat.size > RECEIPT_MAX_BYTES) {
        const lines = (await fs.readFile(file, 'utf8')).split('\n').filter(Boolean);
        await fs.writeFile(file, `${lines.slice(-RECEIPT_KEEP_LINES).join('\n')}\n`, 'utf8');
      }
    });
  } catch {
    // EACCES / ENOSPC / vanished dir — swallowed by contract.
  }
}
