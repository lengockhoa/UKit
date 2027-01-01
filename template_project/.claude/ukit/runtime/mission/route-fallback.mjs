// V5-05 runtime fallback: pure decision for the WORKER route of one dispatch. The Director (main session) is never rerouted and
// authority is never changed; a substitute is chosen per dispatch (stateless), so restored capacity returns to the preferred route
// at the next dispatch while in-flight dispatches keep the provenance recorded on their own `dispatch` event.
// Config (all optional): orchestration.routeFallback = { unavailable: { <tier>: <reason> }, prohibited: [<tier|model id|omp role>],
// substitute: { <tier>: <owner-preferred substitute tier> } }. An owner-preferred substitute is used only while it is itself
// eligible (not prohibited/unavailable now); otherwise the nearest-tier order applies. The stored preference is never rewritten.
const DEFAULT_ORDER = ['lite', 'code', 'smart'];
export const UNAVAILABLE_REASONS = ['capacity', 'quota', 'missing-model', 'permission-denied'];
const reasonOf = (v) => (UNAVAILABLE_REASONS.includes(v) ? v : 'unavailable');

// Observed availability (journal events route.unavailable {tier, reason, until} / route.available {tier}); see observedUnavailable.
export const DEFAULT_ROUTE_COOLDOWN_MS = 15 * 60 * 1000;
export function routeCooldownMs(config) {
  const v = config?.orchestration?.routeCooldownMs;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : DEFAULT_ROUTE_COOLDOWN_MS;
}
// Conservative classifier for a FAILED dispatch's result text -> 'quota' | 'capacity' | null.
export function classifyCapacityFailure(text) {
  const t = String(text ?? '').slice(0, 4000);
  if (!t) return null;
  if (/\b(quota|usage limit|insufficient[_ ]quota|credit balance)\b/i.test(t)) return 'quota';
  if (/\b429\b|\b529\b|rate[ _-]?limit|overloaded|over capacity|at capacity|too many requests/i.test(t)) return 'capacity';
  return null;
}
// Non-capacity route failure -> missing-model | permission-denied | null (local OS errors never).
export function classifyRouteFailure(text) {
  const t = String(text ?? '').slice(0, 4000);
  if (!t || /\b(EACCES|EPERM)\b|publickey/i.test(t)) return null;
  // API error shapes only
  if (/model_not_found|\bmodel not found\b|\b(unknown|invalid) model\b|\bmodel\s+['"`]?[\w.:/-]*[\d-][\w.:/-]*['"`]?\s+(?:was\s+)?(?:not found|does not exist)/i.test(t)) return 'missing-model';
  if (/"(?:code|status)"\s*:\s*"?403|\b403\W{0,3}Forbidden\b|\bAPI error\W{0,3}(?:status\W{0,3})?403\b|permission_denied|permission denied for (?:this|the) (?:model|tier|deployment|api)|not (?:allowed|permitted) to (?:use|access) (?:this|the) (?:model|tier|deployment)/i.test(t)) return 'permission-denied';
  return null;
}
// Fold journal events (seq order) into {<tier>: {reason, until}} holding only unexpired entries; a later route.available clears.
export function observedUnavailable(events, now = Date.now()) {
  const m = {};
  for (const e of events || []) {
    const d = e?.data || {};
    if (!d.tier) continue;
    if (e.kind === 'route.unavailable' && Number.isFinite(d.until)) m[d.tier] = { reason: reasonOf(d.reason), until: d.until };
    else if (e.kind === 'route.available') delete m[d.tier];
  }
  for (const k of Object.keys(m)) if (m[k].until <= now) delete m[k];
  return m;
}

function tierNames(config, tier) {
  const t = config?.orchestration?.modelTiers?.[tier] || {};
  return [tier, t.claudeModel, t.genericModel, t.ompRole].filter((x) => typeof x === 'string' && x);
}

// Why `tier` cannot take the work, or null when eligible. Owner prohibition is checked first and is never overridable.
export function routeIneligibility(config, tier, observed = null) {
  const rf = config?.orchestration?.routeFallback || {};
  const prohibited = Array.isArray(rf.prohibited) ? rf.prohibited.map(String) : [];
  if (tierNames(config, tier).some((n) => prohibited.includes(n))) return 'prohibited';
  const u = rf.unavailable;
  if (u && typeof u === 'object' && !Array.isArray(u) && Object.prototype.hasOwnProperty.call(u, tier) && u[tier] !== false) return reasonOf(u[tier]);
  if (observed && Object.prototype.hasOwnProperty.call(observed, tier)) return reasonOf(observed[tier]?.reason);
  return null;
}

// Candidates in preference order: tiers above the preferred (nearest first, quality is kept), then below (nearest first).
function candidates(order, preferred) {
  const i = order.indexOf(preferred);
  if (i < 0) return [];
  return [...order.slice(i + 1), ...order.slice(0, i).reverse()];
}

// V5-05 #321/#425: route settings a dispatch cannot honour. The CLI validator (src/core/runtimeConfig.js) reports the same keys
// in doctor/status; here they refuse the dispatch instead of being replaced by defaults silently. Numeric caps are not listed:
// an out-of-range cap is clamped to 1..8, so it never yields an invalid launch. Returns [] when the settings are usable.
export function dispatchConfigProblems(config) {
  if (config === null || config === undefined) return [];
  const o = isObj(config) ? config.orchestration : undefined;
  if (!isObj(config)) return ['config.json must be an object'];
  if (o === undefined) return [];
  if (!isObj(o)) return ['orchestration must be an object'];
  const out = [];
  if (o.bindInheritingDispatch !== undefined && typeof o.bindInheritingDispatch !== 'boolean') out.push('orchestration.bindInheritingDispatch must be a boolean');
  if (o.modelTiers !== undefined && !isObj(o.modelTiers)) out.push('orchestration.modelTiers must be an object');
  const tiersCfg = isObj(o.modelTiers) ? o.modelTiers : {};
  for (const t of DEFAULT_ORDER) {
    const e = tiersCfg[t];
    if (e === undefined) continue;
    if (!isObj(e)) { out.push(`orchestration.modelTiers.${t} must be an object`); continue; }
    for (const k of ['claudeModel', 'genericModel', 'ompRole']) if (e[k] !== undefined && (typeof e[k] !== 'string' || !e[k].trim())) out.push(`orchestration.modelTiers.${t}.${k} must be a non-empty string`);
  }
  const d = o.director;
  if (d !== undefined && d !== null) {
    if (!isObj(d)) out.push('orchestration.director must be an object');
    else if (d.engine !== undefined && !DIRECTOR_ENGINES.has(d.engine)) out.push(`orchestration.director.engine must be one of: ${[...DIRECTOR_ENGINES].join(', ')}`);
  }
  const rf = o.routeFallback;
  if (rf === undefined) return out;
  if (!isObj(rf)) return [...out, 'orchestration.routeFallback must be an object'];
  const order = Array.isArray(o.escalation?.tierOrder) && o.escalation.tierOrder.length ? o.escalation.tierOrder : DEFAULT_ORDER;
  const refs = new Set(order.flatMap((t) => tierNames(config, t)));
  if (rf.prohibited !== undefined) {
    if (!Array.isArray(rf.prohibited)) out.push('orchestration.routeFallback.prohibited must be an array');
    else for (const p of rf.prohibited) if (!refs.has(p)) out.push(`orchestration.routeFallback.prohibited entry ${JSON.stringify(p)} names no configured tier, model or role`);
  }
  for (const k of ['unavailable', 'substitute']) {
    if (rf[k] === undefined) continue;
    if (!isObj(rf[k])) { out.push(`orchestration.routeFallback.${k} must be an object`); continue; }
    for (const [t, v] of Object.entries(rf[k])) {
      if (!order.includes(t)) out.push(`orchestration.routeFallback.${k}.${t} is not a worker tier`);
      else if (k === 'unavailable' && typeof v !== 'boolean' && v !== 'unavailable' && !UNAVAILABLE_REASONS.includes(v)) out.push(`orchestration.routeFallback.unavailable.${t} must be false or one of: ${[...UNAVAILABLE_REASONS, 'unavailable'].join(', ')}`);
      else if (k === 'substitute' && (!order.includes(v) || v === t)) out.push(`orchestration.routeFallback.substitute.${t} must name a different worker tier`);
    }
  }
  return out;
}

// resolveWorkerRoute({config, tier, role?}) ->
//   {ok:true, tier, preferred, substituted:false}
//   {ok:true, tier, preferred, substituted:true, fallback:{from, to, reason, skipped:[{tier,reason}]}}
//   {ok:false, blocked:true, preferred, reason, skipped:[...]}   (no eligible route: explicit, never a silent pick)
export function resolveWorkerRoute({ config = null, tier, role = 'worker', observed = null } = {}) {
  if (role === 'director') return { ok: true, tier: tier ?? null, preferred: tier ?? null, substituted: false, directorRerouted: false };
  if (!tier) return { ok: true, tier: null, preferred: null, substituted: false };
  const order = Array.isArray(config?.orchestration?.escalation?.tierOrder) && config.orchestration.escalation.tierOrder.length ? config.orchestration.escalation.tierOrder : DEFAULT_ORDER;
  const why = routeIneligibility(config, tier, observed);
  if (!why) return { ok: true, tier, preferred: tier, substituted: false };
  const skipped = [{ tier, reason: why }];
  const pref = config?.orchestration?.routeFallback?.substitute;
  const want = pref && typeof pref === 'object' && !Array.isArray(pref) && Object.prototype.hasOwnProperty.call(pref, tier) ? pref[tier] : null;
  let list = candidates(order, tier);
  if (typeof want === 'string' && list.includes(want)) list = [want, ...list.filter((x) => x !== want)];
  for (const c of list) {
    const w = routeIneligibility(config, c, observed);
    if (!w) return { ok: true, tier: c, preferred: tier, substituted: true, fallback: { from: tier, to: c, reason: why, skipped } };
    skipped.push({ tier: c, reason: w });
  }
  return { ok: false, blocked: true, preferred: tier, reason: why, skipped };
}

// V5-05 #459: the exact condition under which a blocked worker route becomes eligible again. Observed limits name the
// earliest cooldown expiry (or a success on that tier); configured ones need an owner config change; prohibited never lifts.
export function nextRouteCondition({ config = null, blocked = null, observed = null } = {}) {
  const u = config?.orchestration?.routeFallback?.unavailable;
  const cfgSet = u && typeof u === 'object' && !Array.isArray(u) ? u : {};
  const cfgTiers = []; const obs = [];
  for (const s of blocked?.skipped || []) {
    if (s.reason === 'prohibited') continue;
    if (Object.prototype.hasOwnProperty.call(cfgSet, s.tier) && cfgSet[s.tier] !== false) cfgTiers.push(s.tier);
    else if (Number.isFinite(observed?.[s.tier]?.until)) obs.push({ tier: s.tier, until: observed[s.tier].until });
  }
  obs.sort((a, b) => a.until - b.until);
  const parts = [];
  if (obs.length) parts.push(`${obs[0].tier} tier recovers at ${new Date(obs[0].until).toISOString()} (observed cooldown) or after a successful dispatch on it`);
  if (cfgTiers.length) parts.push(`the owner clears orchestration.routeFallback.unavailable for ${cfgTiers.join('/')}`);
  if (!parts.length) parts.push('the owner changes orchestration.routeFallback.prohibited (every tier is prohibited)');
  return { retryAt: obs.length ? obs[0].until : null, configTiers: cfgTiers, text: `Next safe condition: ${parts.join('; or ')}.` };
}

// V5-05 #222/#021: provenance of the Director a dispatch ran under. Byte-logic twin of src/core/runtimeConfig.js resolveDirector
// (parity-tested in tests/audit/w44TwinParity.test.js). Recorded on the dispatch event only; the Director is never rerouted.
const DIRECTOR_ENGINES = new Set(['claude-code', 'codex', 'omp']);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export function resolveDirectorBinding(config = null) {
  const raw = config?.orchestration?.director;
  const engine = isObj(raw) && DIRECTOR_ENGINES.has(raw.engine) ? raw.engine : 'claude-code';
  const model = isObj(raw) && DIRECTOR_ENGINES.has(raw.engine)
    && typeof raw.model === 'string' && raw.model.trim() !== '' ? raw.model : null;
  return { engine, model };
}

// V5-05 #002/#065/#265: how an escalated / fallback tier reaches the host call. Pure decision; the caller emits the verdict.
//   {applied:'applied-host-input', model:<alias>}  Claude Code only: hookSpecificOutput.updatedInput.model
//   {applied:'advisory', why}                      Codex (no hooks), omp (bridge cannot rewrite input), or a guard held it back
//   {applied:'advisory', why:'model-below-lane'}   no tier change, but the caller's model is a lower tier than the lane: the
//                                                  mismatch is recorded explicitly (the caller's model is never overridden here)
//   {applied:'applied-host-input', model, bind:'inherit'}  a dispatch that INHERITS the session model (no explicit model, built-in
//                                                  or inherit-model agent) gets its final lane tier, up OR down, on Claude Code only
//                                                  (single dispatch, alias known, caller passes bindInherit=true). No `allow` is
//                                                  needed or granted: updatedInput.model alone is honoured by the host.
//   null                                           no tier change to apply and no mismatch
// Guards: never downgrade, never override an explicit caller model, only when the change is real (final tier outranks both the
// pre-change tier and the tier the caller's model already is), and `allow` (required by Claude Code for updatedInput to take effect)
// is granted only where it cannot skip a prompt the user would otherwise see: known non-plan permission mode and no
// Agent/Task permissions.ask or permissions.deny rule in any settings layer incl. managed policy (permissionRule). Anything else stays advisory.
const TIER_ALIAS = { lite: 'haiku', code: 'sonnet', smart: 'opus' };
const RANK = { lite: 1, code: 2, smart: 3 };
const SAFE_MODES = new Set(['default', 'acceptEdits', 'bypassPermissions', 'dontAsk', 'auto']);
export function planModelApplication({ engine = 'claude', tier = null, fromTier = null, requestedTier = null, explicitModel = '', permissionMode = '', permissionRule = null, askCovered = false, batch = false, inherits = false, bindInherit = true } = {}) {
  if (!tier) return null;
  if (inherits && bindInherit !== false && engine === 'claude' && !explicitModel && !batch && TIER_ALIAS[tier]) return { applied: 'applied-host-input', model: TIER_ALIAS[tier], bind: 'inherit' };
  if (!fromTier || tier === fromTier) return requestedTier && RANK[requestedTier] < RANK[tier] ? { applied: 'advisory', why: 'model-below-lane' } : null;
  if (engine !== 'claude') return { applied: 'advisory', why: engine === 'omp' ? 'omp-bridge-cannot-rewrite-input' : 'codex-no-hooks' };
  if (!(RANK[tier] > RANK[fromTier])) return { applied: 'advisory', why: 'would-downgrade' };
  if (explicitModel) return { applied: 'advisory', why: 'explicit-model' };
  if (requestedTier && RANK[requestedTier] >= RANK[tier]) return { applied: 'advisory', why: 'already-at-tier' };
  if (batch || !TIER_ALIAS[tier]) return { applied: 'advisory', why: 'unsupported-shape' };
  if (!SAFE_MODES.has(permissionMode)) return { applied: 'advisory', why: 'permission-mode-unknown-or-plan' };
  if (permissionRule === 'deny') return { applied: 'advisory', why: 'deny-rule-would-be-skipped' };
  if (askCovered || permissionRule === 'ask') return { applied: 'advisory', why: 'ask-rule-would-be-skipped' };
  return { applied: 'applied-host-input', model: TIER_ALIAS[tier] };
}

// V5-05 #361: a High effort that the lane justified reaches the worker through the Agent tool's own `effort` input. Only High is
// ever applied (Medium/Low stay with the agent file), the caller's own effort wins, and the guards are those of the model.
// The input is only sent to a host version on which it was seen to work: an older host may refuse an input it does not know.
export const EFFORT_INPUT_SINCE = [2, 1, 332];
export function hostHasEffortInput(version) {
  const v = String(version ?? '').match(/^(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  if (!v) return false;
  for (let i = 0; i < 3; i++) if (v[i] !== EFFORT_INPUT_SINCE[i]) return v[i] > EFFORT_INPUT_SINCE[i];
  return true;
}
export function planEffortApplication({ engine = 'claude', effort = null, callerEffort = '', subagentType = '', hostVersion = '', permissionMode = '', permissionRule = null, batch = false } = {}) {
  if (effort !== 'high') return null;
  if (engine !== 'claude') return { applied: 'advisory', why: engine === 'omp' ? 'omp-bridge-cannot-rewrite-input' : 'codex-no-hooks' };
  if (callerEffort) return { applied: 'advisory', why: 'explicit-effort' };
  if (batch) return { applied: 'advisory', why: 'unsupported-shape' };
  if (subagentType === 'fork') return { applied: 'advisory', why: 'fork-runs-at-parent-effort' };
  if (!hostHasEffortInput(hostVersion)) return { applied: 'advisory', why: 'host-effort-input-not-verified' };
  if (!SAFE_MODES.has(permissionMode)) return { applied: 'advisory', why: 'permission-mode-unknown-or-plan' };
  if (permissionRule === 'deny') return { applied: 'advisory', why: 'deny-rule-would-be-skipped' };
  if (permissionRule === 'ask') return { applied: 'advisory', why: 'ask-rule-would-be-skipped' };
  return { applied: 'applied-host-input', effort: 'high' };
}
