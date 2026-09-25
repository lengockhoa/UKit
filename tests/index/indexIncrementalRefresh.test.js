import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';

let tmpDir;

const FIXTURE_FILES = {
  'src/core/alpha.js': 'export function alphaOne() {\n  return 1;\n}\n',
  'src/core/beta.js': 'export function betaOne() {\n  return 2;\n}\n',
  'src/util/gamma.js': "import { alphaOne } from '../core/alpha.js';\n\nexport function gammaOne() {\n  return alphaOne() + 3;\n}\n",
};

const ARTIFACT_ITEM_NAMES = [
  INDEX_ARTIFACTS.files,
  INDEX_ARTIFACTS.symbols,
  INDEX_ARTIFACTS.imports,
  INDEX_ARTIFACTS.calls,
  INDEX_ARTIFACTS.testsMap,
  INDEX_ARTIFACTS.archetypes,
  INDEX_ARTIFACTS.relations,
  INDEX_ARTIFACTS.analogs,
];

async function writeFixtureFiles(rootDir, files = FIXTURE_FILES) {
  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = path.join(rootDir, relativePath);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, content);
  }
}

async function readArtifact(rootDir, artifactName) {
  const raw = await fs.readFile(path.join(rootDir, '.cache', 'index', artifactName), 'utf8');
  return JSON.parse(raw);
}

function sortedByJson(items) {
  return items.slice().sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

async function artifactMtimes(rootDir) {
  const mtimes = {};
  for (const artifactName of Object.values(INDEX_ARTIFACTS)) {
    // Optional artifacts (e.g. cochange.json — produced by git-history mining,
    // not by build/refresh) may be absent; only stat what exists.
    try {
      const stat = await fs.stat(path.join(rootDir, '.cache', 'index', artifactName));
      mtimes[artifactName] = stat.mtimeMs;
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
  return mtimes;
}

async function readAllIncrementalArtifacts(rootDir) {
  const artifacts = {};
  for (const artifactName of ARTIFACT_ITEM_NAMES) {
    artifacts[artifactName] = await readArtifact(rootDir, artifactName);
  }
  artifacts[INDEX_ARTIFACTS.meta] = await readArtifact(rootDir, INDEX_ARTIFACTS.meta);
  return artifacts;
}

async function expectEquivalentToCleanFullRebuild(rootDir, incrementalArtifacts) {
  await fs.rm(path.join(rootDir, '.cache'), { recursive: true, force: true });
  const cleanSummary = await buildCodeIndex({ rootDir });
  expect(cleanSummary.mode).toBe('full');

  for (const artifactName of ARTIFACT_ITEM_NAMES) {
    const clean = await readArtifact(rootDir, artifactName);
    expect(sortedByJson(clean.items)).toEqual(sortedByJson(incrementalArtifacts[artifactName].items));
  }
  const cleanMeta = await readArtifact(rootDir, INDEX_ARTIFACTS.meta);
  expect(cleanMeta.sourceFingerprint).toEqual(incrementalArtifacts[INDEX_ARTIFACTS.meta].sourceFingerprint);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-incremental-'));
  await writeFixtureFiles(tmpDir);
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('incremental refresh via changed-file hints', () => {
  it('parses only the hinted changed source and merges artifacts atomically', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    await fs.writeFile(
      path.join(tmpDir, 'src/core/alpha.js'),
      'export function alphaOne() {\n  return 111;\n}\n\nexport const alphaTwo = () => 12;\n',
    );

    const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/core/alpha.js'] });

    expect(summary.mode).toBe('incremental');
    expect(summary.parsedFiles).toEqual(['src/core/alpha.js']);
    expect(summary.removedFiles).toEqual([]);
    expect(summary.parsedCodeFileCount).toBe(1);
    expect(summary.reusedCodeFileCount).toBe(2);

    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    const alphaSymbols = symbols.items.filter((item) => item.filePath === 'src/core/alpha.js');
    expect(alphaSymbols.map((item) => item.name).sort()).toEqual(['alphaOne', 'alphaTwo']);
    expect(symbols.items.some((item) => item.filePath === 'src/core/beta.js')).toBe(true);
    expect(symbols.items.some((item) => item.filePath === 'src/util/gamma.js')).toBe(true);

    // Incremental output must equal a clean full rebuild of the same disk state.
    const incrementalArtifacts = await readAllIncrementalArtifacts(tmpDir);
    await expectEquivalentToCleanFullRebuild(tmpDir, incrementalArtifacts);
  });

  it('removes a deleted hinted source and refreshes the fingerprint', async () => {
    await buildCodeIndex({ rootDir: tmpDir });
    await fs.rm(path.join(tmpDir, 'src/util/gamma.js'));

    const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/util/gamma.js'] });

    expect(summary.mode).toBe('incremental');
    expect(summary.removedFiles).toEqual(['src/util/gamma.js']);
    expect(summary.parsedFiles).toEqual([]);

    const files = await readArtifact(tmpDir, INDEX_ARTIFACTS.files);
    expect(files.items.map((item) => item.filePath)).not.toContain('src/util/gamma.js');

    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    expect(symbols.items.some((item) => item.filePath === 'src/util/gamma.js')).toBe(false);

    const relations = await readArtifact(tmpDir, INDEX_ARTIFACTS.relations);
    expect(relations.items.some((item) => item.filePath === 'src/util/gamma.js')).toBe(false);

    const incrementalArtifacts = await readAllIncrementalArtifacts(tmpDir);
    await expectEquivalentToCleanFullRebuild(tmpDir, incrementalArtifacts);
  });

  it('rejects absolute and escaping hints and performs safe full discovery', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    // Real drift exists that the hints do not describe: only safe full discovery
    // may pick it up.
    await fs.writeFile(path.join(tmpDir, 'src/core/beta.js'), 'export function betaTwo() {\n  return 22;\n}\n');

    const summary = await buildCodeIndex({
      rootDir: tmpDir,
      changedFiles: ['/etc/ukit-index-escape.js', '../outside-the-project.js'],
    });

    expect(summary.mode).toBe('full');
    expect(summary.removedFiles).toEqual([]);

    // Full discovery picked up the drift that the rejected hints did not describe.
    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    expect(symbols.items.some((item) => item.filePath === 'src/core/beta.js' && item.name === 'betaTwo')).toBe(true);
    // Nothing from outside the project leaked into the index.
    expect(symbols.items.every((item) => !String(item.filePath).includes('..'))).toBe(true);

    // Non-string hints are equally unsafe and must fall back, not crash.
    const summaryForJunkHint = await buildCodeIndex({ rootDir: tmpDir, changedFiles: [42] });
    expect(summaryForJunkHint.mode).toBe('full');
  });

  it('falls back to a full rebuild when previous artifacts carry a stale schema', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    for (const artifactName of [
      INDEX_ARTIFACTS.meta,
      INDEX_ARTIFACTS.files,
      INDEX_ARTIFACTS.symbols,
      INDEX_ARTIFACTS.imports,
      INDEX_ARTIFACTS.calls,
      INDEX_ARTIFACTS.relations,
    ]) {
      const artifactPath = path.join(tmpDir, '.cache', 'index', artifactName);
      const artifact = await readArtifact(tmpDir, artifactName);
      artifact.schemaVersion = INDEX_SCHEMA_VERSION - 1;
      await fs.writeFile(artifactPath, JSON.stringify(artifact, null, 2));
    }

    await fs.writeFile(path.join(tmpDir, 'src/core/alpha.js'), 'export function alphaOne() {\n  return 111;\n}\n');

    const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/core/alpha.js'] });

    expect(summary.mode).toBe('full');

    const meta = await readArtifact(tmpDir, INDEX_ARTIFACTS.meta);
    expect(meta.schemaVersion).toBe(INDEX_SCHEMA_VERSION);
    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    expect(symbols.schemaVersion).toBe(INDEX_SCHEMA_VERSION);
    expect(symbols.items.some((item) => item.filePath === 'src/core/alpha.js' && item.name === 'alphaOne')).toBe(true);
    // No incremental corruption survived: the rebuilt artifacts match the on-disk state.
    expect(symbols.items.some((item) => item.filePath === 'src/core/alpha.js' && item.name === 'alphaTwo')).toBe(false);
  });

  it('rewrites no artifact when the hinted file is unchanged', async () => {
    await buildCodeIndex({ rootDir: tmpDir });
    const before = await artifactMtimes(tmpDir);

    await new Promise((resolve) => setTimeout(resolve, 5));

    const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/core/beta.js'] });

    expect(summary.mode).toBe('incremental');
    expect(summary.parsedFiles).toEqual([]);
    expect(summary.removedFiles).toEqual([]);
    expect(summary.preservedRuntimeCaches).toBe(true);

    const after = await artifactMtimes(tmpDir);
    expect(after).toEqual(before);
  });

  it('normalizes and deduplicates hints so a repeated path parses once', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    await fs.writeFile(path.join(tmpDir, 'src/core/beta.js'), 'export function betaThree() {\n  return 33;\n}\n');

    const summary = await buildCodeIndex({
      rootDir: tmpDir,
      changedFiles: ['src/core/beta.js', './src/core/beta.js', 'src/core//beta.js'],
    });

    expect(summary.mode).toBe('incremental');
    expect(summary.parsedFiles).toEqual(['src/core/beta.js']);
    expect(summary.parsedCodeFileCount).toBe(1);
  });

  it('ignores hints for extensions discovery never indexes', async () => {
    await buildCodeIndex({ rootDir: tmpDir });
    const before = await artifactMtimes(tmpDir);

    await new Promise((resolve) => setTimeout(resolve, 5));

    const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['docs/notes.txt'] });

    expect(summary.mode).toBe('incremental');
    expect(summary.parsedFiles).toEqual([]);
    const after = await artifactMtimes(tmpDir);
    expect(after).toEqual(before);
  });
});

describe('refresh-index CLI --changed performs incremental work', () => {
  it('parses only the changed file on a hinted refresh', async () => {
    const cliPath = fileURLToPath(new URL('../../template_project/.claude/ukit/index/refresh-index.mjs', import.meta.url));
    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-incremental-cli-'));

    try {
      await writeFixtureFiles(repoDir);

      const initial = spawnSync(process.execPath, [cliPath, '--root', repoDir], { encoding: 'utf8' });
      expect(initial.status).toBe(0);
      expect(initial.stdout).toContain('mode: full');
      expect(initial.stdout).toContain('parsed: 3');

      await fs.writeFile(
        path.join(repoDir, 'src/core/alpha.js'),
        'export function alphaOne() {\n  return 111;\n}\n',
      );

      const incremental = spawnSync(process.execPath, [cliPath, '--root', repoDir, '--changed', 'src/core/alpha.js'], {
        encoding: 'utf8',
      });
      expect(incremental.status).toBe(0);
      expect(incremental.stdout).toContain('mode: incremental');
      expect(incremental.stdout).toContain('parsed: 1');
      expect(incremental.stdout).toContain('reused: 2');
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });
});

describe('incremental refresh rejects hints and artifacts it cannot trust', () => {
  // Review fix round 1 — critical: a hint that is lexically contained but
  // resolves (through a symlink) outside the project must fall back to full
  // discovery instead of incrementally indexing external content.
  it('falls back to full discovery for a hinted symlink escaping the project', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-incremental-outside-'));
    try {
      await fs.writeFile(
        path.join(outsideDir, 'secret.js'),
        'export function externalSecret() {\n  return 42;\n}\n',
      );
      await fs.symlink(path.join(outsideDir, 'secret.js'), path.join(tmpDir, 'src/escape.js'));

      // A real change the hints do not describe: only the full path sees it.
      await fs.writeFile(path.join(tmpDir, 'src/core/beta.js'), 'export function betaEscaped() {\n  return 99;\n}\n');

      const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/escape.js'] });

      expect(summary.mode).toBe('full');

      const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
      expect(symbols.items.some((item) => item.name === 'externalSecret')).toBe(false);
      expect(symbols.items.some((item) => item.filePath === 'src/escape.js')).toBe(false);
      // The undisclosed drift the escape hint tried to hide was picked up.
      expect(symbols.items.some((item) => item.name === 'betaEscaped')).toBe(true);
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  // Review fix round 1 — important: a schema-current but truncated artifact
  // must not be merged. Previously the update accepted it and published only
  // the changed file's symbols, dropping every unchanged file's.
  it('falls back to a full rebuild when a reused artifact was truncated', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const symbolsPath = path.join(tmpDir, '.cache', 'index', INDEX_ARTIFACTS.symbols);
    const truncated = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    expect(truncated.items.length).toBeGreaterThan(1);
    truncated.items = truncated.items.slice(0, 1);
    await fs.writeFile(symbolsPath, JSON.stringify(truncated, null, 2));

    // The hint names only alpha, but beta drifted too: the truncated artifact
    // cannot be merged, so the bounded full discovery must run and see beta.
    await fs.writeFile(path.join(tmpDir, 'src/core/alpha.js'), 'export function alphaOne() {\n  return 111;\n}\n');
    await fs.writeFile(path.join(tmpDir, 'src/core/beta.js'), 'export function betaTruncationHealed() {\n  return 2;\n}\n');

    const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/core/alpha.js'] });

    expect(summary.mode).toBe('full');

    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    expect(symbols.items.some((item) => item.name === 'alphaOne')).toBe(true);
    // Rebuilt from disk, not merged from the truncated artifact.
    expect(symbols.items.some((item) => item.name === 'betaTruncationHealed')).toBe(true);
  });

  // Review fix round 1 — important: a style file whose content/mtime moved
  // while staying in the style list is still a state change, so the refreshed
  // fingerprint must be published to match a clean rebuild.
  it('publishes a refreshed fingerprint when only style content changed', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/styles'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/styles/theme.css'), '.alpha {\n  color: red;\n}\n');
    await buildCodeIndex({ rootDir: tmpDir });

    await new Promise((resolve) => setTimeout(resolve, 5));
    await fs.writeFile(path.join(tmpDir, 'src/styles/theme.css'), '.alpha {\n  color: blue;\n}\n');

    const summary = await buildCodeIndex({ rootDir: tmpDir, changedFiles: ['src/styles/theme.css'] });

    expect(summary.mode).toBe('incremental');

    const incrementalArtifacts = await readAllIncrementalArtifacts(tmpDir);
    await expectEquivalentToCleanFullRebuild(tmpDir, incrementalArtifacts);
  });
});

describe('runtime mirror incremental parity', () => {
  it('supports changed and deleted hints in the runtime mirror', async () => {
    const { buildCodeIndex: runtimeBuildCodeIndex } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );
    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-incremental-mirror-'));

    try {
      await writeFixtureFiles(repoDir);
      await runtimeBuildCodeIndex({ rootDir: repoDir });

      await fs.writeFile(path.join(repoDir, 'src/core/alpha.js'), 'export function alphaOne() {\n  return 111;\n}\n');
      await fs.rm(path.join(repoDir, 'src/util/gamma.js'));

      const summary = await runtimeBuildCodeIndex({
        rootDir: repoDir,
        changedFiles: ['src/core/alpha.js', 'src/util/gamma.js'],
      });

      expect(summary.mode).toBe('incremental');
      expect(summary.parsedFiles).toEqual(['src/core/alpha.js']);
      expect(summary.removedFiles).toEqual(['src/util/gamma.js']);

      const symbols = await readArtifact(repoDir, INDEX_ARTIFACTS.symbols);
      expect(symbols.items.some((item) => item.filePath === 'src/util/gamma.js')).toBe(false);
      expect(symbols.items.some((item) => item.filePath === 'src/core/beta.js')).toBe(true);

      const files = await readArtifact(repoDir, INDEX_ARTIFACTS.files);
      expect(files.items.map((item) => item.filePath)).not.toContain('src/util/gamma.js');
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });

  // Review fix round 1 — the critical symlink-escape fix must hold in the copy
  // every installed project actually runs, not only in src/.
  it('rejects an escaping hinted symlink in the runtime mirror too', async () => {
    const { buildCodeIndex: runtimeBuildCodeIndex } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );
    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-incremental-mirror-escape-'));
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-incremental-mirror-outside-'));

    try {
      await writeFixtureFiles(repoDir);
      await runtimeBuildCodeIndex({ rootDir: repoDir });

      await fs.writeFile(
        path.join(outsideDir, 'secret.js'),
        'export function mirrorExternalSecret() {\n  return 42;\n}\n',
      );
      await fs.symlink(path.join(outsideDir, 'secret.js'), path.join(repoDir, 'src/escape.js'));

      const summary = await runtimeBuildCodeIndex({ rootDir: repoDir, changedFiles: ['src/escape.js'] });

      expect(summary.mode).toBe('full');
      const symbols = await readArtifact(repoDir, INDEX_ARTIFACTS.symbols);
      expect(symbols.items.some((item) => item.name === 'mirrorExternalSecret')).toBe(false);
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });
});

describe('incremental refresh ignores excluded-directory hints', () => {
  // A hinted path under an excluded directory must be a no-op, never an
  // upsert: discovery never indexes it, so letting the hint in would publish a
  // phantom row a clean rebuild could never produce.
  it('does not index a hinted file under node_modules', async () => {
    await fs.mkdir(path.join(tmpDir, 'node_modules/pkg'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'node_modules/pkg/index.js'),
      'export function hintedDep() {\n  return 1;\n}\n',
    );
    await buildCodeIndex({ rootDir: tmpDir });

    const summary = await buildCodeIndex({
      rootDir: tmpDir,
      changedFiles: ['node_modules/pkg/index.js'],
    });

    expect(summary.mode).toBe('incremental');
    expect(summary.parsedFiles).not.toContain('node_modules/pkg/index.js');

    const files = await readArtifact(tmpDir, INDEX_ARTIFACTS.files);
    expect(files.items.map((item) => item.filePath)).not.toContain('node_modules/pkg/index.js');
    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    expect(symbols.items.some((item) => item.filePath === 'node_modules/pkg/index.js')).toBe(false);
  });

  // A mixed hint list must still process the legitimate file: the excluded
  // hint is skipped (no-op), not a trust failure that forces full discovery.
  it('still upserts the legitimate file when hints mix excluded and valid paths', async () => {
    await fs.mkdir(path.join(tmpDir, '.cache'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.cache', 'hinted.ts'), 'export const hinted = 1;\n');
    await buildCodeIndex({ rootDir: tmpDir });

    await fs.writeFile(
      path.join(tmpDir, 'src/core/alpha.js'),
      'export function alphaOne() {\n  return 111;\n}\n',
    );

    const summary = await buildCodeIndex({
      rootDir: tmpDir,
      changedFiles: ['.cache/hinted.ts', 'src/core/alpha.js'],
    });

    expect(summary.mode).toBe('incremental');
    expect(summary.parsedFiles).toEqual(['src/core/alpha.js']);

    const files = await readArtifact(tmpDir, INDEX_ARTIFACTS.files);
    expect(files.items.map((item) => item.filePath)).not.toContain('.cache/hinted.ts');
    const symbols = await readArtifact(tmpDir, INDEX_ARTIFACTS.symbols);
    expect(symbols.items.some((item) => item.filePath === '.cache/hinted.ts')).toBe(false);
    expect(symbols.items.some(
      (item) => item.filePath === 'src/core/alpha.js' && item.name === 'alphaOne',
    )).toBe(true);

    const incrementalArtifacts = await readAllIncrementalArtifacts(tmpDir);
    await expectEquivalentToCleanFullRebuild(tmpDir, incrementalArtifacts);
  });
});
