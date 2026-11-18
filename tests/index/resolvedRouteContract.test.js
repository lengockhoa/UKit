import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import {
  buildRouteSummary,
  compactResolvedRoute,
  deriveTaskRoute,
  resolveRouteSchemaStage,
  validateResolvedRoute,
  ROUTE_CONTRACT_VERSION,
  ROUTE_RISK_REASON_CODES,
  ROUTE_VERSION,
} from '../../src/index/taskRouting.js';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

// The pre-M01.1 routeSummary shape, frozen. Stage "off" must emit exactly these keys —
// no more, no fewer — so old consumers observe a byte-identical route.
const LEGACY_ROUTE_SUMMARY_KEYS = [
  'primaryCommands',
  'fallbackCommands',
  'preferredOrder',
  'policyMode',
  'editGuardHint',
  'executionMode',
  'executionScores',
  'executionCandidates',
  'approachSelector',
  'executionContract',
  'completionState',
  'continuationState',
  'autonomyLevel',
  'continuousExecution',
  'intentMode',
  'handoffFile',
  'handoffBudget',
  'worklogBudget',
  'delegateHint',
  'nextActionType',
  'nextActionCommand',
  'helperHint',
  'contextMode',
  'contextDocs',
  'line',
  // v3 advisory fields (SPEC-playbook-todo / SPEC-principle-index / SPEC-model-roles):
  // always present, null when the lane suppresses them — additive stdout text only.
  'workflowPolicyName',
  'workflowPolicy',
  'principleIndex',
  'modelRolesBlock',
];

// TASK-007 (BL-009): playbook route emission — unconditional per FR-007 on the
// deriveTaskRoute surface; playbookId/workGroup are null on non-playbook
// routes, playbookReason names the degrade, playbookLoad flags missing files.
const PLAYBOOK_ROUTE_KEYS = [
  'playbookId',
  'workGroup',
  'playbookReason',
  'playbookLoad',
  // 3.5.9 delivery: resolved file path + ambiguous-route candidates (null when absent).
  'playbookFile',
  'playbookCandidates',
];
// TASK-C85-013 (BL-013): bounded session-history field — unconditional on the
// deriveTaskRoute surface (the canonical route always runs the extractor; the
// struct is the zeroed+degraded shape when no transcript was supplied).
// Counters/enums only — additive, never transcript text.
const HISTORY_ROUTE_KEYS = [
  'historySignals',
];
// BL-019 (SPEC FR-001): the additive measured-tier field — unconditional on
// the deriveTaskRoute surface (nullable; null when the tier-map artifact is
// absent/hold, the measured pick when promoted). Always set by
// applyMeasuredTier, never staged.
const TIER_ROUTE_KEYS = [
  'measuredTier',
];

const GROUPED_ROUTE_KEYS = [
  'routeVersion',
  'intent',
  'execution',
  'evidence',
  'ceremonyBudget',
  'capabilityPolicy',
  'escalation',
  // TASK-004 (BL-006): shared-resolver fields, present iff the schema stage is
  // on — they ride the same gate as the C01 groups.
  'rigor',
  'resumable',
  'escalationTriggers',
  'decisionShadow',
];

// The compact adapter view stays a 7-key C01 whitelist — the TASK-004 resolver
// fields are added at the routeSummary level, not inside the compact contract.
const COMPACT_ROUTE_KEYS = [
  'routeVersion',
  'intent',
  'execution',
  'evidence',
  'ceremonyBudget',
  'capabilityPolicy',
  'escalation',
];

function legacyInput(overrides = {}) {
  return {
    routingContext: {
      taskType: 'simple',
      intentMode: null,
      executionMode: 'local-fix',
      promptText: 'fix the typo in the label',
      lastExplicitUserPromptText: 'fix the typo in the label',
      ...overrides.routingContext,
    },
    ...overrides,
  };
}

function stageOnSummary(overrides = {}) {
  return buildRouteSummary(legacyInput({ ...overrides, routeSchemaStage: 'shadow' }));
}

describe('resolveRouteSchemaStage', () => {
  it('treats absent config, absent key, and unknown values as off', () => {
    for (const config of [
      null,
      undefined,
      {},
      { routing: {} },
      { routing: { routeSchema: {} } },
      { routing: { routeSchema: { stage: 'bogus' } } },
      { routing: { routeSchema: { stage: 42 } } },
    ]) {
      expect(resolveRouteSchemaStage(config)).toBe('off');
    }
  });

  it('passes through every reserved stage', () => {
    for (const stage of ['off', 'shadow', 'canary', 'default']) {
      expect(resolveRouteSchemaStage({ routing: { routeSchema: { stage } } })).toBe(stage);
    }
  });
});

describe('route schema stage off — legacy-identical route', () => {
  it('emits exactly the frozen legacy key set', () => {
    const summary = buildRouteSummary(legacyInput());
    expect(Object.keys(summary).sort()).toEqual([...LEGACY_ROUTE_SUMMARY_KEYS].sort());
  });

  it('an explicit off stage is identical to the default call', () => {
    const implicit = buildRouteSummary(legacyInput());
    const explicit = buildRouteSummary(legacyInput({ routeSchemaStage: 'off' }));
    expect(explicit).toEqual(implicit);
  });
});

describe('route schema stage on — additive grouped fields', () => {
  it('emits the C01 groups while retaining every legacy field', () => {
    const summary = stageOnSummary();

    expect(summary.routeVersion).toBe(ROUTE_VERSION);
    expect(summary.intent).toEqual({
      kind: 'mutation',
      mutability: 'mutating',
      goal: 'fix the typo in the label',
      doneConditions: [],
    });
    expect(summary.execution).toEqual({
      mode: 'local-fix',
      rigor: null,
      riskFloor: null,
      phase: null,
      contractVersion: ROUTE_CONTRACT_VERSION,
      modelTier: 'code',
      effort: 'medium',
    });
    expect(summary.evidence).toEqual({
      observations: [],
      riskSignals: [],
      activationReasons: [],
      suppressionReasons: [],
      completionRequirements: ['write-evidence'],
    });
    expect(summary.ceremonyBudget).toEqual({
      policyVersion: ROUTE_CONTRACT_VERSION,
      rigor: null,
      limits: {},
      consumed: {},
      exceptions: [],
    });
    expect(summary.capabilityPolicy).toEqual({
      policyVersion: ROUTE_CONTRACT_VERSION,
      required: [],
      recommended: [],
      suppressed: [],
      activeSkillIds: [],
    });
    expect(summary.escalation).toEqual({
      current: { mode: 'local-fix', rigor: null },
      ceiling: 'review-release',
      triggers: [],
      history: [],
    });

    for (const key of LEGACY_ROUTE_SUMMARY_KEYS) {
      expect(summary, `legacy field ${key} must survive`).toHaveProperty(key);
    }
    expect(summary.executionMode).toBe('local-fix');
    // Round4 policy migration (MIG-03): an owned code change owes write AND verification evidence.
    expect(summary.completionState.missingEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(validateResolvedRoute(summary).valid).toBe(true);
  });

  it('emits identical groups for shadow, canary, and default stages', () => {
    const shadow = stageOnSummary({ routeSchemaStage: 'shadow' });
    for (const stage of ['canary', 'default']) {
      const summary = stageOnSummary({ routeSchemaStage: stage });
      for (const key of GROUPED_ROUTE_KEYS) {
        expect(summary[key], `${stage} ${key}`).toEqual(shadow[key]);
      }
    }
  });
});

describe('intent vocabulary mapping (CONTRACTS.md C01)', () => {
  const cases = [
    ['tiny-fix', 'mutation', 'mutating'],
    ['local-fix', 'mutation', 'mutating'],
    ['local-build', 'mutation', 'mutating'],
    ['shared-edit', 'mutation', 'mutating'],
    ['map-impact', 'mutation', 'mutating'],
    ['find-cause', 'investigation', 'mutating'],
    ['review-release', 'review', 'mutating'],
    ['informational', 'informational', 'read-only'],
    [null, 'informational', 'read-only'],
  ];

  for (const [mode, kind, mutability] of cases) {
    it(`executionMode ${mode} → kind ${kind}, mutability ${mutability}`, () => {
      const summary = stageOnSummary({ routingContext: { executionMode: mode } });
      expect(summary.intent.kind).toBe(kind);
      expect(summary.intent.mutability).toBe(mutability);
      expect(summary.execution.mode).toBe(mode);
      expect(summary.escalation.current.mode).toBe(mode);
    });
  }

  it('a delivery-only request maps to kind delivery', () => {
    const summary = stageOnSummary({
      routingContext: {
        promptText: 'push this to git',
        lastExplicitUserPromptText: 'push this to git',
        executionMode: 'informational',
        executionScores: { editCertainty: 0 },
        targetFile: null,
      },
    });
    expect(summary.intent.kind).toBe('delivery');
    expect(summary.intent.mutability).toBe('read-only');
  });
});

describe('validateResolvedRoute', () => {
  it('accepts the emitted stage-on route', () => {
    const result = validateResolvedRoute(stageOnSummary());
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects non-object routes and wrong routeVersion', () => {
    expect(validateResolvedRoute(null).valid).toBe(false);
    expect(validateResolvedRoute('route').valid).toBe(false);
    const wrong = validateResolvedRoute({ ...stageOnSummary(), routeVersion: 2 });
    expect(wrong.valid).toBe(false);
    expect(wrong.errors.some((e) => e.includes('routeVersion'))).toBe(true);
  });

  it('rejects impossible enum values', () => {
    const base = stageOnSummary();
    const mutations = [
      ['intent.kind', 'teleport', (r) => { r.intent.kind = 'teleport'; }],
      ['intent.mutability', 'sometimes', (r) => { r.intent.mutability = 'sometimes'; }],
      ['execution.mode', 'warp-speed', (r) => { r.execution.mode = 'warp-speed'; }],
      ['execution.rigor', 'R9', (r) => { r.execution.rigor = 'R9'; }],
      ['execution.modelTier', 'vision', (r) => { r.execution.modelTier = 'vision'; }],
      ['ceremonyBudget.rigor', 'R7', (r) => { r.ceremonyBudget.rigor = 'R7'; }],
      ['escalation.current.mode', 'nope', (r) => { r.escalation.current.mode = 'nope'; }],
      ['escalation.current.rigor', 'RX', (r) => { r.escalation.current.rigor = 'RX'; }],
      ['execution.riskFloor', 'R3', (r) => { r.execution.riskFloor = 'R3'; }],
    ];
    for (const [field, , mutate] of mutations) {
      const route = JSON.parse(JSON.stringify(base));
      mutate(route);
      const result = validateResolvedRoute(route);
      expect(result.valid, `${field} must be rejected`).toBe(false);
      expect(result.errors.some((e) => e.startsWith(field)), `${field} error names the field`).toBe(true);
    }
  });

  it('rejects malformed group shapes', () => {
    const route = JSON.parse(JSON.stringify(stageOnSummary()));
    route.evidence.observations = 'not-an-array';
    route.capabilityPolicy.required = {};
    route.escalation.triggers = null;
    const result = validateResolvedRoute(route);
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('evidence.observations must be an array.');
    expect(result.errors).toContain('capabilityPolicy.required must be an array.');
    expect(result.errors).toContain('escalation.triggers must be an array.');
  });
});

describe('riskFloor fields (FR-003)', () => {
  const riskOnSummary = (overrides = {}) => buildRouteSummary(legacyInput({
    ...overrides,
    routeSchemaStage: 'shadow',
    runtimeConfig: { routing: { rigor: { stage: 'shadow' } } },
  }));

  it('populates execution.riskFloor, evidence.riskSignals, and ceremonyBudget.limits', () => {
    const summary = riskOnSummary({
      routingContext: {
        executionMode: 'local-build',
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042_drop_sessions.sql',
      },
    });

    expect(summary.riskFloor.floor).toBe('high-risk');
    expect(summary.execution.riskFloor).toBe('high-risk');
    expect(summary.evidence.riskSignals).toEqual(summary.riskFloor.codes);
    expect(summary.ceremonyBudget.limits).toEqual({ maxReadPasses: 2, maxContextPulls: 1 });
    expect(summary.ceremonyBudget.rigor).toBeNull();
    expect(validateResolvedRoute(summary).valid).toBe(true);
  });

  it('routeSchema on without a risk stage keeps riskFloor null and limits empty', () => {
    const summary = stageOnSummary();
    expect('riskFloor' in summary).toBe(false);
    expect(summary.execution.riskFloor).toBeNull();
    expect(summary.evidence.riskSignals).toEqual([]);
    expect(summary.ceremonyBudget.limits).toEqual({});
  });

  it('validator rejects unknown reason codes and impossible floors', () => {
    const badSignal = JSON.parse(JSON.stringify(riskOnSummary()));
    badSignal.evidence.riskSignals = ['bogus'];
    const signalResult = validateResolvedRoute(badSignal);
    expect(signalResult.valid).toBe(false);
    expect(signalResult.errors.some((e) => e.startsWith('evidence.riskSignals'))).toBe(true);

    const badFloor = JSON.parse(JSON.stringify(riskOnSummary()));
    badFloor.execution.riskFloor = 'R3';
    const floorResult = validateResolvedRoute(badFloor);
    expect(floorResult.valid).toBe(false);
    expect(floorResult.errors.some((e) => e.startsWith('execution.riskFloor'))).toBe(true);
  });

  it('validator accepts every shipped reason code', () => {
    const route = JSON.parse(JSON.stringify(riskOnSummary()));
    route.evidence.riskSignals = [...ROUTE_RISK_REASON_CODES];
    route.execution.riskFloor = 'high-risk';
    expect(validateResolvedRoute(route).valid).toBe(true);
  });
});

describe('compactResolvedRoute — bounded adapter view', () => {
  it('keeps mode, rigor, completion requirements, and escalation; drops verbose evidence', () => {
    const summary = stageOnSummary();
    const compact = compactResolvedRoute(summary);

    expect(compact.routeVersion).toBe(ROUTE_VERSION);
    expect(compact.intent).toEqual(summary.intent);
    expect(compact.execution).toEqual(summary.execution);
    expect(compact.evidence).toEqual({ completionRequirements: ['write-evidence'] });
    expect(compact.ceremonyBudget).toEqual(summary.ceremonyBudget);
    expect(compact.capabilityPolicy).toEqual(summary.capabilityPolicy);
    expect(compact.escalation).toEqual(summary.escalation);
    expect(Object.keys(compact).sort()).toEqual([...COMPACT_ROUTE_KEYS].sort());
  });

  it('returns null for legacy stage-off summaries', () => {
    expect(compactResolvedRoute(buildRouteSummary(legacyInput()))).toBeNull();
    expect(compactResolvedRoute(null)).toBeNull();
    expect(compactResolvedRoute({ line: 'task=x' })).toBeNull();
  });
});

describe('rollback — old consumers ignoring new fields get the baseline route', () => {
  it('stripping the grouped keys from a stage-on route yields the stage-off route', () => {
    const off = buildRouteSummary(legacyInput());
    const on = stageOnSummary();
    const stripped = Object.fromEntries(
      Object.entries(on).filter(([key]) => !GROUPED_ROUTE_KEYS.includes(key)),
    );
    expect(stripped).toEqual(off);
  });
});

describe('deriveTaskRoute — stage flag end to end', () => {
  let tmpDir;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-schema-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('emits no grouped fields when the project has no config', async () => {
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      // Informational lane carries no workflow policy — keeps the frozen key set
      // exact (workflowPolicySource is emitted only when a policy is emitted).
      promptText: 'what does this function do?',
    });
    expect(route.routeSummary.routeVersion).toBeUndefined();
    expect(route.routeSummary.intent).toBeUndefined();
    expect(Object.keys(route.routeSummary).sort()).toEqual(
      [...LEGACY_ROUTE_SUMMARY_KEYS, ...PLAYBOOK_ROUTE_KEYS, ...HISTORY_ROUTE_KEYS, ...TIER_ROUTE_KEYS].sort(),
    );
    // FR-007 degrade contract: an informational ask resolves no playbook but
    // still carries the fields with a logged reason (never an absent field).
    expect(route.routeSummary.playbookId).toBeNull();
    expect(route.routeSummary.playbookReason).toBeTruthy();
  });

  it('emits grouped fields when config sets routing.routeSchema.stage', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ routing: { routeSchema: { stage: 'shadow' } } }),
      'utf8',
    );

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'fix the typo in the label',
    });

    expect(route.routeSummary.routeVersion).toBe(ROUTE_VERSION);
    expect(route.routeSummary.execution.mode).toBe(route.routeSummary.executionMode);
    expect(validateResolvedRoute(route.routeSummary).valid).toBe(true);
    for (const key of LEGACY_ROUTE_SUMMARY_KEYS) {
      expect(route.routeSummary, `legacy field ${key} must survive`).toHaveProperty(key);
    }
  });

  it('an explicit runtimeConfig argument wins over the config file', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ routing: { routeSchema: { stage: 'shadow' } } }),
      'utf8',
    );

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'fix the typo in the label',
      runtimeConfig: { routing: { routeSchema: { stage: 'off' } } },
    });

    expect(route.routeSummary.routeVersion).toBeUndefined();
  });
});

describe('runtime config stage key', () => {
  it('defaults routing.routeSchema.stage to default and validates (3.3.0)', () => {
    const config = buildDefaultRuntimeConfig();
    expect(config.routing.routeSchema.stage).toBe('default');
    expect(validateRuntimeConfig(config).valid).toBe(true);
  });

  it('accepts reserved stages and rejects impossible ones', () => {
    for (const stage of ['off', 'shadow', 'canary', 'default']) {
      const config = buildDefaultRuntimeConfig({ routing: { routeSchema: { stage } } });
      expect(validateRuntimeConfig(config).valid, stage).toBe(true);
    }
    const bad = buildDefaultRuntimeConfig({ routing: { routeSchema: { stage: 'ludicrous' } } });
    const result = validateRuntimeConfig(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('routing.routeSchema.stage'))).toBe(true);
  });

  it('tolerates absent routing and unknown sibling stage keys', () => {
    const absent = buildDefaultRuntimeConfig();
    delete absent.routing;
    expect(validateRuntimeConfig(absent).valid).toBe(true);

    const future = buildDefaultRuntimeConfig({ routing: { rigor: { stage: 'shadow' } } });
    expect(validateRuntimeConfig(future).valid).toBe(true);
  });
});

// TASK-C85-013 (BL-013): additive `historySignals` route field — the bounded
// session-history struct lands when the caller supplies it (hook/helper run
// the extractor and hand the normalized struct in); absent input keeps the
// route byte-identical. Counters/enums only — never transcript text.
describe('historySignals additive field (BL-013)', () => {
  const fixtureSignals = {
    priorAttemptCount: 2,
    sameSymptomReask: true,
    correctionEvents: 1,
    fixLoopCount: 1,
    degraded: false,
  };

  it('lands verbatim on the route summary when supplied', () => {
    const summary = buildRouteSummary(legacyInput({ historySignals: fixtureSignals }));
    expect(summary.historySignals).toEqual(fixtureSignals);
  });

  it('is absent (not null) when the caller supplies no struct', () => {
    const summary = buildRouteSummary(legacyInput());
    expect('historySignals' in summary).toBe(false);
  });

  it('non-struct input stays absent', () => {
    for (const bad of ['garbage', 42, []]) {
      const summary = buildRouteSummary(legacyInput({ historySignals: bad }));
      expect('historySignals' in summary, JSON.stringify(bad)).toBe(false);
    }
  });

  it('clamps counters and normalizes the struct on merge', () => {
    const summary = buildRouteSummary(legacyInput({
      historySignals: {
        priorAttemptCount: 250,
        sameSymptomReask: 1,
        correctionEvents: -5,
        fixLoopCount: 7,
        degraded: 0,
      },
    }));
    expect(summary.historySignals).toMatchObject({
      priorAttemptCount: 99,
      sameSymptomReask: true,
      correctionEvents: 0,
      fixLoopCount: 7,
      degraded: false,
    });
  });
});
