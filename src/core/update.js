import { spawnSync as defaultSpawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const UKIT_PACKAGE_NAME = '@ngockhoale/ukit';

// Markers that a directory is a project someone has already run `ukit install` in.
// `ukit update` refreshes such a project automatically; it must never scaffold a
// directory that merely happens to be the shell's cwd (install writes .claude/,
// CLAUDE.md and edits .gitignore — an unwanted surprise in, say, a home directory).
const INSTALLED_MARKERS = ['.ukit', '.claude', 'CLAUDE.md', 'AGENTS.md', '.codex'];

// BUG-C21-12 (SPEC FR-005): spawnSync defaults to NO timeout, so a wedged npm
// (network partition, hung credential helper) would block the CLI forever.
// Per-operation CLI budgets: a pure `npm root -g` resolution is cheap (~15s);
// `npm install -g` and the post-update reinstall child get a generous 10-minute
// bound so slow-but-alive installs still finish. On expiry Node kills the child
// and surfaces `result.error` with code ETIMEDOUT.
export const NPM_QUERY_TIMEOUT_MS = 15_000;
export const NPM_INSTALL_TIMEOUT_MS = 10 * 60 * 1000;

export function hasUkitInstalled(projectRoot) {
  return INSTALLED_MARKERS.some((marker) => fs.existsSync(path.join(projectRoot, marker)));
}

/**
 * Absolute path to the globally installed `bin/ukit`, or null if it cannot be resolved.
 *
 * Resolving this matters for correctness, not tidiness: after `npm install -g` the
 * CURRENT process is still running the OLD code off the old module graph. Calling the
 * in-process install would reinstall the OLD templates and silently defeat the update.
 * Only a fresh child process picks up the newly written package.
 */
export function resolveGlobalUkitBin({ spawnSync = defaultSpawnSync } = {}) {
  const result = spawnSync('npm', ['root', '-g'], {
    encoding: 'utf8',
    timeout: NPM_QUERY_TIMEOUT_MS,
  });
  if (result.error || result.status !== 0 || typeof result.stdout !== 'string') {
    return null;
  }
  const binPath = path.join(result.stdout.trim(), ...UKIT_PACKAGE_NAME.split('/'), 'bin', 'ukit');
  return fs.existsSync(binPath) ? binPath : null;
}

/**
 * Run `ukit install` in `projectRoot` using the freshly installed global package.
 * Returns { ran, reason } so the caller can report accurately rather than claim an
 * install that never happened.
 */
export function runInstallAfterUpdate({
  projectRoot,
  spawnSync = defaultSpawnSync,
  execPath = process.execPath,
} = {}) {
  if (!hasUkitInstalled(projectRoot)) {
    return { ran: false, reason: 'not-a-ukit-project' };
  }

  const binPath = resolveGlobalUkitBin({ spawnSync });
  if (!binPath) {
    return { ran: false, reason: 'global-bin-not-found' };
  }

  const result = spawnSync(execPath, [binPath, 'install'], {
    cwd: projectRoot,
    stdio: 'inherit',
    timeout: NPM_INSTALL_TIMEOUT_MS,
  });
  if (result.error) {
    return { ran: false, reason: `install-failed: ${result.error.message}` };
  }
  if (result.status !== 0) {
    return { ran: false, reason: `install-exited-${result.status}` };
  }
  return { ran: true, reason: null };
}

export function updateUkit({ spawnSync = defaultSpawnSync } = {}) {
  const result = spawnSync('npm', ['install', '-g', UKIT_PACKAGE_NAME], {
    stdio: 'inherit',
    timeout: NPM_INSTALL_TIMEOUT_MS,
  });

  if (result.error) {
    throw new Error(`Failed to run npm install -g ${UKIT_PACKAGE_NAME}: ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(`npm install -g ${UKIT_PACKAGE_NAME} exited with code ${result.status}`);
  }

  return result;
}
