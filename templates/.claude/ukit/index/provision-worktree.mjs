#!/usr/bin/env node
/**
 * provision-worktree.mjs — deterministic worktree provisioner (TASK-002).
 *
 * Provisions what `git worktree add` cannot bring across (all four are gitignored):
 *   - node_modules  -> SYMLINK to the main tree (28M; avoids N concurrent installs)
 *   - .claude/      -> REAL COPY preserving file modes (never a symlink: a worktree
 *                      edit must not write through into the live main-tree mirror).
 *                      Mode preservation matters: every .claude/hooks/*.sh is 755 and
 *                      tests/handoff/cycle4/vision-gate.test.mjs asserts the exec bit.
 *   - .ukit/storage/config.json -> copy
 *   - .cache/index/             -> copy
 *
 * CLI: node .claude/ukit/index/provision-worktree.mjs <worktree-path> [--main-root <path>]
 * exit 0 on success (including a no-op second run); non-zero + one-line stderr otherwise.
 */

import fs from 'node:fs';
import path from 'node:path';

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
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}
const mainPkg = readPkg(path.join(mainRoot, 'package.json'));
const wtPkg = readPkg(path.join(wtPath, 'package.json'));
if (mainPkg && wtPkg) {
  const depsOf = (o) => JSON.stringify({ d: o.dependencies ?? {}, dd: o.devDependencies ?? {} });
  if (depsOf(mainPkg) !== depsOf(wtPkg)) {
    fail('package.json dependencies/devDependencies differ from the main tree; run a real install in this worktree instead of symlinking node_modules');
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
    fail(`cannot create node_modules symlink: ${err.message}`);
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

// 2. .claude real copy, preserving modes
const srcClaude = path.join(mainRoot, '.claude');
const dstClaude = path.join(wtPath, '.claude');
if (!fs.existsSync(srcClaude)) {
  fail(`main tree has no .claude directory to copy: ${srcClaude}`);
} else {
  // Always (re)copy: a fresh worktree may already carry a partial, git-tracked
  // .claude/ (e.g. commands), which must not make us skip the hooks/scripts.
  fs.cpSync(srcClaude, dstClaude, { recursive: true });
  console.log(`provisioned .claude -> copy of ${srcClaude}`);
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
  fs.cpSync(srcCache, dstCache, { recursive: true });
  console.log('provisioned .cache/index');
}

process.exit(0);
