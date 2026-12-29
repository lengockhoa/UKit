#!/usr/bin/env node
// Runs the handoff test lane in a disposable copy of the project so `ukit install`
// (which writes .claude/, .ukit/, .cache/) can never overwrite the source checkout.
// The child's native exit code is propagated; the copy is removed in every case.
import { spawnSync } from 'node:child_process';
import { constants, cpSync, existsSync, lstatSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, rmSync } from 'node:fs';
import { buildIsolatedEnv } from '../../tests/helpers/testHomeIsolation.mjs';
import os from 'node:os';
import path from 'node:path';

// Project root is the directory the runner was invoked from (package.json scripts run at the root).
const sourceRoot = path.resolve(process.cwd());
const SKIP_TOP_LEVEL = new Set(['.git', 'node_modules']);
// Live handoff run/backlog state and runtime caches must never leak into the fixture: a copied
// RUN.md or queue makes the handoff gates act on the real project's pending work.
const LIVE_STATE_PREFIXES = [
  'docs/AI_HANDOFF/RUN.md',
  'docs/AI_HANDOFF/INDEX.md',
  'docs/AI_HANDOFF/ACTIVE.md',
  'docs/AI_HANDOFF/HISTORY.md',
  'docs/AI_HANDOFF/tasks',
  'docs/AI_HANDOFF/queued',
  'docs/AI_HANDOFF/archive',
  'docs/AI_HANDOFF/ARCHIVE',
  'docs/AI_HANDOFF/blocked-tests',
  'docs/AI_HANDOFF/benchmark',
  '.ukit/storage/cache',
  '.ukit/storage/security',
  '.ukit/storage/runs',
];
const unsafeSymlinks = [];

function shouldCopy(src) {
  const rel = path.relative(sourceRoot, src);
  if (rel === '') return true;
  const top = rel.split(path.sep)[0];
  if (SKIP_TOP_LEVEL.has(top)) return false;
  // Nested worktrees would recursively copy the whole repo again.
  if (rel.split(path.sep).slice(0, 2).join('/') === '.claude/worktrees') return false;
  const posixRel = rel.split(path.sep).join('/');
  // Case-insensitive: ARCHIVE/archive are the same directory on macOS/Windows.
  const lower = posixRel.toLowerCase();
  if (LIVE_STATE_PREFIXES.some((p) => lower === p.toLowerCase() || lower.startsWith(`${p.toLowerCase()}/`))) return false;
  // A symlink must stay inside the tree; otherwise the copy would write through to the owner.
  if (lstatSync(src).isSymbolicLink()) {
    const target = readlinkSync(src);
    const resolved = path.resolve(path.dirname(src), target);
    const inside = path.relative(sourceRoot, resolved);
    if (path.isAbsolute(target) || /^\.\.(?=$|[\\/])/.test(inside) || path.isAbsolute(inside)) {
      unsafeSymlinks.push(posixRel);
      return false;
    }
  }
  if (LIVE_STATE_PREFIXES.some((p) => posixRel === p || posixRel.startsWith(`${p}/`))) return false;
  return true;
}

let childEnv = process.env;
// Hard bound for every child (git, install, the node:test run) so a hung test cannot stall a release.
const CHILD_TIMEOUT_MS = 20 * 60 * 1000;

function run(cwd, command, args) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: childEnv, timeout: CHILD_TIMEOUT_MS });
  if (result.error) {
    console.error(`[handoff-isolated] failed to start ${command}: ${result.error.message}`);
    return 1;
  }
  if (result.signal) {
    console.error(`[handoff-isolated] ${command} killed by signal ${result.signal}`);
    return 1;
  }
  return result.status ?? 1;
}

function main() {
  const copyRoot = mkdtempSync(path.join(os.tmpdir(), 'ukit-handoff-isolated-'));
  console.log(`[handoff-isolated] copy=${copyRoot}`);
  // Throwaway HOME so install/tests never touch the caller's real user layer.
  const homeRoot = mkdtempSync(path.join(os.tmpdir(), 'ukit-handoff-home-'));
  // The handoff lane runs under node:test (no vitest globalSetup), so redirect os.tmpdir() for every child
  // into a run-scoped dir removed below; fixtures the tests leave behind no longer accumulate in the real tmpdir.
  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'ukit-handoff-tmp-'));
  childEnv = { ...process.env, ...buildIsolatedEnv(homeRoot), TMPDIR: tmpRoot, TMP: tmpRoot, TEMP: tmpRoot, UKIT_REAL_TMPDIR: process.env.UKIT_REAL_TMPDIR || os.tmpdir() };
  let exitCode = 1;
  try {
    cpSync(sourceRoot, copyRoot, { recursive: true, filter: shouldCopy, verbatimSymlinks: true });
    if (unsafeSymlinks.length > 0) {
      console.error(`[handoff-isolated] unsafe source symlink (resolves outside the project): ${unsafeSymlinks.join(', ')}`);
      return;
    }

    // Several handoff tests call git (worktree add, ls-files, check-ignore). The copy has no
    // .git, so give it an isolated throwaway repo with the copied tree committed.
    for (const gitArgs of [
      ['init', '-q'],
      ['add', '-A'],
      ['-c', 'user.email=isolated@ukit.test', '-c', 'user.name=isolated', 'commit', '-q', '-m', 'isolated snapshot'],
    ]) {
      const code = run(copyRoot, 'git', gitArgs);
      if (code !== 0) {
        console.error(`[handoff-isolated] git snapshot setup failed (git ${gitArgs.find((a) => !a.startsWith('-') && !a.includes('=')) ?? gitArgs[0]} exit ${code})`);
        exitCode = code;
        return;
      }
    }

    // Dependencies are cloned (copy-on-write where supported) AFTER the snapshot commit so tool
    // caches written under node_modules can never write through to the source checkout.
    // UKIT_HANDOFF_DEPS_ROOT lets a worktree without node_modules borrow an installed checkout's.
    const depsRoot = path.resolve(process.env.UKIT_HANDOFF_DEPS_ROOT || sourceRoot);
    const sourceModules = path.join(depsRoot, 'node_modules');
    const copyModules = path.join(copyRoot, 'node_modules');
    if (existsSync(sourceModules) && !existsSync(copyModules)) {
      // Vet dependency symlinks too: one that resolves outside node_modules (for example a link
      // back to the source checkout) would let the copy write through to the owner's tree.
      const realModules = realpathSync(sourceModules);
      const cloneFilter = (src) => {
        if (!lstatSync(src).isSymbolicLink()) return true;
        const resolved = path.resolve(path.dirname(src), readlinkSync(src));
        const rel = path.relative(realModules, resolved);
        return !path.isAbsolute(readlinkSync(src)) && !/^\.\.(?=$|[\\/])/.test(rel) && !path.isAbsolute(rel);
      };
      // COPYFILE_FICLONE is a pure optimization: when the source and destination live on
      // filesystems that cannot cooperate (e.g. exFAT -> APFS), it can THROW (ENOSYS under
      // FICLONE_FORCE) or, worse, RETURN SUCCESS having produced nothing at all — leaving the
      // copy without dependencies and failing the install much later with a confusing
      // ERR_MODULE_NOT_FOUND. Detect both outcomes and fall back to a plain recursive copy.
      // Copy from the REAL path: with verbatimSymlinks on, a symlinked source root (a worktree
      // borrowing the installed checkout's node_modules) is treated as one verbatim symlink and
      // the whole clone silently produces nothing at all.
      let cloned = false;
      try {
        cpSync(realModules, copyModules, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE, filter: cloneFilter });
        cloned = existsSync(copyModules) && readdirSync(copyModules).length > 0;
      } catch {
        cloned = false;
      }
      if (!cloned) {
        cpSync(realModules, copyModules, { recursive: true, verbatimSymlinks: true, filter: cloneFilter });
      }
    }

    const installCode = run(copyRoot, process.execPath, [path.join(copyRoot, 'bin', 'ukit'), 'install']);
    if (installCode !== 0) {
      console.error(`[handoff-isolated] install failed with exit ${installCode}`);
      exitCode = installCode;
    } else {
      // Optional targeted mode: positional args are handoff test files relative to the project root.
      const handoffRoot = path.join(copyRoot, 'tests', 'handoff');
      const targeted = [];
      for (const rel of process.argv.slice(2)) {
        const full = path.resolve(copyRoot, rel);
        const within = path.relative(handoffRoot, full);
        if (within === '' || /^\.\.(?=$|[\\/])/.test(within) || path.isAbsolute(within) || path.isAbsolute(rel)) {
          console.error(`[handoff-isolated] invalid handoff test path: ${rel}`);
          exitCode = 2;
          return;
        }
        targeted.push(full);
      }
      const testFiles = [];
      const testDir = path.join(copyRoot, 'tests', 'handoff');
      if (targeted.length > 0) testFiles.push(...targeted);
      else if (existsSync(testDir)) collectTests(testDir, testFiles);
      if (testFiles.length === 0) {
        console.error('[handoff-isolated] no handoff test files found');
        exitCode = 1;
      } else {
        exitCode = run(copyRoot, process.execPath, ['--test', '--test-concurrency=1', ...testFiles]);
      }
    }
  } finally {
    // Diagnostic escape hatch: keep the copy for inspection when explicitly requested.
    if (process.env.UKIT_HANDOFF_KEEP_COPY === '1') {
      console.log(`[handoff-isolated] keeping copy for inspection: ${copyRoot}`);
    } else try {
      rmSync(copyRoot, { recursive: true, force: true });
    } catch (error) {
      console.error(`[handoff-isolated] cleanup failed for ${copyRoot}: ${error.message}`);
    }
    try { rmSync(homeRoot, { recursive: true, force: true }); } catch {}
    try { rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
    process.exitCode = exitCode;
  }
}

function collectTests(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTests(full, out);
    else if (/\.test\.(mjs|js)$/.test(entry.name)) out.push(full);
  }
}

main();
