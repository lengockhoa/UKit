import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import {
  deriveTaskRoute,
  buildRouteSummary,
  checkWorklogBudget,
  deriveFastPath,
  deriveRiskFloor,
  resolveRouteSchemaStage,
  resolveRouteStage,
  ROUTE_RISK_REASON_CODES,
  WORKFLOW_POLICIES,
} from '../../src/index/taskRouting.js';
import { ORCHESTRATION_LADDER_CASES } from '../fixtures/orchestrationLadderCases.js';

let tmpDir;

async function createSkill(skillName) {
  const skillDir = path.join(tmpDir, '.claude', 'skills', skillName);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), `# ${skillName}\n`, 'utf8');
}

async function createRouteFixtureFile(relativePath, contents = 'export default true;\n') {
  const absolutePath = path.join(tmpDir, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

async function buildOrchestrationLadderFixtureProject() {
  await fs.writeFile(
    path.join(tmpDir, 'package.json'),
    JSON.stringify({
      packageManager: 'yarn@1.22.22',
      scripts: {
        test: 'vitest',
        lint: 'eslint .',
        typecheck: 'tsc --noEmit',
      },
    }, null, 2),
    'utf8',
  );

  await createRouteFixtureFile('src/core/fileOps.js', 'export function writeFileAtomic(input) { return input; }\n');
  await createRouteFixtureFile('src/core/applyPlan.js', 'export function applyPlan(plan) { return plan; }\n');
  await createRouteFixtureFile('src/pages/AdminHome.js', 'export function AdminHome() { return true; }\n');
  await createRouteFixtureFile('src/api/auth/login.js', 'export async function login() { return { ok: true }; }\n');
  await createRouteFixtureFile('.claude/hooks/skill-router.sh', '#!/bin/bash\necho skill-router\n');
  await createRouteFixtureFile('template_project/.claude/ukit/runtime/reinject-context.mjs', 'export function reinject() { return true; }\n');
  await createRouteFixtureFile('template_project/.claude/ukit/index/route-task.mjs', 'export function routeTask() { return true; }\n');
  await createRouteFixtureFile('template_project/ukit/storage/config.json', '{ "version": "1.4.2" }\n');

  await buildCodeIndex({ rootDir: tmpDir });
}

// Fast-tests: the ladder fixture (files + code index) is identical for every test that seeds it, so it is
// built once per file and copied (timestamps kept, so index freshness checks see the same state) into
// each test's own tmpDir. Each test still owns an isolated copy; nothing is shared mutable state.
let ladderTemplateDir = null;
async function seedOrchestrationLadderFixtureProject() {
  if (!ladderTemplateDir) {
    const target = tmpDir;
    ladderTemplateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-task-route-ladder-'));
    tmpDir = ladderTemplateDir;
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
    try { await buildOrchestrationLadderFixtureProject(); } finally { tmpDir = target; }
  }
  await fs.cp(ladderTemplateDir, tmpDir, { recursive: true, preserveTimestamps: true, force: true });
}

afterAll(async () => {
  if (ladderTemplateDir) await fs.rm(ladderTemplateDir, { recursive: true, force: true });
});

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-task-route-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('deriveTaskRoute', () => {
  it('keeps a golden execution ladder pack aligned with the intended rung selection contract', async () => {
    await seedOrchestrationLadderFixtureProject();

    for (const testCase of ORCHESTRATION_LADDER_CASES) {
      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: testCase.prompt,
        targetFile: testCase.targetFile,
        commandNamespace: '.codex',
      });

      expect(route.routingContext.executionMode, testCase.name).toBe(testCase.expectedMode);
      expect(route.routeSummary.executionMode, testCase.name).toBe(testCase.expectedMode);
      expect(route.routeSummary.approachSelector?.executionMode, testCase.name).toBe(testCase.expectedMode);
    }
  });

  it('biases to the safer adjacent rung when a shared implementation request also asks for impact mapping', async () => {
    await seedOrchestrationLadderFixtureProject();

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Add a small shared runtime change and inspect impact across all affected adapters first',
      targetFile: 'template_project/ukit/storage/config.json',
      commandNamespace: '.codex',
    });

    expect(route.routingContext.executionMode).toBe('map-impact');
    expect(route.routeSummary.approachSelector?.competingMode).toBe('shared-edit');
  });

  it('returns a degraded route when index artifacts cannot be read', async () => {
    await createSkill('testing-quality');
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.cache', 'index'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/app.js'), 'export function app() { return true; }\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, '.cache', 'index', 'files.json'), '{ broken json', 'utf8');

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Add tests for app',
      targetFile: 'src/app.js',
    });

    expect(route.activeSkills.map((item) => item.id)).toContain('testing-quality');
    expect(route.routingContext.taskType).toBe('simple');
    expect(route.degradedWarnings[0]).toContain('resolve-context failed');
    expect(route.contextRecommendation).toBeNull();
    expect(route.verificationRecommendation).toBeNull();
  });

  it('parses index artifacts once per unchanged fingerprint, not once per routed prompt', async () => {
    await createSkill('testing-quality');
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.cache', 'index'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/app.js'), 'export function app() { return true; }\n', 'utf8');
    // Sentinel artifact: only the health probe JSON-parses arbitrary *.json
    // files — resolveContext loads named artifacts, so readFile calls on this
    // path isolate probe passes exactly.
    const sentinelPath = path.join(tmpDir, '.cache', 'index', 'zz-probe-sentinel.json');
    await fs.writeFile(sentinelPath, '{ "ok": true }\n', 'utf8');

    const readSpy = vi.spyOn(fs, 'readFile');
    try {
      for (let i = 0; i < 10; i += 1) {
        await deriveTaskRoute({
          rootDir: tmpDir,
          promptText: 'Add tests for app',
          targetFile: 'src/app.js',
        });
      }
    } finally {
      const sentinelReads = readSpy.mock.calls
        .filter(([filePath]) => String(filePath) === sentinelPath)
        .length;
      readSpy.mockRestore();
      expect(sentinelReads).toBe(1);
    }
  });
  it('routes prompt + target into matching skills, indexed context, and a targeted next verification step', async () => {
    await createSkill('debugging-toolkit');
    await createSkill('testing-quality');
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe(true));\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix failing AdminHome test and add coverage',
      targetFile: 'src/pages/AdminHome.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual([
      'testing-quality',
      'debugging-toolkit',
    ]);
    expect(route.contextRecommendation.command).toContain('node .codex/ukit/index/resolve-context.mjs');
    expect(route.contextRecommendation.preview.relatedTests).toContain('tests/pages/AdminHome.test.js');
    expect(route.verificationRecommendation.executionPolicy.policyMode).toBe('auto-run-targeted');
    expect(route.nextAction.type).toBe('run-primary-verification');
    expect(route.nextAction.command).toBe('yarn test tests/pages/AdminHome.test.js');
    expect(route.routeSummary).not.toHaveProperty('nextAction');
    expect(route.routeSummary).not.toHaveProperty('taskType');
    expect(route.routeSummary).not.toHaveProperty('skillIds');
    expect(route.routeSummary).not.toHaveProperty('skillPaths');
    expect(route.routeSummary).not.toHaveProperty('primaryTargets');
    expect(route.routeSummary).not.toHaveProperty('relatedTests');
    expect(route.routeSummary).not.toHaveProperty('styleFiles');
    expect(route.routeSummary).not.toHaveProperty('verificationMode');
    expect(route.routeSummary.policyMode).toBe('auto-run-targeted');
    expect(route.routeSummary.nextActionType).toBe('run-primary-verification');
    expect(route.routeSummary.nextActionCommand).toBe('yarn test tests/pages/AdminHome.test.js');
    expect(route.routeSummary.primaryCommands).toEqual(['yarn test tests/pages/AdminHome.test.js']);
    expect(route.routeSummary.fallbackCommands).toEqual(['yarn lint', 'yarn typecheck']);
  });

  it('asks for confirmation when risky broad verification cannot be localized by the index (conservative autonomy; G22: balanced runs it — taskRoutingAutonomy.test.js)', async () => {
    await createSkill('discover-security');
    await fs.mkdir(path.join(tmpDir, 'src/auth'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/auth/tokenStore.js'),
      `export function readToken() { return 'token'; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Review auth token permission flow',
      targetFile: 'src/auth/tokenStore.js',
      commandNamespace: '.codex',
      autonomyLevel: 'conservative',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['discover-security']);
    expect(route.verificationRecommendation.executionPolicy.policyMode).toBe('confirm-then-broad');
    expect(route.nextAction.type).toBe('ask-user-confirmation');
    expect(route.nextAction.reason).toContain('broad verification');
    expect(route.nextAction).not.toHaveProperty('helperCommand');
    expect(route.routeSummary.helperHint).toBe('verify-context.mjs target=src/auth/tokenStore.js type=non-trivial');
    expect(route.routeSummary.policyMode).toBe('confirm-then-broad');
    expect(route.routeSummary.nextActionType).toBe('ask-user-confirmation');
    expect(route.routeSummary.nextActionCommand).toBeNull();
    expect(route.routeSummary.primaryCommands).toEqual(['yarn test']);
    expect(route.routeSummary.fallbackCommands).toEqual(['yarn lint']);
  });

  it('expands Vietnamese route signals into the matching review and security skills', async () => {
    await createSkill('code-review');
    await createSkill('discover-security');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/sessionGate.js'),
      `export function sessionGate() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Kiểm tra thay đổi xác thực đăng nhập và quyền truy cập',
      targetFile: 'src/core/sessionGate.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual([
      'code-review',
      'discover-security',
    ]);
    expect(route.routingContext.taskType).toBe('non-trivial');
  });

  it('keeps context-only helper lanes compact instead of embedding full resolver commands in the route summary', async () => {
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix this writeFileAtomic EACCES bug',
      targetFile: 'src/core/fileOps.js',
      commandNamespace: '.codex',
    });

    expect(route.nextAction.type).toBe('pull-indexed-context');
    expect(route.nextAction.command).toContain('node .codex/ukit/index/resolve-context.mjs');
    expect(route.nextAction).not.toHaveProperty('helperCommand');
    expect(route.routeSummary.nextActionType).toBe('pull-indexed-context');
    expect(route.routeSummary.nextActionCommand).toBeNull();
    expect(route.routeSummary.helperHint).toBe('resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(route.routeSummary.line).not.toContain('next=');
    expect(route.routeSummary.line).not.toContain('helper=');
    expect(route.routeSummary.line).not.toContain('mode=');
    expect(route.routeSummary.line).not.toContain('node .codex/ukit/index/resolve-context.mjs');
  });

  it('adds an anchor-required edit guard hint for installed shared-risk runtime targets', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'hooks'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'hooks', 'skill-router.sh'), '#!/bin/bash\n', 'utf8');

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Change a small label in this hook',
      targetFile: '.claude/hooks/skill-router.sh',
    });

    expect(route.routeSummary.editGuardHint).toBe('anchor-required');
    expect(route.routeSummary.line).toContain('editGuard=anchor-required');
  });

  it('loads the hidden duraone skill when DuraOne-specific prompt or file signals appear', async () => {
    await createSkill('duraone');
    await fs.mkdir(path.join(tmpDir, 'FE_DuraOne', 'src', 'composables'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Làm theo kiểu của thằng duraone cho agreement composable này',
      targetFile: 'FE_DuraOne/src/composables/useAgreement.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toContain('duraone');
  });

  it('auto-routes frontend-vue, backend-api, and postgres skills from stack-specific prompt + file signals', async () => {
    await createSkill('frontend-vue');
    await createSkill('backend-api');
    await createSkill('postgres');
    await createSkill('testing-quality');
    await createSkill('debugging-toolkit');
    await createSkill('code-review');

    await fs.mkdir(path.join(tmpDir, 'src', 'composables'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'api', 'auth'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'SQL', 'qas', 'view'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'api', 'auth', 'login.js'),
      `export async function login() { return { ok: true }; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'SQL', 'qas', 'view', 'v_agreement.sql'),
      'select 1;\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const frontendRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Add targeted tests for this Nuxt composable',
      targetFile: 'src/composables/useAgreement.js',
      commandNamespace: '.codex',
    });
    expect(frontendRoute.activeSkills.map((item) => item.id)).toEqual([
      'frontend-vue',
      'testing-quality',
    ]);

    const backendRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix this API endpoint login bug',
      targetFile: 'src/api/auth/login.js',
      commandNamespace: '.codex',
    });
    expect(backendRoute.activeSkills.map((item) => item.id)).toEqual([
      'backend-api',
      'debugging-toolkit',
    ]);

    const sqlRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Review this PostgreSQL view optimization',
      targetFile: 'SQL/qas/view/v_agreement.sql',
      commandNamespace: '.codex',
    });
    expect(sqlRoute.activeSkills.map((item) => item.id)).toEqual([
      'postgres',
      'code-review',
    ]);
  });

  it('auto-routes generic frontend work to frontend and generic implementation work to delivery', async () => {
    await createSkill('frontend');
    await createSkill('delivery');
    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'CheckoutCard.jsx'),
      `export function CheckoutCard() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'lib', 'invoiceExport.js'),
      `export function invoiceExport() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const frontendRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Polish this UI component accessibility and responsive layout',
      targetFile: 'src/components/CheckoutCard.jsx',
      commandNamespace: '.codex',
    });
    expect(frontendRoute.activeSkills.map((item) => item.id)).toContain('frontend');

    const deliveryRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Implement invoice export feature end to end',
      targetFile: 'src/lib/invoiceExport.js',
      commandNamespace: '.codex',
    });
    expect(deliveryRoute.activeSkills.map((item) => item.id)).toEqual(['delivery']);
  });

  it('auto-routes docker packaging work without forcing end users to name a Docker skill', async () => {
    await createSkill('docker-packaging');
    await createSkill('frontend');
    await createSkill('backend-api');

    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'App.jsx'),
      `export function App() { return null; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Package this React app into Docker with a Dockerfile and docker compose setup',
      targetFile: 'src/components/App.jsx',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual([
      'docker-packaging',
      'frontend',
    ]);
  });

  it('keeps docker compose targets on the standalone docker lane instead of forcing indexed context', async () => {
    await createSkill('docker-packaging');
    await fs.writeFile(
      path.join(tmpDir, 'compose.yaml'),
      'services:\n  web:\n    build: .\n',
      'utf8',
    );

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Create a production docker compose package for this app',
      targetFile: 'compose.yaml',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['docker-packaging']);
    expect(route.contextRecommendation).toBeNull();
    expect(route.verificationRecommendation).toBeNull();
    expect(route.nextAction.type).toBe('read-skill-instructions');
  });

  it('keeps indexed context enabled for prompt-only docker work when a code skill is also routed', async () => {
    await createSkill('docker-packaging');
    await createSkill('frontend');
    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'App.jsx'),
      `export function App() { return null; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Build a Dockerfile and package this frontend UI into Docker for production deployment',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual([
      'docker-packaging',
      'frontend',
    ]);
    expect(route.contextRecommendation).not.toBeNull();
    expect(route.contextRecommendation.preview).not.toBeNull();
    expect(route.nextAction.type).toBe('pull-indexed-context');
    expect(route.routeSummary.helperHint).toBe('resolve-context.mjs type=simple');
  });

  it('auto-routes webapp-testing, systematic-debugging, and research when the prompt clearly asks for them', async () => {
    await createSkill('webapp-testing');
    await createSkill('systematic-debugging');
    await createSkill('research');
    await createSkill('testing-quality');
    await createSkill('debugging-toolkit');
    await createSkill('frontend');

    await fs.mkdir(path.join(tmpDir, 'e2e'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'e2e', 'checkout.spec.ts'),
      `test('checkout', async () => {});\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'core', 'session.js'),
      `export function createSession() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'App.jsx'),
      `export function App() { return null; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const webappRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Use Playwright to verify the checkout flow in the local webapp and capture a screenshot',
      targetFile: 'e2e/checkout.spec.ts',
      commandNamespace: '.codex',
    });
    expect(webappRoute.activeSkills.map((item) => item.id)).toContain('webapp-testing');

    const rootCauseRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Trace this deep stack trace back to the original trigger and find the root cause',
      targetFile: 'src/core/session.js',
      commandNamespace: '.codex',
    });
    expect(rootCauseRoute.activeSkills.map((item) => item.id)).toContain('systematic-debugging');

    const researchRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Research and compare TanStack Query vs SWR for this frontend stack using real-world examples',
      targetFile: 'src/components/App.jsx',
      commandNamespace: '.codex',
    });
    expect(researchRoute.activeSkills.map((item) => item.id)).toContain('research');
  });

  it('auto-routes sql optimization, uiux design, and static canvas design skills from explicit prompts', async () => {
    await createSkill('sql-optimization-patterns');
    await createSkill('postgres');
    await createSkill('uiux');
    await createSkill('frontend');
    await createSkill('canvas-design');

    await fs.mkdir(path.join(tmpDir, 'SQL', 'reporting'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'SQL', 'reporting', 'slow_orders.sql'),
      'select * from orders;\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'pages', 'LandingPage.jsx'),
      `export function LandingPage() { return null; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const sqlRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Use EXPLAIN ANALYZE to tune this slow Postgres query and eliminate the Seq Scan with better index tuning',
      targetFile: 'SQL/reporting/slow_orders.sql',
      commandNamespace: '.codex',
    });
    expect(sqlRoute.activeSkills.map((item) => item.id)).toEqual([
      'sql-optimization-patterns',
      'postgres',
    ]);

    const frontendDesignRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Build a premium landing page with a pixel-perfect hero, strong visual direction, and design system polish',
      targetFile: 'src/pages/LandingPage.jsx',
      commandNamespace: '.codex',
    });
    expect(frontendDesignRoute.activeSkills.map((item) => item.id)).toEqual([
      'uiux',
      'frontend',
    ]);

    const canvasRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Create a museum-quality poster as a static PNG artwork for this launch campaign',
      commandNamespace: '.codex',
    });
    expect(canvasRoute.activeSkills.map((item) => item.id)).toEqual(['canvas-design']);
  });

  it('auto-routes executing-plans, file-organizer, pdf, and pptx from explicit task prompts', async () => {
    await createSkill('executing-plans');
    await createSkill('subagent-driven-development');
    await createSkill('file-organizer');
    await createSkill('pdf');
    await createSkill('pptx');

    await fs.mkdir(path.join(tmpDir, 'plans'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'incoming'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'slides'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'plans', 'checkout-rollout.md'),
      '# Checkout rollout plan\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'incoming', 'application.pdf'),
      'fake pdf bytes\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'slides', 'quarterly-review.pptx'),
      'fake pptx bytes\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const plansRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Execute this plan in controlled batches and report back at review checkpoints',
      targetFile: 'plans/checkout-rollout.md',
      commandNamespace: '.codex',
    });
    expect(plansRoute.activeSkills.map((item) => item.id)).toEqual(['executing-plans']);
    expect(plansRoute.routeSummary.delegateHint).toBe('subagent-driven-development');

    const organizerRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Help me organize this messy folder and dedupe duplicate files',
      commandNamespace: '.codex',
    });
    expect(organizerRoute.activeSkills.map((item) => item.id)).toEqual(['file-organizer']);

    const pdfRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fill this PDF form and extract the tables from the report',
      targetFile: 'incoming/application.pdf',
      commandNamespace: '.codex',
    });
    expect(pdfRoute.activeSkills.map((item) => item.id)).toEqual(['pdf']);
    expect(pdfRoute.contextRecommendation).toBeNull();
    expect(pdfRoute.verificationRecommendation).toBeNull();
    expect(pdfRoute.nextAction.type).toBe('read-skill-instructions');
    expect(pdfRoute.routeSummary.nextActionType).toBe('read-skill-instructions');
    expect(pdfRoute.routeSummary.helperHint).toBeNull();

    const pptxRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Update this presentation deck layout and speaker notes in the pptx file',
      targetFile: 'slides/quarterly-review.pptx',
      commandNamespace: '.codex',
    });
    expect(pptxRoute.activeSkills.map((item) => item.id)).toEqual(['pptx']);
  });

  it('suggests bug-debugger delegation only for noisy non-trivial debug lanes, while keeping the next step index-first', async () => {
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src', 'core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'core', 'checkoutWorker.js'),
      `export async function runCheckoutWorker() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Debug this flaky timeout crash stack trace in the checkout worker',
      targetFile: 'src/core/checkoutWorker.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['debugging-toolkit']);
    expect(route.nextAction.type).toBe('pull-indexed-context');
    expect(route.routeSummary.delegateHint).toBe('bug-debugger');
  });

  it('recommends the UKit small-task maintainer for safe queue, compact, and summarization decisions', async () => {
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'UKit cần tự dọn docs/TASKS.md, quyết định compact và summarize docs bằng small model',
      commandNamespace: '.codex',
    });

    expect(route.routeSummary.delegateHint).toBe('ukit-small-task-maintainer');
    expect(route.routeSummary.line).toContain('delegate=ukit-small-task-maintainer');
  });

  it('auto-routes pdf-processing-pro and sharing-skills from explicit specialist prompts', async () => {
    await createSkill('pdf-processing-pro');
    await createSkill('pdf');
    await createSkill('sharing-skills');

    await fs.mkdir(path.join(tmpDir, 'incoming'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills', 'my-skill'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'incoming', 'scanned-invoices.pdf'),
      'fake scanned pdf bytes\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'skills', 'my-skill', 'SKILL.md'),
      '# My skill\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const pdfProRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Build a production-ready batch OCR pipeline for scanned PDFs with validation and robust error handling',
      targetFile: 'incoming/scanned-invoices.pdf',
      commandNamespace: '.codex',
    });
    expect(pdfProRoute.activeSkills.map((item) => item.id)).toEqual(['pdf-processing-pro', 'pdf']);
    expect(pdfProRoute.contextRecommendation).toBeNull();
    expect(pdfProRoute.verificationRecommendation).toBeNull();
    expect(pdfProRoute.nextAction.type).toBe('read-skill-instructions');
    expect(pdfProRoute.routeSummary.nextActionType).toBe('read-skill-instructions');

    const sharingRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Contribute this skill upstream, create a branch, push it, and open a PR to share it',
      targetFile: '.claude/skills/my-skill/SKILL.md',
      commandNamespace: '.codex',
    });
    expect(sharingRoute.activeSkills.map((item) => item.id)).toEqual(['sharing-skills']);
    expect(sharingRoute.contextRecommendation).toBeNull();
    expect(sharingRoute.verificationRecommendation).toBeNull();
    expect(sharingRoute.nextAction.type).toBe('read-skill-instructions');
  });

  it('does not auto-route pdf for debug prompts that only mention a PDF-only parameter error', async () => {
    await createSkill('pdf');
    await createSkill('debugging-toolkit');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'The read failed because a PDF-only parameter was included, so I’ll retry without it. Tôi hay bị lỗi này.',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['debugging-toolkit']);
    expect(route.nextAction.type).toBe('pull-indexed-context');
  });

  it('keeps indexed context enabled when a standalone specialist prompt still targets code files', async () => {
    await createSkill('pdf');
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src', 'pdf'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'pdf', 'parser.js'),
      `export function parsePdf() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix this PDF extraction bug in the parser',
      targetFile: 'src/pdf/parser.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['pdf', 'debugging-toolkit']);
    expect(route.contextRecommendation?.command).toContain('node .codex/ukit/index/resolve-context.mjs');
    expect(route.nextAction.type).toBe('pull-indexed-context');
  });

  it('routes open-ended continuity prompts to next-step without requiring users to name the skill', async () => {
    await createSkill('next-step');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'STATUS.md'), '# Project Status\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Project đang ở đâu, nên làm gì tiếp theo?',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['next-step']);
    expect(route.routingContext.intentMode).toBe('open-ended-status');
    expect(route.contextRecommendation).toBeNull();
    expect(route.verificationRecommendation).toBeNull();
    expect(route.nextAction.type).toBe('read-skill-instructions');
    expect(route.routeSummary.intentMode).toBe('open-ended-status');
  });

  it('routes explicit handoff prompts to the AI handoff file instead of generic status', async () => {
    await createSkill('next-step');
    await createSkill('update-status');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs', 'AI_HANDOFF'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'AI_HANDOFF', 'ACTIVE.md'), '# AI Handoff\n', 'utf8');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'STATUS.md'), '# Project Status\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'ukit:handoff\nTôi muốn brainstorm vài ý tưởng và chia thành task cho AI kế tiếp',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['docs-quality']);
    expect(route.routingContext.intentMode).toBe('handoff');
    expect(route.routeSummary.intentMode).toBe('handoff');
    expect(route.routeSummary.handoffFile).toBe('docs/AI_HANDOFF/ACTIVE.md');
    expect(route.contextRecommendation.preview.primaryTargets).toContain('docs/AI_HANDOFF/ACTIVE.md');
  });

  it('returns no worklog budget warning when WORKLOG is under limits', async () => {
    await createSkill('update-status');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), '# Worklog\n\nSmall file.\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'What should I work on next?',
    });

    expect(route.worklogBudget).toBeDefined();
    expect(route.worklogBudget.overBudget).toBe(false);
    expect(route.worklogBudget.warning).toBeNull();
    expect(route.worklogBudget.lines).toBeLessThan(600);
  });

  it('warns when WORKLOG exceeds line budget', async () => {
    await createSkill('update-status');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    const longContent = '# Worklog\n\n' + Array.from({ length: 610 }, (_, i) => `Line ${i}`).join('\n') + '\n';
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), longContent, 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'What should I work on next?',
    });

    expect(route.worklogBudget.overBudget).toBe(true);
    expect(route.worklogBudget.warning).toBe('worklog-lines-over');
    expect(route.worklogBudget.action).toBe('compact-worklog');
    expect(route.routeSummary.line).toContain('budget=worklog-lines-over');
  });

  it('warns when WORKLOG exceeds entry budget', async () => {
    await createSkill('update-status');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    const entries = Array.from({ length: 35 }, (_, i) =>
      `## 2026-01-${String(i + 1).padStart(2, '0')} — Entry ${i + 1}\n\nDetails.\n`
    ).join('\n');
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), `# Worklog\n\n${entries}`, 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'What should I work on next?',
    });

    expect(route.worklogBudget.overBudget).toBe(true);
    expect(route.worklogBudget.warning).toBe('worklog-entries-over');
    expect(route.worklogBudget.entryCount).toBe(35);
  });

  it('returns safe default when WORKLOG.md does not exist', async () => {
    await createSkill('update-status');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    // No WORKLOG.md written

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'What should I work on next?',
    });

    expect(route.worklogBudget.overBudget).toBe(false);
    expect(route.worklogBudget.lines).toBe(0);
    expect(route.worklogBudget.entryCount).toBe(0);
    expect(route.worklogBudget.warning).toBeNull();
  });

  it('routes explicit session handoff/status updates to update-status', async () => {
    await createSkill('update-status');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'STATUS.md'), '# Project Status\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Wrap up this session and update STATUS.md with current state and next candidates',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['update-status']);
    expect(route.routingContext.intentMode).toBe('status-update');
    expect(route.contextRecommendation).toBeNull();
    expect(route.verificationRecommendation).toBeNull();
    expect(route.nextAction.type).toBe('read-skill-instructions');
    expect(route.routeSummary.intentMode).toBe('status-update');
  });

  it('keeps explicit STATUS.md state updates primary even when an incidental docs target is present', async () => {
    await createSkill('update-status');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'STATUS.md'), '# Project Status\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), '# Worklog\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Wrap up this session and update STATUS.md with current state',
      targetFile: 'docs/WORKLOG.md',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['update-status']);
    expect(route.routingContext.intentMode).toBe('status-update');
    expect(route.contextRecommendation).toBeNull();
  });

  it('keeps direct STATUS.md edits on docs-quality unless the prompt asks for project next-step', async () => {
    await createSkill('next-step');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'STATUS.md'), '# Project Status\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Edit this status template wording',
      targetFile: 'docs/STATUS.md',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['docs-quality']);
    expect(route.routingContext.intentMode).toBe('docs-specific');
  });

  it('keeps STATUS.md template wording edits on docs-quality even when the prompt says update', async () => {
    await createSkill('update-status');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'STATUS.md'), '# Project Status\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Update STATUS.md template wording only',
      targetFile: 'docs/STATUS.md',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['docs-quality']);
    expect(route.routingContext.intentMode).toBe('docs-specific');
  });

  it('routes TASKS.md cleanup to docs-quality so queue pruning is explicit and local', async () => {
    await createSkill('docs-quality');
    await createSkill('next-step');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'TASKS.md'), '# AI Task Queue\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Dọn TASKS.md, clean completed duplicate tasks only',
      targetFile: 'docs/TASKS.md',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['docs-quality']);
    expect(route.routingContext.intentMode).toBe('docs-specific');
  });

  it('normalizes inside absolute target paths and ignores outside absolute paths', async () => {
    await createSkill('testing-quality');
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/app.js'), 'export function app() { return true; }\n', 'utf8');
    await buildCodeIndex({ rootDir: tmpDir });

    const inside = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Add tests for app',
      targetFile: path.join(tmpDir, 'src/app.js'),
    });
    const outside = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Add tests for app',
      targetFile: path.join(os.tmpdir(), 'outside.js'),
    });

    expect(inside.routingContext.targetFile).toBe('src/app.js');
    expect(outside.routingContext.targetFile).toBeNull();
  });

  it('routes queued next-task selection from TASKS.md to next-step, not docs editing', async () => {
    await createSkill('docs-quality');
    await createSkill('next-step');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'TASKS.md'), '# AI Task Queue\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Pick next task from TASKS.md Ready for AI',
      targetFile: 'docs/TASKS.md',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['next-step']);
    expect(route.routingContext.intentMode).toBe('open-ended-status');
    expect(route.contextRecommendation).toBeNull();
  });

  it('keeps concrete handoff docs edits on docs-quality instead of update-status', async () => {
    await createSkill('update-status');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), '# Worklog\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Write handoff notes in WORKLOG.md for this docs task',
      targetFile: 'docs/WORKLOG.md',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['docs-quality']);
    expect(route.routingContext.intentMode).toBe('docs-specific');
  });

  it('keeps concrete debug prompts primary even when they ask for the next approach', async () => {
    await createSkill('debugging-toolkit');
    await createSkill('next-step');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'src', 'auth'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'STATUS.md'), '# Project Status\n', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, 'src', 'auth', 'login.js'),
      `export function login() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Tôi đang fix bug login nhưng không chắc bước tiếp theo nên debug theo hướng nào',
      targetFile: 'src/auth/login.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['debugging-toolkit']);
    expect(route.routingContext.intentMode).toBe('scoped-advice');
    expect(route.contextRecommendation?.command).toContain('resolve-context.mjs');
    expect(route.nextAction.type).toBe('pull-indexed-context');
    expect(route.routeSummary.intentMode).toBe('scoped-advice');
  });

  it('routes a Vietnamese concrete bug prompt into the debug lane instead of losing it to dead word boundaries', async () => {
    // Regression for 2.2.14: `\b(lỗi|sửa|đăng nhập)\b` never matched because JS \b is
    // ASCII-only and those words have diacritic edges, so concrete Vietnamese debug
    // requests fell through to informational lanes.
    await createSkill('debugging-toolkit');
    await createSkill('next-step');
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'app bị lỗi khi đăng nhập, sửa giúp tôi',
      commandNamespace: '.codex',
    });

    expect(route.routingContext.intentMode).toBe('debug-specific');
    expect(route.routingContext.executionMode).toBe('find-cause');
    expect(route.routingContext.taskType).toBe('non-trivial');
    expect(route.activeSkills.map((item) => item.id)).toContain('debugging-toolkit');
  });

  it('routes a Vietnamese open-ended status question to next-step instead of a debug lane', async () => {
    await createSkill('next-step');
    await createSkill('debugging-toolkit');
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'tôi đang ở đâu trong project này, nên làm gì tiếp theo?',
      commandNamespace: '.codex',
    });

    expect(route.routingContext.intentMode).toBe('open-ended-status');
    expect(route.routingContext.executionMode).not.toBe('find-cause');
    expect(route.activeSkills.map((item) => item.id)).toContain('next-step');
  });

  it('skips skill file existence checks entirely when no routing signals match', async () => {
    await createSkill('debugging-toolkit');
    await createSkill('testing-quality');
    await createSkill('docs-quality');
    await buildCodeIndex({ rootDir: tmpDir });

    const accessSpy = vi.spyOn(fs, 'access');
    try {
      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Coordinate hiring budget with finance leadership',
        commandNamespace: '.codex',
      });

      expect(route.activeSkills).toEqual([]);

      const skillAccesses = accessSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.claude${path.sep}skills${path.sep}`));

      expect(skillAccesses).toEqual([]);
    } finally {
      accessSpy.mockRestore();
    }
  });

  it('checks only the top scored skill candidates once enough existing skills are found', async () => {
    await createSkill('code-review');
    await createSkill('debugging-toolkit');
    await createSkill('testing-quality');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), '# Worklog\n', 'utf8');
    await buildCodeIndex({ rootDir: tmpDir });

    const accessSpy = vi.spyOn(fs, 'access');
    try {
      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Review failing tests and update docs coverage',
        commandText: 'vitest run',
        targetFile: 'docs/WORKLOG.md',
        commandNamespace: '.codex',
      });

      expect(route.activeSkills.map((item) => item.id)).toEqual([
        'testing-quality',
        'docs-quality',
      ]);

      const skillAccesses = accessSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.claude${path.sep}skills${path.sep}`))
        .map((filePath) => path.relative(tmpDir, filePath).replaceAll('\\', '/'))
        .sort();

      expect(skillAccesses).toEqual([
        '.claude/skills/docs-quality/SKILL.md',
        '.claude/skills/testing-quality/SKILL.md',
      ]);
    } finally {
      accessSpy.mockRestore();
    }
  });

  it('includes autonomyLevel in routingContext and routeSummary', async () => {
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix writeFileAtomic bug',
      targetFile: 'src/core/fileOps.js',
      commandNamespace: '.codex',
      autonomyLevel: 'conservative',
    });

    expect(route.routingContext.autonomyLevel).toBe('conservative');
    expect(route.routeSummary.autonomyLevel).toBe('conservative');
  });

  it('propagates explicit vibecode autonomy into the route summary execution policy', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix writeFileAtomic bug until the goal is complete',
      targetFile: 'src/core/fileOps.js',
      commandNamespace: '.codex',
      autonomyLevel: 'vibecode',
    });

    expect(route.routingContext.autonomyLevel).toBe('vibecode');
    expect(route.routeSummary.autonomyLevel).toBe('vibecode');
    expect(route.routeSummary.continuousExecution).toMatchObject({
      enabled: true,
      stopOn: ['completion-evidence', 'genuine-blocker', 'dangerous-command-decision'],
    });
  });

  it('keeps the normal bounded execution policy for balanced autonomy', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix writeFileAtomic bug',
      targetFile: 'src/core/fileOps.js',
      commandNamespace: '.codex',
      autonomyLevel: 'balanced',
    });

    expect(route.routeSummary.autonomyLevel).toBe('balanced');
    expect(route.routeSummary.continuousExecution).toMatchObject({
      enabled: false,
    });
    expect(route.routeSummary.continuousExecution.maxContinuations).toBeUndefined();
  });

  it('keeps contextMode structured-only so LITE/FULL hints do not leak into route summary prose', async () => {
    await createSkill('testing-quality');
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: { test: 'vitest' },
      }),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/Home.js'),
      `export function Home() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/Home.test.js'),
      `test('Home', () => expect(true).toBe(true));\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const simpleRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix Home test',
      targetFile: 'src/pages/Home.js',
    });
    expect(simpleRoute.routeSummary.contextMode).toBe('LITE');
    expect(simpleRoute.routeSummary.line).not.toContain('mode=LITE');

    const nonTrivialRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix auth token security vulnerability',
      targetFile: 'src/pages/Home.js',
      taskType: 'non-trivial',
    });
    expect(nonTrivialRoute.routeSummary.contextMode).toBe('FULL');
    expect(nonTrivialRoute.routeSummary.line).not.toContain('mode=FULL');
  });

  it('routes tiny direct edits into tiny-fix', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      'export const label = 0;\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Change 0 to - in src/core/fileOps.js',
      targetFile: 'src/core/fileOps.js',
    });

    expect(route.routeSummary.executionMode).toBe('tiny-fix');
    expect(route.routeSummary.executionScores.editCertainty).toBeGreaterThanOrEqual(2);
    expect(route.routeSummary.approachSelector).toMatchObject({
      executionMode: 'tiny-fix',
      riskLevel: 'minimal',
      contextPolicy: 'confirm-target-only',
      completionRule: 'never-claim-done-without-write',
    });
    expect(route.routeSummary.continuationState).toMatchObject({
      required: true,
      doneLanguageBlocked: true,
      nextMilestone: 'complete-bounded-context-then-continue',
    });
    expect(route.routeSummary.continuationState.reasons).toContain('pending-bounded-context');
    expect(route.routeSummary.continuationState.reasons).toContain('missing-write-evidence');
    expect(route.routeSummary.completionState.claimAllowed).toBe(false);
    expect(route.routeSummary.completionState.missingEvidence).toContain('write-evidence');
  });

  it('routes small explicit local edits into local-fix', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/adapter.js'),
      'export function adapt() { return true; }\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Adjust this adapter flow and keep compatibility with existing behavior',
      targetFile: 'src/core/adapter.js',
    });

    expect(route.routeSummary.executionMode).toBe('local-fix');
  });

  it('routes local implementation into local-build', async () => {
    await createSkill('frontend-vue');
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/Home.js'),
      'export function Home() { return true; }\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Update Home page to add a summary card and keep existing layout',
      targetFile: 'src/pages/Home.js',
    });

    expect(route.routeSummary.executionMode).toBe('local-build');
    expect(route.routeSummary.continuationState.reasons).toContain('missing-write-evidence');
    expect(route.routeSummary.continuationState.reasons).toContain('missing-verification-evidence');
    expect(route.routeSummary.completionState.missingEvidence).toContain('verification-evidence');
  });

  it('routes debug investigation into find-cause', async () => {
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      'export async function writeFileAtomic() { return true; }\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Find the root cause of this writeFileAtomic EACCES bug',
      targetFile: 'src/core/fileOps.js',
    });

    expect(route.routeSummary.executionMode).toBe('find-cause');
  });

  it('routes shared runtime edits into shared-edit and requires verification evidence', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'hooks'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'hooks', 'skill-router.sh'), '#!/bin/bash\n', 'utf8');

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Update this hook to hide helper leakage',
      targetFile: '.claude/hooks/skill-router.sh',
    });

    expect(route.routeSummary.executionMode).toBe('shared-edit');
    expect(route.routeSummary.approachSelector).toMatchObject({
      executionMode: 'shared-edit',
      riskLevel: 'shared',
      contextPolicy: 'bounded-with-related-tests',
      verificationPolicy: 'targeted-then-widen-on-risk',
    });
    expect(route.routeSummary.continuationState).toMatchObject({
      required: true,
      doneLanguageBlocked: true,
    });
    expect(route.routeSummary.continuationState.reasons).toContain('missing-write-evidence');
    expect(route.routeSummary.continuationState.reasons).toContain('missing-verification-evidence');
    expect(route.routeSummary.completionState.missingEvidence).toContain('verification-evidence');
  });

  it('routes review prompts into review-release', async () => {
    await createSkill('code-review');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/router.js'),
      'export function route() { return true; }\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Review this routing change and verify release readiness',
      targetFile: 'src/core/router.js',
    });

    expect(route.routeSummary.executionMode).toBe('review-release');
  });

  it('routes release verification continuations to review-release without fabricated mutation debt', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Continue the Wave-5 freeze-class release: handle the pending diff-review result, fix any verified issue with tests if necessary; otherwise commit/tag/publish/push the standing-authorized 2.3.9 release, self-install, verify consistency, update status, and report exact results.',
      commandNamespace: '.codex',
    });

    expect(route.routeSummary.executionMode).toBe('review-release');
    expect(route.routeSummary.executionContract?.completionEvidence).toEqual(['verification-evidence']);
    expect(route.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
    expect(route.routeSummary.continuationState.reasons).not.toContain('missing-impact-evidence');
  });

  it('routes delivery-only requests without mutation debt, in English and Vietnamese', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    for (const promptText of [
      'push this to git',
      'đẩy bộ này lên git đi',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });

      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-verification-evidence');
    }
  });

  it('keeps delivery-worded edit requests out of the informational lane', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'push a fix to the login bug in git history view',
    });

    expect(route.routeSummary.executionMode).not.toBe('informational');
  });

  it('routes pure consultation questions without mutation debt, in English and Vietnamese', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    // Real prompts from the 2026-09-13 incident: both are plain questions with no
    // English signal word and no target file, so every candidate mode scored ≤ 0 and
    // the ladder's upward bias resolved the find-cause/shared-edit tie to shared-edit —
    // fabricating write+verification debt that a text answer can never satisfy, and the
    // completion gate then blocked the answer turn six times until the cap released it.
    for (const promptText of [
      'Rồi việc kế tiếp của tôi phải làm gì để có những kết quả đó để so sánh và làm tiếp?',
      'Làm sao mà đo được khi tôi cài hệ thống này lên chỗ máy khác và làm việc trên máy khác?',
      'What should I do next to compare the results?',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });

      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('write-evidence');
      expect(route.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('verification-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-verification-evidence');
    }
  });

  it('routes embedded-interrogative questions without mutation debt (isInformationalPrompt parity)', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    // These carry no trailing '?' and no LEADING interrogative, so the 2.3.22
    // consultationOnlySignal does not catch them — they are the class that
    // isInformationalPrompt exists for. The src canonical copy was missing that helper, so it
    // fabricated a shared-edit write+verification contract here while the shipped templates
    // routed informational. Same prompt must not diverge between src and the shipped copies.
    for (const promptText of [
      'please tell me what the auth module does',
      'explain what files the installer writes',
      'I was reading about the router? can you clarify',
      'tell me which files matter',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });

      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-verification-evidence');
    }
  });

  it('keeps implement- and debug-worded questions out of the consultation lane', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    for (const promptText of [
      'How do I fix the failing login test?',
      'Which files should I update to add this feature?',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });

      expect(route.routeSummary.executionMode).not.toBe('informational');
    }
  });

  it('routes Vietnamese how-questions that merely mention an action to the consultation lane, but keeps question-phrased edit orders out', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    // "cài" (install) inside a leading "Làm sao…?" how-question asks HOW something is
    // done — it must not fabricate a mutation contract for the answer turn.
    const consultative = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Làm sao mà đo được khi tôi cài hệ thống này lên chỗ máy khác và làm việc trên máy khác?',
    });
    expect(consultative.routeSummary.executionMode).toBe('informational');

    // A question-phrased Vietnamese edit order ("sửa… giúp tôi không?") is an order —
    // its write contract stays enforced.
    const editOrder = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'bạn có thể sửa module auth này giúp tôi không?',
    });
    expect(editOrder.routeSummary.executionMode).not.toBe('informational');
  });

  it('biases uncertain direct-edit prompts upward to local-build instead of overcommitting to tiny-fix', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      'export const label = 0;\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Change 0 to - in the fileOps helper',
    });

    expect(route.routeSummary.executionMode).toBe('local-build');
    expect(route.routeSummary.approachSelector).toMatchObject({
      executionMode: 'local-build',
      riskLevel: 'local',
      contextPolicy: 'bounded-with-related-files',
    });
  });

  it('conservative autonomy suppresses debug delegation for noisy lanes', async () => {
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/checkoutWorker.js'),
      `export async function runCheckoutWorker() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Debug this flaky timeout crash stack trace in the checkout worker',
      targetFile: 'src/core/checkoutWorker.js',
      commandNamespace: '.codex',
      autonomyLevel: 'conservative',
    });

    expect(route.routeSummary.delegateHint).toBeNull();
  });

  it('does not misroute implementation prompts as code review just because a target path contains Review* tokens', async () => {
    await createSkill('code-review');
    await createSkill('frontend-vue');
    await createSkill('delivery');
    await fs.mkdir(path.join(tmpDir, 'pages', 'Collect_Point', 'ReviewTransaction'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'pages', 'Collect_Point', 'ReviewTransaction', '[id].vue'),
      `<template><div /></template>\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Update pages/Collect_Point/ReviewTransaction/[id].vue to keep the same summary table and inject Group4 detail rows',
      targetFile: 'pages/Collect_Point/ReviewTransaction/[id].vue',
    });

    expect(route.routingContext.intentMode).toBe('implement-specific');
    expect(route.activeSkills.map((item) => item.id)).not.toContain('code-review');
    expect(route.activeSkills.map((item) => item.id)).toContain('frontend-vue');
  });

  it('delegates uiux implementation lanes', async () => {
    await createSkill('uiux');
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/Home.jsx'),
      `export function Home() { return null; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Build a premium UI landing page with a strong visual direction across files',
      targetFile: 'src/pages/Home.jsx',
      commandNamespace: '.codex',
      taskType: 'non-trivial',
    });

    expect(route.activeSkills.map((item) => item.id)).toContain('uiux');
    expect(route.routeSummary.delegateHint).toBe('feature-implementer');
  });

  it('free-run autonomy lowers feature delegation threshold', async () => {
    await createSkill('delivery');
    await fs.mkdir(path.join(tmpDir, 'src/lib'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/lib/invoiceExport.js'),
      `export function invoiceExport() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Implement invoice export feature end to end',
      targetFile: 'src/lib/invoiceExport.js',
      commandNamespace: '.codex',
      autonomyLevel: 'free-run',
      taskType: 'simple',
    });

    expect(route.routeSummary.delegateHint).toBe('feature-implementer');
  });
});

// TASK-207 (DOC-201 FR-002): route summary carries the declared context-layer docs
// (manifests/documentation.yaml `context_layers`) as `contextDocs` + a `docs=` segment.
describe('buildRouteSummary — context layer docs segment', () => {
  it('non-trivial taskType surfaces MEMORY/PROJECT/CODE_MAP and a docs= segment', () => {
    const summary = buildRouteSummary({ routingContext: { taskType: 'non-trivial' } });
    expect(summary.contextDocs).toEqual([
      'docs/MEMORY.md',
      'docs/PROJECT.md',
      'docs/CODE_MAP.md',
    ]);
    expect(summary.line).toContain('docs=[');
    expect(summary.line).toContain('MEMORY.md');
  });

  it('simple taskType surfaces only docs/MEMORY.md', () => {
    const summary = buildRouteSummary({ routingContext: { taskType: 'simple' } });
    expect(summary.contextDocs).toEqual(['docs/MEMORY.md']);
    expect(summary.line).toContain('docs=[MEMORY.md]');
  });

  it('trivial or missing taskType emits no docs= segment and empty contextDocs', () => {
    const trivial = buildRouteSummary({ routingContext: { taskType: 'trivial' } });
    expect(trivial.contextDocs).toEqual([]);
    expect(trivial.line).not.toContain('docs=');
    const empty = buildRouteSummary({ routingContext: {} });
    expect(empty.contextDocs).toEqual([]);
    expect(empty.line).not.toContain('docs=');
  });

  it('handoff intentMode appends docs/AI_HANDOFF/INDEX.md', () => {
    const summary = buildRouteSummary({
      routingContext: { taskType: 'non-trivial', intentMode: 'handoff' },
    });
    expect(summary.contextDocs).toContain('docs/AI_HANDOFF/INDEX.md');
    expect(summary.line).toContain('INDEX.md');
  });

  it('docs= segment truncates to 4 basenames when the resolved layer is larger', () => {
    const summary = buildRouteSummary({
      routingContext: { taskType: 'non-trivial' },
      contextDocs: [
        'docs/A.md', 'docs/B.md', 'docs/C.md', 'docs/D.md', 'docs/E.md',
      ],
    });
    expect(summary.contextDocs.length).toBeLessThanOrEqual(4);
    const segment = summary.line.split(' | ').find((s) => s.startsWith('docs=['));
    expect(segment).toBeTruthy();
    expect(segment).toBe('docs=[A.md,B.md,C.md,D.md]');
  });
});

// v3 advisory blocks (SPEC-playbook-todo / SPEC-principle-index / SPEC-model-roles):
// additive stdout text on matching lanes, suppressed on Fast Path lanes.
describe('buildRouteSummary — v3 advisory blocks', () => {
  const summaryFor = (executionMode, taskType = 'non-trivial') => buildRouteSummary({
    routingContext: { taskType, executionMode },
  });

  it('emits the bug-fix policy verbatim on find-cause', () => {
    const summary = summaryFor('find-cause');
    expect(summary.workflowPolicyName).toBe('bug-fix');
    expect(summary.workflowPolicy).toContain('You own this bug.');
    expect(summary.workflowPolicy).toContain('Binary-search the cause');
    expect(summary.workflowPolicy).toContain('Ask the human only for: irreversible writes');
    expect(summary.workflowPolicy).toContain('Reply: what was broken, root cause, fix, every same-cause path fixed, how verified');
    expect(summary.workflowPolicy).toContain('"new task", re-route');
    expect(summary.line).toContain('workflow=bug-fix');
  });

  it('emits the feature-implementation policy on local-build, shared-edit, map-impact', () => {
    for (const mode of ['local-build', 'shared-edit', 'map-impact']) {
      const summary = summaryFor(mode);
      expect(summary.workflowPolicyName).toBe('feature-implementation');
      expect(summary.workflowPolicy).toContain('You own this task. Normalize the goal, build, verify.');
      expect(summary.workflowPolicy).toContain('checkable predicate');
      expect(summary.line).toContain('workflow=feature-implementation');
    }
  });

  it('emits no workflow policy on tiny-fix, local-fix, review-release, informational', () => {
    for (const mode of ['tiny-fix', 'local-fix', 'review-release', 'informational']) {
      const summary = summaryFor(mode);
      expect(summary.workflowPolicy).toBeNull();
      expect(summary.workflowPolicyName).toBeNull();
      expect(summary.line).not.toContain('workflow=');
    }
  });

  it('emits the principle index on non-trivial routes and mutating lanes', () => {
    for (const mode of ['local-build', 'find-cause', 'shared-edit', 'map-impact', 'review-release']) {
      const summary = summaryFor(mode);
      expect(summary.principleIndex).toContain('Principles (cite only leaves read this session');
      expect(summary.principleIndex).toContain('laziness-protocol');
      expect(summary.principleIndex).toContain('encode-lessons-in-structure');
    }
    const byTaskType = buildRouteSummary({ routingContext: { taskType: 'non-trivial' } });
    expect(byTaskType.principleIndex).toContain('Principles');
    const sharedSimple = buildRouteSummary({ routingContext: { taskType: 'shared-simple' } });
    expect(sharedSimple.principleIndex).toContain('Principles');
  });

  it('suppresses the principle index on tiny-fix and local-fix', () => {
    for (const mode of ['tiny-fix', 'local-fix']) {
      const summary = summaryFor(mode, 'trivial');
      expect(summary.principleIndex).toBeNull();
    }
    const informational = buildRouteSummary({ routingContext: { taskType: 'trivial', executionMode: 'informational' } });
    expect(informational.principleIndex).toBeNull();
  });

  it('emits the model-roles block on delegating lanes only', () => {
    for (const mode of ['local-build', 'find-cause', 'shared-edit', 'map-impact', 'review-release']) {
      const summary = summaryFor(mode);
      expect(summary.modelRolesBlock).toContain('Model roles: code→code, judgment→smart');
      expect(summary.modelRolesBlock).toContain('review-panel→smart+code+lite');
      expect(summary.modelRolesBlock).toContain('inherit-parent');
    }
    for (const mode of ['tiny-fix', 'local-fix', 'informational']) {
      expect(summaryFor(mode).modelRolesBlock).toBeNull();
    }
  });

  it('model-roles block reflects config overrides and stays byte-stable', () => {
    const summary = buildRouteSummary({
      routingContext: { taskType: 'non-trivial', executionMode: 'local-build' },
      runtimeConfig: { modelRoles: { code: 'smart', 'fast-worker': 'inherit-parent' } },
    });
    expect(summary.modelRolesBlock).toContain('code→smart');
    expect(summary.modelRolesBlock).toContain('fast-worker→inherit-parent');
    const again = buildRouteSummary({
      routingContext: { taskType: 'non-trivial', executionMode: 'local-build' },
      runtimeConfig: { modelRoles: { code: 'smart', 'fast-worker': 'inherit-parent' } },
    });
    expect(again.modelRolesBlock).toBe(summary.modelRolesBlock);
  });
});

// TASK-007 (SPEC FR-009): deriveTaskRoute resolves the lane's workflow policy through
// resolvePlaybook — project playbook > user playbook > builtin — and stamps
// routeSummary.workflowPolicySource. homeDir is injected so tests never touch the
// developer's real ~/.ukit.
describe('deriveTaskRoute — user-level playbook layer', () => {
  let homeDir;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-user-home-'));
  });

  afterEach(async () => {
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  async function writePlaybook(dir, name, body) {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${name}.md`), body, 'utf8');
  }

  const debugPrompt = 'Debug why this test is flaky in fileOps';

  it('emits the user playbook body with workflowPolicySource user', async () => {
    await writePlaybook(
      path.join(homeDir, '.ukit', 'playbooks'),
      'bug-fix',
      '---\nid: bug-fix\nlanes: [find-cause]\n---\nUSER BUG FIX PLAYBOOK\n',
    );

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: debugPrompt,
      targetFile: 'src/core/fileOps.js',
      homeDir,
    });

    expect(route.routeSummary.executionMode).toBe('find-cause');
    expect(route.routeSummary.workflowPolicyName).toBe('bug-fix');
    expect(route.routeSummary.workflowPolicy).toBe('USER BUG FIX PLAYBOOK');
    expect(route.routeSummary.workflowPolicySource).toBe('user');
  });

  it('project playbook beats user playbook', async () => {
    await writePlaybook(
      path.join(homeDir, '.ukit', 'playbooks'),
      'bug-fix',
      '---\nid: bug-fix\n---\nUSER BUG FIX PLAYBOOK\n',
    );
    await writePlaybook(
      path.join(tmpDir, '.ukit', 'playbooks'),
      'bug-fix',
      '---\nid: bug-fix\n---\nPROJECT BUG FIX PLAYBOOK\n',
    );

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: debugPrompt,
      targetFile: 'src/core/fileOps.js',
      homeDir,
    });

    expect(route.routeSummary.executionMode).toBe('find-cause');
    expect(route.routeSummary.workflowPolicy).toBe('PROJECT BUG FIX PLAYBOOK');
    expect(route.routeSummary.workflowPolicySource).toBe('project');
  });

  it('falls back to the builtin policy when no playbook files exist', async () => {
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: debugPrompt,
      targetFile: 'src/core/fileOps.js',
      homeDir,
    });

    expect(route.routeSummary.executionMode).toBe('find-cause');
    expect(route.routeSummary.workflowPolicy).toBe(WORKFLOW_POLICIES['bug-fix']);
    expect(route.routeSummary.workflowPolicySource).toBe('builtin');
  });

  it('omits workflowPolicySource on lanes with no workflow policy', async () => {
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'what does this function do?',
      homeDir,
    });

    expect(route.routeSummary.workflowPolicy).toBeNull();
    expect(route.routeSummary.workflowPolicyName).toBeNull();
    expect('workflowPolicySource' in route.routeSummary).toBe(false);
  });
});

// TASK-002 (SPEC §5 FR-002/FR-003): riskFloor + reason codes. Top-level additive
// routeSummary.riskFloor is emitted whenever ANY of rigor/fastPath/escalation stages
// is on; C01 evidence.riskSignals/execution.riskFloor/ceremonyBudget.limits populate
// only when routeSchema is on too. All stages off → byte-identical route.
describe('riskFloor + reason codes (FR-002/FR-003)', () => {
  describe('resolveRouteStage', () => {
    it('resolves each stage key and degrades absent/malformed to off', () => {
      const config = {
        routing: {
          rigor: { stage: 'shadow' },
          fastPath: { stage: 'canary' },
          escalation: { stage: 'default' },
        },
      };
      expect(resolveRouteStage(config, 'rigor')).toBe('shadow');
      expect(resolveRouteStage(config, 'fastPath')).toBe('canary');
      expect(resolveRouteStage(config, 'escalation')).toBe('default');
      for (const bad of [null, {}, { routing: {} }, { routing: { rigor: {} } },
        { routing: { rigor: { stage: 42 } } }, { routing: { rigor: { stage: 'loud' } } }]) {
        expect(resolveRouteStage(bad, 'rigor')).toBe('off');
      }
      expect(resolveRouteStage({ routing: { routeSchema: { stage: 'shadow' } } }, 'routeSchema'))
        .toBe(resolveRouteSchemaStage({ routing: { routeSchema: { stage: 'shadow' } } }));
    });
  });

  describe('deriveRiskFloor', () => {
    it('freezes exactly the eight reason codes in SPEC table order', () => {
      expect([...ROUTE_RISK_REASON_CODES]).toEqual([
        'security-sensitive',
        'shared-impact',
        'public-contract',
        'schema-change',
        'destructive-action',
        'cross-engine',
        'established-precedent',
        'explicit-local-target',
      ]);
      expect(Object.isFrozen(ROUTE_RISK_REASON_CODES)).toBe(true);
    });

    it('each floor-raising signal produces its code and a high-risk floor', () => {
      const dropMigration = deriveRiskFloor({
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042_drop_sessions.sql',
      });
      expect(dropMigration.floor).toBe('high-risk');
      expect(dropMigration.codes).toEqual([
        'schema-change',
        'destructive-action',
        'explicit-local-target',
      ]);

      expect(deriveRiskFloor({ targetFile: '.claude/hooks/x.sh' }).codes)
        .toContain('shared-impact');
      expect(deriveRiskFloor({ targetFile: 'package.json' }).codes)
        .toContain('public-contract');
      expect(deriveRiskFloor({ activeSkillIds: ['discover-security'] }).codes)
        .toContain('security-sensitive');
      expect(deriveRiskFloor({ promptText: 'rotate the auth token' }).codes)
        .toContain('security-sensitive');
      expect(deriveRiskFloor({ executionMode: 'shared-edit' }).codes)
        .toContain('shared-impact');
      expect(deriveRiskFloor({ targetFile: 'template_project/.claude/hooks/x.sh' }).codes)
        .toEqual(expect.arrayContaining(['cross-engine', 'shared-impact']));
      expect(deriveRiskFloor({ promptText: 'keep claude code and codex in parity' }).codes)
        .toContain('cross-engine');
      for (const result of [
        deriveRiskFloor({ targetFile: '.claude/hooks/x.sh' }),
        deriveRiskFloor({ targetFile: 'package.json' }),
        deriveRiskFloor({ activeSkillIds: ['discover-security'] }),
      ]) {
        expect(result.floor).toBe('high-risk');
      }
    });

    it('informational codes never raise the floor', () => {
      const result = deriveRiskFloor({
        targetFile: 'src/x.js',
        contextPreview: { analogFiles: ['src/y.js'] },
      });
      expect(result.floor).toBe('none');
      expect(result.codes).toEqual(
        expect.arrayContaining(['explicit-local-target', 'established-precedent']),
      );
      expect(deriveRiskFloor({}).codes).toEqual([]);
      expect(deriveRiskFloor({}).floor).toBe('none');
    });
  });

  describe('deriveTaskRoute — stage-gated emission', () => {
    it('stage-on route carries riskFloor, the risk= segment, and C01 fields', async () => {
      await seedOrchestrationLadderFixtureProject();

      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042_drop_sessions.sql',
        runtimeConfig: {
          routing: {
            rigor: { stage: 'shadow' },
            routeSchema: { stage: 'shadow' },
          },
        },
      });

      expect(route.routeSummary.riskFloor.floor).toBe('high-risk');
      expect(route.routeSummary.line)
        .toContain('risk=high-risk(schema-change,destructive-action)');
      expect(route.routeSummary.evidence.riskSignals)
        .toEqual(route.routeSummary.riskFloor.codes);
      expect(route.routeSummary.execution.riskFloor).toBe('high-risk');
      const limits = route.routeSummary.ceremonyBudget.limits;
      expect(Object.keys(limits).length).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(limits)) {
        expect(['maxReadPasses', 'maxContextPulls', 'maxReadPassesBeforeReassess'])
          .toContain(key);
        expect(typeof value).toBe('number');
        expect(route.routeSummary.executionContract[key]).toBe(value);
      }
    });

    it('malformed stage resolves off — no riskFloor key, no throw', async () => {
      await seedOrchestrationLadderFixtureProject();

      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042_drop_sessions.sql',
        runtimeConfig: { routing: { rigor: { stage: 42 } } },
      });

      expect('riskFloor' in route.routeSummary).toBe(false);
      expect(route.routeSummary.line).not.toContain('risk=');
    });

    it('all stages off stays byte-identical — no risk fields anywhere', async () => {
      await seedOrchestrationLadderFixtureProject();

      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042_drop_sessions.sql',
      });

      expect('riskFloor' in route.routeSummary).toBe(false);
      expect('evidence' in route.routeSummary).toBe(false);
      expect('execution' in route.routeSummary).toBe(false);
      expect('ceremonyBudget' in route.routeSummary).toBe(false);
      expect(route.routeSummary.line).not.toContain('risk=');

      // routeSchema on alone still leaves riskFloor absent and limits empty.
      const schemaOnly = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'drop the sessions table',
        targetFile: 'migrations/0042_drop_sessions.sql',
        runtimeConfig: { routing: { routeSchema: { stage: 'shadow' } } },
      });
      expect('riskFloor' in schemaOnly.routeSummary).toBe(false);
      expect(schemaOnly.routeSummary.execution.riskFloor).toBeNull();
      expect(schemaOnly.routeSummary.evidence.riskSignals).toEqual([]);
      expect(schemaOnly.routeSummary.ceremonyBudget.limits).toEqual({});
    });
  });
});

// TASK-003 (SPEC §5 FR-004): Fast Path advisory — eligible tiny-fix/local-fix
// routes carry routeSummary.fastPath and a `fastPath=on | suppress: …` segment;
// ineligible routes keep the field for telemetry but emit no segment. Stage off
// → no field, no segment, byte-identical route.
describe('Fast Path enforcement (FR-004)', () => {
  const fastPathConfig = {
    routing: {
      fastPath: { stage: 'shadow' },
      rigor: { stage: 'shadow' },
    },
  };

  describe('deriveFastPath', () => {
    it('returns null without a riskFloor and reports informational codes as reasons', () => {
      expect(deriveFastPath({ executionMode: 'tiny-fix', targetFile: 'src/x.js' })).toBeNull();

      const result = deriveFastPath({
        executionMode: 'local-fix',
        targetFile: 'src/x.js',
        riskFloor: { floor: 'none', codes: ['established-precedent', 'explicit-local-target'] },
        verificationRecommendation: { commands: ['yarn test src/x.test.js'] },
      });
      expect(result).toEqual({
        eligible: true,
        suppressed: ['design', 'smart', 'subagents', 'broad-verify'],
        reasons: ['established-precedent', 'explicit-local-target'],
      });
    });
  });

  describe('deriveTaskRoute — stage-gated emission', () => {
    it('eligible local-fix emits the fastPath field and suppress segment', async () => {
      await seedOrchestrationLadderFixtureProject();
      // A sibling test file gives the lane a targeted verification command —
      // local-fix policy is 'targeted-if-covered', so commands stay empty
      // without one and eligibility would fail the verification clause.
      await createRouteFixtureFile(
        'src/pages/AdminHome.test.js',
        'import { AdminHome } from "./AdminHome.js";\n',
      );
      await buildCodeIndex({ rootDir: tmpDir });

      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Update the small loading message in this page',
        targetFile: 'src/pages/AdminHome.js',
        runtimeConfig: fastPathConfig,
      });

      expect(route.routingContext.executionMode).toBe('local-fix');
      expect(route.routeSummary.fastPath.eligible).toBe(true);
      expect(route.routeSummary.fastPath.suppressed)
        .toEqual(['design', 'smart', 'subagents', 'broad-verify']);
      expect(route.routeSummary.fastPath.stage).toBe('shadow');
      expect(route.routeSummary.line).toContain('fastPath=on');
      expect(route.routeSummary.line)
        .toContain('suppress: design,smart,subagents,broad-verify');
    });

    it('eligible tiny-fix emits the same fastPath signal', async () => {
      await seedOrchestrationLadderFixtureProject();

      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Change 0 to - in this helper',
        targetFile: 'src/core/fileOps.js',
        runtimeConfig: fastPathConfig,
      });

      expect(route.routingContext.executionMode).toBe('tiny-fix');
      expect(route.routeSummary.fastPath.eligible).toBe(true);
      expect(route.routeSummary.line).toContain('fastPath=on');
      expect(route.routeSummary.line)
        .toContain('suppress: design,smart,subagents,broad-verify');
    });

    it('risk-floor blocks eligibility — field set, line silent', async () => {
      await seedOrchestrationLadderFixtureProject();

      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Update this shared hook and map all affected mirrors before editing',
        targetFile: '.claude/hooks/skill-router.sh',
        runtimeConfig: fastPathConfig,
      });

      expect(route.routeSummary.riskFloor.floor).toBe('high-risk');
      expect(route.routeSummary.fastPath.eligible).toBe(false);
      expect(route.routeSummary.line).not.toContain('fastPath=');
      expect(route.routeSummary.line).not.toContain('suppress:');
    });

    it('no target and no context primaryTargets → ineligible, field still set', async () => {
      await seedOrchestrationLadderFixtureProject();

      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Fix the typo in the greeting helper',
        runtimeConfig: fastPathConfig,
      });

      expect(route.routeSummary.fastPath.eligible).toBe(false);
      expect(route.routeSummary.line).not.toContain('fastPath=');
      expect(route.routeSummary.line).not.toContain('suppress:');

      // Isolate the missing-target clause on an otherwise-eligible lane.
      expect(deriveFastPath({
        executionMode: 'local-fix',
        targetFile: null,
        riskFloor: { floor: 'none', codes: [] },
        verificationRecommendation: { commands: ['yarn test'] },
        contextPreview: { primaryTargets: [] },
      }).eligible).toBe(false);
    });

    it('stage off → no fastPath key, no segment, byte-identical route', async () => {
      await seedOrchestrationLadderFixtureProject();

      const args = {
        rootDir: tmpDir,
        promptText: 'Change 0 to - in this helper',
        targetFile: 'src/core/fileOps.js',
      };
      const baseline = await deriveTaskRoute(args);
      const explicitOff = await deriveTaskRoute({
        ...args,
        runtimeConfig: { routing: { fastPath: { stage: 'off' } } },
      });

      expect('fastPath' in baseline.routeSummary).toBe(false);
      expect('fastPath' in explicitOff.routeSummary).toBe(false);
      expect(baseline.routeSummary.line).not.toContain('fastPath=');
      expect(explicitOff.routeSummary).toEqual(baseline.routeSummary);
    });

    it('local-build is never eligible even with a local target', async () => {
      await seedOrchestrationLadderFixtureProject();

      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Implement a summary card for this page',
        targetFile: 'src/pages/AdminHome.js',
        runtimeConfig: fastPathConfig,
      });

      expect(route.routingContext.executionMode).toBe('local-build');
      expect(route.routeSummary.fastPath.eligible).toBe(false);
      expect(route.routeSummary.line).not.toContain('fastPath=');
      expect(route.routeSummary.line).not.toContain('suppress:');
    });
  });
});

// TASK-004 (SPEC §5 FR-008/FR-009): decision-plane wiring — stage 'off' is
// zero-cost and byte-identical; 'shadow' emits a redacted receipt while the
// deterministic route stays authoritative; transport failure degrades to the
// deterministic baseline with one bounded diagnostic.
describe('decisionPlane stage gating (FR-008/FR-009)', () => {
  const decisionEnv = {
    ANTHROPIC_BASE_URL: 'https://unic.example.test',
    UKIT_DECISION_API_KEY: 'token-abc',
  };

  function toolCall(name, args) {
    return {
      id: `call_${name}`,
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    };
  }

  function okResponse(calls) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            finish_reason: 'tool_calls',
            message: { role: 'assistant', content: null, tool_calls: calls },
          },
        ],
      }),
    };
  }

  function preflightCalls(overrides = {}) {
    const answers = {
      'preflight.execution-lane.v1': 'tiny-fix',
      'preflight.model-role.v1': 'lite',
      'preflight.reasoning-effort.v1': 'low',
      'preflight.rigor.v1': 'r1',
      'preflight.capabilities.v1': 'none',
      'preflight.verification-depth.v1': 'targeted',
      'preflight.lease.v1': '1',
      ...overrides,
    };
    return Object.entries(answers).map(([name, value]) =>
      toolCall(name, { value, confidence: 0.8 }));
  }

  it("stage 'off' → zero transport calls, byte-identical routeSummary", async () => {
    await seedOrchestrationLadderFixtureProject();
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse(preflightCalls());
    };
    const args = {
      rootDir: tmpDir,
      promptText: 'Change 0 to - in this helper',
      targetFile: 'src/core/fileOps.js',
    };

    const baseline = await deriveTaskRoute(args);
    const off = await deriveTaskRoute({
      ...args,
      runtimeConfig: { decisionPlane: { enabled: true, stage: 'off' } },
      decisionPlaneOptions: { transport, env: decisionEnv },
    });

    expect(calls.length).toBe(0);
    expect('decisionPlane' in off.routeSummary).toBe(false);
    expect(off.routeSummary).toEqual(baseline.routeSummary);
  });

  it("stage 'shadow' → redacted receipt, deterministic route unchanged", async () => {
    await seedOrchestrationLadderFixtureProject();
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse(preflightCalls());
    };
    const args = {
      rootDir: tmpDir,
      promptText: 'Change 0 to - in this helper',
      targetFile: 'src/core/fileOps.js',
    };

    const baseline = await deriveTaskRoute(args);
    const shadowed = await deriveTaskRoute({
      ...args,
      runtimeConfig: { decisionPlane: { enabled: true, stage: 'shadow' } },
      decisionPlaneOptions: { transport, env: decisionEnv },
    });

    expect(calls.length).toBe(1);
    const receipt = shadowed.routeSummary.decisionPlane?.receipt;
    expect(receipt).toBeTruthy();
    expect(receipt.outcomeClass).toBe('accepted');
    expect(receipt.decisionKeys.length).toBe(7);
    // Deterministic policy stays authoritative — every baseline field identical.
    const { decisionPlane, ...shadowRest } = shadowed.routeSummary;
    expect(shadowRest).toEqual(baseline.routeSummary);
    // Redaction: receipt carries codes/bands only — no prompt or state text.
    const serialized = JSON.stringify(receipt);
    expect(serialized).not.toContain('Change 0');
    expect(serialized).not.toContain('fileOps');
  });

  it('transport outage → deterministic baseline + one bounded diagnostic', async () => {
    await seedOrchestrationLadderFixtureProject();
    const transport = async () => {
      throw new Error('ECONNREFUSED');
    };
    const args = {
      rootDir: tmpDir,
      promptText: 'Change 0 to - in this helper',
      targetFile: 'src/core/fileOps.js',
    };

    const baseline = await deriveTaskRoute(args);
    const shadowed = await deriveTaskRoute({
      ...args,
      runtimeConfig: { decisionPlane: { enabled: true, stage: 'shadow' } },
      decisionPlaneOptions: { transport, env: decisionEnv },
    });

    const { decisionPlane, ...shadowRest } = shadowed.routeSummary;
    expect(shadowRest).toEqual(baseline.routeSummary);
    expect(decisionPlane.receipt.outcomeClass).toBe('unavailable');
    expect(decisionPlane.receipt.fallbackCode).toBe('transport-error');
    const diagnostics = (shadowed.degradedWarnings ?? [])
      .filter((w) => w.startsWith('decision-plane'));
    expect(diagnostics.length).toBe(1);
  });

  it("decisionPlane.enabled=false → zero calls, byte-identical routeSummary", async () => {
    await seedOrchestrationLadderFixtureProject();
    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url, init });
      return okResponse(preflightCalls());
    };
    const args = {
      rootDir: tmpDir,
      promptText: 'Change 0 to - in this helper',
      targetFile: 'src/core/fileOps.js',
    };

    const baseline = await deriveTaskRoute(args);
    const disabled = await deriveTaskRoute({
      ...args,
      runtimeConfig: { decisionPlane: { enabled: false, stage: 'shadow' } },
      decisionPlaneOptions: { transport, env: decisionEnv },
    });

    expect(calls.length).toBe(0);
    expect('decisionPlane' in disabled.routeSummary).toBe(false);
    expect(disabled.routeSummary).toEqual(baseline.routeSummary);
  });
});
