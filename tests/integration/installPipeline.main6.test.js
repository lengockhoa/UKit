import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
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

let tmpDir;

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

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-install-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig() {
  return {
    projectRoot: tmpDir,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'),
    // Mirrors buildPathConfig (src/core/paths.js): production always supplies a
    // backup root, so the suite exercises overwrite_with_backup and the
    // C92-C-02 prune-backup lane rather than the refusal fallback.
    backupRoot: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups'),
  };
}

// Install-once: first call per file installs into a golden dir, later calls clone it (tests/helpers/installGolden.js).
async function installOnce(tools) {
  const variant = tools ?? 'default';
  const extra = tools
    ? { selectedAdapterItemIds: toSelectedAdapterItemIds(resolveOptionalToolKeys(tools)) }
    : {};
  if (!(await installFromGolden(tmpDir, variant, extra))) {
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pathConfig(), dryRun: false, ...extra });
  }
}

afterAll(() => disposeGoldens());

describe('install pipeline integration (6/7)', { timeout: 60_000 }, () => {

  it('treats direct test targets as related tests in shipped helpers even without .test/.spec suffix', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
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

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'tests/pages/LoginFlow.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'tests/pages/LoginFlow.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index', generatedAtMs: 1700000000000 };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const helperArgs = [
      '--target',
      'tests/pages/LoginFlow.js',
      '--type',
      'simple',
    ];

    const resolveResult = await execFileAsync(
      'node',
      ['.claude/ukit/index/resolve-context.mjs', ...helperArgs],
      { cwd: tmpDir },
    );
    const verifyResult = await execFileAsync(
      'node',
      ['.claude/ukit/index/verify-context.mjs', ...helperArgs],
      { cwd: tmpDir },
    );

    expect(resolveResult.stdout).toContain('relatedTests: tests/pages/LoginFlow.js');
    expect(verifyResult.stdout).toContain('mode: targeted-tests-first');
    expect(verifyResult.stdout).toContain('commands: yarn test tests/pages/LoginFlow.js');
  });

  it('keeps shipped resolve-context output compact for simple direct-target tasks that already have direct tests', async () => {
    await installOnce();

    await fs.mkdir(path.join(tmpDir, 'src/composables'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'src/composables/useAuth.js'),
      `export function useAuth() { return { login: () => true }; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `import { useAuth } from '../composables/useAuth.js';\nexport function AdminHome() { return useAuth(); }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminReports.js'),
      `import { useAuth } from '../composables/useAuth.js';\nexport function AdminReports() { return useAuth(); }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBeTruthy(); });\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('primaryTargets: src/pages/AdminHome.js');
    expect(stdout).toContain('relatedTests: tests/pages/AdminHome.test.js');
    expect(stdout).toContain('sharedAbstractions: none');
    expect(stdout).toContain('analogFiles: none');
  });

  it('compacts long fallback verification lanes in the shipped verify-context helper output', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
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
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/pages', 'AdminHome.js'), 'export function AdminHome() { return true; }\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.test.js'), 'test("a", () => expect(true).toBe(true));\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.a11y.test.js'), 'test("b", () => expect(true).toBe(true));\n', 'utf8');

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType || 'non-trivial',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js', 'tests/pages/AdminHome.a11y.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000000,
  };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const verifyResult = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'review auth ui flow',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'non-trivial',
      ],
      { cwd: tmpDir },
    );

    expect(verifyResult.stdout).toContain('mode: targeted-tests-first');
    expect(verifyResult.stdout).toContain('commands: yarn test tests/pages/AdminHome.test.js | same-command: tests/pages/AdminHome.a11y.test.js');
    expect(verifyResult.stdout).toContain('fallback: yarn test, yarn lint, +1 more');
    expect(verifyResult.stdout).toContain('reasons: relatedTests, riskySkillOrTask');
    expect(verifyResult.stdout).not.toContain('commands: yarn test tests/pages/AdminHome.test.js, yarn test tests/pages/AdminHome.a11y.test.js');
    expect(verifyResult.stdout).not.toContain('fallback: yarn test, yarn lint, yarn typecheck');
  });

  it('compacts repeated npm targeted verification commands without hiding the shared executable prefix', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'npm@10.9.0',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/pages', 'AdminHome.js'), 'export function AdminHome() { return true; }\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.test.js'), 'test("a", () => expect(true).toBe(true));\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.a11y.test.js'), 'test("b", () => expect(true).toBe(true));\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.visual.test.js'), 'test("c", () => expect(true).toBe(true));\n', 'utf8');

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType || 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [
      'tests/pages/AdminHome.test.js',
      'tests/pages/AdminHome.a11y.test.js',
      'tests/pages/AdminHome.visual.test.js',
    ],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000000,
  };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const verifyResult = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'review auth ui flow',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(verifyResult.stdout).toContain('mode: targeted-tests-first');
    expect(verifyResult.stdout).toContain('commands: npm test -- tests/pages/AdminHome.test.js | same-command: tests/pages/AdminHome.a11y.test.js');
    expect(verifyResult.stdout).not.toContain('commands: npm test -- tests/pages/AdminHome.test.js, npm test -- tests/pages/AdminHome.a11y.test.js');
    expect(verifyResult.stdout).not.toContain('AdminHome.visual.test.js');
    expect(verifyResult.stdout).toContain('fallback: npm run lint, npm run typecheck');
    expect(verifyResult.stdout).toContain('policy: auto-run-targeted');
  });

  it('compacts docs-only verification notes in the shipped verify-context helper output', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          lint: 'eslint docs --ext .md',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'PROJECT.md'), '# Demo Project\n', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType || 'simple',
    primaryTargets: [targetFile || 'docs/PROJECT.md'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000000,
  };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const verifyResult = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'refresh project docs',
        '--target',
        'docs/PROJECT.md',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(verifyResult.stdout).toContain('mode: docs-only');
    expect(verifyResult.stdout).toContain('fallback: yarn lint');
    expect(verifyResult.stdout).toContain('notes: docs-only: prefer docs syntax/format checks; broad tests not default');
    expect(verifyResult.stdout).not.toContain('Docs-focused change: prefer docs syntax/format verification if available; broad test runs are not the default.');
  });

  it('reuses route-seeded helper caches for target-only helper invocations', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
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

    const resolveCountPath = path.join(tmpDir, 'target-only-helper-cache-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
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
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: intent || 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index', generatedAtMs: 1700000000000 };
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
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  it('reuses helper context caches before recomputing context in route-task', async () => {
    await installOnce();

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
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
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(tmpDir, 'route-uses-helper-cache-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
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
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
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

    const helperArgs = [
      'Fix failing AdminHome test and add coverage',
      '--target',
      'src/pages/AdminHome.js',
      '--type',
      'simple',
    ];

    await execFileAsync('node', ['.claude/ukit/index/resolve-context.mjs', ...helperArgs], { cwd: tmpDir });
    await execFileAsync('node', ['.claude/ukit/index/verify-context.mjs', ...helperArgs], { cwd: tmpDir });
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  it('invalidates route-task reuse when verification environment changes under the same index timestamp', async () => {
    await installOnce();

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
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
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(tmpDir, 'route-verification-env-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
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

    const routeArgs = [
      '.codex/ukit/index/route-task.mjs',
      'Fix failing AdminHome test and add coverage',
      '--target',
      'src/pages/AdminHome.js',
      '--adapter',
      'codex',
    ];

    await execFileAsync('node', routeArgs, { cwd: tmpDir });
    const firstSharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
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

    await execFileAsync('node', routeArgs, { cwd: tmpDir });

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
    expect(sharedState.requestKey).not.toBe(firstSharedState.requestKey);
    expect(sharedState.routeSummary.fallbackCommands).toContain('yarn typecheck');
  });

  it('reuses verification env snapshot instead of probing lockfiles again in route-task helper', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '# yarn lock\n', 'utf8');

    const accessCountPath = path.join(tmpDir, 'route-task-lock-access-count.txt');
    await fs.writeFile(accessCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-route-lock-access.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const tracked = new Set(['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
const counterPath = ${JSON.stringify(accessCountPath)};
const originalAccess = fsp.access.bind(fsp);

fsp.access = async function patchedAccess(filePath, ...args) {
  const basename = path.basename(String(filePath ?? ''));
  if (tracked.has(basename)) {
    const current = Number.parseInt(await fsp.readFile(counterPath, 'utf8'), 10) || 0;
    await fsp.writeFile(counterPath, String(current + 1), 'utf8');
  }
  return originalAccess(filePath, ...args);
};

fs.promises.access = fsp.access;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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

export async function getIndexArtifactGeneratedAt() {
  return Date.now();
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
      {
        cwd: tmpDir,
        env: {
          ...process.env,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
        },
      },
    );

    expect(await fs.readFile(accessCountPath, 'utf8')).toBe('0');
  });

  it('skips lockfile fingerprint probes in route-task helper when packageManager is declared in package.json', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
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
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '# yarn lock\n', 'utf8');

    const statCountPath = path.join(tmpDir, 'route-task-lock-stat-count.txt');
    await fs.writeFile(statCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-route-lock-stat.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const tracked = new Set(['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
const counterPath = ${JSON.stringify(statCountPath)};
const originalStat = fsp.stat.bind(fsp);

fsp.stat = async function patchedStat(filePath, ...args) {
  const basename = path.basename(String(filePath ?? ''));
  if (tracked.has(basename)) {
    const current = Number.parseInt(await fs.promises.readFile(counterPath, 'utf8'), 10) || 0;
    await fs.promises.writeFile(counterPath, String(current + 1), 'utf8');
  }
  return originalStat(filePath, ...args);
};

fs.promises.stat = fsp.stat;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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

export async function getIndexArtifactGeneratedAt() {
  return Date.now();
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
      {
        cwd: tmpDir,
        env: {
          ...process.env,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
        },
      },
    );

    expect(await fs.readFile(statCountPath, 'utf8')).toBe('0');
  });

  it('reuses a recent non-last routed snapshot on route-task helper calls to avoid recomputing context', async () => {
    await installOnce();

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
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
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminReports.js'), `export function AdminReports() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminReports.test.js'), `test('AdminReports', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(tmpDir, 'route-lru-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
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
    relatedTests: [targetFile === 'src/pages/AdminReports.js' ? 'tests/pages/AdminReports.test.js' : 'tests/pages/AdminHome.test.js'],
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
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminReports test and add coverage',
        '--target',
        'src/pages/AdminReports.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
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
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('2');

    const routeCache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'), 'utf8'),
    );
    expect(Array.isArray(routeCache.entries)).toBe(true);
    expect(routeCache.entries).toHaveLength(2);
    expect(routeCache.entries[0]).not.toHaveProperty('source');
    expect(routeCache.entries[0]).not.toHaveProperty('ts');

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(sharedState).not.toHaveProperty('indexGeneratedAtMs');
  });

  it('preserves user-filled docs and config files on re-install (skip strategy)', async () => {
    const existingProject = 'Existing project notes\nLine 2\n';
    const existingMemory = 'Existing memory notes\n';
    const existingClaude = 'Existing CLAUDE local rules\n';

    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'PROJECT.md'), existingProject);
    await fs.writeFile(path.join(tmpDir, 'docs', 'MEMORY.md'), existingMemory);
    await fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), existingClaude);

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const projectDoc = await fs.readFile(path.join(tmpDir, 'docs', 'PROJECT.md'), 'utf8');
    const memoryDoc = await fs.readFile(path.join(tmpDir, 'docs', 'MEMORY.md'), 'utf8');
    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');

    // skip strategy: user docs (PROJECT, MEMORY) preserved; instruction files (CLAUDE.md, AGENTS.md)
    // use managed_template: owner content is kept in place and the UKit sections are refreshed.
    expect(projectDoc).toContain(existingProject);
    expect(memoryDoc).toContain(existingMemory);
    expect(claudeMd).toContain(existingClaude);
    expect(claudeMd).toContain('## Core Rule');
  });

  it('does not install unmanaged templates when auto-discovery is disabled', async () => {
    // A copy of the templates carries the unmanaged file: the repository itself stays unchanged while other checks read it.
    const templatesRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-unmanaged-template-'));
    try {
      await fs.cp(path.join(PACKAGE_ROOT, 'template_project'), templatesRoot, { recursive: true });
      await fs.mkdir(path.join(templatesRoot, 'extra'), { recursive: true });
      await fs.writeFile(path.join(templatesRoot, 'extra', 'unmanaged.md'), '# Unmanaged');
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: { ...pathConfig(), templatesRoot },
        dryRun: false,
      });

      // Should NOT be installed because autoDiscoverTemplates is false in manifest
      expect(await fileExists(path.join(tmpDir, 'CLAUDE.md'))).toBe(true);
      expect(await fileExists(path.join(tmpDir, 'extra', 'unmanaged.md'))).toBe(false);
    } finally {
      await fs.rm(templatesRoot, { recursive: true, force: true });
    }
  });

  // TASK-002 / SPEC FR-004 + security rule — case 3: install detects a leftover
  // opencode.json, warns via the canonical steer message, and never writes, merges,
  // repairs, or deletes it. The file is the user's to remove.
  it('leaves a pre-existing opencode.json untouched and emits the steer warning', async () => {
    const opencodeConfigPath = path.join(tmpDir, 'opencode.json');
    const before = '{ "legacy": true, "default_agent": "build" }\n';
    await fs.writeFile(opencodeConfigPath, before);
    const statBefore = await fs.stat(opencodeConfigPath);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let warnCalls;
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
      });
      // Capture before restore — mockRestore clears recorded calls.
      warnCalls = warnSpy.mock.calls.map((args) => args.join(' '));
    } finally {
      warnSpy.mockRestore();
    }

    expect(warnCalls.some((line) => line.includes('opencode.json detected'))).toBe(true);
    expect(warnCalls.some((line) => line.includes('rm opencode.json'))).toBe(true);

    // Content and mtime unchanged — install never opened it for writing.
    await expect(fs.readFile(opencodeConfigPath, 'utf8')).resolves.toBe(before);
    const statAfter = await fs.stat(opencodeConfigPath);
    expect(statAfter.mtimeMs).toBe(statBefore.mtimeMs);
  });

  it('does not create opencode.json or .opencode/ on a fresh install', async () => {
    await installOnce();

    expect(await fileExists(path.join(tmpDir, 'opencode.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.opencode'))).toBe(false);
  });

  it('installs shared route/output reuse guidance for the Codex adapter', async () => {
    await installOnce();

    const agentsDoc = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    const codexReadme = await fs.readFile(path.join(tmpDir, '.codex', 'README.md'), 'utf8');

    expect(agentsDoc).toContain('.claude/ukit/skill-router-state.json');
    expect(agentsDoc).toContain('node .claude/ukit/index/route-task.mjs');
    expect(agentsDoc).toContain('.ukit/storage/cache/output-history.json');
    expect(agentsDoc).toContain('recent-output');
    expect(agentsDoc).toContain('Do not ask normal contributors to run internal helper commands');
    expect(codexReadme).toContain('node .codex/ukit/index/route-task.mjs');
    expect(codexReadme).toContain('recent-output');
    expect(codexReadme).toContain('never ask end users to run them');
  });

  it('multi-tool adapters are idempotent on second run', async () => {
    const pc = pathConfig();

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const result2 = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // All items should be unchanged on second run
    expect(result2.summary.create).toBe(0);
    expect(result2.summary.update).toBe(0);
  });

  it('P0-1: install.json includes tracked files list after install', async () => {
    const pc = pathConfig();
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    expect(Array.isArray(meta.files)).toBe(true);
    expect(meta.files.length).toBeGreaterThan(0);
    // Entries should be objects with relative path and type fields
    const first = meta.files[0];
    expect(typeof first.p).toBe('string');
    expect(typeof first.t).toBe('string');
    // Paths must be relative (no leading /)
    expect(first.p.startsWith('/')).toBe(false);
    // Should include a known core file
    expect(
      meta.files.some(
        (f) =>
          f.p.includes('feature-implementer.md') ||
          f.p.includes('bug-debugger.md') ||
          f.p.includes('AGENTS.md'),
      ),
    ).toBe(true);
  });

  it('P0-1: re-install accumulates files across runs (tracked files not lost)', async () => {
    const pc = pathConfig();

    // First run
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });
    const meta1 = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    const count1 = meta1.files.length;

    // Second run (idempotent — writes are empty, but files should be retained)
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });
    const meta2 = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));

    // File count must not drop on re-install
    expect(meta2.files.length).toBeGreaterThanOrEqual(count1);
  });

  it('P1: does not delete user files with legacy-named paths on fresh install', async () => {
    // Create files with legacy names BEFORE any UKit install — these must survive.
    // cleanupLegacyPaths() must NOT run on a fresh install (no prior install.json).
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'skills', 'delivery.md'), '# My delivery notes');

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Legacy cleanup must NOT have run — user files preserved
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'delivery.md'))).toBe(true);
  });
});
