// UVE worker hygiene (node: builtins only). Contract + helpers; see docs/release/uve-isolation.md.
//
// Contract: an action must leave its worker as it found it. After an action the worker holds no new timers,
// handles, listeners-on-globals, env changes or global properties. Any difference marks the worker `dirty`
// and it is retired (fresh process) — it is never reused "to see if it works". Recycling happens only between
// actions, never mid-action.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const BASE_GLOBALS = () => new Set(Object.getOwnPropertyNames(globalThis));

// Module caches: every CommonJS module (and so every module-level singleton) loaded in this process. ESM has no public
// cache listing, which the verdict reports as unobservable instead of claiming it clean.
const moduleCache = () => Object.keys(createRequire(import.meta.url).cache ?? {}).sort();

function handleKinds() {
  const out = {};
  const list = typeof process._getActiveHandles === 'function' ? process._getActiveHandles() : null;
  if (list) for (const h of list) { const k = h?.constructor?.name ?? 'unknown'; out[k] = (out[k] ?? 0) + 1; }
  const reqs = typeof process._getActiveRequests === 'function' ? process._getActiveRequests().length : null;
  return { handles: list ? out : null, requests: reqs };
}

// Snapshot the leak-relevant state of the current node runtime. Timers: `process.getActiveResourcesInfo()`
// (node >= 17.3) names Timeout/Immediate resources; null where unavailable (then the verdict says so).
export function snapshotRuntime() {
  const res = typeof process.getActiveResourcesInfo === 'function' ? process.getActiveResourcesInfo() : null;
  const resources = {};
  if (res) for (const r of res) resources[r] = (resources[r] ?? 0) + 1;
  const { handles, requests } = handleKinds();
  return {
    globals: [...BASE_GLOBALS()].sort(),
    resources: res ? resources : null,
    handles, requests,
    env: { ...process.env },
    modules: moduleCache(),
    listeners: process.eventNames().map(String).sort().map((n) => `${n}:${process.listenerCount(n)}`),
  };
}

const diffCounts = (a, b) => {
  const out = {};
  for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) { const d = (b?.[k] ?? 0) - (a?.[k] ?? 0); if (d > 0) out[k] = d; }
  return out;
};

// Compare two snapshots. Only growth counts as a leak (an action closing a pre-existing handle is fine).
export function detectLeaks(before, after) {
  const findings = [];
  const addedGlobals = after.globals.filter((g) => !before.globals.includes(g));
  if (addedGlobals.length) findings.push({ kind: 'globals', detail: addedGlobals });
  const res = diffCounts(before.resources, after.resources);
  if (Object.keys(res).length) findings.push({ kind: 'active-resources', detail: res });
  const hd = diffCounts(before.handles, after.handles);
  if (Object.keys(hd).length) findings.push({ kind: 'active-handles', detail: hd });
  if (before.requests != null && after.requests > before.requests) findings.push({ kind: 'active-requests', detail: after.requests - before.requests });
  const envChanged = [...new Set([...Object.keys(before.env), ...Object.keys(after.env)])].filter((k) => before.env[k] !== after.env[k]);
  if (envChanged.length) findings.push({ kind: 'env', detail: envChanged });
  const bl = new Set(before.listeners);
  const newListeners = after.listeners.filter((l) => !bl.has(l));
  if (newListeners.length) findings.push({ kind: 'process-listeners', detail: newListeners });
  const loaded = new Set(before.modules ?? []);
  const newModules = (after.modules ?? []).filter((m) => !loaded.has(m));
  if (newModules.length) findings.push({ kind: 'module-cache', detail: newModules });
  const unobservable = ['esm module cache (no public listing)'];
  if (before.resources == null) unobservable.push('timers (process.getActiveResourcesInfo unavailable)');
  if (before.handles == null) unobservable.push('handles (process._getActiveHandles unavailable)');
  return { clean: findings.length === 0, findings, unobservable };
}

// KEEP (test-only export): only coverage of the leak-detection contract (uveWorkerProtocol.test.js; docs/release/uve-isolation.md).
// Run `action` between two snapshots. A synchronous/async action's own awaited work is finished before `after`.
export async function checkAction(action, { settleMs = 0 } = {}) {
  const before = snapshotRuntime();
  let error = null;
  try { await action(); } catch (e) { error = e; }
  if (settleMs) await new Promise((r) => setTimeout(r, settleMs));
  const verdict = detectLeaks(before, snapshotRuntime());
  return { ...verdict, error };
}

// Kill a process and all its descendants. POSIX: signal the process group (workers are spawned detached).
// Windows: `taskkill /pid <pid> /T /F`. Both the platform and the primitives are injectable for unit tests;
// the Windows path is exercised by injection only, never executed here.
export function killProcessTree(pid, { platform = process.platform, run = spawnSync, kill = process.kill.bind(process), signal = 'SIGKILL' } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return { ok: false, how: 'none', error: 'invalid pid' };
  try {
    if (platform === 'win32') {
      const r = run('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
      return { ok: r?.status === 0, how: 'taskkill', command: ['taskkill', '/pid', String(pid), '/T', '/F'] };
    }
    kill(-pid, signal);
    return { ok: true, how: 'process-group' };
  } catch (e) {
    return { ok: false, how: platform === 'win32' ? 'taskkill' : 'process-group', error: e.code ?? e.message }; // ESRCH = already gone
  }
}

// Recycle policy for a long-lived worker: retire it BETWEEN actions once it has run `maxActions` actions or its
// RSS exceeds `maxRssMb`, or it was marked dirty. `busy` (an action in flight) always vetoes: never mid-action.
export const DEFAULT_RECYCLE = Object.freeze({ maxActions: 50, maxRssMb: 1024 });
export function shouldRecycle(state, policy = DEFAULT_RECYCLE) {
  if (state.busy) return { recycle: false, reason: 'action in flight (never recycle mid-action)' };
  if (state.dirty) return { recycle: true, reason: 'dirty: hygiene check found a leak' };
  if (Number.isFinite(policy.maxActions) && state.actions >= policy.maxActions) return { recycle: true, reason: `actions ${state.actions} >= ${policy.maxActions}` };
  if (Number.isFinite(policy.maxRssMb) && Number.isFinite(state.rssMb) && state.rssMb >= policy.maxRssMb) return { recycle: true, reason: `rss ${state.rssMb} MB >= ${policy.maxRssMb} MB` };
  return { recycle: false, reason: 'within limits' };
}
