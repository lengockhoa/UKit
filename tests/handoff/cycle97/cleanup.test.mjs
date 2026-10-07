#!/usr/bin/env node
/**
 * cleanup.test.mjs — TASK-C97-010 / cycle97 (MODULE04-SPEC FR-M4-003/003a, §7–§14)
 *
 * Behavioral node:test coverage for the NEW receipt-gated cleanup helper
 * `template_project/.claude/ukit/index/cleanup-task-worktree.mjs`:
 *
 *   cleanup-task-worktree.mjs --receipt <json-path> --approval <json-path> [--apply]
 *
 * Every case builds a REAL disposable Git common repository with a linked
 * source worktree (the task under cleanup) and a linked destination worktree
 * (the coordinator checkpoint target), produces a genuine C97-009 landing
 * receipt, and then asserts actual bytes / trees / refs / index — never prose.
 * The canonical repository is never touched: all fixtures live under gitignored
 * os.tmpdir().
 *
 * Case 0 reproduces the ORIGINAL destructive force sample (handoff-clear.md
 * `git worktree remove --force` + `git branch -D`) in a disposable repo and
 * asserts it actually destroys a FAIL/dirty task's recovery evidence — the
 * baseline RED the fix must remove.
 *
 * Plain node:test script — vitest.config.js excludes tests/handoff/**, so run via:
 *   node --test tests/handoff/cycle97/cleanup.test.mjs
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CLEANUP = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'cleanup-task-worktree.mjs');
const LAND = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'land-worktree.mjs');
const MANIFEST = path.join(ROOT, 'manifests', 'platform.full.yaml');

const COMMAND_DOCS = [
  'template_project/.claude/commands/ukit/handoff-fullstack.md',
  '.claude/commands/ukit/handoff-fullstack.md',
  'template_project/.claude/commands/ukit/handoff-implement.md',
  '.claude/commands/ukit/handoff-implement.md',
  'template_project/.claude/commands/ukit/handoff-clear.md',
  '.claude/commands/ukit/handoff-clear.md',
];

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

function gitTry(dir, args) {
  return spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 20000 });
}

function cleanup(args, opts = {}) {
  return spawnSync(process.execPath, [CLEANUP, ...args], {
    encoding: 'utf8',
    timeout: 30000,
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    ...(opts.env ? { env: opts.env } : {}),
  });
}

function cleanupJson(args, opts) {
  const res = cleanup(args, opts);
  let parsed = null;
  try { parsed = JSON.parse(res.stdout); } catch { /* retained/invalid may omit */ }
  return { res, json: parsed };
}

// A PATH shim that logs every `git <args>` invocation (one per line) and then
// delegates to the real binary — proves which git calls cleanup actually made
// (e.g. never `worktree remove --force`, never `branch -D`).
function makeGitLogger(dir, failOn) {
  const shimDir = path.join(dir, 'shim-bin');
  fs.mkdirSync(shimDir, { recursive: true });
  const logFile = path.join(dir, 'git-calls.log');
  const realGit = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
  const failGuard = failOn
    ? `case "$*" in *${failOn}*) echo "injected failure" >&2; exit 1;; esac`
    : ':';
  const shim = `#!/bin/sh
printf 'CALL:' >> ${JSON.stringify(logFile)}
for a in "$@"; do printf ' %s' "$a" >> ${JSON.stringify(logFile)}; done
printf '\\n' >> ${JSON.stringify(logFile)}
${failGuard}
exec ${JSON.stringify(realGit)} "$@"
`;
  const shimPath = path.join(shimDir, 'git');
  fs.writeFileSync(shimPath, shim, { mode: 0o755 });
  return { shimDir, logFile };
}

function loggedCalls(logFile) {
  try { return fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean); } catch { return []; }
}

function shimEnv(shimDir) {
  return { ...process.env, PATH: `${shimDir}:${process.env.PATH}` };
}

// --- snapshot / tree / fixture helpers --------------------------------------

const headOf = (dir) => git(dir, ['rev-parse', 'HEAD']).trim();

// Snapshot a worktree's FULL final content (committed + staged + unstaged +
// nonignored untracked) into a tree object via an isolated temp index, so the
// repository's real index is untouched. Mirrors the helper's own definition.
function worktreeTree(dir, scratch) {
  const idx = path.join(scratch, `idx-${Math.random().toString(36).slice(2)}`);
  const env = { GIT_INDEX_FILE: idx };
  git(dir, ['read-tree', 'HEAD'], env);
  git(dir, ['add', '-A'], env);
  return git(dir, ['write-tree'], env).trim();
}

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// A disposable common repo + linked source/destination worktrees created from a
// single immutable base commit — the exact shape the landing helper produces.
function makeFixture(tag) {
  const base = path.join(tmp, tag);
  const common = path.join(base, 'common');
  fs.mkdirSync(common, { recursive: true });
  git(common, ['init', '-q', '-b', 'main']);
  git(common, ['config', 'user.email', 'test@example.invalid']);
  git(common, ['config', 'user.name', 'Cleanup Test']);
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
  return { base, common, src, dst, baseCommit, branch: `handoff/${tag}` };
}

// Run the REAL C97-009 landing helper so cleanup consumes an actual receipt
// (schema, sourceSnapshotTree, resultTree, changedPaths, sourceHead/branch),
// then checkpoint-commit the destination as the orchestrator contract requires
// so the destination HEAD carries the landed result tree.
function landTask(fx, targets) {
  const scopePath = path.join(fx.base, 'receipts', 'scope.json');
  fs.writeFileSync(scopePath, JSON.stringify({
    schemaVersion: 1,
    taskId: 'TASK-C97-010',
    baseCommit: fx.baseCommit,
    sourceRoot: fs.realpathSync(fx.src),
    destinationRoot: fs.realpathSync(fx.dst),
    sourceHead: headOf(fx.src),
    destinationHead: headOf(fx.dst),
    targetPaths: targets,
  }, null, 2));
  const receiptPath = path.join(fx.base, 'receipts', 'landing.json');
  const res = spawnSync(process.execPath, [LAND, '--scope', scopePath, '--receipt', receiptPath], {
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(res.status, 0, `landing preflight must succeed: ${res.stdout}${res.stderr}`);
  return receiptPath;
}

function checkpoint(dst, msg = 'checkpoint: landed') {
  git(dst, ['add', '-A']);
  git(dst, ['commit', '-qm', msg]);
}

function writeApproval(fx, receiptPath, overrides = {}) {
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  const approval = {
    schemaVersion: 1,
    taskId: receipt.taskId,
    receiptSha256: sha256File(receiptPath),
    verdict: 'Approved',
    executorModel: 'unic-sonnet',
    reviewerModel: 'unic-smart',
    reviewedResultTree: receipt.resultTree,
    ...overrides,
  };
  const p = path.join(fx.base, 'receipts', 'approval.json');
  fs.writeFileSync(p, JSON.stringify(approval, null, 2));
  return p;
}

// Every regular file's bytes under dir (relative path -> Buffer), proving a
// refusal left the destination byte-identical.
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

// The shipped handoff-clear.md Step-1 destructive sample, verbatim semantics:
//   git worktree remove "$wt" --force
//   git branch -D "handoff/$name"
// Reproduced in a disposable repo to prove the baseline loss.
function baselineForceCleanup(common, src, branch) {
  gitTry(common, ['worktree', 'remove', src, '--force']);
  gitTry(common, ['branch', '-D', branch]);
}

before(() => {
  // realpath so fixture roots are already symlink-resolved (macOS /var →
  // /private/var); keeps path equality assertions exact.
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cleanup-')));
});

after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ===========================================================================
// Case 0 — baseline RED: the shipped force sample destroys recovery evidence
// ===========================================================================

test('case 0 — baseline force sample actually destroys a FAIL/dirty task (loss proven)', () => {
  const fx = makeFixture('c0');
  // Executor FAIL/dirty state: a committed milestone plus uncommitted scratch.
  fs.writeFileSync(path.join(fx.src, 'milestone.txt'), 'milestone\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: partial (FAIL)']);
  fs.writeFileSync(path.join(fx.src, 'scratch.txt'), 'unreported work\n'); // untracked/dirty
  const headBefore = headOf(fx.src);

  assert.ok(fs.existsSync(fx.src), 'precondition: source worktree exists');
  baselineForceCleanup(fx.common, fx.src, fx.branch);

  // The baseline force sample removes BOTH the worktree and the branch with
  // `--force`/`-D`, so the unreported FAIL work is unrecoverable.
  assert.ok(!fs.existsSync(fx.src), 'baseline `worktree remove --force` destroyed the FAIL worktree');
  assert.notEqual(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'baseline `branch -D` destroyed the FAIL branch history');
  assert.ok(headBefore.length === 40, 'precondition: source had a resolvable HEAD');
});

// ===========================================================================
// Case 1 — happy: approved eligible task; dry-run unchanged; apply removes only it
// ===========================================================================

test('case 1 — dry-run eligible changes nothing; apply removes only the receipted clean task without force', () => {
  const fx = makeFixture('c1');
  // Clean final milestone commit (one committed change → Git-clean tree).
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature bytes\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: final clean']);

  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));

  // Unrelated worktree must never be touched.
  const unrelated = path.join(fx.base, 'wt-unrelated');
  git(fx.common, ['worktree', 'add', '-q', '-b', 'explore/unrelated', unrelated, fx.baseCommit]);
  fs.writeFileSync(path.join(unrelated, 'notes.md'), 'exploration bytes\n');
  const unrelatedBefore = treeBytes(unrelated);

  const { shimDir, logFile } = makeGitLogger(fx.base);
  const env = shimEnv(shimDir);

  // dry-run: eligible, nothing removed.
  const dry = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath], { env });
  assert.equal(dry.res.status, 0, `dry-run must exit 0: ${dry.res.stdout}${dry.res.stderr}`);
  assert.equal(dry.json.status, 'eligible', `dry-run must report eligible: ${dry.res.stdout}`);
  assert.equal(dry.json.taskId, 'TASK-C97-010');
  assert.ok(fs.existsSync(fx.src), 'dry-run must not remove the source worktree');
  assert.equal(fs.readFileSync(path.join(fx.src, 'feature.txt'), 'utf8'), 'feature bytes\n');
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/worktree remove/.test(call), `dry-run must not call worktree remove: ${call}`);
  }

  // apply: removes the clean task worktree WITHOUT --force.
  const applied = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply'], { env });
  assert.equal(applied.res.status, 0, `apply must exit 0: ${applied.res.stdout}${applied.res.stderr}`);
  assert.equal(applied.json.status, 'removed', `apply must report removed: ${applied.res.stdout}`);
  assert.ok(!fs.existsSync(fx.src), 'approved clean task worktree must be removed');

  const calls = loggedCalls(logFile);
  assert.ok(calls.some((c) => /worktree remove/.test(c)), 'apply must call worktree remove');
  for (const call of calls) {
    assert.ok(!/--force/.test(call), `cleanup must never use --force: ${call}`);
    assert.ok(!/branch -D/.test(call), `cleanup must never use branch -D: ${call}`);
  }
  // The milestone branch is NOT an ancestor of the destination HEAD (landing
  // applies a delta, it does not merge history), so safe -d cannot prove it and
  // the branch is retained — never force-deleted.
  assert.equal(applied.json.branchRetained, true, `unmerged milestone branch must be retained: ${applied.res.stdout}`);
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'unmerged milestone branch must still exist');

  // Unrelated worktree bytes/refs unchanged.
  assertBytesEqual(unrelatedBefore, treeBytes(unrelated), 'unrelated worktree must be untouched');
  assert.ok(receipt.resultTree.length === 40, 'receipt carries a result tree');
});

test('case 1b — a merged branch is deleted with safe -d only (no -D)', () => {
  const fx = makeFixture('c1b');
  // Verified empty delta: the source is a clean no-op, so its branch tip equals
  // the destination HEAD → ancestry is provable → safe -d applies.
  const receiptPath = landTask(fx, ['seed.txt']);
  const approvalPath = writeApproval(fx, receiptPath);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  assert.deepEqual(receipt.changedPaths, [], 'no-op landing must record an empty changed set');

  const { shimDir, logFile } = makeGitLogger(fx.base);
  const applied = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply'], { env: shimEnv(shimDir) });
  assert.equal(applied.res.status, 0, `apply must exit 0: ${applied.res.stdout}${applied.res.stderr}`);
  assert.equal(applied.json.status, 'removed');
  assert.equal(applied.json.branchRetained, false, `merged branch must be safely deleted: ${applied.res.stdout}`);
  assert.notEqual(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'merged branch must be deleted with -d');
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/branch -D/.test(call), `safe deletion must never use -D: ${call}`);
  }
});

// ===========================================================================
// Case 2 — recovery/security: FAIL, missing model, pending review retained
// ===========================================================================

test('case 2a — a task with no approval (FAIL/pending review) is retained, no deletion', () => {
  const fx = makeFixture('c2a');
  fs.writeFileSync(path.join(fx.src, 'work.txt'), 'fail work\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone (FAIL)']);
  const receiptPath = landTask(fx, ['work.txt']);
  checkpoint(fx.dst);
  const headBefore = headOf(fx.src);

  const { shimDir, logFile } = makeGitLogger(fx.base);
  const missing = path.join(fx.base, 'receipts', 'does-not-exist.json');
  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', missing], { env: shimEnv(shimDir) });

  assert.notEqual(res.status, 0, `missing approval must not succeed: ${res.stdout}`);
  assert.equal(json.status, 'retained', `must retain: ${res.stdout}`);
  assert.ok(typeof json.reason === 'string' && json.reason.length > 0, 'must carry a named reason');
  assert.ok(fs.existsSync(fx.src), 'task worktree must be retained');
  assert.equal(headOf(fx.src), headBefore, 'task history must be intact');
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'task branch must be retained');
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/worktree remove/.test(call), `retained task must never invoke removal: ${call}`);
  }
});

test('case 2b — empty executorModel is refused and the task is retained', () => {
  const fx = makeFixture('c2b');
  fs.writeFileSync(path.join(fx.src, 'work.txt'), 'fail work\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone (missing model)']);
  const receiptPath = landTask(fx, ['work.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath, { executorModel: '' });

  const { shimDir, logFile } = makeGitLogger(fx.base);
  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath], { env: shimEnv(shimDir) });
  assert.notEqual(res.status, 0, 'empty executorModel must refuse');
  assert.equal(json.status, 'retained');
  assert.ok(fs.existsSync(fx.src), 'task worktree must be retained');
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0);
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/worktree remove/.test(call), `missing model must never invoke removal: ${call}`);
  }
});

test('case 2c — a non-Approved verdict and same-model review are refused, task retained', () => {
  for (const [label, override] of [
    ['rejected', { verdict: 'Rejected' }],
    ['same-model', { reviewerModel: 'unic-sonnet' }],
  ]) {
    const fx = makeFixture(`c2c-${label}`);
    fs.writeFileSync(path.join(fx.src, 'work.txt'), 'pending review\n');
    git(fx.src, ['add', '-A']);
    git(fx.src, ['commit', '-qm', 'milestone (pending review)']);
    const receiptPath = landTask(fx, ['work.txt']);
    checkpoint(fx.dst);
    const approvalPath = writeApproval(fx, receiptPath, override);

    const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath]);
    assert.notEqual(res.status, 0, `${label} must refuse: ${res.stdout}`);
    assert.equal(json.status, 'retained', `${label} must retain`);
    assert.ok(fs.existsSync(fx.src), `${label} must retain the task worktree`);
    assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
      `${label} must retain the task branch`);
  }
});

// ===========================================================================
// Case 3 — security edge: unrelated / dirty / active / locked / unmerged
// ===========================================================================

test('case 3a — a tree dirty vs the receipt snapshot is retained, no mutation', () => {
  const fx = makeFixture('c3a');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);

  // Intervening content after the receipt → dirty vs sourceSnapshotTree.
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature EDITED later\n');
  const headBefore = headOf(fx.src);

  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
  assert.equal(res.status, 0, `dirty retention is a named result: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `dirty tree must retain: ${res.stdout}`);
  assert.match(String(json.reason), /dirty|snapshot/i, `reason must name the dirtiness: ${json.reason}`);
  assert.ok(fs.existsSync(fx.src), 'dirty task worktree must be retained');
  assert.equal(headOf(fx.src), headBefore);
  assert.equal(fs.readFileSync(path.join(fx.src, 'feature.txt'), 'utf8'), 'feature EDITED later\n');
});

test('case 3b — a locked task worktree is retained', () => {
  const fx = makeFixture('c3b');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);

  git(fx.common, ['worktree', 'lock', fx.src]);
  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
  assert.equal(res.status, 0, `locked retention is a named result: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained');
  assert.match(String(json.reason), /lock/i, `reason must name the lock: ${json.reason}`);
  assert.ok(fs.existsSync(fx.src), 'locked task worktree must be retained');
  gitTry(fx.common, ['worktree', 'unlock', fx.src]);
});

test('case 3c — an active run cursor in the task worktree is retained', () => {
  const fx = makeFixture('c3c');
  fs.mkdirSync(path.join(fx.src, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(fx.src, 'docs', 'AI_HANDOFF', 'RUN.md'), 'Command: handoff-fullstack\nPhase: implement\nNext: keep going\n');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['docs/AI_HANDOFF/RUN.md', 'feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);

  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
  assert.equal(res.status, 0, `active retention is a named result: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained');
  assert.match(String(json.reason), /active/i, `reason must name the active run: ${json.reason}`);
  assert.ok(fs.existsSync(fx.src), 'active task worktree must be retained');
});

test('case 3d — unrelated worktrees and their bytes/refs are never touched', () => {
  const fx = makeFixture('c3d');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);

  const keep1 = path.join(fx.base, 'wt-keep-1');
  const keep2 = path.join(fx.base, 'wt-keep-2');
  git(fx.common, ['worktree', 'add', '-q', '-b', 'explore/one', keep1, fx.baseCommit]);
  git(fx.common, ['worktree', 'add', '-q', '-b', 'explore/two', keep2, fx.baseCommit]);
  fs.writeFileSync(path.join(keep1, 'a.md'), 'one\n');
  fs.writeFileSync(path.join(keep2, 'b.md'), 'two\n');
  const before1 = treeBytes(keep1);
  const before2 = treeBytes(keep2);

  const { res } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
  assert.equal(res.status, 0, `cleanup must succeed: ${res.stdout}${res.stderr}`);
  assert.ok(!fs.existsSync(fx.src), 'the receipted task worktree is removed');
  assertBytesEqual(before1, treeBytes(keep1), 'unrelated worktree 1 must be untouched');
  assertBytesEqual(before2, treeBytes(keep2), 'unrelated worktree 2 must be untouched');
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', 'refs/heads/explore/one']).status, 0);
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', 'refs/heads/explore/two']).status, 0);
});

// ===========================================================================
// Case 4 — boundary/concurrency: stale / mismatched / tampered authority
// ===========================================================================

test('case 4a — tampered receipt, sha mismatch, result-tree mismatch refuse exit 2 with no mutation', () => {
  const fx = makeFixture('c4a');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const dstBefore = treeBytes(fx.dst);
  const goodApproval = writeApproval(fx, receiptPath);

  const cases = [];
  // (i) tampered receipt → sha mismatch.
  const tamperedReceipt = path.join(fx.base, 'receipts', 'tampered.json');
  const body = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  fs.writeFileSync(tamperedReceipt, JSON.stringify({ ...body, resultTree: '0'.repeat(40) }, null, 2));
  cases.push(['tampered-receipt', tamperedReceipt, goodApproval, 2]);

  // (ii) approval sha mismatch.
  cases.push(['sha-mismatch', receiptPath, writeApproval(fx, receiptPath, { receiptSha256: 'deadbeef' }), 2]);
  // (iii) reviewedResultTree mismatch.
  cases.push(['result-mismatch', receiptPath, writeApproval(fx, receiptPath, { reviewedResultTree: '1'.repeat(40) }), 2]);
  // (iv) taskId mismatch vs receipt.
  cases.push(['task-mismatch', receiptPath, writeApproval(fx, receiptPath, { taskId: 'TASK-C97-999' }), 2]);

  for (const [label, rcpt, appr, code] of cases) {
    const { res, json } = cleanupJson(['--receipt', rcpt, '--approval', appr, '--apply']);
    assert.equal(res.status, code, `${label} must exit ${code}: ${res.stdout}${res.stderr}`);
    assert.equal(json.status, 'retained', `${label} must retain: ${res.stdout}`);
    assert.ok(fs.existsSync(fx.src), `${label} must not remove the task`);
  }
  assertBytesEqual(dstBefore, treeBytes(fx.dst), 'invalid authority must not mutate the destination');
});

test('case 4b — a source whose HEAD changed after the receipt is retained (stale state)', () => {
  const fx = makeFixture('c4b');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);

  // Intervening commit → source HEAD no longer matches the receipt.
  fs.writeFileSync(path.join(fx.src, 'extra.txt'), 'extra\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'intervening commit']);

  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
  assert.equal(res.status, 0, `stale retention is a named result: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `stale source must retain: ${res.stdout}`);
  assert.ok(fs.existsSync(fx.src), 'stale task worktree must be retained');
});

// ===========================================================================
// Case 5 — error/integration: removal failure, checkpoint identity, help, shipping
// ===========================================================================

test('case 5a — a removal failure exits 1, retains the branch, and never force-deletes', () => {
  const fx = makeFixture('c5a');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);

  // Inject a git failure specifically on `worktree remove`.
  const { shimDir, logFile } = makeGitLogger(fx.base, 'worktree remove');
  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply'], { env: shimEnv(shimDir) });

  assert.equal(res.status, 1, `failed removal must exit 1: ${res.stdout}${res.stderr}`);
  assert.match(String(json.reason), /remov|fail/i, `reason must name the failure: ${json.reason}`);
  assert.ok(fs.existsSync(fx.src), 'failed removal must retain the worktree');
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'failed removal must retain the branch');
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/--force/.test(call), `cleanup must never use --force: ${call}`);
  }
});

test('case 5b — receipt changedPaths blobs match the destination HEAD after the checkpoint', () => {
  const fx = makeFixture('c5b');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature bytes\n');
  fs.writeFileSync(path.join(fx.src, 'second.txt'), 'second bytes\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt', 'second.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));

  // The checkpoint committed the landed delta; the receipt's changedPaths blobs
  // must be present in destination HEAD (no blind whole-tree equality).
  for (const p of receipt.changedPaths) {
    const inResult = git(fx.dst, ['ls-tree', '-z', receipt.resultTree, '--', p]);
    const inHead = git(fx.dst, ['ls-tree', '-z', 'HEAD', '--', p]);
    assert.equal(inHead, inResult, `destination HEAD blob for ${p} must equal the receipt result blob`);
  }

  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath]);
  assert.equal(res.status, 0, `eligible dry-run must exit 0: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'eligible', `must be eligible at dry-run: ${res.stdout}`);
});

test('case 5c — a later edit of a receipted path retains with reason destination-path-changed', () => {
  const fx = makeFixture('c5c');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);

  // A later landing edits the same path so the destination blob differs.
  fs.writeFileSync(path.join(fx.dst, 'feature.txt'), 'feature EDITED by a later landing\n');
  checkpoint(fx.dst, 'checkpoint: later edit');

  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
  assert.equal(res.status, 0, `destination-path-changed retention is a named result: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `changed destination path must retain: ${res.stdout}`);
  assert.equal(json.reason, 'destination-path-changed', `reason must be exactly destination-path-changed: ${json.reason}`);
  assert.ok(fs.existsSync(fx.src), 'task worktree must be retained');
});

test('case 5d — --help exits 0 and mutates nothing', () => {
  const res = cleanup(['--help']);
  assert.equal(res.status, 0, `--help must exit 0: ${res.stderr}`);
  const out = `${res.stdout}${res.stderr}`;
  assert.match(out, /receipt/i);
  assert.match(out, /approval/i);
  assert.match(out, /cleanup-task-worktree/);
});

test('case 5e — helper ships: manifest entry, byte-identical twin, shared command contracts', () => {
  const manifest = fs.readFileSync(MANIFEST, 'utf8');
  assert.match(manifest, /ukit-index-cleanup-task-worktree-script/, 'manifest must declare the cleanup helper');
  assert.match(manifest, /sourceTemplate:\s*\.claude\/ukit\/index\/cleanup-task-worktree\.mjs/);
  assert.match(manifest, /targetPath:\s*\.claude\/ukit\/index\/cleanup-task-worktree\.mjs/);

  const active = path.join(ROOT, '.claude', 'ukit', 'index', 'cleanup-task-worktree.mjs');
  if (fs.existsSync(active)) {
    assert.ok(fs.readFileSync(CLEANUP).equals(fs.readFileSync(active)), 'installed twin must be byte-identical');
  }
  for (const rel of COMMAND_DOCS) {
    const body = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (/handoff-clear|fullstack|implement/.test(rel)) {
      assert.match(body, /cleanup-task-worktree\.mjs/, `${rel} must invoke the shared cleanup helper`);
    }
  }
});

// ===========================================================================
// Case 6 — regression/static: no destructive samples remain; predicate present
// ===========================================================================

test('case 6 — no --force or branch -D in any shipped/active handoff command; retained-reason predicate present', () => {
  for (const rel of COMMAND_DOCS) {
    const body = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/--force/.test(body), `${rel} must contain no --force sample`);
    assert.ok(!/branch -D/.test(body), `${rel} must contain no branch -D sample`);
    assert.match(body, /retained-reason report/, `${rel} must state the retained-reason predicate`);
  }
});

test('case 6b — the final-gate assertions use the retained-reason predicate, not only-main/empty-branch', () => {
  for (const rel of [
    'template_project/.claude/commands/ukit/handoff-fullstack.md',
    '.claude/commands/ukit/handoff-fullstack.md',
    'template_project/.claude/commands/ukit/handoff-implement.md',
    '.claude/commands/ukit/handoff-implement.md',
  ]) {
    const body = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/must show only main worktree/i.test(body), `${rel} must not keep the only-main assertion`);
    assert.ok(!/must show ONLY main worktree/i.test(body), `${rel} must not keep the only-main assertion`);
    assert.ok(!/grep handoff\s*#\s*must be empty/i.test(body), `${rel} must not keep the empty-branch assertion`);
    assert.ok(!/grep handoff\s*#\s*must be EMPTY/i.test(body), `${rel} must not keep the empty-branch assertion`);
  }
});

// ===========================================================================
// Case 7 — security/authority: self-authored authority refused; snapshot-identical removes
// ===========================================================================

test('case 7a — a receipt or approval inside the source worktree is refused (self-authored authority)', () => {
  const fx = makeFixture('c7a');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);

  // Approval written INSIDE the source worktree — an executor self-authoring
  // authority in its own tree must be refused.
  const insideApproval = path.join(fx.src, 'approval.json');
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  fs.writeFileSync(insideApproval, JSON.stringify({
    schemaVersion: 1,
    taskId: receipt.taskId,
    receiptSha256: sha256File(receiptPath),
    verdict: 'Approved',
    executorModel: 'unic-sonnet',
    reviewerModel: 'unic-smart',
    reviewedResultTree: receipt.resultTree,
  }, null, 2));

  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', insideApproval, '--apply']);
  assert.equal(res.status, 2, `self-authored approval must exit 2: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `must retain: ${res.stdout}`);
  assert.ok(fs.existsSync(fx.src), 'self-authored authority must not remove the task');
});

test('case 7d — an approval inside a DESTINATION changed path is refused (changed set is destination-relative)', () => {
  const fx = makeFixture('c7d');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']); // changedPaths = ['feature.txt']
  checkpoint(fx.dst);
  const before = headOf(fx.src);

  // The receipt changedPaths are DESTINATION-relative. An approval placed at the
  // changed path inside the destination worktree must be refused — the changed
  // set is resolved against destinationRoot, not sourceRoot.
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  const dstChangedApproval = path.join(fx.dst, 'feature.txt');
  fs.writeFileSync(dstChangedApproval, JSON.stringify({
    schemaVersion: 1,
    taskId: receipt.taskId,
    receiptSha256: sha256File(receiptPath),
    verdict: 'Approved',
    executorModel: 'unic-sonnet',
    reviewerModel: 'unic-smart',
    reviewedResultTree: receipt.resultTree,
  }, null, 2));

  const { shimDir, logFile } = makeGitLogger(fx.base);
  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', dstChangedApproval, '--apply'], { env: shimEnv(shimDir) });

  assert.equal(res.status, 2, `approval inside a destination changed path must exit 2: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `must retain: ${res.stdout}`);
  // Apply-no-removal: source worktree, branch and history all preserved.
  assert.ok(fs.existsSync(fx.src), 'task worktree must be preserved');
  assert.equal(headOf(fx.src), before, 'task history must be preserved');
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'task branch must be preserved');
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/worktree remove/.test(call), `refused authority must never invoke removal: ${call}`);
  }
});

test('case 7e — a receipt inside a DESTINATION changed path is refused, no removal', () => {
  const fx = makeFixture('c7e');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const goodApproval = writeApproval(fx, receiptPath);
  const before = headOf(fx.src);

  // Copy the valid receipt to the receipted changed path inside the destination;
  // a receipt living in the changed set is not an authority location.
  const dstChangedReceipt = path.join(fx.dst, 'feature.txt');
  fs.copyFileSync(receiptPath, dstChangedReceipt);

  const { shimDir, logFile } = makeGitLogger(fx.base);
  const { res, json } = cleanupJson(['--receipt', dstChangedReceipt, '--approval', goodApproval, '--apply'], { env: shimEnv(shimDir) });

  assert.equal(res.status, 2, `receipt inside a destination changed path must exit 2: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `must retain: ${res.stdout}`);
  assert.ok(fs.existsSync(fx.src), 'task worktree must be preserved');
  assert.equal(headOf(fx.src), before, 'task history must be preserved');
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'task branch must be preserved');
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/worktree remove/.test(call), `refused authority must never invoke removal: ${call}`);
  }
});

// A `..`-prefixed changed path is a LEGAL repo-relative name (`..hidden.txt`),
// not a parent escape. A naive `!rel.startsWith('..')` containment test wrongly
// treats it as outside the root, so an authority file placed at that changed path
// silently bypasses the changed-set check (review F2).
function writeRawApproval(file, receiptPath, receipt) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    schemaVersion: 1,
    taskId: receipt.taskId,
    receiptSha256: sha256File(receiptPath),
    verdict: 'Approved',
    executorModel: 'unic-sonnet',
    reviewerModel: 'unic-smart',
    reviewedResultTree: receipt.resultTree,
  }, null, 2));
  return file;
}

test('case 7f — an approval at a dot-dot-prefixed destination changed path is refused, no removal', () => {
  const fx = makeFixture('c7f');
  fs.writeFileSync(path.join(fx.src, '..hidden.txt'), 'dotted\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: dotted']);
  const receiptPath = landTask(fx, ['..hidden.txt']); // changedPaths = ['..hidden.txt']
  checkpoint(fx.dst);
  const before = headOf(fx.src);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  assert.deepEqual(receipt.changedPaths, ['..hidden.txt'], 'the dotted path is a legal changed path');

  // Approval at the changed path inside the destination — must be refused even
  // though the name starts with '..' (it is NOT a parent-directory escape).
  const dottedApproval = writeRawApproval(path.join(fx.dst, '..hidden.txt'), receiptPath, receipt);

  const { shimDir, logFile } = makeGitLogger(fx.base);
  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', dottedApproval, '--apply'], { env: shimEnv(shimDir) });

  assert.equal(res.status, 2, `dotted destination changed path must exit 2: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `must retain: ${res.stdout}`);
  assert.ok(fs.existsSync(fx.src), 'task worktree must be preserved');
  assert.equal(headOf(fx.src), before, 'task history must be preserved');
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'task branch must be preserved');
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/worktree remove/.test(call), `refused authority must never invoke removal: ${call}`);
  }
});

test('case 7g — a receipt at a dot-dot-prefixed destination changed path is refused, no removal', () => {
  const fx = makeFixture('c7g');
  fs.writeFileSync(path.join(fx.src, '..receipt.txt'), 'dotted\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: dotted']);
  const receiptPath = landTask(fx, ['..receipt.txt']);
  checkpoint(fx.dst);
  const before = headOf(fx.src);

  // Receipt copied to the dotted changed path inside the destination.
  const dottedReceipt = path.join(fx.dst, '..receipt.txt');
  fs.copyFileSync(receiptPath, dottedReceipt);
  const receipt = JSON.parse(fs.readFileSync(dottedReceipt, 'utf8'));
  const approvalPath = writeRawApproval(path.join(fx.base, 'receipts', 'approval-dotted.json'), dottedReceipt, receipt);

  const { shimDir, logFile } = makeGitLogger(fx.base);
  const { res, json } = cleanupJson(['--receipt', dottedReceipt, '--approval', approvalPath, '--apply'], { env: shimEnv(shimDir) });

  assert.equal(res.status, 2, `dotted destination changed receipt must exit 2: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `must retain: ${res.stdout}`);
  assert.ok(fs.existsSync(fx.src), 'task worktree must be preserved');
  assert.equal(headOf(fx.src), before, 'task history must be preserved');
  assert.equal(gitTry(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]).status, 0,
    'task branch must be preserved');
  for (const call of loggedCalls(logFile)) {
    assert.ok(!/worktree remove/.test(call), `refused authority must never invoke removal: ${call}`);
  }
});

test('case 7b — a snapshot-identical clean milestone tree removes without --force', () => {
  const fx = makeFixture('c7b');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: final clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));

  // The source worktree is Git-clean and its recomputed tree equals the receipt
  // source snapshot — `git worktree remove` succeeds with no --force.
  assert.equal(git(fx.src, ['status', '--porcelain']), '', 'source must be Git-clean');
  assert.equal(worktreeTree(fx.src, tmp), receipt.sourceSnapshotTree, 'source must equal the receipt snapshot');

  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
  assert.equal(res.status, 0, `snapshot-identical clean tree must remove: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'removed', `must report removed: ${res.stdout}`);
  assert.ok(!fs.existsSync(fx.src), 'clean snapshot-identical worktree must be removed');
});

test('case 7c — a dirty-vs-snapshot tree is retained, never forced', () => {
  const fx = makeFixture('c7c');
  fs.writeFileSync(path.join(fx.src, 'feature.txt'), 'feature\n');
  git(fx.src, ['add', '-A']);
  git(fx.src, ['commit', '-qm', 'milestone: clean']);
  const receiptPath = landTask(fx, ['feature.txt']);
  checkpoint(fx.dst);
  const approvalPath = writeApproval(fx, receiptPath);

  // Untracked, nonignored content diverges from the snapshot.
  fs.writeFileSync(path.join(fx.src, 'scratch.txt'), 'unreported\n');

  const { res, json } = cleanupJson(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
  assert.equal(res.status, 0, `dirty retention is a named result: ${res.stdout}${res.stderr}`);
  assert.equal(json.status, 'retained', `dirty tree must retain: ${res.stdout}`);
  assert.ok(fs.existsSync(fx.src), 'dirty tree must never be force-removed');
  assert.ok(fs.existsSync(path.join(fx.src, 'scratch.txt')), 'unreported bytes must survive');
});
