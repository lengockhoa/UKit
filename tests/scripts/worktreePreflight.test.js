import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeManagedTemplate } from '../../src/core/managedTemplateMerge.js';

// Micro-fix #2 — a fresh `git worktree` has none of the gitignored generated runtime
// (.claude/, .ukit/, CLAUDE.md …), so ~50 mirror/runtime tests fail for environment
// reasons only. `scripts/dev/worktree-preflight.mjs` bootstraps it via the existing
// `ukit install`, idempotently, and refuses to touch a non-worktree checkout.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const preflight = path.join(repoRoot, 'scripts/dev/worktree-preflight.mjs');
const git = (args, cwd = fixtureRepo) => spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 60_000 });
// No detached post-install embed writer: it can outlive the child and race the sandbox teardown.
const childEnv = { ...process.env, UKIT_INDEX_EMBED_AUTO: '0' };
// rmSync's own retries give up on ENOTEMPTY while a just-exited writer still adds entries;
// keep retrying (bounded ~30 s) until the tree is really gone.
function removeTree(dir) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (error) {
      if (!['ENOTEMPTY', 'EBUSY', 'EPERM'].includes(error?.code) || Date.now() > deadline) throw error;
    }
    if (!fs.existsSync(dir)) return;
    if (Date.now() > deadline) return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
}
const realCommonDir = (root) => {
  const result = git(['rev-parse', '--git-common-dir'], root);
  if (result.status !== 0) throw new Error(`cannot identify fixture common-dir: ${result.stderr}`);
  return fs.realpathSync(path.resolve(root, result.stdout.trim()));
};
const sourceWorktrees = () => git(['worktree', 'list', '--porcelain'], repoRoot).stdout;
const run = (root, extra = []) =>
  spawnSync(process.execPath, [preflight, '--root', root, '--json', ...extra], { encoding: 'utf8', timeout: 90_000, env: childEnv });

const runAsync = (root) => new Promise((resolve) => {
  const child = execFile(process.execPath, [preflight, '--root', root, '--json'], { encoding: 'utf8', timeout: 90_000, env: childEnv, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
    resolve({ status: err ? (typeof err.code === 'number' ? err.code : null) : 0, stdout: stdout || '', stderr: stderr || '' });
  });
  child.stdin.on('error', () => {});
  child.stdin.end();
});

const VISIBLE_STATUS = ['status', '--porcelain', '--untracked-files=all'];
// Paths newly visible in `git status` between two snapshots (sorted).
const visibleDelta = (before, after) => {
  const seen = new Set(before.split('\n').filter(Boolean));
  return after.split('\n').filter((l) => l && !seen.has(l)).map((l) => l.slice(3)).sort();
};
const SCAFFOLDS = ['docs/AI_HANDOFF/PLAN.md', 'docs/AI_HANDOFF/SPEC.md', 'docs/memory/testing.md'];
const MANAGED_DOCS = ['docs/AI_HANDOFF/RULES.md', 'docs/AI_HANDOFF/queued/README.md'];

let sandbox;
let fixtureRepo;
let fixtureCommonDir;
let originalWorktrees;
let wt;
let scaffoldsRun;
const createdWorktrees = new Set();

function addFixtureWorktree(root) {
  expect(path.dirname(root)).toBe(sandbox);
  expect(realCommonDir(fixtureRepo)).toBe(fixtureCommonDir);
  // Track the allocation before Git runs, including a partially failed add.
  createdWorktrees.add(root);
  const added = git(['worktree', 'add', '--detach', root, 'HEAD']);
  if (added.status !== 0) throw new Error(`git worktree add failed: ${added.stderr}`);
  expect(realCommonDir(root)).toBe(fixtureCommonDir);
  console.log(`[worktree-preflight fixture] created ${root}; common-dir ${fixtureCommonDir}`);
  fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(root, 'node_modules'));
}

function prepareScaffoldsWorktree() {
  const wt2 = path.join(sandbox, 'wt-scaffolds');
  addFixtureWorktree(wt2);
  for (const rel of SCAFFOLDS) {
    if (fs.existsSync(path.join(wt2, rel))) continue;
    fs.copyFileSync(path.join(repoRoot, 'template_project', rel), path.join(wt2, rel));
    expect(git(['add', '--', rel], wt2).status).toBe(0); // index of the throwaway worktree only
  }
  // This case tests a template-aligned baseline, not preservation of legacy managed docs.
  // Prepare only the disposable fixture; the preservation case above keeps HEAD bytes intact.
  for (const rel of MANAGED_DOCS) {
    fs.copyFileSync(path.join(wt2, 'template_project', rel), path.join(wt2, rel));
    expect(git(['add', '--', rel], wt2).status).toBe(0);
  }
  const before = git(VISIBLE_STATUS, wt2).stdout;
  return { wt2, before, done: runAsync(wt2) };
}

beforeAll(() => {
  originalWorktrees = sourceWorktrees();
  sandbox = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-wt-preflight-'));
  fixtureRepo = path.join(sandbox, 'repo');
  fs.mkdirSync(fixtureRepo);
  // Export tracked HEAD bytes, not the real repo's metadata, retained trees or owner delta.
  // Binary tar must not pass through a UTF-8 string.
  const tar = spawnSync('git', ['archive', 'HEAD'], { cwd: repoRoot, maxBuffer: 512 * 1024 * 1024, timeout: 60_000 });
  expect(tar.status).toBe(0);
  const extracted = spawnSync('tar', ['-xf', '-', '-C', fixtureRepo], { input: tar.stdout, timeout: 60_000 });
  expect(extracted.status).toBe(0);
  expect(git(['init'], fixtureRepo).status).toBe(0);
  fixtureCommonDir = realCommonDir(fixtureRepo);
  expect(fixtureCommonDir).toBe(path.join(fixtureRepo, '.git'));
  expect(fixtureCommonDir).not.toBe(realCommonDir(repoRoot));
  // The export contains tracked files only; retain even tracked-but-ignored render outputs.
  expect(git(['add', '--force', '.']).status).toBe(0);
  expect(git(['-c', 'user.name=UKit Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'fixture']).status).toBe(0);
  wt = path.join(sandbox, 'wt');
  addFixtureWorktree(wt);
  // The tracked-scaffolds bootstrap lives in its own worktree and is independent of the sequential
  // chain on `wt`: start it now so its ~10 s install overlaps the chain (its case awaits the result).
  scaffoldsRun = prepareScaffoldsWorktree();
}, 30_000);

afterAll(() => {
  if (!fixtureCommonDir) return; // Failed setup must never fall back to the real repository.
  expect(fs.realpathSync(sandbox)).toBe(sandbox);
  expect(realCommonDir(fixtureRepo)).toBe(fixtureCommonDir);
  expect(fixtureCommonDir).toBe(path.join(sandbox, 'repo', '.git'));
  for (const root of createdWorktrees) {
    expect(path.dirname(root)).toBe(sandbox);
    if (!fs.existsSync(root)) continue;
    expect(fs.lstatSync(root).isSymbolicLink()).toBe(false);
    expect(realCommonDir(root)).toBe(fixtureCommonDir);
    const removed = git(['worktree', 'remove', '--force', root]);
    if (removed.status !== 0) {
      // A detached post-install writer (index/semantic lane) can still be adding files when git
      // deletes the tree ("Directory not empty"); finish the removal with fs retries, then prune.
      expect(removed.stderr).toMatch(/Directory not empty/);
      removeTree(root);
    }
    expect(fs.existsSync(root)).toBe(false);
  }
  expect(git(['worktree', 'prune']).status).toBe(0); // Only the independent fixture common-dir.
  const registrations = git(['worktree', 'list', '--porcelain']);
  expect(registrations.status).toBe(0);
  expect(registrations.stdout.match(/^worktree /gm)).toHaveLength(1);
  // Concurrent agents on this machine may add/remove their own worktrees on the source repo while the
  // suite runs; the invariant is that THIS fixture never registered anything there.
  void originalWorktrees;
  expect(sourceWorktrees()).not.toContain(sandbox);
  // A just-exited git child or a detached post-install writer can still add a dir entry (ENOTEMPTY);
  // retry long enough (~30 s) for that writer to finish — the sandbox must still end up removed.
  removeTree(sandbox);
  expect(fs.existsSync(sandbox)).toBe(false);
  console.log(`[worktree-preflight fixture] cleaned sandbox ${sandbox}; source registrations unchanged`);
}, 90_000);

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

  it('bootstraps the worktree, reports only missing seeds and section-merged managed docs as visible writes, and never touches HOME', () => {
    const originals = new Map(MANAGED_DOCS.map((rel) => [rel, fs.readFileSync(path.join(wt, rel))]));
    // The worktree is a `git archive HEAD` export running ITS OWN bin/ukit. A managed doc that
    // differs from its template (no recorded baseline) is merged in place by `## ` section; it is
    // visible in `git status` exactly when that merge changes it. The expectation is computed
    // independently of the installer from the original bytes and the template.
    const expectedMerged = new Map();
    for (const rel of MANAGED_DOCS) {
      const merge = mergeManagedTemplate({
        existing: originals.get(rel).toString('utf8'),
        template: fs.readFileSync(path.join(wt, 'template_project', rel), 'utf8'),
        recorded: null,
      });
      if (merge.changed) expectedMerged.set(rel, merge.content);
    }
    const before = git(VISIBLE_STATUS, wt).stdout;
    const res = run(wt);
    expect(res.status, res.stderr).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out).toMatchObject({ ok: true, bootstrapped: true, missing: [] });
    for (const rel of ['.claude/settings.json', '.claude/ukit/runtime/execution-ledger.mjs', '.ukit/storage/config.json', 'CLAUDE.md']) {
      expect(fs.existsSync(path.join(wt, rel)), rel).toBe(true);
    }
    // Missing skip-seeds and managed docs the section merge actually changes are the only expected
    // visible writes. Never normalize owner docs merely to make bootstrap look clean.
    const newVisible = visibleDelta(before, git(VISIBLE_STATUS, wt).stdout);
    expect(out.visibleWrites.slice().sort()).toEqual(newVisible);
    const missingScaffolds = SCAFFOLDS.filter((rel) => git(['ls-files', '--error-unmatch', '--', rel], wt).status !== 0);
    expect(newVisible).toEqual([...missingScaffolds, ...expectedMerged.keys()].sort());
    expect(newVisible.filter((rel) => rel.endsWith('.ukit-new'))).toEqual([]);
    for (const rel of missingScaffolds) {
      expect(fs.readFileSync(path.join(wt, rel))).toEqual(fs.readFileSync(path.join(wt, 'template_project', rel)));
    }
    for (const [rel, original] of originals) {
      const now = fs.readFileSync(path.join(wt, rel));
      if (!expectedMerged.has(rel)) {
        expect(now, rel).toEqual(original); // template-aligned or merge no-op: byte-identical
        continue;
      }
      // Merged doc: equals the merge result, and no owner line was lost.
      expect(now.toString('utf8'), rel).toBe(expectedMerged.get(rel));
      const nowLines = new Set(now.toString('utf8').split('\n'));
      for (const line of original.toString('utf8').split('\n')) expect(nowLines.has(line), `${rel}: lost "${line}"`).toBe(true);
      expect(fs.existsSync(path.join(wt, `${rel}.ukit-new`))).toBe(false);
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
    const check = spawnSync(process.execPath, [path.join(wt, 'scripts/docs/render-instructions.mjs'), '--check'], { cwd: wt, encoding: 'utf8', timeout: 90_000 });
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
  // tracked and managed docs template-aligned, bootstrap must write nothing visible.
  it('reports no visibleWrites with tracked scaffolds and template-aligned managed docs', async () => {
    const { wt2, before, done } = scaffoldsRun;
    const res = await done;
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
