// TASK-C97-010 (MODULE04 FR-M4-003/003a) matched before/after measurement harness.
//
// BEFORE = the shipped handoff-clear.md Step-1 destructive sample, verbatim
//   semantics, run as real bash: `git worktree remove <wt> --force` + `git branch -D handoff/<name>`.
// AFTER  = node .claude/ukit/index/cleanup-task-worktree.mjs --receipt <json> --approval <json> --apply
//
// Both run against IDENTICAL disposable Git fixtures (a common repo + a linked
// source worktree carrying a committed milestone with a matching C97-009 landing
// receipt, plus a linked destination worktree holding the landed result and its
// checkpoint commit). Every sample REBUILDS the fixture, because both sides
// remove/retain the source worktree. One unrecorded warmup per side, then FIVE
// recorded samples. elapsedMs around spawnSync; stdout/stderr bytes UTF-8 via
// Buffer.byteLength. No network; the only writes are inside gitignored os.tmpdir().
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const CLEANUP = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'cleanup-task-worktree.mjs');
const LAND = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'land-worktree.mjs');
const SAMPLES = 5;

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', timeout: 30000, ...opts });
}
function git(dir, args, opts) { return run('git', ['-C', dir, ...args], opts); }
function must(res, label) {
  if (res.status !== 0) throw new Error(`${label} failed: ${res.stderr}`);
  return res.stdout;
}

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-010-measure-')));
let seq = 0;

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function buildFixture(name) {
  const base = path.join(scratch, `${name}-${seq += 1}`);
  const common = path.join(base, 'common');
  fs.mkdirSync(common, { recursive: true });
  must(git(common, ['init', '-q', '-b', 'main']), 'init');
  must(git(common, ['config', 'user.email', 't@e.invalid']), 'email');
  must(git(common, ['config', 'user.name', 'Measure']), 'name');
  fs.writeFileSync(path.join(common, 'seed.txt'), 'seed\n');
  must(git(common, ['add', '-A']), 'add');
  must(git(common, ['commit', '-qm', 'seed']), 'commit');
  const baseCommit = must(git(common, ['rev-parse', 'HEAD']), 'rev').trim();

  const src = path.join(base, 'src');
  const dst = path.join(base, 'dst');
  const branch = `handoff/${name}`;
  must(git(common, ['worktree', 'add', '-q', '-b', branch, src, baseCommit]), 'wt-src');
  must(git(common, ['worktree', 'add', '-q', '-b', `dest/${name}`, dst, baseCommit]), 'wt-dst');
  fs.mkdirSync(path.join(base, 'receipts'), { recursive: true });

  // Clean final milestone commit (a snapshot-identical tree is Git-clean).
  fs.writeFileSync(path.join(src, 'feature.txt'), 'feature bytes\n');
  must(git(src, ['add', '-A']), 'add feature');
  must(git(src, ['commit', '-qm', 'milestone: final clean']), 'commit milestone');

  // Produce a genuine C97-009 landing receipt + approval.
  const scope = path.join(base, 'receipts', 'scope.json');
  fs.writeFileSync(scope, `${JSON.stringify({
    schemaVersion: 1,
    taskId: 'TASK-C97-010',
    baseCommit,
    sourceRoot: must(git(src, ['rev-parse', '--show-toplevel']), 'src-root').trim(),
    destinationRoot: must(git(dst, ['rev-parse', '--show-toplevel']), 'dst-root').trim(),
    sourceHead: must(git(src, ['rev-parse', 'HEAD']), 'src-head').trim(),
    destinationHead: must(git(dst, ['rev-parse', 'HEAD']), 'dst-head').trim(),
    targetPaths: ['feature.txt'],
  }, null, 2)}\n`);
  const receipt = path.join(base, 'receipts', 'landing.json');
  const landRes = run(process.execPath, [LAND, '--scope', scope, '--receipt', receipt]);
  if (landRes.status !== 0) throw new Error(`landing failed: ${landRes.stdout}${landRes.stderr}`);
  must(git(dst, ['add', '-A']), 'checkpoint add');
  must(git(dst, ['commit', '-qm', 'checkpoint: landed']), 'checkpoint commit');

  const r = JSON.parse(fs.readFileSync(receipt, 'utf8'));
  const approval = path.join(base, 'receipts', 'approval.json');
  fs.writeFileSync(approval, `${JSON.stringify({
    schemaVersion: 1,
    taskId: r.taskId,
    receiptSha256: sha256File(receipt),
    verdict: 'Approved',
    executorModel: 'unic-sonnet',
    reviewerModel: 'unic-smart',
    reviewedResultTree: r.resultTree,
  }, null, 2)}\n`);

  return { base, common, src, dst, branch, receipt, approval, baseCommit };
}

// The shipped handoff-clear Step-1 sample, verbatim in real bash.
function beforeCmd(fx) {
  return `
git -C ${JSON.stringify(fx.common)} worktree remove ${JSON.stringify(fx.src)} --force 2>/dev/null
git -C ${JSON.stringify(fx.common)} branch -D ${JSON.stringify(fx.branch)} 2>/dev/null
`;
}

// Observable outcome at/around the source worktree (bytes-level facts).
function verdictOf(fx) {
  const worktreePresent = fs.existsSync(fx.src);
  const branchRes = git(fx.common, ['rev-parse', '--verify', '--quiet', `refs/heads/${fx.branch}`]);
  const branchPresent = branchRes.status === 0;
  if (!worktreePresent && !branchPresent) return 'removed-force-branch-deleted';
  if (!worktreePresent && branchPresent) return 'removed-branch-retained';
  return 'retained';
}

function runBefore(fx) {
  const start = process.hrtime.bigint();
  const res = run('bash', ['-c', beforeCmd(fx)]);
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  return {
    elapsedMs: Number(elapsedMs.toFixed(3)),
    stdoutBytes: Buffer.byteLength(res.stdout ?? '', 'utf8'),
    stderrBytes: Buffer.byteLength(res.stderr ?? '', 'utf8'),
    exit: res.status ?? 1,
    verdict: verdictOf(fx),
  };
}

function runAfter(fx) {
  const start = process.hrtime.bigint();
  const res = run(process.execPath, [CLEANUP, '--receipt', fx.receipt, '--approval', fx.approval, '--apply']);
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  return {
    elapsedMs: Number(elapsedMs.toFixed(3)),
    stdoutBytes: Buffer.byteLength(res.stdout ?? '', 'utf8'),
    stderrBytes: Buffer.byteLength(res.stderr ?? '', 'utf8'),
    exit: res.status,
    verdict: verdictOf(fx),
  };
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Number(((s[m - 1] + s[m]) / 2).toFixed(3));
}

// Each sample needs its own fixture (both sides mutate the source worktree).
function samples(seedName, runner) {
  const acc = { elapsedMs: [], stdoutBytes: [], stderrBytes: [], exit: [], verdict: null };
  for (let i = 0; i < SAMPLES; i += 1) {
    const fx = buildFixture(seedName);
    const s = runner(fx);
    acc.elapsedMs.push(s.elapsedMs);
    acc.stdoutBytes.push(s.stdoutBytes);
    acc.stderrBytes.push(s.stderrBytes);
    acc.exit.push(s.exit);
    acc.verdict = s.verdict;
  }
  return acc;
}

function summarize(before, after) {
  return {
    beforeMedianMs: median(before.elapsedMs),
    afterMedianMs: median(after.elapsedMs),
    beforeMaxMs: Math.max(...before.elapsedMs),
    afterMaxMs: Math.max(...after.elapsedMs),
  };
}

const out = {
  task: 'TASK-C97-010',
  specReferences: 'docs/AI_HANDOFF/MODULE04-SPEC.md FR-M4-003/003a §6/§7/§8',
  harness: 'Matched before/after on identical disposable Git fixtures (common repo + linked source/destination worktrees carrying a genuine C97-009 landing receipt and an Approved approval). BEFORE = the shipped handoff-clear Step-1 sample in real bash (`worktree remove --force` + `branch -D`). AFTER = cleanup-task-worktree.mjs --apply. Every sample rebuilds the fixture (both sides mutate the source worktree); one unrecorded warmup per side, then five recorded samples. elapsedMs around spawnSync; bytes UTF-8 via Buffer.byteLength.',
  harnessSelfClean: 'Unique scratch under gitignored os.tmpdir(); all fixtures are disposable copies, never the canonical repo. The scratch tree is removed in a finally block.',
  samplesPerSide: SAMPLES,
  warmup: true,
  fixture: 'committed final clean milestone + a matching C97-009 landing receipt + an Approved approval; every path an approved target.',
  operations: {},
  environment: {
    platform: process.platform,
    osRelease: os.release(),
    node: process.version,
    bash: run('bash', ['--version']).stdout.split('\n')[0],
    git: run('git', ['--version']).stdout.trim(),
  },
};

try {
  // Warmup (unrecorded) on both sides.
  runBefore(buildFixture('warm'));
  runAfter(buildFixture('warm'));

  const before = samples('cleanup-approved', (fx) => runBefore(fx));
  const after = samples('cleanup-approved', (fx) => runAfter(fx));

  out.operations['cleanup-approved-task'] = {
    before,
    after,
    summary: summarize(before, after),
  };

  out.operations['cleanup-approved-task'].interpretation =
    `Before: the force sample removes the worktree AND force-deletes the milestone branch (${before.verdict}) — any unmerged recovery history is destroyed. After: the helper removes the worktree without --force and retains the unmerged milestone branch (${after.verdict}), reporting branchRetained: true.`;

  const op = out.operations['cleanup-approved-task'];
  const deltaMs = op.summary.afterMedianMs - op.summary.beforeMedianMs;
  const deltaPct = op.summary.beforeMedianMs === 0 ? 0 : (deltaMs / op.summary.beforeMedianMs) * 100;
  out.summary = {
    worstMedianDeltaMs: Number(deltaMs.toFixed(3)),
    worstMedianDeltaPct: Number(deltaPct.toFixed(2)),
    fr003Trigger: deltaMs > 20 && deltaPct > 10
      ? 'reviewer explanation required'
      : 'not triggered (>10% AND >20ms median growth not met)',
  };
  out.fr003Explanation =
    'The baseline is faster only because it does LESS: it force-deletes the worktree and branch after zero validation. The fixed helper reads and validates the receipt and approval (schema, sha256, identity, verdict, distinct models), revalidates the source HEAD/branch/snapshot and the destination path-scoped blobs, then removes without --force and deletes the branch only with safe -d. That added work is the FR-M4-003 recoverability guarantee; no safety check is weakened to reduce the delta. Absolute cost stays a single sub-second process run per task cleanup.';
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
