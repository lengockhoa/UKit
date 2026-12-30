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

describe('install pipeline integration (3/7)', { timeout: 60_000 }, () => {

  it('reuses build freshness output on stale query-index and triage helper rebuilds instead of rereading generatedAt', async () => {
    await installOnce();

    const counterPath = path.join(tmpDir, 'query-triage-stale-counts.json');
    await fs.writeFile(
      counterPath,
      JSON.stringify({
        query: { generatedAt: 0, stale: 0, build: 0 },
        triage: { generatedAt: 0, stale: 0, build: 0 },
      }),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function currentHelper() {
  const script = String(process.argv[1] || '');
  if (script.includes('triage.mjs')) return 'triage';
  return 'query';
}

async function bump(key) {
  const helper = currentHelper();
  const counts = JSON.parse(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'));
  counts[helper][key] = (counts[helper][key] ?? 0) + 1;
  await fs.writeFile(${JSON.stringify(counterPath)}, JSON.stringify(counts), 'utf8');
}

export async function queryCodeIndex() {
  return [];
}

export async function triageBug({ signature }) {
  return {
    lane: 'fast',
    confidence: 0.9,
    signature,
    suspectFiles: ['src/core/fileOps.js'],
    analogFiles: [],
    recommendedTestCommand: 'yarn test tests/core/fileOps.test.js',
  };
}

export async function buildCodeIndex() {
  await bump('build');
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000123,
  };
}

export async function isIndexStale() {
  await bump('stale');
  return true;
}

export async function getIndexArtifactGeneratedAt() {
  await bump('generatedAt');
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/triage.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );

    const counts = JSON.parse(await fs.readFile(counterPath, 'utf8'));
    expect(counts).toEqual({
      query: {
        generatedAt: 1,
        stale: 1,
        build: 1,
      },
      triage: {
        generatedAt: 1,
        stale: 1,
        build: 1,
      },
    });
  });

  it('reuses cached query-index helper results when the request and index are unchanged', async () => {
    await installOnce();

    const queryCountPath = path.join(tmpDir, 'query-index-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function queryCodeIndex({ query, limit }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(queryCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(queryCountPath)}, String(count + 1), 'utf8');
  return [
    {
      filePath: 'src/core/fileOps.js',
      score: limit,
      tests: ['tests/core/fileOps.test.js'],
      reasons: [query],
    },
  ];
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

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'writeFileAtomic EACCES',
        '--limit',
        '3',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'writeFileAtomic EACCES',
        '--limit',
        '3',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(queryCountPath, 'utf8')).toBe('1');

    const rawCache = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'query-index-cache.json'), 'utf8');
    const cache = JSON.parse(rawCache);
    expect(cache.requestKey).toBeTruthy();
    expect(cache.requestKey).not.toContain('AdminHome');
    expect(cache.requestKey).not.toContain('"query"');
    expect(rawCache).not.toContain('"indexGeneratedAtMs"');
    expect(cache).not.toHaveProperty('result');
    expect(cache.entries[0]).toHaveProperty('result');
    expect(cache.entries[0]).not.toHaveProperty('indexGeneratedAtMs');
    expect(rawCache).not.toContain('\n  "');
  });

  it('reuses cached triage helper results when the request and index are unchanged', async () => {
    await installOnce();

    const triageCountPath = path.join(tmpDir, 'triage-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function triageBug({ signature }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(triageCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(triageCountPath)}, String(count + 1), 'utf8');
  return {
    lane: 'fast',
    confidence: 0.9,
    signature,
    suspectFiles: ['src/core/fileOps.js'],
    analogFiles: ['src/core/fileOpsFallback.js'],
    recommendedTestCommand: 'yarn test tests/core/fileOps.test.js',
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

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/triage.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/triage.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(triageCountPath, 'utf8')).toBe('1');

    const rawCache = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'triage-cache.json'), 'utf8');
    const cache = JSON.parse(rawCache);
    expect(cache.requestKey).toBeTruthy();
    expect(cache.requestKey).not.toContain('writeFileAtomic EACCES');
    expect(cache.requestKey).not.toContain('"signature"');
    expect(rawCache).not.toContain('"indexGeneratedAtMs"');
    expect(cache).not.toHaveProperty('result');
    expect(cache.entries[0]).toHaveProperty('result');
    expect(cache.entries[0]).not.toHaveProperty('indexGeneratedAtMs');
    expect(rawCache).not.toContain('\n  "');
  });

  it('reuses verification fingerprint entries instead of probing lockfiles again in verify-context helper', async () => {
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

    const accessCountPath = path.join(tmpDir, 'verify-context-lock-access-count.txt');
    await fs.writeFile(accessCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-lock-access.cjs');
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

    const resolveCountPath = path.join(tmpDir, 'verify-context-fingerprint-count.txt');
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

export async function isIndexStale() {
  return false;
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
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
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

  it('skips lockfile fingerprint probes in verify-context helper when packageManager is declared in package.json', async () => {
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

    const statCountPath = path.join(tmpDir, 'verify-context-lock-stat-count.txt');
    await fs.writeFile(statCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-verify-lock-stat.cjs');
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
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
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

  it('reuses cached verify-context helper results when the request and verification env are unchanged', async () => {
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

    const resolveCountPath = path.join(tmpDir, 'verify-context-count.txt');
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
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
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
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');

    const rawCache = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'verify-context-cache.json'), 'utf8');
    const cache = JSON.parse(rawCache);
    expect(cache.requestKey).toBeTruthy();
    expect(cache.requestKey).not.toContain('Fix failing AdminHome test');
    expect(cache.requestKey).not.toContain('"intent"');
    expect(rawCache).not.toContain('"projectFingerprint"');
    expect(rawCache).not.toContain('"indexGeneratedAtMs"');
    expect(cache).not.toHaveProperty('result');
    expect(cache.entries[0]).toHaveProperty('result');
    expect(cache.entries[0]).not.toHaveProperty('projectFingerprint');
    expect(cache.entries[0]).not.toHaveProperty('indexGeneratedAtMs');
    expect(rawCache).not.toContain('\n  "');
  });

  it('reuses resolve-context helper cache before recomputing context in verify-context helper', async () => {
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

    const resolveCountPath = path.join(tmpDir, 'verify-uses-context-cache-count.txt');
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
      'Fix failing AdminHome test',
      '--target',
      'src/pages/AdminHome.js',
      '--type',
      'simple',
    ];

    await execFileAsync('node', ['.claude/ukit/index/resolve-context.mjs', ...helperArgs], { cwd: tmpDir });
    await execFileAsync('node', ['.claude/ukit/index/verify-context.mjs', ...helperArgs], { cwd: tmpDir });

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  it('does not rewrite resolve-context cache when verify-context reuses a non-last cached context entry', async () => {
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

    const writeCountPath = path.join(tmpDir, 'verify-context-resolve-cache-write-count.txt');
    await fs.writeFile(writeCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-verify-context-resolve-cache-write.cjs');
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
  if (base === 'resolve-context-cache.json' || base.startsWith('resolve-context-cache.json.tmp-')) {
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
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [targetFile === 'src/pages/Reports.js' ? 'tests/pages/Reports.test.js' : 'tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: targetFile === 'src/pages/Reports.js' ? 'tests/pages/Reports.test.js' : 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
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

    const env = {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
    };

    await execFileAsync(
      'node',
      ['.claude/ukit/index/resolve-context.mjs', 'Fix AdminHome test', '--target', 'src/pages/AdminHome.js', '--type', 'simple'],
      { cwd: tmpDir, env },
    );
    await execFileAsync(
      'node',
      ['.claude/ukit/index/resolve-context.mjs', 'Fix Reports test', '--target', 'src/pages/Reports.js', '--type', 'simple'],
      { cwd: tmpDir, env },
    );
    await execFileAsync(
      'node',
      ['.claude/ukit/index/verify-context.mjs', 'Fix AdminHome test', '--target', 'src/pages/AdminHome.js', '--type', 'simple'],
      { cwd: tmpDir, env },
    );

    expect(await fs.readFile(writeCountPath, 'utf8')).toBe('2');
  });

  it('keeps multiple recent verify-context helper results so alternating plans reuse cached context', async () => {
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

    const resolveCountPath = path.join(tmpDir, 'verify-context-lru-count.txt');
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
        '.claude/ukit/index/verify-context.mjs',
        'Fix AdminHome test',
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
        'Fix AdminReports test',
        '--target',
        'src/pages/AdminReports.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('2');

    const cache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'verify-context-cache.json'), 'utf8'),
    );
    expect(Array.isArray(cache.entries)).toBe(true);
    expect(cache.entries).toHaveLength(2);
  });

  it('invalidates verify-context helper cache when verification environment changes', async () => {
    await installOnce();

    const packageJsonPath = path.join(tmpDir, 'package.json');
    await fs.writeFile(
      packageJsonPath,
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

    const resolveCountPath = path.join(tmpDir, 'verify-context-invalidate-count.txt');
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
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    await fs.writeFile(
      packageJsonPath,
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

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('2');
  });

  it('installs the task-routing helper so Codex can derive skill + context + verify next steps concretely', async () => {
    await installOnce();

    const codexSettings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.codex', 'settings.json'), 'utf8'),
    );

    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'index', 'route-task.mjs'))).toBe(true);
    const runtimeConfig = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), 'utf8'),
    );

    expect(runtimeConfig._help.README.muc_dich).toContain('file cấu hình runtime duy nhất');
    expect(runtimeConfig._help.cac_chinh_sua_thuong_gap.compact_codex_khi_gan_150k_token.co_the_tang_len).toBe(150000);
    expect(runtimeConfig.compact.codexContext.budgetTokens).toBe(100000);
    expect(codexSettings.skillRouter.helperCommand).toContain('node .codex/ukit/index/route-task.mjs');
    expect(codexSettings.skillRouter.preferHelperForComplexRouting).toBe(true);
    expect(codexSettings.skillRouter.sharedStateFile).toBe('.claude/ukit/skill-router-state.json');
    expect(codexSettings.skillRouter.delegationBridge.sharedStateField).toBe('routeSummary.delegateHint');
    expect(codexSettings.skillRouter.delegationBridge.displaySummaryField).toBe('routeSummary.line');
    expect(codexSettings.skillRouter.delegationBridge.structuredLaneFields).toEqual([
      'routeSummary.nextActionType',
      'routeSummary.nextActionCommand',
      'routeSummary.helperHint',
      'routeSummary.policyMode',
    ]);
    expect(codexSettings.skillRouter.delegationBridge.preferIndexFirstBeforeDelegating).toBe(true);
    expect(codexSettings.skillRouter.smallTaskModel).toMatchObject({
      configPath: '.ukit/storage/config.json',
      configField: 'subagents.smallTaskModel',
      default: 'unic-lite',
      agent: 'ukit-small-task-maintainer',
      internalOnly: true,
    });
    expect(codexSettings.skillRouter.smallTaskModel.useFor).toContain('task-cleanup');
    expect(codexSettings.skillRouter.smallTaskModel.useFor).toContain('compact-decision');
    expect(codexSettings.skillRouter.smallTaskModel.useFor).toContain('codex-context-budget');
    expect(codexSettings.skillRouter.smallTaskModel.useFor).toContain('doc-summarization');
    expect(codexSettings.skillRouter.smallTaskModel.keepMainModelFor).toContain('security');
    expect(codexSettings.skillRouter.smallTaskModel.keepMainModelFor).toContain('deep-reasoning');
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.nonBlocking).toBe(true);
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.executionMode).toBe('sidecar-parallel');
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.mustNotBlockMainTask).toBe(true);
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.maxSidecarWaitMs).toBe(0);
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.decisions).toContain('step-budget-enough');
    expect(codexSettings.skillRouter.smallTaskModel.agentContext.preserveClaudePreCompact).toBe(true);
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.budgetTokens).toBe(100000);
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.compactTarget).toBe(150);
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.compactTargetUnit).toBe('lines');
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.compactTargetRecommendedRange).toEqual([120, 170]);
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.compactTargetMax).toBe(170);
  });

  it('runs the installed route-task helper to suggest a concrete Codex next step from indexed context', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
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

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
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
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('skills:');
    expect(stdout).toContain('testing-quality');
    expect(stdout).toContain('debugging-toolkit');
    expect(stdout).toContain('summary: task=simple');
    expect(stdout).toContain('targets=src/pages/AdminHome.js');
    expect(stdout).toContain('tests=tests/pages/AdminHome.test.js');
    expect(stdout).toContain('policy=auto-run-targeted');
    expect(stdout).toContain('next: yarn test tests/pages/AdminHome.test.js');
    expect(sharedState.source).toBe('task-route');
    expect(sharedState.activeSkills.map((item) => item.id)).toContain('testing-quality');
    expect(sharedState.activeSkills[0]).not.toHaveProperty('reasons');
    expect(sharedState.activeSkills[0]).not.toHaveProperty('score');
    expect(sharedState).not.toHaveProperty('nextAction');
    expect(sharedState.helpers.verificationHelperHint).toBe('verify-context.mjs target=src/pages/AdminHome.js type=simple');
    expect(sharedState).not.toHaveProperty('contextRecommendation');
    expect(sharedState).not.toHaveProperty('verificationRecommendation');
    expect(sharedState.routeSummary.policyMode).toBe('auto-run-targeted');
    expect(sharedState.routeSummary.nextActionType).toBe('run-primary-verification');
    expect(sharedState.routeSummary.nextActionCommand).toBe('yarn test tests/pages/AdminHome.test.js');
    expect(sharedState.routeSummary).not.toHaveProperty('nextAction');
    expect(sharedState.requestKey).toBeTruthy();
    expect(sharedState.requestKey).not.toContain('Fix failing AdminHome test and add coverage');
    expect(sharedState.requestKey).not.toContain('"promptText"');
    expect(sharedState.fingerprint).toBeTruthy();
    expect(sharedState.fingerprint).not.toContain('task=simple');
    expect(sharedState.fingerprint).not.toContain('yarn test tests/pages/AdminHome.test.js');
    expect(sharedState.fingerprint).toBe(computeStructuredRouteFingerprint(sharedState));
    expect(sharedState).not.toHaveProperty('indexGeneratedAtMs');
    expect(sharedState.routingContext.lastExplicitUserPromptText).toBe('Fix failing AdminHome test and add coverage');
    // Target is authoritative semantic identity, not disposable context detail.
    expect(sharedState.routingContext.targetFile).toBe('src/pages/AdminHome.js');
    expect(sharedState.semanticIdentity.targetFile).toBe(sharedState.routingContext.targetFile);
    expect(sharedState.routingContext).not.toHaveProperty('contextIntent');
    expect(sharedState.routeSummary).not.toHaveProperty('skillPaths');
    expect(sharedState.routeSummary).not.toHaveProperty('primaryTargets');
    expect(sharedState.routeSummary).not.toHaveProperty('relatedTests');
    expect(sharedState.routeSummary).not.toHaveProperty('styleFiles');
  });

  it('records compact route audit entries and flips repeated write-only routes into execute-current-milestone', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export function writeFileAtomic(input) { return input; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', () => expect(writeFileAtomic(true)).toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Update the small loading message in this page',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
        // ae0f4f9b9 (repeat count per task): only a return of the SAME task is a repeat; the same words as a new
        // request start at one, so both calls name one task instance.
        '--task-instance-id',
        'task-admin-loading-message',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Add a one-line guard when the input is null',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Update the small loading message in this page',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
        // ae0f4f9b9 (repeat count per task): only a return of the SAME task is a repeat; the same words as a new
        // request start at one, so both calls name one task instance.
        '--task-instance-id',
        'task-admin-loading-message',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    const audit = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8'),
    );

    // Implementation must still owe both concrete edits and verification; rescue
    // prioritizes the missing write without discarding the verification obligation.
    expect(sharedState.routeSummary.executionContract.completionEvidence).toEqual(
      expect.arrayContaining(['write-evidence', 'verification-evidence']),
    );
    expect(sharedState.routeSummary.continuationState).toMatchObject({
      required: true,
      reasons: ['missing-write-evidence', 'missing-verification-evidence'],
      repeatCount: 2,
      stuckRisk: 'elevated',
      rescueMode: 'finish-write-before-more-analysis',
      wideningBlocked: true,
      milestonePriority: 'execute-current-milestone',
      nextMilestone: 'finish-write-before-more-analysis',
    });
    expect(sharedState.routeSummary.nextActionType).toBe('execute-current-milestone');
    expect(sharedState.routeSummary.nextActionCommand).toBeNull();
    expect(sharedState.routeSummary.helperHint).toBeNull();

    expect(Array.isArray(audit.entries)).toBe(true);
    expect(audit.entries.length).toBeGreaterThan(0);
    expect(audit.entries[0]).toMatchObject({
      source: 'task-route',
      adapter: 'codex',
      executionMode: 'local-fix',
      nextActionType: 'execute-current-milestone',
      nextMilestone: 'finish-write-before-more-analysis',
      repeatCount: 2,
      rescueMode: 'finish-write-before-more-analysis',
      wideningBlocked: true,
    });
    expect(audit.entries[0].promptFingerprint).toBeTruthy();
    expect(audit.entries[0].candidateModes[0]).toMatchObject({
      mode: 'local-fix',
    });
    expect(audit.entries.some((entry) => entry.targetFile === 'src/pages/AdminHome.js')).toBe(true);
    expect(JSON.stringify(audit)).not.toContain('Update the small loading message in this page');
  });

  it('routes Vietnamese security review prompts through the installed Codex route-task helper', async () => {
    await installOnce();

    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/sessionGate.js'),
      `export function sessionGate() { return true; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Kiểm tra thay đổi xác thực đăng nhập và quyền truy cập',
        '--target',
        'src/core/sessionGate.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('skills:');
    expect(stdout).toContain('code-review');
    expect(stdout).toContain('discover-security');
    expect(sharedState.activeSkills.map((item) => item.id)).toEqual([
      'code-review',
      'discover-security',
    ]);
    expect(sharedState.routingContext.taskType).toBe('non-trivial');
  });

  it('finds English code paths from Vietnamese queries in the installed query-index helper', async () => {
    await installOnce();

    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/routeCache.js'),
      `export function readRouteCacheEntry() { return 'cache'; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'sửa lỗi bộ nhớ đệm đường dẫn',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('src/core/routeCache.js');
  });

  it('routes installed living-status helper lanes without hijacking concrete docs edits', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: { test: 'vitest' },
      }, null, 2),
      'utf8',
    );
    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const openEnded = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Project đang ở đâu, nên làm gì tiếp theo?',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(openEnded.stdout).toContain('skills: next-step');

    const explicitStatusUpdate = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Wrap up this session and update STATUS.md with current state',
        '--target',
        'docs/WORKLOG.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(explicitStatusUpdate.stdout).toContain('skills: update-status');

    const docsEdit = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Update STATUS.md template wording only',
        '--target',
        'docs/STATUS.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(docsEdit.stdout).toContain('skills: docs-quality');
    expect(docsEdit.stdout).not.toContain('skills: update-status');

    const tasksCleanup = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Dọn TASKS.md, clean completed duplicate tasks only',
        '--target',
        'docs/TASKS.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(tasksCleanup.stdout).toContain('skills: docs-quality');

    const queuedNext = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Pick next task from TASKS.md Ready for AI',
        '--target',
        'docs/TASKS.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(queuedNext.stdout).toContain('skills: next-step');
  });

  it('runs the installed canonical route-task helper for shared adapter routes too', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('skills: debugging-toolkit');
    expect(stdout).toContain('summary: task=simple');
    expect(stdout).toContain('targets=src/core/fileOps.js');
    expect(stdout).toContain('next: yarn test tests/core/fileOps.test.js');
    expect(sharedState.routeSummary.nextActionCommand).toBe('yarn test tests/core/fileOps.test.js');
    expect(sharedState.fingerprint).toBe(computeStructuredRouteFingerprint(sharedState));
  });

  it('keeps Codex route state distinct from shared Claude route state while reusing canonical helper lanes', async () => {
    await installOnce();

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
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
      ],
      { cwd: tmpDir },
    );
    const claudeState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    const { stdout } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    const codexState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('skills: debugging-toolkit');
    expect(codexState.routingContext.adapter).toBe('codex');
    expect(claudeState.routingContext.adapter).toBe('claude');
    expect(codexState.requestKey).not.toBe(claudeState.requestKey);
    expect(codexState.fingerprint).not.toBe(claudeState.fingerprint);
    expect(codexState.fingerprint).toBe(computeStructuredRouteFingerprint(codexState));
  });

  it('falls back to claude and emits a warning when unknown --adapter opencode is passed', async () => {
    await installOnce();

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: { test: 'vitest' },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      'export async function writeFileAtomic() { return true; }\n',
      'utf8',
    );

    const { stdout, stderr } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'opencode',
      ],
      { cwd: tmpDir },
    );

    expect(stderr).toContain('route-task: unknown --adapter "opencode" — falling back to claude');
    expect(stdout).toContain('[ukit:route]');
    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.routingContext.adapter).toBe('claude');
  });

  it('runs the installed Codex-native route-task helper with native helper lanes', async () => {
    await installOnce();

    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('skills: debugging-toolkit');
    expect(stdout).toContain('summary: task=simple');
    expect(stdout).toContain('targets=src/core/fileOps.js');
    expect(stdout).not.toContain('helper: resolve-context.mjs type=simple');
    expect(stdout).not.toContain('helper: resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(sharedState).not.toHaveProperty('helpers');
    expect(sharedState.routeSummary.helperHint).toBe('resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(sharedState.routeSummary.nextActionType).toBe('pull-indexed-context');
    expect(sharedState.routeSummary.nextActionCommand).toBeNull();
    expect(sharedState.fingerprint).toBe(computeStructuredRouteFingerprint(sharedState));
  });
});
