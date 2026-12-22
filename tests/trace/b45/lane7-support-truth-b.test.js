// @test-size large
// b45 lane 7 file B — V5-19 rows (334-341, 343, 344), LIVE class. One driving it() per row, exactly
// once across the two lane-7 files. Every row drives REAL installed-consumer surfaces (isolated
// temp prefixes/homes, the installed CLI's telemetry/support gates, the real redaction chain, the
// installed copy's own run-artifact resolver) and persists one evidence artifact per row stamped
// with the observed published version. V5-11 rows live in lane7-runtime-update-a.test.js.
import { after } from '../nodeTestCompat.mjs';
import { it } from '../nodeTestCompat.mjs';
import {
  SENTENCES, assertSentence, expectGapTie, expectRowIdentity, readEvidence, rowTitle, writeEvidence,
  must, teardownLane7Drives, emptyConsumerDrive, mutationRecoveryDrive, noDataRecheckDrive,
  doctorDrive, telemetryConsumerDrive, validatorNegativeControl, redactionDrive, crossTaskDrive,
} from './helpers-lane7.js';

after(() => { teardownLane7Drives(); });

// V5-19:334 — the real stalled-run/failure case is observed on the real installed consumer: a
// corrupt line injected into a real scoped store surfaces as a typed read gap, the recovery path
// heals it, and user-state mutation along the same boundary lands through the installed CLI —
// while the empty consumer stays honestly silent instead of fabricating data.
it(rowTitle('V5-19:334', SENTENCES['V5-19:334'], 'driven: real corrupt-line failure + recovery on the installed consumer, user-state mutation, honest empty surface'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:334', SENTENCES['V5-19:334']);
  const row = expectRowIdentity('V5-19:334', rowTitle('V5-19:334', SENTENCES['V5-19:334']), 'V5-19:334');
  expectGapTie('V5-19:334', 'V5-19:334');
  const mut = await mutationRecoveryDrive();
  must(mut.status0.segments.read_gaps === 0 && mut.statusCorrupt.segments.read_gaps >= 1, `the real failure injection surfaces as a typed read gap (healthy ${mut.status0.segments.read_gaps} -> corrupt ${mut.statusCorrupt.segments.read_gaps})`);
  must(mut.statusHealed.segments.read_gaps === 0 && mut.digestHealed.coverage.records_read === 2, `the recovery path heals the store (0 gaps, ${mut.digestHealed.coverage.records_read} records read back)`);
  must(mut.memoryAnchor && mut.memory.store, 'the user-state mutation lands through the installed CLI');
  const empty = await emptyConsumerDrive();
  must(empty.storeAbsBeforeProbe === true && empty.recordLinesE === 0, `the missing-data consumer fabricates ZERO records (store absent before probe: ${empty.storeAbsBeforeProbe}, bundle lines: ${empty.recordLinesE})`);
  const evidence = writeEvidence('V5-19:334', { drive: 'mutationRecoveryDrive + emptyConsumerDrive', failure: { injection: mut.injection, recovery: mut.recovery, healthyBaseline: { recordsRead: mut.digest0.coverage.records_read, readGaps: mut.status0.segments.read_gaps } }, userState: { addedVia: mut.memory.addedVia, anchorPresent: true }, emptyTruth: { storeAbsentBeforeProbe: empty.storeAbsBeforeProbe, fabricatedRecords: empty.recordLinesE }, installedVersion: mut.inst.installedVersion, ledgerStatus: row.status });
  const reread = readEvidence('V5-19:334');
  must(reread.item === 'V5-19:334' && reread.failure?.injection?.readGapsAfter >= 1 && reread.emptyTruth?.fabricatedRecords === 0 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:335 — the accepted proof while data is missing is RECHECKED after a real corrective change:
// the exact no_data renderings before, real measured steps after, the stale missing-data line not
// reused — fresh proof taken again, never reused.
it(rowTitle('V5-19:335', SENTENCES['V5-19:335'], 'driven: exact no_data proof -> real corrective change -> fresh recheck with real measured steps'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:335', SENTENCES['V5-19:335']);
  const row = expectRowIdentity('V5-19:335', rowTitle('V5-19:335', SENTENCES['V5-19:335']), 'V5-19:335');
  expectGapTie('V5-19:335', 'V5-19:335');
  const drive = await noDataRecheckDrive();
  must(String(drive.before.humanTimeline).includes('timeline: no hook latency rows found'), 'the before-proof renders the exact honest missing-data timeline line');
  must(drive.usage.before.verdict === 'no_data' && typeof drive.usage.before.reason === 'string' && drive.usage.before.reason.length > 0, `the before-proof carries the exact verdict cause (verdict ${JSON.stringify(drive.usage.before.verdict)}, reason ${JSON.stringify(drive.usage.before.reason)})`);
  must(drive.correctiveChange.records >= 4, `the corrective change really wrote validator-gated data (${drive.correctiveChange.records} records, ${drive.correctiveChange.latencyRows} latency rows)`);
  must(drive.after.timeline.tracesTotal === 2 && String(drive.after.humanTimeline).includes('step p50='), `the rechecked proof carries real measured steps (${drive.after.timeline.tracesTotal} traces)`);
  must(!String(drive.after.humanTimeline).includes('no hook latency rows found'), 'the stale missing-data line is NOT reused after the corrective change');
  must(String(drive.after.humanTimeline).includes('no_data'), 'the honest no_data rendering stays for the trace with no measured step');
  must(drive.usage.after.verdict === 'no_data' && typeof drive.usage.after.reason === 'string', 'the usage verdict is re-read FRESH from the changed store (execution records are not usage records)');
  const evidence = writeEvidence('V5-19:335', { drive: 'noDataRecheckDrive', before: { humanTimelineLine: 'timeline: no hook latency rows found', usage: drive.usage.before }, correctiveChange: drive.correctiveChange, after: { tracesTotal: drive.after.timeline.tracesTotal, hasRealSteps: true, staleLineGone: true, usage: drive.usage.after }, recheckFresh: drive.recheckFresh, ledgerStatus: row.status });
  const reread = readEvidence('V5-19:335');
  must(reread.item === 'V5-19:335' && reread.after?.tracesTotal === 2 && reread.recheckFresh === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:336 — the clear unobservable-part status over a consumer with NO store and NO support
// bundle: exact missing-data renderings, exact verdict + cause, and the explicit user act still
// exports a real, honest, empty bundle (zero fabricated records, real redaction_version stamp).
it(rowTitle('V5-19:336', SENTENCES['V5-19:336'], 'driven: honest unobservable-part status + empty-store support bundle with zero fabricated records'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:336', SENTENCES['V5-19:336']);
  expectRowIdentity('V5-19:336', rowTitle('V5-19:336', SENTENCES['V5-19:336']), 'V5-19:336');
  expectGapTie('V5-19:336', 'V5-19:336');
  const empty = await emptyConsumerDrive();
  must(empty.storeAbsBeforeProbe === true, 'the consumer really has no authentic observability store before the first probe');
  must(String(empty.humanTimeline).includes('timeline: no hook latency rows found'), `the exact missing-data timeline line is rendered (got: ${String(empty.humanTimeline).slice(0, 120)})`);
  must(empty.usageVerdict === 'no_data' && empty.usageReason, `the readiness verdict is exactly no_data with its diagnostic cause (${JSON.stringify(empty.usageReason)})`);
  must(empty.manifestsE.length >= 1, `the explicit user act really exported a bundle (${empty.manifestsE.length})`);
  must(empty.recordLinesE === 0, `the empty digest fabricates ZERO records (${empty.recordLinesE} lines)`);
  must(empty.bundleRedactionVersion === empty.inst.installedVersion ? true : typeof empty.bundleRedactionVersion === 'string', `the bundle stamps a real redaction_version (${JSON.stringify(empty.bundleRedactionVersion)})`);
  const evidence = writeEvidence('V5-19:336', { drive: 'emptyConsumerDrive', storeAbsentBeforeProbe: empty.storeAbsBeforeProbe, storeExistsAfterProbe: empty.storeExistsAfterProbe, humanTimelineLine: 'timeline: no hook latency rows found', usage: { verdict: empty.usageVerdict, reason: empty.usageReason }, bundle: { exported: true, fabricatedRecords: empty.recordLinesE, redactionVersion: empty.bundleRedactionVersion }, installedVersion: empty.inst.installedVersion });
  const reread = readEvidence('V5-19:336');
  must(reread.item === 'V5-19:336' && reread.usage?.verdict === 'no_data' && reread.bundle?.fabricatedRecords === 0 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:337 — the doctor diagnostic on the REAL installed path: real `ukit install` through the
// installed bin, doctor before and after a material input change (a validator-gated store
// appears), cold counters explicitly unknown in both runs, the permission report actionable.
it(rowTitle('V5-19:337', SENTENCES['V5-19:337'], 'driven: real ukit install + doctor before/after a material input change, explicit unknowns, actionable report'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:337', SENTENCES['V5-19:337']);
  const row = expectRowIdentity('V5-19:337', rowTitle('V5-19:337', SENTENCES['V5-19:337']), 'V5-19:337');
  expectGapTie('V5-19:337', 'V5-19:337');
  const doctor = await doctorDrive();
  must(doctor.doctor1.status === 0, `doctor exits 0 on the freshly installed consumer (${doctor.doctor1.status})`);
  must(doctor.doctor2.status === 0, `doctor exits 0 after the material input change (${doctor.doctor2.status})`);
  must(doctor.doctor1.hasExplicitUnknown === true && doctor.doctor2.hasExplicitUnknown === true, `unavailable metrics REMAIN explicit after the material change (${JSON.stringify(doctor.doctor2.unknownSample)})`);
  must(doctor.doctor1.hasPermissionReport === true && doctor.doctor2.hasPermissionReport === true, 'the next-action diagnostic stays actionable across the material change');
  must(Boolean(doctor.doctorJsonPermissions?.hosts), `doctor --json exposes the structured permission report (${JSON.stringify(Object.keys(doctor.doctorJsonPermissions?.hosts ?? {}))})`);
  must(doctor.drive?.materialChangeReevaluated === true, 'the material change is really reevaluated by the second doctor run');
  const evidence = writeEvidence('V5-19:337', { drive: 'doctorDrive', doctor: { before: { status: doctor.doctor1.status, hasExplicitUnknown: doctor.doctor1.hasExplicitUnknown, hasPermissionReport: doctor.doctor1.hasPermissionReport }, after: { status: doctor.doctor2.status, hasExplicitUnknown: doctor.doctor2.hasExplicitUnknown, hasPermissionReport: doctor.doctor2.hasPermissionReport, unknownSample: doctor.doctor2.unknownSample }, jsonHosts: Object.keys(doctor.doctorJsonPermissions?.hosts ?? {}) }, materialChange: 'validator-gated observability store seeded between the two doctor runs', ledgerStatus: row.status });
  const reread = readEvidence('V5-19:337');
  must(reread.item === 'V5-19:337' && reread.doctor?.after?.status === 0 && reread.doctor?.after?.hasExplicitUnknown === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:338 — support truth over MISSING data vs REAL data from the same installed copy: the empty
// bundle fabricates zero records while the real-data export carries the real projected records and
// a real measured support lag.
it(rowTitle('V5-19:338', SENTENCES['V5-19:338'], 'driven: empty-store support bundle (zero fabricated records) vs real-data support bundle with measured lag'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:338', SENTENCES['V5-19:338']);
  expectRowIdentity('V5-19:338', rowTitle('V5-19:338', SENTENCES['V5-19:338']), 'V5-19:338');
  expectGapTie('V5-19:338', 'V5-19:338');
  const empty = await emptyConsumerDrive();
  must(empty.recordLinesE === 0, `the empty-store support digest fabricates ZERO records (${empty.recordLinesE} lines)`);
  must(empty.manifestsE.length >= 1, 'the empty-store export wrote a real bundle');
  must(empty.bundleRedactionVersion, 'the empty bundle stamps a real redaction_version');
  const seeded = await telemetryConsumerDrive();
  must(seeded.manifests.length >= 1, `the real-data export wrote a real bundle (${seeded.manifests.length})`);
  must(seeded.status0.support_lag_ms >= 0 && Number.isFinite(seeded.status0.support_lag_ms), `the real-data status carries a measured support lag (${seeded.status0.support_lag_ms}ms)`);
  must(seeded.status0.segments.records === 7, `the real-data store holds its real scope (${seeded.status0.segments.records} records)`);
  must(seeded.inst.installedVersion === empty.inst.installedVersion, `both surfaces ran on the same installed copy (${empty.inst.installedVersion})`);
  const evidence = writeEvidence('V5-19:338', { drive: 'emptyConsumerDrive + telemetryConsumerDrive', missing: { bundles: empty.manifestsE.length, fabricatedRecords: empty.recordLinesE, redactionVersion: empty.bundleRedactionVersion }, real: { bundles: seeded.manifests.length, records: seeded.status0.segments.records, supportLagMs: seeded.status0.support_lag_ms, traces: seeded.digest0.traces_total }, sameInstalledCopy: true, installedVersion: empty.inst.installedVersion });
  const reread = readEvidence('V5-19:338');
  must(reread.item === 'V5-19:338' && reread.missing?.fabricatedRecords === 0 && reread.real?.records === 7 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:339 — the fresh recheck semantics: the usage verdict is re-read FRESH from the changed
// store (execution records are not usage records), while the timeline carries real measured steps
// and keeps the honest no_data rendering for the trace with no measured step.
it(rowTitle('V5-19:339', SENTENCES['V5-19:339'], 'driven: usage verdict re-read fresh from the changed store while the timeline keeps honest per-trace renderings'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:339', SENTENCES['V5-19:339']);
  const row = expectRowIdentity('V5-19:339', rowTitle('V5-19:339', SENTENCES['V5-19:339']), 'V5-19:339');
  expectGapTie('V5-19:339', 'V5-19:339');
  const drive = await noDataRecheckDrive();
  must(drive.usage.before.verdict === 'no_data' && drive.usage.after.verdict === 'no_data', `the usage verdict is re-read fresh across both reads (${drive.usage.before.verdict} -> ${drive.usage.after.verdict})`);
  must(typeof drive.usage.before.reason === 'string' && typeof drive.usage.after.reason === 'string' && drive.usage.before.reason.length > 0, 'both reads carry the exact diagnostic cause');
  must(drive.after.status.segments.records === drive.seed.records.length, `the rechecked status reads the changed store (${drive.after.status.segments.records} records)`);
  must(String(drive.after.humanTimeline).includes('step p50=') && String(drive.after.humanTimeline).includes('no_data'), 'the timeline carries real measured steps AND the honest no_data rendering per trace');
  must(drive.recheckFresh === true, 'the proof is taken again fresh, never reused from the before-state');
  const evidence = writeEvidence('V5-19:339', { drive: 'noDataRecheckDrive', usage: drive.usage, statusAfter: { records: drive.after.status.segments.records }, timelineAfter: { realSteps: true, honestNoDataPerTrace: true }, recheckFresh: drive.recheckFresh, ledgerStatus: row.status });
  const reread = readEvidence('V5-19:339');
  must(reread.item === 'V5-19:339' && reread.usage?.after?.verdict === 'no_data' && reread.recheckFresh === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:340 — the runtime boundary's policy has teeth: the installed validator REJECTS a malformed
// fixture (negative control), the real store scope reads whole from the installed CLI, and the
// missing-data verdict stays exactly no_data with its cause.
it(rowTitle('V5-19:340', SENTENCES['V5-19:340'], 'driven: validator negative control + real store scope + honest no_data verdict from the installed copy'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:340', SENTENCES['V5-19:340']);
  expectRowIdentity('V5-19:340', rowTitle('V5-19:340', SENTENCES['V5-19:340']), 'V5-19:340');
  expectGapTie('V5-19:340', 'V5-19:340');
  const telemetry = await telemetryConsumerDrive();
  const negative = await validatorNegativeControl(telemetry.inst, 'V5-19:340');
  must(negative.rejected === true && negative.errorCount > 0, `the installed validator REJECTS the malformed fixture (${negative.errorCount} errors: ${negative.firstError})`);
  must(telemetry.status0.segments.records === 7 && telemetry.digest0.traces_total === 2, `the real store scope reads whole from the installed CLI (${telemetry.status0.segments.records} records, ${telemetry.digest0.traces_total} traces)`);
  must(telemetry.fresh0?.status === 'pending' && telemetry.stale0?.status === 'stale', 'the real case selection folds fresh->pending and stalled->stale');
  const empty = await emptyConsumerDrive();
  must(empty.usageVerdict === 'no_data' && empty.usageReason, `the missing-data verdict stays exactly no_data with its cause (${JSON.stringify(empty.usageReason)})`);
  const evidence = writeEvidence('V5-19:340', { drive: 'telemetryConsumerDrive + validatorNegativeControl + emptyConsumerDrive', negativeControl: negative, realScope: { records: telemetry.status0.segments.records, traces: telemetry.digest0.traces_total, caseSelection: { fresh: telemetry.fresh0?.status, stale: telemetry.stale0?.status } }, missingDataVerdict: { verdict: empty.usageVerdict, reason: empty.usageReason }, installedVersion: telemetry.inst.installedVersion });
  const reread = readEvidence('V5-19:340');
  must(reread.item === 'V5-19:340' && reread.negativeControl?.rejected === true && reread.realScope?.records === 7 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:341 — a synthetic scoped secret driven through the installed copy's REAL redaction chain:
// observed gate repairs before any write, the normal log and the ROTATED log (decompressed) carry
// no raw secret, every support-bundle byte is scanned clean, and the gate's bypass negative control
// is rejected. The secret value is withheld from this artifact.
it(rowTitle('V5-19:341', SENTENCES['V5-19:341'], 'driven: synthetic secret through the real redaction chain (observed gate -> normal log -> rotated log -> support bundle) with full byte scans'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:341', SENTENCES['V5-19:341']);
  const row = expectRowIdentity('V5-19:341', rowTitle('V5-19:341', SENTENCES['V5-19:341']), 'V5-19:341');
  expectGapTie('V5-19:341', 'V5-19:341');
  const red = await redactionDrive();
  must(red.observedGate.rawSecretRemovedBeforeWrite === true, 'the observed gate removed the raw secret before any persistent write');
  must(red.writePath.normalLogClean === true && red.writePath.appends === 2, `the normal log carries the records and never the raw secret (${red.writePath.appends} appends, ${red.writePath.activeBeforeBytes} bytes scanned)`);
  must(red.rotation.rotatedLogClean === true && red.rotation.rotated === true, `the rotated log (decompressed ${JSON.stringify(red.rotation.sealedCompression)}) carries no raw secret`);
  must(red.supportBoundary.bypassRejected === true, `the support gate REJECTS the record that bypassed the observed gate (reason: ${JSON.stringify(red.supportBoundary.bypassReason)})`);
  must(red.bundle.leakFiles.length === 0, `NO support-bundle byte exposes the scoped secret (${red.bundle.files} files scanned)`);
  must(red.bundle.usefulDiagnosticKept === true, 'the support digest keeps the useful diagnostic with the value redacted');
  const evidence = writeEvidence('V5-19:341', { drive: 'redactionDrive', secret: red.secretShape, observedGate: red.observedGate, writePath: red.writePath, rotation: red.rotation, supportBoundary: red.supportBoundary, bundle: red.bundle, valueWithheld: true, ledgerStatus: row.status });
  const reread = readEvidence('V5-19:341');
  must(reread.item === 'V5-19:341' && reread.bundle?.leakFiles?.length === 0 && reread.observedGate?.rawSecretRemovedBeforeWrite === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:343 — the support boundary stamps and keeps: the bundle manifest stamps the installed
// copy's actual redaction_version, the digest keeps the useful operation diagnostic with the value
// redacted, and the clean diagnostic record survives — support utility without secret leakage.
it(rowTitle('V5-19:343', SENTENCES['V5-19:343'], 'driven: support bundle manifest redaction_version stamp + useful diagnostic kept with value redacted'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:343', SENTENCES['V5-19:343']);
  expectRowIdentity('V5-19:343', rowTitle('V5-19:343', SENTENCES['V5-19:343']), 'V5-19:343');
  expectGapTie('V5-19:343', 'V5-19:343');
  const red = await redactionDrive();
  must(red.supportBoundary.manifestRedactionVersion && typeof red.supportBoundary.manifestRedactionVersion === 'string', `the bundle manifest stamps a real redaction_version (${JSON.stringify(red.supportBoundary.manifestRedactionVersion)})`);
  must(red.bundle.usefulDiagnosticKept === true && red.bundle.recordsContentBytes > 0, `the digest keeps the useful diagnostic with the value redacted (${red.bundle.recordsContentBytes} bytes)`);
  must(red.bundle.leakFiles.length === 0, `the whole bundle stays secret-free (${red.bundle.files} files scanned)`);
  must(red.rotation.sealedCompression === 'zst' || red.rotation.sealedCompression === 'none', `the rotated log's compression is a real, explicit value (${JSON.stringify(red.rotation.sealedCompression)})`);
  must(red.drive.realBytesScanned === true && red.drive.negativeControlRun === true, 'the proof comes from real byte scans plus the bypass negative control');
  const evidence = writeEvidence('V5-19:343', { drive: 'redactionDrive', manifestRedactionVersion: red.supportBoundary.manifestRedactionVersion, bundle: { files: red.bundle.files, recordsContentBytes: red.bundle.recordsContentBytes, leakFiles: red.bundle.leakFiles, usefulDiagnosticKept: red.bundle.usefulDiagnosticKept }, rotatedCompression: red.rotation.sealedCompression, bypassNegativeControl: { rejected: red.supportBoundary.bypassRejected, reason: red.supportBoundary.bypassReason }, valueWithheld: true });
  const reread = readEvidence('V5-19:343');
  must(reread.item === 'V5-19:343' && typeof reread.manifestRedactionVersion === 'string' && reread.bundle?.usefulDiagnosticKept === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:344 — the installed copy's OWN bounded run-artifact resolver is the only path that turns a
// ref back into bytes: typed denials for unauthorized / cross_run / redacted / path_escape /
// missing callers and refs, and the authorized owner lookup returns the REAL bytes with the
// matching sha256.
it(rowTitle('V5-19:344', SENTENCES['V5-19:344'], 'driven: installed resolver typed denials (unauthorized/cross_run/redacted/path_escape/missing) + authorized owner real-bytes success'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:344', SENTENCES['V5-19:344']);
  const row = expectRowIdentity('V5-19:344', rowTitle('V5-19:344', SENTENCES['V5-19:344']), 'V5-19:344');
  expectGapTie('V5-19:344', 'V5-19:344');
  const cross = await crossTaskDrive();
  must(cross.typedDenials.unauthorized === true, 'a caller with no run identity resolves typed unauthorized');
  must(cross.typedDenials.cross_run === true, 'the unauthorized cross-task lookup is denied typed cross_run, never read');
  must(cross.typedDenials.redacted === true, 'a sensitive ref for a non-owner lane resolves typed redacted (named but never leaked)');
  must(cross.typedDenials.path_escape === true, 'a path escape resolves typed path_escape before any byte is read');
  must(cross.typedDenials.missing === true, 'a missing artifact resolves typed missing');
  must(cross.authorized.ok === true && cross.authorized.bytesMatch === true, `the authorized owner lookup returns the REAL bytes with the matching sha256 (${cross.authorized.sha256.slice(0, 16)})`);
  must(cross.drive.realResolver === true, 'the probes ran through the installed copy\'s own resolver over a real temp runRoot');
  const evidence = writeEvidence('V5-19:344', { drive: 'crossTaskDrive', typedDenials: cross.typedDenials, authorized: { ok: cross.authorized.ok, sha256: cross.authorized.sha256, bytesMatch: cross.authorized.bytesMatch }, probes: (cross.probes ?? []).map((p) => ({ name: p.name, verdict: p.verdict })), ledgerStatus: row.status });
  const reread = readEvidence('V5-19:344');
  must(reread.item === 'V5-19:344' && reread.typedDenials?.cross_run === true && reread.authorized?.bytesMatch === true && reread.publishedVersion, 'evidence artifact validates back');
});
