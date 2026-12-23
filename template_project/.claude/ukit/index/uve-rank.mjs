// UVE local test ranker (master §4). Dependency-free, deterministic, reorder-only.
// ctx: { changed: string[], imports: {items:[{from,to}]}, history: {files:{[f]:{ms}}} (test-batches shape),
//        failures: {[f]: number[] epoch-ms of past failures}, now: epoch-ms, halfLifeDays?: number,
//        mode?: 'combined'|'dep'|'hist'|'short', maxDepth?: number, sizes?: {[f]:bytes} (duration fallback) }
// Returns { order: string[], explain: {[file]: {score, depth, dep, hist, ms, startMs}} }. Same set as input (asserted).

/** Names the ranking formula; a plan records which one ordered it. */
export const RANK_MODEL = 'uve-rank-2';

export function reverseDepths(imports, changed, maxDepth = 8) {
  const rev = new Map();
  for (const e of imports?.items ?? []) { if (!rev.has(e.to)) rev.set(e.to, []); rev.get(e.to).push(e.from); }
  const depth = new Map();
  let frontier = [];
  for (const c of changed ?? []) if (!depth.has(c)) { depth.set(c, 0); frontier.push(c); }
  for (let d = 1; d <= maxDepth && frontier.length; d++) {
    const next = [];
    for (const f of frontier) for (const p of rev.get(f) ?? []) if (!depth.has(p)) { depth.set(p, d); next.push(p); }
    frontier = next;
  }
  return depth;
}

export function decayedFailures(timestamps, now, halfLifeDays = 30) {
  const hl = halfLifeDays * 86400000;
  let s = 0;
  for (const t of timestamps ?? []) { const age = Math.max(0, now - t); s += Math.pow(0.5, age / hl); }
  return s;
}

export function rank(files, ctx = {}) {
  const input = [...files];
  const mode = ctx.mode ?? 'combined';
  const now = ctx.now ?? 0;
  const depths = reverseDepths(ctx.imports, ctx.changed, ctx.maxDepth ?? 8);
  const explain = {};
  for (const f of input) {
    const depth = depths.has(f) ? depths.get(f) : null;
    const dep = depth === null ? 0 : 1 / (1 + depth);
    const h = decayedFailures(ctx.failures?.[f], now, ctx.halfLifeDays ?? 30);
    const hist = h / (1 + h);
    const ms = ctx.history?.files?.[f]?.ms ?? (ctx.sizes?.[f] != null ? ctx.sizes[f] : Infinity);
    const score = mode === 'dep' ? dep : mode === 'hist' ? hist : mode === 'short' ? 0 : dep + 0.5 * hist;
    const startMs = ctx.history?.files?.[f]?.startMs ?? null; // loading the file: paid before its first case can fail
    explain[f] = { score, depth, dep, hist, ms: Number.isFinite(ms) ? ms : null, startMs };
  }
  const key = (f) => (explain[f].ms ?? Infinity) + (explain[f].startMs ?? 0);
  const order = [...new Set(input)].sort((a, b) => explain[b].score - explain[a].score || key(a) - key(b) || (a < b ? -1 : a > b ? 1 : 0));
  const same = order.length === new Set(input).size && order.every((f) => explain[f] !== undefined) && input.every((f) => order.includes(f));
  if (!same) throw new Error('uve-rank: output set differs from input set');
  return { order, explain };
}
