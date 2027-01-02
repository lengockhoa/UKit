// Code Mode capability registry. Keeps three things apart: the ALIAS the user configured, the model the host REPORTED,
// and the capability we VERIFIED by running programs. Identity is never invented: a hidden model stays 'alias-only'/'unknown'
// and gets conservative trust. Bounded (LRU), expiring (TTL + material-config hash), and free of credentials.
import path from 'node:path';
import { isTechnicalFailure as isTechnical } from './breaker.mjs';
import { redactText } from '../runtime/sensitive-value-scanner.mjs';
import { configHash, readCodeModeConfig, readJsonTolerant, storageDir, writeJsonAtomic } from './policy.mjs';

export const REGISTRY_LIMITS = Object.freeze({ maxEntries: 200, ttlMs: 7 * 24 * 3600_000, maxSessions: 50, latencySamples: 15, trustStreak: 3 });
const file = (projectRoot) => path.join(storageDir(projectRoot), 'registry.json');

/** Strip anything that looks like a credential from an identity string; null when nothing safe is left. */
export function sanitizeIdentityField(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().slice(0, 120);
  if (!v) return null;
  if (/(?:bearer\s|token|secret|passw|api[-_]?key|apikey|authorization|credential|[?&=@])/i.test(v)) return null;
  if (/^(?:sk|pk|rk|ghp|gho|ghs|xox[a-z]|akia|eyj|aiza)[-_A-Za-z0-9]{8,}/i.test(v)) return null;
  if (/[A-Za-z0-9+/]{32,}/.test(v)) return null; // long unbroken run: a key, not a model name
  if (redactText(v).redacted) return null;
  return v;
}

const part = (v) => (v == null ? '' : String(v).replace(/\|/g, '/'));
export function modelKeyOf({ integration, provider = null, reportedModel = null, alias = null } = {}) {
  return [part(integration), part(provider), part(reportedModel), part(alias)].join('|');
}

/** Inverse of modelKeyOf; a free-form key is treated as an alias (never as a verified model). */
export function parseModelKey(key) {
  const raw = String(key ?? '');
  const p = raw.split('|');
  if (p.length === 4) return describe({ integration: p[0] || null, provider: p[1] || null, reportedModel: p[2] || null, alias: p[3] || null });
  return describe({ integration: null, provider: null, reportedModel: null, alias: raw && raw !== 'unknown' ? raw : null });
}

function describe({ integration, provider, reportedModel, alias }) {
  const d = {
    integration: sanitizeIdentityField(integration) || null, provider: sanitizeIdentityField(provider) || null,
    reportedModel: sanitizeIdentityField(reportedModel) || null, alias: sanitizeIdentityField(alias) || null,
  };
  d.identity = d.reportedModel ? 'observed' : d.alias ? 'alias-only' : 'unknown';
  d.key = modelKeyOf(d);
  return d;
}

const blank = () => ({ v: 1, configHash: null, entries: {}, sessions: {} });
function load(projectRoot, now, hash) {
  const raw = readJsonTolerant(file(projectRoot), null);
  const reg = raw && typeof raw === 'object' && raw.entries && typeof raw.entries === 'object' ? { ...blank(), ...raw } : blank();
  if (!reg.sessions || typeof reg.sessions !== 'object') reg.sessions = {};
  if (hash && reg.configHash && reg.configHash !== hash) { reg.entries = {}; reg.sessions = {}; } // material config change: capability evidence is stale
  if (hash) reg.configHash = hash;
  for (const [k, e] of Object.entries(reg.entries)) if (!e || typeof e !== 'object' || !(e.expiresAt > now)) delete reg.entries[k];
  return reg;
}
function save(projectRoot, reg) {
  const keys = Object.keys(reg.entries);
  if (keys.length > REGISTRY_LIMITS.maxEntries) {
    keys.sort((a, b) => (reg.entries[a].lastSeen || 0) - (reg.entries[b].lastSeen || 0)); // LRU
    for (const k of keys.slice(0, keys.length - REGISTRY_LIMITS.maxEntries)) delete reg.entries[k];
  }
  const sess = Object.keys(reg.sessions);
  if (sess.length > REGISTRY_LIMITS.maxSessions) {
    sess.sort((a, b) => (reg.sessions[a].ts || 0) - (reg.sessions[b].ts || 0));
    for (const s of sess.slice(0, sess.length - REGISTRY_LIMITS.maxSessions)) delete reg.sessions[s];
  }
  return writeJsonAtomic(file(projectRoot), reg);
}

const newEntry = (d, now, ttlMs) => ({
  key: d.key, integration: d.integration, provider: d.provider, reportedModel: d.reportedModel, alias: d.alias, identity: d.identity,
  uncertain: d.identity !== 'observed', streak: 0,
  counters: { syntaxOk: 0, syntaxTotal: 0, execOk: 0, execTotal: 0, argsOk: 0, argsTotal: 0, fallbacks: 0, shapeOk: 0, shapeTotal: 0 }, latency: [], recent: [], deployment: null,
  firstSeen: now, lastSeen: now, expiresAt: now + ttlMs,
});
const touch = (e, now, ttlMs) => { e.lastSeen = now; e.expiresAt = now + ttlMs; };
const ctx = (projectRoot, now) => {
  const cfg = readCodeModeConfig(projectRoot);
  return { cfg, ttlMs: Number(cfg.registry?.ttlMs) > 0 ? cfg.registry.ttlMs : REGISTRY_LIMITS.ttlMs, hash: configHash(cfg), now: Number.isFinite(now) ? now : Date.now() };
};

export function getEntry(projectRoot, key, { now } = {}) {
  const c = ctx(projectRoot, now);
  return load(projectRoot, c.now, c.hash).entries[key] || null;
}

/** Trust used by the breaker: unknown/alias-only/uncertain models start conservative until REGISTRY_LIMITS.trustStreak successes. */
export function trustOf(projectRoot, key, { now } = {}) {
  const e = getEntry(projectRoot, key, { now });
  const d = e || parseModelKey(key);
  const identity = d.identity;
  const conservative = (identity !== 'observed' || Boolean(e?.uncertain)) && (e?.streak || 0) < REGISTRY_LIMITS.trustStreak;
  return { identity, conservative, streak: e?.streak || 0, entry: e };
}

/** Note the model a session reports. Detects a change of reported model/provider/alias; a hidden identity is never guessed. */
export function observeModel({ projectRoot, sessionId = '-', integration, reportedModel = null, alias = null, provider = null, deployment = null, source = null, now } = {}) {
  const c = ctx(projectRoot, now);
  const reg = load(projectRoot, c.now, c.hash);
  const reported = Array.isArray(reportedModel) ? [...new Set(reportedModel.map(sanitizeIdentityField).filter(Boolean))] : [sanitizeIdentityField(reportedModel)].filter(Boolean);
  const conflict = reported.length > 1; // two sources disagreeing within one observation
  const current = describe({ integration, provider, reportedModel: conflict ? null : reported[0] || null, alias });
  const sid = String(sessionId);
  const prevObs = reg.sessions[sid] || null;
  const previous = prevObs ? { ...prevObs.desc } : null;

  // the same alias seen earlier under another reported model = upstream may have changed behind an unchanged alias
  const aliasDrift = Boolean(current.alias && current.reportedModel && Object.values(reg.entries).some((e) => e.key !== current.key && e.integration === current.integration
    && (e.provider || null) === (current.provider || null) && e.alias === current.alias && e.reportedModel && e.reportedModel !== current.reportedModel));
  let changed = false;
  if (previous && current.identity !== 'unknown') { // hiding the identity is not evidence of a change
    changed = ['reportedModel', 'provider', 'alias', 'integration'].some((f) => previous[f] !== current[f]);
  }
  const dep = sanitizeIdentityField(deployment);
  // a new deployment id behind an unchanged alias/model is a change too (deployments are swapped silently); hiding it is not
  if (previous && dep && (previous.deployment ?? null) !== dep && previous.deployment !== undefined && previous.deployment !== null) changed = true;
  const uncertain = conflict || current.identity !== 'observed' || (aliasDrift && (!previous || previous.alias === current.alias));

  let entry = reg.entries[current.key];
  if (!entry) entry = reg.entries[current.key] = newEntry(current, c.now, c.ttlMs);
  entry.uncertain = uncertain ? (entry.streak || 0) < REGISTRY_LIMITS.trustStreak || current.identity === 'unknown' : false;
  if (dep) entry.deployment = dep;
  touch(entry, c.now, c.ttlMs);
  reg.sessions[sid] = { desc: current.identity === 'unknown' && previous ? previous : { ...pick(current), deployment: dep ?? previous?.deployment ?? null }, ts: c.now, source: sanitizeIdentityField(source) };
  save(projectRoot, reg);
  return { changed, previous, current: { ...pick(current), deployment: dep ?? null }, uncertain, key: current.key };
}
const pick = (d) => ({ key: d.key, identity: d.identity, integration: d.integration, provider: d.provider, reportedModel: d.reportedModel, alias: d.alias });

const INFRA = new Set(['bad-request', 'unavailable', 'runtime-init', 'permission-denied', 'owner-stop', 'cancelled', 'internal', 'mcp-unavailable', 'gateway']);
/** Structural complexity of a JSON-schema-like tool schema: {depth, props} (bounded walk, cycle-safe). */
export function schemaComplexity(schema) {
  let props = 0; let maxDepth = 0; let visited = 0;
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || visited >= 2000) return;
    visited += 1; maxDepth = Math.max(maxDepth, depth);
    if (node.properties && typeof node.properties === 'object') for (const v of Object.values(node.properties)) { props += 1; walk(v, depth + 1); }
    if (node.items && typeof node.items === 'object') walk(node.items, depth + 1);
    for (const k of ['anyOf', 'oneOf', 'allOf']) if (Array.isArray(node[k])) for (const v of node[k]) walk(v, depth + 1);
  };
  walk(schema, 1);
  return { depth: maxDepth, props };
}
const nz = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n) : null);
/** Fold a schema outcome: the largest complexity that WORKED, the smallest that was REFUSED (per key, counters only). */
function foldSchema(e, schema, accepted) {
  const c = schema && typeof schema === 'object' && ('depth' in schema || 'props' in schema) ? { depth: nz(schema.depth), props: nz(schema.props) } : schemaComplexity(schema);
  const L = e.limits ||= {};
  if (accepted) { L.schemaAccepted = (L.schemaAccepted || 0) + 1; L.maxDepthOk = Math.max(L.maxDepthOk || 0, c.depth || 0); L.maxPropsOk = Math.max(L.maxPropsOk || 0, c.props || 0); }
  else {
    L.schemaRefused = (L.schemaRefused || 0) + 1;
    L.minDepthRefused = L.minDepthRefused == null ? c.depth : Math.min(L.minDepthRefused, c.depth ?? L.minDepthRefused);
    L.minPropsRefused = L.minPropsRefused == null ? c.props : Math.min(L.minPropsRefused, c.props ?? L.minPropsRefused);
  }
}

/**
 * Fold one program outcome into the verified-capability counters of a model key.
 * Optional: `schema` (tool schema or {depth,props}) + `schemaAccepted` (default: category is not invalid-args/unknown-tool);
 * `truncated` (count of truncated results) and `resultBytes` (context observed to work) feed the context-limit counters;
 * category 'output-too-large' counts as a context overflow.
 */
export function recordCapability(projectRoot, key, { category = null, durationMs = null, fallback = false, schema = null, schemaAccepted, truncated = 0, resultBytes = null, now } = {}) {
  const c = ctx(projectRoot, now);
  const reg = load(projectRoot, c.now, c.hash);
  let e = reg.entries[key];
  if (!e) { e = reg.entries[key] = newEntry(parseModelKey(key), c.now, c.ttlMs); }
  const k = e.counters;
  if (!INFRA.has(category)) {
    const syntaxOk = category !== 'syntax' && category !== 'unsupported-feature';
    k.syntaxTotal += 1; if (syntaxOk) k.syntaxOk += 1;
    if (!syntaxOk) e.recent = [...(e.recent || []), { s: 0, a: 1, r: 1 }].slice(-RECENT_WINDOW);
    if (syntaxOk) {
      const argsOk = category !== 'invalid-args' && category !== 'unknown-tool';
      k.argsTotal += 1; if (argsOk) k.argsOk += 1;
      const shapeOk = category !== 'model-output'; // the program threw / returned something that is not a program result
      k.shapeTotal = (k.shapeTotal || 0) + 1; if (shapeOk) k.shapeOk = (k.shapeOk || 0) + 1;
      e.recent = [...(e.recent || []), { s: 1, a: argsOk ? 1 : 0, r: shapeOk ? 1 : 0 }].slice(-RECENT_WINDOW);
      if (argsOk) { k.execTotal += 1; if (category === null || category === undefined || !isTechnical(category)) k.execOk += 1; }
    }
  }
  if (fallback) k.fallbacks += 1;
  if (schema) foldSchema(e, schema, schemaAccepted ?? (category !== 'invalid-args' && category !== 'unknown-tool'));
  const L = e.limits ||= {};
  if (Number(truncated) > 0) L.truncations = (L.truncations || 0) + Math.floor(Number(truncated));
  if (category === 'output-too-large') L.overflows = (L.overflows || 0) + 1;
  if (!category && nz(resultBytes) !== null) L.maxResultBytesOk = Math.max(L.maxResultBytesOk || 0, nz(resultBytes));
  if (Number.isFinite(durationMs) && durationMs >= 0) { e.latency.push(Math.round(durationMs)); e.latency = e.latency.slice(-REGISTRY_LIMITS.latencySamples); }
  e.streak = category === null || category === undefined ? (e.streak || 0) + 1 : 0;
  if (e.streak >= REGISTRY_LIMITS.trustStreak && e.identity !== 'unknown') e.uncertain = false;
  touch(e, c.now, c.ttlMs);
  save(projectRoot, reg);
  return summarize(e);
}

export function summarize(e) {
  if (!e) return null;
  const k = e.counters; const lat = [...(e.latency || [])].sort((a, b) => a - b);
  const rate = (a, b) => (b ? a / b : null);
  return {
    key: e.key, identity: e.identity, uncertain: Boolean(e.uncertain), streak: e.streak || 0,
    deployment: e.deployment ?? null, resultShapeRate: rate(k.shapeOk || 0, k.shapeTotal || 0),
    syntaxRate: rate(k.syntaxOk, k.syntaxTotal), execRate: rate(k.execOk, k.execTotal), argsRate: rate(k.argsOk, k.argsTotal),
    limits: { ...(e.limits || {}) },
    execTotal: k.execTotal, fallbacks: k.fallbacks, latencyP50: lat.length ? lat[Math.floor((lat.length - 1) / 2)] : null,
    firstSeen: e.firstSeen, lastSeen: e.lastSeen, expiresAt: e.expiresAt,
  };
}

const RECENT_WINDOW = 20;
/**
 * Did this key's behaviour shift? Compares the older half of the sliding window of executed programs with the newer half:
 * a drop of >= 0.4 in args-ok or result-shape-ok rate (with >= 3 samples per half) is a shift. Syntax failures are in the window as
 * `s:0` samples and are compared the same way. Advice only; nothing is switched off here.
 */
export function behaviourShift(projectRoot, key, { now } = {}) {
  const e = getEntry(projectRoot, key, { now });
  const w = e?.recent || [];
  if (w.length < 6) return { shifted: false, reason: 'thin-evidence', samples: w.length, fields: [] };
  const half = Math.floor(w.length / 2);
  const old = w.slice(0, half); const cur = w.slice(half);
  const avg = (arr, f) => arr.reduce((n, x) => n + x[f], 0) / arr.length;
  const fields = ['s', 'a', 'r'].filter((f) => avg(old, f) - avg(cur, f) >= 0.4).map((f) => ({ s: 'syntax', a: 'args', r: 'result-shape' }[f]));
  return { shifted: fields.length > 0, reason: fields.length ? 'rate-drop' : 'stable', samples: w.length, fields };
}

export function listEntries(projectRoot, { now } = {}) {
  const c = ctx(projectRoot, now);
  return Object.values(load(projectRoot, c.now, c.hash).entries).map(summarize);
}

/** Advice only: a probe is billable and needs owner authorization, so nothing here ever triggers one. */
export function needsProbe(projectRoot, key, { now } = {}) {
  const e = getEntry(projectRoot, key, { now });
  const reason = !e ? 'no-evidence' : e.identity === 'unknown' ? 'identity-unknown' : e.uncertain ? 'identity-uncertain' : e.counters.execTotal < REGISTRY_LIMITS.trustStreak ? 'thin-evidence' : null;
  return { needed: reason !== null, reason, billable: true, requiresOwnerAuthorization: true };
}

// ---- active-probe cache (written only by probe.mjs; expires with the entry, i.e. on a material config change, and by TTL) ----
const PROBE_CHECK_IDS = /^[a-z][a-z-]{0,39}$/;
/**
 * Store one probe outcome on a key. `results`: { <checkId>: {ok:boolean, reason?} } (never program source or model text).
 * `gateway`: { failures, nextAllowedAt } backoff state after transient gateway errors. Counters are merged into the entry.
 */
export function recordProbe(projectRoot, key, { results = {}, verdict = null, gateway = null, estTokens = 0 } = {}, { now } = {}) {
  const c = ctx(projectRoot, now);
  const reg = load(projectRoot, c.now, c.hash);
  const e = reg.entries[key] ||= newEntry(parseModelKey(key), c.now, c.ttlMs);
  const checks = {};
  for (const [id, r] of Object.entries(results)) if (PROBE_CHECK_IDS.test(id)) checks[id] = { ok: Boolean(r?.ok), ...(r?.reason ? { reason: String(r.reason).slice(0, 80) } : {}) };
  const prev = e.probe || {};
  const ran = Object.keys(checks).length > 0;
  e.probe = {
    at: ran ? c.now : prev.at ?? null, configHash: c.hash, checks: ran ? checks : prev.checks || {},
    passed: ran ? Object.values(checks).filter((x) => x.ok).length : prev.passed || 0, total: ran ? Object.keys(checks).length : prev.total || 0,
    verdict: ran ? verdict : prev.verdict ?? null, estTokens: (prev.estTokens || 0) + Math.max(0, Math.round(estTokens)),
    gateway: gateway ? { failures: Math.max(0, gateway.failures | 0), nextAllowedAt: Number(gateway.nextAllowedAt) || 0 } : ran ? { failures: 0, nextAllowedAt: 0 } : prev.gateway || { failures: 0, nextAllowedAt: 0 },
  };
  touch(e, c.now, c.ttlMs);
  save(projectRoot, reg);
  return e.probe;
}
export function getProbe(projectRoot, key, { now } = {}) { return getEntry(projectRoot, key, { now })?.probe || null; }
