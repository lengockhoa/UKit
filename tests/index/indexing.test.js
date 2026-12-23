import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

import { buildCodeIndex, getIndexArtifactGeneratedAt, inspectIndexStaleness, isIndexStale } from '../../src/index/buildIndex.js';
import { queryAnalog, queryCodeIndex } from '../../src/index/queryIndex.js';
import { resolveContext } from '../../src/index/resolveContext.js';
import { triageBug } from '../../src/bug/triageBug.js';
import * as queryIndexModule from '../../src/index/queryIndex.js';
import { INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-'));

  await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });

  await fs.writeFile(
    path.join(tmpDir, 'src/core/fileOps.js'),
    `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
  );

  await fs.writeFile(
    path.join(tmpDir, 'src/core/applyPlan.js'),
    `import { writeFileAtomic } from './fileOps.js';\n\nexport async function applyPlan(plan) {\n  return writeFileAtomic(plan.path, plan.content);\n}\n`,
  );

  await fs.writeFile(
    path.join(tmpDir, 'tests/core/applyPlan.test.js'),
    `import { applyPlan } from '../../src/core/applyPlan.js';\n\ntest('applyPlan writes file', async () => {\n  await applyPlan({ path: 'a', content: 'b' });\n});\n`,
  );

  await fs.writeFile(
    path.join(tmpDir, 'docs/BUG_INDEX.md'),
    `# BUG INDEX\n\n## 2026-03-22\n- Signature: writeFileAtomic EACCES\n- Files changed: src/core/fileOps.js, src/core/applyPlan.js\n`,
  );
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readIndexArtifact(rootDir, artifactName) {
  const fullPath = path.join(rootDir, '.cache', 'index', artifactName);
  return JSON.parse(await fs.readFile(fullPath, 'utf8'));
}

describe('code index pipeline', () => {
  it('builds index artifacts under .cache/index', async () => {
    const summary = await buildCodeIndex({ rootDir: tmpDir });

    expect(summary.fileCount).toBeGreaterThan(0);
    expect(summary.symbolCount).toBeGreaterThan(0);

    const artifacts = [
      'files.json',
      'symbols.json',
      'imports.json',
      'tests-map.json',
      'hotspots.json',
      'archetypes.json',
      'relations.json',
      'analogs.json',
    ];

    for (const artifact of artifacts) {
      const fullPath = path.join(tmpDir, '.cache/index', artifact);
      await expect(fs.access(fullPath)).resolves.toBeUndefined();
    }
  });

  it('writes each index artifact through a temporary file before renaming it into place', async () => {
    const renameSpy = vi.spyOn(fs, 'rename');

    try {
      await buildCodeIndex({ rootDir: tmpDir });

      const artifactRenames = renameSpy.mock.calls
        .filter(([, destination]) => String(destination).includes(`${path.sep}.cache${path.sep}index${path.sep}`));
      const renamedArtifacts = new Set(artifactRenames.map(([, destination]) => path.basename(String(destination))));

      expect(renamedArtifacts).toEqual(new Set([
        'files.json',
        'symbols.json',
        'imports.json',
        'calls.json',
        'tests-map.json',
        'hotspots.json',
        'archetypes.json',
        'relations.json',
        'analogs.json',
        'edit-graph.json',
        'meta.json',
      ]));
      expect(artifactRenames.every(([temporaryPath]) => String(temporaryPath).includes('.tmp-'))).toBe(true);
    } finally {
      renameSpy.mockRestore();
    }
  });

  it('builds function call artifact for exported functions', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-calls-'));

    try {
      await fs.mkdir(path.join(appDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src/math.js'),
        `export function addOne(value) {\n  return normalize(value) + 1;\n}\n\nfunction normalize(value) {\n  return Number(value);\n}\n\nconst ignored = () => normalize(1);\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const calls = JSON.parse(await fs.readFile(path.join(appDir, '.cache/index/calls.json'), 'utf8'));
      expect(calls.schemaVersion).toBe(INDEX_SCHEMA_VERSION);
      expect(calls.items).toContainEqual(expect.objectContaining({
        filePath: 'src/math.js',
        symbol: 'addOne',
        exported: true,
        calls: expect.arrayContaining(['normalize']),
      }));
      expect(calls.items).toContainEqual(expect.objectContaining({
        filePath: 'src/math.js',
        symbol: 'normalize',
        exported: false,
        calls: expect.arrayContaining(['Number']),
      }));
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('skips secondary artifact reads on a fresh index build with no previous cache', async () => {
    const readSpy = vi.spyOn(fs, 'readFile');

    try {
      await buildCodeIndex({ rootDir: tmpDir });

      const artifactReads = readSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.cache${path.sep}index${path.sep}`))
        .map((filePath) => path.basename(filePath))
        // The build lock's owner file lives under the index dir; only the
        // JSON artifacts are index reads.
        .filter((name) => name.endsWith('.json'))
        .sort();

      expect(artifactReads).toEqual(['files.json']);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('skips stat calls for untracked non-style files during discovery', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/assets'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/assets/logo.png'), 'png-bytes');
    await fs.writeFile(path.join(tmpDir, 'src/assets/icon.svg'), 'svg-bytes');
    await fs.writeFile(path.join(tmpDir, 'src/assets/theme.css'), '.theme { color: red; }\n');

    const statSpy = vi.spyOn(fs, 'stat');
    try {
      await buildCodeIndex({ rootDir: tmpDir });

      const statPaths = statSpy.mock.calls.map(([filePath]) => String(filePath));
      expect(statPaths).not.toContain(path.join(tmpDir, 'src/assets/logo.png'));
      expect(statPaths).not.toContain(path.join(tmpDir, 'src/assets/icon.svg'));
      expect(statPaths).toContain(path.join(tmpDir, 'src/assets/theme.css'));
    } finally {
      statSpy.mockRestore();
    }
  });

  it('skips secondary code-reuse artifact reads when a rebuild cannot reuse previous indexed code data', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-no-reuse-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/core'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/core'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/core/fileOps.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/core/applyPlan.js'),
        `import { writeFileAtomic } from './fileOps.js';\nexport async function applyPlan(plan) {\n  return writeFileAtomic(plan.path, plan.content);\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/core/applyPlan.test.js'),
        `import { applyPlan } from '../../src/core/applyPlan.js';\n\ntest('applyPlan writes file', async () => {\n  await applyPlan({ path: 'a', content: 'b' });\n});\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      await fs.rm(path.join(appDir, 'src/core/applyPlan.js'));
      await fs.writeFile(
        path.join(appDir, 'src/core/fileOps.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return String(content).toUpperCase();\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/core/executePlan.js'),
        `import { writeFileAtomic } from './fileOps.js';\nexport async function executePlan(plan) {\n  return writeFileAtomic(plan.path, plan.content);\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/core/applyPlan.test.js'),
        `import { executePlan } from '../../src/core/executePlan.js';\n\ntest('executePlan writes file', async () => {\n  await executePlan({ path: 'a', content: 'b' });\n});\n`,
      );

      const readSpy = vi.spyOn(fs, 'readFile');

      try {
        await buildCodeIndex({ rootDir: appDir });

        const artifactReads = readSpy.mock.calls
          .map(([filePath]) => String(filePath))
          .filter((filePath) => filePath.includes(`${path.sep}.cache${path.sep}index${path.sep}`))
          .map((filePath) => path.basename(filePath))
          // The build lock's owner file lives under the index dir; only the
          // JSON artifacts are index reads.
          .filter((name) => name.endsWith('.json'))
          .sort();

        // edit-graph.json: the digest check reads the previous graph before rebuilding it.
        // meta.json: it records which files.json its build published.
        expect(artifactReads).toEqual(['edit-graph.json', 'files.json', 'hotspots.json', 'meta.json']);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('parses code files in small parallel batches so index rebuilds stay fast', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminReports.js'),
      `export function AdminReports() { return true; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminSettings.js'),
      `export function AdminSettings() { return true; }\n`,
    );

    const originalReadFile = fs.readFile.bind(fs);
    let activeCodeReads = 0;
    let maxConcurrentCodeReads = 0;
    const codeDirPrefix = `${path.join(tmpDir, 'src')}${path.sep}`;
    const readSpy = vi.spyOn(fs, 'readFile').mockImplementation(async (filePath, ...args) => {
      const normalizedPath = String(filePath);
      if (normalizedPath.startsWith(codeDirPrefix) && normalizedPath.endsWith('.js')) {
        activeCodeReads += 1;
        maxConcurrentCodeReads = Math.max(maxConcurrentCodeReads, activeCodeReads);
        try {
          await new Promise((resolve) => setTimeout(resolve, 15));
          return await originalReadFile(filePath, ...args);
        } finally {
          activeCodeReads -= 1;
        }
      }

      return originalReadFile(filePath, ...args);
    });

    try {
      const summary = await buildCodeIndex({ rootDir: tmpDir });
      const symbols = await readIndexArtifact(tmpDir, 'symbols.json');

      expect(summary.parsedCodeFileCount).toBeGreaterThanOrEqual(4);
      expect(maxConcurrentCodeReads).toBeGreaterThan(1);
      expect(symbols.items.some((item) => item.filePath === 'src/pages/AdminHome.js')).toBe(true);
      expect(symbols.items.some((item) => item.filePath === 'src/pages/AdminReports.js')).toBe(true);
      expect(symbols.items.some((item) => item.filePath === 'src/pages/AdminSettings.js')).toBe(true);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('returns ranked query results for symbol/signature search', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const results = await queryCodeIndex({
      rootDir: tmpDir,
      query: 'writeFileAtomic EACCES',
      limit: 3,
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].filePath).toContain('src/core/fileOps.js');
    expect(results[0].score).toBeGreaterThan(0);
  });

  it('extracts imports after regex literals containing comment-like sequences', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'src/core/regexImport.js'),
      `const urlPattern = /https?:\\/\\/example\\.com\\/api/;\nimport { writeFileAtomic } from './fileOps.js';\nexport function usesRegex() { return urlPattern.test('https://example.com/api'); }\n`,
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const imports = await readIndexArtifact(tmpDir, 'imports.json');
    expect(
      imports.items.some((item) =>
        item.from === 'src/core/regexImport.js'
        && item.to === './fileOps.js'
        && item.kind === 'import'),
    ).toBe(true);
  });

  it('matches Vietnamese coding prompts against English code paths through normalized query aliases', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-vietnamese-query-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/core'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src/core/routeCache.js'),
        `export function readRouteCacheEntry() { return 'cache'; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'sửa lỗi bộ nhớ đệm đường dẫn',
        limit: 3,
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].filePath).toBe('src/core/routeCache.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('skips enrichment artifact reads for queries with no direct indexed match', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const readSpy = vi.spyOn(fs, 'readFile');
    try {
      const results = await queryCodeIndex({
        rootDir: tmpDir,
        query: 'totallymissingneedle',
        limit: 5,
      });

      expect(results).toEqual([]);

      const artifactReads = readSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.cache${path.sep}index${path.sep}`))
        .map((filePath) => path.basename(filePath))
        .sort();

      expect(artifactReads).toEqual(['files.json', 'symbols.json']);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('surfaces direct callers of matched source files through the import graph', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const results = await queryCodeIndex({
      rootDir: tmpDir,
      query: 'writeFileAtomic',
      limit: 5,
    });

    const applyPlanResult = results.find((item) => item.filePath === 'src/core/applyPlan.js');

    expect(applyPlanResult).toBeDefined();
    expect(applyPlanResult.reasons).toContain('imports_match:src/core/fileOps.js');
  });

  it('follows barrel re-export chains to surface upstream pages/components', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-barrel-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/composables/index.js'),
        `export * from './useAuth.js';\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '../composables/index.js';\nexport function AdminHome() { return useAuth().login(); }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const imports = await readIndexArtifact(appDir, 'imports.json');
      expect(
        imports.items.some((item) =>
          item.from === 'src/composables/index.js'
          && item.to === './useAuth.js'
          && item.kind === 're-export-all'),
      ).toBe(true);

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'useAuth login',
        limit: 5,
      });

      const pageResult = results.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(pageResult).toBeDefined();
      expect(pageResult.reasons.some((reason) => reason.startsWith('imports_match_via:'))).toBe(true);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('resolves tsconfig path aliases (including inherited extends) for relations and query ranking', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-alias-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'node_modules', '@scope', 'tsconfig'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'node_modules', '@scope', 'tsconfig', 'base.json'),
        JSON.stringify({
          compilerOptions: {
            baseUrl: '../../../',
            paths: {
              '#/*': ['src/*'],
            },
          },
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'tsconfig.json'),
        JSON.stringify({
          extends: '@scope/tsconfig/base.json',
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '#/composables/useAuth';\nexport function AdminHome() { return useAuth().login(); }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const relations = await readIndexArtifact(appDir, 'relations.json');
      const adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(adminHomeRelations.relations.composables).toContain('src/composables/useAuth.js');

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'useAuth login',
        limit: 5,
      });

      const pageResult = results.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(pageResult).toBeDefined();
      expect(pageResult.reasons).toContain('imports_match:src/composables/useAuth.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });


  it('parses JSONC aliases without altering string values that look like comments or trailing commas', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-jsonc-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'tsconfig.json'),
        [
          '{',
          '  // real line comment',
          '  "compilerOptions": {',
          '    "baseUrl": ".",',
          '    "note": "keep /* build */ and , } and , ] in strings",',
          '    /* real block comment */',
          '    "paths": {',
          '      "#/*": ["src/*"],',
          '    },',
          '  },',
          '}',
          '',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(path.join(appDir, 'src/composables/useAuth.js'), `export function useAuth() { return true; }\n`);
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '#/composables/useAuth';\nexport function AdminHome() { return useAuth(); }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const relations = await readIndexArtifact(appDir, 'relations.json');
      const adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(adminHomeRelations.relations.composables).toContain('src/composables/useAuth.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('resolves single-segment baseUrl imports for relations and query ranking', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-baseurl-single-segment-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/services'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            baseUrl: './src/services',
          },
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'src/services/userApi.js'),
        `export function loadUser() { return { id: 1 }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { loadUser } from 'userApi';\nexport function AdminHome() { return loadUser(); }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const relations = await readIndexArtifact(appDir, 'relations.json');
      const adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(adminHomeRelations.relations.services).toContain('src/services/userApi.js');

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'loadUser admin',
        limit: 5,
      });

      const pageResult = results.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(pageResult).toBeDefined();
      expect(pageResult.reasons).toContain('imports_match:src/services/userApi.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('reuses cached alias config across repeated unchanged index builds', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-alias-cache-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'tsconfig.base.json'),
        JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: {
              '#/*': ['src/*'],
            },
          },
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'tsconfig.json'),
        JSON.stringify({
          extends: './tsconfig.base',
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '#/composables/useAuth';\nexport function AdminHome() { return useAuth().login(); }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const readSpy = vi.spyOn(fs, 'readFile');
      try {
        await buildCodeIndex({ rootDir: appDir });

        const configReads = readSpy.mock.calls
          .map(([filePath]) => String(filePath))
          .filter((filePath) => filePath.endsWith('tsconfig.json') || filePath.endsWith('tsconfig.base.json'));

        expect(configReads).toEqual([]);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('reuses relations and analogs across unchanged rebuilds for alias-based projects', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-alias-graph-reuse-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'tsconfig.base.json'),
        JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: {
              '#/*': ['src/*'],
            },
          },
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'tsconfig.json'),
        JSON.stringify({
          extends: './tsconfig.base',
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '#/composables/useAuth';\nexport function AdminHome() { return useAuth().login(); }\n`,
      );

      const firstSummary = await buildCodeIndex({ rootDir: appDir });
      const firstRelations = await readIndexArtifact(appDir, 'relations.json');
      const firstAnalogs = await readIndexArtifact(appDir, 'analogs.json');

      const secondSummary = await buildCodeIndex({ rootDir: appDir });
      const secondRelations = await readIndexArtifact(appDir, 'relations.json');
      const secondAnalogs = await readIndexArtifact(appDir, 'analogs.json');

      expect(firstSummary.reusedRelations).toBe(false);
      expect(firstSummary.reusedAnalogs).toBe(false);
      expect(secondSummary.reusedRelations).toBe(true);
      expect(secondSummary.reusedAnalogs).toBe(true);
      expect(secondRelations.items).toEqual(firstRelations.items);
      expect(secondAnalogs.items).toEqual(firstAnalogs.items);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('invalidates cached alias config when the tsconfig chain changes', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-alias-invalidate-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      const baseConfigPath = path.join(appDir, 'tsconfig.base.json');
      await fs.writeFile(
        baseConfigPath,
        JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: {
              '#/*': ['src/*'],
            },
          },
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'tsconfig.json'),
        JSON.stringify({
          extends: './tsconfig.base',
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '#/composables/useAuth';\nexport function AdminHome() { return useAuth().login(); }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      let relations = await readIndexArtifact(appDir, 'relations.json');
      let adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(adminHomeRelations.relations.composables).toContain('src/composables/useAuth.js');

      await fs.writeFile(
        baseConfigPath,
        JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: {},
          },
        }, null, 2),
      );

      await buildCodeIndex({ rootDir: appDir });

      relations = await readIndexArtifact(appDir, 'relations.json');
      adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(adminHomeRelations.relations?.composables ?? []).not.toContain('src/composables/useAuth.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('skips alias config reads entirely when all imports are relative', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-relative-imports-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: {
              '#/*': ['src/*'],
            },
          },
        }, null, 2),
      );
      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '../composables/useAuth.js';\nexport function AdminHome() { return useAuth().login(); }\n`,
      );

      const buildReadSpy = vi.spyOn(fs, 'readFile');
      try {
        await buildCodeIndex({ rootDir: appDir });

        const configReads = buildReadSpy.mock.calls
          .map(([filePath]) => String(filePath))
          .filter((filePath) => filePath.endsWith('tsconfig.json') || filePath.endsWith('jsconfig.json'));

        expect(configReads).toEqual([]);
      } finally {
        buildReadSpy.mockRestore();
      }

      const queryReadSpy = vi.spyOn(fs, 'readFile');
      try {
        const results = await queryCodeIndex({
          rootDir: appDir,
          query: 'useAuth login',
          limit: 5,
        });

        expect(results.find((item) => item.filePath === 'src/pages/AdminHome.js')).toBeDefined();

        const configReads = queryReadSpy.mock.calls
          .map(([filePath]) => String(filePath))
          .filter((filePath) => filePath.endsWith('tsconfig.json') || filePath.endsWith('jsconfig.json'));

        expect(configReads).toEqual([]);
      } finally {
        queryReadSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('indexes default-exported entry symbols and Vue component names for query + fallback archetype classification', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-default-export-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/routes'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/views'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/routes/index.js'),
        `const AdminReportsPage = () => true;\nexport default AdminReportsPage;\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/views/index.vue'),
        `<template><div /></template>\n<script setup>\ndefineOptions({ name: 'SettingsPage' })\n</script>\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const symbols = await readIndexArtifact(appDir, 'symbols.json');
      expect(
        symbols.items.some((item) =>
          item.filePath === 'src/routes/index.js'
          && item.name === 'AdminReportsPage'
          && item.type === 'default-reference'),
      ).toBe(true);
      expect(
        symbols.items.some((item) =>
          item.filePath === 'src/views/index.vue'
          && item.name === 'SettingsPage'
          && item.type === 'component-name'),
      ).toBe(true);

      const routeResults = await queryCodeIndex({
        rootDir: appDir,
        query: 'AdminReportsPage',
        limit: 5,
      });
      expect(routeResults[0].filePath).toBe('src/routes/index.js');
      expect(routeResults[0].reasons).toContain('symbol_exact:AdminReportsPage');

      const vueResults = await queryCodeIndex({
        rootDir: appDir,
        query: 'SettingsPage',
        limit: 5,
      });
      expect(vueResults[0].filePath).toBe('src/views/index.vue');
      expect(vueResults[0].reasons).toContain('symbol_exact:SettingsPage');

      const archetypes = await readIndexArtifact(appDir, 'archetypes.json');
      expect(archetypes.items.find((item) => item.filePath === 'src/views/index.vue')).toEqual({
        filePath: 'src/views/index.vue',
        archetype: 'component',
      });
      expect(archetypes.items.find((item) => item.filePath === 'src/routes/index.js')).toEqual({
        filePath: 'src/routes/index.js',
        archetype: 'component',
      });
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('matches camelCase natural-language queries against kebab-case file paths', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-query-tokens-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src/pages/admin-reports-page.js'),
        `export const rendered = true;\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'AdminReportsPage',
        limit: 5,
      });

      expect(results[0].filePath).toBe('src/pages/admin-reports-page.js');
      expect(results[0].reasons).toContain('path_compact:adminreportspage');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('boosts page-like archetypes for page/screen-style natural-language queries', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-query-archetype-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/services'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminReports.js'),
        `export function AdminReports() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/services/AdminReports.js'),
        `export function AdminReports() { return true; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'admin reports screen',
        limit: 5,
      });

      expect(results[0].filePath).toBe('src/pages/AdminReports.js');
      expect(results[0].reasons).toContain('archetype_hint:page');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('does not return unrelated hotspot files for queries with no direct or import-graph match', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() {\n  return true;\n}\n`,
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const results = await queryCodeIndex({
      rootDir: tmpDir,
      query: 'AdminHome',
      limit: 5,
    });

    expect(results[0].filePath).toBe('src/pages/AdminHome.js');
    expect(results.some((item) => item.filePath === 'src/core/fileOps.js')).toBe(false);
    expect(results.some((item) => item.filePath === 'src/core/applyPlan.js')).toBe(false);
  });

  it('triages a bug signature with lane and suspects', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const triage = await triageBug({
      rootDir: tmpDir,
      signature: 'writeFileAtomic EACCES',
    });

    expect(triage.lane).toBe('fast');
    expect(triage.suspectFiles[0]).toContain('src/core/fileOps.js');
    expect(triage.recommendedTestCommand).toContain('applyPlan.test.js');
  });

  it('indexes dynamic project structures when src/tests/manifests are absent', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-dynamic-'));
    try {
      await fs.mkdir(path.join(appDir, 'pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'components'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'composables'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'composables', 'useAuth.ts'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'components', 'LoginForm.ts'),
        `import { useAuth } from '../composables/useAuth';\nexport function LoginForm() { return useAuth(); }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'pages', 'index.ts'),
        `import { LoginForm } from '../components/LoginForm';\nexport default function page() { return LoginForm(); }\n`,
      );

      const summary = await buildCodeIndex({ rootDir: appDir });
      expect(summary.fileCount).toBeGreaterThan(0);
      expect(summary.symbolCount).toBeGreaterThan(0);

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'useAuth login',
        limit: 3,
      });
      expect(results.length).toBeGreaterThan(0);
      expect(results.some((item) => item.filePath.includes('composables/useAuth.ts'))).toBe(true);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('normalizes relation targets and analog matching across different relative import depths', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/composables'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/services'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/pages/admin'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'src/composables/useAuth.js'),
      `export function useAuth() { return { login: () => true }; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/services/userApi.js'),
      `export function loadUser() { return { id: 1 }; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/admin/AdminHome.js'),
      `import { useAuth } from '../../composables/useAuth.js';\nimport { loadUser } from '../../services/userApi.js';\nexport function AdminHome() { return [useAuth(), loadUser()]; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/ReportHub.js'),
      `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function ReportHub() { return [useAuth(), loadUser()]; }\n`,
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const relations = await readIndexArtifact(tmpDir, 'relations.json');
    const analogs = await readIndexArtifact(tmpDir, 'analogs.json');

    const adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/admin/AdminHome.js');
    expect(adminHomeRelations.relations.composables).toContain('src/composables/useAuth.js');
    expect(adminHomeRelations.relations.services).toContain('src/services/userApi.js');

    const adminHomeAnalogs = analogs.items.find((item) => item.filePath === 'src/pages/admin/AdminHome.js');
    expect(adminHomeAnalogs.analogs.map((item) => item.filePath)).toContain('src/pages/ReportHub.js');
  });

  it('resolves Vue single-file component imports when building relations', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-vue-relations-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/components'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/components/SharedButton.vue'),
        `<template><button>Save</button></template>\n<script setup>\nconst emit = defineEmits(['click'])\n</script>\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.vue'),
        `<template><SharedButton /></template>\n<script setup>\nimport SharedButton from '../components/SharedButton'\n</script>\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const relations = await readIndexArtifact(appDir, 'relations.json');
      const adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.vue');

      expect(adminHomeRelations.relations.components).toContain('src/components/SharedButton.vue');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('resolves extensionless jsx/tsx component imports and directory index files when building relations', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-react-relations-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/components/cards'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/components/forms'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/components/NavShell.jsx'),
        `export function NavShell() { return null; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/components/Pane.tsx'),
        `export function Pane() { return null; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/components/cards/index.jsx'),
        `export function CardGrid() { return null; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/components/forms/index.tsx'),
        `export function FormPanel() { return null; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/Home.jsx'),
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
      );

      await buildCodeIndex({ rootDir: appDir });

      const relations = await readIndexArtifact(appDir, 'relations.json');
      const homeRelations = relations.items.find((item) => item.filePath === 'src/pages/Home.jsx');

      expect(homeRelations.relations.components ?? []).toEqual(expect.arrayContaining([
        'src/components/NavShell.jsx',
        'src/components/Pane.tsx',
        'src/components/cards/index.jsx',
        'src/components/forms/index.tsx',
      ]));
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('ignores commented-out require and re-export statements when extracting imports', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-commented-imports-'));

    try {
      await fs.mkdir(path.join(appDir, 'src', 'utils'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src', 'pages'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src', 'utils', 'liveUtil.js'),
        `export function liveUtil() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src', 'utils', 'deadUtil.js'),
        `export function deadUtil() { return false; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src', 'pages', 'AdminHome.js'),
        [
          "// const deadRequire = require('../utils/deadUtil.js');",
          "// export { deadUtil } from '../utils/deadUtil.js';",
          "/* export * from '../utils/deadUtil.js'; */",
          "const liveRequire = require('../utils/liveUtil.js');",
          "export { liveUtil } from '../utils/liveUtil.js';",
          'export function AdminHome() { return liveRequire && liveUtil; }',
          '',
        ].join('\n'),
        'utf8',
      );

      await buildCodeIndex({ rootDir: appDir });

      const imports = await readIndexArtifact(appDir, 'imports.json');
      const adminHomeImports = imports.items
        .filter((item) => item.from === 'src/pages/AdminHome.js')
        .map((item) => item.to);

      expect(adminHomeImports).toContain('../utils/liveUtil.js');
      expect(adminHomeImports).not.toContain('../utils/deadUtil.js');

      const relations = await readIndexArtifact(appDir, 'relations.json');
      const adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(adminHomeRelations.relations.utils).toEqual(['src/utils/liveUtil.js']);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });


  it('handles parser edge cases in imports, Vue scripts, and function blocks', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-parser-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/components'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/utils'), { recursive: true });
      await fs.writeFile(path.join(appDir, 'src/utils/liveUtil.js'), `export function liveUtil() { return true; }\n`);
      await fs.writeFile(path.join(appDir, 'src/utils/extra.js'), `export function extra() { return true; }\n`);
      await fs.writeFile(path.join(appDir, 'src/utils/dead.js'), `export function dead() { return false; }\n`);
      await fs.writeFile(path.join(appDir, 'src/components/Inner.vue'), `<script>export default { name: "Inner" }</script>\n`);
      await fs.writeFile(
        path.join(appDir, 'src/components/ParserEdge.vue'),
        [
          '<script setup>',
          "const html = '</script>';",
          "import { liveUtil } from '../utils/liveUtil.js';",
          '</script>',
          '<script>',
          "import { extra } from '../utils/extra.js';",
          'export default { name: "ParserEdge" };',
          '</script>',
          '',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(
        path.join(appDir, 'src/parser.js'),
        [
          'const url = "https://example.com/* not comment */";',
          "const literal = 'import deadLiteral from \"../utils/dead.js\"';",
          "// import deadLine from '../utils/dead.js';",
          "/* import deadBlock from '../utils/dead.js'; */",
          "import { liveUtil } from './utils/liveUtil.js';",
          'export function runParserEdge() {',
          '  const text = "}";',
          '  const pattern = /[{}]/g;',
          '  // } should not close the function',
          '  const tpl = `${text} ${liveUtil()}`;',
          '  return liveUtil(tpl);',
          '}',
          '',
        ].join('\n'),
        'utf8',
      );

      await buildCodeIndex({ rootDir: appDir });

      const imports = await readIndexArtifact(appDir, 'imports.json');
      const parserImports = imports.items.filter((item) => item.from === 'src/parser.js').map((item) => item.to);
      expect(parserImports).toEqual(['./utils/liveUtil.js']);
      const vueImports = imports.items.filter((item) => item.from === 'src/components/ParserEdge.vue').map((item) => item.to);
      expect(vueImports).toEqual(expect.arrayContaining(['../utils/liveUtil.js', '../utils/extra.js']));

      const calls = JSON.parse(await fs.readFile(path.join(appDir, '.cache/index/calls.json'), 'utf8'));
      expect(calls.items).toContainEqual(expect.objectContaining({
        filePath: 'src/parser.js',
        symbol: 'runParserEdge',
        calls: expect.arrayContaining(['liveUtil']),
      }));
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('tracks dynamic import() edges for relations and import artifacts', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-dynamic-import-'));

    try {
      await fs.mkdir(path.join(appDir, 'src', 'components'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src', 'pages'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src', 'components', 'LazyCard.js'),
        `export function LazyCard() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src', 'pages', 'AdminHome.js'),
        [
          'export async function AdminHome() {',
          "  const mod = await import('../components/LazyCard.js');",
          '  return mod.LazyCard();',
          '}',
          '',
        ].join('\n'),
        'utf8',
      );

      await buildCodeIndex({ rootDir: appDir });

      const imports = await readIndexArtifact(appDir, 'imports.json');
      expect(imports.items).toContainEqual({
        from: 'src/pages/AdminHome.js',
        to: '../components/LazyCard.js',
        kind: 'dynamic-import',
      });

      const relations = await readIndexArtifact(appDir, 'relations.json');
      const adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(adminHomeRelations.relations.components).toContain('src/components/LazyCard.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('counts hotspots for tsx bug-index paths with bracketed route segments', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-hotspots-tsx-'));

    try {
      await fs.mkdir(path.join(appDir, 'src', 'routes'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'docs'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src', 'routes', '[id].tsx'),
        `export function Route() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'docs', 'BUG_INDEX.md'),
        '# BUG INDEX\n- Files changed: src/routes/[id].tsx\n',
      );

      await buildCodeIndex({ rootDir: appDir });

      const hotspots = await readIndexArtifact(appDir, 'hotspots.json');
      expect(hotspots.items).toContainEqual({
        filePath: 'src/routes/[id].tsx',
        count: 1,
      });
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('tolerates BUG_INDEX disappearing between snapshot and hotspot read', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-hotspot-race-'));

    try {
      await fs.mkdir(path.join(appDir, 'src', 'core'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'docs'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src', 'core', 'fileOps.js'),
        `export function fileOps() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'docs', 'BUG_INDEX.md'),
        '# BUG INDEX\n- Files changed: src/core/fileOps.js\n',
      );

      const originalReadFile = fs.readFile.bind(fs);
      const bugIndexPath = path.join(appDir, 'docs', 'BUG_INDEX.md');
      const readSpy = vi.spyOn(fs, 'readFile').mockImplementation(async (filePath, ...args) => {
        if (String(filePath) === bugIndexPath) {
          throw new Error('simulated BUG_INDEX disappearance');
        }
        return originalReadFile(filePath, ...args);
      });

      try {
        const summary = await buildCodeIndex({ rootDir: appDir });
        const hotspots = await readIndexArtifact(appDir, 'hotspots.json');

        expect(summary.fileCount).toBeGreaterThan(0);
        expect(hotspots.items).toEqual([]);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('tolerates corrupt query artifacts without crashing source-side query helpers', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-corrupt-query-artifacts-'));

    try {
      await fs.mkdir(path.join(appDir, 'src', 'core'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src', 'core', 'fileOps.js'),
        `export function writeFileAtomic() { return true; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      await fs.writeFile(path.join(appDir, '.cache', 'index', 'files.json'), '{not-json');
      await fs.writeFile(path.join(appDir, '.cache', 'index', 'analogs.json'), '{still-not-json');

      await expect(queryCodeIndex({
        rootDir: appDir,
        query: 'writeFileAtomic',
        limit: 5,
      })).resolves.toEqual([]);

      await expect(queryAnalog({
        rootDir: appDir,
        filePath: 'src/core/fileOps.js',
        limit: 5,
      })).resolves.toEqual([]);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('refreshes archetypes after file moves even when code file count stays the same', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-archetypes-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/components'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src/components/Foo.js'),
        `export function Foo() { return 'component'; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      await fs.rm(path.join(appDir, 'src/components'), { recursive: true, force: true });
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src/composables/useFoo.js'),
        `export function useFoo() { return 'composable'; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const archetypes = await readIndexArtifact(appDir, 'archetypes.json');
      expect(archetypes.items).toEqual([
        { filePath: 'src/composables/useFoo.js', archetype: 'composable' },
      ]);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('recognizes nested tests directories for mapping and archetype classification', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-nested-tests-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'packages/widget/tests/unit'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/LoginFlow.js'),
        `export function LoginFlow() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'packages/widget/tests/unit/LoginFlow.js'),
        `import { LoginFlow } from '../../../../src/pages/LoginFlow.js';\n\ntest('LoginFlow', () => expect(LoginFlow()).toBe(true));\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const testsMap = await readIndexArtifact(appDir, 'tests-map.json');
      expect(testsMap.items.find((item) => item.sourceFile === 'src/pages/LoginFlow.js')?.tests).toEqual([
        'packages/widget/tests/unit/LoginFlow.js',
      ]);

      const archetypes = await readIndexArtifact(appDir, 'archetypes.json');
      expect(archetypes.items).toContainEqual({
        filePath: 'packages/widget/tests/unit/LoginFlow.js',
        archetype: 'test',
      });
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('classifies test files before component-like path heuristics', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-test-arch-'));

    try {
      await fs.mkdir(path.join(appDir, 'tests/components'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'tests/components/Foo.js'),
        `export function Foo() { return 'test'; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const archetypes = await readIndexArtifact(appDir, 'archetypes.json');
      expect(archetypes.items).toEqual([
        { filePath: 'tests/components/Foo.js', archetype: 'test' },
      ]);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('treats specs/ roots as likely tests for mapping, relations, and query ranking', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-specs-root-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'specs/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/LoginFlow.js'),
        `export function LoginFlow() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'specs/pages/LoginFlow.js'),
        `import { LoginFlow } from '../../src/pages/LoginFlow.js';\n\ntest('LoginFlow', () => expect(LoginFlow()).toBe(true));\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const testsMap = await readIndexArtifact(appDir, 'tests-map.json');
      expect(testsMap.items.find((item) => item.sourceFile === 'src/pages/LoginFlow.js')?.tests).toEqual([
        'specs/pages/LoginFlow.js',
      ]);

      const archetypes = await readIndexArtifact(appDir, 'archetypes.json');
      expect(archetypes.items).toContainEqual({
        filePath: 'specs/pages/LoginFlow.js',
        archetype: 'test',
      });

      const relations = await readIndexArtifact(appDir, 'relations.json');
      expect(relations.items.find((item) => item.filePath === 'src/pages/LoginFlow.js')?.relations?.tests).toEqual([
        'specs/pages/LoginFlow.js',
      ]);

      const featureResults = await queryCodeIndex({
        rootDir: appDir,
        query: 'LoginFlow page',
        limit: 5,
      });
      expect(featureResults.some((item) => item.filePath === 'specs/pages/LoginFlow.js')).toBe(false);

      const testResults = await queryCodeIndex({
        rootDir: appDir,
        query: 'LoginFlow spec',
        limit: 5,
      });
      expect(testResults.some((item) => item.filePath === 'specs/pages/LoginFlow.js')).toBe(true);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('treats root test/ lanes as likely tests for mapping, relations, and query ranking', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-test-root-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'test/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/LoginFlow.js'),
        `export function LoginFlow() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'test/pages/LoginFlow.js'),
        `import { LoginFlow } from '../../src/pages/LoginFlow.js';\n\ntest('LoginFlow', () => expect(LoginFlow()).toBe(true));\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const testsMap = await readIndexArtifact(appDir, 'tests-map.json');
      expect(testsMap.items.find((item) => item.sourceFile === 'src/pages/LoginFlow.js')?.tests).toEqual([
        'test/pages/LoginFlow.js',
      ]);

      const relations = await readIndexArtifact(appDir, 'relations.json');
      expect(relations.items.find((item) => item.filePath === 'src/pages/LoginFlow.js')?.relations?.tests).toEqual([
        'test/pages/LoginFlow.js',
      ]);

      const featureResults = await queryCodeIndex({
        rootDir: appDir,
        query: 'LoginFlow page',
        limit: 5,
      });
      expect(featureResults.some((item) => item.filePath === 'test/pages/LoginFlow.js')).toBe(false);

      const testResults = await queryCodeIndex({
        rootDir: appDir,
        query: 'LoginFlow test',
        limit: 5,
      });
      expect(testResults.some((item) => item.filePath === 'test/pages/LoginFlow.js')).toBe(true);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('caps context results to the task budget for trivial requests', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-context-budget-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/app'), { recursive: true });

      for (const name of ['renameOne', 'renameTwo', 'renameThree', 'renameFour', 'renameFive']) {
        await fs.writeFile(
          path.join(appDir, 'src/app', `${name}.js`),
          `export function ${name}() { return '${name}'; }\n`,
        );
      }

      await buildCodeIndex({ rootDir: appDir });

      const result = await resolveContext({
        rootDir: appDir,
        intent: 'rename',
        taskType: 'trivial',
      });

      const totalFiles = result.primaryTargets.length
        + result.sharedAbstractions.length
        + result.analogFiles.length
        + result.relatedTests.length;

      expect(result.primaryTargets.length).toBeLessThanOrEqual(result.contextBudget.maxFiles);
      expect(totalFiles).toBeLessThanOrEqual(result.contextBudget.maxFiles);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('prioritizes direct related tests ahead of abstractions when context budget is tight', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-context-test-priority-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '../composables/useAuth.js';\nexport function AdminHome() { return useAuth(); }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/AdminHome.test.js'),
        `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBeTruthy(); });\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const result = await resolveContext({
        rootDir: appDir,
        targetFile: 'src/pages/AdminHome.js',
        taskType: 'trivial',
      });

      expect(result.primaryTargets).toEqual(['src/pages/AdminHome.js']);
      expect(result.relatedTests).toContain('tests/pages/AdminHome.test.js');
      expect(result.sharedAbstractions).toEqual([]);
      expect(
        result.primaryTargets.length
          + result.relatedTests.length
          + result.sharedAbstractions.length
          + result.analogFiles.length,
      ).toBeLessThanOrEqual(result.contextBudget.maxFiles);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('skips expensive index query lookup for direct target-file tasks when relations are enough', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-direct-target-fast-path-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `export function AdminHome() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/AdminHome.test.js'),
        `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBe(true); });\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const querySpy = vi.spyOn(queryIndexModule, 'queryCodeIndex');
      querySpy.mockResolvedValue([]);

      try {
        const result = await resolveContext({
          rootDir: appDir,
          intent: 'fix failing AdminHome button bug',
          targetFile: 'src/pages/AdminHome.js',
          taskType: 'simple',
        });

        expect(querySpy).not.toHaveBeenCalled();
        expect(result.primaryTargets).toEqual(['src/pages/AdminHome.js']);
        expect(result.relatedTests).toContain('tests/pages/AdminHome.test.js');
      } finally {
        querySpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('still queries the index for direct target-file tasks when the prompt asks for analogous patterns', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-direct-target-pattern-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `export function AdminHome() { return true; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const querySpy = vi.spyOn(queryIndexModule, 'queryCodeIndex');
      querySpy.mockResolvedValue([
        {
          filePath: 'src/pages/AdminReports.js',
          reasons: ['symbol_exact:AdminReports'],
        },
      ]);

      try {
        const result = await resolveContext({
          rootDir: appDir,
          intent: 'follow the same pattern as AdminReports',
          targetFile: 'src/pages/AdminHome.js',
          taskType: 'simple',
        });

        expect(querySpy).toHaveBeenCalledTimes(1);
        expect(result.primaryTargets).toContain('src/pages/AdminHome.js');
        expect(result.primaryTargets).toContain('src/pages/AdminReports.js');
      } finally {
        querySpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('reads analog and relation artifacts once per context resolution even with multiple primary targets', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-context-io-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/services'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages/admin'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/services/userApi.js'),
        `export function loadUser() { return { id: 1 }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function AdminHome() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/admin/AdminReports.js'),
        `import { useAuth } from '../../composables/useAuth.js';\nimport { loadUser } from '../../services/userApi.js';\nexport function AdminReports() { return [useAuth(), loadUser()]; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const readSpy = vi.spyOn(fs, 'readFile');
      try {
        const result = await resolveContext({
          rootDir: appDir,
          intent: 'admin',
          taskType: 'simple',
        });

        expect(result.primaryTargets.length).toBeGreaterThanOrEqual(2);

        const readPaths = readSpy.mock.calls.map(([filePath]) => String(filePath));
        const analogReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}analogs.json`));
        const relationReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}relations.json`));

        expect(analogReads).toHaveLength(1);
        expect(relationReads).toHaveLength(1);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('skips relation artifact reads when context resolution finds no primary targets', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const readSpy = vi.spyOn(fs, 'readFile');
    try {
      const result = await resolveContext({
        rootDir: tmpDir,
        intent: 'totallymissingneedle',
        taskType: 'simple',
      });

      expect(result.primaryTargets).toEqual([]);
      expect(result.relatedTests).toEqual([]);
      expect(result.sharedAbstractions).toEqual([]);
      expect(result.analogFiles).toEqual([]);
      expect(result.styleFiles).toEqual([]);

      const artifactReads = readSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.cache${path.sep}index${path.sep}`))
        .map((filePath) => path.basename(filePath))
        .sort();

      expect(artifactReads).toEqual(['files.json', 'symbols.json']);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('reuses cached relation lookups across repeated localized context resolutions in one process', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-context-cache-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '../composables/useAuth.js';\nexport function AdminHome() { return useAuth(); }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/AdminHome.test.js'),
        `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBeTruthy(); });\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const readSpy = vi.spyOn(fs, 'readFile');
      try {
        const first = await resolveContext({
          rootDir: appDir,
          targetFile: 'src/pages/AdminHome.js',
          taskType: 'simple',
        });
        const second = await resolveContext({
          rootDir: appDir,
          targetFile: 'src/pages/AdminHome.js',
          taskType: 'simple',
        });

        expect(first.relatedTests).toContain('tests/pages/AdminHome.test.js');
        expect(second).toEqual(first);

        const readPaths = readSpy.mock.calls.map(([filePath]) => String(filePath));
        const analogReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}analogs.json`));
        const relationReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}relations.json`));

        expect(analogReads).toHaveLength(0);
        expect(relationReads).toHaveLength(1);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('skips analog artifact reads for direct trivial tasks that already have direct test context', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-direct-test-context-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `export function AdminHome() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminReports.js'),
        `export function AdminReports() { return true; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/AdminHome.test.js'),
        `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBe(true); });\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const readSpy = vi.spyOn(fs, 'readFile');
      try {
        const result = await resolveContext({
          rootDir: appDir,
          intent: 'fix label',
          targetFile: 'src/pages/AdminHome.js',
          taskType: 'trivial',
        });

        expect(result.primaryTargets).toEqual(['src/pages/AdminHome.js']);
        expect(result.relatedTests).toContain('tests/pages/AdminHome.test.js');
        expect(result.analogFiles).toEqual([]);

        const readPaths = readSpy.mock.calls.map(([filePath]) => String(filePath));
        const analogReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}analogs.json`));
        const relationReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}relations.json`));

        expect(analogReads).toHaveLength(0);
        expect(relationReads).toHaveLength(1);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('keeps simple direct-target context compact when direct related tests already localize the change', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-simple-direct-test-context-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '../composables/useAuth.js';\nexport function AdminHome() { return useAuth(); }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminReports.js'),
        `import { useAuth } from '../composables/useAuth.js';\nexport function AdminReports() { return useAuth(); }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/AdminHome.test.js'),
        `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBeTruthy(); });\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const readSpy = vi.spyOn(fs, 'readFile');
      try {
        const result = await resolveContext({
          rootDir: appDir,
          intent: 'fix failing AdminHome test',
          targetFile: 'src/pages/AdminHome.js',
          taskType: 'simple',
        });

        expect(result.primaryTargets).toEqual(['src/pages/AdminHome.js']);
        expect(result.relatedTests).toContain('tests/pages/AdminHome.test.js');
        expect(result.sharedAbstractions).toEqual([]);
        expect(result.analogFiles).toEqual([]);

        const readPaths = readSpy.mock.calls.map(([filePath]) => String(filePath));
        const analogReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}analogs.json`));
        const relationReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}relations.json`));

        expect(analogReads).toHaveLength(0);
        expect(relationReads).toHaveLength(1);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('invalidates cached related lookups after rebuilding the index in the same process', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-context-cache-invalidate-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `export function AdminHome() { return true; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const before = await resolveContext({
        rootDir: appDir,
        targetFile: 'src/pages/AdminHome.js',
        taskType: 'simple',
      });
      expect(before.relatedTests).toEqual([]);

      await fs.writeFile(
        path.join(appDir, 'tests/pages/AdminHome.test.js'),
        `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBe(true); });\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const after = await resolveContext({
        rootDir: appDir,
        targetFile: 'src/pages/AdminHome.js',
        taskType: 'simple',
      });
      expect(after.relatedTests).toContain('tests/pages/AdminHome.test.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('returns explainable context reasons for each selected file group', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-context-reasons-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/services'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/services/userApi.js'),
        `export function loadUser() { return { id: 1 }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function AdminHome() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminReports.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function AdminReports() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/AdminHome.test.js'),
        `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBeTruthy(); });\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const result = await resolveContext({
        rootDir: appDir,
        intent: '',
        targetFile: 'src/pages/AdminHome.js',
        taskType: 'non-trivial',
      });

      expect(result.explanations.primaryTargets[0].filePath).toBe('src/pages/AdminHome.js');
      expect(result.explanations.primaryTargets[0].reason).toContain('explicit target');

      const sharedReasons = result.explanations.sharedAbstractions.map((item) => item.reason).join(' | ');
      expect(sharedReasons).toContain('related composables');

      const analogReason = result.explanations.analogFiles.find((item) => item.filePath === 'src/pages/AdminReports.js');
      expect(analogReason.reason).toContain('analog of src/pages/AdminHome.js');

      const relatedTestReason = result.explanations.relatedTests[0];
      expect(relatedTestReason.filePath).toBe('tests/pages/AdminHome.test.js');
      expect(relatedTestReason.reason).toContain('test linked to src/pages/AdminHome.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('includes directly imported style files in suggested context', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-style-context-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.css'),
        `.admin-home { color: red; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.js'),
        `import './AdminHome.css';\nexport function AdminHome() { return true; }\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const relations = await readIndexArtifact(appDir, 'relations.json');
      const adminHomeRelations = relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js');
      expect(adminHomeRelations.relations.styles).toEqual(['src/pages/AdminHome.css']);

      const result = await resolveContext({
        rootDir: appDir,
        targetFile: 'src/pages/AdminHome.js',
        taskType: 'simple',
      });

      expect(result.styleFiles).toContain('src/pages/AdminHome.css');
      expect(result.explanations.styleFiles[0].reason).toContain('style imported by src/pages/AdminHome.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('extracts Vue style src files into suggested context', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-vue-style-context-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.css'),
        `.admin-home { color: blue; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/AdminHome.vue'),
        `<template><div class="admin-home">Admin</div></template>\n<script setup>\nconst title = 'Admin'\n</script>\n<style src="./AdminHome.css"></style>\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const result = await resolveContext({
        rootDir: appDir,
        targetFile: 'src/pages/AdminHome.vue',
        taskType: 'simple',
      });

      expect(result.styleFiles).toContain('src/pages/AdminHome.css');
      const styleReason = result.explanations.styleFiles.find((item) => item.filePath === 'src/pages/AdminHome.css');
      expect(styleReason.reason).toContain('style imported by src/pages/AdminHome.vue');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('infers related tests from analog files when the primary target has no direct test', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-analog-tests-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/services'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/services/userApi.js'),
        `export function loadUser() { return { id: 1 }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/BillingDashboard.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function BillingDashboard() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/ReportHub.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function ReportHub() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/ReportHub.test.js'),
        `import { ReportHub } from '../../src/pages/ReportHub.js';\ntest('ReportHub renders', () => { expect(ReportHub()).toBeTruthy(); });\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const result = await resolveContext({
        rootDir: appDir,
        targetFile: 'src/pages/BillingDashboard.js',
        taskType: 'simple',
      });

      expect(result.relatedTests).toContain('tests/pages/ReportHub.test.js');
      const inferredReason = result.explanations.relatedTests.find((item) => item.filePath === 'tests/pages/ReportHub.test.js');
      expect(inferredReason.reason).toContain('analog test');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('keeps tests-map precise while triage still recommends the nearest available test', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-test-map-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/core'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/core'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'docs'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/core/fileOps.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/core/applyPlan.js'),
        `import { writeFileAtomic } from './fileOps.js';\nexport async function applyPlan(plan) {\n  return writeFileAtomic(plan.path, plan.content);\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/core/otherUtil.js'),
        `export function formatSomething(value) {\n  return String(value);\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/core/applyPlan.test.js'),
        `import { applyPlan } from '../../src/core/applyPlan.js';\n\ntest('applyPlan writes file', async () => {\n  await applyPlan({ path: 'a', content: 'b' });\n});\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'docs/BUG_INDEX.md'),
        `# BUG INDEX\n\n## 2026-03-22\n- Signature: writeFileAtomic EACCES\n- Files changed: src/core/fileOps.js, src/core/applyPlan.js\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'package.json'),
        JSON.stringify({ name: 'triage-demo', packageManager: 'npm@10.0.0' }, null, 2),
      );

      await buildCodeIndex({ rootDir: appDir });

      const testsMap = await readIndexArtifact(appDir, 'tests-map.json');
      expect(testsMap.items.find((item) => item.sourceFile === 'src/core/applyPlan.js').tests).toEqual([
        'tests/core/applyPlan.test.js',
      ]);
      expect(testsMap.items.find((item) => item.sourceFile === 'src/core/fileOps.js').tests).toEqual([]);
      expect(testsMap.items.find((item) => item.sourceFile === 'src/core/otherUtil.js').tests).toEqual([]);

      const triage = await triageBug({
        rootDir: appDir,
        signature: 'writeFileAtomic EACCES',
      });
      expect(triage.recommendedTestCommand).toContain('applyPlan.test.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('reuses tests-map when only source contents change but source/test file paths stay the same', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-tests-map-reuse-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/core'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/core'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/core/fileOps.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/core/applyPlan.js'),
        `import { writeFileAtomic } from './fileOps.js';\nexport async function applyPlan(plan) {\n  return writeFileAtomic(plan.path, plan.content);\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/core/applyPlan.test.js'),
        `import { applyPlan } from '../../src/core/applyPlan.js';\n\ntest('applyPlan writes file', async () => {\n  await applyPlan({ path: 'a', content: 'b' });\n});\n`,
      );

      const firstSummary = await buildCodeIndex({ rootDir: appDir });
      const firstTestsMap = await readIndexArtifact(appDir, 'tests-map.json');

      await fs.writeFile(
        path.join(appDir, 'src/core/fileOps.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return String(content).toUpperCase();\n}\n`,
      );

      const secondSummary = await buildCodeIndex({ rootDir: appDir });
      const secondTestsMap = await readIndexArtifact(appDir, 'tests-map.json');

      expect(firstSummary.reusedTestsMap).toBe(false);
      expect(secondSummary.reusedTestsMap).toBe(true);
      expect(secondSummary.parsedCodeFileCount).toBeGreaterThan(0);
      expect(secondTestsMap.items).toEqual(firstTestsMap.items);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('detects co-located .test.mjs and .spec.cjs files as tests and keeps them out of query importer results', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-colocated-tests-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/core'), { recursive: true });

      await fs.writeFile(
        path.join(appDir, 'src/core/fileOps.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/core/fileOps.test.mjs'),
        `import { writeFileAtomic } from './fileOps.js';\ntest('writeFileAtomic works', async () => {\n  await writeFileAtomic('a', 'b');\n});\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/core/fileOps.spec.cjs'),
        `const { writeFileAtomic } = require('./fileOps.js');\ntest('writeFileAtomic works in cjs', async () => {\n  await writeFileAtomic('a', 'b');\n});\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const testsMap = await readIndexArtifact(appDir, 'tests-map.json');
      expect(testsMap.items.find((item) => item.sourceFile === 'src/core/fileOps.js')?.tests ?? []).toEqual([
        'src/core/fileOps.spec.cjs',
        'src/core/fileOps.test.mjs',
      ]);

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'writeFileAtomic',
        limit: 10,
      });
      expect(results.some((item) => item.filePath === 'src/core/fileOps.test.mjs')).toBe(false);
      expect(results.some((item) => item.filePath === 'src/core/fileOps.spec.cjs')).toBe(false);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('reuses hotspots when BUG_INDEX content is unchanged across rebuilds', async () => {
    const firstSummary = await buildCodeIndex({ rootDir: tmpDir });
    const firstHotspots = await readIndexArtifact(tmpDir, 'hotspots.json');

    const readSpy = vi.spyOn(fs, 'readFile');
    try {
      const secondSummary = await buildCodeIndex({ rootDir: tmpDir });
      const secondHotspots = await readIndexArtifact(tmpDir, 'hotspots.json');

      const bugIndexReads = readSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.endsWith(`${path.sep}docs${path.sep}BUG_INDEX.md`));

      expect(firstSummary.reusedHotspots).toBe(false);
      expect(secondSummary.reusedHotspots).toBe(true);
      expect(bugIndexReads).toEqual([]);
      expect(secondHotspots.items).toEqual(firstHotspots.items);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('reuses relations and analogs when indexed code inputs are unchanged across rebuilds', async () => {
    const firstSummary = await buildCodeIndex({ rootDir: tmpDir });
    const firstRelations = await readIndexArtifact(tmpDir, 'relations.json');
    const firstAnalogs = await readIndexArtifact(tmpDir, 'analogs.json');

    const secondSummary = await buildCodeIndex({ rootDir: tmpDir });
    const secondRelations = await readIndexArtifact(tmpDir, 'relations.json');
    const secondAnalogs = await readIndexArtifact(tmpDir, 'analogs.json');

    expect(firstSummary.reusedRelations).toBe(false);
    expect(firstSummary.reusedAnalogs).toBe(false);
    expect(secondSummary.reusedRelations).toBe(true);
    expect(secondSummary.reusedAnalogs).toBe(true);
    expect(secondSummary.parsedCodeFileCount).toBe(0);
    expect(secondRelations.items).toEqual(firstRelations.items);
    expect(secondAnalogs.items).toEqual(firstAnalogs.items);
  });

  it('skips rewriting reused artifacts on a no-op rebuild', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const writeSpy = vi.spyOn(fs, 'writeFile');
    try {
      await buildCodeIndex({ rootDir: tmpDir });

      const artifactWrites = writeSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.cache${path.sep}index${path.sep}`))
        .map((filePath) => path.basename(filePath))
        .filter((fileName) => fileName.startsWith('meta.json'))
        .sort();

      expect(artifactWrites).toHaveLength(1);
      expect(artifactWrites[0]).toMatch(/^meta\.json\.tmp-/);
    } finally {
      writeSpy.mockRestore();
    }
  });

  it('reads index freshness from meta.json without parsing files.json', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const readSpy = vi.spyOn(fs, 'readFile');
    try {
      const generatedAtMs = await getIndexArtifactGeneratedAt({ rootDir: tmpDir });
      const artifactReads = readSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.cache${path.sep}index${path.sep}`))
        .map((filePath) => path.basename(filePath))
        .sort();

      expect(generatedAtMs).toBeTypeOf('number');
      expect(artifactReads).toEqual(['meta.json']);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('marks the index stale immediately when indexed source files change after a build', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    await new Promise((resolve) => setTimeout(resolve, 20));
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic(filePath, content) {\n  return String(content).toUpperCase();\n}\n`,
    );

    await expect(
      isIndexStale({
        rootDir: tmpDir,
        maxAgeMs: 24 * 60 * 60 * 1000,
      }),
    ).resolves.toBe(true);
  });

  it('deduplicates symlinked source directories during discovery so a file is indexed once', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-symlink-dedupe-'));

    try {
      const realDir = path.join(appDir, 'src/real');
      const aliasDir = path.join(appDir, 'src/alias');
      await fs.mkdir(realDir, { recursive: true });
      await fs.writeFile(
        path.join(realDir, 'fileOps.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
      );
      await fs.symlink(realDir, aliasDir, process.platform === 'win32' ? 'junction' : 'dir');

      await buildCodeIndex({ rootDir: appDir });

      const files = await readIndexArtifact(appDir, 'files.json');
      expect(files.items.filter((item) => item.filePath.endsWith('/fileOps.js')).map((item) => item.filePath)).toEqual([
        'src/real/fileOps.js',
      ]);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('indexes supported symlinked source files so alias paths inside the repo stay searchable', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-symlink-file-'));

    try {
      await fs.mkdir(path.join(appDir, 'src'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'shared'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'shared', 'shared.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
      );
      // TASK-021: discovery only indexes a symlinked file when its real path
      // stays inside the project root, so the alias target must live in-root.
      await fs.symlink(
        path.join(appDir, 'shared', 'shared.js'),
        path.join(appDir, 'src', 'fileOps.js'),
      );

      await buildCodeIndex({ rootDir: appDir });

      const files = await readIndexArtifact(appDir, 'files.json');
      expect(files.items.map((item) => item.filePath)).toContain('src/fileOps.js');

      const results = await queryCodeIndex({
        rootDir: appDir,
        query: 'writeFileAtomic',
        limit: 5,
      });
      expect(results.map((item) => item.filePath)).toContain('src/fileOps.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('triage recommends an analog test when the top suspect has no direct test coverage', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-triage-analog-test-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/services'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'docs'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'package.json'),
        JSON.stringify({ name: 'triage-analog-demo', packageManager: 'npm@10.0.0' }, null, 2),
      );

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/services/userApi.js'),
        `export function loadUser() { return { id: 1 }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/BillingDashboard.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function BillingDashboard() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/ReportHub.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function ReportHub() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/ReportHub.test.js'),
        `import { ReportHub } from '../../src/pages/ReportHub.js';\ntest('ReportHub renders', () => { expect(ReportHub()).toBeTruthy(); });\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'docs/BUG_INDEX.md'),
        `# BUG INDEX\n\n## 2026-03-22\n- Signature: BillingDashboard crash\n- Files changed: src/pages/BillingDashboard.js\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const triage = await triageBug({
        rootDir: appDir,
        signature: 'BillingDashboard crash',
      });

      expect(triage.suspectFiles[0]).toBe('src/pages/BillingDashboard.js');
      expect(triage.recommendedTestCommand).toContain('tests/pages/ReportHub.test.js');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('reads analog and relation artifacts once during triage even when analogs and inferred tests are both needed', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-triage-io-'));

    try {
      await fs.mkdir(path.join(appDir, 'src/composables'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/services'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'tests/pages'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'docs'), { recursive: true });
      await fs.writeFile(
        path.join(appDir, 'package.json'),
        JSON.stringify({ name: 'triage-io-demo', packageManager: 'npm@10.0.0' }, null, 2),
      );

      await fs.writeFile(
        path.join(appDir, 'src/composables/useAuth.js'),
        `export function useAuth() { return { login: () => true }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/services/userApi.js'),
        `export function loadUser() { return { id: 1 }; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/BillingDashboard.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function BillingDashboard() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'src/pages/ReportHub.js'),
        `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function ReportHub() { return [useAuth(), loadUser()]; }\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'tests/pages/ReportHub.test.js'),
        `import { ReportHub } from '../../src/pages/ReportHub.js';\ntest('ReportHub renders', () => { expect(ReportHub()).toBeTruthy(); });\n`,
      );
      await fs.writeFile(
        path.join(appDir, 'docs/BUG_INDEX.md'),
        `# BUG INDEX\n\n## 2026-03-22\n- Signature: BillingDashboard crash\n- Files changed: src/pages/BillingDashboard.js\n`,
      );

      await buildCodeIndex({ rootDir: appDir });

      const readSpy = vi.spyOn(fs, 'readFile');
      try {
        const triage = await triageBug({
          rootDir: appDir,
          signature: 'BillingDashboard crash',
        });

        expect(triage.analogFiles).toContain('src/pages/ReportHub.js');
        expect(triage.recommendedTestCommand).toContain('tests/pages/ReportHub.test.js');

        const readPaths = readSpy.mock.calls.map(([filePath]) => String(filePath));
        const analogReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}analogs.json`));
        const relationReads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}relations.json`));

        expect(analogReads).toHaveLength(1);
        expect(relationReads).toHaveLength(1);
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('reuses cached index artifacts across repeated query and analog lookups in one process', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/composables'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/services'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'src/composables/useAuth.js'),
      `export function useAuth() { return { login: () => true }; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/services/userApi.js'),
      `export function loadUser() { return { id: 1 }; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function AdminHome() { return [useAuth(), loadUser()]; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminReports.js'),
      `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function AdminReports() { return [useAuth(), loadUser()]; }\n`,
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const readSpy = vi.spyOn(fs, 'readFile');
    try {
      const [firstQuery, secondQuery, firstAnalog, secondAnalog] = await Promise.all([
        queryCodeIndex({ rootDir: tmpDir, query: 'AdminHome login', limit: 3 }),
        queryCodeIndex({ rootDir: tmpDir, query: 'AdminHome login', limit: 3 }),
        queryAnalog({ rootDir: tmpDir, filePath: 'src/pages/AdminHome.js', limit: 3 }),
        queryAnalog({ rootDir: tmpDir, filePath: 'src/pages/AdminHome.js', limit: 3 }),
      ]);

      expect(firstQuery).toEqual(secondQuery);
      expect(firstAnalog).toEqual(secondAnalog);
      expect(firstQuery).toBe(secondQuery);
      expect(firstAnalog).toBe(secondAnalog);

      const readPaths = readSpy.mock.calls.map(([filePath]) => String(filePath));
      const artifacts = ['files.json', 'symbols.json', 'imports.json', 'tests-map.json', 'hotspots.json', 'analogs.json'];

      for (const artifact of artifacts) {
        const reads = readPaths.filter((filePath) => filePath.endsWith(`${path.sep}.cache${path.sep}index${path.sep}${artifact}`));
        expect(reads).toHaveLength(1);
      }
    } finally {
      readSpy.mockRestore();
    }
  });

  it('invalidates cached query and analog results after rebuilding the index in the same process', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const firstQuery = await queryCodeIndex({ rootDir: tmpDir, query: 'Admin', limit: 5 });
    const firstAnalog = await queryAnalog({ rootDir: tmpDir, filePath: 'src/pages/AdminHome.js', limit: 5 });

    expect(firstQuery.map((item) => item.filePath)).toEqual(['src/pages/AdminHome.js']);
    expect(firstAnalog).toEqual([]);

    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminReports.js'),
      `export function AdminReports() { return true; }\n`,
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const secondQuery = await queryCodeIndex({ rootDir: tmpDir, query: 'Admin', limit: 5 });
    const secondAnalog = await queryAnalog({ rootDir: tmpDir, filePath: 'src/pages/AdminHome.js', limit: 5 });

    expect(secondQuery).not.toBe(firstQuery);
    expect(secondAnalog).not.toBe(firstAnalog);
    expect(secondQuery.map((item) => item.filePath)).toContain('src/pages/AdminReports.js');
    expect(secondAnalog.some((item) => item.filePath === 'src/pages/AdminReports.js')).toBe(true);
  });

  it('preserves cached query and analog results after a true no-op rebuild in the same process', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/composables'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/services'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'src/composables/useAuth.js'),
      `export function useAuth() { return { login: () => true }; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/services/userApi.js'),
      `export function loadUser() { return { id: 1 }; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function AdminHome() { return [useAuth(), loadUser()]; }\n`,
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminReports.js'),
      `import { useAuth } from '../composables/useAuth.js';\nimport { loadUser } from '../services/userApi.js';\nexport function AdminReports() { return [useAuth(), loadUser()]; }\n`,
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const firstQuery = await queryCodeIndex({ rootDir: tmpDir, query: 'AdminHome login', limit: 3 });
    const firstAnalog = await queryAnalog({ rootDir: tmpDir, filePath: 'src/pages/AdminHome.js', limit: 3 });

    const rebuildSummary = await buildCodeIndex({ rootDir: tmpDir });
    expect(rebuildSummary.parsedCodeFileCount).toBe(0);

    const readSpy = vi.spyOn(fs, 'readFile');
    try {
      const secondQuery = await queryCodeIndex({ rootDir: tmpDir, query: 'AdminHome login', limit: 3 });
      const secondAnalog = await queryAnalog({ rootDir: tmpDir, filePath: 'src/pages/AdminHome.js', limit: 3 });

      expect(secondQuery).toBe(firstQuery);
      expect(secondAnalog).toBe(firstAnalog);

      const artifactReads = readSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.cache${path.sep}index${path.sep}`));

      expect(artifactReads).toEqual([]);
    } finally {
      readSpy.mockRestore();
    }
  });
});

// Refresh flows (H09) — the new-interface functions are imported dynamically so a
// missing export fails only these tests instead of the whole file.
describe('refresh discovery snapshot reuse', () => {
  const EXPECTED_DISCOVERY_CALLS = ['ls-files -z --cached --others --exclude-standard'];

  async function createGitRepo(prefix) {
    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
    const runGit = (args) => execFileSync('git', args, { cwd: repoDir, stdio: 'ignore' });
    runGit(['init']);
    runGit(['config', 'user.email', 'ukit-index-test@example.com']);
    runGit(['config', 'user.name', 'UKit Index Test']);
    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(repoDir, 'src/alpha.js'), 'export function alpha() {\n  return 1;\n}\n');
    await fs.writeFile(path.join(repoDir, 'src/gone.js'), 'export function gone() {\n  return 2;\n}\n');
    runGit(['add', '.']);
    runGit(['commit', '-m', 'fixture']);
    return repoDir;
  }

  async function countGitCalls(runMeasured) {
    const fakeBin = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-fake-git-bin-'));
    const logFile = path.join(fakeBin, 'calls.log');
    const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const wrapper = [
      '#!/bin/sh',
      'printf "%s\\n" "$*" >> "$GIT_CALL_LOG_FILE"',
      `exec "${realGit}" "$@"`,
      '',
    ].join('\n');
    await fs.writeFile(path.join(fakeBin, 'git'), wrapper, { mode: 0o755 });

    const previousPath = process.env.PATH;
    const previousLogFile = process.env.GIT_CALL_LOG_FILE;
    process.env.PATH = `${fakeBin}${path.delimiter}${previousPath}`;
    process.env.GIT_CALL_LOG_FILE = logFile;

    let calls = [];
    try {
      await runMeasured();
      const raw = await fs.readFile(logFile, 'utf8').catch(() => '');
      // The edit graph's co-change mining (HEAD + one bounded log) is not discovery; every other call still counts.
      calls = (raw.trim() === '' ? [] : raw.trim().split('\n'))
        .filter((c) => c !== 'rev-parse HEAD' && !c.includes('log --no-renames --name-only --format=@@%H'));
    } finally {
      if (previousPath === undefined) {
        delete process.env.PATH;
      } else {
        process.env.PATH = previousPath;
      }
      if (previousLogFile === undefined) {
        delete process.env.GIT_CALL_LOG_FILE;
      } else {
        process.env.GIT_CALL_LOG_FILE = previousLogFile;
      }
      await fs.rm(fakeBin, { recursive: true, force: true });
    }

    return calls;
  }

  it('costs two Git invocations for a changed-source refresh instead of four', async () => {
    const { inspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const repoDir = await createGitRepo('ukit-index-git-refresh-');

    try {
      const firstSummary = await buildCodeIndex({ rootDir: repoDir });
      expect(firstSummary.fileCount).toBeGreaterThan(0);

      // A size change keeps the fingerprint mismatch deterministic — no sleep needed.
      await fs.appendFile(path.join(repoDir, 'src/alpha.js'), '\nexport const marker = 1;\n');

      const gitCalls = await countGitCalls(async () => {
        const staleness = await inspectIndexStaleness({ rootDir: repoDir });
        expect(staleness.stale).toBe(true);
        await buildCodeIndex({ rootDir: repoDir, discoverySnapshot: staleness.snapshot });
      });

      expect(gitCalls).toEqual(EXPECTED_DISCOVERY_CALLS);
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });

  it('rejects a discovery snapshot from another root or schema version and rediscovers once', async () => {
    const { inspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const repoDir = await createGitRepo('ukit-index-git-snapshot-mismatch-');

    try {
      const staleness = await inspectIndexStaleness({ rootDir: repoDir });
      expect(staleness.stale).toBe(true);

      const alienRootCalls = await countGitCalls(async () => {
        const summary = await buildCodeIndex({
          rootDir: repoDir,
          discoverySnapshot: { ...staleness.snapshot, rootDir: path.join(repoDir, 'not-the-root') },
        });
        expect(summary.fileCount).toBeGreaterThan(0);
      });
      expect(alienRootCalls).toEqual(EXPECTED_DISCOVERY_CALLS);

      const staleSchemaCalls = await countGitCalls(async () => {
        const summary = await buildCodeIndex({
          rootDir: repoDir,
          discoverySnapshot: { ...staleness.snapshot, schemaVersion: INDEX_SCHEMA_VERSION + 1 },
        });
        expect(summary.fileCount).toBeGreaterThan(0);
      });
      expect(staleSchemaCalls).toEqual(EXPECTED_DISCOVERY_CALLS);
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });

  it('skips a snapshot file that disappeared before parsing instead of failing the build', async () => {
    const { inspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const repoDir = await createGitRepo('ukit-index-git-vanished-file-');

    try {
      const staleness = await inspectIndexStaleness({ rootDir: repoDir });
      await fs.rm(path.join(repoDir, 'src/gone.js'));

      const gitCalls = await countGitCalls(async () => {
        await expect(
          buildCodeIndex({ rootDir: repoDir, discoverySnapshot: staleness.snapshot }),
        ).resolves.toMatchObject({ fileCount: expect.any(Number) });
      });

      // The vanished file is skipped during parse without a re-enumeration.
      expect(gitCalls).toEqual([]);

      const symbols = await readIndexArtifact(repoDir, 'symbols.json');
      expect(symbols.items.some((item) => item.name === 'gone')).toBe(false);

      const imports = await readIndexArtifact(repoDir, 'imports.json');
      expect(imports.items.some((item) => item.from === 'src/gone.js')).toBe(false);
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });

  it('makes one discovery and skips the rebuild when the index is fresh', async () => {
    const { inspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const repoDir = await createGitRepo('ukit-index-git-fresh-');

    try {
      await buildCodeIndex({ rootDir: repoDir });

      let staleness = null;
      const gitCalls = await countGitCalls(async () => {
        staleness = await inspectIndexStaleness({ rootDir: repoDir });
      });

      expect(staleness.stale).toBe(false);
      expect(staleness.snapshot).toMatchObject({
        snapshotVersion: 1,
        schemaVersion: INDEX_SCHEMA_VERSION,
        rootDir: repoDir,
      });
      expect(Object.isFrozen(staleness.snapshot)).toBe(true);
      expect(Object.isFrozen(staleness.snapshot.files)).toBe(true);
      expect(gitCalls).toEqual(EXPECTED_DISCOVERY_CALLS);
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });

  // Review round 1 — a snapshot was only shallow-frozen and never validated, so a
  // caller could mutate `files[0].absolutePath` to a file outside the snapshotted
  // root and have the build index foreign content (reproduced before the fix).
  it('deep-freezes snapshot file entries so a later mutation cannot redirect the build', async () => {
    const { inspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const repoDir = await createGitRepo('ukit-index-git-snapshot-frozen-');

    try {
      const staleness = await inspectIndexStaleness({ rootDir: repoDir });
      const entry = staleness.snapshot.files[0];
      const originalAbsolutePath = entry.absolutePath;

      expect(staleness.snapshot.files.length).toBeGreaterThan(0);
      expect(Object.isFrozen(entry)).toBe(true);
      expect(() => {
        entry.absolutePath = path.join(repoDir, 'src/gone.js');
      }).toThrow(TypeError);
      expect(() => {
        entry.mtimeMs = 0;
      }).toThrow(TypeError);
      expect(entry.absolutePath).toBe(originalAbsolutePath);

      expect(() => {
        staleness.snapshot.files[0] = entry;
      }).toThrow(TypeError);
      expect(() => {
        staleness.snapshot.files.length = 0;
      }).toThrow(TypeError);
      expect(() => {
        staleness.snapshot.files = [];
      }).toThrow(TypeError);
      expect(staleness.snapshot.files.length).toBeGreaterThan(0);
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });

  it('rejects a snapshot whose file entry escapes the snapshot root and rediscovers instead of indexing it', async () => {
    const { inspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const repoDir = await createGitRepo('ukit-index-git-snapshot-escape-');
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-outside-'));

    try {
      const foreignFilePath = path.join(outsideDir, 'foreign.js');
      await fs.writeFile(foreignFilePath, 'export function foreignHelper() {\n  return 7;\n}\n');

      const staleness = await inspectIndexStaleness({ rootDir: repoDir });
      expect(staleness.snapshot.files.length).toBeGreaterThan(0);

      // A caller holding the snapshot tries to point the build at a file outside
      // the snapshotted root (a copy of the snapshot keeps the frozen original intact).
      const forgedSnapshot = {
        ...staleness.snapshot,
        files: staleness.snapshot.files.map((fileEntry, index) => (index === 0
          ? { ...fileEntry, absolutePath: foreignFilePath }
          : fileEntry)),
      };

      const gitCalls = await countGitCalls(async () => {
        const summary = await buildCodeIndex({ rootDir: repoDir, discoverySnapshot: forgedSnapshot });
        expect(summary.fileCount).toBeGreaterThan(0);
      });

      // Fail closed: nothing uncontained is trusted, so the root is rediscovered once.
      expect(gitCalls).toEqual(EXPECTED_DISCOVERY_CALLS);

      const symbols = await readIndexArtifact(repoDir, 'symbols.json');
      expect(symbols.items.some((item) => item.name === 'foreignHelper')).toBe(false);
      expect(symbols.items.every((item) => !item.filePath.includes('..'))).toBe(true);
      expect(symbols.items.some((item) => item.name === 'alpha')).toBe(true);

      const files = await readIndexArtifact(repoDir, 'files.json');
      expect(files.items.some((item) => item.filePath.includes('outside'))).toBe(false);
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('rejects a snapshot file entry that is not an absolute path and rediscovers instead of indexing it', async () => {
    const { inspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const repoDir = await createGitRepo('ukit-index-git-snapshot-relative-');

    try {
      const staleness = await inspectIndexStaleness({ rootDir: repoDir });
      expect(staleness.snapshot.files.length).toBeGreaterThan(0);

      // A hand-built snapshot with a root-relative entry must not be trusted: the
      // build has no way to root it safely, so it must rediscover.
      const forgedSnapshot = {
        ...staleness.snapshot,
        files: [{ absolutePath: 'src/alpha.js', mtimeMs: 0, size: 0 }],
      };

      const gitCalls = await countGitCalls(async () => {
        const summary = await buildCodeIndex({ rootDir: repoDir, discoverySnapshot: forgedSnapshot });
        expect(summary.fileCount).toBeGreaterThan(0);
      });

      expect(gitCalls).toEqual(EXPECTED_DISCOVERY_CALLS);

      // The truncated snapshot was discarded: both real source files are present.
      const files = await readIndexArtifact(repoDir, 'files.json');
      expect(files.items.map((item) => item.filePath)).toContain('src/alpha.js');
      expect(files.items.map((item) => item.filePath)).toContain('src/gone.js');
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });
});

// ── TASK-C92-007: artifact integrity — build lock, count-mismatch diagnostic,
// schema mismatch staleness ─────────────────────────────────────────────────
// Three audit findings (C92-B-01/B-02/B-03): concurrent builders could publish
// a torn artifact set, meta.artifactItemCounts disagreements silently disabled
// incremental refresh forever, and an old-schema artifact set was served as
// fresh while outline: quietly vanished.

const INDEX_ARTIFACT_NAMES = [
  INDEX_ARTIFACTS.files,
  INDEX_ARTIFACTS.symbols,
  INDEX_ARTIFACTS.imports,
  INDEX_ARTIFACTS.calls,
  INDEX_ARTIFACTS.testsMap,
  INDEX_ARTIFACTS.hotspots,
  INDEX_ARTIFACTS.archetypes,
  INDEX_ARTIFACTS.relations,
  INDEX_ARTIFACTS.analogs,
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rewriteArtifactSchemaVersions(rootDir, schemaVersion) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  for (const name of await fs.readdir(indexDir)) {
    if (!name.endsWith('.json')) {
      continue;
    }
    const artifactPath = path.join(indexDir, name);
    const artifact = JSON.parse(await fs.readFile(artifactPath, 'utf8'));
    artifact.schemaVersion = schemaVersion;
    await fs.writeFile(artifactPath, JSON.stringify(artifact, null, 2));
  }
}

async function expectArtifactItemCountsMatch(rootDir) {
  const meta = await readIndexArtifact(rootDir, INDEX_ARTIFACTS.meta);
  for (const [artifactName, recorded] of Object.entries(meta.artifactItemCounts)) {
    const artifact = await readIndexArtifact(rootDir, artifactName);
    expect(artifact.items.length, `${artifactName} item count`).toBe(recorded);
  }
}

describe('index artifact integrity (C92-B)', () => {
  it('publishes a self-consistent artifact set whose meta counts match the real lengths', async () => {
    const summary = await buildCodeIndex({ rootDir: tmpDir });
    expect(summary.mode).toBe('full');

    const artifacts = {};
    for (const name of INDEX_ARTIFACT_NAMES) {
      artifacts[name] = await readIndexArtifact(tmpDir, name);
    }
    artifacts[INDEX_ARTIFACTS.meta] = await readIndexArtifact(tmpDir, INDEX_ARTIFACTS.meta);

    const generatedAtValues = new Set(
      Object.values(artifacts).map((artifact) => artifact.generatedAt),
    );
    expect(generatedAtValues.size).toBe(1);
    await expectArtifactItemCountsMatch(tmpDir);

    // A freshly written, schema-current index must not report itself stale.
    expect(await isIndexStale({ rootDir: tmpDir })).toBe(false);
  });

  it('serializes overlapping builders so they cannot publish a mixed artifact set', async () => {
    // A builds from a snapshot taken BEFORE B's new file exists, so A's write
    // set is {meta} while B's is the full set — the auditor's torn-publish
    // repro (meta.files=4 vs actual files=5). A's meta write is stalled until
    // B has fully finished, so without a build lock the stale meta lands last.
    await buildCodeIndex({ rootDir: tmpDir });
    const { snapshot } = await inspectIndexStaleness({ rootDir: tmpDir });
    expect(snapshot).not.toBeNull();

    let bDone = false;
    const originalWriteFile = fs.writeFile;
    const writeFileSpy = vi.spyOn(fs, 'writeFile').mockImplementation(async (target, data, ...rest) => {
      if (
        String(target).includes(`${path.sep}.cache${path.sep}index${path.sep}`)
        && String(target).includes('.tmp-')
        && /"files\.json":\s*4/.test(String(data))
      ) {
        // This is builder A's meta.json publish — hold it until B is done.
        // Bounded so a serialized B (still waiting on the build lock) cannot
        // deadlock the test: the stall expires and A finishes first.
        const waited = Date.now();
        while (!bDone && Date.now() - waited < 1500) {
          await sleep(10);
        }
      }
      return originalWriteFile(target, data, ...rest);
    });

    try {
      const buildA = buildCodeIndex({ rootDir: tmpDir, discoverySnapshot: snapshot });
      await sleep(50); // let A start (post-fix: acquire the lock) before B
      const buildB = buildCodeIndex({ rootDir: tmpDir })
        .then((summary) => { bDone = true; return summary; });
      await fs.writeFile(path.join(tmpDir, 'src/core/mod4.js'), 'export function mod4() {\n  return 4;\n}\n');
      const [summaryA, summaryB] = await Promise.all([buildA, buildB]);
      expect(summaryA).toBeTruthy();
      expect(summaryB).toBeTruthy();
    } finally {
      writeFileSpy.mockRestore();
    }

    // Whichever generation won, the on-disk set must be internally consistent:
    // meta's recorded counts equal the real artifact lengths — never a torn
    // mix like files.json=5 against meta saying 4.
    await expectArtifactItemCountsMatch(tmpDir);

    // And the surviving set is a live index: an unchanged hint must merge
    // incrementally rather than fall back forever.
    const repair = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/core/fileOps.js'] });
    expect(repair.mode).toBe('incremental');
  });

  it('releases the build lock when a builder dies mid-publish and reclaims stale locks', async () => {
    const indexDir = path.join(tmpDir, '.cache', 'index');
    const lockDir = path.join(indexDir, 'index-build.lock');

    // Pre-seed a stale lock dir stamped by a long-dead pid: the next build
    // must reclaim it instead of wedging.
    await fs.mkdir(lockDir, { recursive: true });
    await fs.writeFile(path.join(lockDir, 'owner'), `${JSON.stringify({ pid: 4194303, token: 'dead-owner', ts: 0, pstart: 1 })}\n`);
    const old = new Date(Date.now() - 120_000);
    await fs.utimes(lockDir, old, old);

    // First builder throws mid-publish: its lock must be released by the
    // finally path so the next builder is not blocked by the crash.
    const originalRename = fs.rename;
    const renameSpy = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      if (String(from).includes('.tmp-') && String(from).includes(`${path.sep}.cache${path.sep}index${path.sep}`)) {
        const error = new Error('simulated publish crash');
        error.code = 'EACCES';
        throw error;
      }
      return originalRename(from, to);
    });
    let crashed;
    try {
      await buildCodeIndex({ rootDir: tmpDir });
    } catch (error) {
      crashed = error;
    } finally {
      renameSpy.mockRestore();
    }
    expect(crashed).toBeTruthy();
    expect(crashed.code).toBe('EACCES');

    // The crashed builder released its lock, and the dead owner's stale lock
    // was reclaimed: this build completes instead of hanging or failing.
    const summary = await buildCodeIndex({ rootDir: tmpDir });
    expect(summary.mode).toBe('full');
    await expectArtifactItemCountsMatch(tmpDir);

    // No lock residue remains after a clean build.
    await expect(fs.stat(lockDir)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('reports a meta.artifactItemCounts mismatch instead of silently disabling incremental refresh', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    // Corrupt the recorded count the way a torn publish leaves it: recorded N-1
    // while the real artifact holds N.
    const metaPath = path.join(tmpDir, '.cache', 'index', INDEX_ARTIFACTS.meta);
    const filesArtifact = await readIndexArtifact(tmpDir, INDEX_ARTIFACTS.files);
    const meta = await readIndexArtifact(tmpDir, INDEX_ARTIFACTS.meta);
    meta.artifactItemCounts[INDEX_ARTIFACTS.files] = filesArtifact.items.length - 1;
    await fs.writeFile(metaPath, JSON.stringify(meta, null, 2));

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let summary;
    let warnCalls;
    try {
      summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/core/applyPlan.js'] });
      // mockRestore clears call history, so snapshot the calls first.
      warnCalls = warnSpy.mock.calls;
    } finally {
      warnSpy.mockRestore();
    }

    expect(summary.mode).toBe('full');
    // The diagnostic names the corruption — on the summary and on stderr.
    expect(summary.incrementalFallbackReason).toContain('artifact-item-counts-mismatch');
    expect(summary.incrementalFallbackReason).toContain('files.json');
    expect(warnCalls.some(([first]) => String(first).includes('artifactItemCounts'))).toBe(true);

    // The full rebuild repaired the counts, so incremental refresh works again.
    const next = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/core/fileOps.js'] });
    expect(next.mode).toBe('incremental');
  });

  it('treats a legitimately empty counted artifact as healthy, not corruption', async () => {
    const emptyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-empty-'));
    try {
      await fs.writeFile(path.join(emptyDir, 'README.md'), '# empty\n');
      await buildCodeIndex({ rootDir: emptyDir });

      const meta = await readIndexArtifact(emptyDir, INDEX_ARTIFACTS.meta);
      expect(meta.artifactItemCounts[INDEX_ARTIFACTS.symbols]).toBe(0);
      expect(meta.artifactItemCounts[INDEX_ARTIFACTS.imports]).toBe(0);
      expect(meta.artifactItemCounts[INDEX_ARTIFACTS.calls]).toBe(0);

      const summary = await buildCodeIndex({ rootDir: emptyDir, changedFiles: ['README.md'] });
      expect(summary.mode).toBe('incremental');
    } finally {
      await fs.rm(emptyDir, { recursive: true, force: true });
    }
  });

  it('reports a downgraded-schema index as stale instead of serving it as fresh', async () => {
    await buildCodeIndex({ rootDir: tmpDir });
    expect(await isIndexStale({ rootDir: tmpDir })).toBe(false);

    // The auditor's repro: rewrite every artifact to the previous schema
    // version. Staleness must see the mismatch and the next build repairs it.
    await rewriteArtifactSchemaVersions(tmpDir, INDEX_SCHEMA_VERSION - 1);

    expect(await isIndexStale({ rootDir: tmpDir })).toBe(true);
    const staleness = await inspectIndexStaleness({ rootDir: tmpDir });
    expect(staleness.stale).toBe(true);

    const summary = await buildCodeIndex({ rootDir: tmpDir, discoverySnapshot: staleness.snapshot });
    expect(summary.mode).toBe('full');
    const meta = await readIndexArtifact(tmpDir, INDEX_ARTIFACTS.meta);
    expect(meta.schemaVersion).toBe(INDEX_SCHEMA_VERSION);
    expect(await isIndexStale({ rootDir: tmpDir })).toBe(false);
  });

  it('reports a newer-schema index (package downgrade) as stale too', async () => {
    await buildCodeIndex({ rootDir: tmpDir });
    await rewriteArtifactSchemaVersions(tmpDir, INDEX_SCHEMA_VERSION + 1);

    // `!==`, not `<`: a newer on-disk schema is just as unusable as an older
    // one — a stale check that only caught downgrades would pass it.
    expect(await isIndexStale({ rootDir: tmpDir })).toBe(true);

    const summary = await buildCodeIndex({ rootDir: tmpDir });
    expect(summary.mode).toBe('full');
    const meta = await readIndexArtifact(tmpDir, INDEX_ARTIFACTS.meta);
    expect(meta.schemaVersion).toBe(INDEX_SCHEMA_VERSION);
  });
});
