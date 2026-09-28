// TASK-C91-017 (W3-VC1/VC2/VC3): verify-context.mjs autonomy handling —
// `--autonomy` takes a space-form value that must not leak into the intent,
// a next-flag token must never be swallowed as its value, and autonomy must
// participate in the plan cache key so a conservative run after a free-run
// run cannot inherit the lax policy from cache.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI_PATH = path.join(
  repoRoot,
  'template_project', '.claude', 'ukit', 'index', 'verify-context.mjs',
);

const INTENT = 'fix the auth bug';
let workRoot;

function runVerify(args) {
  return spawnSync(
    process.execPath,
    [CLI_PATH, INTENT, '--root', workRoot, '--type', 'non-trivial', ...args],
    { encoding: 'utf8', cwd: repoRoot, timeout: 30_000 },
  );
}

async function cacheEntryCount() {
  const raw = await fs.readFile(
    path.join(workRoot, '.claude', 'ukit', 'verify-context-cache.json'),
    'utf8',
  );
  return (JSON.parse(raw).entries ?? []).length;
}

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vc-c91-'));
  // A risky task on a project with a bare `test` script resolves to the
  // broad `yarn test` command — the autonomy-dependent policy fork
  // (confirm-then-broad vs auto-run-primary) this suite discriminates on.
  await fs.writeFile(
    path.join(workRoot, 'package.json'),
    JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { test: 'vitest' } }),
    'utf8',
  );
});

afterEach(async () => {
  await fs.rm(workRoot, { recursive: true, force: true });
});

describe('verify-context.mjs — autonomy flag (TASK-C91-017)', () => {
  it('space-form --autonomy free-run does not leak into intent: same cache key as --autonomy=free-run', async () => {
    const spaced = runVerify(['--autonomy', 'free-run']);
    const equals = runVerify(['--autonomy=free-run']);
    expect(spaced.status).toBe(0);
    expect(equals.status).toBe(0);
    expect(spaced.stdout).toContain('policy: auto-run-primary');
    expect(equals.stdout).toContain('policy: auto-run-primary');
    // Both forms must resolve to one identical request — the value never
    // leaks into the positional intent that feeds the cache key.
    expect(await cacheEntryCount()).toBe(1);
  });

  it('autonomy participates in the cache key: conservative after free-run re-derives the policy', async () => {
    const free = runVerify(['--autonomy', 'free-run']);
    const conservative = runVerify(['--autonomy', 'conservative']);
    expect(free.status).toBe(0);
    expect(conservative.status).toBe(0);
    expect(free.stdout).toContain('confirmBroad: no');
    expect(conservative.stdout).toContain('policy: confirm-then-broad');
    expect(conservative.stdout).toContain('confirmBroad: yes');
    expect(await cacheEntryCount()).toBe(2);
  });

  it('a next-flag token is never swallowed as --autonomy\'s value', async () => {
    // Bare `--autonomy` followed by another flag must not treat that flag as
    // its value — the later `--autonomy=free-run` equals-form (which
    // readFlagValue also recognizes) is the one that must win.
    const flagged = runVerify(['--autonomy', '--autonomy=free-run']);
    const equalsOnly = runVerify(['--autonomy=free-run']);
    expect(flagged.status).toBe(0);
    expect(equalsOnly.status).toBe(0);
    // Compare plan output ignoring the one-time index-refresh notice line.
    const planLines = (out) => out.stdout.split('\n').filter((l) => !l.startsWith('[ukit:verify] stale'));
    expect(planLines(flagged)).toEqual(planLines(equalsOnly));
    expect(await cacheEntryCount()).toBe(1);
  });
});
