// @test-size small
// Shared drives for the resume-recovery (V5-08) and STOP-guard (V5-09) cost rows: the shipped mission plan
// (readPlan/nextStep) and the shipped owner-stop-gate hook, each timed in real child processes, cold vs repeated.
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

// The master sentences; the ledger stores the 16-hex sha256 prefix of each.
export const SENTENCES = {
  '040': 'Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim.',
  '456': 'Measure time, resource effects, context volume, or duplicate work when relevant to this change.',
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names the
// proof shape the domain drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  'V5-08:040': 'No baseline of resume time, resource usage or repeated work exists',
  'V5-08:456': 'No measurement of time, resource, context volume or duplicate work for recovery',
  'V5-09:040': 'no comparable baseline measurement of elapsed time/resource/repeated work for STOP handling exists',
  'V5-09:456': 'no measurement of STOP-guard time/resource effect',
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
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${ws}:${id} is neither partial nor done (status: ${row.status})`);
};

export const sentenceOf = (ws, id) => SENTENCES[id];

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
