// D-04: self-improve `vmShadow` step — one shadow-run per reference plan after
// diagnostics when decisionRuntime.vm stage ≥ 'shadow'; 'off' → skipped with
// zero agent-runtime writes; driver failure → status 'error', never throws.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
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
  // maxRetries absorbs transient ENOTEMPTY when async stamp/shadow writes land
  // between rm's unlink and rmdir passes under parallel load.
  await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  await fs.rm(homeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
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

describe('selfImprove tuning gate + stamp (TASK-C91-009)', () => {
  const STAMP_REL_PATH = path.join('.ukit', 'storage', 'learning', 'self-improve.json');

  async function writeUserConfig(value) {
    const dir = path.join(homeDir, '.ukit', 'storage');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'config.json'), JSON.stringify(value));
  }

  function tuningStep(result) {
    expect(result.status).toBe('ran');
    const step = result.steps.find((s) => s.name === 'tuning');
    expect(step).toBeDefined();
    return step;
  }

  // W3-F3: resolveApplyMode used to see only the project layer, so a
  // user-level opt-out was silently ignored. `decisionRuntime.vm.stage:'off'`
  // skips the vmShadow step (shipped default is 'shadow' — a real run per
  // plan); these tests exercise the tuning step, not the shadow lane.
  it('lets a user-level manual opt-out win over project auto config', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'off' } }, learning: { tuning: { applyMode: 'auto' } } });
    await writeUserConfig({ learning: { tuning: { applyMode: 'manual' } } });
    expect(
      tuningStep(await runSelfImprove(tmpDir, { force: true, homeDir })).mode,
    ).toBe('manual');
  });

  it('lets a user-level off opt-out win over project auto config', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'off' } }, learning: { tuning: { applyMode: 'auto' } } });
    await writeUserConfig({ learning: { tuning: { applyMode: 'off' } } });
    expect(
      tuningStep(await runSelfImprove(tmpDir, { force: true, homeDir })).mode,
    ).toBe('off');
  });

  // W3-F5: a stamp dated in the future (clock skew / hand-edit) froze the lane
  // forever — `now - lastRunAt` stays negative, always < minIntervalMs.
  it('does not freeze on a future lastRunAt stamp', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'off' } } });
    const stampPath = path.join(tmpDir, STAMP_REL_PATH);
    await fs.mkdir(path.dirname(stampPath), { recursive: true });
    await fs.writeFile(stampPath, JSON.stringify({
      lastRunAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }));
    const result = await runSelfImprove(tmpDir, { homeDir });
    expect(result.status).toBe('ran');
  });

  // W3-F7: the swallowed writeJsonAtomic failure hid that the stamp never
  // updated, so every trigger re-ran the full pass.
  it('surfaces a stamp write failure as a failed step', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'off' } } });
    const realWrite = fs.writeFile;
    const spy = vi.spyOn(fs, 'writeFile').mockImplementation(async (target, data, opts) => {
      if (String(target).includes('self-improve.json.tmp-')) {
        const error = new Error('ENOSPC: no space left on device');
        error.code = 'ENOSPC';
        throw error;
      }
      return realWrite(target, data, opts);
    });
    try {
      const result = await runSelfImprove(tmpDir, { force: true, homeDir });
      expect(result.status).toBe('ran');
      const stamp = result.steps.find((s) => s.name === 'stamp');
      expect(stamp).toBeDefined();
      expect(stamp.status).toBe('failed');
      expect(stamp.reason).toContain('ENOSPC');
    } finally {
      spy.mockRestore();
    }
  });

  // C90-15: pid-only tmp names collide when the pass runs twice in a process.
  // Two full passes are inherent to this check — keep a higher timeout.
  it('uses per-call entropy in the stamp tmp name', async () => {
    await writeConfig({ decisionRuntime: { vm: { stage: 'off' } } });
    const tmpNames = new Set();
    const realWrite = fs.writeFile;
    const spy = vi.spyOn(fs, 'writeFile').mockImplementation(async (target, data, opts) => {
      const name = String(target);
      if (name.includes('self-improve.json.tmp-')) tmpNames.add(name);
      return realWrite(target, data, opts);
    });
    try {
      await runSelfImprove(tmpDir, { force: true, homeDir });
      await runSelfImprove(tmpDir, { force: true, homeDir });
    } finally {
      spy.mockRestore();
    }
    expect(tmpNames.size).toBe(2);
  }, 20000);
});
