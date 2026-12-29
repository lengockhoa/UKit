// A retryable RUN node in the live VM lane: the retry's outcome must reach the plan.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runLivePlan, readEvidence } from '../../../src/core/agentRuntime/shadowRun.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';

const config = buildDefaultRuntimeConfig({ decisionRuntime: { vm: { stage: 'canary' } } });

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-live-retry-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function runRetryPlan(launch) {
  await fs.writeFile(path.join(tmpDir, 'fixture-retry.json'), JSON.stringify({
    planId: 'fixture-retry',
    nodes: [
      {
        id: 'step', op: 'RUN', deps: [], timeoutMs: 20000,
        retry: { sideEffectClass: 'read_only', maxAttempts: 2 },
        selector: { eventType: 'operation.completed' },
        spec: { cmd: 'step', ...launch, sideEffects: ['read_only'], writes: [], allowedPaths: [] },
      },
      { id: 'done', op: 'COMPLETE', deps: ['step'] },
    ],
  }));
  return runLivePlan('fixture-retry', {
    projectRoot: tmpDir,
    engineDir: path.join(tmpDir, 'engine'),
    plansDir: tmpDir,
    config,
  });
}

describe('runLivePlan retry', () => {
  it('completes when the second attempt succeeds', async () => {
    const script = path.join(tmpDir, 'flaky.cjs');
    await fs.writeFile(script, "const fs=require('fs');const m=process.argv[2];"
      + "if(!fs.existsSync(m)){fs.writeFileSync(m,'');process.exit(1)}");

    const res = await runRetryPlan({ argv: [process.execPath, script, path.join(tmpDir, 'marker')] });

    expect(res.status).toBe('completed');
    expect(res.nodeStates.step).toEqual({ state: 'completed', attempt: 2 });
  });

  it('fails, with forbidden evidence, when no attempt can launch', async () => {
    const res = await runRetryPlan({});

    expect(res.status).toBe('failed');
    expect(res.nodeStates.step).toEqual({ state: 'failed', attempt: 2 });
    const ev = await readEvidence(tmpDir, { key: 'vm' });
    expect(ev.runs[0]).toMatchObject({ status: 'failed', forbidden: true });
  });
});
