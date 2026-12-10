// V5-12 speed-evidence rules (pure, no network). A measurement is only a claim about ONE task, requirement and candidate;
// anything not observable is reported as UNKNOWN or as a named missing prerequisite, never estimated or recorded as a pass.
import os from 'node:os';
import fs from 'node:fs';

export const UNKNOWN = 'UNKNOWN';
const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';

/** Baseline identity: released comparator, real caller and exact workload must all be named. */
export function baselineIdentity({ comparator, caller, workload } = {}) {
  need(nonEmpty(comparator?.version) && nonEmpty(comparator?.commit), 'comparator needs version and commit');
  need(nonEmpty(caller?.entry), 'real caller entry point required');
  validateWorkload(workload);
  return { comparator: { version: comparator.version, commit: comparator.commit }, caller: { entry: caller.entry }, workload: { ...workload } };
}

/** Workload: exact command, test scope, input fixture and at least one output obligation. */
export function validateWorkload(w) {
  need(nonEmpty(w?.command), 'workload command required');
  need(nonEmpty(w?.testScope), 'workload test scope required');
  need(nonEmpty(w?.inputFixture), 'workload input fixture required');
  need(Array.isArray(w?.outputObligations) && w.outputObligations.length > 0 && w.outputObligations.every(nonEmpty), 'workload output obligations required');
  return true;
}

/** One run record: actual command, candidate identity and fixture scope (all mandatory). */
export function runRecord({ command, candidate, fixtureScope, timing } = {}) {
  need(nonEmpty(command), 'run command required');
  need(/^[0-9a-f]{64}$/.test(String(candidate ?? '')), 'run candidate must be a sha256 fingerprint');
  need(nonEmpty(fixtureScope), 'run fixture scope required');
  return { command, candidate, fixtureScope, timing: timing ?? null };
}

/**
 * Host/runtime conditions. Every source is injectable; a value that cannot be observed is UNKNOWN (provider and quota are
 * never observable from the host, so they stay UNKNOWN unless the caller supplies a recorded value).
 */
export function captureEnvironment({ commit, installedPackage, config, provider, quota, root = process.cwd(), osApi = os, statfs = fs.statfsSync, node = process.version } = {}) {
  let storageFreeGb = UNKNOWN;
  try { const s = statfs(root); storageFreeGb = Math.round((Number(s.bavail) * Number(s.bsize)) / 2 ** 30 * 10) / 10; } catch { /* stays UNKNOWN */ }
  return {
    commit: commit ?? UNKNOWN,
    installedPackage: installedPackage ?? UNKNOWN,
    activeConfig: config ?? UNKNOWN,
    host: { platform: osApi.platform(), release: osApi.release(), arch: osApi.arch(), node },
    cpu: { count: osApi.cpus().length, loadavg: osApi.loadavg() },
    ram: { totalMb: Math.round(osApi.totalmem() / 2 ** 20), freeMb: Math.round(osApi.freemem() / 2 ** 20) },
    storageFreeGb,
    provider: provider ?? UNKNOWN,
    quota: quota ?? UNKNOWN,
  };
}

const UNIT_MS = { ms: 1, s: 1000, sec: 1000, min: 60_000 };
/** Normalise a duration to ms; an unknown unit or a different timing boundary is an error, not a guess. */
export function toMs({ value, unit }) {
  need(Number.isFinite(value) && value >= 0, 'duration value must be a non-negative number');
  need(Object.hasOwn(UNIT_MS, unit), `unknown duration unit ${unit}`);
  return value * UNIT_MS[unit];
}
/** Timings from different sources are comparable only when they share start/end boundaries. */
export function comparableTimings(sources) {
  need(Array.isArray(sources) && sources.length >= 2, 'need at least two timing sources');
  const key = (s) => `${s.startBoundary}->${s.endBoundary}`;
  const ref = key(sources[0]);
  const mismatched = sources.filter((s) => key(s) !== ref).map((s) => s.name);
  if (mismatched.length) return { comparable: false, mismatched, reason: `timing boundaries differ from ${sources[0].name}: ${ref}` };
  return { comparable: true, valuesMs: Object.fromEntries(sources.map((s) => [s.name, toMs(s.duration)])) };
}

/** A decision/claim is valid only for the task, requirement and candidate it was made on. */
export function bindClaim(claim, { task, requirement, candidate }) {
  need(nonEmpty(task) && nonEmpty(requirement) && nonEmpty(candidate), 'task, requirement and candidate are required to bind a claim');
  return { ...claim, binding: { task, requirement, candidate } };
}
export function claimStatus(claim, current) {
  const b = claim?.binding;
  if (!b) return { valid: false, stale: [], reason: 'unbound claim' };
  const stale = ['task', 'requirement', 'candidate'].filter((k) => b[k] !== current?.[k]);
  return stale.length ? { valid: false, stale, reason: `reassess: ${stale.join(', ')} changed since the claim` } : { valid: true, stale: [], reason: null };
}

/**
 * Concurrency comparison at equal quality. A level is clean only when it finished, had no failures and produced at least
 * the useful outputs of the reference (lowest n). Among clean levels the lowest n whose elapsed time per useful output is
 * within `tolerance` of the best wins (lower concurrency is preferred when it is equally effective). A non-clean level keeps
 * a named prerequisite and is never promoted.
 */
export function compareConcurrency(levels, { tolerance = 0.05 } = {}) {
  need(Array.isArray(levels) && levels.length > 0, 'levels required');
  const ref = [...levels].sort((a, b) => a.n - b.n)[0];
  const rows = levels.map((l) => {
    const problems = [];
    if (l.timedOut) problems.push('deadline reached');
    if ((l.failures ?? 0) > 0) problems.push(`${l.failures} failed agent(s)`);
    if (l.usefulOutputsPerRun != null && ref.usefulOutputsPerRun != null && l.usefulOutputsPerRun < ref.usefulOutputsPerRun) problems.push('fewer useful outputs than the reference');
    const clean = problems.length === 0;
    return { n: l.n, clean, costPerOutputMs: clean ? l.wallClockMs / (l.n * (l.usefulOutputsPerRun ?? 1)) : null, status: clean ? 'clean' : 'not-green', prerequisite: clean ? null : `re-run n=${l.n} until it is clean (${problems.join('; ')})` };
  });
  const clean = rows.filter((r) => r.clean);
  if (clean.length === 0) return { chosen: null, rows };
  const best = Math.min(...clean.map((r) => r.costPerOutputMs));
  const chosen = clean.filter((r) => r.costPerOutputMs <= best * (1 + tolerance)).sort((a, b) => a.n - b.n)[0].n;
  return { chosen, rows };
}

/** Keep v4 unless the replacement is faster-or-equal AND at least as reliable AND output-identical. */
export function chooseImplementation({ v4, candidate, parityIdentical }) {
  const why = [];
  if (!parityIdentical) why.push('output or error parity differs from v4');
  if (candidate.medianMs > v4.medianMs) why.push(`slower than v4 (${candidate.medianMs} ms vs ${v4.medianMs} ms)`);
  if (candidate.failureRate > v4.failureRate) why.push('less reliable than v4');
  return why.length ? { decision: 'keep-v4', reasons: why } : { decision: 'use-candidate', reasons: [] };
}

/** Intended vs observed operation counts: duplicates and missing operations are named, per operation. */
export function reconcileOperations(intended, observed) {
  const diffs = [];
  for (const op of new Set([...Object.keys(intended), ...Object.keys(observed)])) {
    const want = intended[op] ?? 0; const got = observed[op] ?? 0;
    if (got > want) diffs.push({ op, intended: want, observed: got, kind: 'duplicate' });
    else if (got < want) diffs.push({ op, intended: want, observed: got, kind: 'missing' });
  }
  return { matches: diffs.length === 0, diffs };
}
