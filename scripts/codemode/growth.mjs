// Growth detector for the Code Mode soak: least-squares slope over checkpoints, judged after a warmup.
// Pure functions, no I/O. A series is [{ runs, value }] ordered by runs.

/** Ordinary least squares over (x, y) pairs -> { slope, intercept, n }. Fewer than 2 distinct x -> slope 0. */
export function linearRegression(points) {
  const n = points.length;
  if (n < 2) return { slope: 0, intercept: n ? points[0].y : 0, n };
  let sx = 0; let sy = 0;
  for (const p of points) { sx += p.x; sy += p.y; }
  const mx = sx / n; const my = sy / n;
  let num = 0; let den = 0;
  for (const p of points) { num += (p.x - mx) * (p.y - my); den += (p.x - mx) ** 2; }
  if (den === 0) return { slope: 0, intercept: my, n };
  const slope = num / den;
  return { slope, intercept: my - slope * mx, n };
}

/**
 * Did `series` grow after warmup? The first `warmupFraction` of the checkpoints (at least `minWarmup`) are dropped, a line is fitted
 * to the rest, and the growth it projects across the remaining window (slope x run span) is compared with
 * max(absoluteFloor, relativeFloor x mean). Growth above that is a leak. Too few points after warmup -> not evaluated (ok: true).
 * -> { ok, evaluated, slopePerRun, projected, allowed, points, reason? }
 */
export function detectGrowth(series, { warmupFraction = 0.25, minWarmup = 1, minPoints = 3, absoluteFloor = 0, relativeFloor = 0 } = {}) {
  const clean = (Array.isArray(series) ? series : []).filter((p) => p && Number.isFinite(p.runs) && Number.isFinite(p.value));
  const drop = Math.max(minWarmup, Math.floor(clean.length * warmupFraction));
  const kept = clean.slice(drop);
  if (kept.length < minPoints) return { ok: true, evaluated: false, slopePerRun: 0, projected: 0, allowed: absoluteFloor, points: kept.length, reason: 'not-enough-points' };
  const { slope } = linearRegression(kept.map((p) => ({ x: p.runs, y: p.value })));
  const span = kept[kept.length - 1].runs - kept[0].runs;
  const mean = kept.reduce((a, p) => a + p.value, 0) / kept.length;
  const projected = slope * span;
  const allowed = Math.max(absoluteFloor, relativeFloor * Math.abs(mean));
  return { ok: !(projected > allowed), evaluated: true, slopePerRun: slope, projected, allowed, points: kept.length };
}

const MiB = 1024 * 1024;
/** Per-metric thresholds used by the soak. Counters that must not accumulate at all get floor 0. */
export const GROWTH_RULES = Object.freeze({
  rssBytes: { absoluteFloor: 48 * MiB, relativeFloor: 0.25 },
  heapUsedBytes: { absoluteFloor: 24 * MiB, relativeFloor: 0.25 },
  openFds: { absoluteFloor: 3, relativeFloor: 0 },
  childProcesses: { absoluteFloor: 0, relativeFloor: 0 },
  tempFiles: { absoluteFloor: 0, relativeFloor: 0 },
  slotFiles: { absoluteFloor: 0, relativeFloor: 0 },
});

/** checkpoints: [{ runs, <metric>: number|null }] -> { ok, metrics: { name: detection|{skipped} } } */
export function analyzeCheckpoints(checkpoints, rules = GROWTH_RULES, opts = {}) {
  const metrics = {};
  let ok = true;
  for (const [name, rule] of Object.entries(rules)) {
    const series = checkpoints.map((c) => ({ runs: c.runs, value: c[name] })).filter((p) => p.value !== null && p.value !== undefined);
    if (series.length === 0) { metrics[name] = { skipped: true, reason: 'not-measured' }; continue; }
    const r = detectGrowth(series, { ...rule, ...opts });
    metrics[name] = r;
    if (!r.ok) ok = false;
  }
  return { ok, metrics };
}
