// @test-size large
// b44 lane 7 file B — V5-19 rows (310-319), LIVE class. One driving it() per row, exactly once
// across the two lane-7 files. Every row drives the real published package surfaces (registry reads,
// real npm installs into isolated temp consumers, the installed CLI's telemetry/validator/support
// boundary) and persists one evidence artifact per row stamped with the observed published version.
// V5-11 rows live in lane7-update-state-a.test.js.
import { after } from '../nodeTestCompat.mjs';
import { it } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import {
  SENTENCES, assertSentence, expectGapTie, expectRowIdentity, readEvidence, rowTitle,
  writeEvidence, must, teardownLane7Drives,
  exactInstallDrive, reevaluateDrive, telemetryConsumerDrive,
  emptyConsumerDrive, mutationRecoveryDrive, validatorNegativeControl,
} from './helpers-lane7.js';

after(() => { teardownLane7Drives(); });

// V5-19:310 — match the behavior of event identity and current operation provenance to its BASELINE:
// the seeded fixture records carry the identity (trace_id/span_id/record_id) and provenance
// (writer_id/boot_id/session_id) constants; the installed CLI's digest/status/timeline are matched
// field-by-field against that seeded baseline — compatibility bound to the measured match.
it(rowTitle('V5-19:310', SENTENCES['V5-19:310'], 'driven: seeded identity/provenance baseline matched field-by-field against installed CLI digest/status/timeline'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:310', SENTENCES['V5-19:310']);
  expectRowIdentity('V5-19:310', rowTitle('V5-19:310', SENTENCES['V5-19:310']), 'V5-19:310');
  expectGapTie('V5-19:310', 'V5-19:310');
  const drive = await telemetryConsumerDrive();
  const baseline = drive.seeded.recordsJson;
  const baselineTraces = [...new Set(baseline.map((r) => r.trace_id))].sort();
  must(baselineTraces.join(',') === 'tr-b44-clean,tr-b44-fail', `the baseline identity is the seeded fixture set (${baselineTraces.join(',')})`);
  // Observed behavior matched against the seeded baseline (compatibility match):
  must(drive.digest0.traces_total === baselineTraces.length, `digest trace identity matches the baseline (${drive.digest0.traces_total} === ${baselineTraces.length})`);
  must(drive.status0.segments.records === baseline.length, `record identity matches the baseline (${drive.status0.segments.records} === ${baseline.length})`);
  must(drive.timeline0.tracesTotal === baselineTraces.length, `timeline trace grouping matches the baseline (${drive.timeline0.tracesTotal})`);
  // Provenance: the fold receipt ids come from the seeded goal-fold, not from thin air. The real
  // timeline groups receipts per trace, so the SAME goal's receipts appear under each of its traces
  // — identity is judged on the UNIQUE receipt set (the grouped entry count is recorded as-is).
  const receiptEntries = (drive.timeline0.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id));
  const receipts = [...new Set(receiptEntries)].sort();
  must(JSON.stringify(receipts) === JSON.stringify(['jB44Running', 'jB44Stalled']), `the provenance of every receipt is the seeded fold (grouped ${receiptEntries.length} entries, unique ${JSON.stringify(receipts)})`);
  const evidence = writeEvidence('V5-19:310', { drive: 'telemetryConsumerDrive', baseline: { records: baseline.length, traces: baselineTraces, writerId: baseline[0].writer_id, bootId: baseline[0].boot_id, sessionId: baseline[0].session_id }, observed: { records: drive.status0.segments.records, tracesTotal: drive.digest0.traces_total, timelineTraces: drive.timeline0.tracesTotal, receiptEntries: receiptEntries.length, receipts }, matched: true, installedVersion: drive.inst.installedVersion });
  const reread = readEvidence('V5-19:310');
  must(reread.item === 'V5-19:310' && reread.matched === true && reread.observed?.tracesTotal === 2 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:311 — capture the ACTUAL error, wait, or recovery status when replay, stale evidence, and
// no-progress cannot reach its passing outcome: the never-progressing 7h running job folds as stale
// with its real measured age (wait), the injected corrupt line surfaces its typed read gap (error),
// and the healed store recovers to zero gaps with the whole digest again (recovery).
it(rowTitle('V5-19:311', SENTENCES['V5-19:311'], 'driven: 7h no-progress stale age captured + corrupt-line typed read gap captured + recovery to zero gaps'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:311', SENTENCES['V5-19:311']);
  expectRowIdentity('V5-19:311', rowTitle('V5-19:311', SENTENCES['V5-19:311']), 'V5-19:311');
  expectGapTie('V5-19:311', 'V5-19:311');
  const drive = await telemetryConsumerDrive();
  const mutation = await mutationRecoveryDrive();
  must(drive.stale0 && drive.stale0.status === 'stale', `the no-progress wait status is captured as stale (got ${JSON.stringify(drive.stale0)})`);
  must(drive.stale0.ageMin >= 360 && drive.stale0.ageMin <= 480, `the captured wait carries the real measured age (${drive.stale0.ageMin}min for the 7h-backdated job)`);
  must(mutation.injection.readGapsAfter >= 1, `the actual error is captured: typed read gap after the corrupt line (got ${mutation.injection.readGapsAfter})`);
  must(mutation.recovery.readGapsAfter === 0 && mutation.recovery.recordsRead === 2, `the recovery status is captured: zero gaps, whole digest again (${mutation.recovery.recordsRead} records)`);
  const evidence = writeEvidence('V5-19:311', { drive: 'telemetryConsumerDrive+mutationRecoveryDrive', waitCapture: { jobId: drive.stale0?.id, status: drive.stale0?.status, ageMin: drive.stale0?.ageMin }, errorCapture: { mechanism: 'corrupt segment line', readGaps: mutation.injection.readGapsAfter }, recoveryCapture: { readGapsAfter: mutation.recovery.readGapsAfter, recordsRead: mutation.recovery.recordsRead } });
  const reread = readEvidence('V5-19:311');
  must(reread.item === 'V5-19:311' && reread.waitCapture?.status === 'stale' && reread.errorCapture?.readGaps >= 1 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:312 — recheck accepted proof for event identity and current operation provenance after a
// corrective change instead of reusing a result invalidated by that change: the accepted digest
// (2 records, 0 gaps) is INVALIDATED by the injected corruption, the corrective heal restores the
// store, and the proof is RECHECKED with fresh CLI invocations (three separate real snapshots).
it(rowTitle('V5-19:312', SENTENCES['V5-19:312'], 'driven: accepted digest invalidated by corruption -> corrective heal -> proof rechecked with fresh CLI runs'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:312', SENTENCES['V5-19:312']);
  expectRowIdentity('V5-19:312', rowTitle('V5-19:312', SENTENCES['V5-19:312']), 'V5-19:312');
  expectGapTie('V5-19:312', 'V5-19:312');
  const mutation = await mutationRecoveryDrive();
  must(mutation.status0.segments.read_gaps === 0 && mutation.digest0.coverage.records_read === 2, `the accepted proof before the change: 0 gaps, ${mutation.digest0.coverage.records_read} records`);
  must(mutation.statusCorrupt.segments.read_gaps >= 1, `the accepted result was really invalidated by the change (read gaps: ${mutation.statusCorrupt.segments.read_gaps})`);
  must(mutation.statusHealed.segments.read_gaps === 0 && mutation.digestHealed.coverage.records_read === 2, 'after the corrective heal the proof is RECHECKED fresh, not reused');
  must(mutation.recovery.readGapsAfter === 0, `the rechecked proof holds (gaps ${mutation.recovery.readGapsAfter})`);
  const evidence = writeEvidence('V5-19:312', { drive: 'mutationRecoveryDrive', snapshots: { accepted: { gaps: mutation.status0.segments.read_gaps, recordsRead: mutation.digest0.coverage.records_read }, invalidated: { gaps: mutation.statusCorrupt.segments.read_gaps }, rechecked: { gaps: mutation.statusHealed.segments.read_gaps, recordsRead: mutation.digestHealed.coverage.records_read } }, correctiveChange: { mechanism: 'corrupt segment line injected', healed: true } });
  const reread = readEvidence('V5-19:312');
  must(reread.item === 'V5-19:312' && reread.snapshots?.invalidated?.gaps >= 1 && reread.snapshots?.rechecked?.recordsRead === 2 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:313 — the ORDINARY INSTALLED PATH for replay, stale evidence, and no-progress: the published
// package is really installed (`npm i -g` into a temp prefix) and the stale/pending observation
// surfaces run through the installed bin with a temp project cwd and isolated HOME — no repo source
// tree involved — so packaging and adapter behavior is what was exercised.
it(rowTitle('V5-19:313', SENTENCES['V5-19:313'], 'driven: npm i -g temp prefix bin + installed stale/pending observation over temp HOME/project, no repo src'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:313', SENTENCES['V5-19:313']);
  expectRowIdentity('V5-19:313', rowTitle('V5-19:313', SENTENCES['V5-19:313']), 'V5-19:313');
  expectGapTie('V5-19:313', 'V5-19:313');
  const inst = await exactInstallDrive();
  const drive = await telemetryConsumerDrive();
  must(inst.binPath.startsWith(inst.prefix), `the ordinary installed path is the npm-global bin under the temp prefix (got ${inst.binPath})`);
  must(inst.installedPkg.version === inst.registry.version, `the installed copy really is the published ${inst.registry.version}`);
  must(inst.pkgRoot.includes('node_modules/@ngockhoale/ukit'), 'the installed packaging root is the real node_modules layout (source-level trees are not exercised)');
  must(drive.binPath.startsWith(drive.inst.prefix) && drive.project.startsWith(drive.inst.tracker.root), 'the replay/stale observation ran through the installed bin with a temp project cwd');
  must(drive.stale0 && drive.stale0.status === 'stale' && drive.fresh0 && drive.fresh0.status === 'pending', `the stale-evidence and pending surfaces answered through the installed CLI (stale ${drive.stale0?.id}, pending ${drive.fresh0?.id})`);
  const evidence = writeEvidence('V5-19:313', { drive: 'exactInstallDrive+telemetryConsumerDrive', installedBin: inst.binPath, installedVersion: inst.installedPkg.version, publishedVersion: inst.registry.version, pkgRoot: inst.pkgRoot, observation: { stale: { id: drive.stale0?.id, status: drive.stale0?.status, ageMin: drive.stale0?.ageMin }, pending: { id: drive.fresh0?.id, status: drive.fresh0?.status } }, project: 'temp cwd (no repo source tree)' });
  const reread = readEvidence('V5-19:313');
  must(reread.item === 'V5-19:313' && reread.installedVersion && reread.observation?.stale?.status === 'stale' && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:314 — reevaluate "replay causes one effective diagnostic outcome and preserved history" if
// material inputs change before final integration: route -> REAL npm downgrade -> route again; the
// seeded store's single trace stays EXACTLY one diagnostic outcome per trace (no duplicated
// replays), history (records) is preserved, and the checkpoints are byte-identical.
it(rowTitle('V5-19:314', SENTENCES['V5-19:314'], 'driven: route -> real npm downgrade -> route again, one outcome per trace + preserved history + byte-identical checkpoints'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:314', SENTENCES['V5-19:314']);
  expectRowIdentity('V5-19:314', rowTitle('V5-19:314', SENTENCES['V5-19:314']), 'V5-19:314');
  expectGapTie('V5-19:314', 'V5-19:314');
  const reeval = await reevaluateDrive();
  must(reeval.materialInputChange.changed === true && reeval.materialInputChange.from !== reeval.materialInputChange.to, `the material input really changed (${reeval.materialInputChange.mechanism}: ${reeval.materialInputChange.from} -> ${reeval.materialInputChange.to})`);
  must(reeval.routes.length === 2 && reeval.routes[0].exitCode === 0 && reeval.routes[1].exitCode === 0, 'both reevaluated routes completed');
  // ONE effective diagnostic outcome per trace — the digest's trace count never duplicates across
  // any checkpoint, so no replay double-applied an event:
  must(reeval.preserved.tracesPerCheckpoint.length === 3 && reeval.preserved.tracesPerCheckpoint.every((n) => n === reeval.checkpoints[0].tracesTotal), `one outcome per trace at every checkpoint (got ${JSON.stringify(reeval.preserved.tracesPerCheckpoint)})`);
  // PRESERVED HISTORY — the record count is identical at all three checkpoints:
  const recordCounts = reeval.checkpoints.map((c) => c.recordsCount);
  must(new Set(recordCounts).size === 1, `history preserved: identical record count at every checkpoint (${JSON.stringify(recordCounts)})`);
  must(reeval.preserved.taskState === true, 'the fold receipt survived every reevaluation (task state preserved)');
  must(JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[2]), 'the full state is byte-identical before and after the material-input reevaluation');
  const evidence = writeEvidence('V5-19:314', { drive: 'reevaluateDrive', predecessor: reeval.predecessor, landed1: reeval.landed1, landed2: reeval.landed2, materialInputChange: reeval.materialInputChange, routes: reeval.routes, oneOutcomePerTrace: { perCheckpoint: reeval.preserved.tracesPerCheckpoint }, preservedHistory: { recordCountsPerCheckpoint: recordCounts, taskState: reeval.preserved.taskState }, checkpointsIdentical: true });
  const reread = readEvidence('V5-19:314');
  must(reread.item === 'V5-19:314' && reread.oneOutcomePerTrace?.perCheckpoint?.length === 3 && reread.preservedHistory?.taskState === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:315 — an effect claimed for replay, stale evidence, and no-progress stays OPEN until the
// actual authoritative result can be observed: the empty consumer honestly reports no store, no
// records, no receipts (open), and only the real seeded store read by the installed CLI makes the
// stale/pending effect observable with its real measured ages.
it(rowTitle('V5-19:315', SENTENCES['V5-19:315'], 'driven: empty consumer honestly open (no store/records/receipts) -> authoritative observation via installed CLI (stale+pending)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:315', SENTENCES['V5-19:315']);
  expectRowIdentity('V5-19:315', rowTitle('V5-19:315', SENTENCES['V5-19:315']), 'V5-19:315');
  expectGapTie('V5-19:315', 'V5-19:315');
  const empty = await emptyConsumerDrive();
  const drive = await telemetryConsumerDrive();
  must(empty.storeAbsBeforeProbe === true, 'before any observation the claimed effect is OPEN: the authentic store does not exist');
  must((empty.statusE?.segments?.records ?? 0) === 0, `the open state is visible as no-data, not a fabricated pass (records: ${JSON.stringify(empty.statusE?.segments?.records)})`);
  must(((empty.timelineE?.traces ?? [])).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]).length === 0, 'no stale/pending receipt is fabricated while the effect is unobserved');
  must(drive.stale0 && drive.stale0.status === 'stale' && drive.fresh0 && drive.fresh0.status === 'pending', `the authoritative result IS observed after the real drive (stale ${drive.stale0?.id}, pending ${drive.fresh0?.id})`);
  must(drive.status0.segments.records === drive.seeded.recordsJson.length, `the authoritative observation reads the real store (${drive.status0.segments.records} records)`);
  const evidence = writeEvidence('V5-19:315', { drive: 'emptyConsumerDrive+telemetryConsumerDrive', openState: { storeAbsent: empty.storeAbsBeforeProbe, records: empty.statusE?.segments?.records ?? 0, receipts: 0 }, authoritativeObservation: { stale: { id: drive.stale0?.id, status: drive.stale0?.status, ageMin: drive.stale0?.ageMin }, pending: { id: drive.fresh0?.id, status: drive.fresh0?.status }, records: drive.status0.segments.records } });
  const reread = readEvidence('V5-19:315');
  must(reread.item === 'V5-19:315' && reread.openState?.storeAbsent === true && reread.authoritativeObservation?.stale?.status === 'stale' && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:316 — the user-facing result / supported diagnostic of event identity and current operation
// provenance is usable in the normal workflow: the installed CLI's human-mode digest/status/timeline
// render non-empty, the support bundle export wrote a real manifest into the user's Documents dir,
// and the measured support lag answers.
it(rowTitle('V5-19:316', SENTENCES['V5-19:316'], 'driven: human-mode CLI diagnostics render + real support bundle manifest in Documents + measured support lag'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:316', SENTENCES['V5-19:316']);
  expectRowIdentity('V5-19:316', rowTitle('V5-19:316', SENTENCES['V5-19:316']), 'V5-19:316');
  expectGapTie('V5-19:316', 'V5-19:316');
  const drive = await telemetryConsumerDrive();
  must(typeof drive.human.digest === 'string' && drive.human.digest.trim().length > 0, `the human-mode digest diagnostic renders (got ${drive.human.digest.trim().length} chars)`);
  must(typeof drive.human.status === 'string' && drive.human.status.trim().length > 0, 'the human-mode status diagnostic renders');
  must(typeof drive.human.timeline === 'string' && drive.human.timeline.trim().length > 0, 'the human-mode timeline diagnostic renders');
  must(drive.manifests.length >= 1, `the support bundle diagnostic is real: ${drive.manifests.length} manifest(s) written into the isolated HOME's Documents dir`);
  const manifest = drive.manifests[drive.manifests.length - 1];
  must(typeof manifest.json?.generated_at === 'string' && manifest.json.generated_at.length > 0, `the manifest carries its real generated_at (${manifest.json?.generated_at})`);
  must(Number.isFinite(drive.status0.support_lag_ms) && drive.status0.support_lag_ms >= 0, `the measured support lag answers (${drive.status0.support_lag_ms}ms)`);
  const evidence = writeEvidence('V5-19:316', { drive: 'telemetryConsumerDrive', humanDiagnostics: { digestChars: drive.human.digest.trim().length, statusChars: drive.human.status.trim().length, timelineChars: drive.human.timeline.trim().length }, supportBundle: { manifests: drive.manifests.length, generatedAt: manifest.json?.generated_at, dir: manifest.dir }, supportLagMs: drive.status0.support_lag_ms, installedVersion: drive.inst.installedVersion });
  const reread = readEvidence('V5-19:316');
  must(reread.item === 'V5-19:316' && reread.humanDiagnostics?.digestChars > 0 && reread.supportBundle?.manifests >= 1 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:317 — event identity and current operation provenance exercised through a SUPPORTED RUNTIME
// BOUNDARY with the intended fixture and policy: the boundary is the installed CLI + the installed
// copy's shipped schema validator; the fixtures are validator-gated identity records + a real
// goal-fold; the policy is proven with a NEGATIVE CONTROL (a malformed fixture is rejected).
it(rowTitle('V5-19:317', SENTENCES['V5-19:317'], 'driven: installed CLI + shipped validator boundary, identity fixtures validator-gated, malformed-fixture negative control'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:317', SENTENCES['V5-19:317']);
  expectRowIdentity('V5-19:317', rowTitle('V5-19:317', SENTENCES['V5-19:317']), 'V5-19:317');
  expectGapTie('V5-19:317', 'V5-19:317');
  const drive = await telemetryConsumerDrive();
  const negative = await validatorNegativeControl(drive.inst, 'V5-19:317');
  must(drive.supportRedactionVersion && drive.supportRedactionVersion.length > 0, 'the boundary policy resolved the INSTALLED copy\'s own shipped constant (no hardcoded stamp)');
  must(drive.seeded.recordsJson.length === 7 && drive.status0.segments.records === 7, `the identity fixtures crossed the boundary after validator gating and read back whole (7 records)`);
  const receiptEntries = (drive.timeline0.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])].map((p) => p.id));
  const receipts = [...new Set(receiptEntries)].sort();
  must(JSON.stringify(receipts) === JSON.stringify(['jB44Running', 'jB44Stalled']), `the fold fixture's provenance joins at the boundary (grouped ${receiptEntries.length} entries, unique ${JSON.stringify(receipts)})`);
  must(negative.rejected === true && negative.errorCount > 0, `the policy has teeth: the malformed fixture is REJECTED by the installed validator (${negative.errorCount} errors)`);
  const evidence = writeEvidence('V5-19:317', { drive: 'telemetryConsumerDrive+validatorNegativeControl', boundary: { cli: 'installed ukit telemetry', validator: 'src/core/observability/schema/validate.js (installed copy)', redactionVersion: drive.supportRedactionVersion }, fixtures: { records: drive.seeded.recordsJson.length, receiptEntries: receiptEntries.length, receipts }, negativeControl: negative });
  const reread = readEvidence('V5-19:317');
  must(reread.item === 'V5-19:317' && reread.negativeControl?.rejected === true && reread.fixtures?.records === 7 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:318 — AUTHORIZED SCOPED test fixtures for mutation, failure injection, or recovery along
// event identity and current operation provenance: the scoped fixture is the active segment file in
// an isolated temp project, every record is gated by the installed copy's shipped validator before
// it is written, the failure injection is a corrupt line in that same scoped file, and the recovery
// restores it; the user-state mutation lands through the installed CLI's own authorized command.
it(rowTitle('V5-19:318', SENTENCES['V5-19:318'], 'driven: scoped validator-gated segment fixture + corrupt-line injection + recovery + authorized memory mutation'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:318', SENTENCES['V5-19:318']);
  expectRowIdentity('V5-19:318', rowTitle('V5-19:318', SENTENCES['V5-19:318']), 'V5-19:318');
  expectGapTie('V5-19:318', 'V5-19:318');
  const mutation = await mutationRecoveryDrive();
  must(mutation.project.startsWith(mutation.inst.tracker.root), `the fixture is SCOPED to an isolated temp project (${mutation.obsFile})`);
  must(mutation.obsFile.endsWith('.ukit/storage/observability/segments/active.jsonl'), 'the scoped fixture is the real active segment file');
  must(mutation.records === 2 && mutation.digest0.coverage.records_read === 2, `the validator-gated fixtures are the only content the digest reads (${mutation.digest0.coverage.records_read})`);
  must(mutation.injection.readGapsAfter >= 1, `the authorized failure injection surfaced its typed read gap (got ${mutation.injection.readGapsAfter})`);
  must(mutation.recovery.readGapsAfter === 0 && mutation.recovery.recordsRead === 2, `the recovery restored the scoped fixture (gaps ${mutation.recovery.readGapsAfter}, records ${mutation.recovery.recordsRead})`);
  must(mutation.memory.addedVia === 'ukit memory --user add' && fs.existsSync(mutation.memoryStore), 'the user-state mutation landed through the installed CLI\'s authorized command');
  const evidence = writeEvidence('V5-19:318', { drive: 'mutationRecoveryDrive', scopedFixture: { obsFile: mutation.obsFile, projectIsolated: true, records: mutation.records }, failureInjection: mutation.injection, recovery: mutation.recovery, authorizedMutation: mutation.memory });
  const reread = readEvidence('V5-19:318');
  must(reread.item === 'V5-19:318' && reread.failureInjection?.readGapsAfter >= 1 && reread.recovery?.readGapsAfter === 0 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-19:319 — a missing authentic observation for replay, stale evidence, and no-progress stays
// VISIBLE with an EXACT PREREQUISITE rather than recording a pass: the authentic store path is named
// and proven absent, the installed CLI honestly reports no-data (zero records, zero receipts), and
// the exact prerequisite (a real seeded store + fold, as the telemetry drive builds it) is recorded.
it(rowTitle('V5-19:319', SENTENCES['V5-19:319'], 'driven: authentic store proven absent + CLI honest no-data (0 records, 0 receipts) + exact prerequisite recorded'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:319', SENTENCES['V5-19:319']);
  expectRowIdentity('V5-19:319', rowTitle('V5-19:319', SENTENCES['V5-19:319']), 'V5-19:319');
  expectGapTie('V5-19:319', 'V5-19:319');
  const empty = await emptyConsumerDrive();
  must(empty.storeAbsBeforeProbe === true, `the missing authentic observation is VISIBLE: ${empty.authenticStorePath} is absent before the probe`);
  must((empty.statusE?.segments?.records ?? 0) === 0, `the CLI records no-data instead of a pass (records: ${JSON.stringify(empty.statusE?.segments?.records)})`);
  const receipts = ((empty.timelineE?.traces ?? [])).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]);
  must(receipts.length === 0, `no stale/pending receipt is fabricated for the missing observation (got ${JSON.stringify(receipts)})`);
  must((empty.digestE?.traces_total ?? 0) === 0, `the digest honestly reports no traces for the missing observation (got ${JSON.stringify(empty.digestE?.traces_total)})`);
  // The EXACT prerequisite for an authentic observation is the real seeded store + fold — proven by
  // the authoritative drive that DOES observe it (reference, not assumption):
  const authoritative = await telemetryConsumerDrive();
  must(authoritative.status0.segments.records === authoritative.seeded.recordsJson.length, `the prerequisite is exact: the same store path WITH ${authoritative.seeded.recordsJson.length} validator-gated records + a goal-fold yields real observations`);
  const evidence = writeEvidence('V5-19:319', { drive: 'emptyConsumerDrive+telemetryConsumerDrive', missingObservation: { authenticStorePath: empty.authenticStorePath, storeAbsent: empty.storeAbsBeforeProbe, records: empty.statusE?.segments?.records ?? 0, traces: empty.digestE?.traces_total ?? 0, receipts: 0 }, exactPrerequisite: { storePath: empty.authenticStorePath, requires: 'validator-gated records + goal-fold + hook-latency rows (the telemetry drive\'s fixture set)', provenBy: 'telemetryConsumerDrive', recordsWhenPresent: authoritative.status0.segments.records } });
  const reread = readEvidence('V5-19:319');
  must(reread.item === 'V5-19:319' && reread.missingObservation?.storeAbsent === true && reread.exactPrerequisite?.recordsWhenPresent === 7 && reread.publishedVersion, 'evidence artifact validates back');
});

// Local structural check: the memory store path is a real file the installed CLI wrote.
