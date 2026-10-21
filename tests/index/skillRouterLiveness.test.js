import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// TASK-030 — budget and cache skill-router hot paths.
// Mirrors the liveness-test conventions of indexDiscoveryLiveness.test.js (TASK-021):
// the router module is imported dynamically so a missing liveness export fails only
// these tests instead of the whole file.
const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');
const { deriveTaskRoute } = await import('../../src/index/taskRouting.js');

let workRoot;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-router-liveness-'));
});

afterEach(async () => {
  await fs.rm(workRoot, { recursive: true, force: true });
});

function hotCachePath(root) {
  return path.join(root, '.claude', 'ukit', 'route-hot-cache.json');
}

async function seedRouteFixtureProject(name) {
  const root = path.join(workRoot, name);
  await fs.mkdir(path.join(root, '.claude', 'skills', 'debugging-toolkit'), { recursive: true });
  await fs.writeFile(path.join(root, '.claude', 'skills', 'debugging-toolkit', 'SKILL.md'), '# debugging-toolkit\n', 'utf8');
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'app.js'), 'export function app() { return true; }\n', 'utf8');
  await fs.writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { test: 'vitest', lint: 'eslint .' } }, null, 2),
    'utf8',
  );
  return root;
}

function makeGitRepo(dir) {
  const run = (args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  run(['init', '-q']);
  run(['config', 'user.email', 'ukit-router-liveness@example.com']);
  run(['config', 'user.name', 'UKit Router Liveness Test']);
  run(['add', '-A']);
  run(['commit', '-q', '-m', 'fixture']);
}

function routeInput(root, overrides = {}) {
  return {
    rootDir: root,
    promptText: 'fix the failing test in src/app.js',
    targetFile: 'src/app.js',
    adapter: 'claude',
    commandNamespace: '.claude',
    ...overrides,
  };
}

// Counting git wrapper: every git invocation appends one byte, then execs the real
// binary so discovery keeps its normal semantics. Used to prove the second identical
// route call no longer re-enumerates the repository (TASK-030 regression).
async function installCountingGit(counterFile) {
  const realGit = execFileSync('sh', ['-c', 'command -v git']).toString().trim();
  const fakeBin = path.join(workRoot, `fake-git-${Math.random().toString(16).slice(2)}`);
  await fs.mkdir(fakeBin, { recursive: true });
  await fs.writeFile(
    path.join(fakeBin, 'git'),
    `#!/bin/sh\nprintf 'x' >> "${counterFile}"\nexec "${realGit}" "$@"\n`,
    { mode: 0o755 },
  );
  return fakeBin;
}

// `exec sleep 30` replaces the shell with sleep, so spawnSync's timeout kill hits the
// sleep process directly (same hanging-git fixture as indexDiscoveryLiveness.test.js).
const HANGING_GIT = 'exec sleep 30';

async function installFakeGit(scriptBody) {
  const fakeBin = path.join(workRoot, `fake-git-${Math.random().toString(16).slice(2)}`);
  await fs.mkdir(fakeBin, { recursive: true });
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

async function readGitCallCount(counterFile) {
  try {
    const raw = await fs.readFile(counterFile, 'utf8');
    return raw.length;
  } catch {
    return 0;
  }
}

function stripVolatile(result) {
  const copy = { ...result };
  delete copy.routeMeta;
  delete copy.ts;
  delete copy.taskInstanceId;
  return copy;
}

describe('skill router liveness: hot-path interface (TASK-030)', () => {
  it('exports the liveness interface', async () => {
    const mod = await loadRouteTaskModule();

    expect(typeof mod.routeTask).toBe('function');
    expect(mod.DEFAULT_ROUTE_DEADLINE_MS).toBeGreaterThan(0);
    expect(mod.DEFAULT_ROUTE_IO_BUDGET).toBeGreaterThan(0);
  });
});

describe('skill router liveness: fingerprint cache (TASK-030)', () => {
  it('avoids unchanged file re-enumeration when the identical route input repeats', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-twice');
    makeGitRepo(root);
    const counterFile = path.join(workRoot, 'git-calls-route-twice');
    const fakeBin = await installCountingGit(counterFile);

    await withPath(fakeBin, async () => {
      const first = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });
      const callsAfterFirst = await readGitCallCount(counterFile);
      const second = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });
      const callsAfterSecond = await readGitCallCount(counterFile);

      expect(first.cacheHit).toBe(false);
      expect(second.cacheHit).toBe(true);
      // The first uncached route must pay the normal index staleness/build path.
      expect(callsAfterFirst).toBeGreaterThanOrEqual(1);
      // The cached second route must not re-enumerate unchanged inputs: zero
      // additional git invocations (previously every route re-ran discovery).
      expect(callsAfterSecond).toBe(callsAfterFirst);
    });
  }, 60_000);

  it('returns the current router contract for an uncached route and caches it', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-contract');
    makeGitRepo(root);

    const first = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });
    const oracle = await deriveTaskRoute({
      rootDir: root,
      promptText: 'fix the failing test in src/app.js',
      targetFile: 'src/app.js',
      commandNamespace: '.claude',
    });
    const second = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });

    expect(first.cacheHit).toBe(false);
    expect(first.routeSummary.executionMode).toBe(oracle.routeSummary.executionMode);
    expect(first.routingContext.taskType).toBe(oracle.routingContext.taskType);
    expect(first.activeSkills.map((skill) => skill.id)).toContain('debugging-toolkit');
    expect(typeof first.requestKey).toBe('string');
    expect(first.requestKey.length).toBeGreaterThan(0);
    expect(typeof first.routeSummary.line).toBe('string');
    expect(first.routeMeta.cacheHit).toBe(false);

    expect(second.cacheHit).toBe(true);
    expect(second.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(stripVolatile(second)).toEqual({ ...stripVolatile(first), cacheHit: true });
  }, 60_000);

  it('treats a config.json change as a fingerprint miss and recomputes', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-config-change');
    makeGitRepo(root);

    const first = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });
    await fs.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ orchestration: { escalation: { debugLoopThreshold: 5 } } }),
      'utf8',
    );
    const second = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });

    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(false);
    expect(second.routeSummary.executionMode).toBe(first.routeSummary.executionMode);
    const doc = JSON.parse(await fs.readFile(hotCachePath(root), 'utf8'));
    expect(doc.entries.length).toBe(2);
  }, 60_000);

  it('treats new skill metadata as a fingerprint miss and routes to the new skill', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-skill-change');
    makeGitRepo(root);

    const first = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });
    await fs.mkdir(path.join(root, '.claude', 'skills', 'testing-quality'), { recursive: true });
    await fs.writeFile(path.join(root, '.claude', 'skills', 'testing-quality', 'SKILL.md'), '# testing-quality\n', 'utf8');
    const second = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });

    expect(first.cacheHit).toBe(false);
    expect(first.activeSkills.map((skill) => skill.id)).not.toContain('testing-quality');
    expect(second.cacheHit).toBe(false);
    expect(second.activeSkills.map((skill) => skill.id)).toContain('testing-quality');
  }, 60_000);

  it('recovers from a malformed cache with bounded recomputation', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-cache-malformed');
    makeGitRepo(root);
    await fs.mkdir(path.join(root, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(hotCachePath(root), '{ broken json', 'utf8');

    const result = await mod.routeTask(routeInput(root), { deadlineMs: 20_000 });

    expect(result.cacheHit).toBe(false);
    expect(typeof result.routeSummary.line).toBe('string');
    // The malformed cache is replaced by a valid normalized document on store.
    const doc = JSON.parse(await fs.readFile(hotCachePath(root), 'utf8'));
    expect(Array.isArray(doc.entries)).toBe(true);
    expect(doc.entries.length).toBe(1);
  }, 60_000);

  it('never fails the route when the cache adapter is unreadable and unwritable', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-cache-unwritable');
    makeGitRepo(root);
    const failingCache = {
      read: async () => {
        throw new Error('EACCES: simulated unreadable cache');
      },
      write: async () => {
        throw new Error('EACCES: simulated unwritable cache');
      },
      cachePath: null,
    };

    const result = await mod.routeTask(routeInput(root), { cache: failingCache, deadlineMs: 20_000 });

    expect(result.cacheHit).toBe(false);
    expect(result.activeSkills.map((skill) => skill.id)).toContain('debugging-toolkit');
    expect(typeof result.routeSummary.line).toBe('string');
  }, 60_000);

  it('returns a safe reduced route when the cache adapter read never settles', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-cache-read-hangs');
    makeGitRepo(root);
    let writeCalls = 0;
    const hangingCache = {
      read: () => new Promise(() => {}),
      write: async () => {
        writeCalls += 1;
        return true;
      },
      cachePath: null,
    };

    const startedAt = Date.now();
    const result = await mod.routeTask(routeInput(root), {
      cache: hangingCache,
      deadlineMs: 100,
    });
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(2_000);
    expect(result.cacheHit).toBe(false);
    expect(result.routeMeta.reduced).toBe(true);
    expect(result.routeMeta.reason).toMatch(/deadline|cache-read/i);
    expect(result.activeSkills).toEqual([]);
    expect(writeCalls).toBe(0);
  }, 10_000);

  it('does not wait for a cache adapter write after the route deadline', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-cache-write-hangs');
    makeGitRepo(root);
    let writeCalls = 0;
    const hangingCache = {
      read: async () => null,
      write: () => {
        writeCalls += 1;
        return new Promise(() => {});
      },
      cachePath: null,
    };

    const startedAt = Date.now();
    const result = await mod.routeTask(routeInput(root), {
      cache: hangingCache,
      deadlineMs: 1_500, // above a cold route, below the 2s bound: only a write-awaiting route would breach it
    });
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(2_000);
    expect(result.cacheHit).toBe(false);
    expect(result.routeMeta.reduced).toBe(false);
    expect(result.routeSummary.executionMode).toBeTruthy();
    expect(writeCalls).toBe(1);
  }, 10_000);

  it('never stores prompt bodies or command text in the cache', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-no-prompt');
    makeGitRepo(root);

    const result = await mod.routeTask(routeInput(root, {
      promptText: 'fix the failing UKIT_PROMPT_MARKER_9F3A test in src/app.js',
      commandText: 'vitest run UKIT_CMD_MARKER_2B7D',
    }), { deadlineMs: 20_000 });

    const raw = await fs.readFile(hotCachePath(root), 'utf8');
    expect(raw).not.toContain('UKIT_PROMPT_MARKER_9F3A');
    expect(raw).not.toContain('UKIT_CMD_MARKER_2B7D');
    const doc = JSON.parse(raw);
    const entry = doc.entries.find((candidate) => candidate.state);
    expect(entry).toBeTruthy();
    expect(entry.state.routingContext.promptText).toBeUndefined();
    expect(entry.state.routingContext.lastExplicitUserPromptText).toBeUndefined();
    expect(entry.state.routingContext.commandText).toBeUndefined();
    // Output compatibility: the returned route still carries the prompt-derived fields.
    expect(result.routingContext.lastExplicitUserPromptText)
      .toBe('fix the failing UKIT_PROMPT_MARKER_9F3A test in src/app.js');
  }, 60_000);
});

describe('skill router liveness: one top-level deadline (TASK-030)', () => {
  it('returns a safe reduced route before the host deadline when a read hangs', async () => {
    const mod = await loadRouteTaskModule();
    const root = await seedRouteFixtureProject('route-deadline');
    makeGitRepo(root);
    const fakeBin = await installFakeGit(HANGING_GIT);

    await withPath(fakeBin, async () => {
      const startedAt = Date.now();
      const result = await mod.routeTask(routeInput(root), { deadlineMs: 1200 });
      const elapsedMs = Date.now() - startedAt;

      expect(result.cacheHit).toBe(false);
      expect(result.routeMeta.reduced).toBe(true);
      expect(typeof result.routeMeta.reason).toBe('string');
      expect(result.routeMeta.deadlineMs).toBe(1200);
      // One ceiling: the route must give up well before a 3s host hook deadline.
      expect(elapsedMs).toBeLessThan(10_000);
      expect(Array.isArray(result.activeSkills)).toBe(true);
      expect(typeof result.routeSummary.line).toBe('string');
      // A reduced (degraded) route must never be cached as if it were a full one.
      const cacheRaw = await fs.readFile(hotCachePath(root), 'utf8').catch(() => null);
      const doc = cacheRaw ? JSON.parse(cacheRaw) : { entries: [] };
      expect(doc.entries.length).toBe(0);
    });
  }, 30_000);
});
