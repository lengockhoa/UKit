import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { queryCodeIndex, queryAnalog } from '../../src/index/queryIndex.js';
import { resolveContext, classifyTask } from '../../src/index/resolveContext.js';
import { resolveImpactContext } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { deriveVerificationPlan } from '../../src/index/verificationPlan.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';
import { loadImportAliasContext } from '../../src/index/importResolution.js';
import { INDEX_ARTIFACTS } from '../../src/index/paths.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-index-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeFile(rootDir, relativePath, content) {
  const absolutePath = path.join(rootDir, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, content);
}

async function readArtifact(rootDir, artifactName) {
  return JSON.parse(await fs.readFile(path.join(rootDir, '.cache', 'index', artifactName), 'utf8'));
}

async function writeArtifact(rootDir, artifactName, payload) {
  const artifactPath = path.join(rootDir, '.cache', 'index', artifactName);
  await fs.mkdir(path.dirname(artifactPath), { recursive: true });
  await fs.writeFile(artifactPath, JSON.stringify(payload));
}

async function seedMinimalProject(rootDir) {
  await writeFile(
    rootDir,
    'src/core/fileOps.js',
    'export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n',
  );
  await writeFile(
    rootDir,
    'src/core/applyPlan.js',
    "import { writeFileAtomic } from './fileOps.js';\n\nexport async function applyPlan(plan) {\n  return writeFileAtomic(plan.path, plan.content);\n}\n",
  );
  await writeFile(
    rootDir,
    'tests/core/applyPlan.test.js',
    "import { applyPlan } from '../../src/core/applyPlan.js';\n\ntest('applyPlan writes file', async () => {\n  await applyPlan({ path: 'a', content: 'b' });\n});\n",
  );
}

// ── Case 1: taskRouting classifies a known task shape into the documented route ──

describe('taskRouting route classification', () => {
  it('routes a non-trivial code edit to a mutating lane with a verification plan', async () => {
    await seedMinimalProject(tmpDir);
    await writeFile(tmpDir, 'package.json', JSON.stringify({ scripts: { test: 'vitest run' } }));
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'fix the auth token refresh bug in applyPlan',
      targetFile: 'src/core/applyPlan.js',
    });

    expect(route.routingContext.taskType).toBe('non-trivial');
    expect(route.routingContext.executionMode).toBeTruthy();
    expect(route.routingContext.executionMode).not.toBe('informational');
    expect(route.routeSummary.line).toContain('task=non-trivial');
    expect(route.routeSummary.executionContract).toBeTruthy();
  });
});

// ── Case 2: missing .cache/index degrades without throwing ──

describe('missing index artifacts degrade', () => {
  it('queryCodeIndex returns [] when .cache/index is absent', async () => {
    await seedMinimalProject(tmpDir);
    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'writeFileAtomic' });
    expect(results).toEqual([]);
  });

  it('resolveContext returns the explicit target without throwing', async () => {
    await seedMinimalProject(tmpDir);
    const context = await resolveContext({
      rootDir: tmpDir,
      intent: 'work on fileOps',
      targetFile: 'src/core/fileOps.js',
    });
    expect(context.primaryTargets).toEqual(['src/core/fileOps.js']);
  });

  it('resolveImpactContext returns an empty impact shape without throwing', async () => {
    await seedMinimalProject(tmpDir);
    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/core/fileOps.js'],
    });
    expect(impact.changedFiles).toEqual(['src/core/fileOps.js']);
    expect(impact.importers).toEqual([]);
  });
});

// ── Case 3: verification plan never resolves to an empty selection ──

describe('verificationPlan non-empty floor', () => {
  it('falls back to the broad test script for a source file with no mapped tests', async () => {
    await seedMinimalProject(tmpDir);
    await writeFile(tmpDir, 'src/core/unmapped.js', 'export function unmapped() {\n  return 1;\n}\n');
    await writeFile(tmpDir, 'package.json', JSON.stringify({
      scripts: { test: 'vitest run', 'test:release-core': 'vitest run --exclude tests/integration/' },
    }));
    await buildCodeIndex({ rootDir: tmpDir });

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      intent: 'work on unmapped',
      targetFile: 'src/core/unmapped.js',
      taskType: 'simple',
    });

    const selection = [...plan.commands, ...plan.fallbackCommands];
    expect(selection.length).toBeGreaterThan(0);
    expect(selection).toContain('npm run test:release-core');
    expect(plan.verdictKind['npm run test:release-core']).toBe('test-verified');
  });
});

// ── Case 4: incremental rebuild after file delete drops the dead entry ──

describe('incremental rebuild after deletion', () => {
  it('removes the deleted file from files.json and symbols.json', async () => {
    await seedMinimalProject(tmpDir);
    await writeFile(tmpDir, 'src/core/dead.js', 'export function deadSymbol() {\n  return 0;\n}\n');
    await buildCodeIndex({ rootDir: tmpDir });

    await fs.rm(path.join(tmpDir, 'src/core/dead.js'));
    const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/core/dead.js'] });
    expect(summary.mode).toBe('incremental');
    expect(summary.removedFiles).toContain('src/core/dead.js');

    const files = await readArtifact(tmpDir, INDEX_ARTIFACTS.files);
    expect(files.items.some((item) => item.filePath === 'src/core/dead.js')).toBe(false);
    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    expect(symbols.items.some((item) => item.filePath === 'src/core/dead.js')).toBe(false);
  });
});

// ── Case 5: per-defect regressions ──

describe('defect: queryCodeIndex/queryAnalog crash on non-string input', () => {
  it('returns [] for a numeric query instead of throwing TypeError', async () => {
    await seedMinimalProject(tmpDir);
    await expect(queryCodeIndex({ rootDir: tmpDir, query: 42 })).resolves.toEqual([]);
    await expect(queryAnalog({ rootDir: tmpDir, filePath: 42 })).resolves.toEqual([]);
  });
});

describe('defect: corrupt artifact items crash the query/build path', () => {
  it('queryCodeIndex does not throw when symbols.json items is not an array', async () => {
    await seedMinimalProject(tmpDir);
    await buildCodeIndex({ rootDir: tmpDir });
    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    symbols.items = { corrupted: true };
    await writeArtifact(tmpDir, INDEX_ARTIFACTS.symbols, symbols);

    const results = await queryCodeIndex({ rootDir: tmpDir, query: 'writeFileAtomic' });
    expect(Array.isArray(results)).toBe(true);
  });

  it('full rebuild recovers instead of crashing when tests-map.json items is not an array', async () => {
    await seedMinimalProject(tmpDir);
    await buildCodeIndex({ rootDir: tmpDir });
    const testsMap = await readArtifact(tmpDir, INDEX_ARTIFACTS.testsMap);
    testsMap.items = { corrupted: true };
    await writeArtifact(tmpDir, INDEX_ARTIFACTS.testsMap, testsMap);

    // Touch a code file so the rebuild takes the reuse path that consults tests-map.
    await writeFile(tmpDir, 'src/core/fileOps.js', 'export async function writeFileAtomic(filePath, content) {\n  return content + 1;\n}\n');
    const summary = await buildCodeIndex({ rootDir: tmpDir });
    expect(summary.fileCount).toBeGreaterThan(0);
    const rebuilt = await readArtifact(tmpDir, INDEX_ARTIFACTS.testsMap);
    expect(Array.isArray(rebuilt.items)).toBe(true);
  });
});

describe('defect: classifyTask substring matching misclassifies', () => {
  it('does not flag "score" as the risky signal "core"', () => {
    expect(classifyTask('update the score display')).not.toBe('non-trivial');
  });

  it('does not flag "author" as the risky signal "auth"', () => {
    expect(classifyTask('update the author field')).not.toBe('non-trivial');
  });

  it('does not flag "context" as the trivial signal "text"', () => {
    expect(classifyTask('adjust the context')).not.toBe('trivial');
  });

  it('still flags real risky words', () => {
    expect(classifyTask('fix the auth token flow')).toBe('non-trivial');
    expect(classifyTask('rename the label')).toBe('trivial');
  });
});

describe('defect: expansion signal "all " matches inside "install "', () => {
  it('does not query the index for a targeted prompt that only contains "install "', async () => {
    await seedMinimalProject(tmpDir);
    await writeFile(tmpDir, 'src/widget.js', 'export function widget() {\n  return 1;\n}\n');
    await buildCodeIndex({ rootDir: tmpDir });

    const context = await resolveContext({
      rootDir: tmpDir,
      intent: 'install the widget',
      targetFile: 'src/core/fileOps.js',
      taskType: 'simple',
    });

    expect(context.primaryTargets).toEqual(['src/core/fileOps.js']);
  });
});

describe('defect: impact importers ignore aliased specifiers', () => {
  it('counts a consumer importing via the default @/* alias as an importer', async () => {
    await seedMinimalProject(tmpDir);
    await writeFile(
      tmpDir,
      'src/consumer.js',
      "import { writeFileAtomic } from '@/core/fileOps.js';\n\nexport function consume() {\n  return writeFileAtomic('a', 'b');\n}\n",
    );
    await buildCodeIndex({ rootDir: tmpDir });

    const impact = await resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/core/fileOps.js'],
    });

    expect(impact.importers).toContain('src/consumer.js');
  });
});

describe('defect: extractImports misses `from\'x\'` without a space', () => {
  it('records an import written as from\'./x.js\'', async () => {
    await seedMinimalProject(tmpDir);
    await writeFile(
      tmpDir,
      'src/core/tight.js',
      "import { writeFileAtomic } from'./fileOps.js';\n\nexport function tight() {\n  return writeFileAtomic('a', 'b');\n}\n",
    );
    await buildCodeIndex({ rootDir: tmpDir });

    const imports = await readArtifact(tmpDir, INDEX_ARTIFACTS.imports);
    expect(imports.items.some((item) => item.from === 'src/core/tight.js' && item.to === './fileOps.js')).toBe(true);
  });
});

describe('defect: tsconfig extends bare package name resolves package.json not tsconfig.json', () => {
  it('inherits paths from a package-level extends entry', async () => {
    await writeFile(
      tmpDir,
      'node_modules/acme-base/tsconfig.json',
      JSON.stringify({ compilerOptions: { paths: { '#lib/*': ['./lib/*'] } } }),
    );
    await writeFile(
      tmpDir,
      'tsconfig.json',
      JSON.stringify({ extends: 'acme-base' }),
    );

    const context = await loadImportAliasContext({ rootDir: tmpDir });
    const rule = context.pathRules.find((entry) => entry.pattern === '#lib/*');
    expect(rule).toBeTruthy();
    expect(rule.targets).toContain('./lib/*');
  });
});

describe('defect: helper commands drop apostrophes from intent text', () => {
  it('shell-escapes quotes as \'\\\'\' instead of deleting them', async () => {
    await seedMinimalProject(tmpDir);
    await writeFile(tmpDir, 'package.json', JSON.stringify({ scripts: { test: 'vitest run' } }));
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: "fix user's bug",
      targetFile: 'src/core/fileOps.js',
    });

    const command = route.contextRecommendation?.command ?? '';
    expect(command).toContain("user'\\''s");
    expect(command).not.toContain('users bug');
  });
});

describe('defect: installed index-core mirror drifted from src caller exclusion', () => {
  it('mirror resolveImpactContext excludes same-file callers like src does', async () => {
    const mirror = await import('../../template_project/.claude/ukit/index/lib/index-core.mjs');
    await writeFile(
      tmpDir,
      'src/a.js',
      'export function f() {\n  return 1;\n}\n\nexport function helper() {\n  return f();\n}\n',
    );
    await mirror.buildCodeIndex({ rootDir: tmpDir });

    const impact = await mirror.resolveImpactContext({
      rootDir: tmpDir,
      changedFiles: ['src/a.js'],
      changedSymbols: ['f'],
    });

    expect(impact.callers.some((caller) => caller.filePath === 'src/a.js')).toBe(false);
  });
});

describe('defect: installed mirror incremental path crashes on no-op hints', () => {
  it('buildCodeIndex with unchanged changedFiles hints resolves instead of throwing ReferenceError', async () => {
    const mirror = await import('../../template_project/.claude/ukit/index/lib/index-core.mjs');
    await writeFile(
      tmpDir,
      'src/a.js',
      'export function f() {\n  return 1;\n}\n',
    );
    await mirror.buildCodeIndex({ rootDir: tmpDir });

    // Routine git-hook refresh: hint parses zero files and every record is
    // unchanged, so the incremental path reaches the archetypes reuse gate.
    const result = await mirror.buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/a.js'] });

    expect(result).toBeTruthy();
    const files = await readArtifact(tmpDir, INDEX_ARTIFACTS.files);
    expect(files.items.some((item) => item.filePath === 'src/a.js')).toBe(true);
  });
});

describe('defect: classifyTask drops inflected risky signals', () => {
  it('still flags plural and derived forms of risky signals', () => {
    expect(classifyTask('fix the timeouts')).toBe('non-trivial');
    expect(classifyTask('run the database migrations')).toBe('non-trivial');
    expect(classifyTask('check the authentication flow')).toBe('non-trivial');
    expect(classifyTask('it deadlocked under load')).toBe('non-trivial');
    expect(classifyTask('the suite has flakiness')).toBe('non-trivial');
    expect(classifyTask('review the permissions')).toBe('non-trivial');
  });
});
