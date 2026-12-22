// V5-12 baseline/candidate comparison rules + the V5-11:040 resource/repeated-work claim gates.
// Pure, no I/O, no network, no relative imports (loads standalone from the packed npm layout).
// A comparison is only made between runs whose workload, checks, authorizations, release criteria,
// host, configuration and observation kind (live vs controlled replay) match; every number comes from a recorded observation (operationRef);
// anything missing stays UNKNOWN, never 0 or an estimate.
const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';
const FP = /^[0-9a-f]{64}$/;
const sortStr = (a) => [...(a || [])].map(String).sort();
const sameList = (a, b) => JSON.stringify(sortStr(a)) === JSON.stringify(sortStr(b));
const stable = (o) => JSON.stringify(o, Object.keys(o || {}).sort());
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export const UNKNOWN = 'UNKNOWN';
// Inlined from speed-evidence.mjs (which is not packed): a workload names the exact command, test
// scope, input fixture and at least one output obligation.
export function validateWorkload(w) {
  need(nonEmpty(w?.command), 'workload command required');
  need(nonEmpty(w?.testScope), 'workload test scope required');
  need(nonEmpty(w?.inputFixture), 'workload input fixture required');
  need(Array.isArray(w?.outputObligations) && w.outputObligations.length > 0 && w.outputObligations.every(nonEmpty), 'workload output obligations required');
  return true;
}

export const CACHE_STATES = ['cold', 'warm'];
// How the numbers were obtained: a live run of the real operation, or a controlled replay of recorded inputs.
export const OBSERVATION_KINDS = ['live', 'controlled-replay'];

// One baseline (or candidate) run record: selected checks, accepted evidence and candidate
// provenance (commit + sha256 fingerprint) mandatory; cache state named so cold/warm never mix.
export function baselineRecord({ workload, selectedChecks, acceptedEvidence, provenance, cacheState, host, config, authorizations = [], releaseCriteria = [], samplesMs = [], operationRef, observation } = {}) {
  validateWorkload(workload);
  need(Array.isArray(selectedChecks) && selectedChecks.length > 0 && selectedChecks.every(nonEmpty), 'selected checks required');
  need(Array.isArray(acceptedEvidence) && acceptedEvidence.length > 0 && acceptedEvidence.every((e) => nonEmpty(e?.check) && nonEmpty(e?.ref)), 'accepted evidence required (check + ref)');
  const unknownChecks = acceptedEvidence.filter((e) => !selectedChecks.includes(e.check)).map((e) => e.check);
  need(unknownChecks.length === 0, `accepted evidence for unselected check(s): ${unknownChecks.join(', ')}`);
  need(nonEmpty(provenance?.commit) && FP.test(String(provenance?.candidate ?? '')), 'provenance needs commit and sha256 candidate fingerprint');
  need(CACHE_STATES.includes(cacheState), `cache state must be one of ${CACHE_STATES.join('|')}`);
  need(nonEmpty(operationRef), 'operationRef (the observed operation) required');
  need(Array.isArray(samplesMs) && samplesMs.every((x) => Number.isFinite(x) && x >= 0), 'samples must be non-negative numbers');
  need(observation === undefined || OBSERVATION_KINDS.includes(observation), `observation must be one of ${OBSERVATION_KINDS.join('|')}`);
  return {
    workload: { ...workload }, selectedChecks: [...selectedChecks], acceptedEvidence: acceptedEvidence.map((e) => ({ ...e })),
    provenance: { commit: provenance.commit, candidate: provenance.candidate }, cacheState,
    host: host ?? UNKNOWN, config: config ?? UNKNOWN, authorizations: [...authorizations], releaseCriteria: [...releaseCriteria],
    samplesMs: [...samplesMs], operationRef, ...(observation === undefined ? {} : { observation }), // undeclared stays absent, never guessed
  };
}

// Repeated samples: median and spread; one sample stays single-sample with the repeat prerequisite.
export function variability(samplesMs, { noisyPct = 20 } = {}) {
  const xs = (samplesMs || []).filter((x) => Number.isFinite(x));
  if (xs.length === 0) return { n: 0, median: UNKNOWN, spreadPct: UNKNOWN, status: 'unobserved', prerequisite: 'record at least two runs' };
  if (xs.length === 1) return { n: 1, median: xs[0], spreadPct: UNKNOWN, status: 'single-sample', prerequisite: 'repeat the run to observe variability' };
  const m = median(xs);
  const spreadPct = m > 0 ? Math.round(((Math.max(...xs) - Math.min(...xs)) / m) * 1000) / 10 : 0;
  return { n: xs.length, median: m, min: Math.min(...xs), max: Math.max(...xs), spreadPct, status: spreadPct > noisyPct ? 'noisy' : 'stable', prerequisite: null };
}

// External capacity and cold/warm changes between two environment captures.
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

// Comparable only at the same workload, checks, authorizations, criteria, host, config, cache.
export function fairComparison(baseline, candidate) {
  const reasons = [];
  if (stable(baseline.workload) !== stable(candidate.workload)) reasons.push('workload differs');
  if (!sameList(baseline.selectedChecks, candidate.selectedChecks)) reasons.push('selected checks differ');
  if (!sameList(baseline.authorizations, candidate.authorizations)) reasons.push('task authorizations differ');
  if (!sameList(baseline.releaseCriteria, candidate.releaseCriteria)) reasons.push('release criteria differ');
  if (stable(baseline.host) !== stable(candidate.host)) reasons.push('host differs');
  if (stable(baseline.config) !== stable(candidate.config)) reasons.push('configuration differs');
  if (baseline.cacheState !== candidate.cacheState) reasons.push(`cache state differs (${baseline.cacheState} vs ${candidate.cacheState})`);
  const [bo, co] = [baseline.observation ?? 'undeclared', candidate.observation ?? 'undeclared'];
  if (bo !== co) reasons.push(`observation differs (${bo} vs ${co})`);
  return { fair: reasons.length === 0, reasons };
}

// Baseline vs candidate at equivalent workload/acceptance/check scope. Refuses a time verdict when
// the comparison is not fair or a selected check has no accepted evidence on the candidate.
export function compareRuns(baseline, candidate) {
  const f = fairComparison(baseline, candidate);
  if (!f.fair) return { verdict: 'not-comparable', reasons: f.reasons };
  const passed = (r) => new Set(r.acceptedEvidence.filter((e) => e.ok !== false).map((e) => e.check));
  const missing = candidate.selectedChecks.filter((c) => !passed(candidate).has(c));
  if (missing.length) return { verdict: 'not-accepted', reasons: missing.map((c) => `check ${c} has no accepted evidence on the candidate`) };
  const b = variability(baseline.samplesMs); const c = variability(candidate.samplesMs);
  if (b.median === UNKNOWN || c.median === UNKNOWN) return { verdict: 'unmeasured', reasons: ['missing timing samples'], baselineMs: b.median, candidateMs: c.median };
  const deltaPct = Math.round(((c.median - b.median) / b.median) * 1000) / 10;
  return { verdict: c.median < b.median ? 'faster' : c.median > b.median ? 'slower' : 'equal', deltaPct, baselineMs: b.median, candidateMs: c.median, baselineRef: baseline.operationRef, candidateRef: candidate.operationRef, ...(baseline.observation === undefined ? {} : { observation: baseline.observation }), reasons: [] };
}

// A re-run must use the same host and configuration and reproduce within tolerance.
export function reproduce(recorded, rerun, { tolerancePct = 25 } = {}) {
  if (stable(recorded.host) !== stable(rerun.host) || stable(recorded.config) !== stable(rerun.config)) return { reproduced: false, reason: 'rerun is not on the same host and configuration' };
  const a = variability(recorded.samplesMs).median; const b = variability(rerun.samplesMs).median;
  if (a === UNKNOWN || b === UNKNOWN) return { reproduced: false, reason: 'missing samples' };
  const devPct = Math.round((Math.abs(b - a) / a) * 1000) / 10;
  return { reproduced: devPct <= tolerancePct, devPct, reason: devPct <= tolerancePct ? null : `rerun deviates ${devPct}% (> ${tolerancePct}%)` };
}

// Split runs into those comparable with the reference workload and the excluded with a rationale.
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

// Event-derived duration vs an independent wall-clock observation; no wall clock => UNKNOWN.
export function crossCheckClock({ eventMs, wallMs, tolerancePct = 10, toleranceMs = 50 } = {}) {
  if (!Number.isFinite(eventMs)) return { agree: UNKNOWN, reason: 'event-derived time missing' };
  if (!Number.isFinite(wallMs)) return { agree: UNKNOWN, reason: 'no independent wall-clock observation' };
  const diff = Math.abs(eventMs - wallMs);
  const ok = diff <= Math.max(toleranceMs, (wallMs * tolerancePct) / 100);
  return { agree: ok, diffMs: diff, reason: ok ? null : `event time ${eventMs} ms disagrees with wall clock ${wallMs} ms` };
}

// A comparison row: every value references the observed operation; missing => UNKNOWN, not 0.
export function comparisonRow({ metric, baseline, candidate }) {
  need(nonEmpty(metric), 'metric required');
  const side = (s) => (s && Number.isFinite(s.value) && nonEmpty(s.operationRef) ? { value: s.value, operationRef: s.operationRef } : { value: UNKNOWN, operationRef: s?.operationRef ?? null });
  const b = side(baseline); const c = side(candidate);
  return { metric, baseline: b, candidate: c, status: b.value === UNKNOWN || c.value === UNKNOWN ? 'open' : 'measured' };
}

// Before/after requirement -> proof inventories; lost/unproven/changed proof named per requirement.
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

// Final verifier runs on both sides: same verifier, both candidate-bound, failures by check.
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

// Proof parity: inventories reconcile AND the final verifier runs match.
export function proofParity({ inventories, verifierRuns }) {
  const inv = reconcileInventories(inventories.before, inventories.after);
  const ver = compareVerifierRuns(verifierRuns.before, verifierRuns.after);
  const reasons = [...(inv.lost.length ? [`proof lost: ${inv.lost.join(', ')}`] : []), ...(inv.regressed.length ? [`regressed: ${inv.regressed.join(', ')}`] : []), ...ver.reasons];
  return { parity: inv.parity && ver.parity, reasons };
}

// An option wins only on its verified end-to-end total; a faster isolated stage without a passing
// end-to-end proof, or a slower total, loses with the concrete reason.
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

// Optimization gate: a timing bottleneck may be optimized only with a >= 2-sample baseline, one
// named ordinary end-to-end task and a bottleneck observed on that task's trace.
export function optimizationGate({ baseline, task, bottleneck, observedStages = [] } = {}) {
  const missing = [];
  if (!baseline || variability(baseline.samplesMs).n < 2) missing.push('reproducible baseline (at least two recorded runs)');
  if (!nonEmpty(task?.id) || !nonEmpty(task?.entry)) missing.push('one ordinary end-to-end task (id + entry point)');
  if (!nonEmpty(bottleneck) || !observedStages.includes(bottleneck)) missing.push(`bottleneck ${bottleneck || '(none)'} observed on the task trace`);
  return { allowed: missing.length === 0, missing };
}

// A speed claim requires a comparable baseline; without one it stays open with the prerequisite.
export function speedClaim({ claim, baseline, candidate }) {
  if (!baseline) return { status: 'open', prerequisite: 'capture a comparable baseline for the same workload', claim };
  const r = compareRuns(baseline, candidate);
  if (r.verdict === 'faster' || r.verdict === 'equal' || r.verdict === 'slower') return { status: 'measured', claim, result: r };
  return { status: 'open', prerequisite: r.reasons.join('; '), claim };
}

// ---------------------------------------------------------------------------
// V5-11:040 claim gates (batch 34): resource usage (peak RSS + CPU time) and repeated work
// (redundant re-reads / re-parses / rebuilds), composed with the elapsed-time gate into one
// comparisonRecord that asserts every gate present and comparable. A missing measurement stays
// open with its named prerequisite, never 0, never an estimate. Resource capture is meant to run
// in the measured side's own process (a process-lifetime maxRSS cannot be split between two sides
// of one process).
// ---------------------------------------------------------------------------
const RESOURCE_METRICS = ['peakRssBytes', 'cpuUserMs', 'cpuSystemMs'];

export function resourceRecord({ peakRssBytes, cpuUserMs, cpuSystemMs, operationRef } = {}) {
  need(nonEmpty(operationRef), 'resource record needs operationRef (the observed operation)');
  const fields = { peakRssBytes, cpuUserMs, cpuSystemMs };
  for (const k of RESOURCE_METRICS) need(Number.isFinite(fields[k]) && fields[k] >= 0, `resource field ${k} must be a measured non-negative number`);
  return { kind: 'resource-usage', peakRssBytes, cpuUserMs, cpuSystemMs, operationRef };
}

export function captureResource(operationRef, { resourceUsage = process.resourceUsage() } = {}) {
  need(resourceUsage && Number.isFinite(resourceUsage.maxRSS) && Number.isFinite(resourceUsage.userCPUTime) && Number.isFinite(resourceUsage.systemCPUTime), 'process.resourceUsage() fields missing');
  // Node reports ru.maxRSS in kilobytes; normalize to bytes (CPU times are microseconds).
  return resourceRecord({ peakRssBytes: resourceUsage.maxRSS * 1024, cpuUserMs: resourceUsage.userCPUTime / 1000, cpuSystemMs: resourceUsage.systemCPUTime / 1000, operationRef });
}

// Resource-usage claim gate: comparable only when both sides measured it.
export function resourceClaim({ claim, baseline, candidate }) {
  if (!baseline || !candidate) return { status: 'open', gate: 'resource-usage', claim, prerequisite: 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides' };
  const unmeasured = RESOURCE_METRICS.filter((k) => !Number.isFinite(baseline[k]) || !Number.isFinite(candidate[k]));
  if (unmeasured.length) return { status: 'open', gate: 'resource-usage', claim, prerequisite: `resource usage not measured on every side: ${unmeasured.join(', ')}` };
  const metrics = RESOURCE_METRICS.map((k) => ({ metric: k, baseline: baseline[k], candidate: candidate[k], deltaPct: baseline[k] > 0 ? Math.round(((candidate[k] - baseline[k]) / baseline[k]) * 1000) / 10 : null, direction: candidate[k] < baseline[k] ? 'lower' : candidate[k] > baseline[k] ? 'higher' : 'equal' }));
  return { status: 'measured', gate: 'resource-usage', claim, metrics, baselineRef: baseline.operationRef, candidateRef: candidate.operationRef };
}

export function repeatedWorkRecord({ counts, operationRef } = {}) {
  need(nonEmpty(operationRef), 'repeated-work record needs operationRef (the observed operation)');
  need(counts && typeof counts === 'object' && !Array.isArray(counts) && Object.keys(counts).length > 0, 'repeated-work counts required (one counter per redundant operation)');
  for (const [k, v] of Object.entries(counts)) need(nonEmpty(k) && Number.isFinite(v) && v >= 0, `repeated-work count ${k} must be a measured non-negative number`);
  return { kind: 'repeated-work', counts: { ...counts }, operationRef };
}

// Repeated-work claim gate: duplicate work is comparable only when both sides counted the same ops.
export function repeatedWorkClaim({ claim, baseline, candidate }) {
  if (!baseline || !candidate) return { status: 'open', gate: 'repeated-work', claim, prerequisite: 'count the repeated work (redundant re-reads / re-parses / rebuilds) on BOTH sides of the comparison' };
  const keys = [...new Set([...Object.keys(baseline.counts), ...Object.keys(candidate.counts)])].sort();
  const uncounted = keys.filter((k) => !(k in baseline.counts) || !(k in candidate.counts));
  if (uncounted.length) return { status: 'open', gate: 'repeated-work', claim, prerequisite: `repeated work not counted on every side: ${uncounted.join(', ')}` };
  const rows = keys.map((k) => ({ op: k, baseline: baseline.counts[k], candidate: candidate.counts[k], delta: candidate.counts[k] - baseline.counts[k] }));
  const totals = { baseline: rows.reduce((s, r) => s + r.baseline, 0), candidate: rows.reduce((s, r) => s + r.candidate, 0) };
  const verdict = totals.candidate < totals.baseline ? 'less-duplicate-work' : totals.candidate > totals.baseline ? 'more-duplicate-work' : 'equal';
  return { status: 'measured', gate: 'repeated-work', claim, rows, totals, verdict, baselineRef: baseline.operationRef, candidateRef: candidate.operationRef };
}

// The comparison output record: elapsed-time, resource-usage and repeated-work gates together,
// every gate asserted present (an open gate carries its named prerequisite) and comparable.
// `complete` is true only when all three gates are measured — a record that hides an open gate
// would present an unmeasured claim as a comparison.
export function comparisonRecord({ time, resource, repeatedWork } = {}) {
  need(time && nonEmpty(time.status), 'comparison record needs the elapsed-time gate result (speedClaim)');
  need(resource && nonEmpty(resource.status), 'comparison record needs the resource-usage gate result (resourceClaim)');
  need(repeatedWork && nonEmpty(repeatedWork.status), 'comparison record needs the repeated-work gate result (repeatedWorkClaim)');
  const gate = (g) => {
    const out = { status: g.status, gate: g.gate ?? null, claim: g.claim ?? null };
    if (g.status === 'measured') {
      out.result = g.result ?? null;
      out.metrics = g.metrics ?? null;
      out.rows = g.rows ?? null;
      out.totals = g.totals ?? null;
      out.verdict = g.verdict ?? g.result?.verdict ?? null;
      out.baselineRef = g.baselineRef ?? null;
      out.candidateRef = g.candidateRef ?? null;
    } else {
      out.prerequisite = g.prerequisite ?? 'unmeasured';
    }
    return out;
  };
  const gates = { elapsedTime: gate(time), resourceUsage: gate(resource), repeatedWork: gate(repeatedWork) };
  return { kind: 'measured-comparison-record', gates, complete: Object.values(gates).every((g) => g.status === 'measured') };
}
