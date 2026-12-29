#!/usr/bin/env node
/**
 * provision-worktree.mjs — deterministic worktree provisioner (TASK-002).
 *
 * Provisions what `git worktree add` cannot bring across (all four are gitignored):
 *   - node_modules  -> SYMLINK to the main tree (28M; avoids N concurrent installs)
 *   - .claude/      -> REAL COPY preserving file modes (never a symlink: a worktree
 *                      edit must not write through into the live main-tree mirror).
 *                      Mode preservation matters: every .claude/hooks/*.sh is 755 and
 *                      tests/handoff/cycle7/provision-worktree.test.mjs asserts the exec bit.
 *   - .ukit/storage/config.json -> copy
 *   - .cache/index/             -> copy
 *
 * CLI: node .claude/ukit/index/provision-worktree.mjs <worktree-path> [--main-root <path>]
 * exit 0 on success (including a no-op second run); non-zero + one-line stderr otherwise.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// FR-005 (BUG-C21-08): every spawnSync below must carry an explicit timeout — a
// wedged `git` (hung credential helper, stalled volume) otherwise blocks this
// process forever. 15s is generous for the two metadata probes used here;
// UKIT_PROVISION_GIT_TIMEOUT_MS overrides it for tests and pathological hosts.
const GIT_CALL_TIMEOUT_MS = (() => {
  const raw = Number(process.env.UKIT_PROVISION_GIT_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 15000;
})();

// Runs a git probe with the bounded budget. Returns the spawnSync result, or
// { error, timedOut: true } shape already present on result.error when the
// child was killed for exceeding GIT_CALL_TIMEOUT_MS.
function gitProbe(args, root) {
  const res = spawnSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    timeout: GIT_CALL_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return res;
}

function fail(msg) {
  process.stderr.write(`provision-worktree: ${msg}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
let wtPath = null;
let mainRoot = null;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--main-root') {
    if (i + 1 >= args.length) fail('--main-root requires a value');
    mainRoot = args[(i += 1)];
  } else if (wtPath === null) {
    wtPath = args[i];
  } else {
    fail(`unexpected argument: ${args[i]}`);
  }
}
if (!wtPath) fail('usage: provision-worktree.mjs <worktree-path> [--main-root <path>]');
wtPath = path.resolve(wtPath);
mainRoot = path.resolve(mainRoot ?? process.cwd());

// --- validate before mutating anything -------------------------------------

if (!fs.existsSync(wtPath) || !fs.statSync(wtPath).isDirectory()) {
  fail(`worktree path is not an existing directory: ${wtPath}`);
}
try {
  fs.accessSync(wtPath, fs.constants.W_OK);
} catch {
  fail(`worktree dir is not writable: ${wtPath}`);
}

const mainModules = path.join(mainRoot, 'node_modules');
if (!fs.existsSync(mainModules)) {
  fail(`main tree has no node_modules at ${mainModules}; run the install in the main tree first`);
}

function readPkg(p) {
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    fail(`cannot parse ${p}: ${err.message}`);
    return null; // unreachable — fail() exits the process
  }
}
const mainPkg = readPkg(path.join(mainRoot, 'package.json'));
const wtPkg = readPkg(path.join(wtPath, 'package.json'));
if (mainPkg && wtPkg) {
  // Key order is irrelevant to an install: sort so a reordered-but-identical map is not "different".
  const sorted = (m) => Object.entries(m ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const depsOf = (o) => JSON.stringify({ d: sorted(o.dependencies), dd: sorted(o.devDependencies) });
  if (depsOf(mainPkg) !== depsOf(wtPkg)) {
    fail('package.json dependencies/devDependencies differ from the main tree; run a real install in this worktree instead of symlinking node_modules');
  }
}

// --- helpers -----------------------------------------------------------------

// The symlinked node_modules must stay invisible to `git status`/`git add -A`
// in this worktree: .gitignore's `node_modules/` (trailing slash) matches a
// real directory but NOT a symlink, so without this a handoff pipeline that
// runs `git add -A` would stage a symlink whose target is an absolute,
// machine-local path. `info/exclude` resolves to the shared git common dir
// (verified: worktrees do not get a private copy), so this is a one-time,
// idempotent, untracked local-metadata change — never part of any commit.
function excludeNodeModulesFromGit(root) {
  try {
    const common = gitProbe(['rev-parse', '--git-common-dir'], root);
    if (common.error) return false; // wedged/timed-out git — best effort, skip the exclude
    if (common.status !== 0) return false; // not a git repo (e.g. unit-test fixture) — best effort
    const gitCommonDir = path.resolve(root, common.stdout.trim());
    const excludePath = path.join(gitCommonDir, 'info', 'exclude');
    fs.mkdirSync(path.dirname(excludePath), { recursive: true });
    const existing = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf8') : '';
    if (existing.split('\n').some((l) => l.trim() === 'node_modules')) return false; // already present
    const sep = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
    fs.appendFileSync(excludePath, `${sep}node_modules\n`);
    return true;
  } catch {
    return false; // best effort — a missing/unwritable git dir must not fail provisioning
  }
}

// The `.claude` copy must never clobber a file that is git-TRACKED **in the
// worktree being populated** (today exactly `.claude/commands/ukit/
// handoff-fullstack.md` — owned by TASK-005). A fresh worktree already has
// that file checked out by `git worktree add`; if the gitignored dev mirror
// in mainRoot has locally drifted from the committed copy, an unconditional
// recursive copy would silently overwrite the worktree's tracked file with
// main's unreviewed local state. W3-02: the probe must run against the
// DESTINATION worktree's index (`git -C <wtPath> ls-files`), not the main
// tree's — a file tracked only on the worktree's branch is invisible to the
// main index and would be clobbered.
function trackedClaudeFiles(root) {
  try {
    const res = gitProbe(['ls-files', '-z', '--', '.claude'], root);
    // A timed-out/wedged git must surface loudly: returning an empty set here
    // would let the copy clobber a git-tracked file under .claude/. A non-zero
    // status only means "not a git repo" (unit-test fixture) and stays benign.
    if (res.error) {
      fail(`git ls-files probe failed (${res.error.code || res.error.message || res.error}); cannot verify tracked .claude files — aborting rather than risk clobbering them`);
    }
    if (res.status !== 0 || !res.stdout) return new Set();
    return new Set(res.stdout.split('\0').filter(Boolean));
  } catch {
    return new Set();
  }
}

// --- provision -------------------------------------------------------------

// 1. node_modules symlink
const wtModules = path.join(wtPath, 'node_modules');
let modulesSt = null;
try {
  modulesSt = fs.lstatSync(wtModules);
} catch {
  /* absent */
}
if (modulesSt === null) {
  try {
    fs.symlinkSync(mainModules, wtModules, 'dir');
  } catch (err) {
    // No junction instead: `git worktree remove` may walk into one and empty the main tree's node_modules.
    fail(`cannot create node_modules symlink: ${err.message}${process.platform === 'win32' && err.code === 'EPERM' ? '; turn on Windows Developer Mode, or run a real install in this worktree' : ''}`);
  }
  console.log(`provisioned node_modules -> symlink ${mainModules}`);
} else if (modulesSt.isSymbolicLink()) {
  const target = fs.readlinkSync(wtModules);
  if (path.resolve(wtPath, target) !== path.resolve(mainModules)) {
    fail(`node_modules symlink already exists but points at ${target}, not ${mainModules}`);
  }
  console.log(`node_modules symlink already correct -> ${target}`);
} else {
  fail(`${wtModules} already exists and is not a symlink`);
}
if (excludeNodeModulesFromGit(wtPath)) {
  console.log('node_modules excluded from git via .git/info/exclude');
}

// 2. .claude real copy, preserving modes
const srcClaude = path.join(mainRoot, '.claude');
const dstClaude = path.join(wtPath, '.claude');
if (!fs.existsSync(srcClaude)) {
  fail(`main tree has no .claude directory to copy: ${srcClaude}`);
} else {
  // Always (re)copy: a fresh worktree may already carry a partial, git-tracked
  // .claude/ (e.g. commands), which must not make us skip the hooks/scripts.
  // Never overwrite a file tracked in the WORKTREE's index (e.g.
  // handoff-fullstack.md, or a file committed only on the worktree's branch)
  // — leave whatever `git worktree add` already checked out for it alone.
  // W3-02: probe wtPath, not mainRoot — each linked worktree has its own index.
  const trackedInClaude = trackedClaudeFiles(wtPath);
  fs.cpSync(srcClaude, dstClaude, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (src) => {
      const rel = path.relative(mainRoot, src).split(path.sep).join('/');
      return !trackedInClaude.has(rel);
    },
  });
  console.log(
    `provisioned .claude -> copy of ${srcClaude}` +
      (trackedInClaude.size > 0 ? ` (skipped ${trackedInClaude.size} git-tracked file(s))` : ''),
  );
}

// 3. .ukit/storage/config.json
const srcConfig = path.join(mainRoot, '.ukit', 'storage', 'config.json');
const dstConfig = path.join(wtPath, '.ukit', 'storage', 'config.json');
if (fs.existsSync(dstConfig)) {
  console.log('.ukit/storage/config.json already present (skipped copy)');
} else if (!fs.existsSync(srcConfig)) {
  fail(`main tree has no .ukit/storage/config.json to copy: ${srcConfig}`);
} else {
  fs.mkdirSync(path.dirname(dstConfig), { recursive: true });
  fs.copyFileSync(srcConfig, dstConfig);
  console.log('provisioned .ukit/storage/config.json');
}

// 4. .cache/index
const srcCache = path.join(mainRoot, '.cache', 'index');
const dstCache = path.join(wtPath, '.cache', 'index');
if (fs.existsSync(dstCache)) {
  console.log('.cache/index already present in worktree (skipped copy)');
} else if (!fs.existsSync(srcCache)) {
  fail(`main tree has no .cache/index directory to copy: ${srcCache}`);
} else {
  // The filter keeps the copy in JavaScript: without one, Node on Windows copies into a wrong folder when the path has non-ASCII letters.
  fs.cpSync(srcCache, dstCache, { recursive: true, filter: () => true });
  console.log('provisioned .cache/index');
}

process.exit(0);
