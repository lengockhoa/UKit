// D-04: self-improve `vmShadow` step — one shadow-run per reference plan after
// diagnostics when decisionRuntime.vm stage ≥ 'shadow'; 'off' → skipped with
// zero agent-runtime writes; driver failure → status 'error', never throws.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runSelfImprove } from '../../src/learning/selfImprove.js';
import { listPlanIds } from '../../src/core/agentRuntime/planLibrary.js';

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-selfimprove-vmshadow-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-selfimprove-home-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function writeConfig(value) {
  const dir = path.join(tmpDir, '.ukit', 'storage');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'config.json'), JSON.stringify(value));
}

function vmShadowStep(result) {
  expect(result.status).toBe('ran');
  const step = result.steps.find((s) => s.name === 'vmShadow');
  expect(step).toBeDefined();
  return step;
}

describe('selfImprove vmShadow step', () => {
  it('is skipped with zero agent-runtime writes when decisionRuntime.vm stage is off', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'off' } } });
    let called = 0;
    const result = await runSelfImprove(tmpDir, {
      force: true,
      homeDir,
      runShadowPlan: async () => {
        called += 1;
        return { ok: true, code: 'completed', transitions: [] };
      },
    });
    const step = vmShadowStep(result);
    expect(step.status).toBe('skipped');
    expect(step.reason).toBe('stage_off');
    expect(called).toBe(0);
    await expect(
      fs.stat(path.join(tmpDir, '.ukit', 'storage', 'agent-runtime')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('runs one shadow-run per reference plan and records the results', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'shadow' } } });
    const calls = [];
    const result = await runSelfImprove(tmpDir, {
      force: true,
      homeDir,
      runShadowPlan: async (planId, opts) => {
        calls.push({ planId, opts });
        return {
          ok: true,
          code: 'completed',
          planId,
          transitions: [{ nodeId: 'n1', to: 'done' }],
          wallMs: 7,
          irHash: `hash-${planId}`,
        };
      },
    });
    const step = vmShadowStep(result);
    const expected = listPlanIds();
    expect(step.status).toBe('ok');
    expect(step.ran).toBe(expected.length);
    expect(step.failed).toBe(0);
    expect(step.runs.map((r) => r.planId)).toEqual(expected);
    for (const run of step.runs) {
      expect(run.ok).toBe(true);
      expect(run.code).toBe('completed');
      expect(run.transitions).toBe(1);
      expect(run.wallMs).toBe(7);
      expect(run.irHash).toBe(`hash-${run.planId}`);
    }
    expect(calls.map((c) => c.planId)).toEqual(expected);
    for (const call of calls) {
      expect(call.opts.projectRoot).toBe(path.resolve(tmpDir));
      expect(call.opts.config).toBeTypeOf('object');
    }
  });

  it('reports status error when the driver refuses a plan, without crashing the pass', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'shadow' } } });
    const result = await runSelfImprove(tmpDir, {
      force: true,
      homeDir,
      runShadowPlan: async (planId) => ({
        ok: false,
        code: 'plan_version_mismatch',
        reason: `pin drift on ${planId}`,
      }),
    });
    const step = vmShadowStep(result);
    expect(step.status).toBe('error');
    expect(step.ran).toBe(0);
    expect(step.failed).toBe(listPlanIds().length);
    expect(step.runs.every((r) => r.code === 'plan_version_mismatch')).toBe(true);
    // The pass itself still completed and later steps still ran.
    expect(result.steps.some((s) => s.name === 'tuning')).toBe(true);
  });

  it('reports status error when the driver throws, never propagating', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'shadow' } } });
    const result = await runSelfImprove(tmpDir, {
      force: true,
      homeDir,
      runShadowPlan: async () => {
        throw new Error('engine blew up');
      },
    });
    const step = vmShadowStep(result);
    expect(step.status).toBe('error');
    expect(step.ran).toBe(0);
    expect(step.failed).toBe(listPlanIds().length);
    expect(step.runs.every((r) => r.code === 'driver_threw')).toBe(true);
  });
});
