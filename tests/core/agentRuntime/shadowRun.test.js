// shadowRun.test.js — agent-VM driver D-02/D-03: deterministic shadow
// replay through a real VmEngine, stage gate (G-D1), evidence store.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  runShadowPlan,
  runLivePlan,
  appendEvidence,
  readEvidence,
  evidenceFilePath,
  buildReplayComparison,
  recordReplayComparison,
} from '../../../src/core/agentRuntime/shadowRun.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { promote } from '../../../src/core/agentRuntime/promotion.js';

const AGENT_RUNTIME_REL = path.join('.ukit', 'storage', 'agent-runtime');

const CONFIG_ON = buildDefaultRuntimeConfig({
  decisionRuntime: { vm: { stage: 'shadow' } },
});
const CONFIG_OFF = buildDefaultRuntimeConfig({
  decisionRuntime: { vm: { stage: 'off' } },
});
const CONFIG_CANARY = buildDefaultRuntimeConfig({
  decisionRuntime: { vm: { stage: 'canary' } },
});

// Minimal v1 IR with a BRANCH: a -> gate -[go]-> b -> d; c cancels.
const FIXTURE_PLAN = {
  planId: 'fixture-branch',
  nodes: [
    {
      id: 'a', op: 'RUN', deps: [], timeoutMs: 1000,
      retry: { sideEffectClass: 'read_only', maxAttempts: 1 },
      selector: { eventType: 'operation.completed' },
      spec: { cmd: 'step a', sideEffects: ['read_only'], writes: [], allowedPaths: [] },
    },
    {
      id: 'gate', op: 'BRANCH', deps: ['a'],
      selector: { eventType: 'branch.selected', field: 'verdict' },
      branches: { go: 'b', stop: 'c' },
    },
    {
      id: 'b', op: 'RUN', deps: ['gate'], timeoutMs: 1000,
      retry: { sideEffectClass: 'read_only', maxAttempts: 1 },
      selector: { eventType: 'operation.completed' },
      spec: { cmd: 'step b', sideEffects: ['read_only'], writes: [], allowedPaths: [] },
    },
    { id: 'c', op: 'COMPLETE', deps: ['gate'] },
    { id: 'd', op: 'COMPLETE', deps: ['b'] },
  ],
};

// Live-launchable fixture: the RUN node carries a real `spec.command`
// (supervisor contract) rather than descriptive `spec.cmd` prose.
const LIVE_PLAN = {
  planId: 'fixture-live',
  nodes: [
    {
      id: 'step', op: 'RUN', deps: [], timeoutMs: 5000,
      retry: { sideEffectClass: 'read_only', maxAttempts: 1 },
      selector: { eventType: 'operation.completed' },
      spec: { cmd: 'exit cleanly', command: 'exit 0', sideEffects: ['read_only'], writes: [], allowedPaths: [] },
    },
    { id: 'done', op: 'COMPLETE', deps: ['step'] },
  ],
};

// Descriptive-only spec (shipped reference-plan shape): `cmd` prose with no
// `command`/`argv` — the live launcher must refuse the launch honestly.
const DESCRIPTIVE_PLAN = {
  planId: 'fixture-descriptive',
  nodes: [
    {
      id: 'step', op: 'RUN', deps: [], timeoutMs: 1000,
      retry: { sideEffectClass: 'read_only', maxAttempts: 1 },
      selector: { eventType: 'operation.completed' },
      spec: { cmd: 'descriptive prose step', sideEffects: ['read_only'], writes: [], allowedPaths: [] },
    },
    { id: 'done', op: 'COMPLETE', deps: ['step'] },
  ],
};

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-shadowrun-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeFixturePlans() {
  const plansDir = path.join(tmpDir, 'fixture-plans');
  await fs.mkdir(plansDir, { recursive: true });
  await fs.writeFile(
    path.join(plansDir, 'fixture-branch.json'),
    JSON.stringify(FIXTURE_PLAN),
  );
  await fs.writeFile(
    path.join(plansDir, 'fixture-live.json'),
    JSON.stringify(LIVE_PLAN),
  );
  await fs.writeFile(
    path.join(plansDir, 'fixture-descriptive.json'),
    JSON.stringify(DESCRIPTIVE_PLAN),
  );
  return plansDir;
}

describe('runShadowPlan stage gate (G-D1)', () => {
  it('refuses stage_off with zero filesystem writes', async () => {
    const res = await runShadowPlan('bugfix-loop', {
      projectRoot: tmpDir,
      config: CONFIG_OFF,
    });

    expect(res.ok).toBe(false);
    expect(res.code).toBe('stage_off');
    await expect(
      fs.stat(path.join(tmpDir, AGENT_RUNTIME_REL)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    // Nothing at all may land under the project root.
    expect(await fs.readdir(tmpDir)).toEqual([]);
  });
});

describe('runShadowPlan happy path', () => {
  it('replays a RUN->BRANCH fixture deterministically (first declared choice)', async () => {
    const plansDir = await writeFixturePlans();
    const engineDir = path.join(tmpDir, 'engine');

    const res = await runShadowPlan('fixture-branch', {
      projectRoot: tmpDir,
      engineDir,
      plansDir,
      config: CONFIG_ON,
      evidence: false,
    });

    expect(res.ok).toBe(true);
    expect(res.planId).toBe('fixture-branch');
    expect(res.status).toBe('cancelled'); // untaken branch cancels 'c'
    expect(res.irHash).toMatch(/^[0-9a-f]{16}$/);
    expect(res.planVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(typeof res.wallMs).toBe('number');

    const branch = res.transitions.find((t) => t.node === 'gate');
    expect(branch).toMatchObject({ to: 'completed', branch: 'go' });
    expect(res.nodeStates.a.state).toBe('completed');
    expect(res.nodeStates.b.state).toBe('completed');
    expect(res.nodeStates.c.state).toBe('cancelled');
    expect(res.nodeStates.d.state).toBe('completed');

    // Engine artifacts land only inside the engine dir.
    await expect(fs.stat(path.join(engineDir, 'events'))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(engineDir, 'continuations.jsonl'))).resolves.toBeTruthy();
  });

  it('runs the shipped bugfix-loop plan to completed', async () => {
    const engineDir = path.join(tmpDir, 'engine');
    const res = await runShadowPlan('bugfix-loop', {
      projectRoot: tmpDir,
      engineDir,
      config: CONFIG_ON,
      evidence: false,
    });

    expect(res.ok).toBe(true);
    expect(res.code).toBe('completed');
    expect(res.transitions.map((t) => t.node)).toEqual(
      ['reproduce', 'locate-cause', 'patch', 'verify'],
    );
    for (const n of Object.values(res.nodeStates)) {
      expect(n.state).toBe('completed');
    }
  });

  it('appends one evidence record per run to vm.jsonl', async () => {
    const res = await runShadowPlan('bugfix-loop', {
      projectRoot: tmpDir,
      config: CONFIG_ON,
    });
    expect(res.ok).toBe(true);

    const file = evidenceFilePath(tmpDir, 'vm');
    const raw = await fs.readFile(file, 'utf8');
    const rows = raw.trim().split('\n').map((l) => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      planId: 'bugfix-loop',
      irHash: res.irHash,
      status: 'completed',
      forbidden: false,
    });
    expect(rows[0].transitions).toBe(res.transitions.length);
    // Unmeasured metrics stay null — a shadow run can never self-promote.
    expect(rows[0].qualityDelta).toBeNull();
    expect(rows[0].wallP95Ratio).toBeNull();
    expect(rows[0].costRatio).toBeNull();
  });

  it('a cancelled-branch run is terminal but not forbidden', async () => {
    const plansDir = await writeFixturePlans();
    const res = await runShadowPlan('fixture-branch', {
      projectRoot: tmpDir,
      plansDir,
      config: CONFIG_ON,
    });
    expect(res.ok).toBe(true);
    const ev = await readEvidence(tmpDir, { key: 'vm' });
    expect(ev.ok).toBe(true);
    expect(ev.runs[0].forbidden).toBe(false);
  });

  it('refuses an unknown planId with plan_not_found', async () => {
    const res = await runShadowPlan('nope', {
      projectRoot: tmpDir,
      config: CONFIG_ON,
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('plan_not_found');
    // Plan resolution happens before the engine dir is touched.
    await expect(
      fs.stat(path.join(tmpDir, AGENT_RUNTIME_REL)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('evidence store (D-03)', () => {
  it('round-trips appended records and drops malformed lines', async () => {
    const file = evidenceFilePath(tmpDir, 'vm');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, 'not-json\n{"a":1}\n');

    const appended = await appendEvidence(tmpDir, { planId: 'x', qualityDelta: null });
    expect(appended.ok).toBe(true);

    const res = await readEvidence(tmpDir, { key: 'vm' });
    expect(res.ok).toBe(true);
    expect(res.runs).toHaveLength(2);
    expect(res.dropped).toBe(1);
    expect(res.runs[1].planId).toBe('x');
  });

  it('returns zero runs when the file is absent', async () => {
    const res = await readEvidence(tmpDir, { key: 'vm' });
    expect(res).toMatchObject({ ok: true, runs: [], dropped: 0 });
  });

  it('rotates to a single .1 generation past the byte bound', async () => {
    const file = evidenceFilePath(tmpDir, 'vm');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, `${'x'.repeat(256 * 1024)}\n`);

    const res = await appendEvidence(tmpDir, { planId: 'rot' });
    expect(res.ok).toBe(true);

    const fresh = await readEvidence(tmpDir, { key: 'vm' });
    expect(fresh.runs).toHaveLength(1);
    expect(fresh.runs[0].planId).toBe('rot');
    await expect(fs.stat(`${file}.1`)).resolves.toBeTruthy();
  });

  it('feeds promote() verbatim: shadow metrics stay null so runs never self-promote', async () => {
    for (let i = 0; i < 9; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const r = await runShadowPlan('bugfix-loop', { projectRoot: tmpDir, config: CONFIG_ON });
      expect(r.ok).toBe(true);
    }
    const ev = await readEvidence(tmpDir, { key: 'vm' });
    expect(ev.runs).toHaveLength(9);

    const verdict = promote(CONFIG_ON, { key: 'vm', runs: ev.runs });
    expect(verdict.promoted).toBe(false);
    expect(verdict.reason).toContain('quality');
  });
});

describe('runLivePlan stage gate (BL-031)', () => {
  it('refuses stage_off with zero filesystem writes', async () => {
    const res = await runLivePlan('fixture-live', {
      projectRoot: tmpDir,
      config: CONFIG_OFF,
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('stage_off');
    expect(await fs.readdir(tmpDir)).toEqual([]);
  });

  it('refuses the shadow stage — live execution requires canary/default', async () => {
    const plansDir = await writeFixturePlans();
    const res = await runLivePlan('fixture-live', {
      projectRoot: tmpDir,
      plansDir,
      config: CONFIG_ON,
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('live_stage_required');
    await expect(
      fs.stat(path.join(tmpDir, AGENT_RUNTIME_REL)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('runLivePlan execution (BL-031)', () => {
  it('launches a spec.command RUN node through the real supervisor and completes', async () => {
    const plansDir = await writeFixturePlans();
    const engineDir = path.join(tmpDir, 'engine-live');

    const res = await runLivePlan('fixture-live', {
      projectRoot: tmpDir,
      engineDir,
      plansDir,
      config: CONFIG_CANARY,
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe('completed');
    expect(res.nodeStates.step.state).toBe('completed');
    expect(res.nodeStates.done.state).toBe('completed');
    // real path: engine journal + a supervisor dir with its own journal
    await expect(fs.stat(path.join(engineDir, 'events'))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(engineDir, 'supervisor', 'events'))).resolves.toBeTruthy();

    const ev = await readEvidence(tmpDir, { key: 'vm' });
    expect(ev.runs).toHaveLength(1);
    expect(ev.runs[0]).toMatchObject({
      planId: 'fixture-live',
      status: 'completed',
      lane: 'live',
      forbidden: false,
    });
  });

  it('a failing child resolves the node failed and the run records forbidden evidence', async () => {
    const plansDir = path.join(tmpDir, 'fixture-plans');
    await fs.mkdir(plansDir, { recursive: true });
    const failing = {
      planId: 'fixture-fail',
      nodes: [
        {
          id: 'step', op: 'RUN', deps: [], timeoutMs: 5000,
          retry: { sideEffectClass: 'read_only', maxAttempts: 1 },
          selector: { eventType: 'operation.completed' },
          spec: { cmd: 'exit 3', command: 'exit 3', sideEffects: ['read_only'], writes: [], allowedPaths: [] },
        },
        { id: 'done', op: 'COMPLETE', deps: ['step'] },
      ],
    };
    await fs.writeFile(path.join(plansDir, 'fixture-fail.json'), JSON.stringify(failing));

    const res = await runLivePlan('fixture-fail', {
      projectRoot: tmpDir,
      engineDir: path.join(tmpDir, 'engine-fail'),
      plansDir,
      config: CONFIG_CANARY,
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe('failed');
    const ev = await readEvidence(tmpDir, { key: 'vm' });
    expect(ev.runs[0]).toMatchObject({ status: 'failed', forbidden: true, lane: 'live' });
  });

  it('a descriptive-only spec refuses the launch — node fails, never shelled out', async () => {
    const plansDir = await writeFixturePlans();
    const res = await runLivePlan('fixture-descriptive', {
      projectRoot: tmpDir,
      engineDir: path.join(tmpDir, 'engine-desc'),
      plansDir,
      config: CONFIG_CANARY,
      evidence: false,
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe('failed');
    expect(res.nodeStates.step.state).toBe('failed');
  });
});

describe('replay comparison (BL-031 verdict)', () => {
  it('promotes only when the VM catches a defect the doc pipeline missed', () => {
    const caught = buildReplayComparison([
      { planId: 'a', vmVerdict: 'failed', docVerdict: 'completed' },
      { planId: 'b', vmVerdict: 'completed', docVerdict: 'completed' },
      { planId: 'c', vmVerdict: 'completed', docVerdict: 'completed' },
    ]);
    expect(caught.verdict).toBe('promote');
    expect(caught.reason).toBe('defects_caught:1');
    expect(caught.defectsCaught).toBe(1);

    const docBetter = buildReplayComparison([
      { planId: 'a', vmVerdict: 'completed', docVerdict: 'failed' },
    ]);
    expect(docBetter.verdict).toBe('no-promote');
    expect(docBetter.reason).toBe('verdicts_diverged:1:doc_better');
  });

  it('promotes on a >=25% cycle-time cut at equal verdicts; insufficient data stays no-promote', () => {
    const cut = buildReplayComparison([
      { planId: 'a', vmVerdict: 'ok', docVerdict: 'ok', vmWallMs: 70, docWallMs: 100 },
      { planId: 'b', vmVerdict: 'ok', docVerdict: 'ok', vmWallMs: 72, docWallMs: 100 },
    ]);
    expect(cut.verdict).toBe('promote');
    expect(cut.reason).toBe('cycle_time_cut:0.29>=0.25');

    const thin = buildReplayComparison([
      { planId: 'a', vmVerdict: 'ok', docVerdict: 'ok', vmWallMs: 50 },
      { planId: 'b', vmVerdict: 'ok', docVerdict: 'ok' },
    ]);
    expect(thin.verdict).toBe('no-promote');
    expect(thin.reason).toBe('insufficient_data:cycle_time');

    const equal = buildReplayComparison([
      { planId: 'a', vmVerdict: 'ok', docVerdict: 'ok', vmWallMs: 90, docWallMs: 100 },
    ]);
    expect(equal.verdict).toBe('no-promote');
    expect(equal.reason).toBe('bar_not_met');
  });

  it('records the comparison artifact into the evidence store', async () => {
    const res = await recordReplayComparison(tmpDir, [
      { planId: 'a', vmVerdict: 'ok', docVerdict: 'ok' },
      { planId: 'b', vmVerdict: 'ok', docVerdict: 'ok' },
      { planId: 'c', vmVerdict: 'ok', docVerdict: 'ok' },
    ]);
    expect(res.ok).toBe(true);
    expect(res.record.kind).toBe('replay-comparison');
    expect(res.record.rows).toHaveLength(3);

    const ev = await readEvidence(tmpDir, { key: 'vm' });
    const row = ev.runs.find((r) => r.kind === 'replay-comparison');
    expect(row).toBeTruthy();
    expect(row.bar.minDefectsCaught).toBe(1);
    expect(row.bar.minCycleTimeCutRatio).toBe(0.25);
  });
});
