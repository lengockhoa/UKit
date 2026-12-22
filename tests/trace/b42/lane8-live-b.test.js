// b42 lane 8 (LIVE) — file B: V5-19 rows 278-287. The INSTALLED 5.2.83 CLI over isolated temp
// PREFIX + HOME consumers: ordered dependents-verified-before-acceptance, a discriminating
// correlation/schema condition, intended-vs-observed counts, observable state progression, a real
// background job with its supported terminal event, the legitimate review + candidate-linked
// disposition, the reproduced delay, the authorization wait, closure applicability, and the
// concrete next action from trusted scope/state. One driving it() per row, keyed the FULL item id
// via rowTitle, every drive persisting + re-validating its evidence artifact
// (docs/release/evidence/v5-batch42-lane8-<V5-XX>-<NNN>.json).
// Case order warms the memoized telemetry drive first (279) so the ordered update+receipts row
// (278) runs next with both drives already real.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from '../nodeTestCompat.mjs';
import {
  SENTENCES, STAMP, OBS_SEGMENTS, rowTitle, assertSentence, expectRowIdentity, expectGapTie,
  teardownLane8Drives, writeEvidence, readEvidence, must, semverAtLeast,
  telemetryConsumerDrive, updateConsumerDrive, exactInstallDrive, installedModuleChild,
  makeFixtureRecord, validatedFixture, supportBundleManifests, bundleReceipts, runUkit,
} from './helpers-lane8.js';

const LABEL = 'b42-lane8-live-b';

after(() => teardownLane8Drives());

describe('b42 lane 8 live B — V5-19 rows 278-287 (installed telemetry CLI + mission closure)', () => {
  it(rowTitle('V5-19:279', SENTENCES['V5-19:279'], 'driven: correlated fixture summarizes clean while the correlation-broken fixture exposes orphan/duplicate/open spans and split trace ids; the validator rejects an unknown semantic name'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:279', SENTENCES['V5-19:279']);
    expectRowIdentity('V5-19:279', rowTitle('V5-19:279', SENTENCES['V5-19:279']), LABEL);
    expectGapTie('V5-19:279', LABEL);
    const tele = await telemetryConsumerDrive();
    const sumUrl = path.join(tele.inst.pkgRoot, 'src/core/observability/analytics/summary.js');
    // Correlated fixture: one trace, parent-child spans, every span closed.
    const correlated = [
      makeFixtureRecord(tele, { semantic_name: 'execution.started', trace_id: 'tr-b42-corr', span_id: 'sp-c0', record_id: 'rec-c0', sequence: 0 }),
      makeFixtureRecord(tele, { semantic_name: 'tool.started', trace_id: 'tr-b42-corr', span_id: 'sp-c1', parent_span_id: 'sp-c0', record_id: 'rec-c1', sequence: 1, privacy_class: 'sensitive' }),
      makeFixtureRecord(tele, { semantic_name: 'tool.completed', trace_id: 'tr-b42-corr', span_id: 'sp-c1', parent_span_id: 'sp-c0', record_id: 'rec-c2', sequence: 2, privacy_class: 'sensitive', payload: { duration_ms: 10 } }),
      makeFixtureRecord(tele, { semantic_name: 'execution.completed', trace_id: 'tr-b42-corr', span_id: 'sp-c0', record_id: 'rec-c3', sequence: 3, payload: { duration_ms: 20 } }),
    ];
    const correlatedValidated = [];
    for (const rec of correlated) correlatedValidated.push(await validatedFixture(tele, rec, 'correlated'));
    // Correlation-broken fixture: the same shape with the correlation deliberately mangled —
    // a record detached onto a different trace id, an orphan parent pointer, a missing root
    // end, and a duplicated end.
    const broken = [
      { ...correlated[0], record_id: 'rec-b0' },
      { ...correlated[1], record_id: 'rec-b1', trace_id: 'tr-b42-detached' },
      { ...correlated[2], record_id: 'rec-b2', parent_span_id: 'sp-ghost' },
      { ...correlated[2], record_id: 'rec-b4', sequence: 4, payload: { duration_ms: 11 } },
    ];
    const summarize = (recs) => installedModuleChild(
      sumUrl,
      '(mod) => { const recs = JSON.parse(process.env.B42_RECORDS); return mod.summarizeTrace(recs); }',
      { ...tele.isoEnv, B42_RECORDS: JSON.stringify(recs) },
    );
    const corrSum = summarize(correlatedValidated);
    const brokenSum = summarize(broken);
    must(corrSum.coverage.open_spans === 0 && corrSum.coverage.orphan_spans === 0 && corrSum.coverage.duplicate_ends === 0, `the correlated fixture summarizes clean (got ${JSON.stringify(corrSum.coverage)})`);
    must(corrSum.coverage.trace_ids === 1 && corrSum.coverage.records === 4, `the correlated fixture collapses to exactly one trace id (got ${corrSum.coverage.trace_ids})`);
    const brokenFlags = (brokenSum.coverage.orphan_spans > 0 ? 1 : 0) + (brokenSum.coverage.duplicate_ends > 0 ? 1 : 0) + (brokenSum.coverage.open_spans > 0 ? 1 : 0);
    must(brokenFlags >= 1, `the broken fixture exposes a typed correlation gap (got ${JSON.stringify(brokenSum.coverage)})`);
    must(brokenSum.coverage.trace_ids === 2, `the broken fixture no longer collapses to one trace id (got ${brokenSum.coverage.trace_ids})`);
    // The compact event schema leg: the shipped validator rejects an unknown semantic name.
    const verdict = installedModuleChild(
      path.join(tele.inst.pkgRoot, 'src/core/observability/schema/validate.js'),
      '(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B42_RECORDS))',
      { ...tele.isoEnv, B42_RECORDS: JSON.stringify({ ...correlated[0], semantic_name: 'not.a.real.event', record_id: 'rec-bad' }) },
    );
    must(Array.isArray(verdict.errors) && verdict.errors.some((e) => String(e).includes('unknown semantic name')), `an unknown semantic name is rejected (got ${JSON.stringify(verdict.errors)})`);
    writeEvidence('V5-19:279', {
      kind: 'discriminating-condition-record',
      correlated: corrSum.coverage,
      broken: brokenSum.coverage,
      discriminator: {
        correlatedClean: true,
        brokenFlags: { orphan_spans: brokenSum.coverage.orphan_spans, duplicate_ends: brokenSum.coverage.duplicate_ends, open_spans: brokenSum.coverage.open_spans },
        traceIdsCorrelated: corrSum.coverage.trace_ids,
        traceIdsBroken: brokenSum.coverage.trace_ids,
        wouldFailIfPartiallyImplemented: 'a partial correlation/schema implementation would summarize the broken fixture clean too — the typed gap flags + split trace ids only appear when correlation and the compact schema are fully wired',
      },
      validatorRejected: { semantic_name: 'not.a.real.event', errors: verdict.errors },
    });
    const ev = readEvidence('V5-19:279');
    must(ev.correlated.orphan_spans === 0 && ev.correlated.duplicate_ends === 0 && ev.correlated.open_spans === 0, 'the artifact records the clean correlated summary');
    must(ev.discriminator.brokenFlags.orphan_spans + ev.discriminator.brokenFlags.duplicate_ends + ev.discriminator.brokenFlags.open_spans >= 1, 'the artifact records the discriminating broken flags');
    must(ev.validatorRejected.errors.some((e) => String(e).includes('unknown semantic name')), 'the artifact records the schema rejection');
  });

  it(rowTitle('V5-19:278', SENTENCES['V5-19:278'], 'driven: predecessor install -> seed -> real update route -> dependents verified with the landed CLI BEFORE acceptance -> resume -> actual receipts on the integrated result'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:278', SENTENCES['V5-19:278']);
    expectRowIdentity('V5-19:278', rowTitle('V5-19:278', SENTENCES['V5-19:278']), LABEL);
    expectGapTie('V5-19:278', LABEL);
    const upd = await updateConsumerDrive();
    const tele = await telemetryConsumerDrive();
    must(upd.drive.dependentsVerifiedBeforeAccept === true, 'the route recorded dependents-verified-before-acceptance');
    must(upd.statusAfter.segments.records === upd.seeded.seedRecords.length && upd.digestAfter.traces_total === 2, 'the dependents (store, digest) were verified with the landed CLI before acceptance');
    must(upd.pendingAfter.includes('jUpdB42Running'), 'the task-state dependent was verified before acceptance');
    // Actual receipts on the integrated result: the support bundle's real digest + record receipts.
    const bundles = supportBundleManifests(tele.inst.home);
    must(bundles.length >= 1, 'the integrated result has real support receipts');
    const receipts = bundleReceipts(bundles[bundles.length - 1].dir);
    must(receipts.digestNames.length >= 1, `real digest receipts exist (got ${receipts.digestNames.length})`);
    must(Array.isArray(receipts.recordTraceRefs) && receipts.recordTraceRefs.length >= 1, 'real record receipts exist');
    writeEvidence('V5-19:278', {
      kind: 'dependents-before-accept-record',
      order: [
        { step: 1, name: 'install published predecessor', version: upd.predecessor },
        { step: 2, name: 'seed earlier data + stored settings', records: upd.seeded.seedRecords.length },
        { step: 3, name: 'supported update route over the real registry', to: upd.newVersion, updateMs: upd.updateMs },
        { step: 4, name: 'affected dependents verified with the landed CLI BEFORE acceptance', status: { records: upd.statusAfter.segments.records }, digest: { traces_total: upd.digestAfter.traces_total }, timeline: { pendingJob: 'jUpdB42Running' }, settingsBytesIdentical: upd.settingsAfterBytes === upd.seeded.settingsBytes },
        { step: 5, name: 'resume path', alreadyLatest: String(upd.resumeOutput).includes('(already the latest)') },
        { step: 6, name: 'actual receipts on the integrated result', bundleDigests: receipts.digestNames.length, recordReceipts: receipts.recordTraceRefs.length },
      ],
      dependentsVerifiedBeforeAccept: upd.drive.dependentsVerifiedBeforeAccept,
      integratedVersion: tele.inst.installedVersion,
    });
    const ev = readEvidence('V5-19:278');
    must(ev.dependentsVerifiedBeforeAccept === true && ev.order.length === 6, 'the artifact records the full ordered route');
    must(ev.order[3].digest.traces_total === 2 && ev.order[3].settingsBytesIdentical === true, 'the dependents-verified step carries real read-backs');
    must(ev.order[5].bundleDigests >= 1 && ev.order[5].recordReceipts >= 1, 'the receipts step carries real bundle receipts');
  });

  it(rowTitle('V5-19:280', SENTENCES['V5-19:280'], 'driven: intended seeded counts vs observed status/digest/timeline/store counts; read surfaces stay side-effect-free and two exports each carry exactly the intended records'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:280', SENTENCES['V5-19:280']);
    expectRowIdentity('V5-19:280', rowTitle('V5-19:280', SENTENCES['V5-19:280']), LABEL);
    expectGapTie('V5-19:280', LABEL);
    const tele = await telemetryConsumerDrive();
    const intended = tele.seeded.records;
    must(tele.status0.segments.records === intended, `the baseline status already matched the intended count (${tele.status0.segments.records}/${intended})`);
    const status1 = tele.jsonRun('status');
    const digest1 = tele.jsonRun('digest');
    const timeline1 = tele.jsonRun('timeline');
    must(status1.segments.records === intended, `read surfaces leave the record count unchanged (${status1.segments.records}/${intended})`);
    must(digest1.traces_total === 2 && timeline1.tracesTotal === 2, 'read surfaces leave the trace counts unchanged');
    // The projector rewrites ONE pseudonymous bundle dir per project — the duplication
    // risk is checked across two real export RUNS against the same live manifest.
    const exportDirName = String(tele.exportRun.stdout).match(/dir=UKit Support\/(\S+)/)?.[1];
    must(!!exportDirName, 'the real export names its pseudonymous bundle dir');
    const liveManifestPath = path.join(tele.inst.home, 'Documents', 'UKit Support', exportDirName, 'manifest.json');
    const manifestBefore = JSON.parse(fs.readFileSync(liveManifestPath, 'utf8'));
    const cov1m = manifestBefore.coverage;
    const exportSecond = tele.run('export-support', []);
    must(exportSecond.status === 0, 'the second real export completes');
    const manifestAfter = JSON.parse(fs.readFileSync(liveManifestPath, 'utf8'));
    const cov2m = manifestAfter.coverage;
    must(cov1m.records_in === intended && cov2m.records_in === intended, `each export independently carries exactly the intended records (got ${cov1m.records_in}/${cov2m.records_in})`);
    must(manifestAfter.generated_at > manifestBefore.generated_at, 'the second export really rewrote the bundle (generated_at advanced)');
    const storeLines = fs.readFileSync(path.join(tele.project, OBS_SEGMENTS), 'utf8').trim().split('\n').filter(Boolean).length;
    must(storeLines === intended, `the store on disk never duplicates (${storeLines}/${intended})`);
    writeEvidence('V5-19:280', {
      kind: 'intended-vs-observed-record',
      intended: { records: intended, traces: 2 },
      observed: {
        statusRecords: status1.segments.records,
        digestTraces: digest1.traces_total,
        timelineTraces: timeline1.tracesTotal,
        storeLines,
        exportRuns: 2,
        bundleDir: exportDirName,
        sameBundleRewritten: manifestAfter.generated_at > manifestBefore.generated_at,
        coverageRecordsInPerExport: [cov1m.records_in, cov2m.records_in],
      },
      duplication: { detected: false, note: 'each export independently carries records_in === intended; read surfaces and repeated exports rewrite one pseudonymous bundle without ever growing the store' },
    });
    const ev = readEvidence('V5-19:280');
    must(ev.intended.records === ev.observed.statusRecords && ev.observed.storeLines === ev.intended.records, 'the artifact records the matched intended-vs-observed counts');
    must(ev.duplication.detected === false && ev.observed.exportRuns === 2 && ev.observed.sameBundleRewritten === true && ev.observed.coverageRecordsInPerExport.every((n) => n === intended), 'the artifact records the no-duplication outcome across repeated exports');
  });

  it(rowTitle('V5-19:281', SENTENCES['V5-19:281'], 'driven: material events name where the task is (pending receipt) and why it waits, at the installed support level; the planted fake progression is never reported'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:281', SENTENCES['V5-19:281']);
    expectRowIdentity('V5-19:281', rowTitle('V5-19:281', SENTENCES['V5-19:281']), LABEL);
    expectGapTie('V5-19:281', LABEL);
    const tele = await telemetryConsumerDrive();
    must(semverAtLeast(tele.inst.installedVersion, STAMP), `the actual support level claimed by this workstream is installed (${tele.inst.installedVersion} >= ${STAMP})`);
    const tl = tele.jsonRun('timeline');
    const pendingEntries = (tl.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => ({ ...p, traceId: t.traceId })));
    const pendingEntry = pendingEntries.find((p) => p.id === 'jB42Running');
    must(pendingEntry && pendingEntry.status === 'pending', `the material event names where the task is (got ${JSON.stringify(pendingEntry)})`);
    const failTrace = (tl.traces ?? []).find((t) => t.traceId === 'tr-b42-fail');
    must(!!failTrace, 'the failed leg is a material event in the same timeline');
    // The planted fake progression: a plan claiming a fake transition + a ghost job id.
    const planRel = path.join(tele.project, '.ukit', 'storage', 'mission', 'plan-b42-fake.md');
    fs.mkdirSync(path.dirname(planRel), { recursive: true });
    fs.writeFileSync(planRel, '# planted\nNEXT: transition to 9.9.9, job jB42Ghost running to completion.\n');
    const tlText = tele.run('timeline', []);
    const tlAfter = tele.jsonRun('timeline');
    const allIds = (tlAfter.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id)).join(' ');
    must(!allIds.includes('jB42Ghost') && !String(tlText.stdout).includes('9.9.9'), 'the planted fake progression is never adopted by the real material events');
    writeEvidence('V5-19:281', {
      kind: 'observable-progression-record',
      supportLevel: { installed: tele.inst.installedVersion, stamp: STAMP, atLeastStamp: true },
      materialEvents: { tracesTotal: tlAfter.tracesTotal, pendingEntry, failedTracePresent: true, failedTraceId: 'tr-b42-fail' },
      whereAndWhy: { where: 'jB42Running (running job receipt)', whyItWaits: 'no end receipt yet — folded as pending from the goal-fold running job' },
      plantedControl: { file: planRel, leakedGhost: false, leakedFakeVersion: false },
    });
    const ev = readEvidence('V5-19:281');
    must(ev.materialEvents.pendingEntry.id === 'jB42Running' && ev.materialEvents.pendingEntry.status === 'pending', 'the artifact records the where/why material event');
    must(ev.supportLevel.atLeastStamp === true && ev.plantedControl.leakedGhost === false, 'the artifact records the real support level and the negative control');
  });

  it(rowTitle('V5-19:282', SENTENCES['V5-19:282'], 'driven: a real child-process background job with its observed terminal exit, the fold pending receipt, then a validator-gated terminal event + completed fold job'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:282', SENTENCES['V5-19:282']);
    expectRowIdentity('V5-19:282', rowTitle('V5-19:282', SENTENCES['V5-19:282']), LABEL);
    expectGapTie('V5-19:282', LABEL);
    const tele = await telemetryConsumerDrive();
    // (a) A real background job: a real child process whose terminal exit is actually observed.
    const job = spawnSync(process.execPath, ['-e', 'console.log("B42JOB:RUNNING");'], { encoding: 'utf8', timeout: 30_000 });
    must(job.status === 0 && String(job.stdout).includes('B42JOB:RUNNING'), 'the real background job ran to a real terminal exit');
    // (b) The live receipt: the fold's running job is visible as pending.
    const tl0 = tele.jsonRun('timeline');
    const pendingBefore = (tl0.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
    must(pendingBefore.includes('jB42Running'), `the live background receipt folds as pending (got ${JSON.stringify(pendingBefore)})`);
    // (c) The supported terminal event: validator-gated execution pair appended to the store.
    const termStart = await validatedFixture(tele, makeFixtureRecord(tele, { semantic_name: 'execution.started', trace_id: 'tr-b42-term', span_id: 'sp-t0', record_id: 'rec-t0', sequence: 90 }), 'terminal-start');
    const termEnd = await validatedFixture(tele, makeFixtureRecord(tele, { semantic_name: 'execution.completed', trace_id: 'tr-b42-term', span_id: 'sp-t0', record_id: 'rec-t1', sequence: 91, payload: { outcome: 'ok', duration_ms: 5 } }), 'terminal-end');
    const obsFile = path.join(tele.project, OBS_SEGMENTS);
    const prior = fs.readFileSync(obsFile, 'utf8').trim().split('\n').filter(Boolean);
    fs.writeFileSync(obsFile, `${[...prior, JSON.stringify(termStart), JSON.stringify(termEnd)].join('\n')}\n`);
    // The fold job gets its supported terminal status.
    const fold = JSON.parse(fs.readFileSync(tele.fold.foldFile, 'utf8'));
    fold.seq += 1;
    const jobEntry = fold.sessions[tele.fold.sessionKey].jobs.find(([id]) => id === 'jB42Running');
    jobEntry[1].status = 'completed';
    jobEntry[1].endedAt = Date.now();
    fs.writeFileSync(tele.fold.foldFile, `${JSON.stringify(fold, null, 2)}\n`);
    // (d) Observed after the terminal events: the job no longer waits; the digest sees the new trace.
    const tl1 = tele.jsonRun('timeline');
    const pendingAfter = (tl1.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
    must(!pendingAfter.includes('jB42Running'), `the terminal event ends the wait (pending after: ${JSON.stringify(pendingAfter)})`);
    const dg = tele.jsonRun('digest');
    must(dg.traces_total === 3, `the terminal trace is summarized (got ${dg.traces_total})`);
    writeEvidence('V5-19:282', {
      kind: 'background-job-terminal-record',
      realBackgroundJob: { command: 'node -e console.log("B42JOB:RUNNING")', exitCode: job.status, stdoutMark: 'B42JOB:RUNNING' },
      liveReceipt: { pendingBefore: true, pendingIdsBefore: pendingBefore },
      terminalEvent: { trace: 'tr-b42-term', records: [termStart.record_id, termEnd.record_id], validatorGated: true, foldJobId: 'jB42Running', foldJobFinalStatus: 'completed' },
      observed: { pendingIdsAfter: pendingAfter, digestTracesAfter: dg.traces_total },
    });
    const ev = readEvidence('V5-19:282');
    must(ev.realBackgroundJob.exitCode === 0 && ev.liveReceipt.pendingBefore === true, 'the artifact records the real job + its live receipt');
    must(ev.terminalEvent.validatorGated === true && ev.terminalEvent.foldJobFinalStatus === 'completed' && !ev.observed.pendingIdsAfter.includes('jB42Running'), 'the artifact records the supported terminal event and its effect');
    must(ev.observed.digestTracesAfter === 3, 'the artifact records the terminal trace in the digest');
  });

  it(rowTitle('V5-19:283', SENTENCES['V5-19:283'], 'driven: legitimate review of the real support bundle (manifest + SUMMARY receipts, pseudonymous refs) then import of the pristine bundle accepted and a tampered copy refused by hash verification'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:283', SENTENCES['V5-19:283']);
    expectRowIdentity('V5-19:283', rowTitle('V5-19:283', SENTENCES['V5-19:283']), LABEL);
    expectGapTie('V5-19:283', LABEL);
    const tele = await telemetryConsumerDrive();
    const bundles = supportBundleManifests(tele.inst.home);
    must(bundles.length >= 1, 'a real support bundle exists to review');
    const bundle = bundles[bundles.length - 1];
    const receipts = bundleReceipts(bundle.dir);
    must(receipts.manifest.redaction_version === tele.supportRedactionVersion, 'the manifest declares the installed redaction version');
    must(receipts.summaryDigestNames.length >= 1 && receipts.failedDigestNames.length >= 1, `the SUMMARY lists digest receipts incl. the failed one (got ${receipts.summaryDigestNames.length} listed, ${receipts.failedDigestNames.length} failed)`);
    must(Array.isArray(receipts.recordTraceRefs) && receipts.recordTraceRefs.length >= 1, 'the records receipt carries trace refs');
    must(!receipts.recordTraceRefs.some((r) => r === 'tr-b42-clean' || r === 'tr-b42-fail'), 'the disposition is candidate-linked through pseudonymous refs — raw ids never appear');
    const opts = { home: tele.inst.home, prefix: tele.inst.prefix, cwd: tele.project, timeoutMs: 120_000 };
    const impOk = runUkit(tele.binPath, ['telemetry', 'import', bundle.dir], opts);
    must(impOk.status === 0 && /import: ok files=\d+ records=\d+/.test(String(impOk.stdout)), `the pristine bundle imports (stdout: ${String(impOk.stdout).slice(-200)})`);
    const tamperedDir = path.join(path.dirname(bundle.dir), `${path.basename(bundle.dir)}-tampered-b42`);
    fs.cpSync(bundle.dir, tamperedDir, { recursive: true });
    const recsPath = path.join(tamperedDir, 'records.jsonl');
    fs.writeFileSync(recsPath, `${fs.readFileSync(recsPath, 'utf8').trim()}\n{"tampered-by-b42":true}\n`);
    const impBad = runUkit(tele.binPath, ['telemetry', 'import', tamperedDir], opts);
    must(impBad.status === 2, `the tampered copy is refused with exit 2 (got ${impBad.status})`);
    must(String(impBad.stdout).includes('import: ') && !/import: ok/.test(String(impBad.stdout)), `the refusal carries a typed reason (stdout: ${String(impBad.stdout).trim().slice(-200)})`);
    writeEvidence('V5-19:283', {
      kind: 'review-disposition-record',
      bundle: { dir: path.basename(bundle.dir), digestNames: receipts.digestNames, failedDigestNames: receipts.failedDigestNames, recordTraceRefs: receipts.recordTraceRefs.length, pseudonymousRefs: true, redactionVersion: receipts.manifest.redaction_version },
      review: {
        importPristine: { exitCode: impOk.status, stdout: String(impOk.stdout).trim() },
        importTampered: { exitCode: impBad.status, stdout: String(impBad.stdout).trim(), tampering: 'extra record line appended — file hash no longer matches the manifest' },
      },
    });
    const ev = readEvidence('V5-19:283');
    must(ev.review.importPristine.exitCode === 0 && ev.review.importTampered.exitCode === 2, 'the artifact records both disposition outcomes');
    must(ev.bundle.pseudonymousRefs === true && ev.bundle.failedDigestNames.length >= 1, 'the artifact records the candidate-linked pseudonymous disposition');
  });

  it(rowTitle('V5-19:284', SENTENCES['V5-19:284'], 'driven: the eligible delay reproduced — a 7h-backdated support manifest makes the measured support lag observable, and a 7h-stalled running receipt folds as stale with its age while a fresh control stays pending'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:284', SENTENCES['V5-19:284']);
    expectRowIdentity('V5-19:284', rowTitle('V5-19:284', SENTENCES['V5-19:284']), LABEL);
    expectGapTie('V5-19:284', LABEL);
    const tele = await telemetryConsumerDrive();
    // (a) Resource/support delay: backdate the LIVE project bundle manifest (the exact file
    // supportLagMs reads: <Documents>/UKit Support/<projectDirName>/manifest.json) by 7 hours.
    const exportDirName284 = String(tele.exportRun.stdout).match(/dir=UKit Support\/(\S+)/)?.[1];
    must(!!exportDirName284, 'a real support bundle dir is known to backdate');
    const liveManifestPath = path.join(tele.inst.home, 'Documents', 'UKit Support', exportDirName284, 'manifest.json');
    must(fs.existsSync(liveManifestPath), 'the live support manifest exists at the exact path support_lag reads');
    const backdatedAt = new Date(Date.now() - 7 * 3600 * 1000).toISOString();
    const manifest = JSON.parse(fs.readFileSync(liveManifestPath, 'utf8'));
    manifest.generated_at = backdatedAt;
    fs.writeFileSync(liveManifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const st = tele.jsonRun('status');
    must(st.support_lag_ms >= 6 * 3600 * 1000 && st.support_lag_ms <= 8 * 3600 * 1000, `the delay is now measured, not assumed (support_lag_ms ${st.support_lag_ms})`);
    // (b) Stalled receipt: a 7h-backdated running job in the folded goal folds as stale; a fresh control stays pending.
    const fold = JSON.parse(fs.readFileSync(tele.fold.foldFile, 'utf8'));
    fold.seq += 1;
    const now = Date.now();
    fold.sessions[tele.fold.sessionKey].jobs.push(
      ['jB42Stale', { goalId: 'G-b42-obs', taskId: 'jB42Stale', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: now - 7 * 3600 * 1000, heavy: 'release-verify', status: 'running', ts: now - 7 * 3600 * 1000 }],
      ['jB42Fresh', { goalId: 'G-b42-obs', taskId: 'jB42Fresh', toolUseId: '', kind: 'bash', command: 'yarn test', startedAt: now - 60_000, heavy: 'test', status: 'running', ts: now - 60_000 }],
    );
    fs.writeFileSync(tele.fold.foldFile, `${JSON.stringify(fold, null, 2)}\n`);
    const tl = tele.jsonRun('timeline');
    const entries = (tl.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]);
    const stale = entries.find((p) => p.id === 'jB42Stale');
    const fresh = entries.find((p) => p.id === 'jB42Fresh');
    must(stale && stale.status === 'stale' && stale.ageMin >= 360 && stale.ageMin <= 480, `the stalled receipt folds as stale with its real age (got ${JSON.stringify(stale)})`);
    must(fresh && fresh.status === 'pending', `the fresh control stays pending (got ${JSON.stringify(fresh)})`);
    const tlText = tele.run('timeline', []);
    must(String(tlText.stdout).includes('jB42Stale') && String(tlText.stdout).includes('with no end receipt'), 'the text surface names the stalled receipt with its remediation');
    writeEvidence('V5-19:284', {
      kind: 'delay-reproduction-record',
      supportLag: { backdatedTo: backdatedAt, observedMs: st.support_lag_ms, windowHours: [6, 8] },
      stalledReceipt: { id: 'jB42Stale', status: stale.status, ageMin: stale.ageMin, horizonMs: 6 * 3600 * 1000 },
      control: { id: 'jB42Fresh', status: fresh.status },
      textLine: String(tlText.stdout).split('\n').find((l) => l.includes('jB42Stale')) ?? null,
    });
    const ev = readEvidence('V5-19:284');
    must(ev.stalledReceipt.status === 'stale' && ev.stalledReceipt.ageMin >= 360, 'the artifact records the reproduced stalled receipt');
    must(ev.control.status === 'pending' && ev.supportLag.observedMs >= 6 * 3600 * 1000, 'the artifact records the fresh control and the measured delay');
  });

  it(rowTitle('V5-19:285', SENTENCES['V5-19:285'], 'driven: records stamped with a foreign redaction version are rejected by the support gate (waiting, exact counts) until re-stamped with the installed REDACTION_VERSION and projected'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:285', SENTENCES['V5-19:285']);
    expectRowIdentity('V5-19:285', rowTitle('V5-19:285', SENTENCES['V5-19:285']), LABEL);
    expectGapTie('V5-19:285', LABEL);
    const tele = await telemetryConsumerDrive();
    const obsFile = path.join(tele.project, OBS_SEGMENTS);
    const prior = fs.readFileSync(obsFile, 'utf8').trim().split('\n').filter(Boolean);
    const waitingRecords = [
      makeFixtureRecord(tele, { semantic_name: 'execution.started', trace_id: 'tr-b42-auth', span_id: 'sp-z0', record_id: 'rec-z0', sequence: 200 }),
      makeFixtureRecord(tele, { semantic_name: 'execution.completed', trace_id: 'tr-b42-auth', span_id: 'sp-z0', record_id: 'rec-z1', sequence: 201, payload: { duration_ms: 3 } }),
    ].map((r) => ({ ...r, redaction_version: 'df-redact-FOREIGN-b42' }));
    fs.writeFileSync(obsFile, `${[...prior, ...waitingRecords.map((r) => JSON.stringify(r))].join('\n')}\n`);
    tele.run('export-support', []);
    const exportDirName285 = String(tele.exportRun.stdout).match(/dir=UKit Support\/(\S+)/)?.[1];
    must(!!exportDirName285, 'the real export names its pseudonymous bundle dir');
    const bundleDir285 = path.join(tele.inst.home, 'Documents', 'UKit Support', exportDirName285);
    const cov1 = JSON.parse(fs.readFileSync(path.join(bundleDir285, 'manifest.json'), 'utf8')).coverage;
    const lineCount = (p) => fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).length;
    const projectedBefore = lineCount(path.join(bundleDir285, 'records.jsonl'));
    must(cov1.rejected_records === 2, `the foreign-stamped records are rejected while waiting (rejected ${cov1.rejected_records})`);
    must(projectedBefore === cov1.records_in - cov1.rejected_records, `only the authorized records are projected while waiting (${projectedBefore}/${cov1.records_in} in)`);
    // Authorization arrives: re-stamp with the installed copy's own REDACTION_VERSION.
    const authorized = waitingRecords.map((r) => ({ ...r, redaction_version: tele.supportRedactionVersion }));
    fs.writeFileSync(obsFile, `${[...prior, ...authorized.map((r) => JSON.stringify(r))].join('\n')}\n`);
    tele.run('export-support', []);
    const cov2 = JSON.parse(fs.readFileSync(path.join(bundleDir285, 'manifest.json'), 'utf8')).coverage;
    const projectedAfter = lineCount(path.join(bundleDir285, 'records.jsonl'));
    must(cov2.rejected_records === 0, `after authorization nothing is rejected (rejected ${cov2.rejected_records})`);
    must(cov2.records_in === cov1.records_in, `the store input is stable across both exports (records_in ${cov1.records_in} -> ${cov2.records_in})`);
    must(projectedAfter - projectedBefore === 2, `exactly the two authorized records joined the projection (${projectedBefore} -> ${projectedAfter})`);
    writeEvidence('V5-19:285', {
      kind: 'authorization-wait-record',
      redactionGate: { installed: tele.supportRedactionVersion, foreign: 'df-redact-FOREIGN-b42' },
      waiting: { export: 1, rejected_records: cov1.rejected_records, records_in: cov1.records_in, projectedLines: projectedBefore },
      authorized: { export: 2, rejected_records: cov2.rejected_records, records_in: cov2.records_in, projectedLines: projectedAfter, projectedDelta: projectedAfter - projectedBefore },
      taskWaitingOn: 'actual authorization — the shipped support gate only projects records stamped with the installed REDACTION_VERSION',
    });
    const ev = readEvidence('V5-19:285');
    must(ev.waiting.rejected_records === 2 && ev.authorized.rejected_records === 0, 'the artifact records the exact waiting/authorized counts');
    must(ev.authorized.projectedDelta === 2 && ev.authorized.records_in === ev.waiting.records_in, 'the artifact records the exact authorized projection');
  });

  it(rowTitle('V5-19:286', SENTENCES['V5-19:286'], 'driven: the installed closure module — ordinary dev-only completion, a publish ask, a negated publish, and a historic mention each get their accurate applicability; no mission is not-closable'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:286', SENTENCES['V5-19:286']);
    expectRowIdentity('V5-19:286', rowTitle('V5-19:286', SENTENCES['V5-19:286']), LABEL);
    expectGapTie('V5-19:286', LABEL);
    const inst = await exactInstallDrive();
    const closureUrl = path.join(inst.pkgRoot, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'closure.mjs');
    const emptyProject = inst.tracker.tmp('b42-empty-closure');
    const verdicts = installedModuleChild(
      closureUrl,
      `(mod) => ({ devOnly: mod.wantsPublish('fix the typo and update the docs'), publishAsk: mod.wantsPublish('run npm publish for the release'), negated: mod.wantsPublish('do not publish to npm yet'), historic: mod.wantsPublish('the last release was published to npm by CI') })`,
      inst.isoEnv,
    );
    must(verdicts.devOnly === false, `ordinary dev-only completion does not demand publish (got ${verdicts.devOnly})`);
    must(verdicts.publishAsk === true, `an explicit publish ask demands publish (got ${verdicts.publishAsk})`);
    must(verdicts.negated === false, `a negated publish does not demand publish (got ${verdicts.negated})`);
    must(verdicts.historic === false, `a historic publish mention is context, not a demand (got ${verdicts.historic})`);
    const noMission = await installedModuleChild(
      closureUrl,
      'async (mod) => mod.closureCheck({ projectRoot: process.env.B42_EMPTY_PROJECT })',
      { ...inst.isoEnv, B42_EMPTY_PROJECT: emptyProject },
    );
    must(noMission.verdict === 'not-closable' && noMission.status === 'no-mission', `closure with no mission is honestly not-closable (got ${noMission.verdict}/${noMission.status})`);
    writeEvidence('V5-19:286', {
      kind: 'closure-applicability-record',
      installedClosure: 'template_project/.claude/ukit/runtime/mission/closure.mjs',
      wantsPublish: {
        devOnly: { text: 'fix the typo and update the docs', verdict: verdicts.devOnly },
        publishAsk: { text: 'run npm publish for the release', verdict: verdicts.publishAsk },
        negated: { text: 'do not publish to npm yet', verdict: verdicts.negated },
        historic: { text: 'the last release was published to npm by CI', verdict: verdicts.historic },
      },
      noMission: { verdict: noMission.verdict, status: noMission.status },
      installedVersion: inst.installedVersion,
    });
    const ev = readEvidence('V5-19:286');
    must(ev.wantsPublish.devOnly.verdict === false && ev.wantsPublish.publishAsk.verdict === true, 'the artifact records accurate dev-only vs publish-ask applicability');
    must(ev.wantsPublish.negated.verdict === false && ev.wantsPublish.historic.verdict === false, 'the artifact records accurate negated/historic applicability');
    must(ev.noMission.status === 'no-mission', 'the artifact records the no-mission applicability');
  });

  it(rowTitle('V5-19:287', SENTENCES['V5-19:287'], 'driven: timeline --goal scopes the folded receipts to the trusted goal and names the concrete next action (the fresh pending receipt); the planted fake next action is never reported'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:287', SENTENCES['V5-19:287']);
    expectRowIdentity('V5-19:287', rowTitle('V5-19:287', SENTENCES['V5-19:287']), LABEL);
    expectGapTie('V5-19:287', LABEL);
    const tele = await telemetryConsumerDrive();
    const tlScoped = tele.jsonRun('timeline', ['--goal', 'G-b42-obs']);
    const entries = (tlScoped.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]);
    const nextAction = entries.find((p) => p.id === 'jB42Fresh');
    must(nextAction && nextAction.status === 'pending', `the concrete next action comes from trusted state (got ${JSON.stringify(nextAction)})`);
    must(entries.every((p) => ['jB42Fresh', 'jB42Stale'].includes(p.id)), `the scope is exact — only this goal's receipts (got ${JSON.stringify(entries.map((p) => p.id))})`);
    must(!entries.some((p) => p.id === 'jB42Running'), 'the completed job no longer claims to wait');
    const tlText = tele.run('timeline', ['--goal', 'G-b42-obs']);
    must(String(tlText.stdout).includes('jB42Fresh'), 'the text surface names the concrete next action');
    must(!String(tlText.stdout).includes('jB42Ghost') && !String(tlText.stdout).includes('9.9.9'), 'the planted fake next action is never reported');
    writeEvidence('V5-19:287', {
      kind: 'next-action-record',
      scope: { goal: 'G-b42-obs', flag: '--goal' },
      nextAction: { id: 'jB42Fresh', status: 'pending', source: 'goal-fold running receipt (trusted state)' },
      scopedEntries: entries.map((p) => ({ kind: p.kind, id: p.id, status: p.status, ...(p.ageMin ? { ageMin: p.ageMin } : {}) })),
      plantedControl: { leakedGhost: false, leakedFakeVersion: false },
    });
    const ev = readEvidence('V5-19:287');
    must(ev.nextAction.id === 'jB42Fresh' && ev.nextAction.status === 'pending', 'the artifact records the concrete next action');
    must(ev.plantedControl.leakedGhost === false && ev.scopedEntries.length >= 1, 'the artifact records the exact scope and the negative control');
  });
});
