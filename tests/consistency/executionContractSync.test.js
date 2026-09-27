import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTRACT_RISK_PROFILES,
  EXECUTION_CONTRACTS,
  EXECUTION_MODE_ORDER,
  MODEL_TIER_BY_CONTRACT,
  ROUTE_EFFORTS,
  buildConfigContracts,
  buildExecutionContract,
  resolveModelTier,
} from '../../src/core/executionContracts.js';
import {
  ROUTE_INTENT_KINDS,
  ROUTE_MODEL_TIERS,
  ROUTE_MUTABILITIES,
  ROUTE_RIGOR_LEVELS,
  ROUTE_RISK_REASON_CODES,
  ROUTE_SCHEMA_STAGES,
  ROUTE_VERSION,
  compactResolvedRoute,
  deriveCeremonyLimits,
  deriveRiskFloor,
  formatLimitsSegment,
  resolveRouteSchemaStage,
  resolveRouteStage,
  validateResolvedRoute,
} from '../../src/index/taskRouting.js';
import {
  DEFAULT_MODEL_ROLES,
  MODEL_ROLE_INHERIT,
  MODEL_ROLE_TIERS,
  resolveModelRoles,
} from '../../src/core/runtimeConfig.js';
import {
  MODEL_ROLES_DELEGATING_MODES,
  PRINCIPLE_INDEX,
  WORKFLOW_POLICIES,
  WORKFLOW_POLICY_BY_MODE,
  formatModelRolesBlock,
  shouldEmitPrincipleIndex,
} from '../../src/index/taskRouting.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

/**
 * route-task.mjs is a shipped standalone CLI that cannot import from src/, so it keeps a
 * literal copy of the contract tables. This extracts an object literal by brace counting
 * so the copy can be locked to the canonical tables — the local-build completionEvidence
 * drift that motivated this module is the failure mode these tests exist to prevent.
 */
function extractObjectLiteral(source, marker) {
  const markerIndex = source.indexOf(marker);
  if (markerIndex === -1) return null;
  const openBrace = source.indexOf('{', markerIndex);
  if (openBrace === -1) return null;
  let depth = 0;
  for (let i = openBrace; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return new Function(`return (${source.slice(openBrace, i + 1)});`)();
      }
    }
  }
  return null;
}

const routeTaskSource = fs.readFileSync(abs('template_project/.claude/ukit/index/route-task.mjs'), 'utf8');
const taskRoutingSource = fs.readFileSync(abs('src/index/taskRouting.js'), 'utf8');
// TASK-004: the literal contract/risk tables moved into the shared resolver
// mirror (route-resolver.mjs); route-task.mjs imports them from there.
const routeResolverSource = fs.readFileSync(
  abs('template_project/.claude/ukit/index/route-resolver.mjs'), 'utf8');
const templateConfig = JSON.parse(fs.readFileSync(abs('template_project/ukit/storage/config.json'), 'utf8'));

describe('canonical execution contract tables', () => {
  it('covers the seven execution modes in the canonical order', () => {
    expect(EXECUTION_MODE_ORDER).toEqual([
      'tiny-fix',
      'local-fix',
      'local-build',
      'find-cause',
      'shared-edit',
      'map-impact',
      'review-release',
    ]);
    expect(Object.keys(EXECUTION_CONTRACTS).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
  });

  it('maps every mode to a model tier', () => {
    expect(Object.keys(MODEL_TIER_BY_CONTRACT).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
  });

  it('maps every mode to a risk profile', () => {
    expect(Object.keys(CONTRACT_RISK_PROFILES).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
  });
});

describe('route-resolver.mjs contract copy stays locked to the canonical tables', () => {
  const shipped = extractObjectLiteral(routeResolverSource, 'const contracts = {');

  it('finds the literal contracts table in route-resolver.mjs', () => {
    expect(shipped).toBeTruthy();
  });

  it('defines exactly the canonical modes', () => {
    expect(Object.keys(shipped).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
  });

  for (const mode of EXECUTION_MODE_ORDER) {
    it(`${mode} equals the canonical contract plus its model tier`, () => {
      expect(shipped[mode]).toEqual({
        modelTier: MODEL_TIER_BY_CONTRACT[mode],
        ...EXECUTION_CONTRACTS[mode],
      });
    });
  }
});

describe('route-task.mjs risk-profile copy stays locked to CONTRACT_RISK_PROFILES', () => {
  const shipped = extractObjectLiteral(routeTaskSource, 'const policyByMode = {');

  it('finds the literal risk-profile table in route-task.mjs', () => {
    expect(shipped).toBeTruthy();
  });

  it('equals the canonical risk profiles', () => {
    expect(shipped).toEqual(CONTRACT_RISK_PROFILES);
  });
});

describe('config contract defaults derive from the canonical tables', () => {
  it('buildConfigContracts strips runtime-only bookkeeping keys', () => {
    const configContracts = buildConfigContracts();
    expect(configContracts['local-build'].completionEvidence).toBeUndefined();
    expect(configContracts['map-impact'].mirrorConsistencyRequired).toBeUndefined();
    expect(configContracts['local-build'].modelTier).toBeUndefined();
  });

  it('template config.json contracts equal buildConfigContracts()', () => {
    expect(templateConfig.orchestration.contracts).toEqual(buildConfigContracts());
  });

  it('runtimeConfig defaults equal buildConfigContracts()', () => {
    expect(buildDefaultRuntimeConfig().orchestration.contracts).toEqual(buildConfigContracts());
  });
});

describe('in-process routing consumes the canonical module', () => {
  it('taskRouting.js imports the shared tables', () => {
    expect(taskRoutingSource).toMatch(
      /import\s*\{[^}]*EXECUTION_CONTRACTS[^}]*\}\s*from\s*'\.\.\/core\/executionContracts\.js';/
    );
  });

  it('taskRouting.js no longer carries its own literal contract table', () => {
    expect(taskRoutingSource.includes('const contracts = {')).toBe(false);
  });
});

describe('route-task.mjs resolved-route contract stays locked to the canonical owner (M01.1)', () => {
  const loadMirror = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

  it('exports the same route vocabulary constants', async () => {
    const mirror = await loadMirror();
    expect(mirror.ROUTE_VERSION).toBe(ROUTE_VERSION);
    expect([...mirror.ROUTE_SCHEMA_STAGES].sort()).toEqual([...ROUTE_SCHEMA_STAGES].sort());
    expect([...mirror.ROUTE_INTENT_KINDS].sort()).toEqual([...ROUTE_INTENT_KINDS].sort());
    expect([...mirror.ROUTE_MUTABILITIES].sort()).toEqual([...ROUTE_MUTABILITIES].sort());
    expect([...mirror.ROUTE_RIGOR_LEVELS].sort()).toEqual([...ROUTE_RIGOR_LEVELS].sort());
    expect([...mirror.ROUTE_MODEL_TIERS].sort()).toEqual([...ROUTE_MODEL_TIERS].sort());
    expect([...mirror.ROUTE_EXECUTION_MODES].sort())
      .toEqual([...EXECUTION_MODE_ORDER, 'informational'].sort());
  });

  it('resolves the schema stage identically', async () => {
    const mirror = await loadMirror();
    for (const config of [
      null,
      {},
      { routing: { routeSchema: { stage: 'bogus' } } },
      { routing: { routeSchema: { stage: 'off' } } },
      { routing: { routeSchema: { stage: 'shadow' } } },
      { routing: { routeSchema: { stage: 'canary' } } },
      { routing: { routeSchema: { stage: 'default' } } },
    ]) {
      expect(mirror.resolveRouteSchemaStage(config)).toBe(resolveRouteSchemaStage(config));
    }
  });

  it('validates resolved routes identically', async () => {
    const mirror = await loadMirror();
    const fixtures = [
      null,
      'route',
      { routeVersion: ROUTE_VERSION },
      {
        routeVersion: ROUTE_VERSION,
        intent: { kind: 'teleport', mutability: 'sometimes', goal: null, doneConditions: [] },
        execution: { mode: 'warp', rigor: 'R9', phase: null, contractVersion: 1, modelTier: 'vision' },
        evidence: { observations: [], riskSignals: [], activationReasons: [], suppressionReasons: [], completionRequirements: [] },
        ceremonyBudget: { policyVersion: 1, rigor: 'R7', limits: {}, consumed: {}, exceptions: [] },
        capabilityPolicy: { policyVersion: 1, required: [], recommended: [], suppressed: [], activeSkillIds: [] },
        escalation: { current: { mode: 'nope', rigor: 'RX' }, ceiling: 'review-release', triggers: [], history: [] },
      },
      {
        routeVersion: ROUTE_VERSION,
        intent: { kind: 'mutation', mutability: 'mutating', goal: 'fix it', doneConditions: [] },
        execution: { mode: 'local-fix', rigor: null, phase: null, contractVersion: 1, modelTier: 'code' },
        evidence: { observations: [], riskSignals: [], activationReasons: [], suppressionReasons: [], completionRequirements: ['write-evidence'] },
        ceremonyBudget: { policyVersion: 1, rigor: null, limits: {}, consumed: {}, exceptions: [] },
        capabilityPolicy: { policyVersion: 1, required: [], recommended: [], suppressed: [], activeSkillIds: [] },
        escalation: { current: { mode: 'local-fix', rigor: null }, ceiling: 'review-release', triggers: [], history: [] },
      },
    ];
    for (const fixture of fixtures) {
      expect(mirror.validateResolvedRoute(fixture)).toEqual(validateResolvedRoute(fixture));
    }
  });

  it('compacts resolved routes identically', async () => {
    const mirror = await loadMirror();
    const stageOn = {
      routeVersion: ROUTE_VERSION,
      intent: { kind: 'mutation', mutability: 'mutating', goal: 'fix it', doneConditions: [] },
      execution: { mode: 'local-fix', rigor: null, phase: null, contractVersion: 1, modelTier: 'code' },
      evidence: {
        observations: ['o'],
        riskSignals: ['r'],
        activationReasons: ['a'],
        suppressionReasons: ['s'],
        completionRequirements: ['write-evidence'],
      },
      ceremonyBudget: { policyVersion: 1, rigor: null, limits: {}, consumed: {}, exceptions: [] },
      capabilityPolicy: { policyVersion: 1, required: [], recommended: [], suppressed: [], activeSkillIds: [] },
      escalation: { current: { mode: 'local-fix', rigor: null }, ceiling: 'review-release', triggers: [], history: [] },
    };
    for (const fixture of [null, { line: 'task=x' }, stageOn]) {
      expect(mirror.compactResolvedRoute(fixture)).toEqual(compactResolvedRoute(fixture));
    }
  });

  it('shipped template config carries the stage key default (3.3.0: default)', () => {
    expect(templateConfig?.routing?.routeSchema?.stage).toBe('default');
    expect(buildDefaultRuntimeConfig().routing.routeSchema.stage).toBe('default');
  });
});

describe('route-task.mjs v3 advisory blocks stay locked to the canonical owner', () => {
  const loadMirror = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

  it('mirrors the workflow policies byte-for-byte', async () => {
    const mirror = await loadMirror();
    expect(mirror.WORKFLOW_POLICIES).toEqual(WORKFLOW_POLICIES);
    expect(mirror.WORKFLOW_POLICY_BY_MODE).toEqual(WORKFLOW_POLICY_BY_MODE);
  });

  it('mirrors the principle index byte-for-byte', async () => {
    const mirror = await loadMirror();
    expect(mirror.PRINCIPLE_INDEX).toBe(PRINCIPLE_INDEX);
  });

  it('mirrors the model-role vocabulary and delegating lanes', async () => {
    const mirror = await loadMirror();
    expect([...mirror.MODEL_ROLE_TIERS].sort()).toEqual([...MODEL_ROLE_TIERS].sort());
    expect(mirror.MODEL_ROLE_INHERIT).toBe(MODEL_ROLE_INHERIT);
    expect(mirror.DEFAULT_MODEL_ROLES).toEqual(DEFAULT_MODEL_ROLES);
    expect([...mirror.MODEL_ROLES_DELEGATING_MODES].sort())
      .toEqual([...MODEL_ROLES_DELEGATING_MODES].sort());
  });

  it('resolves model roles identically', async () => {
    const mirror = await loadMirror();
    for (const config of [
      null,
      {},
      { modelRoles: 'nope' },
      { modelRoles: { code: 'smart', bogus: 'lite', 'review-panel': ['lite'] } },
      { modelRoles: { code: 'grok-4.7', 'review-panel': [] } },
    ]) {
      expect(mirror.resolveModelRoles(config)).toEqual(resolveModelRoles(config));
    }
  });

  it('applies the emission predicates identically', async () => {
    const mirror = await loadMirror();
    for (const [taskType, executionMode] of [
      ['trivial', 'tiny-fix'],
      ['simple', 'local-fix'],
      ['non-trivial', 'local-build'],
      ['shared-simple', null],
      ['non-trivial', 'informational'],
      ['trivial', 'review-release'],
    ]) {
      expect(mirror.shouldEmitPrincipleIndex({ taskType, executionMode }))
        .toBe(shouldEmitPrincipleIndex({ taskType, executionMode }));
    }
    expect(mirror.formatModelRolesBlock(resolveModelRoles(null).roles))
      .toBe(formatModelRolesBlock(resolveModelRoles(null).roles));
  });

  it('mirrors the riskFloor vocabulary and helpers (FR-002/FR-003)', async () => {
    const mirror = await loadMirror();
    expect([...mirror.ROUTE_RISK_REASON_CODES]).toEqual([...ROUTE_RISK_REASON_CODES]);
    for (const config of [
      null,
      {},
      { routing: { rigor: { stage: 'bogus' } } },
      { routing: { rigor: { stage: 42 } } },
      { routing: { rigor: { stage: 'shadow' } } },
      { routing: { fastPath: { stage: 'canary' } } },
      { routing: { escalation: { stage: 'default' } } },
    ]) {
      for (const key of ['rigor', 'fastPath', 'escalation', 'routeSchema']) {
        expect(mirror.resolveRouteStage(config, key)).toBe(resolveRouteStage(config, key));
      }
    }
    for (const input of [
      {},
      { promptText: 'drop the sessions table', targetFile: 'migrations/0042_drop_sessions.sql' },
      { targetFile: '.claude/hooks/x.sh' },
      { targetFile: 'package.json' },
      { targetFile: 'template_project/.claude/hooks/x.sh' },
      { activeSkillIds: ['discover-security'] },
      { executionMode: 'map-impact' },
      { promptText: 'keep claude code and codex in parity' },
      { targetFile: 'src/x.js', contextPreview: { analogFiles: ['src/y.js'] } },
    ]) {
      expect(mirror.deriveRiskFloor(input)).toEqual(deriveRiskFloor(input));
    }
  });

  it('mirrors the ceremony-limits helpers (FR-001/FR-002)', async () => {
    const mirror = await loadMirror();
    for (const contract of [
      null,
      {},
      buildExecutionContract('tiny-fix'),
      buildExecutionContract('local-fix'),
      buildExecutionContract('find-cause'),
      buildExecutionContract('review-release'),
      { maxReadPasses: 2, maxContextPulls: 1, maxReadPassesBeforeReassess: 3 },
      { maxReadPasses: '2', maxContextPulls: 0 },
    ]) {
      expect(mirror.deriveCeremonyLimits(contract)).toEqual(deriveCeremonyLimits(contract));
    }
    for (const limits of [
      null,
      {},
      { maxReadPasses: 0, maxContextPulls: 0 },
      { maxReadPasses: 2, maxContextPulls: 1, maxReadPassesBeforeReassess: 3 },
      { maxReadPassesBeforeReassess: 3 },
    ]) {
      expect(mirror.formatLimitsSegment(limits)).toBe(formatLimitsSegment(limits));
    }
  });

  it('template config.json carries the modelRoles defaults', () => {
    expect(templateConfig.modelRoles).toEqual(DEFAULT_MODEL_ROLES);
    expect(buildDefaultRuntimeConfig().modelRoles).toEqual(DEFAULT_MODEL_ROLES);
  });
});

describe('route-task.mjs decision table v2 stays locked to the canonical resolver', () => {
  const loadMirror = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

  it('mirrors the ROUTE_EFFORTS vocabulary', async () => {
    const mirror = await loadMirror();
    expect([...mirror.ROUTE_EFFORTS].sort()).toEqual([...ROUTE_EFFORTS].sort());
  });

  it('resolves tier/effort/advisoryOnly identically for every mode × floor × caps', async () => {
    const mirror = await loadMirror();
    for (const executionMode of [...EXECUTION_MODE_ORDER, 'informational', 'warp', null]) {
      for (const riskFloor of [
        undefined,
        { floor: 'none', codes: [] },
        { floor: 'high-risk', codes: ['schema-change'] },
        { floor: 'bogus' },
      ]) {
        for (const hostCapabilities of [
          undefined,
          { canBindModel: true, canBindEffort: true },
          { canBindModel: false, canBindEffort: false },
          { canBindModel: true, canBindEffort: false },
        ]) {
          expect(
            mirror.resolveModelTier({ executionMode, riskFloor, hostCapabilities }),
            `${executionMode}/${riskFloor?.floor}/${JSON.stringify(hostCapabilities)}`,
          ).toEqual(resolveModelTier({ executionMode, riskFloor, hostCapabilities }));
        }
      }
    }
  });
});
