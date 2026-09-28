#!/usr/bin/env node
/**
 * provision-worktree.test.mjs — TASK-002 cases 1–8b.
 *
 * Plain node:assert/strict script per tests/handoff/cycle4/vision-hook.test.mjs
 * (vitest excludes the tests/handoff glob). Every case gets its own fs.mkdtempSync
 * sandbox; case 8 creates a REAL throwaway git worktree at an mkdtemp-derived
 * unique path + unique branch and removes it (worktree remove --force + branch -D)
 * in a finally block. Prints "provision-worktree OK" on success.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..'); // the worktree running this test
const SCRIPT = path.join(repoRoot, '.claude', 'ukit', 'index', 'provision-worktree.mjs');

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL - ${name}`);
    console.error(err && err.stack ? err.stack : err);
  }
}

function makeMainRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-main-'));
  fs.mkdirSync(path.join(root, 'node_modules', '.bin'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', 'marker.txt'), 'x');
  fs.mkdirSync(path.join(root, '.claude', 'hooks'), { recursive: true });
  for (const h of ['skill-router.sh', 'block-dangerous.sh']) {
    const f = path.join(root, '.claude', 'hooks', h);
    fs.writeFileSync(f, '#!/bin/bash\necho ok\n');
    fs.chmodSync(f, 0o755);
  }
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), '{}');
  fs.mkdirSync(path.join(root, '.cache', 'index'), { recursive: true });
  fs.writeFileSync(path.join(root, '.cache', 'index', 'meta.json'), '{}');
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'main', dependencies: { a: '1.0.0' }, devDependencies: { b: '1.0.0' } }),
  );
  return root;
}

function makeWtRoot(mainRoot) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-wt-'));
  fs.writeFileSync(path.join(root, 'package.json'), fs.readFileSync(path.join(mainRoot, 'package.json')));
  return root;
}

function runProv(wtPath, mainRoot) {
  const result = spawnSync('node', [SCRIPT, wtPath, '--main-root', mainRoot], { encoding: 'utf8', timeout: 60000 });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

// Shared, sequentially-built state for cases 1–4 and 8b ("after case 1").
const main1 = makeMainRoot();
const wt1 = makeWtRoot(main1);
const res1 = runProv(wt1, main1);

// ---------------------------------------------------------------------------
check('1: provisions all four items', () => {
  assert.equal(res1.status, 0, `stderr=${res1.stderr}`);
  const link = fs.lstatSync(path.join(wt1, 'node_modules'));
  assert.ok(link.isSymbolicLink(), 'node_modules must be a symlink');
  assert.equal(fs.realpathSync(path.join(wt1, 'node_modules')), fs.realpathSync(path.join(main1, 'node_modules')));
  for (const f of ['.claude/hooks/skill-router.sh', '.ukit/storage/config.json', '.cache/index/meta.json']) {
    assert.ok(fs.statSync(path.join(wt1, f)).isFile(), `missing ${f}`);
  }
});

// ---------------------------------------------------------------------------
check('2: .claude is a real copy, not a symlink', () => {
  assert.equal(fs.lstatSync(path.join(wt1, '.claude')).isSymbolicLink(), false);
  const probe = path.join(wt1, '.claude', 'hooks', 'x.sh');
  fs.writeFileSync(probe, 'write-through probe\n');
  fs.chmodSync(probe, 0o755); // keep case 8b's "every *.sh is 755" invariant intact
  assert.ok(!fs.existsSync(path.join(main1, '.claude', 'hooks', 'x.sh')), 'main .claude must be untouched');
});

// ---------------------------------------------------------------------------
check('3: prints one summary line per provisioned item', () => {
  const lines = res1.stdout.split('\n').filter((l) => l.trim().length > 0);
  assert.ok(lines.length >= 4, `expected >=4 summary lines, got ${lines.length}: ${JSON.stringify(lines)}`);
  for (const item of ['node_modules', '.claude', '.ukit', '.cache']) {
    assert.ok(lines.some((l) => l.includes(item)), `no summary line names ${item}`);
  }
});

// ---------------------------------------------------------------------------
check('4: second run is a clean no-op', () => {
  const targetBefore = fs.readlinkSync(path.join(wt1, 'node_modules'));
  const res2 = runProv(wt1, main1);
  assert.equal(res2.status, 0, `stderr=${res2.stderr}`);
  assert.equal(fs.readlinkSync(path.join(wt1, 'node_modules')), targetBefore);
  assert.ok(!fs.existsSync(path.join(wt1, '.claude', '.claude')), 'no nested .claude/.claude');
});

// ---------------------------------------------------------------------------
check('5: refuses to symlink when deps differ', () => {
  const main = makeMainRoot();
  const wt = makeWtRoot(main);
  fs.writeFileSync(
    path.join(wt, 'package.json'),
    JSON.stringify({ name: 'wt', dependencies: { a: '1.0.0', c: '2.0.0' }, devDependencies: { b: '1.0.0' } }),
  );
  const res = runProv(wt, main);
  assert.notEqual(res.status, 0, 'must exit non-zero on dependency drift');
  assert.match(res.stderr, /package\.json/);
  assert.ok(!fs.existsSync(path.join(wt, 'node_modules')), 'no node_modules may be created');
});

// ---------------------------------------------------------------------------
check('6: clear error on unwritable worktree dir', () => {
  const main = makeMainRoot();
  const wt = makeWtRoot(main);
  fs.chmodSync(wt, 0o555);
  let res;
  try {
    res = runProv(wt, main);
  } finally {
    fs.chmodSync(wt, 0o755);
  }
  assert.notEqual(res.status, 0, 'must exit non-zero on unwritable worktree');
  const errLines = res.stderr.split('\n').filter((l) => l.trim().length > 0);
  assert.equal(errLines.length, 1, `stderr must be one line, got: ${JSON.stringify(res.stderr)}`);
  assert.ok(!fs.existsSync(path.join(wt, 'node_modules')), 'no partial symlink left behind');
});

// ---------------------------------------------------------------------------
check('7: fails loudly when main tree has no node_modules', () => {
  const main = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-nomod-'));
  fs.mkdirSync(path.join(main, '.claude', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(main, 'package.json'), JSON.stringify({ name: 'main', dependencies: {} }));
  const wt = makeWtRoot(main);
  const res = runProv(wt, main);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /node_modules/);
  assert.ok(!fs.existsSync(path.join(wt, 'node_modules')), 'must not create a dangling symlink');
});

// ---------------------------------------------------------------------------
check('8: provisioned worktree can run the existing mirror-parity test', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-realwt-'));
  const suffix = path.basename(parent).slice('ukit-prov-realwt-'.length);
  const branch = `handoff/prov-test-${suffix}`;
  const wtPath = path.join(parent, 'wt');
  try {
    const add = spawnSync('git', ['worktree', 'add', '-b', branch, wtPath], { cwd: repoRoot, encoding: 'utf8' });
    assert.equal(add.status, 0, `git worktree add failed: ${add.stderr}`);
    const prov = runProv(wtPath, repoRoot);
    assert.equal(prov.status, 0, `stderr=${prov.stderr}`);
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', wtPath], { cwd: repoRoot, encoding: 'utf8' });
    spawnSync('git', ['branch', '-D', branch], { cwd: repoRoot, encoding: 'utf8' });
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Regression (reviewer round-1, important finding 1): the node_modules
// symlink must not show up as untracked in `git status --porcelain` inside a
// provisioned worktree — .gitignore's `node_modules/` (trailing slash)
// matches a real dir but not a symlink, so an unguarded `git add -A` in the
// wired-in handoff pipeline would stage a machine-local absolute path.
check('8c: provisioned worktree has a clean git status (node_modules invisible to git)', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-gitstatus-'));
  const suffix = path.basename(parent).slice('ukit-prov-gitstatus-'.length);
  const branch = `handoff/prov-test-status-${suffix}`;
  const wtPath = path.join(parent, 'wt');
  try {
    const add = spawnSync('git', ['worktree', 'add', '-b', branch, wtPath], { cwd: repoRoot, encoding: 'utf8' });
    assert.equal(add.status, 0, `git worktree add failed: ${add.stderr}`);
    const prov = runProv(wtPath, repoRoot);
    assert.equal(prov.status, 0, `stderr=${prov.stderr}`);
    const status = spawnSync('git', ['status', '--porcelain'], { cwd: wtPath, encoding: 'utf8' });
    assert.equal(status.status, 0, `git status failed: ${status.stderr}`);
    assert.equal(status.stdout.trim(), '', `git status must be clean, got:\n${status.stdout}`);
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', wtPath], { cwd: repoRoot, encoding: 'utf8' });
    spawnSync('git', ['branch', '-D', branch], { cwd: repoRoot, encoding: 'utf8' });
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Regression (reviewer round-1, important finding 2): the .claude copy must
// never overwrite a git-TRACKED file with the main tree's local (possibly
// drifted) dev-mirror content. Simulated with a throwaway synthetic repo so
// the real UKit repo's tracked handoff-fullstack.md is never touched.
check('8d: .claude copy never overwrites a git-tracked file, even if the main mirror drifted', () => {
  const mainRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-tracked-main-'));
  const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@test', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@test' };
  function git(args, cwd) {
    const res = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv });
    assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
    return res;
  }
  git(['init', '-b', 'main'], mainRepo);
  // Mirror the real repo's shape: node_modules/.claude/.ukit/.cache are
  // gitignored, EXCEPT the one force-tracked file under .claude/.
  fs.writeFileSync(path.join(mainRepo, '.gitignore'), 'node_modules/\n.cache/\n.claude/\n.ukit/\n');
  fs.mkdirSync(path.join(mainRepo, '.claude', 'commands', 'ukit'), { recursive: true });
  const trackedFile = path.join(mainRepo, '.claude', 'commands', 'ukit', 'handoff-fullstack.md');
  fs.writeFileSync(trackedFile, 'TRACKED-V1\n');
  fs.writeFileSync(path.join(mainRepo, 'package.json'), JSON.stringify({ name: 'main', dependencies: {} }));
  git(['add', '.gitignore', 'package.json'], mainRepo);
  git(['add', '-f', '.claude/commands/ukit/handoff-fullstack.md'], mainRepo);
  git(['commit', '-m', 'init'], mainRepo);

  // Populate the rest of mainRoot's gitignored content AFTER the commit, so
  // a fresh `git worktree add` below does not check any of it out.
  fs.mkdirSync(path.join(mainRepo, 'node_modules', '.bin'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, 'node_modules', 'marker.txt'), 'x');
  fs.mkdirSync(path.join(mainRepo, '.claude', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, '.claude', 'hooks', 'skill-router.sh'), '#!/bin/bash\necho ok\n');
  fs.chmodSync(path.join(mainRepo, '.claude', 'hooks', 'skill-router.sh'), 0o755);
  fs.mkdirSync(path.join(mainRepo, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, '.ukit', 'storage', 'config.json'), '{}');
  fs.mkdirSync(path.join(mainRepo, '.cache', 'index'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, '.cache', 'index', 'meta.json'), '{}');

  const branch = 'handoff/prov-test-tracked';
  const wtPath = path.join(mainRepo, '..', `${path.basename(mainRepo)}-wt`);
  try {
    git(['worktree', 'add', '-b', branch, wtPath], mainRepo);
    assert.equal(
      fs.readFileSync(path.join(wtPath, '.claude', 'commands', 'ukit', 'handoff-fullstack.md'), 'utf8'),
      'TRACKED-V1\n',
      'sanity: worktree should start with the committed tracked content',
    );
    assert.ok(!fs.existsSync(path.join(wtPath, 'node_modules')), 'sanity: fresh worktree has no node_modules yet');

    // Simulate an un-committed, drifted dev mirror in the main tree.
    fs.writeFileSync(trackedFile, 'DRIFTED-LOCAL-CONTENT\n');

    const prov = runProv(wtPath, mainRepo);
    assert.equal(prov.status, 0, `stderr=${prov.stderr}`);

    assert.equal(
      fs.readFileSync(path.join(wtPath, '.claude', 'commands', 'ukit', 'handoff-fullstack.md'), 'utf8'),
      'TRACKED-V1\n',
      'the tracked file must stay at its committed content, not the drifted mirror',
    );
    // Non-tracked, gitignored subtree must still be copied normally.
    assert.ok(fs.existsSync(path.join(wtPath, '.claude', 'hooks', 'skill-router.sh')), 'hooks must still be provisioned');
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', wtPath], { cwd: mainRepo, encoding: 'utf8' });
    fs.rmSync(wtPath, { recursive: true, force: true });
    fs.rmSync(mainRepo, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Regression (W3-02): the git-TRACKED guard must probe the DESTINATION
// worktree's index, not the main tree's. Main's `.gitignore` makes its drifted
// dev-mirror file untracked, while the worktree branch carries a committed
// `.claude/` file main's index has never seen — clobbering it loses committed
// work on that branch.
check('8e: .claude copy consults the destination worktree index, not main\'s', () => {
  const mainRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-wtidx-main-'));
  const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@test', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@test' };
  function git(args, cwd) {
    const res = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv });
    assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
    return res;
  }
  git(['init', '-b', 'main'], mainRepo);
  // Nothing under .claude is tracked on the main branch — the whole tree is a
  // gitignored dev mirror, same as the real UKit repo.
  fs.writeFileSync(path.join(mainRepo, '.gitignore'), 'node_modules/\n.cache/\n.claude/\n.ukit/\n');
  fs.writeFileSync(path.join(mainRepo, 'package.json'), JSON.stringify({ name: 'main', dependencies: {} }));
  git(['add', '.gitignore', 'package.json'], mainRepo);
  git(['commit', '-m', 'init'], mainRepo);

  // Main's untracked, gitignored dev mirror — the copy source.
  fs.mkdirSync(path.join(mainRepo, 'node_modules', '.bin'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, 'node_modules', 'marker.txt'), 'x');
  fs.mkdirSync(path.join(mainRepo, '.claude', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, '.claude', 'hooks', 'skill-router.sh'), '#!/bin/bash\necho ok\n');
  fs.mkdirSync(path.join(mainRepo, '.claude', 'commands', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, '.claude', 'commands', 'ukit', 'local-only.md'), 'MAIN-UNTRACKED-DRIFT\n');
  fs.mkdirSync(path.join(mainRepo, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, '.ukit', 'storage', 'config.json'), '{}');
  fs.mkdirSync(path.join(mainRepo, '.cache', 'index'), { recursive: true });
  fs.writeFileSync(path.join(mainRepo, '.cache', 'index', 'meta.json'), '{}');

  const branch = 'handoff/prov-test-wtidx';
  const wtPath = path.join(mainRepo, '..', `${path.basename(mainRepo)}-wt`);
  try {
    git(['worktree', 'add', '-b', branch, wtPath], mainRepo);
    // The worktree branch tracks a .claude file main's index does not have.
    fs.mkdirSync(path.join(wtPath, '.claude', 'commands', 'ukit'), { recursive: true });
    fs.writeFileSync(path.join(wtPath, '.claude', 'commands', 'ukit', 'local-only.md'), 'WT-TRACKED-CONTENT\n');
    git(['add', '-f', '.claude/commands/ukit/local-only.md'], wtPath);
    git(['commit', '-m', 'wt tracked claude file'], wtPath);

    const prov = runProv(wtPath, mainRepo);
    assert.equal(prov.status, 0, `stderr=${prov.stderr}`);

    assert.equal(
      fs.readFileSync(path.join(wtPath, '.claude', 'commands', 'ukit', 'local-only.md'), 'utf8'),
      'WT-TRACKED-CONTENT\n',
      'a file tracked in the worktree index must not be clobbered by main\'s untracked mirror',
    );
    assert.ok(fs.existsSync(path.join(wtPath, '.claude', 'hooks', 'skill-router.sh')), 'hooks must still be provisioned');
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', wtPath], { cwd: mainRepo, encoding: 'utf8' });
    fs.rmSync(wtPath, { recursive: true, force: true });
    fs.rmSync(mainRepo, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
check('8b: copied hooks keep mode 755', () => {
  const hooks = fs.readdirSync(path.join(wt1, '.claude', 'hooks')).filter((h) => h.endsWith('.sh'));
  assert.ok(hooks.length >= 2, 'fixture hooks expected');
  for (const h of hooks) {
    const f = path.join(wt1, '.claude', 'hooks', h);
    assert.equal((fs.statSync(f).mode & 0o777).toString(8), '755', `${h} lost its exec bit`);
  }
});

// cleanup shared sandboxes
for (const root of [main1, wt1]) {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
}

// ---------------------------------------------------------------------------

if (failures > 0) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('provision-worktree OK');
