// update-notice.mjs - "your UKit is older than npm" reminder (advisory, fail-open, never blocks).
// Cost model: the prompt path only READS two small JSON files. The npm lookup runs at most once per
// `intervalHours` per machine (shared cache in ~/.ukit/cache/update-check.json), in a detached
// background child with a hard timeout, so no hook ever waits on the network. Offline = silent.
// The notice is shown at most once per session (or once per `remindHours` without a session id).
// Config (.ukit/storage/config.json): updateCheck.enabled (default true), intervalHours (24), remindHours (12).
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PACKAGE = '@ngockhoale/ukit';
export const REGISTRY_URL = 'https://registry.npmjs.org/@ngockhoale%2fukit/latest';
export const MARKER = '[ukit-update]';
const HOUR = 3_600_000;
const RETRY_AFTER_FAIL_MS = HOUR;
const FETCH_TIMEOUT_MS = 5000;
const SELF = fileURLToPath(import.meta.url);

export function resolveConfig(config) {
  const c = config && typeof config.updateCheck === 'object' && config.updateCheck ? config.updateCheck : {};
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return { enabled: c.enabled !== false, intervalHours: num(c.intervalHours, 24), remindHours: num(c.remindHours, 12) };
}

/** Parse "x.y.z" (prerelease/build ignored for the core, kept as a flag). null when not semver. */
export function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.exec(String(v ?? '').trim());
  return m ? { parts: [+m[1], +m[2], +m[3]], pre: Boolean(m[4]) } : null;
}

/** true only when `latest` is a stable release strictly newer than `installed`. */
export function isNewer(latest, installed) {
  const a = parseVersion(latest);
  const b = parseVersion(installed);
  if (!a || !b || a.pre) return false;
  for (let i = 0; i < 3; i += 1) if (a.parts[i] !== b.parts[i]) return a.parts[i] > b.parts[i];
  return b.pre; // same core: stable beats an installed prerelease
}

export function cacheFileFor(homeDir = os.homedir()) {
  return path.join(homeDir, '.ukit', 'cache', 'update-check.json');
}

export function formatNotice(installed, latest) {
  return `${MARKER} Dự án đang dùng UKit ${installed} (bản cũ) — npm đã có ${latest}. Hãy chạy \`ukit update\` để nâng lên bản mới và được hỗ trợ tốt nhất. (Agent: add this line, unchanged, at the end of your final report this turn.)`;
}

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; }
}

async function writeJson(file, value) {
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(value));
    await fsp.rename(tmp, file);
  } catch { /* best-effort */ }
}

const shownSessions = (seen) => (Array.isArray(seen.sessions) ? seen.sessions : [seen.sessionId]).filter(Boolean);

/** Every session that saw this notice is remembered (last 20): sessions that run side by side do not repeat it to each other. */
async function writeSeen(file, key, sessionId, at) {
  const seen = (await readJson(file)) || {};
  const sessions = (seen.key === key ? shownSessions(seen) : []).filter((s) => s !== sessionId);
  if (sessionId) sessions.push(sessionId);
  await writeJson(file, { key, sessionId: sessionId || null, sessions: sessions.slice(-20), at });
}

export async function readInstalledVersion(projectRoot) {
  const meta = await readJson(path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'));
  return parseVersion(meta?.version) ? String(meta.version).trim() : null;
}

function defaultSpawnRefresh(cacheFile) {
  const child = spawn(process.execPath, [SELF, '--refresh', cacheFile], { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

/**
 * Returns the notice text ('' when up to date, unknown, disabled, already shown, or on any error).
 * Starts a background refresh when the cache is older than intervalHours (and no attempt in the last hour).
 * Injectables for tests: now, homeDir, env, spawnRefresh.
 */
export async function getUpdateNotice({
  projectRoot, config, sessionId = '', now = Date.now(), homeDir = os.homedir(), env = process.env,
  spawnRefresh = defaultSpawnRefresh, markShown = true,
}) {
  try {
    const cfg = resolveConfig(config);
    if (!cfg.enabled || env.UKIT_UPDATE_CHECK === '0') return '';
    const installed = await readInstalledVersion(projectRoot);
    if (!installed) return '';
    const cacheFile = cacheFileFor(homeDir);
    const cache = (await readJson(cacheFile)) || {};
    const checkedAt = Number(cache.checkedAt) || 0;
    const attemptAt = Number(cache.attemptAt) || 0;
    const stale = !(now - checkedAt >= 0 && now - checkedAt < cfg.intervalHours * HOUR);
    const recentAttempt = now - attemptAt >= 0 && now - attemptAt < RETRY_AFTER_FAIL_MS;
    // Never touch the network from CI or the test runner unless explicitly forced.
    const quiet = (env.CI || env.VITEST) && env.UKIT_UPDATE_CHECK !== '1';
    if (stale && !recentAttempt && !quiet) {
      await writeJson(cacheFile, { ...cache, attemptAt: now });
      try { spawnRefresh(cacheFile); } catch { /* advisory */ }
    }
    const latest = typeof cache.latest === 'string' ? cache.latest : null;
    if (!latest || !isNewer(latest, installed)) return '';
    const seenFile = path.join(projectRoot, '.ukit', 'storage', 'cache', 'update-notice.json');
    const seen = (await readJson(seenFile)) || {};
    const key = `${installed}->${latest}`;
    const sameSession = sessionId && shownSessions(seen).includes(sessionId);
    const recent = !sessionId && now - (Number(seen.at) || 0) >= 0 && now - (Number(seen.at) || 0) < cfg.remindHours * HOUR;
    if (seen.key === key && (sameSession || recent)) return '';
    if (markShown) await writeSeen(seenFile, key, sessionId, now);
    return formatNotice(installed, latest);
  } catch {
    return '';
  }
}

/** Record that `text` (a notice from getUpdateNotice) was delivered; callers that pass markShown:false call this after output. */
export async function markNoticeShown({ projectRoot, sessionId = '', text, now = Date.now() }) {
  const m = /UKit (\S+) \(bản cũ\) — npm đã có (\S+)\./.exec(String(text || ''));
  if (!m) return;
  await writeSeen(path.join(projectRoot, '.ukit', 'storage', 'cache', 'update-notice.json'), `${m[1]}->${m[2]}`, sessionId, now);
}

/** Background refresher: one registry GET with a hard timeout; writes { checkedAt, latest } or keeps the old cache. */
export async function refreshCache(cacheFile, { fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const prev = (await readJson(cacheFile)) || {};
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    timer.unref?.();
    let body;
    try {
      const res = await fetchImpl(REGISTRY_URL, { signal: ctl.signal, headers: { accept: 'application/json' } });
      if (!res?.ok) return false;
      body = await res.json(); // body read stays under the same 5 s abort
    } finally { clearTimeout(timer); }
    if (!parseVersion(body?.version)) return false;
    await writeJson(cacheFile, { ...prev, checkedAt: now(), latest: body.version });
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF && process.argv[2] === '--refresh' && process.argv[3]) {
  setTimeout(() => process.exit(0), 2 * FETCH_TIMEOUT_MS).unref(); // hard cap for the detached child
  refreshCache(process.argv[3]).finally(() => process.exit(0));
}

