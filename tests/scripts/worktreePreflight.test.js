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

const VISIBLE_STATUS = ['status', '--porcelain', '--untracked-files=all'];
// Paths newly visible in `git status` between two snapshots (sorted).
const visibleDelta = (before, after) => {
  const seen = new Set(before.split('\n').filter(Boolean));
  return after.split('\n').filter((l) => l && !seen.has(l)).map((l) => l.slice(3)).sort();
};
const SCAFFOLDS = ['docs/AI_HANDOFF/PLAN.md', 'docs/AI_HANDOFF/SPEC.md'];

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
  git(['worktree', 'remove', '--force', path.join(sandbox, 'wt-scaffolds')]);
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

  it('bootstraps the worktree, reports only missing handoff scaffolds as visible writes, and never touches HOME', () => {
    const before = git(VISIBLE_STATUS, wt).stdout;
    const res = run(wt);
    expect(res.status, res.stderr).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out).toMatchObject({ ok: true, bootstrapped: true, missing: [] });
    for (const rel of ['.claude/settings.json', '.claude/ukit/runtime/execution-ledger.mjs', '.ukit/storage/config.json', 'CLAUDE.md']) {
      expect(fs.existsSync(path.join(wt, rel)), rel).toBe(true);
    }
    // Only gitignored paths were written, except template-owned scaffolds that this checkout's HEAD
    // does not track (docs/AI_HANDOFF/PLAN.md, SPEC.md — `docs-ai-handoff`, mergeStrategy skip, are
    // created when missing; handoff-clear restores them to template, never deletes them). Every such
    // visible write must be reported truthfully by the preflight and be template-owned: nothing else.
    const newVisible = visibleDelta(before, git(VISIBLE_STATUS, wt).stdout);
    expect(out.visibleWrites.slice().sort()).toEqual(newVisible);
    const missingScaffolds = SCAFFOLDS.filter((rel) => git(['ls-files', '--error-unmatch', '--', rel], wt).status !== 0);
    expect(newVisible).toEqual(missingScaffolds.slice().sort());
    for (const rel of newVisible) {
      expect(fs.readFileSync(path.join(wt, rel), 'utf8')).toBe(
        fs.readFileSync(path.join(wt, 'template_project', rel), 'utf8'),
      );
    }
    if (newVisible.length > 0) expect(out.warnings.join('\n')).toMatch(/non-ignored file\(s\) missing from this checkout/);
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

  // Micro-fix #3 — root CLAUDE.md/AGENTS.md are gitignored *render outputs* (layout.yaml), but
  // `ukit install` overwrites them with the install flavour (no Release Policy section).
  it('leaves root CLAUDE.md/AGENTS.md render-clean (docs:render:check exits 0)', () => {
    const check = spawnSync(process.execPath, [path.join(wt, 'scripts/docs/render-instructions.mjs'), '--check'], { cwd: wt, encoding: 'utf8' });
    expect(check.stdout).toBe('');
    expect(check.status).toBe(0);
    expect(fs.readFileSync(path.join(wt, 'CLAUDE.md'), 'utf8')).toContain('## Release Policy');
  });

  it('repairs gitignored render drift left by a plain `ukit install`, and --check reports it', () => {
    fs.appendFileSync(path.join(wt, 'CLAUDE.md'), '\nlocal drift\n');
    const check = JSON.parse(run(wt, ['--check']).stdout);
    expect(check.ok).toBe(false);
    expect(check.missing).toContain('render:CLAUDE.md');
    const fixed = JSON.parse(run(wt).stdout);
    expect(fixed).toMatchObject({ ok: true, missing: [] });
    expect(fixed.rendered).toContain('CLAUDE.md');
    expect(fs.readFileSync(path.join(wt, 'CLAUDE.md'), 'utf8')).not.toContain('local drift');
  });

  it('never rewrites tracked render targets: tracked drift is reported, not overwritten', () => {
    const tracked = path.join(wt, 'template_project/CLAUDE.md');
    fs.appendFileSync(tracked, '\nhand edit\n');
    const res = run(wt);
    expect(res.status).toBe(1);
    expect(JSON.parse(res.stdout).error).toMatch(/tracked/i);
    expect(fs.readFileSync(tracked, 'utf8')).toContain('hand edit');
    git(['checkout', '--', 'template_project/CLAUDE.md'], wt);
  });

  it('warns (without failing) when node_modules is a symlink — realpath-sensitive hooks misjudge it', () => {
    expect(fs.lstatSync(path.join(wt, 'node_modules')).isSymbolicLink()).toBe(true);
    const out = JSON.parse(run(wt).stdout);
    expect(out.ok).toBe(true);
    expect(out.warnings.join('\n')).toMatch(/node_modules is a symlink/);
  });

  it('refuses to bootstrap the primary checkout (its .claude/ is the maintainer runtime)', () => {
    const res = run(primaryCheckout());
    expect(res.status).toBe(2);
    expect(JSON.parse(res.stdout).error).toMatch(/linked worktree/i);
  });
});

describe('worktree-preflight — tracked handoff scaffolds', () => {
  // Regression: the 3.4.47 cycle close removed PLAN.md/SPEC.md from HEAD, so the bootstrap's
  // "only ignored files" contract broke for a reason unrelated to the preflight. With the scaffolds
  // tracked the bootstrap must write nothing visible, and report nothing.
  it('bootstrap writes no visible file and reports no visibleWrites when the scaffolds are tracked', () => {
    const wt2 = path.join(sandbox, 'wt-scaffolds');
    expect(git(['worktree', 'add', '--detach', wt2, 'HEAD']).status).toBe(0);
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(wt2, 'node_modules'));
    for (const rel of SCAFFOLDS) {
      if (fs.existsSync(path.join(wt2, rel))) continue;
      fs.copyFileSync(path.join(repoRoot, 'template_project', rel), path.join(wt2, rel));
      expect(git(['add', '--', rel], wt2).status).toBe(0); // index of the throwaway worktree only
    }
    const before = git(VISIBLE_STATUS, wt2).stdout;
    const res = run(wt2);
    expect(res.status, res.stderr).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out).toMatchObject({ ok: true, bootstrapped: true, visibleWrites: [] });
    expect(git(VISIBLE_STATUS, wt2).stdout).toBe(before);
  });

  it('this checkout keeps the scaffolds the installer would otherwise create (handoff-clear restores, never deletes)', () => {
    for (const rel of SCAFFOLDS) expect(fs.existsSync(path.join(repoRoot, rel)), rel).toBe(true);
  });
});

function primaryCheckout() {
  // First entry of `git worktree list` is always the primary checkout.
  const first = git(['worktree', 'list', '--porcelain']).stdout.split('\n')[0].replace(/^worktree /, '');
  return first;
}
