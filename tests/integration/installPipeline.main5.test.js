import { describe, it, expect, afterAll, vi } from 'vitest';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { fileExists } from '../helpers.js';
import { toSelectedAdapterItemIds, resolveOptionalToolKeys } from '../../src/cli/adapters.js';
import { installFromGolden, disposeGoldens } from '../helpers/installGolden.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const execFileAsync = promisify(execFile);

// Each case owns its own tmp dir (AsyncLocalStorage) so cases can run concurrently.
const dirStore = new AsyncLocalStorage();
const currentDir = () => dirStore.getStore();

function computeStructuredRouteFingerprint(state) {
  const payload = {
    // Mirror of buildStructuredRouteFingerprintPayload (route-task.mjs).
    // C85-018 removed the session-volatile continuation/next-action/helper/
    // command fields — same request emits a stable join key now.
    skills: (state.activeSkills ?? []).map((item) => item.id),
    adapter: state.routingContext?.adapter ?? null,
    taskType: state.routingContext?.taskType ?? null,
    previousContextLine: state.previousContext?.line ?? null,
    previousContextIds: [...new Set((state.previousContext?.selectedIds ?? []).filter(Boolean))],
    recentOutputLine: state.recentOutput?.line ?? null,
    policyMode: state.routeSummary?.policyMode ?? null,
    executionMode: state.routeSummary?.executionMode ?? null,
    approachRiskLevel: state.routeSummary?.approachSelector?.riskLevel ?? null,
    approachContextPolicy: state.routeSummary?.approachSelector?.contextPolicy ?? null,
    approachVerificationPolicy: state.routeSummary?.approachSelector?.verificationPolicy ?? null,
    approachCompletionRule: state.routeSummary?.approachSelector?.completionRule ?? null,
    completionRule: state.routeSummary?.executionContract?.completionRule ?? null,
    preferredOrder: [...new Set((state.routeSummary?.preferredOrder ?? []).filter(Boolean))],
  };

  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
  return `routefp-v3:${digest}`;
}

function itc(name, fn) {
  it.concurrent(name, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-install-'));
    try { await dirStore.run(dir, fn); } finally { await fs.rm(dir, { recursive: true, force: true }); }
  });
}

function pathConfig() {
  return {
    projectRoot: currentDir(),
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(currentDir(), '.claude', 'ukit', '.ukit', 'install.json'),
    // Mirrors buildPathConfig (src/core/paths.js): production always supplies a
    // backup root, so the suite exercises overwrite_with_backup and the
    // C92-C-02 prune-backup lane rather than the refusal fallback.
    backupRoot: path.join(currentDir(), '.claude', 'ukit', '.ukit', 'backups'),
  };
}

// Install-once: first call per file installs into a golden dir, later calls clone it (tests/helpers/installGolden.js).
async function installOnce(tools) {
  const variant = tools ?? 'default';
  const extra = tools
    ? { selectedAdapterItemIds: toSelectedAdapterItemIds(resolveOptionalToolKeys(tools)) }
    : {};
  if (!(await installFromGolden(currentDir(), variant, extra))) {
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pathConfig(), dryRun: false, ...extra });
  }
}

afterAll(() => disposeGoldens());

describe('install pipeline integration (5/7)', { timeout: 60_000 }, () => {

  itc('keeps the installed index mirror fresh after file moves even when the code file count stays the same', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'components', 'Foo.js'),
      `export function Foo() { return 'component'; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    await fs.rm(path.join(currentDir(), 'src', 'components'), { recursive: true, force: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'composables'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'composables', 'useFoo.js'),
      `export function useFoo() { return 'composable'; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const archetypes = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.cache', 'index', 'archetypes.json'), 'utf8'),
    );

    expect(archetypes.items).toEqual([
      { filePath: 'src/composables/useFoo.js', archetype: 'composable' },
    ]);
  });

  itc('ships the hotspot parser fixes in the installed index mirror for tsx bracket routes', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src', 'routes'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'docs'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'routes', '[id].tsx'),
      `export function Route() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'docs', 'BUG_INDEX.md'),
      '# BUG INDEX\n- Files changed: src/routes/[id].tsx\n',
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const hotspots = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.cache', 'index', 'hotspots.json'), 'utf8'),
    );

    expect(hotspots.items).toContainEqual({
      filePath: 'src/routes/[id].tsx',
      count: 1,
    });
  });

  itc('ships dynamic import relation parsing in the installed index mirror', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src', 'components'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'components', 'LazyCard.js'),
      `export function LazyCard() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'pages', 'AdminHome.js'),
      [
        'export async function AdminHome() {',
        "  const mod = await import('../components/LazyCard.js');",
        '  return mod.LazyCard();',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const imports = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.cache', 'index', 'imports.json'), 'utf8'),
    );
    const relations = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.cache', 'index', 'relations.json'), 'utf8'),
    );

    expect(imports.items).toContainEqual({
      from: 'src/pages/AdminHome.js',
      to: '../components/LazyCard.js',
      kind: 'dynamic-import',
    });
    expect(
      relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js')?.relations?.components ?? [],
    ).toContain('src/components/LazyCard.js');
  });

  itc('ships extensionless jsx/tsx import resolution in the installed index mirror', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src', 'components', 'cards'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'components', 'forms'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'components', 'NavShell.jsx'),
      `export function NavShell() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'components', 'Pane.tsx'),
      `export function Pane() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'components', 'cards', 'index.jsx'),
      `export function CardGrid() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'components', 'forms', 'index.tsx'),
      `export function FormPanel() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'pages', 'Home.jsx'),
      [
        "import { NavShell } from '../components/NavShell';",
        "import { Pane } from '../components/Pane';",
        "import { CardGrid } from '../components/cards';",
        "import { FormPanel } from '../components/forms';",
        'export function Home() {',
        '  return [NavShell(), Pane(), CardGrid(), FormPanel()];',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const relations = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.cache', 'index', 'relations.json'), 'utf8'),
    );

    expect(
      relations.items.find((item) => item.filePath === 'src/pages/Home.jsx')?.relations?.components ?? [],
    ).toEqual(expect.arrayContaining([
      'src/components/NavShell.jsx',
      'src/components/Pane.tsx',
      'src/components/cards/index.jsx',
      'src/components/forms/index.tsx',
    ]));
  });

  itc('ships immediate stale detection plus co-located .mjs/.cjs test handling in the installed index mirror', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src', 'core'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'core', 'fileOps.js'),
      `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'core', 'fileOps.test.mjs'),
      `import { writeFileAtomic } from './fileOps.js';\ntest('writeFileAtomic works', async () => {\n  await writeFileAtomic('a', 'b');\n});\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'core', 'fileOps.spec.cjs'),
      `const { writeFileAtomic } = require('./fileOps.js');\ntest('writeFileAtomic works in cjs', async () => {\n  await writeFileAtomic('a', 'b');\n});\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const testsMap = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.cache', 'index', 'tests-map.json'), 'utf8'),
    );
    expect(testsMap.items.find((item) => item.sourceFile === 'src/core/fileOps.js')?.tests ?? []).toEqual([
      'src/core/fileOps.spec.cjs',
      'src/core/fileOps.test.mjs',
    ]);

    const { stdout: queryStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'writeFileAtomic', '--limit', '10'],
      { cwd: currentDir() },
    );
    expect(queryStdout).toContain('src/core/fileOps.js');
    expect(queryStdout).not.toMatch(/\n\d+\.\s+src\/core\/fileOps\.test\.mjs\b/);
    expect(queryStdout).not.toMatch(/\n\d+\.\s+src\/core\/fileOps\.spec\.cjs\b/);

    await new Promise((resolve) => setTimeout(resolve, 20));
    await fs.writeFile(
      path.join(currentDir(), 'src', 'core', 'fileOps.js'),
      `export async function writeFileAtomic(filePath, content) {\n  return String(content).toUpperCase();\n}\n`,
      'utf8',
    );

    const { stdout: staleStdout } = await execFileAsync(
      'node',
      [
        '--input-type=module',
        '-e',
        [
          "import path from 'node:path';",
          "import { pathToFileURL } from 'node:url';",
          "const modulePath = pathToFileURL(path.join(process.cwd(), '.claude', 'ukit', 'index', 'lib', 'index-core.mjs')).href;",
          'const mod = await import(modulePath);',
          "const stale = await mod.isIndexStale({ rootDir: process.cwd(), maxAgeMs: 24 * 60 * 60 * 1000 });",
          'console.log(stale ? "true" : "false");',
        ].join('\n'),
      ],
      { cwd: currentDir() },
    );
    expect(staleStdout.trim()).toBe('true');
  });

  itc('ships symlinked source-file indexing in the installed index mirror', async () => {
    await installOnce();

    try {
      await fs.mkdir(path.join(currentDir(), 'src'), { recursive: true });
      await fs.mkdir(path.join(currentDir(), 'shared'), { recursive: true });
      await fs.writeFile(
        path.join(currentDir(), 'shared', 'shared.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
        'utf8',
      );
      // TASK-021: discovery only indexes a symlinked file when its real path
      // stays inside the project root, so the alias target must live in-root.
      await fs.symlink(
        path.join(currentDir(), 'shared', 'shared.js'),
        path.join(currentDir(), 'src', 'fileOps.js'),
      );

      await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

      const files = JSON.parse(
        await fs.readFile(path.join(currentDir(), '.cache', 'index', 'files.json'), 'utf8'),
      );
      expect(files.items.map((item) => item.filePath)).toContain('src/fileOps.js');

      const { stdout } = await execFileAsync(
        'node',
        ['.claude/ukit/index/query-index.mjs', 'writeFileAtomic', '--limit', '10'],
        { cwd: currentDir() },
      );
      expect(stdout).toContain('src/fileOps.js');
    } finally {
      await fs.rm(path.join(currentDir(), 'shared'), { recursive: true, force: true });
    }
  });

  itc('ships specs-root test handling in the installed index mirror', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src', 'pages'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'specs', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'pages', 'LoginFlow.js'),
      `export function LoginFlow() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'specs', 'pages', 'LoginFlow.js'),
      `import { LoginFlow } from '../../src/pages/LoginFlow.js';\ntest('LoginFlow', () => expect(LoginFlow()).toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const testsMap = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.cache', 'index', 'tests-map.json'), 'utf8'),
    );
    expect(testsMap.items.find((item) => item.sourceFile === 'src/pages/LoginFlow.js')?.tests ?? []).toEqual([
      'specs/pages/LoginFlow.js',
    ]);

    const { stdout: featureStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'LoginFlow page', '--limit', '10'],
      { cwd: currentDir() },
    );
    expect(featureStdout).toContain('src/pages/LoginFlow.js');
    expect(featureStdout).not.toMatch(/\n\d+\.\s+specs\/pages\/LoginFlow\.js\b/);

    const { stdout: testStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'LoginFlow spec', '--limit', '10'],
      { cwd: currentDir() },
    );
    expect(testStdout).toContain('specs/pages/LoginFlow.js');
  });

  itc('ships root test-lane handling in the installed index mirror', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src', 'pages'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'test', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'pages', 'LoginFlow.js'),
      `export function LoginFlow() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'test', 'pages', 'LoginFlow.js'),
      `import { LoginFlow } from '../../src/pages/LoginFlow.js';\ntest('LoginFlow', () => expect(LoginFlow()).toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const testsMap = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.cache', 'index', 'tests-map.json'), 'utf8'),
    );
    expect(testsMap.items.find((item) => item.sourceFile === 'src/pages/LoginFlow.js')?.tests ?? []).toEqual([
      'test/pages/LoginFlow.js',
    ]);

    const { stdout: featureStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'LoginFlow page', '--limit', '10'],
      { cwd: currentDir() },
    );
    expect(featureStdout).toContain('src/pages/LoginFlow.js');
    expect(featureStdout).not.toMatch(/\n\d+\.\s+test\/pages\/LoginFlow\.js\b/);

    const { stdout: testStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'LoginFlow test', '--limit', '10'],
      { cwd: currentDir() },
    );
    expect(testStdout).toContain('test/pages/LoginFlow.js');
  });

  itc('tolerates corrupt installed query artifacts without crashing the shipped query-index helper', async () => {
    await fs.mkdir(path.join(currentDir(), 'src', 'core'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'core', 'fileOps.js'),
      `export function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    await fs.writeFile(path.join(currentDir(), '.cache', 'index', 'files.json'), '{not-json', 'utf8');

    const { stdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'writeFileAtomic'],
      { cwd: currentDir() },
    );

    // A damaged artifact is noticed by its digest and rebuilt, so the question is answered instead of coming back empty.
    expect(stdout).toContain('[ukit:index:query] stale index refreshed');
    expect(stdout).toMatch(/1\. src\/core\/fileOps\.js /);
    expect(JSON.parse(await fs.readFile(path.join(currentDir(), '.cache', 'index', 'files.json'), 'utf8')).items.map((f) => f.filePath)).toContain('src/core/fileOps.js');
  });

  itc('auto-routes installed webapp-testing, debugging-toolkit, and research skills from natural prompt + target signals', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'research-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'e2e'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'core'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'e2e', 'checkout.spec.ts'),
      `test('checkout', async () => {});\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'core', 'session.js'),
      `export function createSession() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'components', 'App.jsx'),
      `export function App() { return null; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const { stdout: webappStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Use Playwright to verify the checkout flow in the local webapp and capture a screenshot',
        '--target',
        'e2e/checkout.spec.ts',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(webappStdout).toContain('webapp-testing');

    const { stdout: rootCauseStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Trace this deep stack trace back to the original trigger and find the root cause',
        '--target',
        'src/core/session.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(rootCauseStdout).toContain('debugging-toolkit');

    const { stdout: researchStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Research and compare TanStack Query vs SWR for this frontend stack using real-world examples',
        '--target',
        'src/components/App.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(researchStdout).toContain('research');
  });

  itc('auto-routes installed sql optimization, uiux design, and static canvas design skills from explicit prompts', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'design-sql-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'SQL', 'reporting'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'SQL', 'reporting', 'slow_orders.sql'),
      'select * from orders;\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'pages', 'LandingPage.jsx'),
      `export function LandingPage() { return null; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const { stdout: sqlStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Use EXPLAIN ANALYZE to tune this slow Postgres query and eliminate the Seq Scan with better index tuning',
        '--target',
        'SQL/reporting/slow_orders.sql',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(sqlStdout).toContain('sql-optimization-patterns');
    expect(sqlStdout).toContain('postgres');

    const { stdout: frontendStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Build a premium landing page with a pixel-perfect hero, strong visual direction, and design system polish',
        '--target',
        'src/pages/LandingPage.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(frontendStdout).toContain('uiux');
    expect(frontendStdout).toContain('frontend');

    const { stdout: canvasStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Create a museum-quality poster as a static PNG artwork for this launch campaign',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(canvasStdout).toContain('canvas-design');
  });

  itc('auto-routes installed executing-plans, file-organizer, pdf, and pptx from explicit task prompts', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'ops-docs-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'plans'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'incoming'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'slides'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'plans', 'checkout-rollout.md'),
      '# Checkout rollout plan\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'incoming', 'application.pdf'),
      'fake pdf bytes\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'slides', 'quarterly-review.pptx'),
      'fake pptx bytes\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const { stdout: plansStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Execute this plan in controlled batches and report back at review checkpoints',
        '--target',
        'plans/checkout-rollout.md',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(plansStdout).toContain('executing-plans');
    expect(plansStdout).toContain('delegate: subagent-driven-development');
    const plansState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(plansState.routeSummary.delegateHint).toBe('subagent-driven-development');

    const { stdout: organizerStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Help me organize this messy folder and dedupe duplicate files',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(organizerStdout).toContain('file-organizer');

    const { stdout: pdfStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fill this PDF form and extract the tables from the report',
        '--target',
        'incoming/application.pdf',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(pdfStdout).toContain('pdf');
    expect(pdfStdout).not.toContain('next: read-skill-instructions');
    expect(pdfStdout).not.toContain('helper: resolve-context.mjs');
    const pdfState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(pdfState.routeSummary.nextActionType).toBe('read-skill-instructions');
    expect(pdfState.routeSummary.helperHint).toBeNull();
    expect(pdfState).not.toHaveProperty('helpers');

    const { stdout: pptxStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Update this presentation deck layout and speaker notes in the pptx file',
        '--target',
        'slides/quarterly-review.pptx',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(pptxStdout).toContain('pptx');
  });

  itc('auto-routes installed pdf-processing-pro and sharing-skills from explicit specialist prompts', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'specialist-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'incoming'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), '.claude', 'skills', 'my-skill'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'incoming', 'scanned-invoices.pdf'),
      'fake scanned pdf bytes\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.claude', 'skills', 'my-skill', 'SKILL.md'),
      '# My skill\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const { stdout: pdfProStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Build a production-ready batch OCR pipeline for scanned PDFs with validation and robust error handling',
        '--target',
        'incoming/scanned-invoices.pdf',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(pdfProStdout).toContain('pdf-processing-pro');
    expect(pdfProStdout).toContain('pdf');
    expect(pdfProStdout).not.toContain('next: read-skill-instructions');
    expect(pdfProStdout).not.toContain('helper: resolve-context.mjs');
    const pdfProState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(pdfProState.routeSummary.nextActionType).toBe('read-skill-instructions');
    expect(pdfProState).not.toHaveProperty('helpers');

    const { stdout: sharingStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Contribute this skill upstream, create a branch, push it, and open a PR to share it',
        '--target',
        '.claude/skills/my-skill/SKILL.md',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(sharingStdout).toContain('sharing-skills');
  });

  itc('routes standalone specialist prompts without forcing index build or helper-cache writes', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'standalone-specialist-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'incoming'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'incoming', 'application.pdf'),
      'fake pdf bytes\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(currentDir(), '.cache', 'index', 'files.json'))).toBe(false);
    expect(await fileExists(path.join(currentDir(), '.claude', 'ukit', 'resolve-context-cache.json'))).toBe(false);
    expect(await fileExists(path.join(currentDir(), '.claude', 'ukit', 'verify-context-cache.json'))).toBe(false);

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fill this PDF form and extract the tables from the report',
        '--target',
        'incoming/application.pdf',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    expect(stdout).toContain('pdf');
    expect(stdout).not.toContain('next: read-skill-instructions');
    expect(stdout).not.toContain('helper: resolve-context.mjs');
    expect(await fileExists(path.join(currentDir(), '.cache', 'index', 'files.json'))).toBe(false);
    expect(await fileExists(path.join(currentDir(), '.claude', 'ukit', 'resolve-context-cache.json'))).toBe(false);
    expect(await fileExists(path.join(currentDir(), '.claude', 'ukit', 'verify-context-cache.json'))).toBe(false);
  });

  itc('does not auto-route installed pdf skill for debug prompts that only mention a PDF-only parameter error', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'pdf-debug-routing-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'The read failed because a PDF-only parameter was included, so I’ll retry without it. Tôi hay bị lỗi này.',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    expect(stdout).toContain('debugging-toolkit');
    const routeState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(routeState.activeSkills.map((item) => item.id)).toEqual(['debugging-toolkit']);
  });

  itc('routes docker compose specialist prompts without forcing index build or helper-cache writes', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'docker-compose-specialist-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'compose.yaml'),
      'services:\n  web:\n    build: .\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(currentDir(), '.cache', 'index', 'files.json'))).toBe(false);
    expect(await fileExists(path.join(currentDir(), '.claude', 'ukit', 'resolve-context-cache.json'))).toBe(false);
    expect(await fileExists(path.join(currentDir(), '.claude', 'ukit', 'verify-context-cache.json'))).toBe(false);

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Package this app for Docker Compose production deployment',
        '--target',
        'compose.yaml',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    expect(stdout).toContain('docker-packaging');
    expect(stdout).not.toContain('next: read-skill-instructions');
    expect(stdout).not.toContain('helper: resolve-context.mjs');
    expect(await fileExists(path.join(currentDir(), '.cache', 'index', 'files.json'))).toBe(false);
    expect(await fileExists(path.join(currentDir(), '.claude', 'ukit', 'resolve-context-cache.json'))).toBe(false);
    expect(await fileExists(path.join(currentDir(), '.claude', 'ukit', 'verify-context-cache.json'))).toBe(false);
  });

  itc('reuses the same routed snapshot on repeated route-task calls without recomputing indexed context', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(currentDir(), 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(currentDir(), 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(currentDir(), 'resolve-count.txt');
    await fs.writeFile(
      path.join(currentDir(), '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  itc('does not rewrite route-cache on an immediate same-request route-task reuse', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(currentDir(), 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(currentDir(), 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const writeCountPath = path.join(currentDir(), 'route-cache-write-count.txt');
    await fs.writeFile(writeCountPath, '0', 'utf8');

    const preloadPath = path.join(currentDir(), 'count-route-cache-write.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const counterPath = ${JSON.stringify(writeCountPath)};
const originalReadFile = fsp.readFile.bind(fsp);
const originalWriteFile = fsp.writeFile.bind(fsp);

fsp.writeFile = async function patchedWriteFile(filePath, ...args) {
  const base = path.basename(String(filePath ?? ''));
  if (base === 'route-cache.json' || base.startsWith('route-cache.json.tmp-')) {
    const current = Number.parseInt(await originalReadFile(counterPath, 'utf8'), 10) || 0;
    await originalWriteFile(counterPath, String(current + 1), 'utf8');
  }
  return originalWriteFile(filePath, ...args);
};

fs.promises.writeFile = fsp.writeFile;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(currentDir(), '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const routeArgs = [
      '.codex/ukit/index/route-task.mjs',
      'Fix failing AdminHome test and add coverage',
      '--target',
      'src/pages/AdminHome.js',
      '--adapter',
      'codex',
    ];

    const env = {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
    };

    await execFileAsync('node', routeArgs, { cwd: currentDir(), env });
    await execFileAsync('node', routeArgs, { cwd: currentDir(), env });

    expect(await fs.readFile(writeCountPath, 'utf8')).toBe('1');
  });

  itc('reuses route policy while persisting a fresh task identity on an identical new request', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(currentDir(), 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(currentDir(), 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const writeCountPath = path.join(currentDir(), 'shared-state-write-count.txt');
    await fs.writeFile(writeCountPath, '0', 'utf8');

    const preloadPath = path.join(currentDir(), 'count-shared-state-write.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const counterPath = ${JSON.stringify(writeCountPath)};
const originalReadFile = fsp.readFile.bind(fsp);
const originalWriteFile = fsp.writeFile.bind(fsp);
const originalRename = fsp.rename.bind(fsp);

async function bumpSharedStateWriteCount() {
  const current = Number.parseInt(await originalReadFile(counterPath, 'utf8'), 10) || 0;
  await originalWriteFile(counterPath, String(current + 1), 'utf8');
}

fsp.writeFile = async function patchedWriteFile(filePath, ...args) {
  if (path.basename(String(filePath ?? '')) === 'skill-router-state.json') {
    await bumpSharedStateWriteCount();
  }
  return originalWriteFile(filePath, ...args);
};

// route-task persists the shared state via tmp+rename (writeJsonAtomic): the
// counter must observe the rename landing on skill-router-state.json, or an
// atomic write is invisible to this instrumentation.
fsp.rename = async function patchedRename(oldPath, newPath) {
  if (path.basename(String(newPath ?? '')) === 'skill-router-state.json') {
    await bumpSharedStateWriteCount();
  }
  return originalRename(oldPath, newPath);
};

fs.promises.writeFile = fsp.writeFile;
fs.promises.rename = fsp.rename;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(currentDir(), '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const routeArgs = [
      '.codex/ukit/index/route-task.mjs',
      'Fix failing AdminHome test and add coverage',
      '--target',
      'src/pages/AdminHome.js',
      '--adapter',
      'codex',
    ];
    const env = {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
    };

    await execFileAsync('node', routeArgs, { cwd: currentDir(), env });
    const first = JSON.parse(await fs.readFile(path.join(currentDir(), '.claude/ukit/skill-router-state.json'), 'utf8'));
    await execFileAsync('node', routeArgs, { cwd: currentDir(), env });
    const second = JSON.parse(await fs.readFile(path.join(currentDir(), '.claude/ukit/skill-router-state.json'), 'utf8'));

    expect(await fs.readFile(writeCountPath, 'utf8')).toBe('2');
    expect(second.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(second.routeSummary).toEqual(first.routeSummary);
  });

  itc('seeds resolve-context and verify-context helper caches from a fresh route-task computation', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(currentDir(), 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(currentDir(), 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(currentDir(), 'route-seeded-helper-count.txt');
    await fs.writeFile(
      path.join(currentDir(), '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ intent = '', targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: intent || 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const prompt = 'Fix failing AdminHome test and add coverage';

    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        prompt,
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        prompt,
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: currentDir() },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        prompt,
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: currentDir() },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });
});
