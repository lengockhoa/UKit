#!/usr/bin/env node
/**
 * worktree-sweep.mjs — safety-gated worktree cleanup (C88 TASK-C88-007,
 * CENSUS PB-U22, SPEC FR-007).
 *
 * Enumerate → classify → gate → remove only classified-safe entries. Dry-run
 * is the default and mutates nothing; `--apply` runs `git worktree remove`
 * exclusively on entries classified `safe` — stale entries (`prunable` /
 * missing dir) go through `git worktree prune` instead, since `remove` has
 * no tree to detach (older git exits 128 there). The worktree containing this
 * process's cwd/--root is excluded by resolved-path identity, never by
 * porcelain record position. Never a blanket sweep — every skipped entry
 * keeps a named verdict.
 *
 * Classification (in priority order, first match wins):
 *   safe   — prunable/stale worktree (missing dir or unborn branch) that is
 *            clean, OR branch fully merged into the default branch with zero
 *            commits ahead, no uncommitted work, no active run
 *   skip-locked        — porcelain `locked` flag (a human locked it)
 *   skip-detached-head — detached HEAD (nothing merges into anything)
 *   skip-dirty         — `git -C <wt> status --porcelain` non-empty or
 *                        unreadable (unknown state is never removable);
 *                        `reason=` on the verdict line names which case it was
 *   skip-active        — resumable-run records present (.ukit/storage/runs/)
 *                        OR docs/AI_HANDOFF/RUN.md phase not done/blocked,
 *                        OR the branch has commits not merged into default
 *
 * CLI: node worktree-sweep.mjs [--apply] [--root <dir>]
 * exit 0 on a successful report/apply (even when nothing is removable);
 * non-zero only on invocation or repo-level errors (bad flag, not-a-repo,
 * a git spawn failure/timeout on a root call such as `worktree list`).
 * A failed or timed-out per-worktree call is NOT an invocation error —
 * it degrades that entry to skip-dirty with a `reason=` on its verdict
 * line and the sweep continues (C92-D-02). A failed `worktree remove`
 * is reported per-entry, not fatal.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { realPath } from './lib/kit.mjs';

// Same discipline as provision-worktree.mjs (BUG-C21-08): every git call
// carries a bounded timeout — a wedged git must never block forever.
const GIT_CALL_TIMEOUT_MS = (() => {
  const raw = Number(process.env.UKIT_SWEEP_GIT_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 15000;
})();

function fail(msg) {
  process.stderr.write(`worktree-sweep: ${msg}\n`);
  process.exit(1);
}

// `degrade` marks a per-worktree call whose spawn error or timeout must not
// abort the sweep: the caller gets the errored result back and degrades that
// entry (C92-D-02 — one worktree on a wedged volume is not an invocation
// error). Calls without it are repo-level and stay fatal on spawn errors.
function git(root, args, { degrade = false } = {}) {
  const res = spawnSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    timeout: GIT_CALL_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  if (res.error && !degrade) {
    fail(`git ${args[0]} failed to run: ${res.error.message ?? res.error}`);
  }
  return res;
}

// --- args ------------------------------------------------------------------
const args = process.argv.slice(2);
let apply = false;
let root = null;
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '--apply') apply = true;
  else if (a === '--root') { root = args[++i]; if (root === undefined) fail('missing value for --root'); }
  else fail(`unknown flag: ${a}`);
}
root = path.resolve(root ?? process.cwd());

// --- enumerate --------------------------------------------------------------
const inside = git(root, ['rev-parse', '--is-inside-work-tree']);
if (inside.status !== 0 || !/^true\b/.test(inside.stdout.trim())) {
  fail(`not a git repository: ${root}`);
}

const list = git(root, ['worktree', 'list', '--porcelain']);
if (list.status !== 0) fail(`git worktree list failed: ${list.stderr.trim()}`);

// Parse porcelain records: `worktree <path>` starts a block; `HEAD`, `branch`,
// `locked`, `prunable`, `detached`, `bare` follow.
const worktrees = [];
let cur = null;
for (const line of list.stdout.split('\n')) {
  if (line.startsWith('worktree ')) {
    if (cur) worktrees.push(cur);
    cur = { path: line.slice('worktree '.length), branch: null, detached: false, locked: false, prunable: false, bare: false };
  } else if (cur) {
    if (line.startsWith('branch ')) cur.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '');
    else if (line === 'detached') cur.detached = true;
    else if (line.startsWith('locked')) cur.locked = true;
    else if (line.startsWith('prunable')) cur.prunable = true;
    else if (line === 'bare') cur.bare = true;
  }
}
if (cur) worktrees.push(cur);

// Removal candidates are excluded by resolved-path identity, never by list
// position (W3-06): the old positional `worktrees.shift()` only protected the
// FIRST porcelain record. Invoked from inside a linked worktree (or with a
// --root pointing at one), the caller's own worktree stayed in the removal
// set and `git worktree remove` happily deleted the process's cwd.
// The main worktree is record 0 — kept for the default-branch fallback but
// also excluded below by path identity.
const main = worktrees[0] ?? null;
const mainPath = main ? realPath(main.path) : null;
// A worktree is "self" when its root contains this process's cwd or the
// resolved --root (usually the same path). Containment, not equality — the
// sweep may be invoked from any subdirectory of the worktree.
const selfRoots = [root, process.cwd()].map((p) => realPath(p) + path.sep);
const isSelfWorktree = (wtPath) => {
  const wt = realPath(wtPath) + path.sep;
  return selfRoots.some((self) => self.startsWith(wt));
};
const candidates = worktrees.filter(
  (wt) => realPath(wt.path) !== mainPath && !isSelfWorktree(wt.path),
);

// Default branch: prefer remote HEAD, then local main/master, then the main
// worktree's own checked-out branch.
function resolveDefaultBranch() {
  const symref = git(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (symref.status === 0 && symref.stdout.trim()) {
    return symref.stdout.trim().replace(/^origin\//, '');
  }
  for (const name of ['main', 'master']) {
    if (git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]).status === 0) return name;
  }
  return main && main.branch ? main.branch : null;
}
const defaultBranch = resolveDefaultBranch();
const mergedSet = new Set();
if (defaultBranch) {
  const merged = git(root, ['branch', '--merged', defaultBranch, '--format=%(refname)']);
  if (merged.status === 0) {
    // Full refnames: `%(refname:short)` prints `heads/<b>` when a tag shares the branch's name.
    for (const b of merged.stdout.split('\n').map((s) => s.trim()).filter(Boolean)) mergedSet.add(b.replace(/^refs\/heads\//, ''));
  }
}

// --- classify ---------------------------------------------------------------
// Readability check, not just dirtiness: returns the reason to print whenever
// the status is non-clean — actual uncommitted work, a non-zero exit, or a
// spawn error/timeout on that worktree (degraded, never fatal: C92-D-02).
// Unknown state is never removable.
function dirtyState(wtPath) {
  // status.showUntrackedFiles=no would hide untracked work, and `git worktree remove` obeys it too.
  const res = git(wtPath, ['status', '--porcelain', '--untracked-files=normal'], { degrade: true });
  if (res.error) return { dirty: true, reason: `status check failed: ${res.error.message ?? res.error}` };
  if (res.status !== 0) {
    const detail = (res.stderr || '').split('\n')[0].trim();
    return { dirty: true, reason: `status check failed (exit ${res.status})${detail ? `: ${detail}` : ''}` };
  }
  if (res.stdout.trim().length > 0) return { dirty: true, reason: 'uncommitted changes' };
  return { dirty: false };
}

function hasActiveRun(wtPath) {
  // A suspended/in-flight resumable record (any .ukit/storage/runs/*.json)
  // marks the worktree as carrying an active run.
  try {
    const runsDir = path.join(wtPath, '.ukit', 'storage', 'runs');
    if (fs.statSync(runsDir).isDirectory()
      && fs.readdirSync(runsDir).some((f) => f.endsWith('.json'))) {
      return true;
    }
  } catch { /* absent */ }
  // An AI_HANDOFF cursor whose phase is not done/blocked marks an in-flight
  // handoff run in that worktree.
  try {
    const raw = fs.readFileSync(path.join(wtPath, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    const m = raw.match(/^Phase:\s*(\S+)/m);
    if (m && m[1] !== 'done' && m[1] !== 'blocked') return true;
  } catch { /* no cursor */ }
  return false;
}

function classify(wt) {
  const verdict = (v, reason) => ({ verdict: v, reason });
  if (wt.locked) return verdict('skip-locked');
  if (wt.prunable || !fs.existsSync(wt.path)) {
    // Stale: the checkout directory is already gone — clean by definition.
    return verdict('safe');
  }
  if (wt.detached || !wt.branch) return verdict('skip-detached-head');
  const status = dirtyState(wt.path);
  if (status.dirty) return verdict('skip-dirty', status.reason);
  if (hasActiveRun(wt.path)) return verdict('skip-active');
  const branchExists = git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${wt.branch}`]).status === 0;
  if (!branchExists) return verdict('safe'); // stale: branch gone/unborn, and clean
  if (mergedSet.has(wt.branch)) {
    // `git branch --merged` lists tip-merged branches; zero commits ahead is
    // implied — a merged tip IS zero-ahead. Double-check cheaply.
    const ahead = git(root, ['rev-list', '--count', `refs/heads/${defaultBranch}..refs/heads/${wt.branch}`]);
    if (ahead.status === 0 && Number(ahead.stdout.trim()) === 0) return verdict('safe');
  }
  return verdict('skip-active'); // branch carries unmerged work — a run may resume it
}

// --- report + apply ---------------------------------------------------------
const results = candidates.map((wt) => ({ ...wt, ...classify(wt) }));

const mode = apply ? 'apply' : 'dry-run';
console.log(`worktree-sweep (${mode}) — root: ${root}`);
console.log(`default branch: ${defaultBranch ?? '(unresolved)'}`);
if (results.length === 0) {
  console.log('no removable worktrees: nothing to do');
}
for (const r of results) {
  let line = `${r.path}  branch=${r.branch ?? '(none)'}  verdict=${r.verdict}`;
  if (r.reason) line += `  reason=${r.reason}`;
  if (apply && r.verdict === 'safe') {
    // W3-01: a stale entry (porcelain `prunable` or missing dir) has no tree
    // left for `git worktree remove`, which fails outright on older git
    // (exit 128, "fatal: '<path>' does not exist"). Drop the admin record via
    // `git worktree prune` instead; `--expire=now` bypasses the default
    // gc.worktreePruneExpire window. Prune skips locked worktrees — but a
    // locked entry never reaches 'safe' anyway.
    const stale = r.prunable || !fs.existsSync(r.path);
    const rm = stale
      ? spawnSync('git', ['-C', root, 'worktree', 'prune', '--expire=now'], {
          encoding: 'utf8',
          timeout: GIT_CALL_TIMEOUT_MS,
          killSignal: 'SIGKILL',
        })
      : spawnSync('git', ['-C', root, 'worktree', 'remove', r.path], {
          encoding: 'utf8',
          timeout: GIT_CALL_TIMEOUT_MS,
          killSignal: 'SIGKILL',
        });
    const stillRegistered = stale
      && git(root, ['worktree', 'list', '--porcelain']).stdout.includes(`worktree ${r.path}\n`);
    if (rm.status === 0 && !stillRegistered) line += '  removed';
    else line += `  remove-failed: ${(rm.stderr || rm.error?.message || '').trim() || 'unknown error'}`;
  }
  console.log(line);
}
if (!apply && results.some((r) => r.verdict === 'safe')) {
  console.log('dry-run: no removal performed — re-run with --apply to remove safe entries');
}
process.exit(0);
