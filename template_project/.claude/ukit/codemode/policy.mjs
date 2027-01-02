// Code Mode policy: configuration, execution-mode decision, outcome tracking and suspensions.
// Safety checks (owner STOP, suspensions, breaker, risky effects) apply in EVERY mode; modes only change how eagerly
// programmatic execution is chosen. Code Mode is OFF by default; an explicit `codeMode.enabled:true` turns it on and an
// explicit `enabled:false` (or a user suspension) always wins and survives restarts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { DEFAULT_BUDGETS, RECOVERY_POLICY, isTestRuntime } from './contracts.mjs';
import * as breaker from './breaker.mjs';
import * as registry from './registry.mjs';
import { withFileLock } from './filelock.mjs';
import { stopScopeIds } from './stop-scope.mjs';

const MiB = 1024 * 1024;
export const MODES = Object.freeze(['auto', 'traditional', 'prefer']);
export const CODE_MODE_DEFAULTS = Object.freeze({
  enabled: false,
  mode: 'auto',
  writes: false,
  budgets: Object.freeze({ ...DEFAULT_BUDGETS, maxIntermediateBytes: 8 * MiB }),
  breaker: Object.freeze({ threshold: 2, cooldownMs: 60_000, maxCooldownMs: 15 * 60_000, halfOpenProbes: 1, budgetViolationThreshold: 3 }),
  registry: Object.freeze({ ttlMs: 7 * 24 * 3600_000, maxEntries: 200 }),
  diagnostics: Object.freeze({ retentionHours: 24, maxBytes: 50 * MiB }),
});

// ---- small fs helpers shared by the codemode modules (never throw) ----
export const storageDir = (projectRoot) => path.join(projectRoot, '.ukit', 'storage', 'codemode');
export function readJsonTolerant(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return fallback; }
}
export function writeJsonAtomic(file, obj) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, file);
    return true;
  } catch { try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ } return false; }
}

// ---- configuration ----
const int = (v, d, min, max) => (Number.isFinite(v) && v >= min ? Math.min(max, Math.floor(v)) : d);
export function readCodeModeConfig(projectRoot) {
  const raw = readJsonTolerant(path.join(projectRoot, '.ukit', 'storage', 'config.json'), null);
  const u = raw && typeof raw === 'object' && raw.codeMode && typeof raw.codeMode === 'object' ? raw.codeMode : {};
  const D = CODE_MODE_DEFAULTS;
  const b = u.budgets && typeof u.budgets === 'object' ? u.budgets : {};
  const budgets = { ...D.budgets };
  for (const k of Object.keys(D.budgets)) budgets[k] = int(b[k], D.budgets[k], 1, Number.MAX_SAFE_INTEGER);
  const br = u.breaker && typeof u.breaker === 'object' ? u.breaker : {};
  const cooldownMs = int(br.cooldownMs, D.breaker.cooldownMs, 1000, 24 * 3600_000);
  const rg = u.registry && typeof u.registry === 'object' ? u.registry : {};
  const dg = u.diagnostics && typeof u.diagnostics === 'object' ? u.diagnostics : {};
  return {
    enabled: typeof u.enabled === 'boolean' ? u.enabled : D.enabled,
    mode: MODES.includes(u.mode) ? u.mode : D.mode,
    writes: typeof u.writes === 'boolean' ? u.writes : D.writes,
    budgets,
    breaker: {
      threshold: int(br.threshold, D.breaker.threshold, 1, 10), cooldownMs,
      maxCooldownMs: Math.max(cooldownMs, int(br.maxCooldownMs, D.breaker.maxCooldownMs, 1000, 24 * 3600_000)), halfOpenProbes: 1, budgetViolationThreshold: int(br.budgetViolationThreshold, D.breaker.budgetViolationThreshold, 1, 10),
    },
    registry: { ttlMs: int(rg.ttlMs, D.registry.ttlMs, 60_000, 90 * 24 * 3600_000), maxEntries: int(rg.maxEntries, D.registry.maxEntries, 1, 200) },
    diagnostics: { retentionHours: int(dg.retentionHours, D.diagnostics.retentionHours, 1, 24 * 7), maxBytes: int(dg.maxBytes, D.diagnostics.maxBytes, MiB, 50 * MiB) },
  };
}

/** Hash of the settings that change what evidence means (budgets, breaker, writes) — not mode/enabled. */
export function configHash(cfg) {
  return createHash('sha256').update(JSON.stringify({ b: cfg.budgets, k: cfg.breaker, w: cfg.writes })).digest('hex').slice(0, 16);
}

/** Persist the user's on/off choice into `.ukit/storage/config.json` (`codeMode.enabled`); a corrupt file is never overwritten. */
export function setEnabled(projectRoot, enabled) {
  const file = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  const exists = fs.existsSync(file);
  const raw = exists ? readJsonTolerant(file, undefined) : {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  raw.codeMode = { ...(raw.codeMode && typeof raw.codeMode === 'object' ? raw.codeMode : {}), enabled: Boolean(enabled) };
  return writeJsonAtomic(file, raw);
}

// ---- persisted breaker/suspension state ----
const stateFile = (projectRoot) => path.join(storageDir(projectRoot), 'policy-state.json');
const loadState = (projectRoot) => breaker.normalizeState(readJsonTolerant(stateFile(projectRoot), null));
const saveState = (projectRoot, state) => writeJsonAtomic(stateFile(projectRoot), state);
/** load -> fn(state, ctl) -> save (unless fn sets ctl.dirty=false) under a cross-process lock, so concurrent outcomes cannot drop each other's changes (e.g. a user suspension). fn is sync. */
function mutateState(projectRoot, fn) {
  const run = () => { const state = loadState(projectRoot); const ctl = { dirty: true }; const r = fn(state, ctl); if (ctl.dirty) saveState(projectRoot, state); return r; };
  try { fs.mkdirSync(storageDir(projectRoot), { recursive: true }); return withFileLock(stateFile(projectRoot), run); }
  catch (e) { if (e?.code === 'LOCK_TIMEOUT') return run(); throw e; } // a wedged live owner must not stop outcomes from being recorded
}
const providerOf = (modelKey, provider) => provider || registry.parseModelKey(modelKey).provider || null;
const modelCircuit = (modelKey) => `model:${modelKey || 'unknown'}`;
const toolCircuit = (t) => `tool:${t}`;

let stopModule = null;
async function ownerStopActive(projectRoot, sessionId, verified = true) {
  try {
    stopModule ||= await import('../runtime/execution-ledger.mjs');
    return { stop: Boolean(await stopModule.ownerStopGovernsStart(projectRoot, stopScopeIds(projectRoot, [sessionId], verified))), checked: true };
  } catch { return { stop: false, checked: false }; }
}

const deny = (reasons, extra = {}) => ({ allow: false, strategy: 'traditional', reasons, ...extra });

// A settings rule that names a tool with no (or a match-everything) specifier denies/asks for every target of it.
const BLANKET = /^([A-Za-z_][\w-]*)(?:\((?:\*{1,2})?\))?$/;
async function authorizationBlocks(projectRoot, tools, env) {
  if (!tools.length) return false;
  try {
    const [{ loadPermissionRules }, { createToolSet }] = await Promise.all([import('./broker.mjs'), import('./tools.mjs')]);
    const rules = loadPermissionRules(projectRoot, env);
    if (rules.error) return true; // the broker fails closed on unreadable settings; a program would only be denied call by call
    const set = createToolSet({ writes: false });
    const blanket = new Set(rules.rules.map((r) => BLANKET.exec(String(r).trim())?.[1]).filter(Boolean));
    const covered = (name) => { const t = set.get(name); if (!t) return false; const hosts = new Set(t.hosts ?? []); if (!t.write) hosts.add('Read'); return [...hosts].some((h) => blanket.has(h)); };
    return tools.every(covered);
  } catch { return false; }
}

const MAX_DEPENDENCY_DEPTH = 6;
const MIN_REMAINING_MS = 250; // below this the engine start-up alone would eat the budget
/**
 * Should this call run as a program? Order: owner STOP, disabled, traditional mode, task shape, suspensions, trust+breaker.
 * `taskShape` {expectedToolCalls, intermediateBytesEstimate, expectedResultBytes, risk, writes, reads, dependsOnDepth, nativeAlternative}
 * is optional advice from the caller. Modes: `auto` needs >= 3 expected calls and defers to a native alternative (e.g. query-index);
 * `prefer` admits >= 2 calls and still uses the program when a native alternative exists. A task that mixes reads and writes
 * runs as `hybrid`: reads in a program, every write through the ordinary tools (traditional -> program -> traditional).
 * Seams: deadlineAt (epoch ms), loadavg, cpus, env.
 */
export async function decide({ projectRoot, sessionId = '-', integration = null, modelKey = null, provider = null, tools = [], taskShape = null, now = Date.now(), deadlineAt = null, loadavg = null, cpus = null, env = process.env, sessionVerified = true } = {}) {
  const stop = await ownerStopActive(projectRoot, sessionId, sessionVerified);
  if (stop.stop) return deny(['owner-stop'], { scope: 'session' });
  const cfg = readCodeModeConfig(projectRoot);
  if (!cfg.enabled) return deny(['disabled'], { scope: 'global' });
  if (cfg.mode === 'traditional') return deny(['mode-traditional']);
  const prefer = cfg.mode === 'prefer';

  const ts = taskShape && typeof taskShape === 'object' ? taskShape : {};
  let hybrid = false;
  if (ts.risk === 'high') return deny(['risky-effects']);
  if (ts.writes === true) { if (ts.reads === true) hybrid = true; else return deny(['risky-effects']); }
  if (Number.isFinite(ts.expectedToolCalls) && ts.expectedToolCalls < (prefer ? 2 : 3)) return deny(['too-few-calls']); // a program only adds overhead
  if (Number.isFinite(ts.intermediateBytesEstimate) && ts.intermediateBytesEstimate > cfg.budgets.maxIntermediateBytes) return deny(['intermediate-over-budget']);
  // the program must shrink what enters the context; a result about as large as its inputs saves nothing
  if (Number.isFinite(ts.intermediateBytesEstimate) && Number.isFinite(ts.expectedResultBytes) && ts.intermediateBytesEstimate < ts.expectedResultBytes * (prefer ? 1 : 2)) return deny(['low-reduction']);
  if (Number.isFinite(ts.dependsOnDepth) && ts.dependsOnDepth > MAX_DEPENDENCY_DEPTH) return deny(['dependency-complexity']);
  if (ts.nativeAlternative && !prefer) return deny(['native-alternative']);
  if (Number.isFinite(deadlineAt) && deadlineAt - now < MIN_REMAINING_MS) return deny(['deadline-too-close']);
  const cpuCount = Number.isFinite(cpus) ? cpus : os.cpus().length;
  // UKIT_CODEMODE_LOADAVG: deterministic host-load seam, honoured only under a test runtime so a user env cannot mask overload (a number replaces the measured 1-minute load).
  const envLoad = isTestRuntime() && env?.UKIT_CODEMODE_LOADAVG != null && env.UKIT_CODEMODE_LOADAVG !== '' ? Number(env.UKIT_CODEMODE_LOADAVG) : NaN;
  const load1 = Number.isFinite(loadavg) ? loadavg : Number.isFinite(envLoad) ? envLoad : (os.loadavg()[0] ?? 0);
  if (load1 > 4 * Math.max(1, cpuCount)) return deny(['host-overloaded'], { retryAfterMs: 30_000 });
  if (await authorizationBlocks(projectRoot, tools, env)) return deny(['authorization-required']);

  return mutateState(projectRoot, (state, ctl) => {
  let dirty = breaker.pruneSuspensions(state, now);
  const key = modelKey || modelCircuit(null);
  const sus = breaker.activeSuspension(state, { sessionId, modelKey, provider: providerOf(modelKey, provider), tools, now });
  if (sus) {
    ctl.dirty = dirty;
    return deny([`suspended-${sus.scope}`, sus.by === 'user' ? 'user-disabled' : 'auto-suspended'], { scope: sus.scope, ...(sus.until ? { retryAfterMs: Math.max(0, sus.until - now) } : {}) });
  }

  const trust = registry.trustOf(projectRoot, key, { now });
  const mc = state.circuits[modelCircuit(key)];
  const e = trust.entry;
  const lowRate = e && e.counters.execTotal >= 5 && e.counters.execOk / e.counters.execTotal < 0.5;
  if ((trust.conservative || lowRate) && mc && mc.state === 'closed' && mc.consecutive >= (trust.conservative ? 1 : cfg.breaker.threshold)) {
    ctl.dirty = false;
    return deny(['low-trust', `identity-${trust.identity}`], { scope: 'model' });
  }

  // pass 1 peeks at every circuit; pass 2 claims the single half-open probe only when nothing denies.
  const ids = [modelCircuit(key), ...tools.map((t) => toolCircuit(t))];
  for (const id of ids) {
    const a = breaker.admit(state, id, now, cfg, false);
    if (!a.allow) {
      ctl.dirty = false;
      return deny([a.reason], { scope: id.startsWith('tool:') ? 'tool' : 'model', retryAfterMs: a.retryAfterMs });
    }
  }
  let probe = false;
  for (const id of ids) { const a = breaker.admit(state, id, now, cfg, true); if (a.probe) { probe = true; dirty = true; } }
  ctl.dirty = dirty;
  return { allow: true, strategy: hybrid ? 'hybrid' : 'programmatic', reasons: [`mode-${cfg.mode}`, ...(stop.checked ? [] : ['stop-unverified']), ...(hybrid ? ['hybrid-writes-outside-program'] : []), ...(probe ? ['half-open-probe'] : [])] };
  });
}

const TOOL_SCOPED = new Set(['mcp-unavailable', 'gateway', 'unknown-tool']);
/** Fold a finished run into the breaker and the capability registry. `category:null` = success. */
export function recordOutcome({
  projectRoot, sessionId = '-', modelKey = null, tools = [], category = null, durationMs = null,
  toolCalls = 0, resultBytes = 0, intermediateBytes = 0, message = null, recovery = null, schema = null, truncated = 0, now = Date.now(),
} = {}) {
  const cfg = readCodeModeConfig(projectRoot);
  const key = modelKey || modelCircuit(null);
  const trust = registry.trustOf(projectRoot, key, { now });
  const { r, toolTrip, mc, out } = mutateState(projectRoot, (state) => {
    breaker.pruneSuspensions(state, now);
    const r = breaker.observe(state, modelCircuit(key), { category, now, cfg, conservative: trust.conservative, recovery });
    let toolTrip = null;
    if (category && TOOL_SCOPED.has(category)) {
      for (const t of tools) { const tr = breaker.observe(state, toolCircuit(t), { category, now, cfg }); if (tr.tripped) toolTrip = { scope: 'tool', until: tr.until, key: t }; }
    }
    const b = cfg.budgets; const mc = state.circuits[modelCircuit(key)];
    if (!category && (toolCalls >= b.maxToolCalls || resultBytes > b.maxResultBytes || intermediateBytes > b.maxIntermediateBytes)) mc.budgetViolations += 1;
    const out = {};
    if (category && message != null) Object.assign(out, breaker.recordSignature(state, sessionId, category, message, now));
    return { r, toolTrip, mc: { ...mc, stats: breaker.stats(mc) }, out };
  });
  const action = category ? (registryPolicyAction(category)) : '';
  registry.recordCapability(projectRoot, key, { category, durationMs, fallback: /fallback/.test(action), schema, truncated, resultBytes, now });
  if (r.tripped) out.suspended = { scope: 'model', until: r.until, ...(r.reason ? { reason: r.reason } : {}) };
  else if (toolTrip) out.suspended = toolTrip;
  out.stats = mc.stats;
  return out;
}
const registryPolicyAction = (c) => RECOVERY_POLICY?.[c]?.action || '';

/** `scope`: session|model|provider|tool|global ('project' is an alias of global). by:'user' persists until resume. */
export function suspend({ projectRoot, scope, key = null, untilMs = null, by = 'auto', now = Date.now() }) {
  return mutateState(projectRoot, (state) => {
    const s = breaker.suspend(state, { scope, key, untilMs, by, now });
    if (by !== 'user' && s.scope === 'model' && s.until) breaker.forceOpen(state, modelCircuit(s.key), now, s.until, readCodeModeConfig(projectRoot));
    return s;
  });
}
export function resume({ projectRoot, scope, key = null }) {
  return mutateState(projectRoot, (state) => {
    const had = breaker.resume(state, { scope, key });
    if (scope === 'model' && state.circuits[modelCircuit(key)]) delete state.circuits[modelCircuit(key)];
    return had;
  });
}
export function listSuspensions(projectRoot, { now = Date.now() } = {}) {
  return loadState(projectRoot).suspensions.filter((s) => s.until === null || s.until > now);
}
