// @test-serial: it compares measured times
// @test-size large — honest resource profile: every measured comparison runs inside dedicated
// child processes (one per sample side, side selected only by env — a process-lifetime maxRSS
// cannot be split between two sides of one process), the real shipped comparator gates assemble
// the records, and the suite rows drive the REAL test-batches runner over 3 tiny real repo test
// files. All numbers come from the real runs; structural assertions only, never invented values.
// Temp fixture state is torn down in finally after every sample.
//
// b37 lane 6, measured rows (pool-plan §Lane 6), V5-12 part of the lane6-measured file split
// (the V5-13 rows 148/153 live in lane6-measured-v513.test.js), file split per /b37/lane6-rows.json refs:
//   V5-12:328/330/333/335 — the REAL post-edit-verify gate (developer feedback loops):
//     328 genuinely inapplicable selection recorded with its actual scope condition;
//     330 receipt / actual result / requested scope reconciled before finalizing;
//     333 full sweep vs scoped verification, behavior-matched and measured;
//     335 corrective-change recheck instead of reusing an invalidated result.
//   V5-12:344/345 — the REAL native backend vs the deterministic JS reference: isolated hot path
//     and real workflow cost measured separately; language-boundary overhead confirmed included.
//   V5-12:424/427 — optimization choice: losing/unmeasured tradeoffs documented with concrete
//     observations; closure only on demonstrable verified behavior and measured claims.
//   V5-12:301/310 — the REAL test-batches runner: equivalent full suite with improved total cost;
//     heavy runner/fixtures/measured resources matched to baseline.
// One literal it() per ledger row. Cases: 10.
import { afterAll, describe, expect, it } from 'vitest';
import {
  boundaryDrive, expectGapTie, expectRowIdentity, feedbackInapplicableDrive, feedbackRecheckDrive,
  feedbackReconcileDrive, feedbackSweepDrive, hashCostDrive, optimizationChoiceDrive,
  suiteDrive, teardownLane6Drives,
} from './lane6-helpers.mjs';

afterAll(teardownLane6Drives);

const IDENTITY_LABEL = 'b37 lane-6 measured row identity';

// ---------------------------------------------------------------------------
// V5-12 — developer feedback loops (the real post-edit-verify gate).
// ---------------------------------------------------------------------------
const drive328 = async () => {
  const drive = await feedbackInapplicableDrive();
  expect(drive.kind).toBe('inapplicable-scope-record');
  // The gate itself stays applicable; the genuinely inapplicable part (the relevant-check
  // selection over units with no test mapping) is recorded with its ACTUAL scope condition.
  for (const c of drive.cases) {
    expect(c.gate.status, `${c.file}: the edit gate returns its real status`).toBe('ok');
    expect(c.selection.ok, `${c.file}: the selection records its real applicability (false here)`).toBe(false);
    expect(c.selection.authority, `${c.file}: the recorded authority is the shipped conservative fallback`).toBe('conservative-fallback');
    expect(String(c.selection.reason), `${c.file}: the recorded reason names the actual shipped condition`).toMatch(/^(index-unavailable|selection-timeout|selection-error)/);
    expect(c.selection.tests, `${c.file}: nothing is invented — the inapplicable selection carries an empty test set`).toEqual([]);
  }
  expect(drive.actualScopeCondition.reason.length, 'the actual scope condition is recorded verbatim, not summarized away').toBeGreaterThan(0);
};

const drive330 = async () => {
  const drive = await feedbackReconcileDrive();
  expect(drive.kind).toBe('reconcile-record');
  const [reconciled, missing, tampered] = drive.observations;
  expect(reconciled.receipt.matches, 'the receipt beforeHash matches the pre-edit backup blob').toBe(true);
  expect(reconciled.result.status, 'the actual result is the real gate verdict').toBe('ok');
  expect(reconciled.result.resultMatchesWritten, 'the actual result afterHash matches the content really written').toBe(true);
  expect(reconciled.postEditRowRecorded, 'the manifest carries the post-edit row for exactly the requested scope').toBe(true);
  expect(missing, `a requested scope without a receipt is refused with the exact condition (got ${missing.status}/${missing.reason})`).toMatchObject({ status: 'skipped', reason: 'no-backup' });
  expect(tampered, `a tampered receipt is refused with the exact condition (got ${tampered.status}/${tampered.reason})`).toMatchObject({ status: 'skipped', reason: 'no-backup' });
  expect(tampered.recordedBeforeHash).not.toBe(tampered.tamperedBlobHash);
};

const drive333 = async () => {
  const drive = await feedbackSweepDrive();
  expect(drive.kind).toBe('measured-comparison-record');
  // Behavior match: every gate on both sides returns the real ok verdict with afterHashes
  // matching the written content and one-line deltas.
  expect(drive.behaviorParity.statusesMatch, 'the scoped verification decides the same real ok statuses as the baseline sweep').toBe(true);
  expect(drive.behaviorParity.afterHashesMatchWritten, 'every afterHash on both sides matches the written content').toBe(true);
  expect(drive.behaviorParity.deltasPerUnitEqual, 'the per-unit delta shape is identical (one changed line, one hunk)').toBe(true);
  // Measured improvement: the shipped comparator gates are all measured over real samples.
  expect(drive.record.gates.elapsedTime.status, 'the elapsed-time gate is measured').toBe('measured');
  expect(drive.record.gates.resourceUsage.status, 'the resource-usage gate is measured').toBe('measured');
  expect(drive.record.gates.repeatedWork.status, 'the repeated-work gate is measured').toBe('measured');
  expect(drive.record.complete, 'the comparison record is complete').toBe(true);
  expect(drive.samplesMs.baseline.length, 'real baseline samples back the claim').toBeGreaterThanOrEqual(2);
  expect(drive.samplesMs.candidate.length, 'real candidate samples back the claim').toBeGreaterThanOrEqual(2);
  expect(drive.sides.candidate.counts.gatesRun, 'the scoped side really scopes to the edited unit').toBe(1);
  expect(drive.sides.baseline.counts.gatesRun, 'the baseline side really sweeps every unit').toBeGreaterThan(1);
};

const drive335 = async () => {
  const drive = await feedbackRecheckDrive();
  expect(drive.kind).toBe('recheck-record');
  expect(drive.proof1.status, 'the first accepted proof is a real ok result').toBe('ok');
  expect(drive.proof2.status, 'the rechecked proof after the corrective change is a real ok result').toBe('ok');
  expect(drive.proof2.afterHash, 'the corrective change produces a fresh afterHash — no result reuse').not.toBe(drive.proof1.afterHash);
  expect(drive.proof2.beforeHash, 'the recheck reconciles the FRESH pre-edit receipt (baseline = content after the first edit), not the invalidated old one').toBe(drive.proof1.afterHash);
  expect(drive.proof2.delta.changedLines, 'the delta is recomputed against the fresh receipt baseline (one-line corrective edit)').toBe(1);
  expect(drive.stale, 'an edit past the consumed baseline records the exact skip instead of a resurrected result').toMatchObject({ status: 'skipped', reason: 'no-backup' });
};

// ---------------------------------------------------------------------------
// V5-12 — native backend vs deterministic JS reference (344/345) and the optimization choice
// (424/427).
// ---------------------------------------------------------------------------
const drive344 = async () => {
  const drive = await hashCostDrive();
  expect(drive.kind).toBe('measured-comparison-record');
  expect(drive.behaviorParity.digestFingerprintEqual, 'native and deterministic digests are identical over the same tree').toBe(true);
  expect(drive.rows[0].status, 'the isolated hot-path row is measured').toBe('measured');
  expect(drive.rows[1].status, 'the real-workflow row is measured').toBe('measured');
  expect(drive.rows[0].baseline.value, 'the isolated hot-path cost is a real number on the JS side').toBeGreaterThan(0);
  expect(drive.rows[0].candidate.value, 'the isolated hot-path cost is a real number on the native side').toBeGreaterThan(0);
  expect(drive.rows[1].baseline.value).toBeGreaterThan(0);
  expect(drive.rows[1].candidate.value).toBeGreaterThan(0);
  expect(drive.record.complete, 'all three comparator gates are measured').toBe(true);
  expect(drive.counts.candidate.boundaryCrossings, 'the native side counts its real boundary crossings').toBe(2);
  expect(drive.counts.baseline.boundaryCrossings, 'the deterministic side never crosses the boundary').toBe(0);
};

const drive345 = async () => {
  const drive = await boundaryDrive();
  expect(drive.kind).toBe('boundary-record');
  expect(drive.clock.agree, `crossCheckClock: the loader-measured op time agrees with the independent wall clock (diff ${drive.clock.diffMs} ms)`).toBe(true);
  expect(drive.clocks.every((c) => c.agree === true), 'every batched op’s loader window covers the whole spawn->close lifecycle — the boundary is inside the measurement').toBe(true);
  expect(drive.boundaryOverheadMs, `the measured boundary overhead is positive: the same work over ${drive.counts.extraCrossings} extra crossings costs more than the one batched crossing (${Math.round(drive.boundaryOverheadMs)} ms)`).toBeGreaterThan(0);
  for (const runName of ['run1', 'run2']) {
    for (const op of drive.ops[runName]) {
      expect(op.opMs, `${runName}: the loader ms is boundary-inclusive (spawn->close) and positive`).toBeGreaterThan(0);
      expect(op.files, `${runName}: each op carries the whole batch in ONE crossing`).toBe(drive.counts.filesPerCrossing);
    }
  }
  expect(drive.counts.batchedCrossings, 'the batched op is one counted crossing').toBe(1);
  expect(drive.counts.perFileCrossings, 'the same work done per file is counted as one crossing per file').toBe(40);
  expect(drive.time.status, 'the boundary-inclusive cost claim is measured over two fresh child runs').toBe('measured');
  expect(drive.row.status, 'the boundary-inclusive op time is a measured comparison row').toBe('measured');
  expect(drive.variability.every((v) => v.n === 3 && ['stable', 'noisy'].includes(v.status)), 'per-run variability is recorded honestly (n=3, named status)').toBe(true);
};

const drive424 = async () => {
  const drive = await optimizationChoiceDrive();
  expect(drive.kind).toBe('optimization-choice-record');
  expect(drive.decision.chosen, 'the approach is chosen on the measured end-to-end total').toBe('native-batched');
  const loser = drive.decision.rows.find((r) => r.name === 'native-per-file');
  expect(loser.eligible, 'the loser is a real eligible option, not a strawman').toBe(true);
  expect(loser.why.some((w) => /slower end to end \([\d.]+ ms vs [\d.]+ ms\)/.test(w)), `the losing option is documented with the concrete measured observation (${loser.why.join('; ')})`).toBe(true);
  expect(drive.totalsMs.batched, 'the winning end-to-end total is a real measured number').toBeGreaterThan(0);
  expect(drive.totalsMs['per-file'], 'the losing end-to-end total is a real measured number').toBeGreaterThan(0);
  expect(drive.totalsMs.batched).toBeLessThan(drive.totalsMs['per-file']);
  expect(drive.rows.singleFileOpMs.status, 'the isolated-stage tradeoff is a measured row with real numbers').toBe('measured');
  expect(drive.rows.unmeasuredColdStartMs.status, 'the unmeasured dimension stays documented as an open row').toBe('open');
  expect(drive.rows.unmeasuredColdStartMs.baseline.value, 'the open row never invents a number').toBe('UNKNOWN');
  expect(drive.fingerprints['per-file'], 'identical acceptance across approaches (same digest fingerprint)').toBe(drive.fingerprints.batched);
};

const drive427 = async () => {
  const drive = await optimizationChoiceDrive();
  expect(drive.kind).toBe('optimization-choice-record');
  expect(drive.gate.allowed, `the closure gate allows the measured choice (missing: ${drive.gate.missing.join('; ')})`).toBe(true);
  expect(drive.gate.missing, 'the closure gate names no missing piece for the real choice').toEqual([]);
  expect(drive.blockedGate.allowed, 'a single-sample baseline is refused by the closure gate').toBe(false);
  expect(drive.blockedGate.missing.some((m) => /reproducible baseline/.test(m)), 'the refusal names the missing reproducible baseline').toBe(true);
  expect(drive.time.status, 'the claim is measured through the shipped comparator').toBe('measured');
  expect(drive.time.result.verdict, 'the measured verdict supports the closure').toBe('faster');
  expect(drive.variability.every(({ v }) => v.n >= 2 && ['stable', 'noisy'].includes(v.status)), 'variability is recorded honestly (n>=2, named status)').toBe(true);
  expect(drive.workload.testScope, 'the claim names its real scope (the real shipped entry points)').toContain('native.mjs runNativeOp');
  expect(drive.workload.testScope).toContain('speed-compare.mjs chooseApproach/optimizationGate');
};

// ---------------------------------------------------------------------------
// V5-12:301/310 + V5-13:153 — the real test-batches runner (suite rows).
// ---------------------------------------------------------------------------
const drive301 = async () => {
  const drive = await suiteDrive();
  expect(drive.kind).toBe('measured-comparison-record');
  expect(drive.verdicts.baseline, 'the baseline suite run verdicts PASS').toBe('PASS');
  expect(drive.verdicts.candidate, 'the candidate suite run verdicts PASS').toBe('PASS');
  expect(drive.counts.candidate.reported, 'equivalent required coverage: the same reported case count on both sides').toBe(drive.counts.baseline.reported);
  expect(drive.counts.candidate.passed).toBe(drive.counts.baseline.passed);
  expect(drive.counts.candidate.failed, 'reliable outcomes: no case fails on either side').toBe(0);
  expect(drive.timeClaim.status, 'the total-cost claim is measured').toBe('measured');
  expect(drive.timeClaim.result.verdict, 'the candidate improves the measured total cost').toBe('faster');
  expect(drive.record.complete, 'the full comparison record is complete').toBe(true);
  expect(drive.batches.candidate.planned, 'the improved total comes from the real batch plan (one batch over the same files)').toBe(1);
  expect(drive.batches.baseline.planned, 'the baseline plans one batch per file').toBe(drive.files.length);
};

const drive310 = async () => {
  const drive = await suiteDrive();
  expect(drive.kind).toBe('measured-comparison-record');
  expect(drive.files.length, 'the heavy runner is pinned to the same real file set on both sides').toBe(3);
  expect(drive.batchDetail.baseline.length, 'the baseline batch detail carries real per-batch rows').toBeGreaterThan(0);
  expect(drive.batchDetail.candidate.length, 'the candidate batch detail carries real per-batch rows').toBeGreaterThan(0);
  expect(drive.batchDetail.baseline.every((d) => Number.isFinite(d.peakMb) && d.peakMb > 0), 'measured child peak RSS recorded on the baseline side').toBe(true);
  expect(drive.batchDetail.candidate.every((d) => Number.isFinite(d.peakMb) && d.peakMb > 0), 'measured child peak RSS recorded on the candidate side').toBe(true);
  expect(drive.fixtureBytes, 'the fixture bytes are measured and shared by both sides (identical fixtures)').toBeGreaterThan(0);
  expect(drive.resource.status, 'the measured resources gate is measured over the real runner subprocesses').toBe('measured');
  expect(drive.resource.metrics.every((m) => ['lower', 'higher', 'equal'].includes(m.direction)), 'every resource metric records its real direction').toBe(true);
  expect(drive.repeatedWork.verdict, 'the runner subprocess scheduling is measured (less duplicate work in one batch)').toBe('less-duplicate-work');
  expect(drive.verdicts.baseline === drive.verdicts.candidate && drive.counts.baseline.reported === drive.counts.candidate.reported, 'the heavy-runner behavior matches its baseline (same verdict, same case count)').toBe(true);
};

describe('b37 lane 6 — V5-12 developer feedback loop rows (the real post-edit-verify gate)', () => {
  it('[V5-12:328] Record any genuinely inapplicable case for developer feedback loops with its actual scope condition. — driven: the real post-edit-verify gate over a real fixture project; the edit gate stays applicable while the genuinely inapplicable relevant-check selection is recorded with its actual shipped scope condition (conservative-fallback authority + real reason + empty test set, nothing invented)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-12', '328', '[V5-12:328] Record any genuinely inapplicable case for developer feedback loops with its actual scope condition.', IDENTITY_LABEL);
    expectGapTie('V5-12', '328', IDENTITY_LABEL);
    await drive328();
  });

  it('[V5-12:330] Reconcile receipt, actual result, and requested scope before finalizing developer feedback loops. — driven: three real gate reconciliations in the shipped Safe Patch layout (receipt beforeHash vs backup blob; gate afterHash vs written content; manifest post-edit row vs requested scope) plus the two refusal conditions (no receipt; tampered receipt) with their exact skip reasons', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-12', '330', '[V5-12:330] Reconcile receipt, actual result, and requested scope before finalizing developer feedback loops.', IDENTITY_LABEL);
    expectGapTie('V5-12', '330', IDENTITY_LABEL);
    await drive330();
  });

  it('[V5-12:333] Match the behavior of normal source edit and scoped verification to its baseline where compatibility or measured improvement is claimed. — driven: full re-verification sweep (baseline) vs scoped verification (candidate) through the real post-edit-verify gate, one child per sample side; identical ok verdicts + written-content afterHashes + one-line deltas on both sides, all three comparator gates measured over real samples', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-12', '333', '[V5-12:333] Match the behavior of normal source edit and scoped verification to its baseline where compatibility or measured improvement is claimed.', IDENTITY_LABEL);
    expectGapTie('V5-12', '333', IDENTITY_LABEL);
    await drive333();
  });

  it('[V5-12:335] Recheck accepted proof for normal source edit and scoped verification after a corrective change instead of reusing a result invalidated by that change. — driven: the real gate re-run after a corrective change (fresh afterHash, recomputed delta, fresh timestamp) and the consumed-baseline refusal for a third edit with the exact no-backup skip', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-12', '335', '[V5-12:335] Recheck accepted proof for normal source edit and scoped verification after a corrective change instead of reusing a result invalidated by that change.', IDENTITY_LABEL);
    expectGapTie('V5-12', '335', IDENTITY_LABEL);
    await drive335();
  });
});

describe('b37 lane 6 — V5-12 native vs deterministic rows (the real native backend and the shipped comparator)', () => {
  it('[V5-12:344] Measure isolated hot path and real workflow cost separately. — driven: the real native hash backend (shipped prebuild) vs the deterministic JS reference over the same generated tree, one child per sample side; identical digest fingerprints (behavior parity) and two measured comparison rows (isolated subset op, real walk+hash workflow) inside a complete comparator record', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-12', '344', '[V5-12:344] Measure isolated hot path and real workflow cost separately.', IDENTITY_LABEL);
    expectGapTie('V5-12', '344', IDENTITY_LABEL);
    await drive344();
  });

  it('[V5-12:345] Confirm language boundary overhead is included. — driven: three measured native batch ops per fresh child run (loader ms spans spawn->close) cross-checked against an independent wall clock (crossCheckClock) and against the in-process JS reference for the same work, with the positive boundary overhead recorded and crossings counted', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-12', '345', '[V5-12:345] Confirm language boundary overhead is included.', IDENTITY_LABEL);
    expectGapTie('V5-12', '345', IDENTITY_LABEL);
    await drive345();
  });

  it('[V5-12:424] Document losing or unmeasured tradeoffs with concrete observations. — driven: the real native backend, one boundary crossing per file (native-per-file) vs one batched op (native-batched) over the identical generated tree; chooseApproach decides on the measured end-to-end total, the loser carries the concrete slower-end-to-end observation, the isolated-stage tradeoff is a measured row, and the cold-start dimension stays a documented open row', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-12', '424', '[V5-12:424] Document losing or unmeasured tradeoffs with concrete observations.', IDENTITY_LABEL);
    expectGapTie('V5-12', '424', IDENTITY_LABEL);
    await drive424();
  });

  it('[V5-12:427] Close only on demonstrable verified behavior and measured claims at their real scope. — driven: the same real choice closed through the shipped optimizationGate (2-sample baseline + named task + measured bottleneck), a single-sample baseline refused with its named missing piece, the measured faster verdict, honest variability (n>=2, named status), and the claim naming its real shipped scope', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-12', '427', '[V5-12:427] Close only on demonstrable verified behavior and measured claims at their real scope.', IDENTITY_LABEL);
    expectGapTie('V5-12', '427', IDENTITY_LABEL);
    await drive427();
  });
});

describe('b37 lane 6 — V5-12 suite rows (the real test-batches runner)', () => {
  it('[V5-12:301] [Verify Test-suite and memory feedback] Prove equivalent required coverage and reliable outcomes with improved total cost at the actual support level claimed by this workstream. — driven: the real test-batches runSuite over 3 tiny real repo test files, per-file batches (baseline, 3 vitest subprocesses) vs one batch (candidate, 1 subprocess); same files + same reported case count + zero failures on both sides, and the measured total cost improves (verdict faster) inside a complete comparator record', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-12', '301', '[V5-12:301] [Verify Test-suite and memory feedback] Prove equivalent required coverage and reliable outcomes with improved total cost at the actual support level claimed by this workstream.', IDENTITY_LABEL);
    expectGapTie('V5-12', '301', IDENTITY_LABEL);
    await drive301();
  });

  it('[V5-12:310] Match the behavior of heavy runner, fixtures, and measured resources to its baseline where compatibility or measured improvement is claimed. — driven: the same real runner comparison with behavior parity asserted (same verdict + same case count), real per-batch child peak RSS on both sides, measured fixture bytes shared by both sides, and the resource/repeated-work gates measured with real directions', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-12', '310', '[V5-12:310] Match the behavior of heavy runner, fixtures, and measured resources to its baseline where compatibility or measured improvement is claimed.', IDENTITY_LABEL);
    expectGapTie('V5-12', '310', IDENTITY_LABEL);
    await drive310();
  });
});
