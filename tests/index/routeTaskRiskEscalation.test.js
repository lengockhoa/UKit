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

  it('stuck-risk (failure evidence) raises the effective cap to smart', async () => {
    const { computeRiskEscalation, applyEscalationToRouteSummary } = await loadRouteTaskModule();
    const config = {
      routing: { escalation: { stage: 'shadow' } },
      orchestration: { escalation: { cap: 'code' } },
    };
    const routeSummary = highRiskSummary({
      executionContract: { modelTier: 'code' },
      continuationState: { repeatCount: 0, stuckRisk: 'high' },
    });

    routeSummary.riskEscalation = computeRiskEscalation({
      routeSummary,
      previousRouteSummary: null,
      config,
    });
    expect(routeSummary.riskEscalation.sources).toContain('stuck-risk');
    applyEscalationToRouteSummary(routeSummary, { config });
    expect(routeSummary.escalatedTier).toBe('smart');
    expect(routeSummary.escalationReason).toMatch(/^stuck-risk:/);
  });

  it('risk-floor alone never promotes a code route to smart (risk is rigor, not tier)', async () => {
    const { computeRiskEscalation, applyEscalationToRouteSummary } = await loadRouteTaskModule();
    const routeSummary = highRiskSummary({ executionContract: { modelTier: 'code' } });
    routeSummary.riskEscalation = computeRiskEscalation({ routeSummary, previousRouteSummary: null, config: SHADOW_CONFIG });
    applyEscalationToRouteSummary(routeSummary, { config: SHADOW_CONFIG });
    expect(routeSummary.riskEscalation.level).toBe('high');
    expect(routeSummary.escalatedTier).toBeUndefined();
    expect(routeSummary.tierLane?.tier).toBe('code');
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
    // Risk raises verification rigor, never the model tier above the executor: no smart relabel.
    expect(result.routeSummary.escalatedTier).not.toBe('smart');
    expect(result.routeSummary.tierLane?.tier).not.toBe('smart');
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

// ─── C85 TASK-C85-018 (BL-018): fix-loop escalation — fingerprint join ──────
// Same-symptom detection joins on routeFingerprint/requestKey via
// historySignals.fixLoopCount — never session-wide counters. At
// debugLoopThreshold (default 2) the route deepens: escalatedLane +
// escalateReason + escalatedVerificationDepth; different fingerprints never
// trip; threshold-1 stays clean; canonical↔mirror identical.

const FIX_LOOP_CONFIG = {
  routing: { escalation: { stage: 'default' } },
  decisionPlane: { enabled: true, stage: 'off' },
};

function loopSummaryFor(count = 2, executionMode = 'local-fix') {
  return {
    executionMode,
    historySignals: {
      priorAttemptCount: count,
      fixLoopCount: count,
      sameSymptomReask: count > 0,
      correctionEvents: 0,
      degraded: false,
    },
  };
}

describe('BL-018 fix-loop escalation (TASK-C85-018)', () => {
  it('case 1: two same-fingerprint failures → escalate fires + deeper-lane record', async () => {
    const { applyFixLoopEscalation } = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    const routeSummary = loopSummaryFor(2, 'local-fix');
    const receipts = [];
    const result = await applyFixLoopEscalation({
      routeSummary,
      config: FIX_LOOP_CONFIG,
      appendReceipt: (receipt) => receipts.push(receipt),
    });
    expect(result.action).toBe('escalate');
    expect(routeSummary.escalatedLane).toBe('find-cause');
    expect(routeSummary.escalateReason).toContain('fixLoopCount=2');
    expect(routeSummary.escalateReason).toContain('fingerprint-joined');
    expect(receipts[0].decisionKeys).toContain('lane.deepening.v1');
    expect(receipts[0].decisionKeys).toContain('verification.depth.v1');
  });

  it('case 3: attempts on different fingerprints never trip — join is per-fingerprint only', async () => {
    const { applyFixLoopEscalation, isFixLoopEscalationDue } = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    // Session-wide failure noise (priorAttemptCount/correctionEvents high)
    // with fixLoopCount 0 for THIS routeFingerprint → no escalation.
    const routeSummary = {
      executionMode: 'local-fix',
      historySignals: {
        priorAttemptCount: 12,
        fixLoopCount: 0,
        sameSymptomReask: false,
        correctionEvents: 7,
        degraded: false,
      },
    };
    expect(isFixLoopEscalationDue({
      historySignals: routeSummary.historySignals,
      config: FIX_LOOP_CONFIG,
    })).toBe(false);
    const result = await applyFixLoopEscalation({ routeSummary, config: FIX_LOOP_CONFIG });
    expect(result.action).toBe('clear');
    expect(routeSummary.escalatedLane).toBeUndefined();
  });

  it('case 5: threshold boundary — count 1 clean, count ≥ 2 escalates', async () => {
    const { applyFixLoopEscalation, isFixLoopEscalationDue } = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    for (const [count, escalates] of [[1, false], [2, true], [4, true]]) {
      const routeSummary = loopSummaryFor(count, 'local-fix');
      expect(isFixLoopEscalationDue({
        historySignals: routeSummary.historySignals,
        config: FIX_LOOP_CONFIG,
      })).toBe(escalates);
      const result = await applyFixLoopEscalation({ routeSummary, config: FIX_LOOP_CONFIG });
      expect(result.action === 'escalate').toBe(escalates);
    }
  });

  it('case 8: canonical ↔ mirror produce identical escalation fields', async () => {
    const canonical = await import('../../src/index/fixLoopEscalation.js');
    const mirror = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    const canonicalSummary = loopSummaryFor(2, 'shared-edit');
    const mirrorSummary = loopSummaryFor(2, 'shared-edit');
    await canonical.applyFixLoopEscalation({
      routeSummary: canonicalSummary,
      config: FIX_LOOP_CONFIG,
      now: () => 1700000000000,
    });
    await mirror.applyFixLoopEscalation({
      routeSummary: mirrorSummary,
      config: FIX_LOOP_CONFIG,
      now: () => 1700000000000,
    });
    expect(mirrorSummary.escalatedLane).toBe(canonicalSummary.escalatedLane);
    expect(mirrorSummary.escalateReason).toBe(canonicalSummary.escalateReason);
    expect(mirrorSummary.escalatedVerificationDepth)
      .toBe(canonicalSummary.escalatedVerificationDepth);
  });
});
// ─── C92 TASK-C92-008 (C92-A-01): persisted route state must carry the
// shared-resolver fields — chiefly riskFloor — back into the reuse paths.
// compactRouteSummary whitelists the state shape for BOTH writers
// (skill-router-state.json + route-cache.json); it dropped riskFloor, so a
// high-risk route re-emitted from persisted state ran its fix-loop escalation
// at 'runnable' depth and asked the decision model with riskSignals: [] —
// a fail-open on the gate the risk floor exists to force closed. The hook
// writer (skill-router.sh) already persisted all six fields, so helper-only
// engines (Codex/omp, where route-task.mjs is the sole state writer) hit the
// bug on every route, cached or not.

const C92_DECISION_DEFAULT = {
  routing: { escalation: { stage: 'default' } },
  decisionPlane: { enabled: true, stage: 'default' },
};

function c92HighRiskLoopSummary(extra = {}) {
  return {
    executionMode: 'local-fix',
    riskFloor: { floor: 'high-risk', codes: ['security-sensitive', 'shared-impact'] },
    historySignals: {
      priorAttemptCount: 2,
      fixLoopCount: 2,
      sameSymptomReask: true,
      correctionEvents: 0,
      degraded: false,
    },
    ...extra,
  };
}

describe('C92-A-01 persisted risk floor → fix-loop escalation (helper path)', () => {
  it('case 1: a live high-risk route escalates deeply — depth escalate, riskSignals carried to the decision batch', async () => {
    const { applyFixLoopEscalation } = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    const routeSummary = c92HighRiskLoopSummary();
    const batches = [];
    const result = await applyFixLoopEscalation({
      routeSummary,
      config: C92_DECISION_DEFAULT,
      ask: async ({ batch }) => {
        batches.push(batch);
        return { status: 'unavailable', fallbackCode: 'endpoint-down', answers: [] };
      },
    });
    expect(result.action).toBe('escalate');
    expect(routeSummary.escalatedVerificationDepth).toBe('escalate');
    expect(batches).toHaveLength(1);
    expect(batches[0].statePacket.riskSignals)
      .toEqual(['security-sensitive', 'shared-impact']);
  });

  it('case 2 (regression): compact → persist → rescue escalates identically — no fail-open', async () => {
    const { compactRouteSummary } = await loadRouteTaskModule();
    const { applyFixLoopEscalation } = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    const liveSummary = c92HighRiskLoopSummary();
    const persistedSummary = JSON.parse(
      JSON.stringify(compactRouteSummary(c92HighRiskLoopSummary())),
    );
    const liveBatches = [];
    const persistedBatches = [];

    const live = await applyFixLoopEscalation({
      routeSummary: liveSummary,
      config: C92_DECISION_DEFAULT,
      ask: async ({ batch }) => {
        liveBatches.push(batch);
        return { status: 'unavailable', fallbackCode: 'endpoint-down', answers: [] };
      },
    });
    const persisted = await applyFixLoopEscalation({
      routeSummary: persistedSummary,
      config: C92_DECISION_DEFAULT,
      ask: async ({ batch }) => {
        persistedBatches.push(batch);
        return { status: 'unavailable', fallbackCode: 'endpoint-down', answers: [] };
      },
    });

    expect(persisted.action).toBe('escalate');
    expect(persisted.action).toBe(live.action);
    // Before the fix the round trip dropped riskFloor: the rescued route
    // degraded to 'runnable' and asked the model with riskSignals: [].
    expect(persistedSummary.escalatedVerificationDepth).toBe('escalate');
    expect(persistedSummary.escalatedVerificationDepth)
      .toBe(liveSummary.escalatedVerificationDepth);
    expect(persistedBatches[0].statePacket.riskSignals)
      .toEqual(liveBatches[0].statePacket.riskSignals);
  });

  it('case 4: a null riskFloor round-trips as null and never promotes the depth', async () => {
    const { compactRouteSummary } = await loadRouteTaskModule();
    const { applyFixLoopEscalation } = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    const compacted = JSON.parse(JSON.stringify(
      compactRouteSummary({ executionMode: 'local-fix', riskFloor: null }),
    ));
    expect(compacted.riskFloor).toBeNull();
    const result = await applyFixLoopEscalation({
      routeSummary: {
        executionMode: 'local-fix',
        riskFloor: compacted.riskFloor,
        historySignals: {
          priorAttemptCount: 2,
          fixLoopCount: 2,
          sameSymptomReask: true,
          correctionEvents: 0,
          degraded: false,
        },
      },
      config: C92_DECISION_DEFAULT,
      ask: async () => ({ status: 'unavailable', fallbackCode: 'endpoint-down', answers: [] }),
    });
    expect(result.action).toBe('escalate');
    expect(result.routeSummary.escalatedVerificationDepth).toBe('runnable');
  });

  it('case 5 (cross-engine): the helper writer alone persists riskFloor — no skill-router.sh in play', async () => {
    const { compactRouteSummary, persistSharedRouteState } = await loadRouteTaskModule();
    // Codex/omp run route-task.mjs without the Claude hook — the compacted
    // state written to skill-router-state.json is the only persistence lane.
    const statePath = path.join(workRoot, '.claude', 'ukit', 'skill-router-state.json');
    await persistSharedRouteState(statePath, {
      requestKey: 'route-v3:helper-only',
      fingerprint: 'routefp-v3:helper-only',
      ts: 1700000000000,
      source: 'task-route',
      activeSkills: [],
      routingContext: {
        adapter: 'codex',
        lastExplicitUserPromptText: 'rotate the signing keys',
        taskType: 'non-trivial',
        intentMode: null,
        executionMode: 'local-fix',
      },
      routeSummary: compactRouteSummary(c92HighRiskLoopSummary()),
    });

    const readBack = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(readBack.routeSummary.riskFloor)
      .toEqual({ floor: 'high-risk', codes: ['security-sensitive', 'shared-impact'] });

    const { applyFixLoopEscalation } = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    const rescuedSummary = readBack.routeSummary;
    const result = await applyFixLoopEscalation({
      routeSummary: rescuedSummary,
      config: C92_DECISION_DEFAULT,
      ask: async () => ({ status: 'unavailable', fallbackCode: 'endpoint-down', answers: [] }),
    });
    expect(result.action).toBe('escalate');
    expect(rescuedSummary.escalatedVerificationDepth).toBe('escalate');
  });

  it('case 9 (parity coverage): canonical ↔ mirror agree under decisionPlane stage default', async () => {
    // The pre-C92 parity fixture pinned decisionPlane.stage: 'off', which skips
    // the ask block entirely — the divergent lines were never executed. This
    // variant exercises them: a malformed reply must degrade identically on
    // both sides of the twin.
    const canonical = await import('../../src/index/fixLoopEscalation.js');
    const mirror = await import(
      '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs'
    );
    const canonicalSummary = c92HighRiskLoopSummary();
    const mirrorSummary = c92HighRiskLoopSummary();
    const canonicalResult = await canonical.applyFixLoopEscalation({
      routeSummary: canonicalSummary,
      config: C92_DECISION_DEFAULT,
      ask: async () => undefined,
      now: () => 1700000000000,
    });
    const mirrorResult = await mirror.applyFixLoopEscalation({
      routeSummary: mirrorSummary,
      config: C92_DECISION_DEFAULT,
      ask: async () => undefined,
      now: () => 1700000000000,
    });
    expect(canonicalResult.action).toBe(mirrorResult.action);
    expect(canonicalSummary.escalateReason).toBe(mirrorSummary.escalateReason);
    expect(canonicalSummary.escalatedVerificationDepth)
      .toBe(mirrorSummary.escalatedVerificationDepth);
    expect(canonicalSummary.escalatedVerificationDepth).toBe('escalate');
  });
});
