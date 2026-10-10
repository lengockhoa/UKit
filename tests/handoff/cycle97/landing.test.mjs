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
import { spawnSync } from 'node:child_process';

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
