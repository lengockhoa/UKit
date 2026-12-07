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

describe('install pipeline integration (4/7)', { timeout: 60_000 }, () => {

  itc('bridges compact previous context into the installed Codex route-task shared state automatically', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(currentDir(), 'src/auth'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/auth'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/auth/login.js'),
      `export function login() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'tests/auth/login.test.js'),
      `import { login } from '../../src/auth/login.js';\ntest('login', () => expect(login()).toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL', why: 'Need ACID guarantees', when: Date.UTC(2026, 3, 21, 8, 0, 0) },
        ],
        activeRules: ['quality first'],
        updatedAt: Date.UTC(2026, 3, 21, 8, 0, 0),
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'memory', 'sessions', 'auth-flow.json'),
      JSON.stringify({
        id: 'auth-flow',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint'],
        nextSteps: ['add refresh token flow'],
        endedAt: Date.UTC(2026, 3, 21, 9, 0, 0),
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement PostgreSQL authentication flow',
        '--target',
        'src/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('previous-context:');
    expect(stdout).toContain('Use PostgreSQL');
    expect(stdout).toContain('Implement authentication flow');
    expect(sharedState.previousContext?.line).toContain('Use PostgreSQL');
    expect(sharedState.previousContext?.line).toContain('Implement authentication flow');
    expect(sharedState.previousContext?.selectedIds).toContain('project:demo-project');
    expect(sharedState.previousContext?.selectedIds).toContain('session:auth-flow');
  });

  itc('compacts long previous context snapshots before storing them in shared route state', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(currentDir(), 'src/auth'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/auth'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/auth/login.js'),
      `export function login() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'tests/auth/login.test.js'),
      `import { login } from '../../src/auth/login.js';\ntest('login', () => expect(login()).toBe(true));\n`,
      'utf8',
    );

    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL', why: 'Need ACID guarantees', when: Date.UTC(2026, 3, 21, 8, 0, 0) },
          { what: 'Use Prisma', why: 'Need schema sync', when: Date.UTC(2026, 3, 21, 8, 10, 0) },
          { what: 'Partition auth tables', why: 'Need scale', when: Date.UTC(2026, 3, 21, 8, 20, 0) },
        ],
        activeRules: ['quality first', 'avoid token waste', 'keep diffs small'],
        updatedAt: Date.UTC(2026, 3, 21, 8, 20, 0),
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'memory', 'sessions', 'auth-flow.json'),
      JSON.stringify({
        id: 'auth-flow',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint', 'added token guard', 'added audit trail'],
        nextSteps: ['add refresh token flow', 'add e2e coverage'],
        endedAt: Date.UTC(2026, 3, 21, 9, 0, 0),
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement PostgreSQL authentication flow',
        '--target',
        'src/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('previous-context:');
    expect(stdout).toContain('project=Demo Project');
    expect(stdout).toContain('session=Implement authentication flow');
    expect(stdout).toContain('Use PostgreSQL');
    expect(stdout).toContain('quality first');
    expect(stdout).toContain('added login endpoint');
    expect(stdout).toContain('add refresh token flow');
    expect(stdout).toContain('+2 more');
    expect(stdout).not.toContain('[project]');
    expect(stdout).not.toContain('[session]');
    expect(stdout).not.toContain('Partition auth tables');
    expect(stdout).not.toContain('added audit trail');
    expect(sharedState.previousContext?.line).toContain('+2 more');
    expect(sharedState.previousContext?.line).toContain('Use PostgreSQL');
    expect(sharedState.previousContext?.line).not.toContain('Partition auth tables');
  });

  itc('skips previous-context memory injection for simple direct-target installed route-task lanes', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(currentDir(), 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe(true));\n`,
      'utf8',
    );

    await fs.mkdir(path.join(currentDir(), '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        memory: { enabled: true, progressiveRetrieval: true },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [{ what: 'Keep AdminHome tests stable', why: 'avoid regressions' }],
        activeRules: ['quality first'],
        updatedAt: Date.UTC(2026, 3, 21, 8, 0, 0),
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'memory', 'sessions', 'adminhome-test.json'),
      JSON.stringify({
        id: 'adminhome-test',
        projectId: 'demo-project',
        taskDescription: 'Fix failing AdminHome test',
        outcome: 'done',
        keyActions: ['updated AdminHome assertions'],
        nextSteps: ['add coverage'],
        endedAt: Date.UTC(2026, 3, 21, 9, 0, 0),
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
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

    const sharedState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).not.toContain('previous-context:');
    expect(sharedState.routingContext.taskType).toBe('simple');
    expect(sharedState).not.toHaveProperty('previousContext');
  });

  itc('invalidates installed route-task reuse when shared previous context changes for the same prompt', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(currentDir(), 'src/auth'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/auth'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/auth/login.js'),
      `export function login() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'tests/auth/login.test.js'),
      `import { login } from '../../src/auth/login.js';\ntest('login', () => expect(login()).toBe(true));\n`,
      'utf8',
    );

    const projectMemoryPath = path.join(currentDir(), '.ukit', 'storage', 'memory', 'projects', 'demo-project.json');
    const sessionMemoryPath = path.join(currentDir(), '.ukit', 'storage', 'memory', 'sessions', 'auth-flow.json');

    await fs.writeFile(
      projectMemoryPath,
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL', why: 'Need ACID guarantees', when: Date.UTC(2026, 3, 21, 8, 0, 0) },
        ],
        activeRules: ['quality first'],
        updatedAt: Date.UTC(2026, 3, 21, 8, 0, 0),
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      sessionMemoryPath,
      JSON.stringify({
        id: 'auth-flow',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint'],
        nextSteps: ['add refresh token flow'],
        endedAt: Date.UTC(2026, 3, 21, 9, 0, 0),
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const first = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement PostgreSQL authentication flow',
        '--target',
        'src/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    const firstState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    await fs.writeFile(
      projectMemoryPath,
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL schema-per-tenant', why: 'Need isolated auth data', when: Date.UTC(2026, 3, 21, 10, 0, 0) },
        ],
        activeRules: ['quality first'],
        updatedAt: Date.UTC(2026, 3, 21, 10, 0, 0),
      }, null, 2),
      'utf8',
    );

    const second = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement PostgreSQL authentication flow',
        '--target',
        'src/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    const secondState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(first.stdout).toContain('Use PostgreSQL');
    expect(second.stdout).toContain('Use PostgreSQL schema-per-tenant');
    expect(second.stdout).not.toContain('previous-context: [project] Demo Project — decisions: Use PostgreSQL — rules: quality first');
    expect(firstState.previousContext?.line).not.toBe(secondState.previousContext?.line);
    expect(firstState.requestKey).not.toBe(secondState.requestKey);
  });

  itc('bridges recent compressed command output into the installed Codex route-task shared state automatically', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'src/core'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'cache', 'output-history.json'),
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: '- Recent command: npx vitest run (exit 1)\n- Error: invalid token\n- Tests 1 failed | 42 passed (43)',
            timestamp: Date.now(),
            tokensBefore: 500,
            tokensAfter: 200,
            savedTokens: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('recent-output:');
    expect(stdout).toContain('invalid token');
    expect(stdout).toContain('1 failed | 42 passed');
    expect(sharedState.recentOutput?.line).toContain('invalid token');
    expect(sharedState.recentOutput?.line).toContain('1 failed | 42 passed');
  });

  itc('compacts long recent output snapshots before storing them in shared route state', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'src/core'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'cache', 'output-history.json'),
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: [
              '- Recent command: npx vitest run (exit 1)',
              '- FAIL tests/core/fileOps.test.js > file ops > writes atomically',
              '- Error: EACCES permission denied',
              '- at src/core/fileOps.js:41:13',
              '- AssertionError: expected true to be false',
              '- Tests 1 failed | 42 passed (43)',
              '- Duration 1.23s',
            ].join('\n'),
            timestamp: Date.now(),
            tokensBefore: 900,
            tokensAfter: 280,
            savedTokens: 620,
          },
        ],
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('recent-output:');
    expect(stdout).toContain('recent-output: cmd=npx vitest run (exit 1)');
    expect(stdout).toContain('FAIL tests/core/fileOps.test.js');
    expect(stdout).toContain('EACCES permission denied');
    expect(stdout).toContain('src/core/fileOps.js:41:13');
    expect(stdout).toContain('Tests 1 failed | 42 passed');
    expect(stdout).toContain('+2 more');
    expect(stdout).not.toContain('recent-output: - Recent command:');
    expect(stdout).not.toContain('Duration 1.23s');
    expect(sharedState.recentOutput?.line).toContain('+2 more');
    expect(sharedState.recentOutput?.line).toContain('src/core/fileOps.js:41:13');
    expect(sharedState.recentOutput?.line).not.toContain('Duration 1.23s');
  });

  itc('skips recent-output snapshot reads for simple direct-target testing lanes in installed route-task', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(currentDir(), 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), '.ukit', 'storage', 'cache', 'output-history.json'),
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: '- Recent command: npx vitest run (exit 1)\n- FAIL tests/pages/AdminHome.test.js\n- Tests 1 failed | 42 passed (43)',
            timestamp: Date.now(),
            tokensBefore: 500,
            tokensAfter: 200,
            savedTokens: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );

    const readCountPath = path.join(currentDir(), 'route-task-output-read-count.txt');
    await fs.writeFile(readCountPath, '0', 'utf8');

    const preloadPath = path.join(currentDir(), 'count-route-output-history-read.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const counterPath = ${JSON.stringify(readCountPath)};
const originalReadFile = fsp.readFile.bind(fsp);

fsp.readFile = async function patchedReadFile(filePath, ...args) {
  const normalizedPath = String(filePath ?? '');
  if (normalizedPath.endsWith(path.join('ukit', 'storage', 'cache', 'output-history.json'))) {
    const current = Number.parseInt(await originalReadFile(counterPath, 'utf8'), 10) || 0;
    await fs.promises.writeFile(counterPath, String(current + 1), 'utf8');
  }
  return originalReadFile(filePath, ...args);
};

fs.promises.readFile = fsp.readFile;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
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
        cwd: currentDir(),
        env: {
          ...process.env,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
        },
      },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).not.toContain('recent-output:');
    expect(sharedState).not.toHaveProperty('recentOutput');
    expect(await fs.readFile(readCountPath, 'utf8')).toBe('0');
  });

  itc('invalidates installed route-task reuse when recent compressed command output changes for the same prompt', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'src/core'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );

    const outputHistoryPath = path.join(currentDir(), '.ukit', 'storage', 'cache', 'output-history.json');
    await fs.writeFile(
      outputHistoryPath,
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: '- Recent command: npx vitest run (exit 1)\n- Error: invalid token\n- Tests 1 failed | 42 passed (43)',
            timestamp: Date.now(),
            tokensBefore: 500,
            tokensAfter: 200,
            savedTokens: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const first = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    const firstState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    await fs.writeFile(
      outputHistoryPath,
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: '- Recent command: npx vitest run (exit 1)\n- Error: unexpected semicolon\n- Tests 2 failed | 41 passed (43)',
            timestamp: Date.now() + 1_000,
            tokensBefore: 520,
            tokensAfter: 220,
            savedTokens: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );

    const second = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    const secondState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(first.stdout).toContain('invalid token');
    expect(second.stdout).toContain('unexpected semicolon');
    expect(firstState.recentOutput?.line).not.toBe(secondState.recentOutput?.line);
    expect(firstState.requestKey).not.toBe(secondState.requestKey);
  });

  itc('keeps installed context-only route summaries compact and surfaces the resolver as a helper hint', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('summary: task=simple');
    expect(stdout).toContain('targets=src/core/fileOps.js');
    expect(stdout).not.toContain('next: pull-indexed-context');
    expect(stdout).not.toContain('helper: resolve-context.mjs type=simple');
    expect(stdout).not.toContain('helper: resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(stdout).not.toContain('summary: task=simple | targets=src/core/fileOps.js | next=node .codex/ukit/index/resolve-context.mjs');
    expect(stdout).not.toContain('summary: task=simple | targets=src/core/fileOps.js | next=pull-indexed-context | helper=');
    expect(sharedState).not.toHaveProperty('helpers');
    expect(sharedState.routeSummary.nextActionType).toBe('pull-indexed-context');
    expect(sharedState.routeSummary.nextActionCommand).toBeNull();
    expect(sharedState.routeSummary.helperHint).toBe('resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(sharedState.routeSummary.line).not.toContain('node .codex/ukit/index/resolve-context.mjs');
  });

  itc('does not resurrect stale shared-state policy text in installed route-task summaries when structured policyMode is explicitly cleared', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    const sharedStatePath = path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json');
    const sharedState = JSON.parse(await fs.readFile(sharedStatePath, 'utf8'));
    sharedState.routeSummary = {
      ...sharedState.routeSummary,
      line: 'task=simple | targets=src/core/fileOps.js | policy=auto-run-targeted | next=yarn test tests/core/fileOps.test.js',
      policyMode: null,
      delegateHint: null,
      nextActionType: null,
      nextActionCommand: null,
      helperHint: null,
    };
    await fs.writeFile(sharedStatePath, JSON.stringify(sharedState), 'utf8');

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    expect(stdout).toContain('summary: task=simple | targets=src/core/fileOps.js');
    expect(stdout).not.toContain('policy=auto-run-targeted');
    expect(stdout).not.toContain('next:');
  });

  itc('loads the hidden duraone skill from the installed route-task helper when DuraOne signals appear', async () => {
    await installOnce();

    await fs.mkdir(path.join(currentDir(), '.claude', 'skills', 'duraone'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), '.claude', 'skills', 'duraone', 'SKILL.md'),
      '# duraone\n',
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'FE_DuraOne', 'src', 'composables'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Refactor FE_DuraOne agreement composable theo đúng style DuraOne',
        '--target',
        'FE_DuraOne/src/composables/useAgreement.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('duraone');
    expect(sharedState.activeSkills.map((item) => item.id)).toContain('duraone');
  });

  itc('auto-installs the hidden duraone skill on DuraOne-shaped projects with only ukit install', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'duraone-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'FE_DuraOne', 'src', 'composables'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(result.stackContext.detectedPacks).toContain('duraone');
    expect(await fileExists(path.join(currentDir(), '.claude', 'skills', 'duraone', 'SKILL.md'))).toBe(true);
    expect(
      await fileExists(path.join(currentDir(), '.claude', 'skills', 'duraone', 'references', 'frontend.md')),
    ).toBe(true);

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Làm theo kiểu của thằng duraone cho agreement composable này',
        '--target',
        'FE_DuraOne/src/composables/useAgreement.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    expect(stdout).toContain('duraone');
  });

  itc('prunes stale DuraOne managed files on reinstall when DuraOne signals disappear', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'duraone-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'apps', 'web', 'FE_DuraOne', 'src', 'composables'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(currentDir(), 'apps', 'web', 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const duraoneSkillPath = path.join(currentDir(), '.claude', 'skills', 'duraone', 'SKILL.md');
    const duraoneRefPath = path.join(currentDir(), '.claude', 'skills', 'duraone', 'references', 'frontend.md');
    expect(await fileExists(duraoneSkillPath)).toBe(true);
    expect(await fileExists(duraoneRefPath)).toBe(true);

    await fs.rm(path.join(currentDir(), 'apps'), { recursive: true, force: true });

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(result.stackContext.detectedPacks).not.toContain('duraone');
    expect(await fileExists(duraoneSkillPath)).toBe(false);
    expect(await fileExists(duraoneRefPath)).toBe(false);

    const metadata = JSON.parse(
      await fs.readFile(path.join(currentDir(), '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'),
    );
    const trackedPaths = (metadata.files || []).map((entry) => (typeof entry === 'string' ? entry : entry?.p));
    expect(trackedPaths).not.toContain('.claude/skills/duraone/SKILL.md');
    expect(trackedPaths).not.toContain('.claude/skills/duraone/references/frontend.md');
  });

  itc('prunes the obsolete managed UKit env example on reinstall', async () => {
    await installOnce();

    const envExamplePath = path.join(currentDir(), '.claude', 'ukit', '.env.example');
    await fs.mkdir(path.dirname(envExamplePath), { recursive: true });
    await fs.writeFile(envExamplePath, 'UKIT_SMALL_TASK_MODEL=unic-lite\n', 'utf8');

    const metadataPath = path.join(currentDir(), '.claude', 'ukit', '.ukit', 'install.json');
    const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
    metadata.files = [...(metadata.files || []), {
      p: '.claude/ukit/.env.example',
      t: 'config',
      h: crypto.createHash('sha256').update('UKIT_SMALL_TASK_MODEL=unic-lite\n').digest('hex'),
    }];
    await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(envExamplePath)).toBe(false);

    const updatedMetadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
    const trackedPaths = (updatedMetadata.files || []).map((entry) => (typeof entry === 'string' ? entry : entry?.p));
    expect(trackedPaths).not.toContain('.claude/ukit/.env.example');
  });

  itc('backs up and reports pack-gated skill files pruned when a heuristic pack flips off (C92-C-02)', async () => {
    // Audit repro: the backend-api pack is keyed on `src/api` alone, so a plain
    // rename flips it off and the obsolete-path prune unlinks the skill file.
    // Before the fix that unlink was silent and wrote no .bak.
    const pc = {
      ...pathConfig(),
      backupRoot: path.join(currentDir(), '.claude', 'ukit', '.ukit', 'backups'),
    };
    await fs.mkdir(path.join(currentDir(), 'src', 'api'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({ name: 'prune-probe', version: '1.0.0' }, null, 2),
      'utf8',
    );
    const homeDir = path.join(currentDir(), 'home');

    const first = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
      homeDir,
    });
    expect(first.stackContext.detectedPacks).toContain('backend-api');

    const skillPath = path.join(currentDir(), '.claude', 'skills', 'backend-api', 'SKILL.md');
    expect(await fileExists(skillPath)).toBe(true);
    await fs.rename(path.join(currentDir(), 'src', 'api'), path.join(currentDir(), 'src', 'routes'));

    const second = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
      homeDir,
    });
    expect(second.stackContext.detectedPacks).not.toContain('backend-api');
    expect(await fileExists(skillPath)).toBe(false);

    // The removed content must land in a timestamped .bak — same discipline
    // as every overwrite_with_backup write.
    const backups = (await fs.readdir(pc.backupRoot, { recursive: true }).catch(() => []))
      .map(String)
      .filter((name) => name.includes('.claude/skills/backend-api/SKILL.md'));
    expect(backups.length).toBeGreaterThanOrEqual(1);

    // And the removal must be surfaced — a silently unlinked file fails.
    expect(second.prune?.removed ?? 0).toBeGreaterThanOrEqual(1);
    expect(second.prune?.paths ?? []).toContain('.claude/skills/backend-api/SKILL.md');
  });

  itc('keeps an owner-edited pack-gated skill file when its pack flips off (M5-S2)', async () => {
    const pc = {
      ...pathConfig(),
      backupRoot: path.join(currentDir(), '.claude', 'ukit', '.ukit', 'backups'),
    };
    await fs.mkdir(path.join(currentDir(), 'src', 'api'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({ name: 'prune-probe', version: '1.0.0' }, null, 2),
      'utf8',
    );
    const homeDir = path.join(currentDir(), 'home');
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false, homeDir });
    const skillPath = path.join(currentDir(), '.claude', 'skills', 'backend-api', 'SKILL.md');
    await fs.appendFile(skillPath, '\n# TEAM CUSTOMIZATION\n', 'utf8');
    await fs.rename(path.join(currentDir(), 'src', 'api'), path.join(currentDir(), 'src', 'routes'));

    const second = await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false, homeDir });
    expect(await fileExists(skillPath)).toBe(true);
    expect(await fs.readFile(skillPath, 'utf8')).toContain('# TEAM CUSTOMIZATION');
    expect(second.prune?.keptModified ?? []).toContain('.claude/skills/backend-api/SKILL.md');
  });

  itc('auto-routes installed frontend-vue, backend-api, and postgres skills from natural prompt + target signals', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'full-stack-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
          express: '^5.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'src', 'composables'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'api', 'auth'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'SQL', 'qas', 'view'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'api', 'auth', 'login.js'),
      `export async function login() { return { ok: true }; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'SQL', 'qas', 'view', 'v_agreement.sql'),
      'select 1;\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const { stdout: frontendStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Refactor Nuxt composable này và giữ đúng Vue pattern',
        '--target',
        'src/composables/useAgreement.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(frontendStdout).toContain('frontend-vue');

    const { stdout: backendStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix API endpoint login bug này',
        '--target',
        'src/api/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(backendStdout).toContain('backend-api');

    const { stdout: sqlStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Review PostgreSQL view optimization này',
        '--target',
        'SQL/qas/view/v_agreement.sql',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(sqlStdout).toContain('postgres');
  });

  itc('auto-routes installed frontend and delivery skills from natural prompt + target signals', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'frontend-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'src', 'components'), { recursive: true });
    await fs.mkdir(path.join(currentDir(), 'src', 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(currentDir(), 'src', 'components', 'CheckoutCard.jsx'),
      `export function CheckoutCard() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(currentDir(), 'src', 'lib', 'invoiceExport.js'),
      `export function invoiceExport() { return true; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: currentDir() });

    const { stdout: frontendStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Polish this UI component accessibility and responsive layout',
        '--target',
        'src/components/CheckoutCard.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(frontendStdout).toContain('frontend');

    const { stdout: deliveryStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement invoice export feature end to end',
        '--target',
        'src/lib/invoiceExport.js',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );
    expect(deliveryStdout).toContain('delivery');
  });

  itc('auto-routes installed docker packaging work from natural prompt + target signals', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'docker-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'src', 'components'), { recursive: true });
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

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Package this React app into Docker with a Dockerfile and docker compose setup',
        '--target',
        'src/components/App.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    expect(stdout).toContain('docker-packaging');
    expect(stdout).toContain('frontend');
    expect(stdout).not.toContain('backend-api');
  });

  itc('keeps the installed index-first route for prompt-only docker work when a code skill is also routed', async () => {
    await fs.writeFile(
      path.join(currentDir(), 'package.json'),
      JSON.stringify({
        name: 'docker-prompt-only-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(currentDir(), 'src', 'components'), { recursive: true });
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

    expect(await fileExists(path.join(currentDir(), '.cache', 'index', 'files.json'))).toBe(false);

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Build a Dockerfile and package this frontend UI into Docker for production deployment',
        '--adapter',
        'codex',
      ],
      { cwd: currentDir() },
    );

    expect(stdout).toContain('docker-packaging');
    expect(stdout).toContain('frontend');
    expect(stdout).not.toContain('next: pull-indexed-context');
    expect(stdout).not.toContain('helper: resolve-context.mjs type=simple');
    expect(await fileExists(path.join(currentDir(), '.cache', 'index', 'files.json'))).toBe(true);
  });
});
