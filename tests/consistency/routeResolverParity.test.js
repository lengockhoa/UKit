import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// v4 M0: src/index/routeResolver.js is now a pure re-export of the shipped
// template module (single hand-written source). This test pins that the re-export
// stays complete (identity + identical key set) and that the template's literal
// copies of src/core/executionContracts.js + src/index/impactCatalog.js tables
// (the template cannot import src/) stay locked to their canonical owners.
import {
  EXECUTION_CONTRACTS,
  EXECUTION_MODE_ORDER,
  MODEL_TIER_BY_CONTRACT,
  ROUTE_EFFORTS,
  resolveModelTier,
} from '../../src/core/executionContracts.js';
import * as canonicalResolver from '../../src/index/routeResolver.js';
import { SHARED_IMPACT_PATTERNS as CANONICAL_SHARED_IMPACT_PATTERNS } from '../../src/index/impactCatalog.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const MIRROR_PATH = abs('template_project/.claude/ukit/index/route-resolver.mjs');

const loadMirror = () => import(MIRROR_PATH);
const mirrorSource = fs.readFileSync(MIRROR_PATH, 'utf8');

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

function extractRegexList(source, marker) {
  const markerIndex = source.indexOf(marker);
  if (markerIndex === -1) return null;
  const openBracket = source.indexOf('[', markerIndex);
  if (openBracket === -1) return null;
  let depth = 0;
  for (let i = openBracket; i < source.length; i += 1) {
    if (source[i] === '[') depth += 1;
    else if (source[i] === ']') {
      depth -= 1;
      if (depth === 0) {
        return new Function(`return (${source.slice(openBracket, i + 1)});`)();
      }
    }
  }
  return null;
}

describe('src/index/routeResolver.js is a pure re-export of the template module', () => {
  it('has the identical export surface and the same binding for every export', async () => {
    const mirror = await loadMirror();
    expect(Object.keys(canonicalResolver).sort()).toEqual(Object.keys(mirror).sort());
    for (const key of Object.keys(mirror)) {
      expect(canonicalResolver[key], key).toBe(mirror[key]);
    }
  });

  it('the src file holds no logic of its own', () => {
    const src = fs.readFileSync(abs('src/index/routeResolver.js'), 'utf8')
      .split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
    expect(src).toEqual(["export * from '../../template_project/.claude/ukit/index/route-resolver.mjs';"]);
  });
});

describe('route-resolver.mjs export surface stays locked to the canonical resolver', () => {
  const SHARED_EXPORTS = [
    // Vocabulary
    'ROUTE_VERSION', 'ROUTE_CONTRACT_VERSION', 'ROUTE_SCHEMA_STAGES',
    'ROUTE_INTENT_KINDS', 'ROUTE_MUTABILITIES', 'ROUTE_RIGOR_LEVELS',
    'ROUTE_MODEL_TIERS', 'ROUTE_RISK_FLOORS', 'ROUTE_RISK_REASON_CODES',
    'ROUTE_EXECUTION_MODES', 'ROUTE_EFFORTS',
    // Stage resolvers
    'resolveRouteSchemaStage', 'resolveRouteStage', 'resolveResumableRunStage',
    'resolveDecisionPlaneStage', 'resolveDecisionFamilyStage',
    // Contract helpers
    'buildExecutionContract', 'resolveModelTier',
    // Derivation primitives
    'deriveRiskFloor', 'formatRiskFloorSegment', 'deriveCeremonyLimits',
    'formatLimitsSegment', 'deriveFastPath', 'formatFastPathSegment',
    'isSharedImpactFile',
    // Resolved-route contract
    'buildResolvedRouteFields', 'buildCompletionState',
    'validateResolvedRoute', 'compactResolvedRoute',
    // Decision-shadow descriptor
    'buildShadowDecisionQuestions', 'ROUTE_SHADOW_QUESTIONS',
    // The shared resolver entry point
    'deriveRouteFields',
    // TASK-007 (BL-009): escalation-trigger projection consumed by the
    // playbook registry's discriminators.
    'deriveEscalationTriggers',
  ];

  it('exports every shared name the callers consume', async () => {
    const mirror = await loadMirror();
    for (const name of SHARED_EXPORTS) {
      expect(
        Object.hasOwn(mirror, name) || mirror[name] !== undefined,
        `missing mirror export ${name}`,
      ).toBe(true);
    }
  });

  it('exports the identical vocabulary constants', async () => {
    const mirror = await loadMirror();
    for (const name of [
      'ROUTE_VERSION', 'ROUTE_CONTRACT_VERSION', 'ROUTE_SCHEMA_STAGES',
      'ROUTE_INTENT_KINDS', 'ROUTE_MUTABILITIES', 'ROUTE_RIGOR_LEVELS',
      'ROUTE_MODEL_TIERS', 'ROUTE_RISK_FLOORS', 'ROUTE_RISK_REASON_CODES',
      'ROUTE_EXECUTION_MODES', 'ROUTE_EFFORTS',
    ]) {
      expect(mirror[name], name).toEqual(canonicalResolver[name]);
    }
  });
});

describe('route-resolver.mjs contract tables come from the single runtime source', () => {
  it('has no literal contracts table (see executionContractSingleSource.test.js)', () => {
    expect(mirrorSource).not.toContain('const contracts = {');
  });

  it('exposes contracts equal to the canonical table plus modelTier', async () => {
    const mirror = await loadMirror();
    for (const mode of EXECUTION_MODE_ORDER) {
      expect(mirror.buildExecutionContract(mode), mode).toEqual({
        modelTier: MODEL_TIER_BY_CONTRACT[mode],
        ...EXECUTION_CONTRACTS[mode],
      });
    }
  });

  it('the shared-impact regex literal equals the canonical patterns', () => {
    const shipped = extractRegexList(mirrorSource, 'const SHARED_IMPACT_PATTERNS = [');
    expect(shipped).toBeTruthy();
    const canonical = CANONICAL_SHARED_IMPACT_PATTERNS.map((entry) => entry.regex.source);
    expect(shipped.map((regex) => regex.source)).toEqual(canonical);
  });
});

describe('route-resolver.mjs derives identical fields (behavioral parity)', () => {
  const stageOnConfig = buildDefaultRuntimeConfig({
    routing: {
      routeSchema: { stage: 'default' },
      rigor: { stage: 'default' },
      fastPath: { stage: 'canary' },
      escalation: { stage: 'shadow' },
    },
    continuity: { resumableRun: { stage: 'default' } },
    decisionPlane: { stage: 'shadow', families: { rigor: { stage: 'canary' } } },
  });

  const inputs = [
    {},
    { promptText: '', commandText: '', config: stageOnConfig },
    {
      promptText: 'fix the auth token validation in the login endpoint',
      targetFile: 'src/api/auth/login.js',
      executionMode: 'find-cause',
      config: stageOnConfig,
    },
    {
      promptText: 'add the migration for the sessions table',
      targetFile: 'src/db/migrations/002.sql',
      executionMode: 'local-build',
      activeSkillIds: ['postgres'],
      verificationRecommendation: { commands: ['npm test -- tests/x.test.js'] },
      contextPreview: { analogFiles: ['src/db/db.js'], primaryTargets: ['src/db/migrations/002.sql'] },
      config: stageOnConfig,
    },
    {
      promptText: 'rename the label',
      targetFile: 'src/pages/AdminHome.js',
      executionMode: 'tiny-fix',
      config: stageOnConfig,
    },
    {
      promptText: 'push this to git',
      executionMode: 'informational',
      executionScores: { editCertainty: 0 },
      config: stageOnConfig,
    },
    {
      promptText: 'update this shared hook',
      targetFile: '.claude/hooks/skill-router.sh',
      executionMode: 'shared-edit',
      lastExplicitUserPromptText: 'update this shared hook',
      config: stageOnConfig,
    },
    {
      // C91-022 (W3-TR1): mid-path api/ segment earns the public-contract floor.
      promptText: 'rename the handler',
      targetFile: 'src/v2/api/users.js',
      executionMode: 'local-fix',
      config: stageOnConfig,
    },
    {
      // C91-022 (W3-TR2): shared-impact primaryTargets[0] must trip the same
      // veto that grants locality when no explicit targetFile is known.
      promptText: 'rename the label',
      executionMode: 'tiny-fix',
      verificationRecommendation: { commands: ['npm test -- tests/x.test.js'] },
      contextPreview: { primaryTargets: ['.claude/hooks/skill-router.sh'] },
      config: stageOnConfig,
    },
    { promptText: 'fix the guard', config: buildDefaultRuntimeConfig() },
  ];

  it('deriveRouteFields is identical on every fixture input', async () => {
    const mirror = await loadMirror();
    for (const input of inputs) {
      expect(
        mirror.deriveRouteFields(input),
        JSON.stringify(input.promptText ?? '(empty)'),
      ).toEqual(canonicalResolver.deriveRouteFields(input));
    }
  });

  it('resolveModelTier is identical for every mode × floor × caps', async () => {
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
        ]) {
          expect(
            mirror.resolveModelTier({ executionMode, riskFloor, hostCapabilities }),
          ).toEqual(resolveModelTier({ executionMode, riskFloor, hostCapabilities }));
        }
      }
    }
  });

  it('ROUTE_EFFORTS mirrors the canonical vocabulary', async () => {
    const mirror = await loadMirror();
    expect([...mirror.ROUTE_EFFORTS].sort()).toEqual([...ROUTE_EFFORTS].sort());
  });

  it('the route-task.mjs surface stays re-exported (no export-name breakage)', async () => {
    const routeTask = await import('../../template_project/.claude/ukit/index/route-task.mjs');
    for (const name of [
      'deriveRiskFloor', 'deriveFastPath', 'deriveCeremonyLimits',
      'formatLimitsSegment', 'resolveRouteStage', 'resolveRouteSchemaStage',
      'resolveModelTier', 'validateResolvedRoute', 'compactResolvedRoute',
      'ROUTE_VERSION', 'ROUTE_CONTRACT_VERSION', 'ROUTE_RISK_REASON_CODES',
      'ROUTE_EXECUTION_MODES', 'resolveResumableRunStage',
      'buildShadowDecisionQuestions', 'deriveRouteFields',
    ]) {
      expect(
        typeof routeTask[name] !== 'undefined',
        `route-task.mjs no longer exposes ${name}`,
      ).toBe(true);
    }
  });
});
