// TASK-004 (SPEC §5 FR-005): monotonic escalation lite — a risk-evidence
// escalation source merged with the persisted previous route state. Monotonic
// (never de-escalates), idempotent (replay = no-op), per-source flags, stage-off
// drops the field unconditionally. On level 'high' the effective tier cap rises
// to 'smart' and the repeat-count threshold is treated as satisfied (immediate
// one-rung escalation, escalationReason prefixed 'risk-floor:'). Persisted via
// compactRouteSummary so the Stop gate (FR-006) can re-check.
// os.homedir() reads $HOME/$USERPROFILE at call time, so the end-to-end routeTask
// test injects a tmp home via process.env (restored in afterEach) — same pattern
// as routeTaskUserLayer.test.js.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

const SHADOW_CONFIG = { routing: { escalation: { stage: 'shadow' } } };

let workRoot;
let homeDir;
let savedHome;
let savedUserProfile;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-esc-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-esc-home-'));
  savedHome = process.env.HOME;
  savedUserProfile = process.env.USERPROFILE;
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
});

afterEach(async () => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = savedUserProfile;
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function writeProjectFile(relativePath, contents) {
  const absolutePath = path.join(workRoot, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

function highRiskSummary(extra = {}) {
  return {
    line: 'task=non-trivial | risk=high-risk(destructive-action)',
    riskFloor: { floor: 'high-risk', codes: ['schema-change', 'destructive-action'] },
    continuationState: { repeatCount: 0, stuckRisk: null },
    executionContract: { modelTier: 'lite' },
    ...extra,
  };
}

describe('computeRiskEscalation (FR-005)', () => {
  it('risk-floor escalates immediately — one rung, risk-floor: reason', async () => {
    const { computeRiskEscalation, applyEscalationToRouteSummary } = await loadRouteTaskModule();
    const routeSummary = highRiskSummary();

    const riskEscalation = computeRiskEscalation({
      routeSummary,
      previousRouteSummary: null,
      config: SHADOW_CONFIG,
    });
    expect(riskEscalation).toEqual({ level: 'high', sources: ['risk-floor'], stage: 'shadow' });

    routeSummary.riskEscalation = riskEscalation;
    applyEscalationToRouteSummary(routeSummary, { config: SHADOW_CONFIG });
    expect(routeSummary.escalatedTier).toBe('code');
    expect(routeSummary.escalationReason).toMatch(/^risk-floor:/);
  });

  it('level high raises the effective cap to smart', async () => {
    const { computeRiskEscalation, applyEscalationToRouteSummary } = await loadRouteTaskModule();
    const config = {
      routing: { escalation: { stage: 'shadow' } },
      orchestration: { escalation: { cap: 'code' } },
    };
    const routeSummary = highRiskSummary({
      executionContract: { modelTier: 'code' },
    });

    routeSummary.riskEscalation = computeRiskEscalation({
      routeSummary,
      previousRouteSummary: null,
      config,
    });
    applyEscalationToRouteSummary(routeSummary, { config });
    expect(routeSummary.escalatedTier).toBe('smart');
  });

  it('stuck-risk fires from the advanced continuationState', async () => {
    const { computeRiskEscalation } = await loadRouteTaskModule();
    const riskEscalation = computeRiskEscalation({
      routeSummary: {
        riskFloor: { floor: 'none', codes: [] },
        continuationState: { repeatCount: 3, stuckRisk: 'high' },
      },
      previousRouteSummary: null,
      config: SHADOW_CONFIG,
    });
    expect(riskEscalation).toEqual({ level: 'high', sources: ['stuck-risk'], stage: 'shadow' });
  });

  it('never de-escalates — previous high survives empty current signals', async () => {
    const { computeRiskEscalation } = await loadRouteTaskModule();
    const riskEscalation = computeRiskEscalation({
      routeSummary: {
        riskFloor: { floor: 'none', codes: [] },
        continuationState: { repeatCount: 0, stuckRisk: null },
      },
      previousRouteSummary: { riskEscalation: { level: 'high', sources: ['risk-floor'] } },
      config: SHADOW_CONFIG,
    });
    expect(riskEscalation).toEqual({ level: 'high', sources: ['risk-floor'], stage: 'shadow' });
  });

  it('replay is a no-op — identical inputs yield an identical result', async () => {
    const { computeRiskEscalation } = await loadRouteTaskModule();
    const input = {
      routeSummary: highRiskSummary(),
      previousRouteSummary: { riskEscalation: { level: 'high', sources: ['risk-floor'] } },
      config: SHADOW_CONFIG,
    };
    const first = computeRiskEscalation(input);
    const second = computeRiskEscalation(input);
    expect(second).toEqual(first);
    expect(second).toEqual({ level: 'high', sources: ['risk-floor'], stage: 'shadow' });
  });

  it('stage off → null unconditionally, even with a persisted previous riskEscalation', async () => {
    const { computeRiskEscalation } = await loadRouteTaskModule();
    const offConfig = { routing: { escalation: { stage: 'off' } } };
    expect(computeRiskEscalation({
      routeSummary: highRiskSummary(),
      previousRouteSummary: null,
      config: offConfig,
    })).toBeNull();
    expect(computeRiskEscalation({
      routeSummary: highRiskSummary(),
      previousRouteSummary: { riskEscalation: { level: 'high', sources: ['risk-floor'] } },
      config: offConfig,
    })).toBeNull();
    // Absent/malformed stage resolves off too.
    expect(computeRiskEscalation({
      routeSummary: highRiskSummary(),
      previousRouteSummary: null,
      config: null,
    })).toBeNull();
  });

  it('per-source flag disables that source', async () => {
    const { computeRiskEscalation } = await loadRouteTaskModule();
    const riskEscalation = computeRiskEscalation({
      routeSummary: highRiskSummary(),
      previousRouteSummary: null,
      config: {
        routing: {
          escalation: { stage: 'shadow', sources: { 'risk-floor': false } },
        },
      },
    });
    expect(riskEscalation).toEqual({ level: 'none', sources: [], stage: 'shadow' });
  });

  it('stamps the resolved stage on every non-off result (canary/default)', async () => {
    const { computeRiskEscalation } = await loadRouteTaskModule();
    for (const stage of ['canary', 'default']) {
      const riskEscalation = computeRiskEscalation({
        routeSummary: highRiskSummary(),
        previousRouteSummary: null,
        config: { routing: { escalation: { stage } } },
      });
      expect(riskEscalation).toEqual({ level: 'high', sources: ['risk-floor'], stage });
    }
  });
});

describe('compactRouteSummary (FR-005 persistence)', () => {
  it('riskEscalation survives compaction for the Stop-gate re-check', async () => {
    const { compactRouteSummary } = await loadRouteTaskModule();
    const compacted = compactRouteSummary({
      line: 'task=non-trivial | escalate=high(risk-floor)',
      riskEscalation: { level: 'high', sources: ['risk-floor'] },
      executionContract: { modelTier: 'code' },
    });
    expect(compacted.riskEscalation).toEqual({ level: 'high', sources: ['risk-floor'] });
  });

  it('riskEscalation.stage survives compaction for the Stop-gate re-check', async () => {
    const { compactRouteSummary } = await loadRouteTaskModule();
    const compacted = compactRouteSummary({
      line: 'task=non-trivial | escalate=high(risk-floor)',
      riskEscalation: { level: 'high', sources: ['risk-floor'], stage: 'shadow' },
      executionContract: { modelTier: 'code' },
    });
    expect(compacted.riskEscalation).toEqual({ level: 'high', sources: ['risk-floor'], stage: 'shadow' });
  });
});

describe('routeTask — escalate= segment (FR-005)', () => {
  it('emits escalate=high(risk-floor) on the route line for a high-risk route', async () => {
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: { escalation: { stage: 'shadow' } } }),
    );
    await writeProjectFile('migrations/0042.sql', 'ALTER TABLE sessions ADD COLUMN seen_at timestamptz;\n');
    const { routeTask } = await loadRouteTaskModule();

    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042.sql',
        adapter: 'claude',
        commandNamespace: '.claude',
      },
      { deadlineMs: 20_000 },
    );

    expect(result.routeSummary.riskEscalation).toEqual({ level: 'high', sources: ['risk-floor'], stage: 'shadow' });
    expect(result.routeSummary.line).toContain('escalate=high(risk-floor)');
    // Advisory surface is not enforcement: shadow still emits the tier escalation lane.
    expect(result.routeSummary.escalatedTier).toBeTruthy();
    expect(result.routeSummary.tierLane?.tier).toBe(result.routeSummary.escalatedTier);
  });

  it('decisionPlane stage=off leaves the route byte-identical (TASK-005 FR-008)', async () => {
    // The M07 shadow hook must not perturb the route when the plane is off:
    // same summary shape, no decisionPlane field, no decisions.tsv receipt.
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({
        routing: { escalation: { stage: 'shadow' } },
        decisionPlane: { enabled: true, stage: 'off' },
      }),
    );
    await writeProjectFile('migrations/0042.sql', 'ALTER TABLE sessions ADD COLUMN seen_at timestamptz;\n');
    const { routeTask } = await loadRouteTaskModule();

    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042.sql',
        adapter: 'claude',
        commandNamespace: '.claude',
      },
      { deadlineMs: 20_000 },
    );

    expect(result.routeSummary.decisionPlane).toBeUndefined();
    expect(result.routeSummary.riskEscalation).toEqual({ level: 'high', sources: ['risk-floor'], stage: 'shadow' });
    await expect(
      fs.stat(path.join(workRoot, '.ukit', 'storage', 'decisions.tsv')),
    ).rejects.toThrow();
  });
});
