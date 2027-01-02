// Code Mode circuit breaker + suspensions + repeated-failure signatures. Pure functions over a bounded state object;
// policy.mjs owns persistence. Only failures whose RECOVERY_POLICY entry is `technical` count toward tripping
// (permission-denied, owner-stop, cancelled, product/test failures never do).
import { createHash } from 'node:crypto';
import { RECOVERY_POLICY } from './contracts.mjs';

export const BREAKER_LIMITS = Object.freeze({
  maxCircuits: 100, maxSuspensions: 64, window: 20, maxSessions: 20, maxSignatures: 32, maxCooldownMs: 15 * 60_000, probeTimeoutMs: 60_000,
});
export const SCOPES = Object.freeze(['session', 'model', 'provider', 'tool', 'global']);
const BUDGET_CATEGORIES = new Set(['timeout', 'memory', 'cpu', 'output-too-large', 'tool-call-limit', 'program-too-large']);

export const emptyState = () => ({ v: 1, circuits: {}, suspensions: [], signatures: {} });

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);

export function normalizeState(raw) {
  const s = emptyState();
  if (!isObj(raw)) return s;
  if (isObj(raw.circuits)) {
    for (const [k, c] of Object.entries(raw.circuits).slice(0, BREAKER_LIMITS.maxCircuits)) if (isObj(c)) s.circuits[k] = c;
  }
  if (Array.isArray(raw.suspensions)) s.suspensions = raw.suspensions.filter((x) => isObj(x) && SCOPES.includes(x.scope) && typeof x.key === 'string').slice(0, BREAKER_LIMITS.maxSuspensions);
  if (isObj(raw.signatures)) s.signatures = raw.signatures;
  return s;
}

export function isTechnicalFailure(category) { return Boolean(category && RECOVERY_POLICY?.[category]?.technical === true); }
export function isBudgetViolation(category) { return BUDGET_CATEGORIES.has(category); }

const newCircuit = (now) => ({
  state: 'closed', consecutive: 0, cooldownMs: 0, until: 0, probeAt: 0, trips: 0, total: 0, ok: 0,
  window: '', budgetViolations: 0, budgetStreak: 0, recoveryAttempts: 0, recovered: 0, touched: now,
});

export function circuitFor(state, key, now = 0) {
  if (!isObj(state.circuits[key])) {
    state.circuits[key] = newCircuit(now);
    const keys = Object.keys(state.circuits);
    if (keys.length > BREAKER_LIMITS.maxCircuits) {
      keys.sort((a, b) => num(state.circuits[a].touched) - num(state.circuits[b].touched));
      for (const k of keys.slice(0, keys.length - BREAKER_LIMITS.maxCircuits)) if (k !== key) delete state.circuits[k];
    }
  }
  const c = state.circuits[key]; c.touched = now || c.touched; return c;
}

const baseCooldown = (cfg) => Math.max(1000, num(cfg?.breaker?.cooldownMs, 60_000));
const capCooldown = (cfg) => Math.max(baseCooldown(cfg), num(cfg?.breaker?.maxCooldownMs, BREAKER_LIMITS.maxCooldownMs));

/** Admission: closed -> allow; open before `until` -> deny; open after cooldown -> half-open, ONE probe; probe in flight -> deny. */
export function admit(state, key, now, cfg, claim = true) {
  const c = state.circuits[key];
  if (!isObj(c) || c.state === 'closed') return { allow: true, probe: false };
  if (c.state === 'open') {
    if (now < c.until) return { allow: false, reason: 'breaker-open', retryAfterMs: c.until - now };
    c.state = 'half-open'; c.probeAt = 0;
  }
  // half-open: a single probe at a time; a probe that never reported back expires so the circuit cannot wedge.
  if (c.probeAt && now - c.probeAt < BREAKER_LIMITS.probeTimeoutMs) {
    return { allow: false, reason: 'breaker-half-open-busy', retryAfterMs: Math.max(1, BREAKER_LIMITS.probeTimeoutMs - (now - c.probeAt)) };
  }
  if (claim) { c.probeAt = now; c.touched = now; }
  return { allow: true, probe: true };
}

export function forceOpen(state, key, now, untilMs, cfg) {
  const c = circuitFor(state, key, now);
  c.state = 'open'; c.until = untilMs; c.cooldownMs = Math.max(c.cooldownMs || 0, baseCooldown(cfg)); c.probeAt = 0; c.trips += 1;
  return c;
}

/** Fold one outcome into a circuit. `conservative` (unknown/uncertain identity) lowers the trip threshold to 1. */
export function observe(state, key, { category = null, now, cfg, conservative = false, recovery = null } = {}) {
  const c = circuitFor(state, key, now);
  const technical = isTechnicalFailure(category);
  const success = category === null || category === undefined;
  c.total += 1; if (success) c.ok += 1;
  c.window = (c.window + (success ? '1' : '0')).slice(-BREAKER_LIMITS.window);
  const budget = isBudgetViolation(category) && category !== 'program-too-large';
  if (isBudgetViolation(category)) c.budgetViolations += 1;
  if (budget) c.budgetStreak = num(c.budgetStreak) + 1; else if (success) c.budgetStreak = 0;
  const budgetLimit = Math.max(1, Math.floor(num(cfg?.breaker?.budgetViolationThreshold, 3)));
  let reason = null;
  if (recovery === 'repaired' || recovery === 'failed') { c.recoveryAttempts += 1; if (recovery === 'repaired') c.recovered += 1; }
  const threshold = conservative ? 1 : Math.max(1, Math.floor(num(cfg?.breaker?.threshold, 2)));
  let tripped = false;
  if (success) {
    if (c.state !== 'open') { c.consecutive = 0; c.probeAt = 0; }
    if (c.state === 'half-open') { c.state = 'closed'; c.cooldownMs = 0; c.until = 0; } // probe succeeded
  } else if (technical) {
    c.consecutive += 1;
    if (c.state === 'open') {
      // late report from a call admitted before the trip: the circuit is already open, do not stretch the cooldown
    } else if (c.state === 'half-open') {
      // A failing probe doubles the cooldown (bounded) so a flapping backend backs off instead of re-probing at a fixed rate.
      c.cooldownMs = Math.min(capCooldown(cfg), Math.max(baseCooldown(cfg), (c.cooldownMs || baseCooldown(cfg)) * 2));
      c.state = 'open'; c.until = now + c.cooldownMs; c.probeAt = 0; c.trips += 1; tripped = true;
    } else if (c.consecutive >= threshold) {
      c.cooldownMs = baseCooldown(cfg); c.state = 'open'; c.until = now + c.cooldownMs; c.probeAt = 0; c.trips += 1; tripped = true;
    }
  } else if (budget && c.state !== 'open' && (c.state === 'half-open' || c.budgetStreak >= budgetLimit)) {
    // N consecutive budget violations (cpu/timeout/memory/output/tool-call-limit) = unhealthy execution: temporary suspension, same cooldown mechanics.
    c.cooldownMs = c.state === 'half-open' ? Math.min(capCooldown(cfg), Math.max(baseCooldown(cfg), (c.cooldownMs || baseCooldown(cfg)) * 2)) : baseCooldown(cfg);
    c.state = 'open'; c.until = now + c.cooldownMs; c.probeAt = 0; c.trips += 1; tripped = true; reason = 'budget-violations';
  } else if (c.state === 'half-open') {
    c.probeAt = 0; // non-technical outcome proves nothing about the backend: release the probe slot, stay half-open
  }
  return { tripped, until: tripped ? c.until : 0, state: c.state, ...(reason ? { reason } : {}) };
}

export function stats(c) {
  if (!isObj(c)) return { consecutiveFailures: 0, successRate: null, budgetViolations: 0, recoveryRate: null, state: 'closed' };
  const w = c.window || '';
  return {
    consecutiveFailures: c.consecutive || 0,
    successRate: w.length ? [...w].filter((x) => x === '1').length / w.length : null,
    budgetViolations: c.budgetViolations || 0,
    recoveryRate: c.recoveryAttempts ? c.recovered / c.recoveryAttempts : null,
    state: c.state,
  };
}

// ---- suspensions ----
export function suspend(state, { scope, key, untilMs = null, by = 'auto', now = Date.now() }) {
  const sc = scope === 'project' ? 'global' : scope;
  if (!SCOPES.includes(sc)) throw new TypeError(`bad suspension scope: ${scope}`);
  const k = sc === 'global' ? '*' : String(key ?? '');
  if (!k) throw new TypeError('suspension key required');
  const until = Number.isFinite(untilMs) ? untilMs : null;
  state.suspensions = state.suspensions.filter((s) => !(s.scope === sc && s.key === k));
  state.suspensions.push({ scope: sc, key: k, until, by: by === 'user' ? 'user' : 'auto', since: now });
  if (state.suspensions.length > BREAKER_LIMITS.maxSuspensions) {
    // Never evict user-made suspensions before auto ones; oldest first.
    state.suspensions.sort((a, b) => (a.by === 'user') - (b.by === 'user') || a.since - b.since);
    state.suspensions = state.suspensions.slice(-BREAKER_LIMITS.maxSuspensions);
  }
  return { scope: sc, key: k, until };
}

export function resume(state, { scope, key }) {
  const sc = scope === 'project' ? 'global' : scope;
  const k = sc === 'global' ? '*' : String(key ?? '');
  const before = state.suspensions.length;
  state.suspensions = state.suspensions.filter((s) => !(s.scope === sc && s.key === k));
  return before !== state.suspensions.length;
}

export function pruneSuspensions(state, now) {
  const before = state.suspensions.length;
  state.suspensions = state.suspensions.filter((s) => s.until === null || s.until > now);
  return before !== state.suspensions.length;
}

/** First active suspension that applies to this call, user ones first. */
export function activeSuspension(state, { sessionId, modelKey, provider, tools = [], now }) {
  const names = new Set((tools || []).map(String));
  const hit = state.suspensions
    .filter((s) => (s.until === null || s.until > now) && (
      s.scope === 'global' || (s.scope === 'session' && s.key === sessionId) || (s.scope === 'model' && s.key === modelKey)
      || (s.scope === 'provider' && provider && s.key === provider) || (s.scope === 'tool' && names.has(s.key))))
    .sort((a, b) => (b.by === 'user') - (a.by === 'user'));
  return hit[0] || null;
}

// ---- repeated failure signatures (507-509) ----
export function failureSignature(category, message) {
  const norm = String(message ?? '').toLowerCase().replace(/0x[0-9a-f]+/g, '#').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 400);
  return `${category || 'unknown'}:${createHash('sha256').update(norm).digest('hex').slice(0, 12)}`;
}

/** Records the signature for a session; `repeat` (same signature seen before in this session) means: suggest NO repair. */
export function recordSignature(state, sessionId, category, message, now = Date.now()) {
  const sid = String(sessionId || '-'); const sig = failureSignature(category, message);
  const per = isObj(state.signatures[sid]) ? state.signatures[sid] : { at: now, sigs: {} };
  per.at = now;
  const count = (per.sigs[sig] || 0) + 1; per.sigs[sig] = count;
  const keys = Object.keys(per.sigs);
  if (keys.length > BREAKER_LIMITS.maxSignatures) delete per.sigs[keys[0]];
  state.signatures[sid] = per;
  const sessions = Object.keys(state.signatures);
  if (sessions.length > BREAKER_LIMITS.maxSessions) {
    sessions.sort((a, b) => num(state.signatures[a].at) - num(state.signatures[b].at));
    for (const s of sessions.slice(0, sessions.length - BREAKER_LIMITS.maxSessions)) delete state.signatures[s];
  }
  return { signature: sig, count, repeat: count >= 2, suggestRepair: count < 2 };
}
