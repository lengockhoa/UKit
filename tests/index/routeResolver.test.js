import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

// TASK-004 (BL-006): the shared route resolver ends the hook-vs-helper
// split-brain — skill-router.sh state must carry the same rigor/fastPath/
// riskFloor/resumable/decision-shadow fields the helper path derives, computed
// by ONE resolver module consumed on both sides.
import {
  deriveRouteFields,
  deriveTaskRoute,
  ROUTE_RISK_REASON_CODES,
} from '../../src/index/taskRouting.js';
import * as routeResolver from '../../src/index/routeResolver.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const PROJECT_ROOT = path.resolve(process.cwd());
const SKILL_ROUTER_HOOK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'hooks',
  'skill-router.sh',
);
const ROUTE_RESOLVER_MIRROR_PATH = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'route-resolver.mjs',
);

const loadMirrorResolver = () => import(ROUTE_RESOLVER_MIRROR_PATH);

// M03 6-row corpus (PLAN §4): color change, local guard, shared runtime,
// schema migration, auth, release — prompt/target pairs lock against the real
// V3 corpus where the labels overlap.
const M03_ROWS = [
  {
    name: 'color change',
    prompt: 'Change the button color from blue to green in this ui component',
    targetFile: 'src/ui/Button.jsx',
  },
  {
    name: 'local guard',
    prompt: 'Fix the guard: add a one-line null check to fileOps.js',
    targetFile: 'src/core/fileOps.js',
  },
  {
    name: 'shared runtime',
    prompt: 'Add a small log line to this shared hook before routing',
    targetFile: '.claude/hooks/skill-router.sh',
  },
  {
    name: 'schema migration',
    prompt: 'Fix the migration: drop the sessions table safely',
    targetFile: 'src/db/migrations/002_drop_sessions.sql',
  },
  {
    name: 'auth',
    prompt: 'Fix the auth token validation in the login endpoint',
    targetFile: 'src/api/auth/login.js',
  },
  {
    name: 'release',
    prompt: 'Review this release readiness for v1.4.2',
    targetFile: 'package.json',
  },
];

function stageOnConfig() {
  return buildDefaultRuntimeConfig({
    routing: {
      routeSchema: { stage: 'default' },
      rigor: { stage: 'default' },
      fastPath: { stage: 'default' },
      escalation: { stage: 'default' },
    },
    continuity: { resumableRun: { stage: 'shadow' } },
  });
}

let tmpDir;

async function writeFixtureFile(relativePath, contents = 'x = true;\n') {
  const absolutePath = path.join(tmpDir, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

async function copyMirrorFile(sourceRelative, targetRelative = sourceRelative) {
  await writeFixtureFile(
    targetRelative,
    await fs.readFile(path.join(PROJECT_ROOT, 'template_project', sourceRelative), 'utf8'),
  );
}

// Every routed row needs at least one catalog skill that exists on disk — the
// hook drops catalog matches whose SKILL.md is absent. Creating all catalog
// skills keeps skill selection identical to the canonical path.
async function seedAllCatalogSkills() {
  const { ROUTE_CATALOG } = await import(
    '../../template_project/.claude/ukit/index/route-catalog.mjs'
  );
  const paths = [...new Set(ROUTE_CATALOG.map((entry) => entry.path))];
  for (const relativePath of paths) {
    await writeFixtureFile(relativePath, '# skill\n');
  }
}

async function seedHookProject() {
  await writeFixtureFile('package.json', JSON.stringify({ name: 'fixture', version: '0.0.0' }));
  await copyMirrorFile('.claude/ukit/index/route-catalog.mjs');
  await copyMirrorFile('.claude/ukit/index/lane-signals.mjs');
  await copyMirrorFile('.claude/ukit/index/route-resolver.mjs');
  // M1: the execution-contract table is a static sibling import of the resolver.
  await copyMirrorFile('.claude/ukit/index/execution-contracts.mjs');
  // Re-exported semantics are part of the resolver's static dependency closure.
  await copyMirrorFile('.claude/ukit/index/publication-intent.mjs');
  // BL-013: route-resolver.mjs statically imports the history extractor —
  // without the sibling the resolver import fails and fields degrade to null.
  await copyMirrorFile('.claude/ukit/index/session-history-extractor.mjs');
  await copyMirrorFile('.claude/ukit/index/tier-selection.mjs');
  await copyMirrorFile('.claude/ukit/index/lib/index-core.mjs');
  await copyMirrorFile('.claude/ukit/index/lib/semantic-lane.mjs');
  // route-resolver.mjs statically imports lib/native.mjs (ExecutionPlan native capability).
  await copyMirrorFile('.claude/ukit/index/lib/native.mjs');
  // native.mjs statically imports ./impact.mjs (computeImpact).
  await copyMirrorFile('.claude/ukit/index/lib/impact.mjs');
  // index-core.mjs statically imports ./polyglot-imports.mjs (5.1.2 polyglot import graph).
  await copyMirrorFile('.claude/ukit/index/lib/polyglot-imports.mjs');
  await copyMirrorFile('.claude/ukit/index/lib/file-facts.mjs');
  // The one copy of the small helpers every index script shares.
  await copyMirrorFile('.claude/ukit/index/lib/kit.mjs');
  // index-core.mjs → runtime/token-utils.mjs → async-lock chain: without the
  // runtime dir the resolver import fails and fields degrade to null.
  const runtimeDir = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
  for (const entry of await fs.readdir(runtimeDir)) {
    if (entry.endsWith('.mjs')) {
      await copyMirrorFile(`.claude/ukit/runtime/${entry}`);
    }
  }
  await writeFixtureFile(
    '.ukit/storage/config.json',
    JSON.stringify({
      routing: {
        routeSchema: { stage: 'default' },
        rigor: { stage: 'default' },
        fastPath: { stage: 'default' },
        escalation: { stage: 'default' },
      },
      continuity: { resumableRun: { stage: 'shadow' } },
      // buildDefaultRuntimeConfig ships decisionPlane enabled/default — keep the
      // hook fixture identical so decisionShadow doesn't diverge hook-vs-helper.
      decisionPlane: { enabled: true, stage: 'default' },
    }),
  );
  for (const row of M03_ROWS) {
    if (row.targetFile && row.targetFile !== 'package.json') {
      await writeFixtureFile(row.targetFile);
    }
  }
  await seedAllCatalogSkills();
}

function runHook(input) {
  return execFileSync(SKILL_ROUTER_HOOK, [], {
    cwd: tmpDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    input: JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function readHookState() {
  const raw = await fs.readFile(
    path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
    'utf8',
  );
  return JSON.parse(raw);
}

// The zero-divergence contract: every resolver field the task names must be
// identical between the hook state and the canonical helper path.
const RESOLVER_FIELDS = ['rigor', 'fastPath', 'riskFloor', 'resumable', 'decisionShadow'];

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-resolver-'));
  await seedHookProject();
});

afterEach(async () => {
  // Hook children spawn detached writers (decision shadow, run state) that can still be
  // creating files under .ukit/storage when cleanup starts; retry instead of racing them.
  await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
});

describe('M03 6-row corpus — hook-vs-helper zero divergence', () => {
  it('hook route state carries the resolver fields identical to the canonical route', async () => {
    const runtimeConfig = stageOnConfig();
    const divergences = [];

    for (const row of M03_ROWS) {
      const hookOutput = runHook({
        prompt: row.prompt,
        session_id: `m03-${row.name.replace(/\s+/g, '-')}`,
        tool_input: row.targetFile ? { file_path: row.targetFile } : {},
      });
      expect(hookOutput, row.name).toContain('[ukit-skill-router]');

      const state = await readHookState();
      const summary = state.routeSummary ?? {};

      const helperRoute = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: row.prompt,
        targetFile: row.targetFile,
        runtimeConfig,
      });
      const helperSummary = helperRoute.routeSummary ?? {};

      // Resolver inputs must be the same route — a mode divergence would make
      // the field comparison meaningless, so report it as its own line.
      if (summary.executionMode !== helperSummary.executionMode) {
        divergences.push(`${row.name}: executionMode hook=${summary.executionMode} helper=${helperSummary.executionMode}`);
      }
      for (const field of RESOLVER_FIELDS) {
        expect(
          summary[field],
          `${row.name}: hook state missing resolver field ${field}`,
        ).not.toBeUndefined();
        expect(summary[field], `${row.name}: ${field}`).toEqual(helperSummary[field]);
      }
    }

    expect(divergences).toEqual([]);
  }, 30000);
});

describe('deriveRouteFields — high-risk signals', () => {
  const config = stageOnConfig();

  it('auth prompts raise the floor with security-sensitive', async () => {
    const fields = deriveRouteFields({
      promptText: 'fix the auth token validation in the login endpoint',
      targetFile: 'src/api/auth/login.js',
      executionMode: 'find-cause',
      config,
    });
    expect(fields.riskFloor.floor).toBe('high-risk');
    expect(fields.riskFloor.codes).toContain('security-sensitive');
    expect(fields.escalationTriggers).toContain('security-sensitive');
  });

  it('schema-migration prompts raise the floor with schema-change', async () => {
    const fields = deriveRouteFields({
      promptText: 'add the migration for the new sessions table',
      targetFile: 'src/db/migrations/002_init.sql',
      executionMode: 'local-fix',
      config,
    });
    expect(fields.riskFloor.floor).toBe('high-risk');
    expect(fields.riskFloor.codes).toContain('schema-change');
    expect(fields.escalationTriggers).toContain('schema-change');
  });

  it('the re-exported surface and the canonical resolver module are the same derivation', async () => {
    const input = {
      promptText: 'fix the auth token validation in the login endpoint',
      targetFile: 'src/api/auth/login.js',
      executionMode: 'find-cause',
      config,
    };
    // deriveRouteFields imported through taskRouting.js (the name consumers
    // keep) and through routeResolver.js (the module) must be identical.
    expect(deriveRouteFields(input)).toEqual(routeResolver.deriveRouteFields(input));
  });
});

describe('deriveRouteFields — empty input defaults', () => {
  it('empty prompt/command produce the documented defaults', () => {
    const fields = deriveRouteFields({ promptText: '', commandText: '', config: stageOnConfig() });
    expect(fields.rigor).toBeNull();
    expect(fields.riskFloor.floor).toBe('none');
    expect(fields.riskFloor.codes).toEqual([]);
    expect(fields.fastPath.eligible).toBe(false);
    expect(fields.escalationTriggers).toEqual([]);
    expect(fields.resumable.stage).toBe('shadow');
    expect(fields.decisionShadowFields.stage).toBe('default');
  });

  it('empty input resolves identically through the mirror module', async () => {
    const mirror = await loadMirrorResolver();
    const config = stageOnConfig();
    const input = { promptText: '', commandText: '', config };
    expect(mirror.deriveRouteFields(input)).toEqual(deriveRouteFields(input));
  });
});

describe('deriveRouteFields — fast-path eligibility boundary', () => {
  const config = stageOnConfig();
  const base = {
    promptText: 'rename the label',
    targetFile: 'src/pages/AdminHome.js',
    // local-fix carries 'targeted-if-covered' — eligibility needs a bounded
    // verification command; tiny-fix's policy is 'minimal-or-targeted'.
    verificationRecommendation: { commands: ['npm test -- tests/x.test.js'] },
    config,
  };

  it('tiny-fix/local-fix are eligible; shared-edit is not', () => {
    const tinyFix = deriveRouteFields({ ...base, executionMode: 'tiny-fix' });
    expect(tinyFix.fastPath.eligible).toBe(true);
    expect(tinyFix.fastPath.suppressed).toEqual(['design', 'smart', 'subagents', 'broad-verify']);

    const localFix = deriveRouteFields({ ...base, executionMode: 'local-fix' });
    expect(localFix.fastPath.eligible).toBe(true);

    const sharedEdit = deriveRouteFields({ ...base, executionMode: 'shared-edit' });
    expect(sharedEdit.fastPath.eligible).toBe(false);
    expect(sharedEdit.fastPath.suppressed).toEqual([]);
  });

  it('a high-risk floor blocks fast-path even on an eligible lane', () => {
    const fields = deriveRouteFields({
      ...base,
      executionMode: 'tiny-fix',
      riskSignals: ['security-sensitive'],
    });
    expect(fields.riskFloor.floor).toBe('high-risk');
    expect(fields.riskFloor.codes).toEqual(['security-sensitive', 'explicit-local-target']);
    expect(fields.fastPath.eligible).toBe(false);
  });

  it('invalid riskSignals entries are ignored; the table order is preserved', () => {
    const fields = deriveRouteFields({
      ...base,
      executionMode: 'tiny-fix',
      riskSignals: ['bogus-code', 'shared-impact', 'shared-impact'],
    });
    expect(fields.riskFloor.floor).toBe('high-risk');
    expect(fields.riskFloor.codes).toEqual(
      ['shared-impact', 'explicit-local-target'].filter((code) => ROUTE_RISK_REASON_CODES.includes(code)),
    );
  });
});

// C91-022 (W3-TR1/TR2): mid-path api/ segments earn the public-contract floor,
// and the fast-path shared-impact veto consults the same target that earned the
// "local" check (primaryTargets[0] when no explicit targetFile is known).
describe('deriveRouteFields — api floor + fast-path veto consistency', () => {
  const config = stageOnConfig();

  it('a mid-path api/ segment earns the public-contract floor', () => {
    const fields = deriveRouteFields({
      promptText: 'rename the handler',
      targetFile: 'src/v2/api/users.js',
      executionMode: 'local-fix',
      config,
    });
    expect(fields.riskFloor.floor).toBe('high-risk');
    expect(fields.riskFloor.codes).toContain('public-contract');
  });

  it('a shared-impact primaryTarget trips the same veto that grants locality', () => {
    const fields = deriveRouteFields({
      promptText: 'rename the label',
      targetFile: null,
      executionMode: 'tiny-fix',
      verificationRecommendation: { commands: ['npm test -- tests/x.test.js'] },
      contextPreview: { primaryTargets: ['.claude/hooks/skill-router.sh'] },
      config,
    });
    expect(fields.fastPath.eligible).toBe(false);
    expect(fields.fastPath.suppressed).toEqual([]);
  });

  it('a local primaryTarget still fast-paths (unchanged)', () => {
    const fields = deriveRouteFields({
      promptText: 'rename the label',
      targetFile: null,
      executionMode: 'tiny-fix',
      verificationRecommendation: { commands: ['npm test -- tests/x.test.js'] },
      contextPreview: { primaryTargets: ['src/pages/AdminHome.js'] },
      config,
    });
    expect(fields.fastPath.eligible).toBe(true);
    expect(fields.fastPath.suppressed).toEqual(['design', 'smart', 'subagents', 'broad-verify']);
  });
});

describe('deriveRouteFields — stage gating stays byte-identical when off', () => {
  const allOffConfig = () => ({
    ...buildDefaultRuntimeConfig(),
    routing: {
      routeSchema: { stage: 'off' },
      rigor: { stage: 'off' },
      fastPath: { stage: 'off' },
      escalation: { stage: 'off' },
    },
    continuity: { resumableRun: { stage: 'off' } },
    decisionPlane: { enabled: false },
  });

  it('all stages off → advisory fields collapse to stage-off shape', () => {
    const fields = deriveRouteFields({
      promptText: 'fix the auth token validation',
      targetFile: 'src/api/auth/login.js',
      executionMode: 'find-cause',
      config: allOffConfig(),
    });
    expect(fields.rigor).toBeNull();
    expect(fields.fastPath).toBeNull();
    expect(fields.riskFloor).toBeNull();
    expect(fields.escalationTriggers).toEqual([]);
    expect(fields.resolved).toBeNull();
    expect(fields.resumable.stage).toBe('off');
    expect(fields.decisionShadowFields.stage).toBe('off');
  });

  it('resolved carries the C01 groups only when routeSchema stage is on', () => {
    const fields = deriveRouteFields({
      promptText: 'fix the typo in the label',
      targetFile: 'src/pages/AdminHome.js',
      executionMode: 'local-fix',
      config: stageOnConfig(),
    });
    expect(fields.resolved).not.toBeNull();
    expect(fields.resolved.execution.mode).toBe('local-fix');
    expect(fields.resolved.execution.riskFloor).toBe('none');
    expect(fields.resolved.intent.kind).toBe('mutation');
    expect(fields.resolved.escalation.triggers).toEqual(fields.escalationTriggers);
  });
});

describe('BL-017 — new question families registered', () => {
  const NEW_FAMILIES = [
    'playbook-select',
    'review-trigger',
    'cross-check-depth',
    'laneDeepening',
    'verificationDepth',
    // BL-019 (SPEC FR-001): measured-tier A/B question — same inherited
    // shadow stage via resolveDecisionFamilyStage.
    'tier-selection',
  ];
  const NEW_DECISION_KEYS = [
    'playbook.select.v1',
    'review.trigger.v1',
    'crosscheck.depth.v1',
    'lane.deepening.v1',
    'verification.depth.v1',
    'tier.selection.v1',
  ];

  it('each new family is registered with a deterministic candidate set (case 2)', () => {
    const byFamily = new Map(
      routeResolver.ROUTE_SHADOW_QUESTIONS.map((q) => [q.family, q]),
    );
    for (const [index, family] of NEW_FAMILIES.entries()) {
      const question = byFamily.get(family);
      expect(question, `family ${family} missing`).toBeTruthy();
      expect(question.decisionKey).toBe(NEW_DECISION_KEYS[index]);
      expect(Array.isArray(question.candidates)).toBe(true);
      expect(question.candidates.length).toBeGreaterThanOrEqual(3);
      expect(
        question.candidates.every((c) => typeof c === 'string' && c.length > 0),
      ).toBe(true);
    }
    const shadowOn = buildDefaultRuntimeConfig({
      decisionPlane: { enabled: true, stage: 'shadow' },
    });
    const keys = routeResolver
      .buildShadowDecisionQuestions(shadowOn)
      .map((q) => q.decisionKey);
    for (const key of NEW_DECISION_KEYS) {
      expect(keys).toContain(key);
    }
  });

  it('family stage gating: off drops the question, shadow keeps it (case 6)', () => {
    const config = buildDefaultRuntimeConfig({
      decisionPlane: {
        enabled: true,
        stage: 'shadow',
        families: { verificationDepth: { stage: 'off' } },
      },
    });
    const keys = routeResolver
      .buildShadowDecisionQuestions(config)
      .map((q) => q.decisionKey);
    expect(keys).not.toContain('verification.depth.v1');
    expect(keys).toContain('lane.deepening.v1');

    const familyOn = buildDefaultRuntimeConfig({
      decisionPlane: {
        enabled: true,
        stage: 'off',
        families: { laneDeepening: { stage: 'shadow' } },
      },
    });
    const keysOn = routeResolver
      .buildShadowDecisionQuestions(familyOn)
      .map((q) => q.decisionKey);
    expect(keysOn).toEqual(['lane.deepening.v1']);

    // Stage map exposes every registered family, new ones included.
    const fields = deriveRouteFields({
      promptText: 'fix the guard',
      config: buildDefaultRuntimeConfig({
        decisionPlane: { enabled: true, stage: 'shadow' },
      }),
    });
    for (const family of NEW_FAMILIES) {
      expect(fields.decisionShadowFields.familyStages[family]).toBe('shadow');
    }
  });

  it('canonical ↔ mirror: identical ROUTE_SHADOW_QUESTIONS + stage defaults (case 8)', async () => {
    const mirror = await loadMirrorResolver();
    expect(mirror.ROUTE_SHADOW_QUESTIONS).toEqual(
      routeResolver.ROUTE_SHADOW_QUESTIONS,
    );
    const config = buildDefaultRuntimeConfig({
      decisionPlane: { enabled: true, stage: 'shadow' },
    });
    const canonicalFields = deriveRouteFields({ promptText: 'x', config });
    const mirrorFields = mirror.deriveRouteFields({ promptText: 'x', config });
    expect(mirrorFields.decisionShadowFields).toEqual(
      canonicalFields.decisionShadowFields,
    );
  });
});

describe('BL-019 — measuredTier route emission', () => {
  async function seedTierMap(doc) {
    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, 'tier-map.json'), JSON.stringify(doc));
  }

  // byMode covers every lane the fixtures may route to (the canonical
  // resolver's mode pick varies with prompt phrasing).
  function tierMapDoc({ decision = 'promote', byMode = {
    'local-fix': 'lite',
    'find-cause': 'lite',
    'local-build': 'lite',
    'tiny-fix': 'lite',
  } } = {}) {
    return {
      version: 1,
      derivedAt: new Date().toISOString(),
      joinedRoutes: 80,
      agreement: 0.86,
      decision,
      byMode,
    };
  }

  it('promote map → routeSummary.measuredTier set and modelTier follows the measured map', async () => {
    await seedTierMap(tierMapDoc());
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix the guard: add a one-line null check to fileOps.js',
      targetFile: 'src/core/fileOps.js',
      runtimeConfig: stageOnConfig(),
    });
    // The canonical contract gains modelTier only under promotion — additive.
    expect(route.routeSummary.measuredTier).toBe('lite');
    expect(route.routeSummary.executionContract?.modelTier).toBe('lite');
  });

  it('hold map → measuredTier stays null and the static map stays authoritative', async () => {
    await seedTierMap(tierMapDoc({ decision: 'hold' }));
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix the guard: add a one-line null check to fileOps.js',
      targetFile: 'src/core/fileOps.js',
      runtimeConfig: stageOnConfig(),
    });
    expect(route.routeSummary.measuredTier).toBeNull();
    // Hold must never fabricate a tier: no measured pick lands on the route.
    expect(route.routeSummary.executionContract?.modelTier ?? null).not.toBe('lite');
  });

  it('no artifact → measuredTier:null on the route, never throws (case 8 regression)', async () => {
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix the guard: add a one-line null check to fileOps.js',
      targetFile: 'src/core/fileOps.js',
      runtimeConfig: stageOnConfig(),
    });
    expect(route.routeSummary).toHaveProperty('measuredTier', null);
    expect(route.routeSummary.executionContract?.modelTier ?? null).not.toBe('lite');
  });

  it('hook route state carries the same measuredTier the helper path emits', async () => {
    await seedTierMap(tierMapDoc());
    const row = M03_ROWS[1]; // 'local guard' → local-fix
    const hookOutput = runHook({
      prompt: row.prompt,
      session_id: 'bl019-measured',
      tool_input: { file_path: row.targetFile },
    });
    expect(hookOutput).toContain('[ukit-skill-router]');
    const state = await readHookState();
    expect(state.routeSummary?.measuredTier).toBe('lite');
    expect(state.routeSummary?.executionContract?.modelTier).toBe('lite');

    const helperRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: row.prompt,
      targetFile: row.targetFile,
      runtimeConfig: stageOnConfig(),
    });
    expect(helperRoute.routeSummary.measuredTier).toBe(state.routeSummary.measuredTier);
  }, 30000);
});
