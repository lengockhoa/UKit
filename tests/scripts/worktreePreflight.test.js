import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Micro-fix #2 — a fresh `git worktree` has none of the gitignored generated runtime
// (.claude/, .ukit/, CLAUDE.md …), so ~50 mirror/runtime tests fail for environment
// reasons only. `scripts/dev/worktree-preflight.mjs` bootstraps it via the existing
// `ukit install`, idempotently, and refuses to touch a non-worktree checkout.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const preflight = path.join(repoRoot, 'scripts/dev/worktree-preflight.mjs');
const git = (args, cwd = repoRoot) => spawnSync('git', args, { cwd, encoding: 'utf8' });
const run = (root, extra = []) =>
  spawnSync(process.execPath, [preflight, '--root', root, '--json', ...extra], { encoding: 'utf8', timeout: 90_000 });

let sandbox;
let wt;

beforeAll(() => {
  sandbox = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-wt-preflight-'));
  wt = path.join(sandbox, 'wt');
  const added = git(['worktree', 'add', '--detach', wt, 'HEAD']);
  if (added.status !== 0) throw new Error(`git worktree add failed: ${added.stderr}`);
  // Dependencies are not part of this contract — link the repo's so `bin/ukit` can load.
  fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(wt, 'node_modules'));
});

afterAll(() => {
  git(['worktree', 'remove', '--force', wt]);
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('worktree-preflight', () => {
  it('a clean worktree is missing the generated runtime (precondition)', () => {
    expect(fs.existsSync(path.join(wt, '.claude/settings.json'))).toBe(false);
    expect(fs.existsSync(path.join(wt, 'CLAUDE.md'))).toBe(false);
  });

  it('--check reports missing prerequisites and exits 1 without writing', () => {
    const res = run(wt, ['--check']);
    expect(res.status).toBe(1);
    const out = JSON.parse(res.stdout);
    expect(out.ok).toBe(false);
    expect(out.missing).toContain('.claude/settings.json');
    expect(fs.existsSync(path.join(wt, '.claude/settings.json'))).toBe(false);
  });

  it('bootstraps the worktree, writes only ignored files, and never touches HOME', () => {
    const before = git(['status', '--porcelain'], wt).stdout;
    const res = run(wt);
    expect(res.status, res.stderr).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out).toMatchObject({ ok: true, bootstrapped: true, missing: [] });
    for (const rel of ['.claude/settings.json', '.claude/ukit/runtime/execution-ledger.mjs', '.ukit/storage/config.json', 'CLAUDE.md']) {
      expect(fs.existsSync(path.join(wt, rel)), rel).toBe(true);
    }
    // Only gitignored paths were written: tracked/untracked-visible status is unchanged.
    expect(git(['status', '--porcelain'], wt).stdout).toBe(before);
    // install's user-level writes were redirected inside the worktree, not the real HOME.
    expect(out.home.startsWith(wt)).toBe(true);
  });

  it('is idempotent: a second run is a no-op', () => {
    const marker = path.join(wt, '.claude/settings.json');
    const mtime = fs.statSync(marker).mtimeMs;
    const res = run(wt);
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout)).toMatchObject({ ok: true, bootstrapped: false, missing: [] });
    expect(fs.statSync(marker).mtimeMs).toBe(mtime);
  });

  it('refuses to bootstrap the primary checkout (its .claude/ is the maintainer runtime)', () => {
    const res = run(primaryCheckout());
    expect(res.status).toBe(2);
    expect(JSON.parse(res.stdout).error).toMatch(/linked worktree/i);
  });
});

function primaryCheckout() {
  // First entry of `git worktree list` is always the primary checkout.
  const first = git(['worktree', 'list', '--porcelain']).stdout.split('\n')[0].replace(/^worktree /, '');
  return first;
}
