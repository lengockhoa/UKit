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

function sweep(args) {
  return spawnSync('node', [SWEEP, ...args], { encoding: 'utf8', timeout: 30000 });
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
