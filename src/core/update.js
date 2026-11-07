import { spawnSync as defaultSpawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { spawnNpm } from './npmCommand.js';

export const UKIT_PACKAGE_NAME = '@ngockhoale/ukit';

// Markers that a directory is a project someone has already run `ukit install` in.
// `ukit update` refreshes such a project automatically; it must never scaffold a
// directory that merely happens to be the shell's cwd (install writes .claude/,
// CLAUDE.md and edits .gitignore — an unwanted surprise in, say, a home directory).
// FR-015 (W2-C1): only UKit-specific state counts — the install metadata/state
// tree (.claude/ukit/) or the storage root (.ukit/). A plain Claude Code repo
// carries .claude/ + CLAUDE.md without ever having been installed, so those
// generic engine files are deliberately NOT markers.
const INSTALLED_MARKERS = ['.ukit', '.claude/ukit'];

// BUG-C21-12 (SPEC FR-005): spawnSync defaults to NO timeout, so a wedged npm
// (network partition, hung credential helper) would block the CLI forever.
// Per-operation CLI budgets: a pure `npm root -g` resolution is cheap (~15s);
// `npm install -g` and the post-update reinstall child get a generous 10-minute
// bound so slow-but-alive installs still finish.
// killSignal SIGKILL, not the default SIGTERM: a wedged child that ignores
// SIGTERM (npm's signal-exit cleanup handler can itself wedge) would keep
// spawnSync waiting past the timeout — verified on Node v22: SIGTERM on a
// signal-ignoring child blocks indefinitely, SIGKILL returns ~immediately with
// ETIMEDOUT. Direct-child kill only (no process-group tree kill): these are
// short-lived CLI one-shots; the detached-group TERM→KILL posture stays in
// template_project/.claude/ukit/runtime/hook-process.mjs where hooks need it.
export const NPM_QUERY_TIMEOUT_MS = 15_000;
export const NPM_INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const KILL_ON_TIMEOUT = 'SIGKILL';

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
  return resolveGlobalUkitBinDetailed({ spawnSync }).binPath;
}

// Detailed variant: also reports WHY resolution failed, so callers can surface
// a timeout as actionable ("npm query timed out — is the network/proxy wedged?")
// instead of misattributing it to a missing file.
function resolveGlobalUkitBinDetailed({ spawnSync = defaultSpawnSync } = {}) {
  const result = spawnNpm(['root', '-g'], {
    encoding: 'utf8',
    timeout: NPM_QUERY_TIMEOUT_MS,
    killSignal: KILL_ON_TIMEOUT,
  }, { spawnSync });
  if (result.error || result.status !== 0 || typeof result.stdout !== 'string') {
    return { binPath: null, timedOut: result.error?.code === 'ETIMEDOUT' };
  }
  const binPath = path.join(result.stdout.trim(), ...UKIT_PACKAGE_NAME.split('/'), 'bin', 'ukit');
  return { binPath: fs.existsSync(binPath) ? binPath : null, timedOut: false };
}

/**
 * Version of the globally installed UKit package as it is on disk NOW, or null if unreadable.
 * `packageVersion` in the running process is the OLD code's version (the process predates
 * `npm install -g`), so it must never be printed as the post-update version.
 */
export function readInstalledGlobalVersion({ spawnSync = defaultSpawnSync } = {}) {
  try {
    const { binPath } = resolveGlobalUkitBinDetailed({ spawnSync });
    if (!binPath) return null;
    const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(binPath), '..', 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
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

  const { binPath, timedOut } = resolveGlobalUkitBinDetailed({ spawnSync });
  if (!binPath) {
    return { ran: false, reason: timedOut ? 'global-root-query-timeout' : 'global-bin-not-found' };
  }

  const result = spawnSync(execPath, [binPath, 'install'], {
    cwd: projectRoot,
    stdio: 'inherit',
    timeout: NPM_INSTALL_TIMEOUT_MS,
    killSignal: KILL_ON_TIMEOUT,
  });
  if (result.error) {
    return { ran: false, reason: `install-failed: ${result.error.message}` };
  }
  if (result.status !== 0) {
    return { ran: false, reason: `install-exited-${result.status}` };
  }
  return { ran: true, reason: null };
}

/**
 * Refresh the user-scoped Codex advisor with the freshly installed global package when no
 * project install ran (that install already refreshes it). Advisory: never throws.
 */
export function runAdvisorRefreshAfterUpdate({
  spawnSync = defaultSpawnSync,
  execPath = process.execPath,
} = {}) {
  try {
    const { binPath } = resolveGlobalUkitBinDetailed({ spawnSync });
    if (!binPath) return { ran: false, reason: 'global-bin-not-found' };
    // --refresh-only: upgrade an advisor UKit already installed; never seed it for users
    // who did not select the Codex adapter.
    const result = spawnSync(execPath, [binPath, 'advisor', 'install', '--refresh-only'], {
      stdio: 'inherit',
      timeout: NPM_QUERY_TIMEOUT_MS,
      killSignal: KILL_ON_TIMEOUT,
    });
    if (result.error) return { ran: false, reason: result.error.message };
    return { ran: result.status === 0, reason: result.status === 0 ? null : `exited-${result.status}` };
  } catch (error) {
    return { ran: false, reason: error?.message ?? String(error) };
  }
}

export function updateUkit({ spawnSync = defaultSpawnSync } = {}) {
  const result = spawnNpm(['install', '-g', UKIT_PACKAGE_NAME], {
    stdio: 'inherit',
    timeout: NPM_INSTALL_TIMEOUT_MS,
    killSignal: KILL_ON_TIMEOUT,
  }, { spawnSync });

  if (result.error) {
    throw new Error(`Failed to run npm install -g ${UKIT_PACKAGE_NAME}: ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(`npm install -g ${UKIT_PACKAGE_NAME} exited with code ${result.status}`);
  }

  return result;
}
