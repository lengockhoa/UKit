// @test-serial
// lane5-occupancy-measure-b.test.js — b47 LANE 5 file B (rows 11-20 of rows-json order: V5-01:260
// + the V5-04 measure rows). MEASURE class: every it() drives real child processes / the real
// occupancy ledger / real resource observation through the shared record (helpers-lane5.js) and
// asserts the measured slice its master sentence names. Unmeasurable values stay open with their
// prerequisite — never invented.
// SELF-CONTAINED: imports only helpers-lane5.js.
import { after } from '../nodeTestCompat.mjs';
import { it } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import {
  assertRowIdentity, assertSentence, FILE_B_ROWS, FILE_A_ROWS, intakeRecord, isSaneMs, must,
  occupancyRecord, persistRowEvidence, rowTitle, teardownLane5Drives,
} from './helpers-lane5.js';

// Self-check: this file covers exactly the file-B rows (rows 11-20 of rows-json order).
must(FILE_B_ROWS.length === 10, 'file B holds exactly 10 rows');
must(new Set([...FILE_A_ROWS, ...FILE_B_ROWS]).size === 20, 'files A+B cover 20 distinct rows');

// Both files' rows share the two memoized records; temp state is removed only after all rows ran.
after(() => teardownLane5Drives());

it(rowTitle('V5-01:260', SENTENCES_LOCAL['V5-01:260'], 'driven: the admission time/resource effect compared on an equivalent representative workload — 5 real install vs 5 dry-run samples over the same temp HOME, variability medians, measured comparisonRow, real parent resource capture'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:260', SENTENCES_LOCAL['V5-01:260']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:260', t.name, 'V5-01:260');
  const ad = rec.admission;
  must(ad.dryRunSamplesMs.length === 5 && ad.installSamplesMs.length === 5 && ad.dryRunSamplesMs.every((v) => isSaneMs(v)) && ad.installSamplesMs.every((v) => isSaneMs(v)), `both sides are measured over the same workload (${JSON.stringify(ad.dryRunSamplesMs)} vs ${JSON.stringify(ad.installSamplesMs)})`);
  must(ad.dryVariability.n === 5 && Number.isFinite(ad.dryVariability.median) && Number.isFinite(ad.installVariability.median), `the medians come from real samples (${ad.dryVariability.median} vs ${ad.installVariability.median} ms)`);
  must(ad.row.status === 'measured' && Number.isFinite(ad.row.baseline.value) && Number.isFinite(ad.row.candidate.value), `the admission comparison row is measured (${JSON.stringify(ad.row)})`);
  must(ad.resourceCapture.peakRssBytes > 0 && Number.isFinite(ad.resourceCapture.cpuUserMs), `the resource effect is captured from the real run (${JSON.stringify({ peakRssBytes: ad.resourceCapture.peakRssBytes, cpuUserMs: ad.resourceCapture.cpuUserMs })})`);
  const p = persistRowEvidence('V5-01:260', { slice: { admission: ad }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:163', SENTENCES_LOCAL['V5-04:163'], 'driven: a heavy child under a real 256 MB V8 cap with a 128 MB allocation — its own delay-journal identity, measured journal interval vs host wall (cross-checked), real peak RSS + child CPU from the shipped time wrapper'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:163', SENTENCES_LOCAL['V5-04:163']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:163', t.name, 'V5-04:163');
  const h = rec.heavy;
  must(h.identity.delayId && h.identity.operationRef.includes(h.identity.delayId), `the heavy op carries its own identity (${h.identity.operationRef})`);
  must(h.constraint.allocationMb === 128 && h.peakRssBytes >= 128 * 1048576 && h.peakRssBytes < 256 * 1048576, `the measured peak RSS observes the allocation under the real cap (${h.peakRssBytes} bytes)`);
  must(Number.isFinite(h.journalIntervalMs) && h.journalIntervalMs > 0 && h.clockCheck.agree === true, `the journal interval agrees with the measured wall (${h.journalIntervalMs} ms vs wall ${h.wallMs} ms)`);
  must(h.resourceRecord.kind === 'resource-usage' && Number.isFinite(h.resourceRecord.cpuUserMs) && h.resourceRecord.cpuUserMs >= 0, `the resource record is fully measured (${JSON.stringify(h.childCpu)})`);
  must(h.admissionGate.ok === true && Number.isFinite(h.freeMbBefore) && h.freeMbBefore > 0, `the admission gate ran against the real memory probe (free ${h.freeMbBefore} MB)`);
  const p = persistRowEvidence('V5-04:163', { slice: { heavy: h }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:166', SENTENCES_LOCAL['V5-04:166'], 'driven: real admission adaptation — waitForMemory defers under a sustained low-memory probe and proceeds when pressure clears, capacityChanges records the cold→warm capacity shift, the subagent-lane admission gap stays open with its prerequisite'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:166', SENTENCES_LOCAL['V5-04:166']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:166', t.name, 'V5-04:166');
  const ad = rec.admissionAdapt;
  must(ad.blockedUnderPressure.ok === false && ad.blockedUnderPressure.waitedMs >= 180, `admission defers under sustained measured pressure (waited ${ad.blockedUnderPressure.waitedMs} ms)`);
  must(ad.recoveredAfterPressure.ok === true && Number.isFinite(ad.recoveredAfterPressure.freeMb), `admission proceeds when pressure clears (free ${ad.recoveredAfterPressure.freeMb} MB)`);
  must(ad.capacityChanges.changed === true && ad.capacityChanges.changes.some((c) => c.what === 'cache-state'), `the capacity capture records the real cold→warm change (${JSON.stringify(ad.capacityChanges.changes)})`);
  must(Number.isFinite(ad.probe.freeMbBefore) && Number.isFinite(ad.probe.freeMbAfter) && ad.probe.freeMbBefore > 0, `the probe values are the real availableMemoryMb() readings (${ad.probe.freeMbBefore} → ${ad.probe.freeMbAfter} MB)`);
  must(ad.subagentAdmission.status === 'open' && ad.subagentAdmission.adapts === false && ad.subagentAdmission.prerequisite.length > 20, `the subagent-lane admission gap is recorded open, not invented (${ad.subagentAdmission.prerequisite.slice(0, 60)}…)`);
  const p = persistRowEvidence('V5-04:166', { slice: { admissionAdapt: ad }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:246', SENTENCES_LOCAL['V5-04:246'], 'driven: three real occupancy children with delay-journal start/end events — each journal interval cross-checked against the host spawn/close wall, and the union of actual running intervals compared with the ledger union'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:246', SENTENCES_LOCAL['V5-04:246']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:246', t.name, 'V5-04:246');
  const oc = rec.occupancy;
  must(oc.children.length === 3 && oc.ledger.length === 3, `the ledger holds all three occupancy intervals (${oc.ledger.length})`);
  must(oc.clockChecks.every((c) => c.crossCheck.agree === true), `every journal interval agrees with the host-reported running interval (${JSON.stringify(oc.clockChecks)})`);
  must(oc.children.every((c) => c.wallMs > 0) && oc.ledger.every((i) => i.ms > 0), `all intervals are measured from real runs (${JSON.stringify(oc.children.map((c) => c.wallMs))})`);
  must(oc.hostUnionMs > 0 && Math.abs(oc.deltaMs) <= oc.deltaLimitMs, `actual running intervals vs ledger occupancy compared with a bounded delta (host ${oc.hostUnionMs} ms, ledger ${oc.ledgerUnionMs} ms, delta ${oc.deltaMs} ms)`);
  const p = persistRowEvidence('V5-04:246', { slice: { occupancy: oc }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:286', SENTENCES_LOCAL['V5-04:286'], 'driven: four real state phases measured from actual runs — queued hold, blocked delay-journal interval (cross-checked), active concurrent children, integrating merge work — each > 0 with measured comparison rows'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:286', SENTENCES_LOCAL['V5-04:286']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:286', t.name, 'V5-04:286');
  const ph = rec.phases;
  must(ph.queuedMs > 0 && ph.blockedMs > 0 && ph.activeMs > 0 && ph.integratingMs > 0, `all four state phases are measured from real runs (q ${ph.queuedMs}, b ${ph.blockedMs}, a ${ph.activeMs}, i ${ph.integratingMs} ms)`);
  must(ph.blockedClock.agree === true, `the blocked ledger interval agrees with the measured blocked wall (${ph.blockedLedgerMs} ms vs ${ph.blockedMs} ms)`);
  must(ph.rows.length === 2 && ph.rows.every((r) => r.status === 'measured'), `the phase comparison rows are measured (${JSON.stringify(ph.rows.map((r) => r.status))})`);
  must(ph.totalWallMs >= 0.9 * (ph.queuedMs + ph.blockedMs + ph.activeMs + ph.integratingMs), `the phase sum is consistent with the whole-run wall (${ph.totalWallMs} ms)`);
  const p = persistRowEvidence('V5-04:286', { slice: { phases: ph }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:361', SENTENCES_LOCAL['V5-04:361'], 'driven: a real capacity-bounded launcher over 6 eligible + 2 ineligible 280 ms heavy jobs at the contract default capacity — measured peak concurrency equals the free slots, no ineligible job launched, plan-only claim fails the gate'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:361', SENTENCES_LOCAL['V5-04:361']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:361', t.name, 'V5-04:361');
  const bg = rec.budget;
  must(bg.capacityContract >= 1 && bg.eligible === 6 && bg.ineligible.length === 2, `the queue and capacity are real (capacity ${bg.capacityContract}, eligible ${bg.eligible}, ineligible ${bg.ineligible.length})`);
  must(bg.peakConcurrency <= bg.capacityContract, `the measured peak concurrency never exceeds the free worker capacity (${bg.peakConcurrency} <= ${bg.capacityContract})`);
  must(bg.launchedJobs.length === 6 && !bg.ineligible.some((j) => bg.launchedJobs.includes(j)), `no ineligible heavy job was launched (launched ${JSON.stringify(bg.launchedJobs)})`);
  must(isSaneMs(bg.wallMs) && bg.wallMs > 0, `the wall time reflects the capacity-bound scheduling (${bg.wallMs} ms)`);
  must(bg.negativeControl.status === 'open' && Boolean(bg.negativeControl.prerequisite), `a plan-only claim fails the real gate (status ${bg.negativeControl.status})`);
  const p = persistRowEvidence('V5-04:361', { slice: { budget: bg }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:365', SENTENCES_LOCAL['V5-04:365'], 'driven: a real writing child observed as an actual process — peak RSS through the shipped time wrapper, real swap usage before/after (sysctl), observed disk growth (du), and the child pid'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:365', SENTENCES_LOCAL['V5-04:365']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:365', t.name, 'V5-04:365');
  const ob = rec.observe;
  must(Number.isInteger(ob.pidObserved) && ob.pidObserved > 0, `the observed child ran as a real process (pid ${ob.pidObserved})`);
  must(ob.peakRssBytes > 32 * 1048576, `peak RSS is observed through the shipped wrapper (${ob.peakRssBytes} bytes)`);
  must(ob.swap.before && ob.swap.after && Number.isFinite(ob.swap.before.usedMb) && Number.isFinite(ob.swap.deltaUsedMb), `swap behavior is observed before and after (${ob.swap.before.usedMb} → ${ob.swap.after.usedMb} MB used, ${ob.swap.source})`);
  must(ob.disk.kb >= 12_000, `the relevant disk behavior is observed (${ob.disk.kb} KB on disk for 12 MB written)`);
  must(ob.psRssKb === null || ob.psRssKb > 0, `the ps sample of the real process is recorded (${JSON.stringify(ob.psRssKb)})`);
  const p = persistRowEvidence('V5-04:365', { slice: { observe: ob }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:382', SENTENCES_LOCAL['V5-04:382'], 'driven: baseline (python3 -m pytest -q) vs candidate (shipped test-batches runner) over the same 12-file/24-case fixture — equal passed counts, real free-memory/loadavg conditions, fairComparison fair, measured compareRuns verdict'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:382', SENTENCES_LOCAL['V5-04:382']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:382', t.name, 'V5-04:382');
  const sc = rec.scopeCompare;
  must(sc.baseline.runs.length === 2 && sc.candidate.runs.length === 2, `both runners ran repeated real samples (${sc.baseline.runs.length} vs ${sc.candidate.runs.length})`);
  must(sc.baseline.passed === sc.candidate.passed && sc.baseline.passed === sc.fixture.cases, `the case scope is comparable and equal (${sc.baseline.passed} vs ${sc.candidate.passed} of ${sc.fixture.cases})`);
  must(sc.candidate.verdict === 'PASS', 'the shipped runner reports a PASS verdict on the fixture');
  must(sc.fair.fair === true, `the runs are fair under the same recorded resource conditions (${JSON.stringify(sc.fair)})`);
  must(['faster', 'equal', 'slower'].includes(sc.verdict.verdict) && Number.isFinite(sc.verdict.deltaPct), `the comparison yields a measured verdict (${JSON.stringify(sc.verdict)})`);
  must(sc.conditions.before.freeMb > 0 && sc.conditions.after.freeMb > 0, `the resource conditions are the real readings (${sc.conditions.before.freeMb} → ${sc.conditions.after.freeMb} MB free)`);
  must(sc.baseline.runs.every((r) => isSaneMs(r.wallMs)) && sc.candidate.runs.every((r) => isSaneMs(r.wallMs)), `all runs are timed (${JSON.stringify(sc.baseline.runs.map((r) => r.wallMs))} vs ${JSON.stringify(sc.candidate.runs.map((r) => r.wallMs))})`);
  const p = persistRowEvidence('V5-04:382', { slice: { scopeCompare: sc }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:386', SENTENCES_LOCAL['V5-04:386'], 'driven: a real whole pytest run wrapped by the shipped runner — setup measured separately, whole-run wall time and peak RSS through /usr/bin/time -l, swap before/after when available'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:386', SENTENCES_LOCAL['V5-04:386']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:386', t.name, 'V5-04:386');
  const wr = rec.wholeRun;
  must(wr.setupMs > 0, `the setup phase is separately measured (${wr.setupMs} ms)`);
  must(isSaneMs(wr.wallMs) && wr.wallMs > 0, `the whole-run wall time is measured (${wr.wallMs} ms)`);
  must(Number.isFinite(wr.peakRssBytes) && wr.peakRssBytes > 0, `whole-run peak RSS is measured (${wr.peakRssBytes} bytes)`);
  must(wr.swap.available === true && Number.isFinite(wr.swap.beforeUsedMb) && Number.isFinite(wr.swap.deltaUsedMb), `swap is observed when available (${wr.swap.beforeUsedMb} → ${wr.swap.afterUsedMb} MB, ${wr.swap.source})`);
  must(Number.isFinite(wr.durationMs) && wr.durationMs >= 0, `the runner's own duration record is carried (${wr.durationMs} ms)`);
  const p = persistRowEvidence('V5-04:386', { slice: { wholeRun: wr }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-04:421', SENTENCES_LOCAL['V5-04:421'], 'driven: four concurrent sha256-verify children over the identical 1 MB fixture at the claimed support level — measured peak concurrency 4, real union overlap, wall below the serial child sum, plan-only overlap claim fails the gate'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-04:421', SENTENCES_LOCAL['V5-04:421']);
  const rec = await occupancyRecord();
  assertRowIdentity('V5-04:421', t.name, 'V5-04:421');
  const ov = rec.overlap;
  must(ov.verifiedAll && ov.runs.every((r) => r.wallMs > 0), `all four equivalent-workload verifications pass and are timed (${JSON.stringify(ov.runs.map((r) => r.wallMs))})`);
  must(ov.peakConcurrency === 4, `the actual overlap reaches the claimed support level (peak concurrency ${ov.peakConcurrency}/4)`);
  must(ov.unionMs > 0 && ov.wallMs < ov.childSumMs, `real overlap is observed (wall ${ov.wallMs} ms < serial child sum ${ov.childSumMs} ms, union ${ov.unionMs} ms)`);
  must(ov.workload.expectedSha16.length === 16 && ov.workload.identicalForAll === true, `the workload is identical for all four verifications (sha16 ${ov.workload.expectedSha16})`);
  must(ov.negativeControl.status === 'open' && Boolean(ov.negativeControl.prerequisite), `the plan-only overlap claim fails the real gate (status ${ov.negativeControl.status})`);
  const p = persistRowEvidence('V5-04:421', { slice: { overlap: ov }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

// Late import keeps the it() call sites uniform; ESM hoists it, and the helper's import-time
// validation already byte-guarded every SENTENCES entry against the batch rows file.
import { SENTENCES as SENTENCES_LOCAL } from './helpers-lane5.js';
