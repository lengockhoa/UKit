// self-improve-trigger.mjs — fire-and-forget launcher for `ukit self-improve`.
//
// Called from every engine's natural lifecycle point:
//   * Claude Code  — SessionEnd  (session-episode.sh)
//   * omp          — session_stop (same script via ukit-bridge.js)
//   * Codex        — route-task.mjs, the helperCommand Codex runs per task
//                    (Codex has no hook lifecycle)
//
// Contract:
//   * NEVER blocks the caller: the CLI runs detached (own process group,
//     stdio ignored, unref'd); this module returns in a few ms.
//   * NEVER throws; every failure is a silent no-op — self-improvement is
//     background work and must not add noise to a user's session.
//   * Cheap gates first: config opt-out (learning.selfImprove.enabled:false),
//     the pass's own rate-limit stamp, and the CLI locator. The locator
//     (.ukit/storage/cli.json, written by `ukit install`) holds absolute
//     node + bin paths, so GUI-launched hosts without nvm on PATH still work;
//     without it there is no trusted CLI to launch and the trigger no-ops.
//
// CLI: node self-improve-trigger.mjs [projectRoot]

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const MIN_INTERVAL_MS = 10 * 60 * 1000;

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

// The locator is a project file: never trust it blindly. `bin` must be the
// `bin/ukit` of a directory whose package.json names @ngockhoale/ukit, and
// `node` must be a node executable — a committed/forged cli.json cannot turn
// the trigger into an arbitrary-binary launcher.
export function resolveCliLocator(projectRoot) {
  const locator = readJson(path.join(projectRoot, '.ukit', 'storage', 'cli.json'));
  if (!locator || typeof locator.node !== 'string' || typeof locator.bin !== 'string') return null;
  if (!/^node(\.exe)?$/i.test(path.basename(locator.node))) return null;
  if (path.basename(locator.bin) !== 'ukit' || path.basename(path.dirname(locator.bin)) !== 'bin') return null;
  const pkg = readJson(path.join(path.dirname(locator.bin), '..', 'package.json'));
  if (pkg?.name !== '@ngockhoale/ukit') return null;
  if (!fs.existsSync(locator.node) || !fs.existsSync(locator.bin)) return null;
  return { node: locator.node, bin: locator.bin };
}

export function selfImproveDue(projectRoot, now = Date.now()) {
  const config = readJson(path.join(projectRoot, '.ukit', 'storage', 'config.json'));
  if (config?.learning?.selfImprove?.enabled === false) return false;
  const stamp = readJson(path.join(projectRoot, '.ukit', 'storage', 'learning', 'self-improve.json'));
  const lastRunAt = Date.parse(stamp?.lastRunAt ?? '');
  return !(Number.isFinite(lastRunAt) && now - lastRunAt < MIN_INTERVAL_MS);
}

// Returns true when a pass was launched.
export function triggerSelfImprove({ projectRoot, now = Date.now(), spawnImpl = spawn } = {}) {
  try {
    if (typeof projectRoot !== 'string' || projectRoot.length === 0) return false;
    const root = path.resolve(projectRoot);
    if (!selfImproveDue(root, now)) return false;
    const cli = resolveCliLocator(root);
    if (!cli) return false;
    const env = { ...process.env };
    // Hook self-deadlines must not leak into a background pass.
    delete env.UKIT_HOOK_DEADLINE_MS;
    const child = spawnImpl(cli.node, [cli.bin, 'self-improve', '--if-due', '--quiet'], {
      cwd: root,
      env,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.on?.('error', () => {});
    child.unref?.();
    return true;
  } catch {
    return false;
  }
}

function isMainModule() {
  try {
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    const invoked = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
    return self === invoked;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  triggerSelfImprove({ projectRoot: process.argv[2] || process.env.CLAUDE_PROJECT_DIR || process.cwd() });
}
