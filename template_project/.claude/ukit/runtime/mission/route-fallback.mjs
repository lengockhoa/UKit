// V5-05 runtime fallback: pure decision for the WORKER route of one dispatch. The Director (main session) is never rerouted and
// authority is never changed; a substitute is chosen per dispatch (stateless), so restored capacity returns to the preferred route
// at the next dispatch while in-flight dispatches keep the provenance recorded on their own `dispatch` event.
// Config (all optional): orchestration.routeFallback = { unavailable: { <tier>: <reason> }, prohibited: [<tier|model id|omp role>] }.
const DEFAULT_ORDER = ['lite', 'code', 'smart'];
export const UNAVAILABLE_REASONS = ['capacity', 'quota', 'missing-model', 'permission-denied'];
const reasonOf = (v) => (UNAVAILABLE_REASONS.includes(v) ? v : 'unavailable');

function tierNames(config, tier) {
  const t = config?.orchestration?.modelTiers?.[tier] || {};
  return [tier, t.claudeModel, t.genericModel, t.ompRole].filter((x) => typeof x === 'string' && x);
}

// Why `tier` cannot take the work, or null when eligible. Owner prohibition is checked first and is never overridable.
export function routeIneligibility(config, tier) {
  const rf = config?.orchestration?.routeFallback || {};
  const prohibited = Array.isArray(rf.prohibited) ? rf.prohibited.map(String) : [];
  if (tierNames(config, tier).some((n) => prohibited.includes(n))) return 'prohibited';
  const u = rf.unavailable;
  if (u && typeof u === 'object' && !Array.isArray(u) && Object.prototype.hasOwnProperty.call(u, tier) && u[tier] !== false) return reasonOf(u[tier]);
  return null;
}

// Candidates in preference order: tiers above the preferred (nearest first, quality is kept), then below (nearest first).
function candidates(order, preferred) {
  const i = order.indexOf(preferred);
  if (i < 0) return [];
  return [...order.slice(i + 1), ...order.slice(0, i).reverse()];
}

// resolveWorkerRoute({config, tier, role?}) ->
//   {ok:true, tier, preferred, substituted:false}
//   {ok:true, tier, preferred, substituted:true, fallback:{from, to, reason, skipped:[{tier,reason}]}}
//   {ok:false, blocked:true, preferred, reason, skipped:[...]}   (no eligible route: explicit, never a silent pick)
export function resolveWorkerRoute({ config = null, tier, role = 'worker' } = {}) {
  if (role === 'director') return { ok: true, tier: tier ?? null, preferred: tier ?? null, substituted: false, directorRerouted: false };
  if (!tier) return { ok: true, tier: null, preferred: null, substituted: false };
  const order = Array.isArray(config?.orchestration?.escalation?.tierOrder) && config.orchestration.escalation.tierOrder.length ? config.orchestration.escalation.tierOrder : DEFAULT_ORDER;
  const why = routeIneligibility(config, tier);
  if (!why) return { ok: true, tier, preferred: tier, substituted: false };
  const skipped = [{ tier, reason: why }];
  for (const c of candidates(order, tier)) {
    const w = routeIneligibility(config, c);
    if (!w) return { ok: true, tier: c, preferred: tier, substituted: true, fallback: { from: tier, to: c, reason: why, skipped } };
    skipped.push({ tier: c, reason: w });
  }
  return { ok: false, blocked: true, preferred: tier, reason: why, skipped };
}
