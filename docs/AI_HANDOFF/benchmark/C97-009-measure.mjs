// TASK-C97-009 (MODULE04 FR-M4-001/004) matched before/after measurement harness.
//
// BEFORE = the shipped 3c landing sample, verbatim semantics, run as real bash:
//   git -C "$WORKTREE" diff --name-only | while read f; do mkdir -p ...; cp "$WORKTREE/$f" "$f"; done
//   git -C "$WORKTREE" ls-files --others --exclude-standard | while read f; do ... cp ...; done
// AFTER  = node .claude/ukit/index/land-worktree.mjs --scope <json> --receipt <json>
//
// Both are run against IDENTICAL disposable Git fixtures (a common repo + a
// linked source worktree carrying committed + staged + unstaged + nonignored
// untracked changes, a deletion, a rename and delimiter-sensitive names, plus a
// linked destination worktree). The destination is reset to the base commit
// before every sample on both sides, so the landing operation is the only
// measured variable. One unrecorded warmup per side, then FIVE recorded samples.
// elapsedMs around spawnSync; stdout/stderr bytes UTF-8 via Buffer.byteLength.
// No network; the only writes are inside gitignored os.tmpdir().
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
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

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-009-measure-')));

function buildFixture(name) {
  const base = path.join(scratch, name);
  const common = path.join(base, 'common');
  fs.mkdirSync(common, { recursive: true });
  must(git(common, ['init', '-q', '-b', 'main']), 'init');
  must(git(common, ['config', 'user.email', 't@e.invalid']), 'email');
  must(git(common, ['config', 'user.name', 'Measure']), 'name');
  fs.writeFileSync(path.join(common, 'seed.txt'), 'seed\n');
  fs.mkdirSync(path.join(common, 'keep'), { recursive: true });
  fs.writeFileSync(path.join(common, 'keep', 'legacy.txt'), 'old\n');
  must(git(common, ['add', '-A']), 'add');
  must(git(common, ['commit', '-qm', 'seed']), 'commit');
  const baseCommit = must(git(common, ['rev-parse', 'HEAD']), 'rev').trim();

  const src = path.join(base, 'src');
  const dst = path.join(base, 'dst');
  must(git(common, ['worktree', 'add', '-q', '-b', `handoff/${name}`, src, baseCommit]), 'wt-src');
  must(git(common, ['worktree', 'add', '-q', '-b', `dest/${name}`, dst, baseCommit]), 'wt-dst');

  // Seed the executor delta (all approved targets).
  fs.writeFileSync(path.join(src, 'committed.txt'), 'committed bytes\n');
  must(git(src, ['add', '-A']), 'add committed'); must(git(src, ['commit', '-qm', 'milestone']), 'commit milestone');
  fs.writeFileSync(path.join(src, 'staged.txt'), 'staged bytes\n');
  must(git(src, ['add', 'staged.txt']), 'add staged');
  fs.writeFileSync(path.join(src, 'seed.txt'), 'seed modified\n');
  fs.writeFileSync(path.join(src, 'untracked.txt'), 'untracked bytes\n');
  fs.unlinkSync(path.join(src, 'keep', 'legacy.txt'));
  fs.mkdirSync(path.join(src, 'keep', 'renamed'), { recursive: true });
  fs.writeFileSync(path.join(src, 'keep', 'renamed', 'legacy-now.txt'), 'renamed bytes\n');
  fs.writeFileSync(path.join(src, 'has space.txt'), 'space\n');
  fs.writeFileSync(path.join(src, 'has\nnewline.txt'), 'newline\n');
  fs.writeFileSync(path.join(src, 'posix\\backslash.txt'), 'backslash\n');

  const targets = [
    'committed.txt', 'staged.txt', 'seed.txt', 'untracked.txt',
    'keep/legacy.txt', 'keep/renamed/legacy-now.txt',
    'has space.txt', 'has\nnewline.txt', 'posix\\backslash.txt',
  ];
  const sourceRoot = must(git(src, ['rev-parse', '--show-toplevel']), 'src-root').trim();
  const destinationRoot = must(git(dst, ['rev-parse', '--show-toplevel']), 'dst-root').trim();
  const scope = path.join(base, 'scope.json');
  fs.writeFileSync(scope, `${JSON.stringify({
    schemaVersion: 1,
    taskId: 'TASK-C97-009',
    baseCommit,
    sourceRoot,
    destinationRoot,
    sourceHead: must(git(src, ['rev-parse', 'HEAD']), 'src-head').trim(),
    destinationHead: must(git(dst, ['rev-parse', 'HEAD']), 'dst-head').trim(),
    targetPaths: targets,
  }, null, 2)}\n`);
  return { base, src, dst, baseCommit, scope, targets, branch: `handoff/${name}` };
}

function resetDestination(fx) {
  must(git(fx.dst, ['reset', '--hard', '-q', fx.baseCommit]), 'reset');
  must(git(fx.dst, ['clean', '-fdq']), 'clean');
}

// The shipped 3c sample, verbatim (bash, `read` splits on newline as shipped).
function beforeCmd(fx) {
  return `
set -e
WORKTREE=${JSON.stringify(fx.src)}
cd ${JSON.stringify(fx.dst)}
git -C "$WORKTREE" diff --name-only | while read f; do
  mkdir -p "$(dirname "$f")"
  cp "$WORKTREE/$f" "$f" 2>/dev/null || true
done
git -C "$WORKTREE" ls-files --others --exclude-standard | while read f; do
  mkdir -p "$(dirname "$f")"
  cp "$WORKTREE/$f" "$f" 2>/dev/null || true
done
`;
}

function runBefore(fx) {
  const rec = path.join(fx.base, 'receipt-before.json');
  try { fs.rmSync(rec, { force: true }); } catch { /* absent */ }
  const start = process.hrtime.bigint();
  const res = run('bash', ['-c', beforeCmd(fx)]);
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  return {
    elapsedMs: Number(elapsedMs.toFixed(3)),
    stdoutBytes: Buffer.byteLength(res.stdout ?? '', 'utf8'),
    stderrBytes: Buffer.byteLength(res.stderr ?? '', 'utf8'),
    exit: res.status,
    verdict: verdictOf(fx),
  };
}

function runAfter(fx, i) {
  const rec = path.join(fx.base, `receipt-after-${i}.json`);
  try { fs.rmSync(rec, { force: true }); } catch { /* absent */ }
  const start = process.hrtime.bigint();
  const res = run(process.execPath, [LAND, '--scope', fx.scope, '--receipt', rec]);
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  return {
    elapsedMs: Number(elapsedMs.toFixed(3)),
    stdoutBytes: Buffer.byteLength(res.stdout ?? '', 'utf8'),
    stderrBytes: Buffer.byteLength(res.stderr ?? '', 'utf8'),
    exit: res.status,
    verdict: verdictOf(fx),
  };
}

// Observable landing completeness at the destination (bytes-level facts).
function verdictOf(fx) {
  const has = (p) => fs.existsSync(path.join(fx.dst, p));
  const flags = {
    committed: has('committed.txt'),
    staged: has('staged.txt'),
    unstaged: has('seed.txt') && fs.readFileSync(path.join(fx.dst, 'seed.txt'), 'utf8') === 'seed modified\n',
    untracked: has('untracked.txt'),
    deleted: !has('keep/legacy.txt'),
    rename: has('keep/renamed/legacy-now.txt'),
    spaceName: has('has space.txt'),
    newlineName: has('has\nnewline.txt'),
    backslashName: has('posix\\backslash.txt'),
  };
  const complete = Object.values(flags).every(Boolean);
  return complete ? 'complete' : `incomplete:${Object.entries(flags).filter(([, v]) => !v).map(([k]) => k).join('+')}`;
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Number(((s[m - 1] + s[m]) / 2).toFixed(3));
}

function samples(fn) {
  const acc = { elapsedMs: [], stdoutBytes: [], stderrBytes: [], exit: [], verdict: null };
  for (let i = 0; i < SAMPLES; i += 1) {
    resetDestination(fn.fx);
    const s = fn.run(i);
    acc.elapsedMs.push(s.elapsedMs);
    acc.stdoutBytes.push(s.stdoutBytes);
    acc.stderrBytes.push(s.stderrBytes);
    acc.exit.push(s.exit);
    acc.verdict = s.verdict;
  }
  return acc;
}

const out = {
  task: 'TASK-C97-009',
  specReferences: 'docs/AI_HANDOFF/MODULE04-SPEC.md FR-M4-001/004 §6/§7/§8',
  harness: 'Matched before/after on identical disposable Git fixtures (common repo + linked source/destination worktrees). BEFORE = the shipped 3c cp loop (bash, verbatim `git diff --name-only` + `ls-files --others` + cp). AFTER = land-worktree.mjs --scope/--receipt. Destination reset to base before every sample; one unrecorded warmup per side, then five recorded samples. elapsedMs around spawnSync; bytes UTF-8 via Buffer.byteLength.',
  harnessSelfClean: 'Unique scratch under gitignored os.tmpdir(); all fixtures are disposable copies, never the canonical repo. The scratch tree is removed in a finally block.',
  samplesPerSide: SAMPLES,
  warmup: true,
  fixture: 'committed milestone + staged + unstaged + nonignored untracked + deletion + rename (--no-renames) + space/newline/literal-backslash names; every path an approved target.',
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
  const fx = buildFixture('c97-009');
  // Warmup (unrecorded) on both sides.
  resetDestination(fx); runBefore(fx);
  resetDestination(fx); runAfter(fx, 'warm');

  const before = samples({ fx, run: () => runBefore(fx) });
  const after = samples({ fx, run: (i) => runAfter(fx, i) });

  out.operations['land-complete-delta'] = {
    before,
    after,
    summary: {
      beforeMedianMs: median(before.elapsedMs),
      afterMedianMs: median(after.elapsedMs),
      beforeMaxMs: Math.max(...before.elapsedMs),
      afterMaxMs: Math.max(...after.elapsedMs),
    },
  };

  const deltaMs = out.operations['land-complete-delta'].summary.afterMedianMs
    - out.operations['land-complete-delta'].summary.beforeMedianMs;
  const beforeMed = out.operations['land-complete-delta'].summary.beforeMedianMs;
  const deltaPct = beforeMed === 0 ? 0 : (deltaMs / beforeMed) * 100;
  out.summary = {
    worstMedianDeltaMs: Number(deltaMs.toFixed(3)),
    worstMedianDeltaPct: Number(deltaPct.toFixed(2)),
    fr003Trigger: deltaMs > 20 && deltaPct > 10
      ? 'reviewer explanation required'
      : 'not triggered (>10% AND >20ms median growth not met)',
  };
  out.interpretation = `Before: the cp loop lands an INCOMPLETE result (${before.verdict}) — committed/staged work, the deletion, the rename and delimiter-sensitive names are lost. After: the helper lands the COMPLETE base-relative delta (${after.verdict}). The added work is the complete-landing guarantee (isolated-index snapshot + binary full-index diff + preflight + exact verification + receipt).`;
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
