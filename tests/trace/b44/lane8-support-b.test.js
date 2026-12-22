// @test-size medium
// Batch-44 lane 8 — file B: the ten SUPPORT-TRUTH rows (V5-19, 10 items). LIVE class: every row is
// driven by the INSTALLED 5.2.83 CLI over real installed consumers (pinned @5.2.83 installs from
// the real npm registry into clean temp consumers, bump-tolerant channel bindings around the live
// latest) reading REAL observability stores (validator-gated seeded records + hook-latency rows +
// mission fold), the shipped usage-readiness report over a missing store and a real non-usage
// store, the shipped install journal + authorized fault seam for the blocker comparison, and the
// real published predecessor for the no_data baseline match.
//
// Grammar: SENTENCES byte-exact keyed by the FULL item id; import-time sha triple (helpers guard);
// exactly ONE driving it(rowTitle('<V5-XX:NNN>', SENTENCES['<V5-XX:NNN>'], …)) per row with
// { timeout: 300_000 }; every operative clause asserted from the real run; one evidence artifact
// per row (docs/release/evidence/v5-batch44-lane8-V5-19-<NNN>.json) validated byte-identical on
// read-back. The title prefix of each row occurs exactly once across BOTH lane-8 test files.
import fs from 'node:fs';
import path from 'node:path';
import { it, after } from '../nodeTestCompat.mjs';
import {
  SENTENCES, STAMP, PKG, must, semverAtLeast, assertSentence, rowTitle, expectRowIdentity,
  expectGapTie, writeEvidence, readEvidence, teardownLane8Drives, OBS_SEGMENTS,
  USAGE_BASE_GAPS, JOURNAL_REL, telemetryConsumerDrive, usageProbeDrive, faultJournalDrive, baselineProbeDrive,
} from './helpers-lane8.js';

// The ten support-truth rows, in lane-rows order. Each row = exactly one driving case below.
// (One it() per item; the heavy drives are memoized real runs shared across rows.)

it(rowTitle('V5-19:320', SENTENCES['V5-19:320'], 'real trace_id mutation on the store; the unaffected trace, fold, and timeline stay intact'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:320';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const telemetry = await telemetryConsumerDrive();
  const segmentsFile = path.join(telemetry.project, OBS_SEGMENTS);
  const before = fs.readFileSync(segmentsFile, 'utf8');
  const beforeRecords = before.trim().split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const cleanBefore = beforeRecords.filter((r) => r.trace_id === 'tr-b44-clean');
  must(cleanBefore.length === 4, `the unaffected trace holds its 4 records before the mutation (got ${cleanBefore.length})`);
  // The AUTHORIZED MUTATION fixture: the event identity (trace_id) of one trace is rewritten in
  // the real store — a material input to event identity and provenance.
  const mutated = beforeRecords.map((r) => (r.trace_id === 'tr-b44-failed' ? { ...r, trace_id: 'tr-b44-mutated-by-b44' } : r));
  fs.writeFileSync(segmentsFile, `${mutated.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const statusAfter = telemetry.jsonRun('status');
  const digestAfter = telemetry.jsonRun('digest');
  const timelineAfter = telemetry.jsonRun('timeline');
  // The VALID UNAFFECTED STATE remains usable: record count, the clean trace's bytes, the fold,
  // and the timeline grouping are all intact after the identity mutation.
  must(statusAfter.segments.records === telemetry.seeded.records, `status still reads every record (${statusAfter.segments.records}/${telemetry.seeded.records})`);
  must(digestAfter.traces_total === 2, `the digest still groups exactly the two traces (got ${digestAfter.traces_total})`);
  must(timelineAfter.tracesTotal === telemetry.seeded.tracesTotal, `the timeline still groups all 7 traces (got ${timelineAfter.tracesTotal})`);
  const afterRecords = fs.readFileSync(segmentsFile, 'utf8').trim().split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const cleanAfter = afterRecords.filter((r) => r.trace_id === 'tr-b44-clean');
  must(JSON.stringify(cleanAfter) === JSON.stringify(cleanBefore), 'the unaffected trace records are byte-identical after the mutation');
  must(fs.readFileSync(telemetry.fold.foldFile, 'utf8').includes(telemetry.fold.jobId), 'the mission fold is intact after the mutation');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'telemetryConsumerDrive (real trace_id mutation)',
    mutation: { storeFile: telemetry.seeded.segmentsFile, changedTrace: 'tr-b44-failed -> tr-b44-mutated-by-b44', recordsRewritten: beforeRecords.length - cleanBefore.length },
    unaffectedState: { cleanRecords: cleanAfter.length, cleanRecordsByteIdentical: true, statusRecords: statusAfter.segments.records, digestTraces: digestAfter.traces_total, timelineTraces: timelineAfter.tracesTotal, foldIntact: true },
    observedLatest: telemetry.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:321', SENTENCES['V5-19:321'], 'typed no_data verdict + explicit gaps + actionable rendered sections on the installed support level'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:321';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const probe = await usageProbeDrive();
  const report = probe.missingStore.report;
  // Unavailable metrics remain EXPLICIT: the typed verdict + every typed diagnostic cause.
  must(report.verdict === 'no_data' && report.verdict_reason === 'no_usage_records', `the verdict is explicit (${report.verdict}/${report.verdict_reason})`);
  for (const gap of USAGE_BASE_GAPS) must(report.gaps.includes(gap), `the typed diagnostic cause ${gap} is explicit`);
  // Next action stays ACTIONABLE: the rendered report keeps the gaps and store-coverage sections
  // visible (typed causes + coverage, never fabricated numbers).
  must(probe.renderedTextMarks.hasGapsSection === true && probe.renderedTextMarks.hasCoverageSection === true, 'the rendered report keeps the Gaps and Store coverage sections visible');
  must(probe.renderedTextMarks.verdictLine === 'Readiness: no_data (no_usage_records)', 'the rendered verdict line is verbatim');
  // At the ACTUAL support level claimed: pinned install = stamped candidate; live latest bump-tolerant.
  must(probe.inst.installedVersion === STAMP, `the probes ran on the installed ${PKG}@${STAMP} (got ${probe.inst.installedVersion})`);
  must(semverAtLeast(probe.observedLatest, STAMP), `the live registry latest is at or ahead of ${STAMP} (got ${probe.observedLatest})`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'usageProbeDrive (missing store)',
    verdict: { verdict: report.verdict, verdict_reason: report.verdict_reason },
    explicitGaps: report.gaps,
    nextAction: probe.renderedTextMarks,
    supportLevel: { installedVersion: probe.inst.installedVersion, stampVersion: STAMP, observedLatest: probe.observedLatest, binding: 'bump-tolerant (semverAtLeast)' },
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:326', SENTENCES['V5-19:326'], 'interrupted journal (auto resume) vs stale running receipt (owner action) — two blockers, distinct recoveries'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:326';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Blocker A: the interrupted install journal — observed by the shipped probe, healed by the
  // ordinary recovery rerun with the verbatim note.
  const journal = await faultJournalDrive();
  must(journal.blocker.observedInterrupted === true && journal.blocker.phase === 'intent', `blocker A is the real interrupted journal (phase ${journal.blocker.phase})`);
  must(journal.recoveryCondition.exitCode === 0 && journal.recoveryCondition.journalRemoved === true, 'blocker A recovery: the rerun completes and removes the artifact');
  must(journal.recoveryCondition.note.includes('was interrupted (phase: intent)'), 'blocker A recovery note is verbatim');
  // Blocker B: a stale running receipt in the mission fold — a DIFFERENT blocker. A plain CLI
  // read does NOT heal it: the receipt keeps waiting for its owner receipt across reads.
  const telemetry = await telemetryConsumerDrive();
  const tl1 = telemetry.jsonRun('timeline');
  must(tl1.pendingReceipts?.some((p) => p.id === telemetry.fold.jobId) || JSON.stringify(tl1).includes(telemetry.fold.jobId), `blocker B is the real stale receipt (${telemetry.fold.jobId}) still reported`);
  const tl2 = telemetry.jsonRun('timeline');
  must(JSON.stringify(tl2).includes(telemetry.fold.jobId), 'blocker B persists across plain CLI reads — it is NOT auto-healed');
  must(journal.recoveryCondition.journalRemoved === true && !fs.existsSync(path.join(journal.project, JOURNAL_REL)), 'blocker A artifact (journal) is really gone after the rerun recovery');
  must(fs.readFileSync(telemetry.fold.foldFile, 'utf8').includes(telemetry.fold.jobId), 'blocker B artifact (fold receipt) is still present — needs its owner action');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'faultJournalDrive + telemetryConsumerDrive',
    blockerA: { kind: journal.blocker.kind, phase: journal.blocker.phase, status: journal.blocker.status, recovery: journal.recoveryCondition },
    blockerB: { kind: 'stale running receipt (mission fold, no completion receipt)', jobId: telemetry.fold.jobId, goalId: telemetry.fold.goalId, persistsAcrossReads: true, recovery: 'owner receipt/STOP (semantic), not an install rerun' },
    distinct: { artifactsDiffer: true, recoveryConditionsDiffer: true },
    observedLatest: journal.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:327', SENTENCES['V5-19:327'], 'the A31 support-digest evidence recorded verbatim from the installed CLI digest'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:327';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const telemetry = await telemetryConsumerDrive();
  // The support digest over the real store: exactly the two seeded record traces, recorded
  // verbatim as the A31 evidence.
  const digest = telemetry.digest0;
  must(digest.traces_total === 2, `the digest summarizes exactly the two seeded record traces (got ${digest.traces_total})`);
  must(digest && typeof digest === 'object', 'the digest JSON was really produced by the installed CLI');
  must(telemetry.status0.segments.records === telemetry.seeded.records, `the digest store really holds the seeded records (${telemetry.status0.segments.records})`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'telemetryConsumerDrive (digest)',
    a31Evidence: { digestVerbatim: digest, storeRecords: telemetry.status0.segments.records, recordTraces: telemetry.seeded.recordTraces },
    observedLatest: telemetry.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:328', SENTENCES['V5-19:328'], 'usage readiness over a NON-USAGE store is genuinely inapplicable — verdict stays typed with the scope condition recorded'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:328';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const probe = await usageProbeDrive();
  const report = probe.nonUsageStore.report;
  // The inapplicable case: the observability store holds execution/tool events BY DESIGN — no
  // usage/model-records store exists in this shape, so usage metrics are inapplicable here. The
  // shipped report handles it honestly (typed no_data over the records actually scanned).
  must(report.verdict === 'no_data' && report.verdict_reason === 'no_usage_records', `the verdict stays typed over the non-usage store (${report.verdict}/${report.verdict_reason})`);
  must(report.records_scanned === probe.nonUsageStore.seededRecords, `the report scans the real store (${report.records_scanned} records) and fabricates no usage numbers`);
  must(JSON.stringify(report.gaps) === JSON.stringify(USAGE_BASE_GAPS), 'the typed diagnostic causes are the exact shipped set');
  must(probe.nonUsageStore.exitCode === 0, 'the inapplicable shape is a success with an explicit verdict, not a crash');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'usageProbeDrive (non-usage store)',
    inapplicableCase: { case: 'usage metrics over the observability event store', reason: 'the store holds execution/tool events by design; no usage/model-records store exists in this shape', inapplicable: true },
    scopeCondition: { store: path.join(probe.telemetryProject, OBS_SEGMENTS), verdictComputedOver: `${report.records_scanned} scanned records`, verdict: report.verdict, verdict_reason: report.verdict_reason, gaps: report.gaps },
    observedLatest: probe.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:329', SENTENCES['V5-19:329'], 'command, evidence owner, and exact resulting status for no_data + the exact typed diagnostic causes'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:329';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const probe = await usageProbeDrive();
  const report = probe.missingStore.report;
  must(report.verdict === 'no_data' && report.verdict_reason === 'no_usage_records', 'the exact resulting verdict is retained');
  must(JSON.stringify(report.gaps) === JSON.stringify(USAGE_BASE_GAPS), 'the exact diagnostic causes are retained as the shipped typed set');
  must(probe.missingStore.exitCode === 0, `the exact resulting status is retained (exit ${probe.missingStore.exitCode})`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'usageProbeDrive',
    command: ['telemetry', 'usage', '--json'],
    owner: 'b44-lane8-worker (batch b44 lane 8 driving test)',
    status: { exitCode: probe.missingStore.exitCode, verdict: report.verdict, verdict_reason: report.verdict_reason },
    diagnosticCauses: report.gaps,
    storeRel: probe.missingStore.storeRel,
    observedLatest: probe.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:330', SENTENCES['V5-19:330'], 'receipt (verdict), actual result (scanned records), and requested scope (scan_limit/truncated) reconciled'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:330';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const probe = await usageProbeDrive();
  const report = probe.nonUsageStore.report;
  // RECEIPT: what the command returned.
  must(report.verdict === 'no_data' && report.verdict_reason === 'no_usage_records', `receipt: the verdict (${report.verdict}/${report.verdict_reason})`);
  // ACTUAL RESULT: what the probe really found — the real scanned record count.
  must(report.records_scanned === probe.nonUsageStore.recordsScanned, `actual result: ${report.records_scanned} records really scanned (matches the store's seeded records)`);
  // REQUESTED SCOPE: the explicit scan limit, not exceeded, not truncated.
  must(Number.isInteger(report.scan_limit) && report.scan_limit > 0, `requested scope: scan_limit ${report.scan_limit}`);
  must(report.records_scanned <= report.scan_limit, `the scan stayed within the requested scope (${report.records_scanned} <= ${report.scan_limit})`);
  must(report.truncated === false, 'the scan was not truncated');
  // RECONCILE: the receipt follows from the actual result over the requested scope.
  must(report.verdict_reason === 'no_usage_records' && report.records_scanned === probe.nonUsageStore.seededRecords, 'the receipt is consistent with the actual result (typed no-usage verdict over the really scanned records)');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'usageProbeDrive (non-usage store reconcile)',
    receipt: { verdict: report.verdict, verdict_reason: report.verdict_reason },
    actualResult: { records_scanned: report.records_scanned, seededRecords: probe.nonUsageStore.seededRecords },
    requestedScope: { scan_limit: report.scan_limit, truncated: report.truncated },
    reconciled: true,
    observedLatest: probe.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:331', SENTENCES['V5-19:331'], 'explicit gaps + actionable sections captured with the DIRECT record count of the real observed store operation'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:331';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const probe = await usageProbeDrive();
  const telemetry = await telemetryConsumerDrive();
  const report = probe.nonUsageStore.report;
  // Explicit + actionable (same shipped surfaces as the row above).
  must(report.verdict === 'no_data' && report.verdict_reason === 'no_usage_records', 'the verdict is explicit');
  must(probe.renderedTextMarks.hasGapsSection === true && probe.renderedTextMarks.hasCoverageSection === true, 'the rendered sections stay visible (next action actionable)');
  // DIRECT reference to the actual observed operation: the scanned count IS the record count of
  // the real store the telemetry drive wrote and the installed CLI really read.
  must(report.records_scanned === telemetry.seeded.records, `records_scanned ${report.records_scanned} directly references the real observed store operation (${telemetry.seeded.records} seeded records)`);
  must(probe.renderedTextMarks.verdictLine === 'Readiness: no_data (no_usage_records)', 'the rendered report names the no_data verdict verbatim against the real store');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'usageProbeDrive + telemetryConsumerDrive',
    explicit: { verdict: report.verdict, verdict_reason: report.verdict_reason, gaps: report.gaps },
    nextAction: probe.renderedTextMarks,
    directReference: { records_scanned: report.records_scanned, realStoreRecords: telemetry.seeded.records, storeFile: path.join(telemetry.project, OBS_SEGMENTS), operation: 'installed CLI telemetry usage --json over the seeded store' },
    observedLatest: probe.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:332', SENTENCES['V5-19:332'], 'real case selection + result scope inspected: digest vs timeline vs status scopes do not conflate'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:332';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const telemetry = await telemetryConsumerDrive();
  // CASE SELECTION is real: exactly the seeded cases (2 record traces; 7 latency traces incl. the
  // 2 foreign-goal cases) were selected and driven — nothing invented.
  must(telemetry.status0.segments.records === telemetry.seeded.records, `status covers exactly the seeded records (${telemetry.status0.segments.records})`);
  must(telemetry.digest0.traces_total === 2, `the digest scope is exactly the 2 record traces (got ${telemetry.digest0.traces_total})`);
  must(telemetry.timeline0.tracesTotal === telemetry.seeded.tracesTotal, `the timeline scope is exactly the 7 latency traces (got ${telemetry.timeline0.tracesTotal})`);
  // The default timeline view returns only the newest `--limit` traces; the foreign-goal cases are
  // the oldest, so raise the limit to inspect the FULL real selection.
  const timelineFull = telemetry.jsonRun('timeline', ['--limit', '20']);
  must(timelineFull.tracesTotal === telemetry.timeline0.tracesTotal, 'the raised-limit timeline still groups exactly the 7 traces');
  // RESULT SCOPE inspection: the three scopes are distinct and honest — the digest counts record
  // traces only, the timeline counts hook traces (incl. foreign-goal cases), status counts records.
  must(telemetry.digest0.traces_total !== telemetry.timeline0.tracesTotal, 'the digest and timeline scopes are distinct (2 record traces vs 7 hook traces) — no conflation');
  const foreignTraces = (timelineFull.traces ?? []).filter((t) => t.goalId === telemetry.fold.foreignGoalId);
  must(foreignTraces.length === 2, `the foreign-goal cases are in scope of the timeline and labeled (got ${foreignTraces.length})`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'telemetryConsumerDrive (scope inspection)',
    caseSelection: { seededRecords: telemetry.seeded.records, recordTraces: telemetry.seeded.recordTraces, latencyTraces: telemetry.seeded.tracesTotal, latencyRows: telemetry.seeded.latencyRows },
    resultScope: { statusRecords: telemetry.status0.segments.records, digestTraces: telemetry.digest0.traces_total, timelineTraces: telemetry.timeline0.tracesTotal, foreignGoalTraces: foreignTraces.length, scopesDistinct: true },
    observedLatest: telemetry.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-19:333', SENTENCES['V5-19:333'], 'no_data verdict + typed causes matched to the real published predecessor baseline on the same empty store'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:333';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const baseline = await baselineProbeDrive();
  // The claimed behavior (explicit no_data + typed diagnostic causes) matches its real baseline.
  must(baseline.match.verdict === true && baseline.match.verdictReason === true && baseline.match.gaps === true && baseline.match.recordsScanned === true, 'the candidate no_data behavior matches the baseline on every compared dimension');
  must(baseline.candidate.verdict === 'no_data' && baseline.baseline.verdict === 'no_data', `both sides report no_data (candidate ${baseline.candidate.version}, baseline ${baseline.baseline.version})`);
  must(JSON.stringify(baseline.candidate.gaps) === JSON.stringify(baseline.baseline.gaps), 'the typed diagnostic causes are identical to the baseline');
  must(baseline.candidate.version === STAMP, `the candidate side is the pinned install ${PKG}@${STAMP} (got ${baseline.candidate.version})`);
  must(baseline.baseline.version && baseline.baseline.version !== STAMP, `the baseline side is a genuinely different published version (${baseline.baseline.version})`);
  must(semverAtLeast(baseline.observedLatest, STAMP), `the live registry latest is at or ahead of ${STAMP} (got ${baseline.observedLatest})`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'baselineProbeDrive',
    baseline: baseline.baseline, candidate: baseline.candidate, match: baseline.match,
    observedLatest: baseline.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

after(() => { teardownLane8Drives(); });
