#!/usr/bin/env node
/**
 * worktree-sweep.test.mjs — TASK-C88-007 / cycle88 (SPEC FR-007 · PB-U22)
 *
 * Behavioral runs of the safety-gated sweep script against a fixture repo:
 * enumerate via `git worktree list --porcelain` → classify → per-entry gate →
 * remove only classified-safe entries. Dry-run is the default and must be
 * read-only; `--apply` removes only `safe` verdicts.
 *
 * Plain node:test script — vitest.config.js excludes tests/handoff/**, so run via:
 *   node --test tests/handoff/cycle88/worktree-sweep.test.mjs
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SWEEP = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'worktree-sweep.mjs');

let tmp;
let repo;
let wtMerged;
let wtDirty;
let wtActive;

function git(dir, args) {
  const res = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 15000 });
  assert.equal(res.error, undefined, `git ${args.join(' ')} spawn failed: ${res.error}`);
  assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
  return res.stdout;
}

function sweep(args, cwd, env) {
  // process.execPath (absolute) keeps node resolvable when the test injects a
  // PATH without it; env replaces the child environment wholesale.
  return spawnSync(process.execPath, [SWEEP, ...args], {
    encoding: 'utf8',
    timeout: 30000,
    ...(cwd ? { cwd } : {}),
    ...(env ? { env } : {}),
  });
}

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-sweep-'));
  repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.email', 'test@example.invalid']);
  git(repo, ['config', 'user.name', 'Sweep Test']);
  fs.writeFileSync(path.join(repo, 'seed.txt'), 'seed\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-m', 'seed']);

  // (a) clean worktree on a branch fully merged into main → safe.
  wtMerged = path.join(tmp, 'wt-merged');
  git(repo, ['worktree', 'add', wtMerged, '-b', 'wt-merged']);

  // (b) worktree with uncommitted work → skip-dirty.
  wtDirty = path.join(tmp, 'wt-dirty');
  git(repo, ['worktree', 'add', wtDirty, '-b', 'wt-dirty']);
  fs.writeFileSync(path.join(wtDirty, 'scratch.txt'), 'uncommitted\n');

  // (c) worktree carrying an active handoff cursor (RUN.md phase not
  // done/blocked), committed so the tree itself is clean → skip-active.
  wtActive = path.join(tmp, 'wt-active');
  git(repo, ['worktree', 'add', wtActive, '-b', 'wt-active']);
  fs.mkdirSync(path.join(wtActive, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(
    path.join(wtActive, 'docs', 'AI_HANDOFF', 'RUN.md'),
    'Command: handoff-fullstack\nPhase: implement\nNext: keep going\n',
  );
  git(wtActive, ['add', '-A']);
  git(wtActive, ['commit', '-m', 'cursor']);
});

after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('case 2 — dry-run classifies safe/skip-dirty/skip-active and removes nothing', () => {
  const res = sweep(['--root', repo]);
  assert.equal(res.status, 0, `dry-run failed: ${res.stderr}`);
  const out = res.stdout;
  assert.match(out, /wt-merged.*\bsafe\b/, `missing safe verdict:\n${out}`);
  assert.match(out, /wt-dirty.*skip-dirty/, `missing skip-dirty verdict:\n${out}`);
  assert.match(out, /wt-active.*skip-active/, `missing skip-active verdict:\n${out}`);
  assert.match(out, /dry-?run|no removal|--apply/i, `no dry-run marker:\n${out}`);
  // Read-only proof: every candidate directory is still on disk.
  for (const wt of [wtMerged, wtDirty, wtActive]) {
    assert.ok(fs.existsSync(wt), `${wt} was removed by a dry run`);
  }
});

test('case 3 — --apply removes only safe entries, skips stay on disk', () => {
  const res = sweep(['--root', repo, '--apply']);
  assert.equal(res.status, 0, `--apply failed: ${res.stderr}`);
  const out = res.stdout;
  // Safe entry: removed via git worktree remove, verdict printed.
  assert.match(out, /wt-merged.*\bsafe\b/, `missing safe verdict:\n${out}`);
  assert.ok(!fs.existsSync(wtMerged), 'safe worktree was not removed');
  // Skipped entries: named, untouched on disk.
  assert.match(out, /wt-dirty.*skip-dirty/, `missing skip-dirty verdict:\n${out}`);
  assert.match(out, /wt-active.*skip-active/, `missing skip-active verdict:\n${out}`);
  assert.ok(fs.existsSync(wtDirty), 'dirty worktree must be untouched');
  assert.ok(fs.existsSync(path.join(wtDirty, 'scratch.txt')), 'uncommitted work was lost');
  assert.ok(fs.existsSync(wtActive), 'active-run worktree must be untouched');
});

test('case 6 — stale worktree (dir deleted out-of-band) is pruned, not remove-failed', () => {
  // W3-01: a linked worktree whose directory was deleted out-of-band is
  // `prunable`. `git worktree remove` on a missing tree exits non-zero
  // ("fatal: '<path>' does not exist"), so the sweep must use
  // `git worktree prune` to drop the admin entry.
  const wtStale = path.join(tmp, 'wt-stale');
  git(repo, ['worktree', 'add', wtStale, '-b', 'wt-stale']);
  fs.rmSync(wtStale, { recursive: true, force: true });

  const res = sweep(['--root', repo, '--apply']);
  assert.equal(res.status, 0, `--apply failed: ${res.stderr}`);
  assert.match(res.stdout, /wt-stale.*\bsafe\b/, `stale worktree must classify safe:\n${res.stdout}`);
  assert.match(res.stdout, /wt-stale.*removed/, `stale worktree must be pruned, not remove-failed:\n${res.stdout}`);
  const listed = git(repo, ['worktree', 'list', '--porcelain']);
  assert.ok(!listed.includes('wt-stale'), `admin entry still registered after sweep:\n${listed}`);
});

test('case 7 — sweep invoked from inside a linked worktree never selects its own cwd worktree', () => {
  // W3-06: the positional `worktrees.shift()` only protected the FIRST
  // porcelain record (the main worktree). When the sweep runs from inside a
  // linked worktree, that worktree must be excluded by resolved-path identity
  // (it contains process.cwd()), not by list position.
  const wtSelf = path.join(tmp, 'wt-self');
  git(repo, ['worktree', 'add', wtSelf, '-b', 'wt-self']);
  try {
    const res = sweep(['--apply'], wtSelf); // no --root: root = cwd inside the worktree
    assert.equal(res.status, 0, `sweep from linked worktree failed: ${res.stderr}`);
    assert.ok(
      !/wt-self.*\bsafe\b/.test(res.stdout),
      `own cwd worktree must never be a removal candidate:\n${res.stdout}`,
    );
    assert.ok(fs.existsSync(wtSelf), 'sweep deleted the worktree it was running in');
  } finally {
    spawnSync('git', ['-C', repo, 'worktree', 'remove', '--force', wtSelf], { encoding: 'utf8', timeout: 15000 });
    spawnSync('git', ['-C', repo, 'worktree', 'prune'], { encoding: 'utf8', timeout: 15000 });
  }
});

test('case 4 — empty: a repo with no extra worktrees reports, never errors', () => {
  const repo2 = path.join(tmp, 'empty-repo');
  fs.mkdirSync(repo2, { recursive: true });
  git(repo2, ['init', '-b', 'main']);
  git(repo2, ['config', 'user.email', 'test@example.invalid']);
  git(repo2, ['config', 'user.name', 'Sweep Test']);
  fs.writeFileSync(path.join(repo2, 'seed.txt'), 'seed\n');
  git(repo2, ['add', '-A']);
  git(repo2, ['commit', '-m', 'seed']);

  const res = sweep(['--root', repo2]);
  assert.equal(res.status, 0, `empty-repo run failed: ${res.stderr}`);
  assert.match(res.stdout, /no removable|nothing|no (extra )?worktrees|no candidates/i);
});

test('case 5 — invocation errors exit non-zero with a named error, no mutations', () => {
  const badFlag = sweep(['--bogus', '--root', repo]);
  assert.notEqual(badFlag.status, 0, 'unknown flag must exit non-zero');
  assert.match(`${badFlag.stderr}${badFlag.stdout}`, /bogus|unknown|usage/i);

  const notRepo = path.join(tmp, 'not-a-repo');
  fs.mkdirSync(notRepo, { recursive: true });
  const outside = sweep(['--root', notRepo]);
  assert.notEqual(outside.status, 0, 'non-repo root must exit non-zero');
  assert.match(`${outside.stderr}${outside.stdout}`, /not a git|repository|repo/i);
  assert.ok(fs.existsSync(wtDirty), 'invocation error must not mutate worktrees');
});

// --- C92-D-02: one stalled per-worktree git call degrades that entry only ----

// A PATH shim that stalls `git -C <stallPath> status` (sleeps past
// UKIT_SWEEP_GIT_TIMEOUT_MS) and delegates every other git invocation to the
// real binary — simulating a single worktree on a wedged volume.
function makeGitShim(dir, stallPath) {
  const shimDir = path.join(dir, 'shim-bin');
  fs.mkdirSync(shimDir, { recursive: true });
  const realGit = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
  const stall = fs.realpathSync(stallPath); // porcelain lists resolved paths
  const shim = `#!/bin/sh
if [ "$2" = ${JSON.stringify(stall)} ] && [ "$3" = "status" ]; then
  sleep 5
fi
exec ${JSON.stringify(realGit)} "$@"
`;
  const shimPath = path.join(shimDir, 'git');
  fs.writeFileSync(shimPath, shim, { mode: 0o755 });
  return shimDir;
}

function sweepShimmed(args, shimDir) {
  return sweep(args, null, {
    ...process.env,
    PATH: `${shimDir}:${process.env.PATH}`,
    UKIT_SWEEP_GIT_TIMEOUT_MS: '1000',
  });
}

test('C92-D-02 — a timing-out git status degrades that entry only; sweep still exits 0', () => {
  const repoX = path.join(tmp, 'c92-repo');
  fs.mkdirSync(repoX, { recursive: true });
  git(repoX, ['init', '-b', 'main']);
  git(repoX, ['config', 'user.email', 'test@example.invalid']);
  git(repoX, ['config', 'user.name', 'Sweep Test']);
  fs.writeFileSync(path.join(repoX, 'seed.txt'), 'seed\n');
  git(repoX, ['add', '-A']);
  git(repoX, ['commit', '-m', 'seed']);
  const stalled = path.join(tmp, 'c92-aa-stalled');
  const healthy = path.join(tmp, 'c92-zz-healthy');
  git(repoX, ['worktree', 'add', stalled, '-b', 'c92-aa-stalled']);
  git(repoX, ['worktree', 'add', healthy, '-b', 'c92-zz-healthy']);

  const res = sweepShimmed(['--root', repoX], makeGitShim(tmp, stalled));
  assert.equal(res.status, 0, `one stalled worktree must not abort the sweep:\n${res.stderr}`);
  // Stalled first in porcelain order — the healthy entry behind it must still
  // be classified (proves the failure did not truncate the list).
  assert.match(res.stdout, /c92-aa-stalled.*verdict=skip-dirty/, `stalled entry must degrade, not abort:\n${res.stdout}`);
  assert.match(res.stdout, /c92-aa-stalled.*reason=/, `degraded entry must carry a reason:\n${res.stdout}`);
  assert.match(res.stdout, /c92-zz-healthy.*verdict=safe/, `healthy entry must still classify:\n${res.stdout}`);
});

test('C92-D-02 — --apply never removes a worktree whose state was unreadable', () => {
  const repoY = path.join(tmp, 'c92-repo-apply');
  fs.mkdirSync(repoY, { recursive: true });
  git(repoY, ['init', '-b', 'main']);
  git(repoY, ['config', 'user.email', 'test@example.invalid']);
  git(repoY, ['config', 'user.name', 'Sweep Test']);
  fs.writeFileSync(path.join(repoY, 'seed.txt'), 'seed\n');
  git(repoY, ['add', '-A']);
  git(repoY, ['commit', '-m', 'seed']);
  const stalled = path.join(tmp, 'c92-apply-stalled');
  const healthy = path.join(tmp, 'c92-apply-healthy');
  git(repoY, ['worktree', 'add', stalled, '-b', 'c92-apply-stalled']);
  git(repoY, ['worktree', 'add', healthy, '-b', 'c92-apply-healthy']);

  const res = sweepShimmed(['--root', repoY, '--apply'], makeGitShim(tmp, stalled));
  assert.equal(res.status, 0, `apply with a stalled entry failed:\n${res.stderr}`);
  assert.match(res.stdout, /c92-apply-healthy.*verdict=safe.*removed/, `healthy entry must be removed:\n${res.stdout}`);
  assert.ok(!fs.existsSync(healthy), 'healthy safe worktree was not removed');
  assert.match(res.stdout, /c92-apply-stalled.*verdict=skip/, `stalled entry must never classify safe:\n${res.stdout}`);
  assert.ok(fs.existsSync(stalled), 'worktree with unreadable state must stay on disk');
});

test('C92-D-02 — failure position does not change the outcome (stalled last)', () => {
  const repoZ = path.join(tmp, 'c92-repo-order');
  fs.mkdirSync(repoZ, { recursive: true });
  git(repoZ, ['init', '-b', 'main']);
  git(repoZ, ['config', 'user.email', 'test@example.invalid']);
  git(repoZ, ['config', 'user.name', 'Sweep Test']);
  fs.writeFileSync(path.join(repoZ, 'seed.txt'), 'seed\n');
  git(repoZ, ['add', '-A']);
  git(repoZ, ['commit', '-m', 'seed']);
  // Porcelain lists linked worktrees sorted by path — a zz- stalled entry is
  // classified AFTER the healthy one, the mirror image of the case above.
  const healthy = path.join(tmp, 'c92-ord-aa-healthy');
  const stalled = path.join(tmp, 'c92-ord-zz-stalled');
  git(repoZ, ['worktree', 'add', healthy, '-b', 'c92-ord-aa-healthy']);
  git(repoZ, ['worktree', 'add', stalled, '-b', 'c92-ord-zz-stalled']);

  const res = sweepShimmed(['--root', repoZ], makeGitShim(tmp, stalled));
  assert.equal(res.status, 0, `stalled-last run must exit 0:\n${res.stderr}`);
  assert.match(res.stdout, /c92-ord-aa-healthy.*verdict=safe/, `healthy entry must classify:\n${res.stdout}`);
  assert.match(res.stdout, /c92-ord-zz-stalled.*verdict=skip-dirty/, `stalled entry must degrade:\n${res.stdout}`);
});

test('C92-D-02 — git missing entirely is still a fatal invocation error', () => {
  // A genuine invocation error (git cannot be spawned at all) must keep the
  // non-zero contract — it must not be silently degraded into "all dirty".
  const res = sweep(['--root', repo], null, { ...process.env, PATH: '/nonexistent' });
  assert.notEqual(res.status, 0, 'missing git must exit non-zero');
  assert.match(`${res.stderr}${res.stdout}`, /git .*failed to run|ENOENT|spawn/i);
});
