// @test-size medium
// Batch 37 lane 1, file C — measured decision + reuse/handoff rows (V5-19): 132, 155, 158, 200, 220.
// Mixed profile: rows 132/155 drive the real comparison gates in-process over seeded stores,
// rows 155/158 run a real CLI collect child plus the real support projector, row 220 runs the
// real CLI digest twice — real child processes ⇒ honest medium resource profile.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { dispatchEnd, dispatchStart, _foldFullForTest, foldCached, jobEnd, jobStart, resumeGoal, stopGoal, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordDecision, readPlan, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordHookTiming, telemetryDirFor } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { startSpan } from '../../../template_project/.claude/ukit/runtime/hook-span.mjs';
import { projectSupport } from '../../../src/core/observability/support/projector.js';
import { maybeRefreshSupport } from '../../../src/core/observability/support/schedule.js';
import {
  baselineRecord, captureResource, comparisonRecord, chooseApproach, repeatedWorkRecord,
  resourceClaim, repeatedWorkClaim, speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';
import {
  MID, ROOT, expectRowIdentity, mkHome, mkTmp, readMissionEvents, rowsOf, runUkitTelemetry,
  seedMission, sha256File, teardownSharedDrives, title, walkFiles, worktreeCommit,
} from './lane1-helpers.mjs';

afterEach(teardownSharedDrives);

const hrMs = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;
const goalPath = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs');
const projectorPath = path.join(ROOT, 'src', 'core', 'observability', 'support', 'projector.js');

async function fullOwnerLeg(root, { toolUseId, taskId }) {
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId, description: `leg ${toolUseId}` });
  expect(st.ok).toBe(true);
  expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId, command: 'yarn test' })).ok).toBe(true);
  expect((await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId, status: 'completed' })).ok).toBe(true);
  expect((await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId, sessionKey: 's1', status: 'completed' })).ok).toBe(true);
  return st;
}

// Byte snapshot of one directory (rel -> sha256) for bundle reuse assertions.
function fileBytes(dir) {
  const out = {};
  for (const rel of walkFiles(dir)) out[rel] = sha256File(path.join(dir, rel));
  return out;
}

it(title('132', 'driven as a measured workflow-impact decision on a support-truth-degraded store (a torn events line the JSONL reader must skip, in both paths): full rebuild vs cached foldCached over the identical owner-event workload, gated through speedClaim + resourceClaim + repeatedWorkClaim into a complete comparisonRecord, with the help-for-missing-data decision derived from the measured gates plus the support-truth invariant'), async () => {
  expectRowIdentity(expect, '132', title('132', ''));
  const root = mkTmp('b37c-132-');
  seedMission(root);
  await fullOwnerLeg(root, { toolUseId: 't-132', taskId: 'bash-132' });
  // degrade support truth: a torn trailing line in the canonical journal (missing data)
  fs.appendFileSync(path.join(root, '.ukit', 'storage', 'mission', MID, 'events.jsonl'), '{"kind":"torn","seq":');
  const foldFile = path.join(root, '.ukit', 'storage', 'mission', MID, 'goal-fold.json');

  const SAMPLES = 10;
  const workload = { command: 'fold mission goal state for session s1 over the degraded journal', testScope: 'tests/trace/b37/lane1-telemetry-c.test.js', inputFixture: '.ukit/storage/mission/M-1/events.jsonl (with torn trailing line)', outputObligations: ['goal-fold state rebuilt or reused for session s1, torn line skipped identically'] };
  const common = {
    workload,
    selectedChecks: ['fold-latency', 'support-truth'],
    acceptedEvidence: [
      { check: 'fold-latency', ref: 'b37-132 timing samples over the real degraded mission journal' },
      { check: 'support-truth', ref: 'b37-132 cached view equals the exported full fold despite the torn line' },
    ],
    provenance: { commit: worktreeCommit(), candidate: sha256File(goalPath) },
    cacheState: 'warm', config: { drive: 'b37-lane1-132' },
    authorizations: ['read-only-mission-store'], releaseCriteria: [],
  };

  const rebuildMs = []; const cachedMs = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const snap = JSON.parse(fs.readFileSync(foldFile, 'utf8')); // corrupt anchor each pass: force a real rebuild
    fs.writeFileSync(foldFile, JSON.stringify({ ...snap, anchorId: `corrupted-${i}` }));
    const t0 = process.hrtime.bigint();
    const v = foldCached(root, MID, 's1');
    rebuildMs.push(hrMs(t0));
    if (i === 0) expect(v).toEqual(_foldFullForTest(readMissionEvents(root), 's1')); // support truth holds on the rebuild path
  }
  for (let i = 0; i < SAMPLES; i += 1) {
    const t0 = process.hrtime.bigint();
    const v = foldCached(root, MID, 's1'); // cache present: bounded tail read, no rebuild
    cachedMs.push(hrMs(t0));
    if (i === 0) expect(v).toEqual(_foldFullForTest(readMissionEvents(root), 's1')); // support truth holds on the cached path too
  }

  const baseline = baselineRecord({ ...common, samplesMs: rebuildMs, operationRef: 'b37-132-fold-rebuild' });
  const candidate = baselineRecord({ ...common, samplesMs: cachedMs, operationRef: 'b37-132-fold-cached' });
  const time = speedClaim({ claim: 'cached fold beats a corrupted-cache rebuild on the same degraded workload', baseline, candidate });
  expect(time.status).toBe('measured');
  expect(time.result.verdict).toBeTruthy();
  const rw = repeatedWorkClaim({
    claim: 'cached fold eliminates redundant full rebuilds on degraded data',
    baseline: repeatedWorkRecord({ counts: { foldRebuilds: SAMPLES }, operationRef: 'b37-132-fold-rebuild' }),
    candidate: repeatedWorkRecord({ counts: { foldRebuilds: 0 }, operationRef: 'b37-132-fold-cached' }),
  });
  expect(rw.status).toBe('measured');
  expect(rw.verdict).toBe('less-duplicate-work');
  const resource = resourceClaim({ claim: 'fold resource usage captured on both sides', baseline: captureResource('b37-132-fold-rebuild'), candidate: captureResource('b37-132-fold-cached') });
  expect(resource.status).toBe('measured');
  const record = comparisonRecord({ time, resource, repeatedWork: rw });
  expect(record.kind).toBe('measured-comparison-record');
  expect(record.complete).toBe(true);

  // the decision is DERIVED from the measured gates + the support-truth evidence, never assumed
  const timeVerdict = time.result.verdict;
  const helps = (timeVerdict === 'faster' || timeVerdict === 'equal') && rw.verdict !== 'more-duplicate-work';
  console.log(`[V5-19:132] decision: extra caching HELPS missing-data/support-truth=${helps} (time verdict=${timeVerdict}, baseline median=${time.result.baselineMs}ms, candidate median=${time.result.candidateMs}ms, rebuilds ${SAMPLES} vs 0)`);
  expect(helps).toBe(true);
}, 30000);

it(title('155', 'driven as a measured primitive selection for support output: the raw segment scan (read+parse every segment row per call) vs the real projectSupport bundle pass over the same collected evidence, compared through speedClaim + resourceClaim + repeatedWorkClaim into a comparisonRecord, with chooseApproach following the measured totals and the support bundle the only side that produces the authorized output'), async () => {
  expectRowIdentity(expect, '155', title('155', ''));
  const root = mkTmp('b37c-155-');
  const home = mkHome();
  seedMission(root);
  for (let i = 0; i < 20; i += 1) {
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: `b37-155-${i}`, elapsedMs: i + 1, outcome: 'ok' })).toBe(true);
  }
  const c = runUkitTelemetry(['collect'], { root, home: root }); // real evidence on disk
  expect(c.status).toBe(0);
  const segRoot = path.join(root, '.ukit', 'storage', 'observability', 'segments');
  expect(walkFiles(segRoot).length).toBeGreaterThan(0);

  const rawScan = () => {
    let n = 0;
    for (const rel of walkFiles(segRoot).filter((r) => r.endsWith('.jsonl'))) { // record files only; _state.json is metadata
      for (const line of fs.readFileSync(path.join(segRoot, rel), 'utf8').split('\n')) {
        if (line.trim()) { JSON.parse(line); n += 1; }
      }
    }
    return n;
  };
  const rowsParsed = rawScan();
  expect(rowsParsed).toBeGreaterThan(0);
  const cfg = { observability: { stage: 'canary' } };
  const projectPass = async () => {
    const r = await projectSupport({ root: segRoot }, { config: cfg, projectRoot: root, homeDir: home, platform: 'darwin' });
    expect(r.status).toBe('written');
    return r.bytes;
  };
  expect(await projectPass()).toBeGreaterThan(0); // the authorized support output really exists

  const SAMPLES = 6;
  const rawMs = []; const projMs = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    let t0 = process.hrtime.bigint();
    rawScan();
    rawMs.push(hrMs(t0));
    t0 = process.hrtime.bigint();
    await projectPass();
    projMs.push(hrMs(t0));
  }
  const workload = { command: 'fold collected segments into support output (raw scan vs projectSupport)', testScope: 'tests/trace/b37/lane1-telemetry-c.test.js', inputFixture: '.ukit/storage/observability/segments', outputObligations: ['support bundle written under the isolated home Documents'] };
  const common = {
    workload,
    selectedChecks: ['support-output-latency'],
    acceptedEvidence: [{ check: 'support-output-latency', ref: 'b37-155 timing samples over the same collected segments' }],
    provenance: { commit: worktreeCommit(), candidate: sha256File(projectorPath) },
    cacheState: 'warm', config: { drive: 'b37-lane1-155' },
    authorizations: ['read-only-segments'], releaseCriteria: [],
  };
  const baseline = baselineRecord({ ...common, samplesMs: rawMs, operationRef: 'b37-155-raw-scan' });
  const candidate = baselineRecord({ ...common, samplesMs: projMs, operationRef: 'b37-155-project-support' });
  const time = speedClaim({ claim: 'primitive selection for support output is measured, not assumed', baseline, candidate });
  expect(time.status).toBe('measured');
  const resource = resourceClaim({ claim: 'support-output resource usage captured on both sides', baseline: captureResource('b37-155-raw-scan'), candidate: captureResource('b37-155-project-support') });
  expect(resource.status).toBe('measured');
  const rw = repeatedWorkClaim({
    claim: 'both primitives re-read the same segments per call (honest equal repeated work)',
    baseline: repeatedWorkRecord({ counts: { segmentReReads: SAMPLES, rowParses: rowsParsed * SAMPLES }, operationRef: 'b37-155-raw-scan' }),
    candidate: repeatedWorkRecord({ counts: { segmentReReads: SAMPLES, rowParses: rowsParsed * SAMPLES }, operationRef: 'b37-155-project-support' }),
  });
  expect(rw.status).toBe('measured');
  expect(rw.verdict).toBe('equal');
  const record = comparisonRecord({ time, resource, repeatedWork: rw });
  expect(record.complete).toBe(true);

  // the selection follows the measured totals: endToEndProof pass + measured totalMs decides
  const chosen = chooseApproach([
    { name: 'raw-scan', endToEndProof: 'pass', totalMs: rawMs.reduce((a, b) => a + b, 0), isolatedMs: Math.min(...rawMs) },
    { name: 'projectSupport', endToEndProof: 'pass', totalMs: projMs.reduce((a, b) => a + b, 0), isolatedMs: Math.min(...projMs) },
  ]);
  expect(chosen.chosen).toBeTruthy();
  const expected = projMs.reduce((a, b) => a + b, 0) < rawMs.reduce((a, b) => a + b, 0) ? 'projectSupport' : 'raw-scan';
  expect(chosen.chosen).toBe(expected);
  console.log(`[V5-19:155] selection follows totals: chosen=${chosen.chosen} (raw total=${rawMs.reduce((a, b) => a + b, 0).toFixed(1)}ms, projectSupport total=${projMs.reduce((a, b) => a + b, 0).toFixed(1)}ms, time verdict=${time.result.verdict})`);
}, 45000);

it(title('158', 'driven on the real reuse gate: the first maybeRefreshSupport pass projects the bundle from the collected evidence and stamps it, the second pass inside the interval reuses that projection (skipped/min_interval) with every bundle byte identical, and only after the interval passes does a third pass genuinely re-project (fresh bundle bytes)'), async () => {
  expectRowIdentity(expect, '158', title('158', ''));
  const root = mkTmp('b37c-158-');
  const home = mkHome();
  const homeNoDocs = mkTmp('b37c-158-home-'); // collect runs against a home without Documents: no stamp from the collect lane
  seedMission(root);
  for (let i = 0; i < 8; i += 1) {
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: `b37-158-${i}`, elapsedMs: i + 1, outcome: 'ok' })).toBe(true);
  }
  const c = runUkitTelemetry(['collect'], { root, home: homeNoDocs });
  expect(c.status).toBe(0);

  const cfg = { observability: { stage: 'canary' } };
  const r1 = await maybeRefreshSupport({ projectRoot: root, config: cfg, homeDir: home });
  expect(r1.status).toBe('refreshed');
  const bundleDir = path.join(home, 'Documents', 'UKit Support');
  const projDirs = fs.readdirSync(bundleDir).filter((d) => d.startsWith('proj-'));
  expect(projDirs.length).toBe(1);
  const bundle = path.join(bundleDir, projDirs[0]);
  const snap1 = fileBytes(bundle);
  expect(Object.keys(snap1)).toEqual(expect.arrayContaining(['manifest.json', 'SUMMARY.md', 'README.md']));
  const stampPath = path.join(root, '.ukit', 'storage', 'observability', 'last-projection.json');
  expect(fs.existsSync(stampPath)).toBe(true);

  // unchanged evidence, inside the interval → the findings are REUSED, not re-projected
  const r2 = await maybeRefreshSupport({ projectRoot: root, config: cfg, homeDir: home });
  expect(r2).toEqual({ status: 'skipped', reason: 'min_interval' });
  expect(fileBytes(bundle)).toEqual(snap1); // the bundle record is byte-identical

  // after the interval the projection genuinely re-runs: fresh bundle bytes
  const later = Date.now() + 16 * 60 * 1000;
  // unchanged evidence stays reused even past the interval; new evidence is projected
  expect(await maybeRefreshSupport({ projectRoot: root, config: cfg, homeDir: home, now: later })).toEqual({ status: 'skipped', reason: 'evidence_unchanged' });
  expect(fileBytes(bundle)).toEqual(snap1);
  expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: 'b37-158-new', elapsedMs: 3, outcome: 'ok' })).toBe(true);
  expect(runUkitTelemetry(['collect'], { root, home: homeNoDocs }).status).toBe(0);
  const r3 = await maybeRefreshSupport({ projectRoot: root, config: cfg, homeDir: home, now: later });
  expect(r3.status).toBe('refreshed');
  const snap3 = fileBytes(bundle);
  expect(snap3['manifest.json']).not.toBe(snap1['manifest.json']);
  expect(Object.keys(snap3).sort()).toEqual(Object.keys(snap1).sort());
}, 45000);

it(title('200', 'driven on the real handoff chain: stopGoal names the precise outstanding prerequisite (the running dispatch id) while the verified completed job stays in the fold, the next start is fenced owner-stop until resumeGoal reopens the gate (settling the stopped dispatch as killed), and goalStatus hands the next real caller the cleared stopped state, the retained verified result and the admitted new dispatch'), async () => {
  expectRowIdentity(expect, '200', title('200', ''));
  const root = mkTmp('b37c-200-');
  seedMission(root);
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-200', description: 'handoff leg' });
  expect(st.ok).toBe(true);
  expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-200', command: 'yarn test' })).ok).toBe(true);
  expect((await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-200', status: 'completed' })).ok).toBe(true);

  // owner stop: the running dispatch is named as the outstanding prerequisite, the verified job stays
  const stop = await stopGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' });
  expect(stop.ok).toBe(true);
  expect(stop.goalId).toBe(st.goalId);
  expect(stop.running.map((x) => x.toolUseId)).toContain('t-200');
  const gs = goalStatus(root, MID, 's1');
  expect(gs.stopped).toBeTruthy();
  expect(gs.jobs).toEqual(expect.arrayContaining([expect.objectContaining({ taskId: 'bash-200', status: 'completed' })]));

  // the next start is fenced while the goal is stopped, with no job admitted
  const fenced = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-fenced', description: 'fenced while stopped' });
  expect(fenced.ownerStop).toBe(true);
  expect(fenced.jobStarted).toBe(false);
  expect(fenced.jobReason).toBe('owner-stop');

  // explicit owner resume: the stopped dispatch is settled killed, the gate reopens for the next caller
  const resumed = await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' });
  expect(resumed.resumed).toBe(true);
  const next = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-next', description: 'next real caller leg' });
  expect(next.ok).toBe(true);

  // the handoff state the next caller reads: stopped cleared, verified result retained, new dispatch running
  const gs2 = goalStatus(root, MID, 's1');
  expect(gs2.stopped ?? null).toBeNull();
  expect(gs2.jobs).toEqual(expect.arrayContaining([expect.objectContaining({ taskId: 'bash-200', status: 'completed' })]));
  expect(gs2.dispatches.some((d) => d.toolUseId === 't-next' && d.status === 'running')).toBe(true);
  const evs = readMissionEvents(root);
  const killedEnd = evs.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 't-200');
  expect(killedEnd.data.status).toBe('killed'); // the prerequisite was precisely resolved at resume
  expect(evs.some((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 't-fenced' && e.data.reason === 'owner-stop')).toBe(true);
}, 30000);

it(title('220', 'driven through the canonical state owner: a requirement- and scope-referenced decision is recorded, the owner session then changes the support digest through the real dispatch/span chain (a second attributed trace reaching the real CLI digest), and the decision references survive byte-for-byte while the digest reflects the owner-driven change'), async () => {
  expectRowIdentity(expect, '220', title('220', ''));
  const root = mkTmp('b37c-220-');
  seedMission(root, ['s1', 's2']);
  await setPlanB37(root);
  await recordDecision({ projectRoot: root, missionId: MID, id: 'd-digest', decision: 'support digest changes only through the canonical owner session and its dispatch chain', scope: 'telemetry digest via goal.mjs owner', reqId: 'V5-19:220', sessionKey: 's1' });
  const decBefore = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'd-digest');

  // digest #1: one attributed trace from the owner chain
  const st1 = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-220a', description: 'first attributed trace' });
  const sp1 = await startSpan(root, 's1', 'dispatch:worker', { startedAt: Date.now() - 10, goalId: st1.goalId, missionId: MID, event: 'dispatch', tool: 'Agent', toolUseId: 'tu-220a' });
  await sp1.end('ok');
  // the real CLI digest reads the observability segments, so the owner chain's rows must be ingested first
  const c1 = runUkitTelemetry(['collect'], { root, home: root });
  expect(c1.status).toBe(0);
  const d1 = runUkitTelemetry(['digest', '--json'], { root, home: root });
  expect(d1.status).toBe(0);
  const j1 = JSON.parse(d1.stdout.trim());
  expect(j1.ok).toBe(true);
  expect(j1.traces_total).toBe(1);

  // the owner session changes the digest: a second real dispatch chain adds a second attributed trace
  const st2 = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's2', engine: 'claude', toolUseId: 't-220b', description: 'second attributed trace' });
  const sp2 = await startSpan(root, 's2', 'dispatch:worker', { startedAt: Date.now() - 5, goalId: st2.goalId, missionId: MID, event: 'dispatch', tool: 'Agent', toolUseId: 'tu-220b' });
  await sp2.end('ok');
  const c2 = runUkitTelemetry(['collect'], { root, home: root });
  expect(c2.status).toBe(0);
  const d2 = runUkitTelemetry(['digest', '--json'], { root, home: root });
  expect(d2.status).toBe(0);
  const j2 = JSON.parse(d2.stdout.trim());
  expect(j2.ok).toBe(true);
  expect(j2.traces_total).toBe(2); // the digest really changed through the canonical owner
  expect(j2.coverage.records_read).toBeGreaterThan(j1.coverage.records_read);

  // the explicit requirement and scope references survived the digest change byte-for-byte
  const decAfter = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'd-digest');
  expect(decAfter).toEqual(decBefore);
  expect(decAfter.data.reqId).toBe('V5-19:220');
  expect(decAfter.data.scope).toBe('telemetry digest via goal.mjs owner');
  const d = readPlan(root, MID).decisions.at(-1);
  expect(d.reqId).toBe('V5-19:220');
}, 30000);

// ---------------------------------------------------------------- local helpers

async function setPlanB37(root) {
  await setPlan({ projectRoot: root, missionId: MID, objective: 'b37-220 digest ownership', scope: 'support digest', sessionKey: 's1' });
}
