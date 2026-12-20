// @test-size large
// b38 lane 5 — measured comparisons, V5-12 rows (332/334/336/337/341/346/421/431).
// Every case drives the REAL comparison its ledger gap names (b37 lane-6 measured-spares
// continuation): per-row identity binding (sha16(master sentence) === ledger textSha), flip-safe
// gap ties, and the actual measured comparison through the shipped comparator gates.
import { describe, it, afterAll } from 'vitest';
import {
  rowTitle, expectRowIdentity, expectGapTie, teardownLane5Drives,
  feedbackColdWarmDrive, feedbackFailureRecoveryDrive, installedFeedbackDrive,
  nativeParityDrive, consumerMatrixDrive, optimizationChoiceDrive,
} from './helpers-lane5.js';

const L = 'b38 lane5';

afterAll(teardownLane5Drives);

describe('b38 lane5 — measured comparisons (V5-12 developer feedback / native-deterministic / optimization choice)', () => {
  it(rowTitle('V5-12:332', 'driven: measured developer-feedback record — real case selection + result scope inspected per cycle on both sides of the real post-edit-verify cold/warm harness (representative edit -> relevant check), the pair measured through the shipped comparator rows with the cache-state change named and the mixed-state refusal proven'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-12', '332', rowTitle('V5-12:332', 'driven: measured developer-feedback record — real case selection + result scope inspected per cycle on both sides of the real post-edit-verify cold/warm harness (representative edit -> relevant check), the pair measured through the shipped comparator rows with the cache-state change named and the mixed-state refusal proven'), L);
    expectGapTie('V5-12', '332', L);
    const d = await feedbackColdWarmDrive();
    const leg = d.legA;
    // The measured cold/warm pair: both values real, both operationRef-attributed.
    if (leg.row.status !== 'measured') throw new Error(`the cold/warm feedback pair is not measured: ${JSON.stringify(leg.row)}`);
    if (!(leg.row.baseline.value > 0) || !(leg.row.candidate.value > 0)) throw new Error(`the cold/warm values are not real positive timings: ${JSON.stringify(leg.row)}`);
    if (!leg.capacity.changed || !leg.capacity.changes.some((c) => c.what === 'cache-state')) throw new Error('the cold->warm cache-state change is not named through capacityChanges');
    if (leg.mixedFair.fair !== false || !leg.mixedFair.reasons.some((r) => /cache state/.test(r))) throw new Error('the comparator did not refuse the mixed cache-state comparison');
    // Real case selection + result scope inspected per cycle on BOTH sides before "verified".
    for (const side of ['cold', 'warm']) {
      for (const c of leg[side].cycles) {
        if (!c.selection || typeof c.selection.authority !== 'string') throw new Error(`the ${side} cycle ${c.file} recorded no real case selection: ${JSON.stringify(c.selection)}`);
        if (!c.resultScope || c.resultScope.status !== 'ok' || !c.resultScope.delta) throw new Error(`the ${side} cycle ${c.file} recorded no real result scope: ${JSON.stringify(c.resultScope)}`);
        if (!c.afterHashMatches) throw new Error(`the ${side} cycle ${c.file} gate afterHash does not match the written content`);
      }
      if (leg[side].counts.gatesRun !== 3 || leg[side].counts.selectionsRecorded !== 3 || leg[side].counts.skippedReruns !== 0) throw new Error(`the ${side} side counts do not show 3 real gates + 3 selections: ${JSON.stringify(leg[side].counts)}`);
      if (!(leg[side].counts.receiptsAppended >= 3)) throw new Error(`the ${side} side did not append its real pre-edit receipts: ${JSON.stringify(leg[side].counts)}`);
    }
  });

  it(rowTitle('V5-12:334', 'driven: same harness with an injected check failure — actual blocked/skip/recovery statuses captured from the real gate (over-budget strict edit, unbacked wait, restore + in-budget re-edit) instead of a fabricated pass'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-12', '334', rowTitle('V5-12:334', 'driven: same harness with an injected check failure — actual blocked/skip/recovery statuses captured from the real gate (over-budget strict edit, unbacked wait, restore + in-budget re-edit) instead of a fabricated pass'), L);
    expectGapTie('V5-12', '334', L);
    const d = await feedbackFailureRecoveryDrive();
    if (d.statuses.error !== 'blocked') throw new Error(`the error phase did not capture the real blocked status: ${d.statuses.error}`);
    if (!/exceeded Safe Patch delta budget/.test(d.error.message) || !/restore from/.test(d.error.message)) throw new Error(`the blocked status does not carry the real message with its restore target: ${d.error.message}`);
    if (d.statuses.wait !== 'skipped/no-backup') throw new Error(`the wait phase did not capture the exact skip: ${d.statuses.wait}`);
    if (d.statuses.recovery !== 'ok') throw new Error(`the recovery phase did not capture the real ok status: ${d.statuses.recovery}`);
    if (!d.restoredMatchesBlob) throw new Error('the recovery did not really restore from the recorded rollback blob');
    if (!(new Date(d.recovery.timestamp).getTime() > new Date(d.error.timestamp).getTime())) throw new Error('the recovery status does not postdate the error status');
    if (!(d.recovery.afterHash !== d.error.afterHash)) throw new Error('the recovery afterHash is not the fresh content hash');
  });

  it(rowTitle('V5-12:336', 'driven: npm pack -> extracted package -> the feedback cycle run through the ordinary installed path; measured record asserts packaging/adapter behaviour is exercised (real statuses + selections from the installed entry)'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-12', '336', rowTitle('V5-12:336', 'driven: npm pack -> extracted package -> the feedback cycle run through the ordinary installed path; measured record asserts packaging/adapter behaviour is exercised (real statuses + selections from the installed entry)'), L);
    expectGapTie('V5-12', '336', L);
    const d = await installedFeedbackDrive();
    if (!/\/package\//.test(d.importedUrl) || !d.importedUrl.startsWith('file://')) throw new Error(`the cycle did not import the extracted package entry: ${d.importedUrl}`);
    for (const c of d.cycles) {
      if (c.status !== 'ok') throw new Error(`the installed-path gate for ${c.file} returned ${c.status} instead of the real ok`);
      if (!c.afterHashMatches) throw new Error(`the installed-path gate for ${c.file} afterHash does not match the written content`);
      if (!c.selection || typeof c.selection.authority !== 'string') throw new Error(`the installed-path cycle ${c.file} recorded no real case selection`);
    }
    if (d.counts.gatesRun !== 3 || d.counts.selectionsRecorded !== 3 || d.counts.skippedReruns !== 0) throw new Error(`the installed-path packaging/adapter behavior was not exercised end to end: ${JSON.stringify(d.counts)}`);
    if (!(d.e2eMs > 0)) throw new Error('the installed-path cycle measured no real elapsed time');
  });

  it(rowTitle('V5-12:337', 'driven: material input change (check target set u* -> v*) — the feedback cycle re-measured from fresh cold/warm samples only, the reevaluated pair recorded before use with its own operation refs'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-12', '337', rowTitle('V5-12:337', 'driven: material input change (check target set u* -> v*) — the feedback cycle re-measured from fresh cold/warm samples only, the reevaluated pair recorded before use with its own operation refs'), L);
    expectGapTie('V5-12', '337', L);
    const d = await feedbackColdWarmDrive();
    const leg = d.legB;
    if (d.reevaluated.beforeUse !== true) throw new Error('the reevaluated claim is not recorded as measured before use');
    if (!d.legB.workload.inputFixture.includes('prefix v')) throw new Error('the changed-input leg does not name the changed material check target');
    if (d.legB.row.baseline.operationRef === d.legA.row.baseline.operationRef || d.legB.row.candidate.operationRef === d.legA.row.candidate.operationRef) throw new Error('the reevaluated leg reused the pre-change operation refs instead of its own fresh samples');
    if (leg.row.status !== 'measured' || !(leg.row.baseline.value > 0) || !(leg.row.candidate.value > 0)) throw new Error(`the reevaluated cold/warm pair is not measured from fresh samples: ${JSON.stringify(leg.row)}`);
    for (const side of ['cold', 'warm']) {
      for (const c of leg[side].cycles) {
        if (!/^src\/v/.test(c.file)) throw new Error(`the changed-input leg measured the wrong check target: ${c.file}`);
        if (!c.resultScope || c.resultScope.status !== 'ok') throw new Error(`the changed-input ${side} cycle ${c.file} recorded no real result scope`);
        if (!c.selection || typeof c.selection.authority !== 'string') throw new Error(`the changed-input ${side} cycle ${c.file} recorded no real case selection`);
      }
    }
    if (leg.mixedFair.fair !== false) throw new Error('the reevaluated leg did not keep cold/warm separated through the comparator refusal');
  });

  it(rowTitle('V5-12:341', 'driven: [Verify] measured old vs new native/deterministic run through scripts/bench/speed-compare.mjs with behaviour/failure parity + comparisonRecord (own process per side, 600-file real tree)'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-12', '341', rowTitle('V5-12:341', 'driven: [Verify] measured old vs new native/deterministic run through scripts/bench/speed-compare.mjs with behaviour/failure parity + comparisonRecord (own process per side, 600-file real tree)'), L);
    expectGapTie('V5-12', '341', L);
    const d = await nativeParityDrive();
    if (!d.record.complete) throw new Error(`the comparison record is incomplete: ${JSON.stringify(d.record.gates)}`);
    if (d.verdict !== 'faster') throw new Error(`the measured verdict is not faster (baseline ${d.totalsMs.baseline} ms vs candidate ${d.totalsMs.candidate} ms): ${d.verdict}`);
    if (!(d.totalsMs.candidate < d.totalsMs.baseline)) throw new Error('the candidate is not actually faster than the baseline');
    if (!d.parity.fingerprintsMatch) throw new Error('behavior parity failed: the JS reference and native batch fingerprints differ');
    if (!d.failureParity.noFabricatedDigest) throw new Error(`failure parity failed: ${JSON.stringify(d.failureParity)}`);
    for (const side of ['baseline', 'candidate']) {
      if (d.samplesMs[side].length !== 3 || !d.samplesMs[side].every((s) => Number.isFinite(s) && s > 0)) throw new Error(`the ${side} samples are not three real positive timings: ${JSON.stringify(d.samplesMs[side])}`);
    }
    if (d.record.gates.repeatedWork.status !== 'measured' || d.record.gates.resourceUsage.status !== 'measured' || d.record.gates.elapsedTime.status !== 'measured') throw new Error('a comparator gate is not measured');
  });

  it(rowTitle('V5-12:346', 'driven: consumer leg of the same comparison — installed-copy behaviour across the supported matrix paths available on this host; matrix asserted in the record'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-12', '346', rowTitle('V5-12:346', 'driven: consumer leg of the same comparison — installed-copy behaviour across the supported matrix paths available on this host; matrix asserted in the record'), L);
    expectGapTie('V5-12', '346', L);
    const d = await consumerMatrixDrive();
    if (d.installStatus !== 'installed' && d.installStatus !== 'unchanged') throw new Error(`the installed copy did not install its own prebuild: ${d.installStatus}`);
    if (!d.allMatch) throw new Error(`the native digest does not match the JS reference on every matrix path: ${JSON.stringify(d.rows.filter((r) => !r.match))}`);
    if (d.counts.matrixEntries !== d.rows.length || d.counts.digestMatches !== d.rows.length) throw new Error(`the matrix is not fully covered in the record: ${JSON.stringify(d.counts)}`);
    const required = ['src/a.js', 'src/deep/b.mjs', 'empty.txt', 'nested/deep/c.js', 'src/deep/deeper/d.ts'];
    for (const rel of required) {
      const row = d.rows.find((r) => r.rel === rel);
      if (!row) throw new Error(`the supported matrix path ${rel} is missing from the record`);
      if (typeof row.native !== 'string' || row.native !== row.reference) throw new Error(`the matrix path ${rel} does not carry a real matching digest pair`);
    }
    if (d.counts.nativeOps !== 1) throw new Error('the consumer matrix did not drive the native backend through one real op');
  });

  it(rowTitle('V5-12:421', 'driven: [Verify] optimization choice — comparisonRecord + owner-report fields for the justified faster approach, open measurements stated at their real scope (open row UNKNOWN + operationRef)'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-12', '421', rowTitle('V5-12:421', 'driven: [Verify] optimization choice — comparisonRecord + owner-report fields for the justified faster approach, open measurements stated at their real scope (open row UNKNOWN + operationRef)'), L);
    expectGapTie('V5-12', '421', L);
    const d = await optimizationChoiceDrive();
    if (!d.completeRecord.complete) throw new Error('the full measured comparison record is not complete');
    if (d.choice.chosen !== 'native-batched') throw new Error(`the measured end-to-end choice is not the batched approach: ${d.choice.chosen}`);
    const loser = d.choice.rows.find((r) => r.name === 'native-per-file');
    if (!loser.why.some((w) => /^slower end to end \(/.test(w))) throw new Error(`the loser does not carry the concrete slower-end-to-end observation: ${loser.why.join('; ')}`);
    if (!(d.totalsMs.batched < d.totalsMs['per-file'])) throw new Error(`the batched totals are not actually faster: ${JSON.stringify(d.totalsMs)}`);
    if (d.isolatedRow.status !== 'measured') throw new Error('the isolated-stage tradeoff row is not measured');
    if (d.openRow.status !== 'open' || d.openRow.baseline.value !== 'UNKNOWN' || !d.openRow.baseline.operationRef) throw new Error(`the open measurement is not stated at its real scope: ${JSON.stringify(d.openRow)}`);
    if (!d.gate.allowed) throw new Error(`the optimization gate does not allow the measured choice: ${d.gate.missing.join('; ')}`);
    if (d.time.status !== 'measured' || d.time.result.verdict !== 'faster') throw new Error(`the speed claim is not a measured faster verdict: ${d.time.status}/${d.time.result ? d.time.result.verdict : 'n/a'}`);
    if (!d.ownerReport || d.ownerReport.chosen !== 'native-batched' || !Array.isArray(d.ownerReport.openMeasurements) || d.ownerReport.openMeasurements[0].value !== 'UNKNOWN') throw new Error(`the owner report fields are incomplete: ${JSON.stringify(d.ownerReport)}`);
  });

  it(rowTitle('V5-12:431', 'driven: negative control — partially-implemented comparison (missing parity leg / single-sample baseline / unproven faster option / open gate) must FAIL the discriminating condition — the gate refuses, not passes'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-12', '431', rowTitle('V5-12:431', 'driven: negative control — partially-implemented comparison (missing parity leg / single-sample baseline / unproven faster option / open gate) must FAIL the discriminating condition — the gate refuses, not passes'), L);
    expectGapTie('V5-12', '431', L);
    const d = await optimizationChoiceDrive();
    const n = d.negativeControls;
    if (!n.singleSampleRefused.some((m) => /two recorded runs/.test(m))) throw new Error(`a single-sample baseline was not refused with its named missing piece: ${JSON.stringify(n.singleSampleRefused)}`);
    if (!n.noBottleneckRefused.some((m) => /bottleneck/.test(m))) throw new Error(`an unobserved bottleneck was not refused: ${JSON.stringify(n.noBottleneckRefused)}`);
    if (!n.unprovenFasterRefused.some((w) => /end-to-end proof/.test(w))) throw new Error(`the faster-looking option without end-to-end proof was not refused: ${JSON.stringify(n.unprovenFasterRefused)}`);
    if (n.openGateRecordIncomplete !== true) throw new Error('a comparison record with an open gate was not honestly incomplete');
    const t = d.closurePredicateTeeth;
    if (t.realPasses !== true) throw new Error('the real record does not pass the discriminating closure condition');
    if (t.missingParityFails !== true) throw new Error('a record missing the parity leg did not FAIL the discriminating condition');
    if (t.missingOwnerReportFails !== true) throw new Error('a record missing the owner report did not FAIL the discriminating condition');
  });
});
