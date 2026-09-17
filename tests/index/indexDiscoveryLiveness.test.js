import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Dynamically imported so a missing liveness export fails only these tests
// instead of the whole file (same pattern as indexCoreParity.test.js).
const loadDiscoveryModule = () => import('../../src/index/buildIndex.js');

let workRoot;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-liveness-'));
});

afterEach(async () => {
  await fs.rm(workRoot, { recursive: true, force: true });
});

async function makeProjectDir(name) {
  const dir = path.join(workRoot, name);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

function makeGitRepo(dir) {
  const run = (args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  run(['init', '-q']);
  run(['config', 'user.email', 'ukit-liveness@example.com']);
  run(['config', 'user.name', 'UKit Liveness Test']);
  return {
    commitAll: (message) => {
      run(['add', '-A']);
      run(['commit', '-q', '-m', message]);
    },
  };
}

// `exec sleep 30` replaces the shell with sleep, so spawnSync's timeout kill
// hits the sleep process directly and both enumerations hang until killed.
const HANGING_GIT = 'exec sleep 30';

async function installFakeGit(scriptBody) {
  const fakeBin = await makeProjectDir(`fake-git-${Math.random().toString(16).slice(2)}`);
  await fs.writeFile(path.join(fakeBin, 'git'), `#!/bin/sh\n${scriptBody}\n`, { mode: 0o755 });
  return fakeBin;
}

function withPath(fakeBin, fn) {
  const previousPath = process.env.PATH;
  process.env.PATH = `${fakeBin}${path.delimiter}${previousPath}`;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (previousPath === undefined) {
        delete process.env.PATH;
      } else {
        process.env.PATH = previousPath;
      }
    });
}

const toRelativePaths = (root, files) => files
  .map((file) => path.relative(root, file.absolutePath))
  .sort((a, b) => a.localeCompare(b));

describe('index discovery liveness: one deadline (TASK-021)', () => {
  it('exports the liveness interface', async () => {
    const mod = await loadDiscoveryModule();

    expect(typeof mod.discoverProjectFiles).toBe('function');
    expect(typeof mod.IndexDiscoveryTimeoutError).toBe('function');
    expect(mod.DEFAULT_DISCOVERY_DEADLINE_MS).toBeGreaterThan(0);
  });

  it('caps total discovery at one ceiling when git hangs instead of 2 x 15s', async () => {
    const { discoverProjectFiles, IndexDiscoveryTimeoutError } = await loadDiscoveryModule();
    const repo = await makeProjectDir('hang-repo');
    const git = makeGitRepo(repo);
    await fs.writeFile(path.join(repo, 'tracked.js'), 'export const tracked = 1;\n');
    git.commitAll('fixture');

    const fakeBin = await installFakeGit(HANGING_GIT);
    await withPath(fakeBin, async () => {
      const startedAt = Date.now();
      let caught = null;
      try {
        await discoverProjectFiles(repo, { deadlineMs: 1500 });
      } catch (error) {
        caught = error;
      }
      const elapsedMs = Date.now() - startedAt;

      expect(
        caught,
        `expected a typed timeout within one ceiling; instead ${caught === null ? 'discovery resolved' : String(caught)} after ${elapsedMs}ms`,
      ).toBeInstanceOf(IndexDiscoveryTimeoutError);
      // One ceiling: the previous behavior paid 2 x 15s for two hung git calls
      // before discovery ever returned; the whole phase must share one budget.
      expect(elapsedMs).toBeLessThan(10_000);
    });
  }, 60_000);
});

describe('index discovery liveness: symlink containment (TASK-021)', () => {
  it('does not index files reached through a directory symlink that leaves the root', async () => {
    const { discoverProjectFiles } = await loadDiscoveryModule();
    const root = await makeProjectDir('escape-root');
    const outside = await makeProjectDir('outside-of-root');
    await fs.writeFile(path.join(root, 'inside.js'), 'export const inside = 1;\n');
    await fs.writeFile(path.join(outside, 'outside.js'), 'export const outside = 1;\n');
    await fs.symlink(outside, path.join(root, 'escape'), 'dir');

    const files = await discoverProjectFiles(root);
    const relatives = toRelativePaths(root, files);

    expect(relatives).toContain('inside.js');
    expect(relatives, 'external file must not be indexed through the symlink').not.toContain('escape/outside.js');
  });

  it('indexes a symlinked file only when its real path stays inside the root', async () => {
    const { discoverProjectFiles } = await loadDiscoveryModule();
    const root = await makeProjectDir('link-root');
    const outside = await makeProjectDir('outside-of-root');
    await fs.writeFile(path.join(root, 'real.js'), 'export const real = 1;\n');
    await fs.writeFile(path.join(outside, 'secret.js'), 'export const secret = 1;\n');
    await fs.symlink(path.join(root, 'real.js'), path.join(root, 'linked-inside.js'));
    await fs.symlink(path.join(outside, 'secret.js'), path.join(root, 'linked-outside.js'));

    const files = await discoverProjectFiles(root);
    const relatives = toRelativePaths(root, files);

    expect(relatives).toContain('linked-inside.js');
    expect(relatives, 'symlink pointing outside the root must not be indexed').not.toContain('linked-outside.js');
  });

  it('terminates on a symlink cycle inside the root and indexes each real directory once', async () => {
    const { discoverProjectFiles } = await loadDiscoveryModule();
    const root = await makeProjectDir('cycle-root');
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.mkdir(path.join(root, 'lib'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'alpha.js'), 'export const alpha = 1;\n');
    await fs.writeFile(path.join(root, 'lib', 'beta.js'), 'export const beta = 1;\n');
    await fs.symlink(root, path.join(root, 'src', 'loop'), 'dir');

    const files = await discoverProjectFiles(root);
    const relatives = toRelativePaths(root, files);

    // Exact set: the cycle is skipped, no duplicate entries under src/loop/, and
    // every real directory contributed its file exactly once.
    expect(relatives).toEqual(['lib/beta.js', 'src/alpha.js']);
  }, 15_000);
});

describe('index discovery liveness: git discovery parity (TASK-021)', () => {
  it('returns tracked and untracked-not-ignored files for a normal git repository', async () => {
    const { discoverProjectFiles } = await loadDiscoveryModule();
    const repo = await makeProjectDir('git-repo');
    const git = makeGitRepo(repo);
    await fs.mkdir(path.join(repo, 'src'), { recursive: true });
    await fs.writeFile(path.join(repo, 'src', 'tracked.js'), 'export const tracked = 1;\n');
    await fs.writeFile(path.join(repo, '.gitignore'), 'ignored-dir/\n');
    git.commitAll('fixture');
    await fs.writeFile(path.join(repo, 'untracked.js'), 'export const untracked = 1;\n');
    await fs.mkdir(path.join(repo, 'ignored-dir'), { recursive: true });
    await fs.writeFile(path.join(repo, 'ignored-dir', 'skipped.js'), 'export const skipped = 1;\n');

    const files = await discoverProjectFiles(repo);
    const relatives = toRelativePaths(repo, files);

    // Equivalent to git's own view: tracked + untracked-not-ignored, no ignored output.
    expect(relatives).toEqual(['src/tracked.js', 'untracked.js']);
  });
});

describe('index discovery liveness: deadline classification (TASK-021)', () => {
  it('classifies a deadline hit during the fallback walk and preserves prior artifacts', async () => {
    const { discoverProjectFiles, buildCodeIndex, IndexDiscoveryTimeoutError } = await loadDiscoveryModule();
    const repo = await makeProjectDir('artifact-repo');
    const git = makeGitRepo(repo);
    await fs.mkdir(path.join(repo, 'src'), { recursive: true });
    await fs.writeFile(path.join(repo, 'src', 'alpha.js'), 'export function alpha() {\n  return 1;\n}\n');
    git.commitAll('fixture');

    await buildCodeIndex({ rootDir: repo });
    const metaPath = path.join(repo, '.cache', 'index', 'meta.json');
    const filesPath = path.join(repo, '.cache', 'index', 'files.json');
    const metaBefore = await fs.readFile(metaPath, 'utf8');
    const filesBefore = await fs.readFile(filesPath, 'utf8');

    const fakeBin = await installFakeGit(HANGING_GIT);
    await withPath(fakeBin, async () => {
      // Hanging git consumes the whole budget; the walk must not start past the
      // deadline and the failure must be a typed timeout, not a silent fallback.
      await expect(discoverProjectFiles(repo, { deadlineMs: 50 }))
        .rejects.toBeInstanceOf(IndexDiscoveryTimeoutError);
      // Same classification through the build entry — and because discovery
      // precedes every artifact write, a timed-out build cannot replace the
      // previous valid artifacts.
      await expect(buildCodeIndex({ rootDir: repo, deadlineMs: 50 }))
        .rejects.toBeInstanceOf(IndexDiscoveryTimeoutError);
    });

    expect(await fs.readFile(metaPath, 'utf8')).toBe(metaBefore);
    expect(await fs.readFile(filesPath, 'utf8')).toBe(filesBefore);
  }, 30_000);
});
