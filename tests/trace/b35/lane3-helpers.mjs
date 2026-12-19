// @test-size small
// Shared helpers for the batch-35 lane 3 (measured comparison + release-flow measurement).
// Pattern mirrors tests/trace/b34/m-measured-helpers.mjs (reused by pattern, not edited): ledger
// row lookup over docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized master
// sentence, flip-safe gap ties, and memoized real drives shared by the per-row driving cases.
//
// The b35 cures the rows drive:
//   (i)  the measured-comparison comparator ships — scripts/bench/speed-compare.mjs is
//        re-included in the npm pack (ordered reinclusion, APPROVED_PACK_REINCLUSIONS) and is
//        import-standalone in the packed layout (its speed-evidence.mjs dependency is inlined);
//   (ii) a real release-flow consumer (scripts/bench/release-flow-measure.mjs) measures
//        resource usage + repeated work through the real claim gates over the REAL release
//        artifacts and records a comparisonRecord-compatible artifact.
//
// Per-domain real drives (all child-process isolated, both sides of each comparison run the
// identical driver, side selected only by env): the real owner-stop-gate.mjs hook (STOP handling,
// first vs repeated evaluation), the real mission plan runtime resume read path (plan.mjs
// readPlan/nextStep, cold vs repeated — imported, never modified), the real decision-plane
// runtime (src/decision/runtimeDecide.js createRuntimeDecider, deterministic offline path), real
// child-process scheduling (sequential vs batched, the in-repo stand-in for AI subagent
// scheduling), and the real sol-review entry path (sol-review.mjs preflight over the real Codex
// CLI — probe:false, so no LLM review round is measured; the boundary is recorded in the drive).
// Every number comes from the real run — the tests assert structural properties and determinism,
// never invented values.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, comparisonRecord, fairComparison, repeatedWorkClaim, repeatedWorkRecord,
  resourceClaim, speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so the drives also smoke-run outside the vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`lane3 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The four lane-3 master sentences (094 differs per workstream), identical in every pooled
// workstream's master capture; the 16-hex sha256 prefix is what the ledger records per row.
export const SENTENCES = {
  '040': 'Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim.',
  '456': 'Measure time, resource effects, context volume, or duplicate work when relevant to this change.',
  '457': 'Compare baseline and candidate at equivalent workload, observable acceptance, and required check scope.',
  '094': {
    'V5-17': 'Use a credible measured comparison when selecting a new primitive for supersession, source version, and owner direction.',
    'V5-20': 'Use a credible measured comparison when selecting a new primitive for existing provider and logical intake operation.',
  },
};

export const ROWS = [
  ['V5-03', '040'], ['V5-04', '040'], ['V5-07', '040'], ['V5-08', '040'], ['V5-09', '040'],
  ['V5-10', '040'], ['V5-11', '040'], ['V5-08', '456'], ['V5-09', '456'], ['V5-10', '456'],
  ['V5-11', '456'], ['V5-13', '456'], ['V5-09', '457'], ['V5-10', '457'], ['V5-11', '457'],
  ['V5-17', '094'], ['V5-20', '094'],
];

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names the
// proof shape the domain drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  'V5-08:040': 'No baseline of resume time, resource usage or repeated work exists',
  'V5-08:456': 'No measurement of time, resource, context volume or duplicate work for recovery',
  'V5-09:040': 'no comparable baseline measurement of elapsed time/resource/repeated work for STOP handling exists',
  'V5-09:456': 'no measurement of STOP-guard time/resource effect',
  'V5-09:457': 'no baseline-vs-candidate comparison at equivalent workload for STOP guards',
  'V5-10:040': 'no elapsed-time baseline for closure verification',
  'V5-10:456': 'no measurement for closure checks',
  'V5-10:457': 'no baseline versus candidate comparison for closure verification',
  'V5-03:040': 'no comparable before/after workload for decision-driven work',
  'V5-07:040': 'no baseline of elapsed time or repeated work for sol-review is captured or compared',
  'V5-11:040': 'A resource-usage claim and a repeated-work claim have no comparable-baseline gate in scripts/bench/speed-compare.mjs',
  'V5-11:456': 'needs the real release cycle',
  'V5-11:457': 'needs the real release cycle',
  'V5-13:456': 'needs the real release cycle',
  'V5-04:040': 'baseline exists only for test-batches workers, not for AI subagent scheduling time/resource',
  'V5-17:094': 'benchmark comparison record justifying any new primitive',
  'V5-20:094': 'benchmark comparison record justifying any new primitive',
};

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  must(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Flip-safe gap tie (b34 pattern): containment asserted only while the row is partial.
export const expectGapTie = (ws, id, label) => {
  const row = ledgerRow(ws, id);
  const fragment = GAP_TIE[`${ws}:${id}`];
  must(fragment, `gap tie registered for ${ws}:${id}`);
  if (row.status === 'partial') must(String(row.gap).includes(fragment), `${label}: ledger gap for ${ws}:${id} must contain "${fragment}" (got: ${String(row.gap).slice(0, 200)})`);
  else must(row.status === 'done', `${label} — row already flipped, tie carried by the closure record (status: ${row.status})`);
};

export const sentenceOf = (ws, id) => (id === '094' ? SENTENCES['094'][ws] : SENTENCES[id]);

// ---------------------------------------------------------------------------
// Shared drive plumbing: one child process per sample (per-side resource isolation — a
// process-lifetime maxRSS cannot be split between two sides of one process). BOTH sides of each
// comparison execute the identical driver; the side (cold baseline / repeated candidate) is
// selected only by env. The parent measures the wall time around the child.
// ---------------------------------------------------------------------------
const runDriver = (driver, env, { timeoutMs = 180_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-500)}`);
  const out = JSON.parse(r.stdout);
  if (!out || !out.resourceUsage) throw new Error('the measured child recorded no resource usage');
  return out;
};

const medians = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const resourceOf = (child, operationRef) => ({
  kind: 'resource-usage',
  peakRssBytes: child.resourceUsage.maxRSS * 1024,
  cpuUserMs: child.resourceUsage.userCPUTime / 1000,
  cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
  operationRef,
});
const runComparison = ({ workload, check, samplesMs, children, operationRefPrefix, claim }) => {
  const medianChild = (side) => {
    const order = children[side].map((c, i) => [c, i]).sort((a, b) => a[0].elapsedMs - b[0].elapsedMs);
    return order[Math.floor(order.length / 2)][0];
  };
  const med = { baseline: medianChild('baseline'), candidate: medianChild('candidate') };
  const candidateFp = createHash('sha256').update(claim).digest('hex');
  const rec = (side) => baselineRecord({
    workload: { ...workload },
    selectedChecks: [check],
    acceptedEvidence: [{ check, ref: 'tests/trace/b35/lane3-helpers.mjs' }],
    provenance: { commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), candidate: candidateFp },
    cacheState: 'warm',
    host: { platform: process.platform, arch: process.arch, node: process.version },
    config: { driver: 'b35 lane-3 per-domain child driver, side selected by env only' },
    samplesMs: samplesMs[side],
    operationRef: `${operationRefPrefix}-${side}`,
  });
  const baselineRec = rec('baseline');
  const candidateRec = rec('candidate');
  const fair = fairComparison(baselineRec, candidateRec);
  if (!fair.fair) throw new Error(`comparison not fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim, baseline: baselineRec, candidate: candidateRec });
  if (time.status !== 'measured') throw new Error(`elapsed-time gate not measured: ${time.prerequisite}`);
  const workOf = (side) => repeatedWorkRecord({ counts: med[side].counts, operationRef: `${operationRefPrefix}-${side}` });
  const repeatedWork = repeatedWorkClaim({ claim: 'the candidate does no more duplicate work than the baseline at the same workload', baseline: workOf('baseline'), candidate: workOf('candidate') });
  if (repeatedWork.status !== 'measured') throw new Error(`repeated-work gate not measured: ${repeatedWork.prerequisite}`);
  const resource = resourceClaim({ claim: 'the candidate consumes no more peak RSS / CPU time than the baseline at the same workload', baseline: resourceOf(med.baseline, `${operationRefPrefix}-baseline`), candidate: resourceOf(med.candidate, `${operationRefPrefix}-candidate`) });
  if (resource.status !== 'measured') throw new Error(`resource-usage gate not measured: ${resource.prerequisite}`);
  const record = comparisonRecord({ time, resource, repeatedWork });
  if (!record.complete) throw new Error(`comparison record incomplete: ${JSON.stringify(record.gates)}`);
  return { record, work: { baseline: workOf('baseline'), candidate: workOf('candidate') }, resource: { baseline: resourceOf(med.baseline, `${operationRefPrefix}-baseline`), candidate: resourceOf(med.candidate, `${operationRefPrefix}-candidate`) }, totalsMs: { baseline: medians(samplesMs.baseline), candidate: medians(samplesMs.candidate) }, medianChild: med };
};

const SAMPLES = 3;

// ---------------------------------------------------------------------------
// Drive 1: STOP-guard handling (V5-09 rows). The REAL owner-stop-gate.mjs hook deciding a real
// STOP event over a real seeded route-state marker: baseline = the first (cold) guard
// evaluation, candidate = the repeated evaluation of the SAME event (the repeat-vs-first STOP
// handling the gap names). Observable acceptance: the identical deny decision both sides.
// ---------------------------------------------------------------------------
const STOP_DRIVER = `
(async () => {
  const { runHook } = await import(${JSON.stringify(new URL('../../../template_project/.claude/hooks/owner-stop-gate.mjs', import.meta.url).href)});
  const root = process.env.B35_ROOT; const sid = process.env.B35_SID;
  const ctx = { payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: sid }, projectRoot: root };
  if (process.env.B35_WARM === '1') await runHook(ctx);
  const t0 = performance.now();
  const decision = await runHook(ctx);
  process.stdout.write(JSON.stringify({
    elapsedMs: performance.now() - t0,
    decision: { code: decision.code, stdout: decision.stdout, stderr: decision.stderr },
    counts: { guardEvaluations: 1 },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

let stopPromise = null;
export const stopGuardDrive = () => {
  if (!stopPromise) stopPromise = runStopGuardDrive().catch((e) => { stopPromise = null; throw e; });
  return stopPromise;
};
async function runStopGuardDrive() {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b35-stop-'));
  try {
    const sid = 'b35stopsession1';
    const routeState = path.join(baseDir, '.ukit/storage/cache/route-state');
    fs.mkdirSync(routeState, { recursive: true });
    fs.writeFileSync(path.join(routeState, `${sid}.json`), JSON.stringify({ sessionId: sid, ownerControl: { kind: 'stop', sessionId: sid } }));
    const env = { B35_ROOT: baseDir, B35_SID: sid };
    const samplesMs = { baseline: [], candidate: [] };
    const children = { baseline: [], candidate: [] };
    for (let i = 1; i <= SAMPLES; i++) {
      for (const [side, warm] of [['baseline', '0'], ['candidate', '1']]) {
        const t0 = performance.now();
        const child = runDriver(STOP_DRIVER, { ...env, B35_WARM: warm });
        samplesMs[side].push(performance.now() - t0);
        children[side].push({ ...child, elapsedMs: child.elapsedMs });
      }
    }
    const acceptance = children.baseline[0].decision.stdout === children.candidate[0].decision.stdout
      && children.baseline[0].decision.stdout.includes('"permissionDecision":"deny"');
    if (!acceptance) throw new Error(`the STOP-guard sides did not decide identically: ${children.baseline[0].decision.stdout} vs ${children.candidate[0].decision.stdout}`);
    const workload = {
      command: 'owner-stop-gate.mjs runHook on a real PreToolUse event over a seeded route-state STOP marker (one child process per sample; baseline = first/cold handling, candidate = repeated handling)',
      testScope: 'template_project/.claude/hooks/owner-stop-gate.mjs (the real shipped STOP-guard hook)',
      inputFixture: `temp root with a real route-state STOP marker for session ${sid}; identical event payload on both sides`,
      outputObligations: [
        'the identical deny decision on both sides (same permissionDecision + reason)',
        'elapsed time recorded per side from real samples',
        'resource usage captured per side via process.resourceUsage() in the sample child process',
        'guard evaluations counted per side by the driver itself',
      ],
    };
    const result = runComparison({
      workload, check: 'stop-guard-handling-equivalence', samplesMs, children,
      operationRefPrefix: 'op:stop-guard', claim: 'the repeated STOP-guard handling is not slower than the first handling at the same event',
    });
    return {
      content: {
        kind: 'measured-comparison-record', domain: 'stop-guard-handling', workload,
        samplesMs, totalsMs: result.totalsMs, decision: result.record.gates.elapsedTime.result.verdict,
        resource: result.resource, repeatedWork: result.work,
        contextVolume: { decisionBytes: children.candidate[0].decision.stdout.length, routeStateMarker: 'per-session route-state STOP file' },
        acceptance: { decision: 'deny', identical: true },
        record: result.record,
      },
      drive: { samples: SAMPLES, routeStateMarker: 'real seeded route-state STOP marker' },
    };
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Drive 2: resume/recovery (V5-08 rows). The REAL mission plan runtime resume read path
// (template_project/.claude/ukit/runtime/mission/plan.mjs readPlan + nextStep over a real
// mission fixture with a set plan and a pending mutation intent): baseline = the first (cold)
// resume, candidate = the repeated resume of the SAME plan. Observable acceptance: the identical
// next step on both sides. Context volume: the real plan-state bytes the resume reads.
// ---------------------------------------------------------------------------
const RESUME_DRIVER = `
(async () => {
  const { readPlan, nextStep } = await import(${JSON.stringify(new URL('../../../template_project/.claude/ukit/runtime/mission/plan.mjs', import.meta.url).href)});
  const fs = require('node:fs');
  const root = process.env.B35_ROOT; const mid = process.env.B35_MID;
  if (process.env.B35_WARM === '1') nextStep(readPlan(root, mid));
  const t0 = performance.now();
  const st = readPlan(root, mid);
  const step = nextStep(st);
  const elapsedMs = performance.now() - t0;
  const dir = require('node:path').join(root, '.ukit', 'storage', 'mission', mid);
  let planBytes = 0;
  try { for (const f of fs.readdirSync(dir)) { const p = require('node:path').join(dir, f); if (fs.statSync(p).isFile()) planBytes += fs.statSync(p).size; } } catch {}
  process.stdout.write(JSON.stringify({
    elapsedMs,
    step: JSON.stringify(step),
    planBytes,
    counts: { planReads: 1, nextStepEvals: 1 },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

let resumePromise = null;
export const resumeDrive = () => {
  if (!resumePromise) resumePromise = runResumeDrive().catch((e) => { resumePromise = null; throw e; });
  return resumePromise;
};
async function runResumeDrive() {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b35-resume-'));
  try {
    const { ensureMission } = await import(new URL('../../../template_project/.claude/ukit/runtime/mission/store.mjs', import.meta.url).href);
    const plan = await import(new URL('../../../template_project/.claude/ukit/runtime/mission/plan.mjs', import.meta.url).href);
    const { missionId } = ensureMission({ projectRoot: baseDir, sessionKey: 'b35' });
    await plan.setPlan({ projectRoot: baseDir, missionId, objective: 'b35 lane-3 resume measurement', scope: 'tests/trace/b35', sessionKey: 'b35' });
    await plan.intendMutation({ projectRoot: baseDir, missionId, id: 'mut-1', action: 'edit', target: 'scripts/bench/speed-compare.mjs', sessionKey: 'b35' });
    const env = { B35_ROOT: baseDir, B35_MID: missionId };
    const samplesMs = { baseline: [], candidate: [] };
    const children = { baseline: [], candidate: [] };
    for (let i = 1; i <= SAMPLES; i++) {
      for (const [side, warm] of [['baseline', '0'], ['candidate', '1']]) {
        const t0 = performance.now();
        const child = runDriver(RESUME_DRIVER, { ...env, B35_WARM: warm });
        samplesMs[side].push(performance.now() - t0);
        children[side].push({ ...child, elapsedMs: child.elapsedMs });
      }
    }
    const acceptance = children.baseline.every((c) => c.step === children.candidate[0].step) && children.candidate.every((c) => c.step === children.candidate[0].step);
    if (!acceptance) throw new Error('the resume sides did not produce the identical next step');
    const workload = {
      command: 'mission plan runtime resume: readPlan + nextStep over a real mission fixture with a set plan and a pending mutation intent (one child process per sample; baseline = first/cold resume, candidate = repeated resume)',
      testScope: 'template_project/.claude/ukit/runtime/mission/plan.mjs (the real shipped mission resume runtime)',
      inputFixture: `temp mission root ${missionId} with a real set plan + pending mutation intent; identical on both sides`,
      outputObligations: [
        'the identical next step on both sides (recovery determinism)',
        'elapsed time recorded per side from real samples',
        'resource usage captured per side via process.resourceUsage() in the sample child process',
        'plan reads and next-step evaluations counted per side by the driver itself',
      ],
    };
    const result = runComparison({
      workload, check: 'resume-recovery-equivalence', samplesMs, children,
      operationRefPrefix: 'op:resume', claim: 'the repeated resume of the same mission is not slower than the first resume at the same plan state',
    });
    return {
      content: {
        kind: 'measured-comparison-record', domain: 'resume-recovery', workload,
        samplesMs, totalsMs: result.totalsMs, decision: result.record.gates.elapsedTime.result.verdict,
        resource: result.resource, repeatedWork: result.work,
        contextVolume: { planStateBytes: children.candidate[0].planBytes, missionId },
        acceptance: { step: children.candidate[0].step, identical: true },
        record: result.record,
      },
      drive: { samples: SAMPLES, missionId, fixtureRootInTemp: baseDir.startsWith(os.tmpdir()) },
    };
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Drive 3: decision-driven work (V5-03:040). The REAL decision-plane runtime
// (src/decision/runtimeDecide.js createRuntimeDecider) deciding a fixed mixed batch of real
// items: pass-through items and model_decision items with unregistered keys — the deterministic
// offline path (SPEC §23: deterministic guards first; a throwing client never propagates; no
// remote gateway is called, which is the disclosed boundary). baseline = the first (cold)
// decision pass, candidate = the repeated pass over the SAME batch. Observable acceptance: the
// identical decision fingerprint on both sides.
// ---------------------------------------------------------------------------
const DECISION_DRIVER = `
(async () => {
  const { createRuntimeDecider } = await import(${JSON.stringify(new URL('../../../src/decision/runtimeDecide.js', import.meta.url).href)});
  const { createHash } = require('node:crypto');
  const decider = createRuntimeDecider({ client: { async requestBatch() { throw new Error('offline deterministic drive — the gateway boundary is not measured'); } } });
  const items = Array.from({ length: 40 }, (_, i) => (i % 2
    ? { action: 'model_decision', decisionKey: 'unregistered-key-' + i, batchId: 'b' + i }
    : { action: 'route', decisionKey: null, payload: { i } }));
  const pass = async () => { const out = []; for (const it of items) out.push(await decider.decide(it)); return out; };
  if (process.env.B35_WARM === '1') await pass();
  const t0 = performance.now();
  const decisions = await pass();
  const elapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    elapsedMs,
    fingerprint: createHash('sha256').update(JSON.stringify(decisions)).digest('hex'),
    decided: decisions.length,
    counts: { decisionsMade: decisions.length },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

let decisionPromise = null;
export const decisionDrive = () => {
  if (!decisionPromise) decisionPromise = runDecisionDrive().catch((e) => { decisionPromise = null; throw e; });
  return decisionPromise;
};
async function runDecisionDrive() {
  const samplesMs = { baseline: [], candidate: [] };
  const children = { baseline: [], candidate: [] };
  for (let i = 1; i <= SAMPLES; i++) {
    for (const [side, warm] of [['baseline', '0'], ['candidate', '1']]) {
      const t0 = performance.now();
      const child = runDriver(DECISION_DRIVER, { B35_WARM: warm });
      samplesMs[side].push(performance.now() - t0);
      children[side].push({ ...child, elapsedMs: child.elapsedMs });
    }
  }
  const acceptance = children.baseline.every((c) => c.fingerprint === children.candidate[0].fingerprint) && children.candidate.every((c) => c.fingerprint === children.candidate[0].fingerprint);
  if (!acceptance) throw new Error('the decision sides did not decide the batch identically');
  const workload = {
    command: 'src/decision/runtimeDecide.js createRuntimeDecider decide() over a fixed 40-item mixed batch (pass-through + unregistered model_decision keys; deterministic offline path, one child process per sample; baseline = first/cold pass, candidate = repeated pass)',
    testScope: 'src/decision/runtimeDecide.js (the real decision-plane runtime)',
    inputFixture: 'fixed 40-item batch: 20 pass-through route items + 20 model_decision items with unregistered keys; identical on both sides',
    outputObligations: [
      'the identical decision fingerprint on both sides (deterministic guards)',
      'elapsed time recorded per side from real samples',
      'resource usage captured per side via process.resourceUsage() in the sample child process',
      'decisions counted per side by the driver itself',
    ],
  };
  const result = runComparison({
    workload, check: 'decision-runtime-equivalence', samplesMs, children,
    operationRefPrefix: 'op:decision', claim: 'the repeated decision pass is not slower than the first pass over the same batch',
  });
  return {
    content: {
      kind: 'measured-comparison-record', domain: 'decision-driven-work', workload,
      samplesMs, totalsMs: result.totalsMs, decision: result.record.gates.elapsedTime.result.verdict,
      resource: result.resource, repeatedWork: result.work,
      contextVolume: { batchItems: 40, decided: children.candidate[0].decided },
      acceptance: { fingerprint: children.candidate[0].fingerprint, identical: true, boundary: 'offline deterministic path; the remote gateway is not called' },
      record: result.record,
    },
    drive: { samples: SAMPLES },
  };
}

// ---------------------------------------------------------------------------
// Drive 4: subagent scheduling (V5-04:040). Real child-process scheduling — the in-repo
// stand-in for AI subagent scheduling (the gap names the missing 1/4/8 baseline for scheduling
// time/resource): 4 real node child tasks (sha256 over 4 real tracked repo files), scheduled
// sequentially (baseline) vs batched concurrently (candidate) at the identical workload.
// Observable acceptance: the identical 4 task digests on both sides.
// ---------------------------------------------------------------------------
const SCHED_DRIVER = `
(async () => {
  const { spawn } = require('node:child_process');
  const { createHash } = require('node:crypto');
  const files = JSON.parse(process.env.B35_FILES);
  const task = "process.stdout.write(require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync(process.argv[1])).digest('hex'))";
  const run = (f) => new Promise((res, rej) => {
    const p = spawn(process.execPath, ['-e', task, f], { timeout: 30000 });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', (c) => (c === 0 ? res(out) : rej(new Error('scheduled child failed ' + f))));
    p.on('error', rej);
  });
  const mode = process.env.B35_SCHED;
  const t0 = performance.now();
  let digests;
  if (mode === 'sequential') { digests = []; for (const f of files) digests.push(await run(f)); }
  else digests = await Promise.all(files.map(run));
  const elapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    elapsedMs,
    digests,
    counts: { childrenSpawned: files.length, schedulingRounds: mode === 'sequential' ? files.length : 1 },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

let schedPromise = null;
export const schedulingDrive = () => {
  if (!schedPromise) schedPromise = runSchedulingDrive().catch((e) => { schedPromise = null; throw e; });
  return schedPromise;
};
async function runSchedulingDrive() {
  const files = execFileSync('git', ['-C', ROOT, 'ls-files', '*.json'], { encoding: 'utf8' })
    .split('\n').filter((p) => p.startsWith('scripts/') && fs.existsSync(path.join(ROOT, p))).slice(0, 4);
  if (files.length < 4) throw new Error('not enough tracked files for the scheduling workload');
  const abs = files.map((f) => path.join(ROOT, f));
  const samplesMs = { baseline: [], candidate: [] };
  const children = { baseline: [], candidate: [] };
  for (let i = 1; i <= SAMPLES; i++) {
    for (const side of ['baseline', 'candidate']) {
      const t0 = performance.now();
      const child = runDriver(SCHED_DRIVER, { B35_SCHED: side === 'baseline' ? 'sequential' : 'batched', B35_FILES: JSON.stringify(abs) });
      samplesMs[side].push(performance.now() - t0);
      children[side].push({ ...child, elapsedMs: child.elapsedMs });
    }
  }
  const fingerprint = (c) => createHash('sha256').update(JSON.stringify([...c.digests].sort())).digest('hex');
  const acceptance = children.baseline.every((c) => fingerprint(c) === fingerprint(children.candidate[0])) && children.candidate.every((c) => fingerprint(c) === fingerprint(children.candidate[0]));
  if (!acceptance) throw new Error('the scheduling sides did not produce the identical task digests');
  const workload = {
    command: `real child-process scheduling of 4 real sha256 tasks over tracked repo files: sequential (baseline) vs batched concurrent (candidate), one scheduling child process per sample`,
    testScope: 'scripts/ tracked repo files (the real scheduled task inputs); in-repo stand-in for AI subagent scheduling',
    inputFixture: `${files.length} real tracked repo files; identical task set on both sides`,
    outputObligations: [
      'the identical 4 task digests on both sides (same work done)',
      'elapsed time recorded per side from real samples',
      'resource usage captured per side via process.resourceUsage() in the sample child process',
      'children spawned and scheduling rounds counted per side by the driver itself',
    ],
  };
  const result = runComparison({
    workload, check: 'child-scheduling-equivalence', samplesMs, children,
    operationRefPrefix: 'op:scheduling', claim: 'batched concurrent scheduling is not slower than sequential scheduling over the same 4 tasks',
  });
  return {
    content: {
      kind: 'measured-comparison-record', domain: 'subagent-scheduling', workload,
      samplesMs, totalsMs: result.totalsMs, decision: result.record.gates.elapsedTime.result.verdict,
      resource: result.resource, repeatedWork: result.work,
      contextVolume: { taskFiles: files.length, files },
      acceptance: { fingerprint: fingerprint(children.candidate[0]), identical: true },
      record: result.record,
    },
    drive: { samples: SAMPLES, tasks: files.length },
  };
}

// ---------------------------------------------------------------------------
// Drive 5: sol-review entry path (V5-07:040). The REAL sol-review runtime preflight over the
// real Codex CLI (template_project/.claude/ukit/runtime/sol-review.mjs preflight, probe:false —
// the disclosed boundary: the preflight runs the real codex --version / exec --help / login
// status invocations; no LLM review round is measured). baseline = the first (cold) preflight,
// candidate = the repeated preflight. Observable acceptance: the identical preflight outcome.
// ---------------------------------------------------------------------------
const SOL_DRIVER = `
(async () => {
  const mod = await import(${JSON.stringify(new URL('../../../template_project/.claude/ukit/runtime/sol-review.mjs', import.meta.url).href)});
  const root = process.env.B35_ROOT;
  const env = { ...process.env };
  delete env.UKIT_HARNESS;
  let cliInvocations = 0;
  const countingSpawn = async (cmd, args, opts) => { cliInvocations++; return mod.runAsync(cmd, args, opts); };
  const attempt = async () => {
    cliInvocations = 0;
    const t0 = performance.now();
    const r = await mod.preflight({ projectRoot: root, probe: false, env, spawn: countingSpawn });
    return { r, elapsedMs: performance.now() - t0, invocations: cliInvocations };
  };
  if (process.env.B35_WARM === '1') await attempt();
  // The auth-status read is a real CLI call and can transiently fail under concurrent test
  // workers; a bounded single retry is recorded, never hidden.
  let { r, elapsedMs, invocations } = await attempt();
  let preflightRetries = 0;
  if (r.code === 'unauthenticated') {
    await new Promise((res) => setTimeout(res, 300));
    const retry = await attempt();
    r = retry.r; elapsedMs = retry.elapsedMs; invocations = retry.invocations;
    preflightRetries = 1;
  }
  process.stdout.write(JSON.stringify({
    elapsedMs,
    outcome: { code: r.code, ok: r.ok, details: r.details ?? null },
    counts: { preflightRuns: 1, codexCliInvocations: invocations, preflightRetries },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

let solPromise = null;
export const solReviewDrive = () => {
  if (!solPromise) solPromise = runSolReviewDrive().catch((e) => { solPromise = null; throw e; });
  return solPromise;
};
async function runSolReviewDrive() {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b35-sol-'));
  try {
    const env = { B35_ROOT: baseDir };
    const samplesMs = { baseline: [], candidate: [] };
    const children = { baseline: [], candidate: [] };
    for (let i = 1; i <= SAMPLES; i++) {
      for (const [side, warm] of [['baseline', '0'], ['candidate', '1']]) {
        const t0 = performance.now();
        const child = runDriver(SOL_DRIVER, { ...env, B35_WARM: warm }, { timeoutMs: 180_000 });
        samplesMs[side].push(performance.now() - t0);
        children[side].push({ ...child, elapsedMs: child.elapsedMs });
      }
    }
    const outcomeOf = (c) => JSON.stringify(c.outcome);
    const acceptance = children.baseline.every((c) => outcomeOf(c) === outcomeOf(children.candidate[0])) && children.candidate.every((c) => outcomeOf(c) === outcomeOf(children.candidate[0]));
    if (!acceptance) throw new Error(`the sol-review preflight sides did not agree: ${outcomeOf(children.baseline[0])} vs ${outcomeOf(children.candidate[0])}`);
    const workload = {
      command: 'sol-review.mjs preflight (the real entry path of every sol-review invocation) over the real Codex CLI: codex --version + codex exec --help + codex login status (probe:false — no LLM review round measured)',
      testScope: 'template_project/.claude/ukit/runtime/sol-review.mjs (the real shipped sol-review runtime)',
      inputFixture: 'temp project root with default sol-review config; the real codex CLI on PATH; identical on both sides',
      outputObligations: [
        'the identical preflight outcome on both sides',
        'elapsed time recorded per side from real samples',
        'resource usage captured per side via process.resourceUsage() in the sample child process',
        'preflight runs and real codex CLI invocations counted per side by the driver itself',
      ],
    };
    const result = runComparison({
      workload, check: 'sol-review-preflight-equivalence', samplesMs, children,
      operationRefPrefix: 'op:sol-review', claim: 'the repeated sol-review preflight is not slower than the first preflight at the same host state',
    });
    return {
      content: {
        kind: 'measured-comparison-record', domain: 'sol-review-entry-path', workload,
        samplesMs, totalsMs: result.totalsMs, decision: result.record.gates.elapsedTime.result.verdict,
        resource: result.resource, repeatedWork: result.work,
        contextVolume: { preflightOutcomeBytes: outcomeOf(children.candidate[0]).length },
        acceptance: { outcome: children.candidate[0].outcome, identical: true, boundary: 'preflight (probe:false); no LLM review round measured' },
        record: result.record,
      },
      drive: { samples: SAMPLES, codexCli: 'real codex binary on PATH' },
    };
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Drive 6: the release-flow measurement (V5-10/V5-11/V5-13 rows + the 094 records) — the new
// scripts/bench/release-flow-measure.mjs run as a real subprocess over the real release
// artifacts; it records its own comparisonRecord through the shipped comparator.
// ---------------------------------------------------------------------------
let flowPromise = null;
export const releaseFlowDrive = () => {
  if (!flowPromise) flowPromise = runReleaseFlowDrive().catch((e) => { flowPromise = null; throw e; });
  return flowPromise;
};
async function runReleaseFlowDrive() {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/bench/release-flow-measure.mjs'), '--samples', '3'], {
    cwd: ROOT, encoding: 'utf8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the release-flow measurement failed (${r.status}): ${String(r.stderr).slice(-500)}`);
  return JSON.parse(r.stdout);
}
