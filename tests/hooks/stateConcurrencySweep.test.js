import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const VERIFICATION_GUARD_HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'verification-guard.sh');

function runHookAsync(scriptPath, { cwd, env, input }) {
  return new Promise((resolve, reject) => {
    const child = execFile(scriptPath, [], { cwd, env }, (error) => (error ? reject(error) : resolve()));
    child.stdin?.end(input);
  });
}

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-state-sweep-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
    JSON.stringify(
      {
        fingerprint: 'sweep-0',
        routeSummary: {
          policyMode: 'auto-run-targeted-then-fallback',
          primaryCommands: ['yarn test tests/a.test.js', 'yarn test tests/b.test.js'],
          fallbackCommands: ['yarn test'],
          preferredOrder: ['yarn test tests/a.test.js', 'yarn test tests/b.test.js', 'yarn test'],
        },
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('verification-progress concurrency (locked merge)', () => {
  it('keeps every concurrently recorded attempt', async () => {
    const commands = [
      'yarn test tests/a.test.js',
      'yarn test tests/b.test.js',
      'yarn test tests/a.test.js',
    ];

    await Promise.all(
      commands.map((command) =>
        runHookAsync(VERIFICATION_GUARD_HOOK, {
          cwd: tmpDir,
          env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
          input: JSON.stringify({ tool_input: { command } }),
        }),
      ),
    );

    const progress = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'), 'utf8'),
    );
    expect(progress.attemptedCommands).toContain('yarn test tests/a.test.js');
    expect(progress.attemptedCommands).toContain('yarn test tests/b.test.js');

    await expect(
      fs.access(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json.lock')),
    ).rejects.toThrow();
  });
});

describe('skill-router state concurrency (atomic writes + locked audit merge)', () => {
  const ROUTER_HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'skill-router.sh');
  const ROUTE_CATALOG = path.join(PROJECT_ROOT, 'templates', '.claude', 'ukit', 'index', 'route-catalog.mjs');

  function runRouterAsync(input) {
    return new Promise((resolve, reject) => {
      const child = execFile(
        ROUTER_HOOK,
        [],
        {
          cwd: tmpDir,
          env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
        },
        (error, stdout) => (error ? reject(error) : resolve(stdout)),
      );
      child.stdin?.end(JSON.stringify(input));
    });
  }

  it('keeps every concurrent route audit entry and never leaves a torn state file', async () => {
    // The router only takes the full route path (which appends the audit entry) when it
    // can classify the prompt, so the sandbox needs the route catalog like real installs.
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills', 'code-review'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'skills', 'code-review', 'SKILL.md'),
      '# code-review\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index'), { recursive: true });
    await fs.copyFile(ROUTE_CATALOG, path.join(tmpDir, '.claude', 'ukit', 'index', 'route-catalog.mjs'));

    // Full router runs clustered at the end of their expensive route computation, so a
    // 16-way race makes their tiny read-modify-write windows overlap heavily. Each
    // prompt is distinct, so each run appends one audit entry with its own requestKey.
    const prompts = Array.from(
      { length: 16 },
      (_, i) => `Review this auth token validation change for regressions wave-item-${i}`,
    );
    const results = await Promise.allSettled(prompts.map((prompt) => runRouterAsync({ prompt })));
    const failures = results.filter((result) => result.status === 'rejected');
    expect(failures.map((result) => String(result.reason))).toEqual([]);

    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    // Torn/empty state is the silent-stop path: completion-gate.sh reads this file to
    // decide whether a Stop is premature; an unparseable file reads as `{}` and releases
    // the stop with no message. Whatever interleaving happened, it must parse.
    const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    expect(state).toBeTypeOf('object');

    const audit = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8'),
    );
    const distinctKeys = new Set(audit.entries.map((entry) => entry?.requestKey));
    expect(distinctKeys.size).toBe(prompts.length);

    const residues = [
      ...(await fs.readdir(path.join(tmpDir, '.claude', 'ukit'))),
      ...(await fs.readdir(path.join(tmpDir, '.ukit', 'storage', 'cache'))),
    ].filter((name) => /\.tmp-\d+-/.test(name) || /\.lock$/.test(name));
    expect(residues).toEqual([]);
  }, 120_000);
});
