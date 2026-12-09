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
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  // A stamp in the future (clock skew/rewind) is not evidence of a recent run.
  return !(Number.isFinite(lastRunAt) && now - lastRunAt >= 0 && now - lastRunAt < MIN_INTERVAL_MS);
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

// ---- Episode CLI resolution + session-start trigger (3.5.4) ----------------
// One resolver for every episode/self-improve spawn: the project-pinned CLI
// (cli.json) wins. Without it the PATH `ukit` is used ONLY when it is not older
// than the project's installed runtime - an older CLI writes the wrong record
// shape, so it is refused and the reason is left in episode-cli.json, which
// `ukit doctor` prints. Async fs only; the PATH version probe is cached by
// binary path + mtime and only ever runs in a detached worker or the SessionEnd
// hook's own (already bounded) CLI probe step, never in the SessionStart hook.
export const EPISODE_START_MIN_INTERVAL_MS = 10 * 60 * 1000;
const CLI_STATE_REL = path.join('.ukit', 'storage', 'learning', 'episode-cli.json');
const START_MARKER_REL = path.join('.ukit', 'storage', 'learning', 'episode-start.json');
const RESULT_REL = path.join('.ukit', 'storage', 'learning', 'episode-start-result.json');
const PROBE_CACHE_REL = path.join('.ukit', 'storage', 'cache', 'ukit-cli-probe.json');

function parseVersion(text) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text ?? ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
export function compareVersions(a, b) {
  const x = parseVersion(a); const y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

async function readJsonAsync(file) {
  try { return JSON.parse(await fs.promises.readFile(file, 'utf8')); } catch { return null; }
}
// Advisory state only, and never a reason to resurrect a project: when `<root>/.ukit/storage`
// is gone (project deleted, temp dir torn down while a detached worker was still running) the
// write is dropped instead of `mkdir -p`-ing the whole tree back into existence.
async function writeJsonAsync(file, value) {
  try {
    const marker = path.join('.ukit', 'storage');
    const at = file.lastIndexOf(marker);
    if (at >= 0) {
      try { await fs.promises.stat(file.slice(0, at + marker.length)); } catch { return; }
    }
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, `${JSON.stringify(value)}\n`, 'utf8');
    await fs.promises.rename(tmp, file);
  } catch { /* advisory state only */ }
}

// Version of the runtime installed in this project (what the CLI must not be older than).
async function projectRuntimeVersion(projectRoot) {
  const meta = await readJsonAsync(path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'));
  return typeof meta?.version === 'string' ? meta.version : null;
}

// PATH lookup of `ukit`. On win32 npm installs `ukit.cmd` (and an extensionless sh shim that
// Windows cannot execute), so the bare name is never tried there: PATHEXT order decides.
// `platform` is injectable so the Windows branch is unit-testable off Windows.
async function findOnPath(name, env = process.env, platform = process.platform) {
  const win = platform === 'win32';
  const sep = win ? ';' : path.delimiter;
  const pathVar = win ? (env.PATH ?? env.Path ?? env.path) : env.PATH;
  const exts = win
    ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  // path.join IS path.win32.join on a real Windows host; keeping it host-native also lets the
  // injected-platform unit test stat real files off Windows.
  const join = path.join;
  for (const dir of String(pathVar ?? '').split(sep).filter(Boolean)) {
    for (const ext of exts) {
      const file = join(dir, `${name}${ext}`);
      try { const st = await fs.promises.stat(file); if (st.isFile()) return { file, mtimeMs: st.mtimeMs }; } catch { /* next */ }
    }
  }
  return null;
}

// How to execute an ABSOLUTE binary path. POSIX and win32 .exe/.com spawn directly (no shell,
// so a timeout kill reaches the real process). Only win32 .cmd/.bat needs cmd.exe; the path is
// quoted because shell:true concatenates the command into one string.
function spawnSpec(file, platform = process.platform) {
  const shell = platform === 'win32' && /\.(cmd|bat)$/i.test(file);
  return { cmd: shell && /\s/.test(file) ? `"${file}"` : file, shell };
}

function runVersion(file, platform) {
  return new Promise((resolve) => {
    let out = '';
    let child;
    const spec = spawnSpec(file, platform);
    try {
      // 5s, not 2s: a loaded host can take >2s just to start the CLI, and a timed-out probe reads
      // as "version unknown", which would wrongly accept an older CLI.
      child = spawn(spec.cmd, ['--version'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, killSignal: 'SIGKILL', ...(spec.shell ? { shell: true } : {}) });
    } catch { resolve(null); return; }
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => resolve(null));
    child.on('close', () => resolve(parseVersion(out) ? out.trim() : null));
  });
}

async function pathCliVersion(projectRoot, env = process.env, platform = process.platform) {
  const found = await findOnPath('ukit', env, platform);
  if (!found) return { version: null, file: null };
  const cacheFile = path.join(projectRoot, PROBE_CACHE_REL);
  const cache = await readJsonAsync(cacheFile);
  if (cache?.file === found.file && cache.mtimeMs === found.mtimeMs && cache.version) return { version: cache.version, file: found.file };
  const version = await runVersion(found.file, platform);
  if (version) await writeJsonAsync(cacheFile, { file: found.file, mtimeMs: found.mtimeMs, version });
  return { version, file: found.file };
}

// -> { cmd, pre, shell, source } | { reason }. Records the outcome for doctor. For the PATH
// source `cmd` is the ABSOLUTE path that was probed (the probed binary is the one executed).
export async function resolveEpisodeCli(projectRoot, env = process.env, platform = process.platform) {
  const stateFile = path.join(projectRoot, CLI_STATE_REL);
  const located = resolveCliLocator(projectRoot);
  if (located) {
    await writeJsonAsync(stateFile, { ok: true, source: 'cli.json', at: new Date().toISOString() });
    return { cmd: located.node, pre: [located.bin], shell: false, source: 'cli.json' };
  }
  const runtime = await projectRuntimeVersion(projectRoot);
  const probe = await pathCliVersion(projectRoot, env, platform);
  let reason = null;
  if (!probe.file) reason = 'cli.json missing/invalid and no ukit on PATH';
  // Refuse only a CLI PROVABLY older than the runtime; an unreadable version is not proof.
  else if (runtime && probe.version && compareVersions(probe.version, runtime) === -1) {
    reason = `cli.json missing/invalid and PATH ukit ${probe.version} is older than the project runtime ${runtime}`;
  }
  if (reason) {
    await writeJsonAsync(stateFile, { ok: false, reason: `${reason} - rerun ukit install`, at: new Date().toISOString() });
    return { reason };
  }
  await writeJsonAsync(stateFile, { ok: true, source: 'path', at: new Date().toISOString() });
  const spec = spawnSpec(probe.file, platform);
  return { cmd: spec.cmd, pre: [], shell: spec.shell, source: 'path' };
}

// SessionStart (every source): throttled, detached, bounded. Writes the marker BEFORE
// spawning so a compact storm cannot launch twice. Returns true when a worker was launched.
export async function triggerEpisodeStart({ projectRoot, now = Date.now(), spawnImpl = spawn } = {}) {
  try {
    if (typeof projectRoot !== 'string' || !projectRoot) return false;
    const root = path.resolve(projectRoot);
    const config = await readJsonAsync(path.join(root, '.ukit', 'storage', 'config.json'));
    if (config?.learning?.episodes?.autoWrite !== true) return false;
    const marker = path.join(root, START_MARKER_REL);
    const last = Number((await readJsonAsync(marker))?.at);
    if (Number.isFinite(last) && last <= now && now - last < EPISODE_START_MIN_INTERVAL_MS) return false;
    await writeJsonAsync(marker, { at: now });
    const env = { ...process.env };
    delete env.UKIT_HOOK_DEADLINE_MS;
    const child = spawnImpl(process.execPath, [fileURLToPath(import.meta.url), '--episode-start', root], {
      cwd: root, env, detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.on?.('error', () => {});
    child.unref?.();
    return true;
  } catch {
    return false;
  }
}

// Detached worker body: resolve the CLI, then `memory episode --start` (bounded).
// Records its outcome next to the marker (episode-start-result.json) so a failed spawn or
// dead worker is visible in `ukit doctor` instead of silently costing the throttle window.
export async function runEpisodeStartWorker(projectRoot) {
  // The project vanished between the trigger and this worker: exit quietly, create nothing.
  try { await fs.promises.stat(path.join(projectRoot, '.ukit', 'storage')); } catch { return { ok: false, reason: 'project gone' }; }
  const resultFile = path.join(projectRoot, RESULT_REL);
  const done = async (outcome) => { await writeJsonAsync(resultFile, { ...outcome, at: new Date().toISOString() }); return outcome; };
  await writeJsonAsync(resultFile, { ok: null, state: 'started', at: new Date().toISOString() });
  const cli = await resolveEpisodeCli(projectRoot);
  if (cli.reason) return done({ ok: false, reason: cli.reason });
  return new Promise((resolve) => {
    let child;
    let out = '';
    try {
      child = spawn(cli.cmd, [...cli.pre, 'memory', 'episode', '--start'], {
        cwd: projectRoot, stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000, killSignal: 'SIGKILL', ...(cli.shell ? { shell: true } : {}),
      });
    } catch (e) { resolve(done({ ok: false, reason: `spawn failed: ${e?.message ?? e}` })); return; }
    child.stdout.on('data', (d) => { if (out.length < 4096) out += d; });
    child.on('error', (e) => resolve(done({ ok: false, reason: `spawn error: ${e?.message ?? e}` })));
    child.on('close', (code, signal) => {
      const m = /recorded=(\d+) skipped=(\d+) failed=(\d+)/.exec(out);
      if (code === 0 && m) resolve(done({ ok: true, recorded: Number(m[1]), skipped: Number(m[2]), failed: Number(m[3]) }));
      else resolve(done({ ok: false, reason: signal ? `killed by ${signal} (timeout)` : `exit ${code}` }));
    });
  });
}

// No fs here: this runs at IMPORT time, which for the SessionStart/route-task paths is inside an
// armed hook deadline (no sync fs there, ever). Node already resolved the main entry's symlinks
// when it built import.meta.url, and every launcher (the detached worker, a direct
// `node self-improve-trigger.mjs`) passes that same resolved path, so a URL compare is exact.
function isMainModule() {
  try {
    return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
  } catch {
    return false;
  }
}

// A symlinked entry path (`.codex/ukit/...` -> real dir) keeps its link spelling in argv[1] while
// import.meta.url is the real path, so the URL compare misses. Only the worker launch (which
// carries --episode-start, never the hook's plain import) pays an ASYNC realpath to compare again.
async function isEpisodeStartEntry() {
  if (process.argv[2] !== '--episode-start' || !process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(await fs.promises.realpath(process.argv[1])).href;
  } catch {
    return false;
  }
}

function runEpisodeStartEntry() {
  runEpisodeStartWorker(path.resolve(process.argv[3] || process.cwd())).catch(() => {}).finally(() => process.exit(0));
}

if (isMainModule()) {
  if (process.argv[2] === '--episode-start') runEpisodeStartEntry();
  else triggerSelfImprove({ projectRoot: process.argv[2] || process.env.CLAUDE_PROJECT_DIR || process.cwd() });
} else if (process.argv[2] === '--episode-start') {
  isEpisodeStartEntry().then((yes) => { if (yes) runEpisodeStartEntry(); }).catch(() => {});
}
