import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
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

async function observeDiscoveryOutcome(discoveryPromise, timeoutMs = 500) {
  return Promise.race([
    discoveryPromise.then(
      () => ({ kind: 'resolved' }),
      (error) => ({ kind: 'rejected', error }),
    ),
    new Promise((resolve) => {
      setTimeout(() => resolve({ kind: 'harness-timeout' }), timeoutMs);
    }),
  ]);
}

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

  it('does not index a tracked symlink whose real file leaves the project root', async () => {
    const { discoverProjectFiles } = await loadDiscoveryModule();
    const repo = await makeProjectDir('tracked-link-repo');
    const outside = await makeProjectDir('tracked-link-outside');
    const git = makeGitRepo(repo);
    await fs.writeFile(path.join(repo, 'inside.js'), 'export const inside = 1;\n');
    await fs.writeFile(path.join(outside, 'external.js'), 'export const external = 1;\n');
    await fs.symlink(path.join(outside, 'external.js'), path.join(repo, 'external.js'), 'file');
    git.commitAll('tracked symlink fixture');

    const files = await discoverProjectFiles(repo);
    const relatives = toRelativePaths(repo, files);

    expect(relatives).toContain('inside.js');
    expect(relatives, 'tracked symlink target must remain contained').not.toContain('external.js');
  });
});

describe('index discovery liveness: deadline classification (TASK-021)', () => {
  it('classifies a stalled fallback filesystem operation instead of waiting indefinitely', async () => {
    const { discoverProjectFiles, IndexDiscoveryTimeoutError } = await loadDiscoveryModule();
    const root = await makeProjectDir('stalled-fallback-repo');
    await fs.writeFile(path.join(root, 'inside.js'), 'export const inside = 1;\n');

    // Control elapsed time, not filesystem results: root realpath and Git must
    // finish before this test spends the deadline on the deliberately stalled readdir.
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    let enteredReaddir;
    const entered = new Promise((resolve) => { enteredReaddir = resolve; });
    const originalReaddir = fs.readdir;
    let releaseReaddir;
    const stalledReaddir = new Promise((resolve) => {
      releaseReaddir = resolve;
    });
    const readdirSpy = vi.spyOn(fs, 'readdir').mockImplementation(async (...args) => {
      if (path.resolve(String(args[0])) === path.resolve(root)) {
        enteredReaddir();
        return stalledReaddir;
      }
      return originalReaddir(...args);
    });

    let outcome;
    try {
      const discovery = observeDiscoveryOutcome(discoverProjectFiles(root, { deadlineMs: 50 }), 500);
      await entered;
      await vi.advanceTimersByTimeAsync(50);
      outcome = await discovery;
    } finally {
      releaseReaddir([]);
      readdirSpy.mockRestore();
      vi.useRealTimers();
    }

    expect(outcome.kind, 'fallback I/O must be bounded by the discovery deadline').toBe('rejected');
    expect(outcome.error).toBeInstanceOf(IndexDiscoveryTimeoutError);
    expect(outcome.error.phase).toBe('readdir');
  });
});

describe('index discovery liveness: deadline classification (TASK-021)', () => {
  it('propagates a stalled regular-file stat as a typed stat-walk timeout in source and mirror', async () => {
    const modules = [
      ['source', await import('../../src/index/buildIndex.js')],
      ['standalone mirror', await import('../../template_project/.claude/ukit/index/lib/index-core.mjs')],
    ];

    for (const [label, { discoverProjectFiles, IndexDiscoveryTimeoutError }] of modules) {
      const root = await makeProjectDir(`stalled-file-${label.replace(/\\s+/g, '-')}`);
      const filePath = path.join(root, 'inside.js');
      await fs.writeFile(filePath, 'export const inside = 1;\\n');

      const originalStat = fs.stat;
      let releaseStat;
      let stalledPathSeen = false;
      const stalledStat = new Promise((resolve) => {
        releaseStat = resolve;
      });
      const statSpy = vi.spyOn(fs, 'stat').mockImplementation(async (...args) => {
        if (path.resolve(String(args[0])) === path.resolve(filePath)) {
          stalledPathSeen = true;
          return stalledStat;
        }
        return originalStat(...args);
      });

      let outcome;
      try {
        outcome = await observeDiscoveryOutcome(
          discoverProjectFiles(root, { deadlineMs: 400 }), // must outlast the readdir walk under load so the stalled stat is reached
          3_000,
        );
      } finally {
        releaseStat();
        statSpy.mockRestore();
      }

      expect(stalledPathSeen, `${label} must exercise the regular-file stat worker`).toBe(true);
      expect(outcome.kind, `${label} must reject instead of returning partial discovery`).toBe('rejected');
      expect(outcome.error).toBeInstanceOf(IndexDiscoveryTimeoutError);
      expect(outcome.error.phase).toBe('stat-walk');
    }
  });

  it('continues to skip a regular file that disappears with a non-timeout ENOENT in source and mirror', async () => {
    const modules = [
      ['source', await import('../../src/index/buildIndex.js')],
      ['standalone mirror', await import('../../template_project/.claude/ukit/index/lib/index-core.mjs')],
    ];

    for (const [label, { discoverProjectFiles }] of modules) {
      const root = await makeProjectDir(`missing-file-${label.replace(/\\s+/g, '-')}`);
      const filePath = path.join(root, 'missing.js');
      await fs.writeFile(filePath, 'export const missing = 1;\\n');

      const originalStat = fs.stat;
      const statSpy = vi.spyOn(fs, 'stat').mockImplementation(async (...args) => {
        if (path.resolve(String(args[0])) === path.resolve(filePath)) {
          const error = new Error('fixture file disappeared');
          error.code = 'ENOENT';
          throw error;
        }
        return originalStat(...args);
      });

      try {
        const files = await discoverProjectFiles(root, { deadlineMs: 500 });
        expect(files, `${label} must preserve missing-file skip behavior`).toEqual([]);
      } finally {
        statSpy.mockRestore();
      }
    }
  });

  it('propagates a stalled symlink stat as a typed stat-symlink timeout in source and mirror', async () => {
    const modules = [
      ['source', await import('../../src/index/buildIndex.js')],
      ['standalone mirror', await import('../../template_project/.claude/ukit/index/lib/index-core.mjs')],
    ];

    for (const [label, { discoverProjectFiles, IndexDiscoveryTimeoutError }] of modules) {
      const root = await makeProjectDir(`stalled-symlink-${label.replace(/\\s+/g, '-')}`);
      const targetPath = path.join(root, 'real.js');
      const linkPath = path.join(root, 'linked.js');
      await fs.writeFile(targetPath, 'export const real = 1;\\n');
      await fs.symlink(targetPath, linkPath, 'file');

      const originalStat = fs.stat;
      let releaseStat;
      let stalledPathSeen = false;
      const stalledStat = new Promise((resolve) => {
        releaseStat = resolve;
      });
      const statSpy = vi.spyOn(fs, 'stat').mockImplementation(async (...args) => {
        if (path.resolve(String(args[0])) === path.resolve(linkPath)) {
          stalledPathSeen = true;
          return stalledStat;
        }
        return originalStat(...args);
      });

      let outcome;
      try {
        outcome = await observeDiscoveryOutcome(
          discoverProjectFiles(root, { deadlineMs: 400 }), // must outlast the readdir walk under load so the stalled stat is reached
          3_000,
        );
      } finally {
        releaseStat();
        statSpy.mockRestore();
      }

      expect(stalledPathSeen, `${label} must exercise the symlink stat branch`).toBe(true);
      expect(outcome.kind, `${label} must reject instead of silently truncating discovery`).toBe('rejected');
      expect(outcome.error).toBeInstanceOf(IndexDiscoveryTimeoutError);
      expect(outcome.error.phase).toBe('stat-symlink');
    }
  });

  it('continues to skip a dangling symlink with a non-timeout ENOENT in source and mirror', async () => {
    const modules = [
      ['source', await import('../../src/index/buildIndex.js')],
      ['standalone mirror', await import('../../template_project/.claude/ukit/index/lib/index-core.mjs')],
    ];

    for (const [label, { discoverProjectFiles }] of modules) {
      const root = await makeProjectDir(`dangling-symlink-${label.replace(/\\s+/g, '-')}`);
      await fs.writeFile(path.join(root, 'inside.js'), 'export const inside = 1;\\n');
      await fs.symlink(path.join(root, 'gone.js'), path.join(root, 'dangling.js'), 'file');

      const files = await discoverProjectFiles(root, { deadlineMs: 500 });
      const relatives = toRelativePaths(root, files);
      expect(relatives, `${label} must preserve broken-symlink skip behavior`).toEqual(['inside.js']);
    }
  });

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

// ── TASK-022: bounded I/O concurrency + cancellation through stat/read/parse ──

// Wraps fs.stat with an in-flight counter so a test can observe how many stat
// calls were active at the same instant. The original function is captured
// BEFORE spyOn so the mock delegates to the real implementation.
async function trackStatConcurrency() {
  const originalStat = fs.stat;
  let inFlight = 0;
  let maxInFlight = 0;
  const spy = vi.spyOn(fs, 'stat').mockImplementation(async (...args) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      return await originalStat(...args);
    } finally {
      inFlight -= 1;
    }
  });
  return { spy, getMaxInFlight: () => maxInFlight };
}

describe('index discovery liveness: bounded stat concurrency (TASK-022)', () => {
  it('never exceeds the configured stat limit across 1,000 candidates', async () => {
    const { discoverProjectFiles, INDEX_IO_CONCURRENCY } = await loadDiscoveryModule();
    const repo = await makeProjectDir('wide-repo');
    const git = makeGitRepo(repo);
    await Promise.all(Array.from({ length: 1000 }, (_, i) => (
      fs.writeFile(path.join(repo, `candidate${i}.js`), `export const value${i} = ${i};\n`)
    )));
    git.commitAll('fixture');

    const { spy, getMaxInFlight } = await trackStatConcurrency();
    let files;
    try {
      files = await discoverProjectFiles(repo);
    } finally {
      spy.mockRestore();
    }

    const maxInFlight = getMaxInFlight();
    expect(
      maxInFlight,
      `active stat calls peaked at ${maxInFlight}; the pool must stay within INDEX_IO_CONCURRENCY (${INDEX_IO_CONCURRENCY})`,
    ).toBeLessThanOrEqual(INDEX_IO_CONCURRENCY);
    // The pool must genuinely overlap I/O, not degrade into a serial walk.
    expect(maxInFlight).toBeGreaterThan(1);
    expect(files).toHaveLength(1000);
  }, 30_000);

  it('exposes a positive named stat/read concurrency constant', async () => {
    const { INDEX_IO_CONCURRENCY, INDEX_PARSE_BATCH_SIZE } = await loadDiscoveryModule();

    expect(Number.isFinite(INDEX_IO_CONCURRENCY)).toBe(true);
    expect(INDEX_IO_CONCURRENCY).toBeGreaterThan(0);
    expect(Number.isFinite(INDEX_PARSE_BATCH_SIZE)).toBe(true);
    expect(INDEX_PARSE_BATCH_SIZE).toBeGreaterThan(0);
  });
});

describe('index discovery liveness: mapLimit worker pool (TASK-022)', () => {
  it('starts no queued work after abort and rejects with typed cancellation', async () => {
    const { mapLimit, IndexCancelledError } = await loadDiscoveryModule();
    const controller = new AbortController();
    const items = Array.from({ length: 200 }, (_, index) => index);
    let started = 0;

    let caught = null;
    try {
      await mapLimit(items, 4, async () => {
        started += 1;
        if (started === 8) {
          controller.abort();
        }
        await new Promise((resolve) => setTimeout(resolve, 2));
        return started;
      }, controller.signal, 'stat');
    } catch (error) {
      caught = error;
    }

    expect(caught, 'expected the pool to reject with typed cancellation').toBeInstanceOf(IndexCancelledError);
    expect(caught?.code).toBe('INDEX_CANCELLED');
    expect(caught?.phase).toBe('stat');
    // Abort landed while ~192 items were still queued: none of them may start.
    expect(started).toBeLessThan(items.length);
  }, 15_000);

  it('skips a rejected item and finishes the pool without leaking workers', async () => {
    const { mapLimit } = await loadDiscoveryModule();
    const items = Array.from({ length: 50 }, (_, index) => index);
    let completed = 0;

    const results = await mapLimit(items, 4, async (item) => {
      if (item === 7) {
        throw new Error('stat failed');
      }
      completed += 1;
      return item * 2;
    });

    // One rejection maps to null; every other item is still processed and the
    // pool resolves instead of deadlocking.
    expect(results).toHaveLength(50);
    expect(results[7]).toBeNull();
    expect(results.filter((value) => value !== null)).toHaveLength(49);
    expect(completed).toBe(49);
  }, 15_000);
});

describe('index discovery liveness: cancellation through the build (TASK-022)', () => {
  it('rejects a build whose signal is already aborted before discovery starts', async () => {
    const { buildCodeIndex, IndexDiscoveryTimeoutError } = await loadDiscoveryModule();
    const repo = await makeProjectDir('preaborted-repo');
    const git = makeGitRepo(repo);
    await fs.writeFile(path.join(repo, 'solo.js'), 'export const solo = 1;\n');
    git.commitAll('fixture');

    const controller = new AbortController();
    controller.abort();

    let caught = null;
    try {
      await buildCodeIndex({ rootDir: repo, signal: controller.signal });
    } catch (error) {
      caught = error;
    }

    expect(caught, 'expected the pre-aborted signal to cancel discovery').toBeInstanceOf(IndexDiscoveryTimeoutError);
    expect(caught?.aborted).toBe(true);
    // No artifact directory may appear for a build that never started writing.
    await expect(fs.access(path.join(repo, '.cache', 'index'))).rejects.toThrow();
  }, 15_000);

  it('aborts parsing mid-build and publishes no partial artifacts', async () => {
    const { buildCodeIndex, IndexCancelledError } = await loadDiscoveryModule();
    const repo = await makeProjectDir('parse-abort-repo');
    const git = makeGitRepo(repo);
    await fs.mkdir(path.join(repo, 'src'), { recursive: true });
    await Promise.all(Array.from({ length: 40 }, (_, i) => (
      fs.writeFile(path.join(repo, 'src', `mod${i}.js`), `export function mod${i}() {\n  return ${i};\n}\n`)
    )));
    git.commitAll('fixture');

    const controller = new AbortController();
    const originalReadFile = fs.readFile;
    let jsReads = 0;
    const spy = vi.spyOn(fs, 'readFile').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('.js')) {
        jsReads += 1;
        if (jsReads === 5) {
          controller.abort();
        }
      }
      return originalReadFile(...args);
    });

    let caught = null;
    try {
      try {
        await buildCodeIndex({ rootDir: repo, signal: controller.signal });
      } finally {
        spy.mockRestore();
      }
    } catch (error) {
      caught = error;
    }

    expect(caught, 'expected typed cancellation out of the parse phase').toBeInstanceOf(IndexCancelledError);
    // Reads that were queued behind the abort must never have started.
    expect(jsReads).toBeLessThan(40);
    await expect(fs.access(path.join(repo, '.cache', 'index', 'meta.json'))).rejects.toThrow();
    await expect(fs.access(path.join(repo, '.cache', 'index', 'files.json'))).rejects.toThrow();
  }, 30_000);
});

describe('index discovery liveness: small repository output parity (TASK-022)', () => {
  it('produces artifacts equal to the pre-change output for a small repository', async () => {
    const { buildCodeIndex } = await loadDiscoveryModule();
    const repo = await makeProjectDir('golden-repo');
    const git = makeGitRepo(repo);
    await fs.mkdir(path.join(repo, 'src'), { recursive: true });
    await fs.mkdir(path.join(repo, 'tests'), { recursive: true });
    await fs.writeFile(path.join(repo, 'src', 'alpha.js'), [
      'import { beta } from \'./beta.js\';',
      '',
      'export function alpha() {',
      '  return beta();',
      '}',
      '',
    ].join('\n'));
    await fs.writeFile(path.join(repo, 'src', 'beta.js'), [
      'export function beta() {',
      '  return 1;',
      '}',
      '',
    ].join('\n'));
    await fs.writeFile(path.join(repo, 'tests', 'alpha.test.js'), [
      'import { alpha } from \'../src/alpha.js\';',
      '',
      'export function alphaTestHelper() {',
      '  return alpha();',
      '}',
      '',
    ].join('\n'));
    git.commitAll('fixture');

    await buildCodeIndex({ rootDir: repo });

    const readArtifact = async (name) => JSON.parse(
      await fs.readFile(path.join(repo, '.cache', 'index', name), 'utf8'),
    );
    const [files, symbols, imports, calls, relations] = await Promise.all([
      readArtifact('files.json'),
      readArtifact('symbols.json'),
      readArtifact('imports.json'),
      readArtifact('calls.json'),
      readArtifact('relations.json'),
    ]);

    expect(files.items.map((item) => item.filePath)).toEqual(['src/alpha.js', 'src/beta.js', 'tests/alpha.test.js']);
    expect(symbols.items).toEqual([
      { name: 'alpha', type: 'function', filePath: 'src/alpha.js', line: 3, signature: 'export function alpha()' },
      { name: 'beta', type: 'function', filePath: 'src/beta.js', line: 1, signature: 'export function beta()' },
      { name: 'alphaTestHelper', type: 'function', filePath: 'tests/alpha.test.js', line: 3, signature: 'export function alphaTestHelper()' },
    ]);
    expect(imports.items).toEqual([
      { from: 'src/alpha.js', to: './beta.js', kind: 'import' },
      { from: 'tests/alpha.test.js', to: '../src/alpha.js', kind: 'import' },
    ]);
    expect(calls.items).toEqual([
      { filePath: 'src/alpha.js', symbol: 'alpha', exported: true, calls: ['beta'] },
      { filePath: 'src/beta.js', symbol: 'beta', exported: true, calls: [] },
      { filePath: 'tests/alpha.test.js', symbol: 'alphaTestHelper', exported: true, calls: ['alpha'] },
    ]);
    expect(relations.items.find((item) => item.filePath === 'src/alpha.js')?.relations?.tests)
      .toEqual(['tests/alpha.test.js']);
  }, 30_000);
});
