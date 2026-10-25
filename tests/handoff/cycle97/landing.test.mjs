#!/usr/bin/env node
/**
 * landing.test.mjs — TASK-C97-009 / cycle97 (MODULE04-SPEC FR-M4-001/002/004, §7–§14)
 *
 * Behavioral node:test coverage for the NEW landing helper
 * `template_project/.claude/ukit/index/land-worktree.mjs`:
 *
 *   land-worktree.mjs --scope <json-path> --receipt <new-json-path>
 *
 * Every case builds a REAL disposable Git common repository with a linked
 * source worktree and a linked destination worktree, then asserts actual
 * bytes / trees / refs / index — never prose. The canonical repository is
 * never touched: all fixtures live under gitignored os.tmpdir().
 *
 * Plain node:test script — vitest.config.js excludes tests/handoff/**, so run via:
 *   node --test tests/handoff/cycle97/landing.test.mjs
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const LAND = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'land-worktree.mjs');
const MANIFEST = path.join(ROOT, 'manifests', 'platform.full.yaml');

let tmp;

// --- git / cli plumbing -----------------------------------------------------

function git(dir, args, env) {
  const res = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    timeout: 20000,
    ...(env ? { env: { ...process.env, ...env } } : {}),
  });
  assert.equal(res.error, undefined, `git ${args.join(' ')} spawn failed: ${res.error}`);
  assert.equal(res.status, 0, `git ${args.join(' ')} failed (${res.status}): ${res.stderr}`);
  return res.stdout;
}

function gitStatus(dir, args) {
  return spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 20000 });
}

function land(args) {
  return spawnSync(process.execPath, [LAND, ...args], {
    encoding: 'utf8',
    timeout: 30000,
  });
}

function landJson(args) {
  const res = land(args);
  let parsed = null;
  try { parsed = JSON.parse(res.stdout); } catch { /* refused/error may omit */ }
  return { res, json: parsed };
}

// --- snapshot / tree helpers ------------------------------------------------

function headOf(dir) {
  return git(dir, ['rev-parse', 'HEAD']).trim();
}

// Snapshot a worktree's FULL final content (committed + staged + unstaged +
// nonignored untracked) into a tree object, using an isolated temp index so the
// repository's real index is untouched. Mirrors the helper's own definition.
function worktreeTree(dir, scratch) {
  const idx = path.join(scratch, `idx-${Math.random().toString(36).slice(2)}`);
  const env = { GIT_INDEX_FILE: idx };
  git(dir, ['read-tree', 'HEAD'], env);
  git(dir, ['add', '-A'], env);
  return git(dir, ['write-tree'], env).trim();
}

function tmpIndexEnv(scratch) {
  return { GIT_INDEX_FILE: path.join(scratch, `lockidx-${Math.random().toString(36).slice(2)}`) };
}

// nameStatus returns the NUL-delimited `git diff --name-status -z --no-renames`
// rows (path bytes preserved exactly, including newline/space/backslash).
function nameStatus(fromDir, from, to, env) {
  const out = git(fromDir, ['diff', '--name-status', '-z', '--no-renames', from, to], env);
  const parts = out.split('\0');
  const rows = [];
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i] === '') { if (i + 1 < parts.length) { i += 1; } else { break; } }
    const status = parts[i];
    const p = parts[i + 1];
    if (status && p !== undefined) rows.push({ status, path: p });
    i += 1;
  }
  return rows;
}

function catBlob(dir, revPath) {
  return spawnSync('git', ['-C', dir, 'cat-file', 'blob', revPath], { encoding: 'buffer', timeout: 20000 });
}

// mode+object of `path` in `treeish` (null when absent) — the strongest
// single-value statement of byte-and-mode equality.
function treeEntry(dir, treeish, p) {
  const res = git(dir, ['ls-tree', '-z', treeish, '--', p]);
  const row = res.split('\0').find((x) => x.length > 0);
  if (!row) return null;
  const [meta] = row.split('\t');
  const [mode, , object] = meta.split(' ');
  return `${mode}:${object}`;
}

function writeScope(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
  return file;
}

// --- fixture builders -------------------------------------------------------

// A disposable common repo + linked source/destination worktrees, both created
// from BASE. Returns the resolved roots and full HEAD OIDs.
function makeFixture(tag) {
  const base = path.join(tmp, tag);
  const common = path.join(base, 'common');
  fs.mkdirSync(common, { recursive: true });
  git(common, ['init', '-q', '-b', 'main']);
  git(common, ['config', 'user.email', 'test@example.invalid']);
  git(common, ['config', 'user.name', 'Landing Test']);
  fs.writeFileSync(path.join(common, 'seed.txt'), 'seed\n');
  fs.mkdirSync(path.join(common, 'keep'), { recursive: true });
  fs.writeFileSync(path.join(common, 'keep', 'legacy.txt'), 'old\n');
  git(common, ['add', '-A']);
  git(common, ['commit', '-qm', 'seed']);

  const baseCommit = headOf(common);
  const src = path.join(base, 'src');
  const dst = path.join(base, 'dst');
  git(common, ['worktree', 'add', '-q', '-b', `handoff/${tag}`, src, baseCommit]);
  git(common, ['worktree', 'add', '-q', '-b', `dest/${tag}`, dst, baseCommit]);
  fs.mkdirSync(path.join(base, 'receipts'), { recursive: true });
  return { base, common, src, dst, baseCommit };
}

// Mutate the source worktree with the four executor states plus the delta
// shapes the spec calls out. Every path here is an approved target.
function seedExecutorDelta(src) {
  // committed milestone
  fs.writeFileSync(path.join(src, 'committed.txt'), 'committed milestone bytes\n');
  git(src, ['add', '-A']);
  git(src, ['commit', '-qm', 'milestone: committed']);

  // staged change
  fs.writeFileSync(path.join(src, 'staged.txt'), 'staged bytes\n');
  git(src, ['add', 'staged.txt']);

  // unstaged tracked modification
  fs.writeFileSync(path.join(src, 'seed.txt'), 'seed modified (unstaged)\n');

  // nonignored untracked
  fs.writeFileSync(path.join(src, 'untracked.txt'), 'untracked bytes\n');

  // deletion of a tracked file + rename origin (delete + add, --no-renames)
  fs.unlinkSync(path.join(src, 'keep', 'legacy.txt'));
  fs.mkdirSync(path.join(src, 'keep', 'renamed'), { recursive: true });
  fs.writeFileSync(path.join(src, 'keep', 'renamed', 'legacy-now.txt'), 'renamed bytes\n');

  // delimiter-sensitive names: space, newline, literal POSIX backslash
  fs.writeFileSync(path.join(src, 'has space.txt'), 'space bytes\n');
  fs.writeFileSync(path.join(src, 'has\nnewline.txt'), 'newline bytes\n');
  fs.writeFileSync(path.join(src, 'posix\\backslash.txt'), 'backslash bytes\n');

  return [
    'committed.txt',
    'staged.txt',
    'seed.txt',
    'untracked.txt',
    'keep/legacy.txt',
    'keep/renamed/legacy-now.txt',
    'has space.txt',
    'has\nnewline.txt',
    'posix\\backslash.txt',
  ];
}

function scopeFor(fx, targets, extra = {}) {
  return {
    schemaVersion: 1,
    taskId: 'TASK-C97-009',
    baseCommit: fx.baseCommit,
    sourceRoot: fs.realpathSync(fx.src),
    destinationRoot: fs.realpathSync(fx.dst),
    sourceHead: headOf(fx.src),
    destinationHead: headOf(fx.dst),
    targetPaths: targets,
    ...extra,
  };
}

// Capture every observable fingerprint the spec requires to be preserved.
function fingerprint(dir) {
  return {
    head: headOf(dir),
    index: git(dir, ['ls-files', '-s']),
    status: git(dir, ['status', '--porcelain', '-z']),
  };
}

// Every regular file's bytes under dir (relative path -> Buffer), used to prove
// a refusal left the destination byte-identical.
function treeBytes(dir) {
  const out = new Map();
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.name === '.git') continue;
      const child = path.join(rel, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isSymbolicLink()) out.set(child, `symlink:${fs.readlinkSync(path.join(dir, child))}`);
      else out.set(child, fs.readFileSync(path.join(dir, child)));
    }
  };
  walk('');
  return out;
}

function assertBytesEqual(a, b, msg) {
  const ka = [...a.keys()].sort();
  const kb = [...b.keys()].sort();
  assert.deepEqual(ka, kb, `${msg}: path sets differ`);
  for (const k of ka) {
    const va = a.get(k);
    const vb = b.get(k);
    if (Buffer.isBuffer(va) && Buffer.isBuffer(vb)) assert.ok(va.equals(vb), `${msg}: bytes differ at ${k}`);
    else assert.equal(va, vb, `${msg}: value differs at ${k}`);
  }
}

before(() => {
  // realpath so fixture roots are already symlink-resolved (macOS /var →
  // /private/var); keeps path equality assertions exact.
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-land-')));
});

after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ===========================================================================
// Case 0 — baseline RED: prove the shipped cp loop loses landing work
// ===========================================================================

// The shipped 3c sample, verbatim semantics (fullstack:472-481 / implement:184-193):
//   git -C "$WORKTREE" diff --name-only | while read f; do cp "$WORKTREE/$f" "$f"; done
//   git -C "$WORKTREE" ls-files --others --exclude-standard | while read f; do cp ...
// `git diff --name-only` compares working tree → index, so committed and staged
// work is invisible; `cp` cannot propagate a deletion; `read f` splits a newline
// path. This test proves that loss in a disposable REAL Git repository before any
// fix — one complete-landing root cause, asserted per symptom.
function baselineCpLand(src, dst) {
  const copy = (rel) => {
    try {
      const to = path.join(dst, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(src, rel), to);
    } catch { /* baseline cp silently skips a missing (deleted) source */ }
  };
  for (const f of git(src, ['diff', '--name-only']).split('\n')) if (f) copy(f);
  for (const f of git(src, ['ls-files', '--others', '--exclude-standard']).split('\n')) if (f) copy(f);
}

test('case 0 — baseline cp sample actually loses committed/staged/delete/rename and newline work', () => {
  const fx = makeFixture('c0');
  seedExecutorDelta(fx.src);
  baselineCpLand(fx.src, fx.dst);

  // LANDED by the baseline: an unstaged tracked modification and an untracked file.
  assert.equal(fs.readFileSync(path.join(fx.dst, 'seed.txt'), 'utf8'), 'seed modified (unstaged)\n');
  assert.equal(fs.readFileSync(path.join(fx.dst, 'untracked.txt'), 'utf8'), 'untracked bytes\n');

  // LOST by the baseline — the committed milestone and the staged change are
  // invisible to `git diff --name-only` (working tree vs index).
  assert.ok(!fs.existsSync(path.join(fx.dst, 'committed.txt')), 'baseline loses committed milestone work');
  assert.ok(!fs.existsSync(path.join(fx.dst, 'staged.txt')), 'baseline loses staged work');

  // LOST — a deletion cannot be propagated by copying a now-missing file.
  assert.ok(fs.existsSync(path.join(fx.dst, 'keep', 'legacy.txt')), 'baseline cannot delete the rename origin');

  // LOST/FALSE — the newline filename lands under truncated split names.
  assert.ok(!fs.existsSync(path.join(fx.dst, 'has\nnewline.txt')), 'baseline loses the newline filename');

  // The complete-landing delta the fixed helper must land instead:
  const fixedDelta = nameStatus(fx.src, fx.baseCommit, worktreeTree(fx.src, tmp), tmpIndexEnv(tmp)).map((r) => r.path);
  for (const p of ['committed.txt', 'staged.txt', 'keep/legacy.txt', 'keep/renamed/legacy-now.txt', 'has\nnewline.txt', 'posix\\backslash.txt']) {
    assert.ok(fixedDelta.includes(p), `the base-relative delta must include ${JSON.stringify(p)} — one root cause, all symptoms`);
  }
});

// ===========================================================================
// Case 1 — happy/regression: final content across executor states
// ===========================================================================

test('case 1 — all executor states land byte-exact; source HEAD/index unchanged', () => {
  const fx = makeFixture('c1');
  const targets = seedExecutorDelta(fx.src);
  const srcBefore = fingerprint(fx.src);
  const srcTree = worktreeTree(fx.src, tmp);

  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r1.json');

  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(res.status, 0, `expected exit 0: ${res.stderr}`);
  assert.equal(json.status, 'landed');
  assert.equal(json.taskId, 'TASK-C97-009');
  assert.equal(json.receiptPath, receipt);

  // Destination final tree == source snapshot tree (bytes exact).
  const dstTree = worktreeTree(fx.dst, tmp);
  assert.equal(dstTree, srcTree, 'destination final tree must equal the source snapshot tree');

  // Every changed path landed.
  assert.deepEqual([...json.changedPaths].sort(), [...targets].sort());

  // Source HEAD + index unchanged by landing.
  const srcAfter = fingerprint(fx.src);
  assert.equal(srcAfter.head, srcBefore.head);
  assert.equal(srcAfter.index, srcBefore.index);

  // Receipt on disk is a real, exclusive file with the spec fields.
  const receiptJson = JSON.parse(fs.readFileSync(receipt, 'utf8'));
  assert.equal(receiptJson.schemaVersion, 1);
  assert.equal(receiptJson.taskId, 'TASK-C97-009');
  assert.equal(receiptJson.baseCommit, fx.baseCommit);
  assert.equal(receiptJson.sourceSnapshotTree, srcTree);
  assert.equal(receiptJson.resultTree, srcTree);
  assert.equal(receiptJson.status, 'landed');
  assert.match(receiptJson.patchSha256, /^[0-9a-f]{64}$/);
  assert.match(receiptJson.scopeSha256, /^[0-9a-f]{64}$/);

  // Destination HEAD did not move (landing edits the working tree only — no
  // commit), and the landed delta is exactly the approved target set.
  assert.equal(headOf(fx.dst), fx.baseCommit);
  const landedDelta = nameStatus(fx.dst, fx.baseCommit, dstTree, tmpIndexEnv(tmp)).map((r) => r.path);
  assert.deepEqual([...landedDelta].sort(), [...targets].sort());
});

test('case 1 — verify final delta only after successful apply (receipt resultTree is exact)', () => {
  const fx = makeFixture('c1b');
  const targets = seedExecutorDelta(fx.src);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');

  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(json.status, 'landed');

  const receiptJson = JSON.parse(fs.readFileSync(receipt, 'utf8'));
  const dstTree = worktreeTree(fx.dst, tmp);
  assert.equal(receiptJson.resultTree, dstTree, 'receipt resultTree must be the verified destination tree');

  // The receipt's changedPaths match a fresh base→result delta exactly.
  const env = tmpIndexEnv(tmp);
  const fresh = nameStatus(fx.dst, fx.baseCommit, dstTree, env).map((r) => r.path);
  assert.deepEqual([...receiptJson.changedPaths].sort(), [...fresh].sort());
});

// ===========================================================================
// Case 2 — regression/boundary: deletes/renames and unusual filenames
// ===========================================================================

test('case 2 — deleted/old paths absent; renamed/new paths exact incl space/newline/backslash', () => {
  const fx = makeFixture('c2');
  const targets = seedExecutorDelta(fx.src);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');

  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(res.status, 0, res.stderr);

  // Rename origin + deletion: the old fatal path is gone at the destination.
  assert.ok(!fs.existsSync(path.join(fx.dst, 'keep', 'legacy.txt')), 'deleted/rename-origin path must be absent');
  // Rename destination present with exact bytes.
  assert.equal(fs.readFileSync(path.join(fx.dst, 'keep', 'renamed', 'legacy-now.txt'), 'utf8'), 'renamed bytes\n');

  // Delimiter-sensitive names are exact, not truncated or split.
  assert.equal(fs.readFileSync(path.join(fx.dst, 'has space.txt'), 'utf8'), 'space bytes\n');
  assert.equal(fs.readFileSync(path.join(fx.dst, 'has\nnewline.txt'), 'utf8'), 'newline bytes\n');
  assert.equal(fs.readFileSync(path.join(fx.dst, 'posix\\backslash.txt'), 'utf8'), 'backslash bytes\n');

  // Both rename endpoints are in the reported delta.
  assert.ok(json.changedPaths.includes('keep/legacy.txt'));
  assert.ok(json.changedPaths.includes('keep/renamed/legacy-now.txt'));
});

// ===========================================================================
// Case 3 — security: destination conflict / dirty / scope escape (4 tests)
// ===========================================================================

test('case 3a — tracked-dirty destination is refused, all bytes/index/refs unchanged, no receipt', () => {
  const fx = makeFixture('c3a');
  const targets = seedExecutorDelta(fx.src);
  // Coordinate a checkpoint in the destination that touches a TARGET path
  // (and also a non-target path): the destination is tracked-dirty.
  fs.writeFileSync(path.join(fx.dst, 'seed.txt'), 'destination-owned edit\n');
  fs.writeFileSync(path.join(fx.dst, 'untouched-by-scope.txt'), 'unrelated tracked\n');
  git(fx.dst, ['add', 'untouched-by-scope.txt']);
  git(fx.dst, ['commit', '-qm', 'destination checkpoint']);

  const dstBefore = fingerprint(fx.dst);
  const dstBytesBefore = treeBytes(fx.dst);
  const srcBefore = fingerprint(fx.src);

  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 2, `tracked-dirty destination must refuse exit 2: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.ok(!fs.existsSync(receipt), 'no receipt may be written on refusal');
  assert.deepEqual(fingerprint(fx.dst), dstBefore, 'destination index/HEAD must be unchanged');
  assertBytesEqual(treeBytes(fx.dst), dstBytesBefore, 'destination bytes must be unchanged');
  assert.deepEqual(fingerprint(fx.src), srcBefore, 'source unchanged');
});

// LA-03 close-out: the guard is correct-by-design (MODULE04-SPEC FR-M4-002:
// "no tracked modification or staged change anywhere" — a patch applied over
// unrelated tracked edits would bake them into the receipt resultTree via the
// verify snapshot, silently mixing owner content with landed content). What the
// contract additionally requires is an ACTIONABLE refusal: the diagnostic names
// every dirty path (not just the first) and the supported recovery — the owner
// commits or stashes those paths, or the coordinator lands into a clean
// destination worktree.
test('case 3a-message — destination-dirty refusal names every dirty path and the supported recovery', () => {
  const fx = makeFixture('c3a-msg');
  const targets = seedExecutorDelta(fx.src);
  // Two unrelated dirty paths plus one staged path: all three must be named.
  // The paths must first be TRACKED in the destination (an owner checkpoint),
  // otherwise porcelain reports them as untracked (tolerated) rather than dirty.
  fs.writeFileSync(path.join(fx.dst, 'owner-a.txt'), 'owner base a\n');
  fs.writeFileSync(path.join(fx.dst, 'owner-b.txt'), 'owner base b\n');
  fs.writeFileSync(path.join(fx.dst, 'owner-staged.txt'), 'owner base s\n');
  git(fx.dst, ['add', '-A']);
  git(fx.dst, ['commit', '-qm', 'owner checkpoint']);
  fs.writeFileSync(path.join(fx.dst, 'owner-a.txt'), 'owner edit a\n');
  fs.writeFileSync(path.join(fx.dst, 'owner-b.txt'), 'owner edit b\n');
  fs.writeFileSync(path.join(fx.dst, 'owner-staged.txt'), 'owner staged\n');
  git(fx.dst, ['add', 'owner-staged.txt']);

  const dstBefore = fingerprint(fx.dst);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 2, `dirty destination must refuse exit 2: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.equal(json.reason, 'destination-dirty');
  assert.ok(!fs.existsSync(receipt), 'no receipt on refusal');
  assert.deepEqual(fingerprint(fx.dst), dstBefore, 'refusal must not mutate the destination');

  // Actionability: every dirty path is named, and the message says what to do.
  for (const p of ['owner-a.txt', 'owner-b.txt', 'owner-staged.txt']) {
    assert.ok(res.stderr.includes(p), `diagnostic must name the dirty path ${p}: ${res.stderr}`);
  }
  assert.match(res.stderr, /commit|stash/i, 'diagnostic must name the owner recovery (commit/stash)');
  assert.match(res.stderr, /clean/i, 'diagnostic must name landing into a clean worktree');
});

test('case 3b — an untracked destination file colliding with a target path is refused', () => {
  const fx = makeFixture('c3b');
  const targets = seedExecutorDelta(fx.src);
  // A destination untracked file at a path the landing would create.
  fs.mkdirSync(path.join(fx.dst, 'keep', 'renamed'), { recursive: true });
  fs.writeFileSync(path.join(fx.dst, 'keep', 'renamed', 'legacy-now.txt'), 'colliding untracked\n');

  const dstBefore = fingerprint(fx.dst);
  const dstBytesBefore = treeBytes(fx.dst);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 2, `target-path untracked collision must refuse: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.ok(!fs.existsSync(receipt));
  assert.deepEqual(fingerprint(fx.dst), dstBefore);
  assertBytesEqual(treeBytes(fx.dst), dstBytesBefore);
});

test('case 3c2 — a nested linked worktree inside the destination (.worktrees/<task>) is tolerated, not an unexpected landed path', () => {
  // Live fullstack run (2026-10-24): the coordinator keeps executor worktrees under
  // <destination>/.worktrees/. git status reports such a nested repo as "dir/" and
  // `git add -A` records it as a gitlink "dir" — verify must treat them as the same path.
  const fx = makeFixture('c3c2');
  const targets = seedExecutorDelta(fx.src);
  git(fx.common, ['worktree', 'add', '-q', '-b', 'handoff/nested-c3c2', path.join(fx.dst, '.worktrees', 'task-nested'), fx.baseCommit]);

  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 0, `nested worktree must be tolerated: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'landed');
  assert.ok(fs.existsSync(path.join(fx.dst, '.worktrees', 'task-nested', 'seed.txt')), 'nested worktree untouched');
  const dstTree = worktreeTree(fx.dst, tmp);
  const srcTree = worktreeTree(fx.src, tmp);
  for (const t of targets) {
    assert.equal(treeEntry(fx.dst, dstTree, t), treeEntry(fx.src, srcTree, t), `blob mismatch at ${t}`);
  }
});

test('case 3c — an unrelated untracked destination file is tolerated and untouched', () => {
  const fx = makeFixture('c3c');
  const targets = seedExecutorDelta(fx.src);
  // Coordinator-owned untracked file OUTSIDE the target set.
  fs.writeFileSync(path.join(fx.dst, 'coordinator-notes.md'), 'coordinator owned\n');

  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 0, `unrelated untracked must be tolerated: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'landed');
  assert.equal(fs.readFileSync(path.join(fx.dst, 'coordinator-notes.md'), 'utf8'), 'coordinator owned\n');
  // Every approved target path landed byte-exact; the tolerated untracked file
  // legitimately makes a whole-tree comparison the wrong instrument here.
  const dstTree = worktreeTree(fx.dst, tmp);
  const srcTree = worktreeTree(fx.src, tmp);
  for (const t of targets) {
    assert.equal(treeEntry(fx.dst, dstTree, t), treeEntry(fx.src, srcTree, t), `blob mismatch at ${t}`);
  }
});

test('case 3d — receipt path inside the source worktree or inside the target set is refused', () => {
  const fx = makeFixture('c3d');
  const targets = seedExecutorDelta(fx.src);

  // (i) receipt inside the source worktree.
  const scopeA = writeScope(path.join(fx.base, 'scopeA.json'), scopeFor(fx, targets));
  const insideReceipt = path.join(fx.src, 'receipt.json');
  const a = landJson(['--scope', scopeA, '--receipt', insideReceipt]);
  assert.equal(a.res.status, 2, `in-worktree receipt must refuse: ${a.res.stdout}`);
  assert.equal(a.json.status, 'refused');
  assert.ok(!fs.existsSync(insideReceipt), 'no receipt inside source');

  // (ii) receipt path equal to / inside a scope target path.
  const scopeB = writeScope(path.join(fx.base, 'scopeB.json'), scopeFor(fx, targets));
  const targetReceipt = path.join(fx.dst, 'has space.txt');
  const b = landJson(['--scope', scopeB, '--receipt', targetReceipt]);
  assert.equal(b.res.status, 2, `in-target receipt must refuse: ${b.res.stdout}`);
  assert.equal(b.json.status, 'refused');

  // (iii) receipt inside the target directory set (a target path's directory).
  const scopeC = writeScope(path.join(fx.base, 'scopeC.json'), scopeFor(fx, targets));
  const dirReceipt = path.join(fx.dst, 'keep', 'renamed', 'receipt.json');
  const c = landJson(['--scope', scopeC, '--receipt', dirReceipt]);
  assert.equal(c.res.status, 2, `receipt inside a target directory must refuse: ${c.res.stdout}`);
  assert.equal(c.json.status, 'refused');
  assert.ok(!fs.existsSync(dirReceipt));

  // Nothing mutated in the destination by any of the three refusals.
  assert.equal(git(fx.dst, ['status', '--porcelain']), '');
});

test('case 3e — an out-of-scope source change is refused (scope equality, no mutation)', () => {
  const fx = makeFixture('c3e');
  const targets = seedExecutorDelta(fx.src);
  // Remove two approved targets from the declared scope so the actual delta
  // contains out-of-scope changes.
  const narrowed = targets.filter((p) => p !== 'untracked.txt' && p !== 'committed.txt');
  const dstBefore = fingerprint(fx.dst);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, narrowed));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 2, `scope drift must refuse: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.ok(!fs.existsSync(receipt));
  assert.deepEqual(fingerprint(fx.dst), dstBefore);
});

// ===========================================================================
// Case 4 — boundary: binary/mode/symlink semantics and empty delta
// ===========================================================================

test('case 4a — binary bytes, executable bit and symlink leaf land with exact tree semantics', () => {
  const fx = makeFixture('c4a');
  const src = fx.src;
  // binary file with NUL bytes
  const binBytes = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00, 0x7f, 0x80]);
  fs.writeFileSync(path.join(src, 'blob.bin'), binBytes);
  // executable file
  fs.writeFileSync(path.join(src, 'run.sh'), '#!/bin/sh\necho hi\n', { mode: 0o755 });
  // benign symlink leaf
  fs.symlinkSync('seed.txt', path.join(src, 'link-to-seed'));

  const targets = ['blob.bin', 'run.sh', 'link-to-seed', 'seed.txt'];
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(res.status, 0, `expected landed: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'landed');

  // Binary bytes identical.
  assert.ok(fs.readFileSync(path.join(fx.dst, 'blob.bin')).equals(binBytes), 'binary bytes must be exact');
  // Executable bit preserved.
  const mode = fs.statSync(path.join(fx.dst, 'run.sh')).mode & 0o111;
  assert.notEqual(mode, 0, 'executable bit must be preserved');
  // Symlink leaf preserved as a symlink to the same target.
  const st = fs.lstatSync(path.join(fx.dst, 'link-to-seed'));
  assert.ok(st.isSymbolicLink(), 'symlink leaf must remain a symlink');
  assert.equal(fs.readlinkSync(path.join(fx.dst, 'link-to-seed')), 'seed.txt');
  // Tree identity is the strongest statement of exact semantics.
  assert.equal(worktreeTree(fx.dst, tmp), worktreeTree(fx.src, tmp), 'destination tree must equal source snapshot tree');
});

test('case 4b — a verified empty delta is a landed no-op: receipt, no content mutation', () => {
  const fx = makeFixture('c4b');
  // No source changes at all → empty delta. Declared scope may name approved
  // paths that carry no change (delta ⊄ approval is refused; empty delta is not).
  const targets = ['committed.txt', 'seed.txt'];
  const dstBefore = treeBytes(fx.dst);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 0, `no-op must exit 0: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'landed');
  assert.deepEqual(json.changedPaths, [], 'empty delta reports no changed paths');
  assert.ok(fs.existsSync(receipt), 'no-op writes a receipt');
  const receiptJson = JSON.parse(fs.readFileSync(receipt, 'utf8'));
  assert.equal(receiptJson.status, 'landed');
  assert.deepEqual(receiptJson.changedPaths, []);
  assertBytesEqual(treeBytes(fx.dst), dstBefore, 'no-op must not mutate destination content');
});

// ===========================================================================
// Case 5 — concurrency/error: drift, duplicate invocation, failed apply
// ===========================================================================

test('case 5a — source head drift is refused without mutation', () => {
  const fx = makeFixture('c5a');
  const targets = seedExecutorDelta(fx.src);
  const bad = scopeFor(fx, targets);
  bad.sourceHead = '0'.repeat(40); // stale/incorrect expected head
  const scope = writeScope(path.join(fx.base, 'scope.json'), bad);
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(res.status, 2, `head drift must refuse: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.ok(!fs.existsSync(receipt));
  assert.equal(git(fx.dst, ['status', '--porcelain']), '');
});

test('case 5b — destination head drift is refused without mutation', () => {
  const fx = makeFixture('c5b');
  const targets = seedExecutorDelta(fx.src);
  const bad = scopeFor(fx, targets);
  bad.destinationHead = '0'.repeat(40);
  const scope = writeScope(path.join(fx.base, 'scope.json'), bad);
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(res.status, 2, `destination drift must refuse: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.ok(!fs.existsSync(receipt));
});

test('case 5c — duplicate invocation does not overwrite the existing receipt or lose data', () => {
  const fx = makeFixture('c5c');
  const targets = seedExecutorDelta(fx.src);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const receipt = path.join(fx.base, 'receipts', 'r.json');

  const first = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(first.res.status, 0, first.res.stderr);
  const receiptBytes = fs.readFileSync(receipt);

  const second = landJson(['--scope', scope, '--receipt', receipt]);
  assert.notEqual(second.res.status, 0, 'duplicate invocation must not report success');
  assert.notEqual(second.json?.status, 'landed');
  assert.ok(fs.readFileSync(receipt).equals(receiptBytes), 'existing receipt must not be overwritten');
});

test('case 5d — a failed apply reports error with no success receipt and preserves both trees', () => {
  if (typeof process.getuid === 'function' && process.getuid() === 0) return; // chmod is a no-op for root
  const fx = makeFixture('c5d');
  // A target that adds a file inside a destination directory made read-only, so
  // preflight passes but the real apply cannot write.
  fs.writeFileSync(path.join(fx.src, 'locked-add.txt'), 'land me\n');
  fs.mkdirSync(path.join(fx.src, 'ro'), { recursive: true });
  fs.writeFileSync(path.join(fx.src, 'ro/inner.txt'), 'inside\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'add ro target']);
  fs.mkdirSync(path.join(fx.dst, 'ro'), { recursive: true });
  fs.chmodSync(path.join(fx.dst, 'ro'), 0o555);

  const srcBefore = fingerprint(fx.src);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, ['locked-add.txt', 'ro/inner.txt']));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  try {
    const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
    // §8: apply failure is exit 1 (runtime/apply), reported as error — never landed.
    assert.equal(res.status, 1, `failed apply must exit 1: ${res.stdout}${res.stderr}`);
    assert.equal(json.status, 'error', 'failed apply must report status error');
    assert.ok(!fs.existsSync(receipt), 'failed apply writes no success receipt');
    assert.deepEqual(fingerprint(fx.src), srcBefore, 'source preserved on apply failure');
  } finally {
    fs.chmodSync(path.join(fx.dst, 'ro'), 0o755);
  }
});

test('case 5e — an invalid or non-ancestor base is refused (exit 2, no mutation)', () => {
  const fx = makeFixture('c5e');
  const targets = seedExecutorDelta(fx.src);

  // (i) non-existent / malformed base OID
  const badA = scopeFor(fx, targets);
  badA.baseCommit = 'not-a-commit';
  const scopeA = writeScope(path.join(fx.base, 'scopeA.json'), badA);
  const a = landJson(['--scope', scopeA, '--receipt', path.join(fx.base, 'receipts', 'a.json')]);
  assert.equal(a.res.status, 2, `malformed base must refuse: ${a.res.stdout}`);
  assert.equal(a.json.status, 'refused');

  // (ii) a real commit that is NOT an ancestor of the source head
  fs.writeFileSync(path.join(fx.dst, 'nope.txt'), 'nope\n');
  git(fx.dst, ['add', '-A']);
  git(fx.dst, ['commit', '-qm', 'unrelated tip']);
  const unrelated = headOf(fx.dst);
  const badB = scopeFor(fx, targets);
  badB.baseCommit = unrelated;
  const scopeB = writeScope(path.join(fx.base, 'scopeB.json'), badB);
  const b = landJson(['--scope', scopeB, '--receipt', path.join(fx.base, 'receipts', 'b.json')]);
  assert.equal(b.res.status, 2, `non-ancestor base must refuse: ${b.res.stdout}`);
  assert.equal(b.json.status, 'refused');
});

// ===========================================================================
// Case 6 — validation/integration: malformed scope/base and shipping contracts
// ===========================================================================

test('case 6a — malformed or schema-invalid scope files exit 2 with no mutation', () => {
  const fx = makeFixture('c6a');
  const targets = seedExecutorDelta(fx.src);
  const good = scopeFor(fx, targets);
  const base = fx.base;

  const cases = [
    ['not-json', 'this is not json {'],
    ['wrong-schema', JSON.stringify({ ...good, schemaVersion: 2 }, null, 2)],
    ['missing-taskId', JSON.stringify({ ...good, taskId: undefined }, null, 2)],
    ['bad-taskId', JSON.stringify({ ...good, taskId: 'nope' }, null, 2)],
    ['empty-targets', JSON.stringify({ ...good, targetPaths: [] }, null, 2)],
    ['absolute-target', JSON.stringify({ ...good, targetPaths: ['/etc/passwd'] }, null, 2)],
    ['dotdot-target', JSON.stringify({ ...good, targetPaths: ['../escape.txt'] }, null, 2)],
    ['gitdir-target', JSON.stringify({ ...good, targetPaths: ['.git/config'] }, null, 2)],
    ['duplicate-target', JSON.stringify({ ...good, targetPaths: ['seed.txt', 'seed.txt'] }, null, 2)],
    ['unknown-key', JSON.stringify({ ...good, unexpected: true }, null, 2)],
  ];

  for (const [label, body] of cases) {
    const p = path.join(base, `scope-${label}.json`);
    fs.writeFileSync(p, body);
    const receipt = path.join(base, 'receipts', `${label}.json`);
    const { res, json } = landJson(['--scope', p, '--receipt', receipt]);
    assert.equal(res.status, 2, `${label} must exit 2: ${res.stdout}${res.stderr}`);
    assert.equal(json.status, 'refused', `${label} must refuse`);
    assert.ok(!fs.existsSync(receipt), `${label} must write no receipt`);
  }
  assert.equal(git(fx.dst, ['status', '--porcelain']), '', 'no malformed scope mutated the destination');
});

test('case 6b — --help exits 0 with usage and mutates nothing', () => {
  const res = land(['--help']);
  assert.equal(res.status, 0, `--help must exit 0: ${res.stderr}`);
  const out = `${res.stdout}${res.stderr}`;
  assert.match(out, /scope/i);
  assert.match(out, /receipt/i);
  assert.match(out, /land-worktree/);
});

test('case 6c — missing/unknown args exit 2 (usage), never fall through', () => {
  const noArgs = land([]);
  assert.equal(noArgs.status, 2, `no args must exit 2: ${noArgs.stdout}${noArgs.stderr}`);
  const bogus = land(['--bogus']);
  assert.equal(bogus.status, 2, `unknown flag must exit 2: ${bogus.stdout}${bogus.stderr}`);
});

test('case 6d — same Git common repository is required (distinct roots/repo refused)', () => {
  // Source from fixture A, destination from a wholly separate repo → refusal.
  const a = makeFixture('c6d-a');
  const b = makeFixture('c6d-b');
  const targets = seedExecutorDelta(a.src);
  const scope = writeScope(path.join(a.base, 'scope.json'), {
    ...scopeFor(a, targets),
    destinationRoot: fs.realpathSync(b.dst),
    destinationHead: headOf(b.dst),
  });
  const receipt = path.join(a.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(res.status, 2, `other-repo destination must refuse: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.ok(!fs.existsSync(receipt));
});

test('case 6e — same source and destination root is refused', () => {
  const fx = makeFixture('c6e');
  const targets = seedExecutorDelta(fx.src);
  const scope = writeScope(path.join(fx.base, 'scope.json'), {
    ...scopeFor(fx, targets),
    destinationRoot: fs.realpathSync(fx.src),
    destinationHead: headOf(fx.src),
  });
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);
  assert.equal(res.status, 2, `same-root destination must refuse: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.ok(!fs.existsSync(receipt));
});

test('case 6f — helper ships: manifest entry + byte-identical installed twin', () => {
  const manifest = fs.readFileSync(MANIFEST, 'utf8');
  assert.match(manifest, /ukit-index-land-worktree-script/, 'manifest must declare the landing helper');
  assert.match(manifest, /sourceTemplate:\s*\.claude\/ukit\/index\/land-worktree\.mjs/);
  assert.match(manifest, /targetPath:\s*\.claude\/ukit\/index\/land-worktree\.mjs/);

  const active = path.join(ROOT, '.claude', 'ukit', 'index', 'land-worktree.mjs');
  if (fs.existsSync(active)) {
    assert.ok(
      fs.readFileSync(LAND).equals(fs.readFileSync(active)),
      'installed twin must be byte-identical to the template helper',
    );
  }
});

test('case 6g — command docs reference the shared helper; no unsafe cp-landing remains', () => {
  const docs = [
    'template_project/.claude/commands/ukit/handoff-fullstack.md',
    'template_project/.claude/commands/ukit/handoff-implement.md',
  ];
  for (const rel of docs) {
    const body = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(body, /land-worktree\.mjs/, `${rel} must invoke the shared landing helper`);
    assert.ok(
      !/git -C "\$WORKTREE" diff --name-only/.test(body),
      `${rel} must not keep the unstaged-only cp loop`,
    );
  }
});

test('case taskId — plain TASK-001 / TASK-C12-003 land; traversal-style ids stay refused', () => {
  for (const taskId of ['TASK-001', 'TASK-C12-003']) {
    const fx = makeFixture(`tid-${taskId}`.replace(/[^A-Za-z0-9-]/g, '_'));
    const targets = seedExecutorDelta(fx.src);
    const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets, { taskId }));
    const { res, json } = landJson(['--scope', scope, '--receipt', path.join(fx.base, 'receipts', 'r.json')]);
    assert.equal(res.status, 0, `${taskId}: ${res.stderr}`);
    assert.equal(json.taskId, taskId);
  }
  for (const [i, taskId] of ['TASK-../x', 'TASK-001/..', 'task-001', 'TASK-1', 'TASK-001 ', 'TASK-C97-009\n..'].entries()) {
    const fx = makeFixture(`tidbad${i}`);
    const targets = seedExecutorDelta(fx.src);
    const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets, { taskId }));
    const { res } = landJson(['--scope', scope, '--receipt', path.join(fx.base, 'receipts', 'r.json')]);
    assert.notEqual(res.status, 0, `${JSON.stringify(taskId)} must be refused`);
  }
});

// ===========================================================================
// Case 7 — sibling-untracked tolerance vs true overlap (landing preflight)
// ===========================================================================

// Regression (live finding): the untracked-collision check built a protected
// set from every ANCESTOR directory of a target and refused any untracked path
// under it, so a destination-owned file that merely shares a directory prefix
// with a target — docs/AI_HANDOFF/RUN.md beside a landing of
// docs/AI_HANDOFF/tasks/TASK-001.md, or src/probe.js beside src/slug.js — was
// refused as destination-collision (exit 2, changedPaths [], receiptPath null).
// A real collision is a true overlap: equal paths, or one path an ancestor
// directory of the other. Cases 7c/7d pin the overlap protections that must
// survive the fix.

function seedNestedTaskSource(src) {
  fs.mkdirSync(path.join(src, 'docs', 'AI_HANDOFF', 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(src, 'docs', 'AI_HANDOFF', 'tasks', 'TASK-001.md'), 'task body\n');
  git(src, ['add', '-A']);
  git(src, ['commit', '-qm', 'task work']);
}

test('case 7a — untracked sibling under a shared ancestor is tolerated, not a destination-collision', () => {
  const fx = makeFixture('c7a');
  seedNestedTaskSource(fx.src);

  // Destination-owned unrelated untracked file under the shared ancestor.
  fs.mkdirSync(path.join(fx.dst, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(fx.dst, 'docs', 'AI_HANDOFF', 'RUN.md'), 'destination owned\n');

  const dstIndexBefore = fingerprint(fx.dst).index;
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, ['docs/AI_HANDOFF/tasks/TASK-001.md']));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 0, `unrelated sibling untracked must land: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'landed');
  assert.deepEqual(json.changedPaths, ['docs/AI_HANDOFF/tasks/TASK-001.md']);
  assert.equal(json.receiptPath, receipt);
  // The sibling is untouched; the target landed byte-exact; HEAD/index unmoved.
  assert.equal(fs.readFileSync(path.join(fx.dst, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8'), 'destination owned\n');
  assert.equal(fs.readFileSync(path.join(fx.dst, 'docs', 'AI_HANDOFF', 'tasks', 'TASK-001.md'), 'utf8'), 'task body\n');
  assert.equal(headOf(fx.dst), fx.baseCommit);
  assert.deepEqual(fingerprint(fx.dst).index, dstIndexBefore);
});

test('case 7b — untracked sibling in the target directory is tolerated (src/slug.js vs src/probe.js)', () => {
  const fx = makeFixture('c7b');
  fs.mkdirSync(path.join(fx.src, 'src'), { recursive: true });
  fs.writeFileSync(path.join(fx.src, 'src', 'slug.js'), 'export default 1;\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'add slug']);

  // Destination-owned untracked sibling in the same directory.
  fs.mkdirSync(path.join(fx.dst, 'src'), { recursive: true });
  fs.writeFileSync(path.join(fx.dst, 'src', 'probe.js'), 'probe\n');

  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, ['src/slug.js']));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 0, `same-directory sibling must land: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'landed');
  assert.equal(fs.readFileSync(path.join(fx.dst, 'src', 'probe.js'), 'utf8'), 'probe\n');
  assert.equal(fs.readFileSync(path.join(fx.dst, 'src', 'slug.js'), 'utf8'), 'export default 1;\n');
});

test('case 7c — an untracked directory occupying a target path still refuses (true overlap)', () => {
  const fx = makeFixture('c7c');
  fs.mkdirSync(path.join(fx.src, 'src'), { recursive: true });
  fs.writeFileSync(path.join(fx.src, 'src', 'slug.js'), 'export default 1;\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'add slug']);

  // The destination has a DIRECTORY where the target file must land: its files
  // sit under the target path (`src/slug.js/...` inside `src/slug.js`).
  fs.mkdirSync(path.join(fx.dst, 'src', 'slug.js'), { recursive: true });
  fs.writeFileSync(path.join(fx.dst, 'src', 'slug.js', 'probe.txt'), 'shadow\n');

  const dstBytesBefore = treeBytes(fx.dst);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, ['src/slug.js']));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 2, `directory occupying the target path must refuse: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.equal(json.reason, 'destination-collision');
  assert.deepEqual(json.changedPaths, []);
  assert.equal(json.receiptPath, null);
  assert.ok(!fs.existsSync(receipt));
  assertBytesEqual(treeBytes(fx.dst), dstBytesBefore, 'refusal must not mutate the destination');
});

test('case 7d — an untracked file occupying a needed parent directory still refuses', () => {
  const fx = makeFixture('c7d');
  seedNestedTaskSource(fx.src);

  // A regular FILE at `docs` — landing would need it to be a directory.
  fs.writeFileSync(path.join(fx.dst, 'docs'), 'obstructing file\n');

  const dstBytesBefore = treeBytes(fx.dst);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, ['docs/AI_HANDOFF/tasks/TASK-001.md']));
  const receipt = path.join(fx.base, 'receipts', 'r.json');
  const { res, json } = landJson(['--scope', scope, '--receipt', receipt]);

  assert.equal(res.status, 2, `obstructing parent file must refuse: ${res.stdout}`);
  assert.equal(json.status, 'refused');
  assert.equal(json.reason, 'destination-collision');
  assert.ok(!fs.existsSync(receipt));
  assertBytesEqual(treeBytes(fx.dst), dstBytesBefore, 'refusal must not mutate the destination');
});

test('case 3c3 — the SOURCE worktree itself nested under <destination>/.worktrees/<task> (live fixture layout) lands', () => {
  const fx = makeFixture('c3c3');
  const nested = path.join(fx.dst, '.worktrees', 'task-001');
  git(fx.common, ['worktree', 'add', '-q', '-b', 'handoff/nested-src-c3c3', nested, fx.baseCommit]);
  const targets = seedExecutorDelta(nested);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor({ ...fx, src: nested }, targets));
  const { res, json } = landJson(['--scope', scope, '--receipt', path.join(fx.base, 'receipts', 'nested-src.json')]);
  assert.equal(res.status, 0, `nested source worktree must land: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'landed');
});

// ===========================================================================
// Stale-worker landing fence. The real caller is the coordinator running the documented
// `--scope --receipt` command AFTER worker handback, so authority is derived from the trusted
// claims store (hook-written), not from caller-supplied flags, and is checked under the claims
// lock that also serializes claim transitions around the landing mutation.
// ===========================================================================

const RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'resumable-run.mjs');

async function claimFixture(tag) {
  const fx = makeFixture(tag);
  const targets = seedExecutorDelta(fx.src);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  return { fx, scope, targets, root: fx.dst, runtime: await import(RUNTIME) };
}
const receiptIn = (fx, name) => path.join(fx.base, 'receipts', `${name}.json`);

test('case 8 — the documented command is fenced: a held delegated claim refuses landing, handback permits it', async () => {
  const { fx, scope, root, runtime } = await claimFixture('c8');
  const got = await runtime.acquireTaskClaim(root, 'TASK-C97-009', { owner: 'deleg:toolu_w1', sessionId: 's1', ttlMs: 600000, requireTermination: true });
  assert.ok(got.ok);
  const before = treeBytes(fx.dst);
  const refused = landJson(['--scope', scope, '--receipt', receiptIn(fx, 'held')]);
  assert.equal(refused.res.status, 2, refused.res.stderr);
  assert.equal(refused.json?.reason, 'worker-not-terminated');
  assert.equal(fs.existsSync(receiptIn(fx, 'held')), false);
  assertBytesEqual(treeBytes(fx.dst), before, 'refused landing must not mutate the destination');

  await runtime.releaseCompletedDelegation(root, 'toolu_w1', 's1');
  const ok = landJson(['--scope', scope, '--receipt', receiptIn(fx, 'released')]);
  assert.equal(ok.res.status, 0, ok.res.stderr);
  assert.equal(ok.json.status, 'landed');
});

test('case 8b — an EXPIRED delegated claim still refuses landing (lease expiry is not termination)', async () => {
  const { fx, scope, root, runtime } = await claimFixture('c8b');
  const got = await runtime.acquireTaskClaim(root, 'TASK-C97-009', { owner: 'deleg:toolu_w2', sessionId: 's1', ttlMs: 1000, now: Date.now() - 3600000, requireTermination: true });
  assert.ok(got.ok);
  const r = landJson(['--scope', scope, '--receipt', receiptIn(fx, 'expired')]);
  assert.equal(r.res.status, 2);
  assert.equal(r.json?.reason, 'worker-not-terminated');
});

test('case 8c — corrupt claims store refuses; absent store keeps legacy behaviour', async () => {
  const { fx, scope, root, runtime } = await claimFixture('c8c');
  const claimsPath = runtime.taskClaimsPath(root);
  fs.mkdirSync(path.dirname(claimsPath), { recursive: true });
  fs.writeFileSync(claimsPath, '{not json');
  const before = treeBytes(fx.dst);
  const bad = landJson(['--scope', scope, '--receipt', receiptIn(fx, 'corrupt')]);
  assert.equal(bad.res.status, 2);
  assert.equal(bad.json?.reason, 'claims-unreadable');
  assertBytesEqual(treeBytes(fx.dst), before, 'corrupt-store refusal must not mutate the destination');
  fs.rmSync(claimsPath);
  const ok = landJson(['--scope', scope, '--receipt', receiptIn(fx, 'absent')]);
  assert.equal(ok.res.status, 0, ok.res.stderr);
});

// Deterministic race harness: the helper pauses at a named point until the test releases it.
function spawnLandPaused(args, barrierDir) {
  return spawn(process.execPath, [LAND, ...args], { env: { ...process.env, UKIT_LAND_BARRIER_DIR: barrierDir }, stdio: ['ignore', 'pipe', 'pipe'] });
}
async function waitForFile(file, ms = 20000) {
  const end = Date.now() + ms;
  while (!fs.existsSync(file)) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${file}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
function finish(child) {
  return new Promise((resolve) => {
    let out = ''; let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, out, err }));
  });
}

test('case 8d — race: authority granted between the early check and the mutation is honoured (re-checked under lock)', async () => {
  const { fx, scope, root, runtime } = await claimFixture('c8d');
  const barrier = path.join(fx.base, 'barrier-d');
  fs.mkdirSync(barrier);
  const child = spawnLandPaused(['--scope', scope, '--receipt', receiptIn(fx, 'race')], barrier);
  const done = finish(child);
  await waitForFile(path.join(barrier, 'pre-lock.reached'));
  const got = await runtime.acquireTaskClaim(root, 'TASK-C97-009', { owner: 'deleg:toolu_late', sessionId: 's1', ttlMs: 600000, requireTermination: true });
  assert.ok(got.ok, 'a worker was granted after the early check passed');
  const before = treeBytes(fx.dst);
  fs.writeFileSync(path.join(barrier, 'pre-lock.go'), '');
  const result = await done;
  assert.equal(result.code, 2, result.err);
  assert.equal(JSON.parse(result.out).reason, 'worker-not-terminated');
  assert.equal(fs.existsSync(receiptIn(fx, 'race')), false);
  assertBytesEqual(treeBytes(fx.dst), before, 'stale-authority landing must not mutate the destination');
});

test('case 8e — race: no claim transition can interleave with the landing mutation (same lock)', async () => {
  const { fx, scope, root, runtime } = await claimFixture('c8e');
  const barrier = path.join(fx.base, 'barrier-e');
  fs.mkdirSync(barrier);
  fs.writeFileSync(path.join(barrier, 'pre-lock.go'), '');
  const child = spawnLandPaused(['--scope', scope, '--receipt', receiptIn(fx, 'inlock')], barrier);
  const done = finish(child);
  await waitForFile(path.join(barrier, 'in-lock.reached'));
  const blocked = await runtime.acquireTaskClaim(root, 'TASK-C97-009', { owner: 'deleg:toolu_mid', sessionId: 's1', ttlMs: 600000, requireTermination: true });
  assert.equal(blocked.ok, false, 'a successor grant must wait while the landing holds the authority lock');
  assert.equal(blocked.reason, 'busy');
  fs.writeFileSync(path.join(barrier, 'in-lock.go'), '');
  const result = await done;
  assert.equal(result.code, 0, result.err);
  const after = await runtime.acquireTaskClaim(root, 'TASK-C97-009', { owner: 'deleg:toolu_mid', sessionId: 's1', ttlMs: 600000, requireTermination: true });
  assert.ok(after.ok, 'the successor can be granted once the landing finished');
});

test('case 10 — reconciliation refuses HEAD drift inside the claims lock and never mints a receipt', async () => {
  const { fx, scope } = await claimFixture('c10');
  const barrierDir = path.join(fx.base, 'barrier');
  fs.mkdirSync(barrierDir);
  fs.writeFileSync(path.join(barrierDir, 'pre-lock.go'), '');
  const proof = path.join(fx.base, 'proof.json');
  fs.writeFileSync(proof, JSON.stringify({ schemaVersion: 1, records: [], evidence: [] }));
  const child = spawnLandPaused(['--reconcile-metadata', proof, '--scope', scope, '--receipt', receiptIn(fx, 'reconcile')], barrierDir);
  const done = finish(child);
  await waitForFile(path.join(barrierDir, 'in-lock.reached'), 3000);
  git(fx.dst, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', 'commit', '--allow-empty', '-qm', 'move head during reconciliation']);
  fs.writeFileSync(path.join(barrierDir, 'in-lock.go'), '');
  const got = await done;
  assert.equal(got.code, 2, got.err);
  assert.equal(JSON.parse(got.out).reason, 'head-drift');
  assert.equal(fs.existsSync(receiptIn(fx, 'reconcile')), false);
});

test('case 10b — separate reconciliation receipt preserves all paths and cannot authorize cleanup', async () => {
  const fx = makeFixture('c10b');
  const task = 'docs/AI_HANDOFF/tasks/TASK-C97-009.md';
  fs.mkdirSync(path.dirname(path.join(fx.src, task)), { recursive: true });
  const original = '# Task\n- Status: `ready`\n## AC\nKeep every requirement.\n';
  fs.writeFileSync(path.join(fx.src, task), original);
  fs.writeFileSync(path.join(fx.src, 'product.txt'), 'verified product\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', 'commit', '-qm', 'source']);
  fs.mkdirSync(path.dirname(path.join(fx.dst, task)), { recursive: true });
  const extra = '\n### Recovery evidence\nIntegration is blocked.\n';
  const progressed = original.replace('`ready`', '`blocked`') + extra;
  fs.writeFileSync(path.join(fx.dst, task), progressed);
  fs.writeFileSync(path.join(fx.dst, 'product.txt'), 'verified product\n');
  git(fx.dst, ['add', '-A']);
  git(fx.dst, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', 'commit', '-qm', 'retain progression']);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, [task, 'product.txt']));
  const proof = path.join(fx.base, 'proof.json');
  const hash = (await import('node:crypto')).createHash('sha256').update(progressed).digest('hex');
  fs.writeFileSync(proof, JSON.stringify({ schemaVersion: 1, evidence: [{ id: 'history', kind: 'commit', commit: headOf(fx.dst), path: task, sha256: hash }], records: [{ path: task, status: { before: 'ready', after: 'blocked', evidence: 'history' }, additions: [{ text: extra, evidence: 'history' }] }] }));
  const receipt = receiptIn(fx, 'reconciled');
  const preflight = landJson(['--reconcile-metadata', proof, '--preflight', '--scope', scope, '--receipt', receipt]);
  assert.equal(preflight.res.status, 0, preflight.res.stderr);
  assert.equal(preflight.json.status, 'reconciliation-preflight');
  assert.equal(preflight.json.receiptPath, null);
  assert.equal(fs.existsSync(receipt), false);
  const invalidMode = landJson(['--preflight', '--scope', scope, '--receipt', receipt]);
  assert.equal(invalidMode.res.status, 2);
  assert.match(invalidMode.res.stderr, /--preflight requires --reconcile-metadata/);
  assert.equal(fs.existsSync(receipt), false);
  assert.equal(fs.readFileSync(path.join(fx.src, task), 'utf8'), original);
  assert.equal(fs.readFileSync(path.join(fx.dst, task), 'utf8'), progressed);
  const outside = path.join(fx.dst, 'product.txt');
  const parsed = JSON.parse(fs.readFileSync(proof));
  parsed.evidence.push({ id: 'outside', kind: 'file', path: outside, sha256: (await import('node:crypto')).createHash('sha256').update(fs.readFileSync(outside)).digest('hex') });
  fs.writeFileSync(proof, JSON.stringify(parsed));
  const refused = landJson(['--reconcile-metadata', proof, '--preflight', '--scope', scope, '--receipt', receipt]);
  assert.equal(refused.res.status, 2);
  assert.equal(refused.json.reason, 'invalid-proof');
  parsed.evidence.pop();
  const audit = path.join(fx.base, 'PROVENANCE.md');
  fs.writeFileSync(audit, progressed);
  parsed.evidence.push({ id: 'audit', kind: 'file', path: audit, sha256: hash });
  fs.writeFileSync(proof, JSON.stringify(parsed));
  const got = landJson(['--reconcile-metadata', proof, '--scope', scope, '--receipt', receipt]);
  assert.equal(got.res.status, 0, got.res.stderr);
  assert.equal(got.json.status, 'reconciled');
  const r = JSON.parse(fs.readFileSync(receipt));
  assert.equal(r.completion, false);
  assert.equal(r.cleanupEligible, false);
  assert.equal(r.paths.length, 2);
  assert.equal(r.paths.find((p) => p.path === task).kind, 'history-progression');
  assert.equal(r.paths.find((p) => p.path === 'product.txt').kind, 'byte-identical');
  const clean = spawnSync(process.execPath, [path.join(path.dirname(LAND), 'cleanup-task-worktree.mjs'), '--receipt', receipt, '--approval', proof], { encoding: 'utf8' });
  assert.equal(clean.status, 2, clean.stderr);
  assert.ok(fs.existsSync(fx.src));
  fs.writeFileSync(path.join(fx.dst, 'product.txt'), 'mismatch\n');
  git(fx.dst, ['add', '-A']);
  git(fx.dst, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', 'commit', '-qm', 'product drift']);
  const fresh = writeScope(path.join(fx.base, 'fresh.json'), scopeFor(fx, [task, 'product.txt']));
  const bad = landJson(['--reconcile-metadata', proof, '--scope', fresh, '--receipt', receiptIn(fx, 'bad')]);
  assert.equal(bad.res.status, 2);
  assert.equal(bad.json.reason, 'reconcile-mismatch');
});

async function appliedFixture(tag) {
  const { fx, scope, targets } = await claimFixture(tag);
  const first = landJson(['--scope', scope, '--receipt', receiptIn(fx, 'first')]);
  assert.equal(first.res.status, 0, first.res.stderr);
  git(fx.dst, ['add', '-A']);
  git(fx.dst, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', 'commit', '-qm', 'unreceipted landing']);
  fs.rmSync(receiptIn(fx, 'first'));
  const rescope = writeScope(path.join(fx.base, 'rescope.json'), scopeFor(fx, targets));
  return { fx, targets, rescope };
}

test('case 9 — --adopt-applied: bytes already committed in the destination get an explicitly marked receipt, no mutation', async () => {
  const { fx, targets, rescope } = await appliedFixture('c9');
  const normal = landJson(['--scope', rescope, '--receipt', receiptIn(fx, 'normal')]);
  assert.notEqual(normal.res.status, 0, 'a normal re-landing of committed bytes must not succeed');
  const before = treeBytes(fx.dst);
  const headBefore = headOf(fx.dst);
  const got = landJson(['--adopt-applied', '--scope', rescope, '--receipt', receiptIn(fx, 'adopt')]);
  assert.equal(got.res.status, 0, got.res.stderr);
  assert.equal(got.json.reason, 'adopted');
  const receipt = JSON.parse(fs.readFileSync(receiptIn(fx, 'adopt'), 'utf8'));
  assert.equal(receipt.adoption, 'already-applied');
  assert.equal(receipt.status, 'landed');
  assert.deepEqual([...receipt.changedPaths].sort(), [...targets].sort());
  assert.equal(headOf(fx.dst), headBefore);
  assertBytesEqual(treeBytes(fx.dst), before, 'adoption must not mutate the destination');
});

test('case 9b — --adopt-applied refuses when a destination blob differs from the source snapshot', async () => {
  const { fx, rescope } = await appliedFixture('c9b');
  fs.writeFileSync(path.join(fx.dst, 'committed.txt'), 'diverged\n');
  git(fx.dst, ['add', '-A']);
  git(fx.dst, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', 'commit', '-qm', 'diverge']);
  const scope2 = writeScope(path.join(fx.base, 'rescope2.json'), JSON.parse(fs.readFileSync(rescope, 'utf8')));
  const s = JSON.parse(fs.readFileSync(scope2, 'utf8'));
  s.destinationHead = headOf(fx.dst);
  fs.writeFileSync(scope2, JSON.stringify(s));
  const got = landJson(['--adopt-applied', '--scope', scope2, '--receipt', receiptIn(fx, 'adopt')]);
  assert.equal(got.res.status, 2);
  assert.equal(got.json?.reason, 'adopt-mismatch');
  assert.equal(fs.existsSync(receiptIn(fx, 'adopt')), false);
});

test('case 9c — --adopt-applied keeps the worker-claim fence', async () => {
  const { fx, rescope } = await appliedFixture('c9c');
  const runtime = await import(RUNTIME);
  assert.ok((await runtime.acquireTaskClaim(fx.dst, 'TASK-C97-009', { owner: 'deleg:toolu_w9', sessionId: 's1', ttlMs: 600000, requireTermination: true })).ok);
  const got = landJson(['--adopt-applied', '--scope', rescope, '--receipt', receiptIn(fx, 'adopt')]);
  assert.equal(got.res.status, 2);
  assert.equal(got.json?.reason, 'worker-not-terminated');
});

test('case 3f — a destination whose untracked .gitignore ignores /.ukit/ still lands (claims lock excluded without pathspec failure)', () => {
  const fx = makeFixture('c3f');
  fs.writeFileSync(path.join(fx.dst, '.gitignore'), '/.ukit/\n');
  const targets = seedExecutorDelta(fx.src);
  const scope = writeScope(path.join(fx.base, 'scope.json'), scopeFor(fx, targets));
  const { res, json } = landJson(['--scope', scope, '--receipt', path.join(fx.base, 'receipts', 'ignored-ukit.json')]);
  assert.equal(res.status, 0, `ignored /.ukit/ must not fail verify: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'landed');
});
