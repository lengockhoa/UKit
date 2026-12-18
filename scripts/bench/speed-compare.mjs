// V5-12 baseline / candidate comparison rules (pure, no I/O, no network). Builds on speed-evidence.mjs: a comparison is
// only made between runs whose workload, checks, authorizations, release criteria, host and configuration match; every
// number must come from a recorded observation (operationRef), anything missing stays UNKNOWN, never 0 or an estimate.
import { UNKNOWN, validateWorkload } from './speed-evidence.mjs';

const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';
const FP = /^[0-9a-f]{64}$/;
const sortStr = (a) => [...(a || [])].map(String).sort();
const sameList = (a, b) => JSON.stringify(sortStr(a)) === JSON.stringify(sortStr(b));
const stable = (o) => JSON.stringify(o, Object.keys(o || {}).sort());
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export const CACHE_STATES = ['cold', 'warm'];

/**
 * One baseline (or candidate) run record. Selected checks, accepted evidence and candidate provenance (commit + sha256
 * fingerprint) are mandatory; the cache state must be named so cold and warm runs are never mixed silently.
 */
export function baselineRecord({ workload, selectedChecks, acceptedEvidence, provenance, cacheState, host, config, authorizations = [], releaseCriteria = [], samplesMs = [], operationRef } = {}) {
  validateWorkload(workload);
  need(Array.isArray(selectedChecks) && selectedChecks.length > 0 && selectedChecks.every(nonEmpty), 'selected checks required');
  need(Array.isArray(acceptedEvidence) && acceptedEvidence.length > 0 && acceptedEvidence.every((e) => nonEmpty(e?.check) && nonEmpty(e?.ref)), 'accepted evidence required (check + ref)');
  const unknownChecks = acceptedEvidence.filter((e) => !selectedChecks.includes(e.check)).map((e) => e.check);
  need(unknownChecks.length === 0, `accepted evidence for unselected check(s): ${unknownChecks.join(', ')}`);
  need(nonEmpty(provenance?.commit) && FP.test(String(provenance?.candidate ?? '')), 'candidate provenance needs commit and sha256 candidate fingerprint');
  need(CACHE_STATES.includes(cacheState), `cache state must be one of ${CACHE_STATES.join('|')}`);
  need(nonEmpty(operationRef), 'operationRef (the observed operation) required');
  need(Array.isArray(samplesMs) && samplesMs.every((x) => Number.isFinite(x) && x >= 0), 'samples must be non-negative numbers');
  return {
    workload: { ...workload }, selectedChecks: [...selectedChecks], acceptedEvidence: acceptedEvidence.map((e) => ({ ...e })),
    provenance: { commit: provenance.commit, candidate: provenance.candidate }, cacheState,
    host: host ?? UNKNOWN, config: config ?? UNKNOWN, authorizations: [...authorizations], releaseCriteria: [...releaseCriteria],
    samplesMs: [...samplesMs], operationRef,
  };
}

/** Repeated samples: median and spread. One sample is reported as single-sample with the exact prerequisite to repeat. */
export function variability(samplesMs, { noisyPct = 20 } = {}) {
  const xs = (samplesMs || []).filter((x) => Number.isFinite(x));
  if (xs.length === 0) return { n: 0, median: UNKNOWN, spreadPct: UNKNOWN, status: 'unobserved', prerequisite: 'record at least two runs' };
  if (xs.length === 1) return { n: 1, median: xs[0], spreadPct: UNKNOWN, status: 'single-sample', prerequisite: 'repeat the run to observe variability' };
  const m = median(xs);
  const spreadPct = m > 0 ? Math.round(((Math.max(...xs) - Math.min(...xs)) / m) * 1000) / 10 : 0;
  return { n: xs.length, median: m, min: Math.min(...xs), max: Math.max(...xs), spreadPct, status: spreadPct > noisyPct ? 'noisy' : 'stable', prerequisite: null };
}

/** External capacity and cold/warm changes between two environment captures (speed-evidence captureEnvironment shape). */
export function capacityChanges(before, after, { loadDelta = 1, memDeltaMb = 1024 } = {}) {
  const changes = [];
  const l0 = before?.cpu?.loadavg?.[0]; const l1 = after?.cpu?.loadavg?.[0];
  if (Number.isFinite(l0) && Number.isFinite(l1) && Math.abs(l1 - l0) >= loadDelta) changes.push({ what: 'cpu-load', before: l0, after: l1 });
  const f0 = before?.ram?.freeMb; const f1 = after?.ram?.freeMb;
  if (Number.isFinite(f0) && Number.isFinite(f1) && Math.abs(f1 - f0) >= memDeltaMb) changes.push({ what: 'free-ram-mb', before: f0, after: f1 });
  for (const k of ['provider', 'quota']) if ((before?.[k] ?? UNKNOWN) !== (after?.[k] ?? UNKNOWN)) changes.push({ what: k, before: before?.[k] ?? UNKNOWN, after: after?.[k] ?? UNKNOWN });
  if (before?.cacheState && after?.cacheState && before.cacheState !== after.cacheState) changes.push({ what: 'cache-state', before: before.cacheState, after: after.cacheState });
  return { changed: changes.length > 0, changes };
}

/**
 * Whether a later candidate run can be compared directly with the baseline: same workload, selected checks, task
 * authorizations, release criteria, host, configuration and cache state. Every mismatch is named.
 */
export function fairComparison(baseline, candidate) {
  const reasons = [];
  if (stable(baseline.workload) !== stable(candidate.workload)) reasons.push('workload differs');
  if (!sameList(baseline.selectedChecks, candidate.selectedChecks)) reasons.push('selected checks differ');
  if (!sameList(baseline.authorizations, candidate.authorizations)) reasons.push('task authorizations differ');
  if (!sameList(baseline.releaseCriteria, candidate.releaseCriteria)) reasons.push('release criteria differ');
  if (stable(baseline.host) !== stable(candidate.host)) reasons.push('host differs');
  if (stable(baseline.config) !== stable(candidate.config)) reasons.push('configuration differs');
  if (baseline.cacheState !== candidate.cacheState) reasons.push(`cache state differs (${baseline.cacheState} vs ${candidate.cacheState})`);
  return { fair: reasons.length === 0, reasons };
}

/**
 * Baseline vs candidate at equivalent workload, acceptance and check scope. Refuses a time verdict when the comparison
 * is not fair or when the candidate did not pass every selected check (faster but unaccepted is not an improvement).
 */
export function compareRuns(baseline, candidate) {
  const f = fairComparison(baseline, candidate);
  if (!f.fair) return { verdict: 'not-comparable', reasons: f.reasons };
  const passed = (r) => new Set(r.acceptedEvidence.filter((e) => e.ok !== false).map((e) => e.check));
  const missing = candidate.selectedChecks.filter((c) => !passed(candidate).has(c));
  if (missing.length) return { verdict: 'not-accepted', reasons: missing.map((c) => `check ${c} has no accepted evidence on the candidate`) };
  const b = variability(baseline.samplesMs); const c = variability(candidate.samplesMs);
  if (b.median === UNKNOWN || c.median === UNKNOWN) return { verdict: 'unmeasured', reasons: ['missing timing samples'], baselineMs: b.median, candidateMs: c.median };
  const deltaPct = Math.round(((c.median - b.median) / b.median) * 1000) / 10;
  return { verdict: c.median < b.median ? 'faster' : c.median > b.median ? 'slower' : 'equal', deltaPct, baselineMs: b.median, candidateMs: c.median, baselineRef: baseline.operationRef, candidateRef: candidate.operationRef, reasons: [] };
}

/** A re-run must use the same host and configuration; it reproduces the recorded comparison within tolerance. */
export function reproduce(recorded, rerun, { tolerancePct = 25 } = {}) {
  if (stable(recorded.host) !== stable(rerun.host) || stable(recorded.config) !== stable(rerun.config)) return { reproduced: false, reason: 'rerun is not on the same host and configuration' };
  const a = variability(recorded.samplesMs).median; const b = variability(rerun.samplesMs).median;
  if (a === UNKNOWN || b === UNKNOWN) return { reproduced: false, reason: 'missing samples' };
  const devPct = Math.round((Math.abs(b - a) / a) * 1000) / 10;
  return { reproduced: devPct <= tolerancePct, devPct, reason: devPct <= tolerancePct ? null : `rerun deviates ${devPct}% (> ${tolerancePct}%)` };
}

/** Split runs into those comparable with the reference workload and those excluded with a rationale. */
export function partitionByWorkload(runs, reference) {
  const included = []; const excluded = [];
  for (const r of runs) {
    const diff = ['command', 'testScope', 'inputFixture'].filter((k) => r.workload?.[k] !== reference[k]);
    if (!sameList(r.workload?.outputObligations, reference.outputObligations)) diff.push('outputObligations');
    if (diff.length) excluded.push({ operationRef: r.operationRef, rationale: `materially different workload: ${diff.join(', ')}` });
    else included.push(r);
  }
  return { included, excluded };
}

/** Event-derived duration vs an independent wall-clock observation. No wall clock => UNKNOWN, never assumed equal. */
export function crossCheckClock({ eventMs, wallMs, tolerancePct = 10, toleranceMs = 50 } = {}) {
  if (!Number.isFinite(eventMs)) return { agree: UNKNOWN, reason: 'event-derived time missing' };
  if (!Number.isFinite(wallMs)) return { agree: UNKNOWN, reason: 'no independent wall-clock observation' };
  const diff = Math.abs(eventMs - wallMs);
  const ok = diff <= Math.max(toleranceMs, (wallMs * tolerancePct) / 100);
  return { agree: ok, diffMs: diff, reason: ok ? null : `event time ${eventMs} ms disagrees with wall clock ${wallMs} ms` };
}

/** A comparison row: every value must reference the observed operation; a missing value is UNKNOWN, not 0. */
export function comparisonRow({ metric, baseline, candidate }) {
  need(nonEmpty(metric), 'metric required');
  const side = (s) => (s && Number.isFinite(s.value) && nonEmpty(s.operationRef) ? { value: s.value, operationRef: s.operationRef } : { value: UNKNOWN, operationRef: s?.operationRef ?? null });
  const b = side(baseline); const c = side(candidate);
  return { metric, baseline: b, candidate: c, status: b.value === UNKNOWN || c.value === UNKNOWN ? 'open' : 'measured' };
}

/** Before/after requirement -> proof inventories. Lost proof, newly unproven and changed proof are named per requirement. */
export function reconcileInventories(before, after) {
  const lost = []; const added = []; const changed = []; const unchanged = [];
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const b = before[id]; const a = after[id];
    if (b && !a) lost.push(id);
    else if (!b && a) added.push(id);
    else if (b.status !== a.status || !sameList(b.proof, a.proof)) changed.push({ id, before: b.status, after: a.status });
    else unchanged.push(id);
  }
  const regressed = changed.filter((c) => c.before === 'done' && c.after !== 'done').map((c) => c.id);
  return { parity: lost.length === 0 && regressed.length === 0, lost, added, changed, regressed, unchanged };
}

/** Final verifier runs on the baseline and candidate: same verifier, both bound to a candidate, failures by check. */
export function compareVerifierRuns(before, after) {
  const reasons = [];
  for (const [n, r] of [['baseline', before], ['candidate', after]]) if (!r || !FP.test(String(r.candidate ?? ''))) reasons.push(`${n} verifier run has no candidate fingerprint`);
  if (reasons.length) return { parity: false, reasons };
  if (before.verifier !== after.verifier) return { parity: false, reasons: [`different verifiers (${before.verifier} vs ${after.verifier})`] };
  if (before.candidate === after.candidate) return { parity: false, reasons: ['both runs are on the same candidate'] };
  const failed = (r) => Object.entries(r.checks || {}).filter(([, v]) => v !== 'pass').map(([k]) => k);
  const newlyFailing = failed(after).filter((c) => !failed(before).includes(c));
  const dropped = Object.keys(before.checks || {}).filter((c) => !(c in (after.checks || {})));
  if (newlyFailing.length) reasons.push(`newly failing on candidate: ${newlyFailing.join(', ')}`);
  if (dropped.length) reasons.push(`checks not run on candidate: ${dropped.join(', ')}`);
  return { parity: reasons.length === 0, reasons, verdicts: { baseline: before.verdict, candidate: after.verdict } };
}

/** Proof parity across a comparison: inventories reconcile AND the final verifier runs match. */
export function proofParity({ inventories, verifierRuns }) {
  const inv = reconcileInventories(inventories.before, inventories.after);
  const ver = compareVerifierRuns(verifierRuns.before, verifierRuns.after);
  const reasons = [...(inv.lost.length ? [`proof lost: ${inv.lost.join(', ')}`] : []), ...(inv.regressed.length ? [`regressed: ${inv.regressed.join(', ')}`] : []), ...ver.reasons];
  return { parity: inv.parity && ver.parity, reasons };
}

/**
 * Choosing between approaches: an option wins only on its verified end-to-end total. An option that is faster on an
 * isolated stage but has no passing end-to-end proof, or a slower end-to-end total, loses with the concrete reason.
 */
export function chooseApproach(options) {
  need(Array.isArray(options) && options.length >= 2, 'need at least two options to compare');
  const rows = options.map((o) => {
    const why = [];
    if (o.endToEndProof !== 'pass') why.push(`end-to-end proof ${o.endToEndProof ?? 'missing'}`);
    if (!Number.isFinite(o.totalMs)) why.push('total elapsed time not measured');
    return { name: o.name, isolatedMs: o.isolatedMs ?? UNKNOWN, totalMs: Number.isFinite(o.totalMs) ? o.totalMs : UNKNOWN, eligible: why.length === 0, why };
  });
  const ok = rows.filter((r) => r.eligible);
  if (!ok.length) return { chosen: null, rows };
  const best = ok.reduce((a, b) => (b.totalMs < a.totalMs ? b : a));
  for (const r of rows) if (r !== best && r.eligible) r.why.push(`slower end to end (${r.totalMs} ms vs ${best.totalMs} ms)`);
  const looksFaster = rows.filter((r) => r !== best && Number.isFinite(r.isolatedMs) && Number.isFinite(best.isolatedMs) && r.isolatedMs < best.isolatedMs).map((r) => r.name);
  return { chosen: best.name, rows, looksFasterButLost: looksFaster };
}

/**
 * Optimization gate: a timing bottleneck may be optimized only with a reproducible baseline (>= 2 samples), one named
 * ordinary end-to-end task and a bottleneck that was actually observed on that task's trace.
 */
export function optimizationGate({ baseline, task, bottleneck, observedStages = [] } = {}) {
  const missing = [];
  if (!baseline || variability(baseline.samplesMs).n < 2) missing.push('reproducible baseline (at least two recorded runs)');
  if (!nonEmpty(task?.id) || !nonEmpty(task?.entry)) missing.push('one ordinary end-to-end task (id + entry point)');
  if (!nonEmpty(bottleneck) || !observedStages.includes(bottleneck)) missing.push(`bottleneck ${bottleneck || '(none)'} observed on the task trace`);
  return { allowed: missing.length === 0, missing };
}

/** A speed claim requires a comparable baseline; without one it stays open with the exact prerequisite. */
export function speedClaim({ claim, baseline, candidate }) {
  if (!baseline) return { status: 'open', prerequisite: 'capture a comparable baseline for the same workload', claim };
  const r = compareRuns(baseline, candidate);
  if (r.verdict === 'faster' || r.verdict === 'equal' || r.verdict === 'slower') return { status: 'measured', claim, result: r };
  return { status: 'open', prerequisite: r.reasons.join('; '), claim };
}
