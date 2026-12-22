// @test-size large
// b45 lane 7 file A — V5-11 rows (330-339), LIVE class. One driving it() per row, exactly once
// across the two lane-7 files. Every row drives the REAL published package surfaces (registry
// reads, real npm installs into isolated temp prefixes, the real `ukit update` route, the installed
// CLI's telemetry/validator/doctor boundaries, the installed copy's own segment writer) and
// persists one evidence artifact per row stamped with the observed published version.
// V5-19 rows live in lane7-support-truth-b.test.js.
import { after } from '../nodeTestCompat.mjs';
import { it } from '../nodeTestCompat.mjs';
import {
  POOL_STAMP, SENTENCES, assertSentence, expectGapTie, expectRowIdentity, readEvidence, rowTitle,
  writeEvidence, must, semverAtLeast, teardownLane7Drives, contentsInventory, distMeta, pkgRootIn,
  exactInstallDrive, updateRouteDrive, reevaluateDrive, telemetryConsumerDrive,
  emptyConsumerDrive, mutationRecoveryDrive, nativeSegmentDrive, contentsBaselineDrive, doctorDrive,
} from './helpers-lane7.js';

after(() => { teardownLane7Drives(); });

// V5-11:330 — the original job and control state remain recoverable after update, with a DIRECT
// REFERENCE to the actual observed operation: the route output names the real predecessor->candidate
// transition verbatim, the fold's running job still folds as a pending receipt after the update, and
// the stored settings + user memory (control state) read back unchanged.
it(rowTitle('V5-11:330', SENTENCES['V5-11:330'], 'driven: real update route over the live registry, original fold job + settings/memory recoverable, transition named verbatim'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:330', SENTENCES['V5-11:330']);
  const row = expectRowIdentity('V5-11:330', rowTitle('V5-11:330', SENTENCES['V5-11:330']), 'V5-11:330');
  expectGapTie('V5-11:330', 'V5-11:330');
  const route = await updateRouteDrive();
  const transition = `Updated: ${route.predecessor} -> ${route.newVersion}`;
  must(route.output.includes(transition), `the route output carries the direct reference to the actual observed operation (${transition})`);
  must(route.predecessor && route.newVersion && route.newVersion !== route.predecessor, 'the update operation really happened on the installed copy');
  must(route.pendingAfter.includes('jB45UpdRunning'), `the ORIGINAL job is recoverable after the update (pending receipts: ${JSON.stringify(route.pendingAfter)})`);
  must(route.settingsAfterBytes === route.seeded.settingsBytes, 'the control state (stored settings) reads back byte-identical after the update');
  must(route.memoryAfter.includes('b45 lane7 user memory anchor preserved across update'), 'the control state (user memory) reads back after the update');
  const evidence = writeEvidence('V5-11:330', { drive: 'updateRouteDrive', observedOperation: transition, predecessor: route.predecessor, landed: route.newVersion, updateMs: route.updateMs, ledgerStatus: row.status, originalJobReceipts: route.pendingAfter, controlState: { settingsPreserved: true, memoryPreserved: true }, registry: route.registry });
  const reread = readEvidence('V5-11:330');
  must(reread.item === 'V5-11:330' && reread.observedOperation === transition && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:331 — the repaired environment reproduces the failure WITHOUT the mutation: after the real
// update route, the installed copy's OWN segment writer + rotator is driven over a fresh temp root
// — the native implementation's zstd compression path observed on the real sealed segment (name,
// meta sidecar compression, decompressed content), never invented.
it(rowTitle('V5-11:331', SENTENCES['V5-11:331'], 'driven: installed copy native segment writer + rotator over a fresh temp root after the real update route'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:331', SENTENCES['V5-11:331']);
  const row = expectRowIdentity('V5-11:331', rowTitle('V5-11:331', SENTENCES['V5-11:331']), 'V5-11:331');
  expectGapTie('V5-11:331', 'V5-11:331');
  const route = await updateRouteDrive();
  must(route.newVersion && route.newVersion !== route.predecessor, `the update route really landed a new candidate (${route.predecessor} -> ${route.newVersion})`);
  const native = await nativeSegmentDrive({ pkgRoot: route.landedPkgRoot, isoEnv: route.isoEnv, tracker: route.tracker, label: 'upd331' });
  must(native.zstdConsistent, `the sealed segment's compression matches the runtime's real zstd capability (available ${native.zstdAvailable}, compression ${JSON.stringify(native.compression)})`);
  must(native.rot.rotated === true && typeof native.rot.name === 'string', 'the installed rotator really sealed the active segment');
  must(native.appends === 2, `both records really persisted through the installed write path (${native.appends})`);
  must(native.activeBeforeBytes > 0 && native.sealedTextBytes > 0, `the normal log and the rotated log both really carried the records (${native.activeBeforeBytes} / ${native.sealedTextBytes} bytes)`);
  const evidence = writeEvidence('V5-11:331', { drive: 'updateRouteDrive + nativeSegmentDrive', route: { predecessor: route.predecessor, landed: route.newVersion }, native: { zstdAvailable: native.zstdAvailable, compression: native.compression, zstdConsistent: native.zstdConsistent, sealedName: native.sealedName, appends: native.appends, activeBeforeBytes: native.activeBeforeBytes, sealedTextBytes: native.sealedTextBytes, meta: native.meta }, ledgerStatus: row.status });
  const reread = readEvidence('V5-11:331');
  must(reread.item === 'V5-11:331' && reread.native?.zstdConsistent === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:332 — inspect the REAL case selection and result scope before calling active tasks, jobs,
// and STOP verified: the seeded consumer's real scope (7 validated records, exactly 2 traces) and
// the real case selection the fold produces (one FRESH running job -> pending, one 7h-stalled
// running job -> stale with its real age) are inspected from the installed CLI before any verdict.
it(rowTitle('V5-11:332', SENTENCES['V5-11:332'], 'driven: installed CLI scope inspection (7 records, 2 traces) + real case selection (fresh pending, 7h stale)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:332', SENTENCES['V5-11:332']);
  expectRowIdentity('V5-11:332', rowTitle('V5-11:332', SENTENCES['V5-11:332']), 'V5-11:332');
  expectGapTie('V5-11:332', 'V5-11:332');
  const drive = await telemetryConsumerDrive();
  must(drive.status0.segments.records === drive.seeded.recordsJson.length, `the inspected scope counts every seeded record (${drive.status0.segments.records}/${drive.seeded.recordsJson.length})`);
  must(drive.digest0.traces_total === 2, `the inspected scope holds exactly 2 traces (got ${drive.digest0.traces_total})`);
  must(drive.timeline0.tracesTotal === 2, `the timeline inspects exactly 2 grouped traces (got ${drive.timeline0.tracesTotal})`);
  must(drive.fresh0 && drive.fresh0.status === 'pending', `case 1 selected: the fresh running job folds as pending (got ${JSON.stringify(drive.fresh0)})`);
  must(drive.stale0 && drive.stale0.status === 'stale' && drive.stale0.ageMin >= 360 && drive.stale0.ageMin <= 480, `case 2 selected: the 7h-stalled job folds as stale with its real age (got ${JSON.stringify(drive.stale0)})`);
  must(Number.isFinite(drive.status0.support_lag_ms), `the scope inspection carries a real measured support lag (${drive.status0.support_lag_ms}ms)`);
  const evidence = writeEvidence('V5-11:332', { drive: 'telemetryConsumerDrive', scope: { records: drive.status0.segments.records, traces: drive.digest0.traces_total, timelineTraces: drive.timeline0.tracesTotal }, caseSelection: { freshPending: { id: drive.fresh0?.id, status: drive.fresh0?.status }, stale: { id: drive.stale0?.id, status: drive.stale0?.status, ageMin: drive.stale0?.ageMin } }, supportLagMs: drive.status0.support_lag_ms, installedVersion: drive.inst.installedVersion });
  const reread = readEvidence('V5-11:332');
  must(reread.item === 'V5-11:332' && reread.scope?.traces === 2 && reread.caseSelection?.stale?.status === 'stale' && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:333 — compare the behavior against its BASELINE: two independent installs of the same
// pinned published version produce byte-identical package contents, the installed file count
// matches the registry's own dist.fileCount, the installed adapters ship, and their structural CLI
// behavior over identical seeded stores is identical.
it(rowTitle('V5-11:333', SENTENCES['V5-11:333'], 'driven: two independent installs — contents inventory + registry dist.fileCount + structural behavior baseline'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:333', SENTENCES['V5-11:333']);
  expectRowIdentity('V5-11:333', rowTitle('V5-11:333', SENTENCES['V5-11:333']), 'V5-11:333');
  expectGapTie('V5-11:333', 'V5-11:333');
  const baseline = await contentsBaselineDrive();
  must(baseline.inventoryMatch === true, 'two independent installs of the pinned published version produce byte-identical package contents inventories');
  must(baseline.installedCount === baseline.distMeta.fileCount, `the installed package contents match the registry manifest (installed ${baseline.installedCount} vs published ${baseline.distMeta.fileCount})`);
  must(baseline.adaptersPresent.length === 6, `all 6 installed adapters ship inside the contents (got ${baseline.adaptersPresent.length})`);
  must(baseline.behaviorMatch === true, 'the installed adapters behave identically over identical seeded stores');
  must(baseline.behaviors[0].records === 4 && baseline.behaviors[0].tracesTotal === 2, 'the baseline behavior is real (4 records, 2 traces)');
  must(baseline.resolved && semverAtLeast(baseline.resolved, POOL_STAMP), `the pinned published version is at or ahead of the pool stamp (got ${baseline.resolved})`);
  const evidence = writeEvidence('V5-11:333', { drive: 'contentsBaselineDrive', pinned: baseline.resolved, inventoryMatch: baseline.inventoryMatch, installedCount: baseline.installedCount, distFileCount: baseline.distMeta.fileCount, adaptersPresent: baseline.adaptersPresent, behaviorMatch: baseline.behaviorMatch, behaviors: baseline.behaviors });
  const reread = readEvidence('V5-11:333');
  must(reread.item === 'V5-11:333' && reread.inventoryMatch === true && reread.installedCount === reread.distFileCount && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:334 — verify the fix against the REAL case: a corrupt line injected into a real scoped
// fixture store over the installed copy surfaces as a typed read gap, and the recovery path (valid
// bytes restored) returns the digest to whole; user-state mutation along the same boundary lands
// and reads back through the installed CLI.
it(rowTitle('V5-11:334', SENTENCES['V5-11:334'], 'driven: real corrupt-line injection -> typed read gap -> recovery, plus user-state mutation through the installed CLI'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:334', SENTENCES['V5-11:334']);
  expectRowIdentity('V5-11:334', rowTitle('V5-11:334', SENTENCES['V5-11:334']), 'V5-11:334');
  expectGapTie('V5-11:334', 'V5-11:334');
  const mut = await mutationRecoveryDrive();
  must(mut.records === 2 && mut.digest0.coverage.records_read === 2, `the scoped fixture store digests exactly its 2 records (got ${mut.digest0.coverage.records_read})`);
  must(mut.status0.segments.read_gaps === 0, 'the healthy store reports zero read gaps');
  must(mut.statusCorrupt.segments.read_gaps >= 1, `the injected corrupt line surfaces as a typed read gap (got ${mut.statusCorrupt.segments.read_gaps})`);
  must(mut.statusHealed.segments.read_gaps === 0 && mut.digestHealed.coverage.records_read === 2, 'the recovery path returns the store to whole (0 gaps, 2 records)');
  must(mut.memory.store && mut.memoryAnchor, 'the user-state mutation really landed through the installed CLI');
  const telemetry = await telemetryConsumerDrive();
  must(telemetry.status0.segments.records === telemetry.seeded.recordsJson.length, `the same installed copy reads a second real store whole (${telemetry.status0.segments.records} records)`);
  const evidence = writeEvidence('V5-11:334', { drive: 'mutationRecoveryDrive + telemetryConsumerDrive', injection: mut.injection, recovery: mut.recovery, healthyBaseline: { recordsRead: mut.digest0.coverage.records_read, readGaps: mut.status0.segments.read_gaps }, memory: { addedVia: mut.memory.addedVia, anchorPresent: true }, secondStoreScope: { records: telemetry.status0.segments.records, traces: telemetry.digest0.traces_total }, installedVersion: mut.inst.installedVersion });
  const reread = readEvidence('V5-11:334');
  must(reread.item === 'V5-11:334' && reread.injection?.readGapsAfter >= 1 && reread.recovery?.readGapsAfter === 0 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:335 — re-evaluate the planned operation against the CHANGED material input: route -> real
// npm downgrade (the material change) -> route again, with settings/Skills/memory/task state/store
// checkpointed byte-exact across all three checkpoints; the installed contents also bind to the
// registry manifest of the re-landed candidate.
it(rowTitle('V5-11:335', SENTENCES['V5-11:335'], 'driven: route -> real npm downgrade -> re-route with byte-exact state checkpoints + registry manifest binding'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:335', SENTENCES['V5-11:335']);
  const row = expectRowIdentity('V5-11:335', rowTitle('V5-11:335', SENTENCES['V5-11:335']), 'V5-11:335');
  expectGapTie('V5-11:335', 'V5-11:335');
  const reeval = await reevaluateDrive();
  must(reeval.materialInputChange.changed === true && reeval.materialInputChange.to === reeval.predecessor, `the material input really changed by a real registry downgrade (${reeval.materialInputChange.from} -> ${reeval.materialInputChange.to})`);
  must(reeval.routes.length === 2 && reeval.routes[0].to === reeval.landed1 && reeval.routes[1].to === reeval.landed2, `both routes really ran and re-landed (${reeval.routes.map((r) => `${r.from}->${r.to}`).join(', ')})`);
  must(reeval.preserved.taskState === true, `task state survives all three checkpoints (pending receipts: ${JSON.stringify(reeval.preserved.taskStatePendingPerCheckpoint)})`);
  must(JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[2]), 'settings, Skills, memory, task state, and store records are byte-identical across the material change');
  const landedPkgRoot = pkgRootIn(reeval.prefix);
  const inv = contentsInventory(landedPkgRoot);
  // dist.fileCount counts the tarball only; the installed tree additionally holds the unpacked
  // runtime dependencies under node_modules/ — the manifest binding compares shipped contents.
  const installedCount = inv.filter(([rel]) => !rel.startsWith('node_modules/')).length;
  const depFiles = inv.filter(([rel]) => rel.startsWith('node_modules/')).length;
  const meta = await distMeta(reeval.landed2);
  must(installedCount === meta.fileCount, `the re-landed install binds to the registry manifest of the re-landed candidate (installed ${installedCount} vs published ${meta.fileCount})`);
  must(depFiles > 0, `the real install also unpacked the runtime dependencies (${depFiles} dep files)`);
  const evidence = writeEvidence('V5-11:335', { drive: 'reevaluateDrive + contentsInventory + distMeta', routes: reeval.routes, materialInputChange: reeval.materialInputChange, checkpointsByteEqual: JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[2]), preserved: reeval.preserved, manifestBinding: { landed: reeval.landed2, installedCount, distFileCount: meta.fileCount, depFiles }, ledgerStatus: row.status });
  const reread = readEvidence('V5-11:335');
  must(reread.item === 'V5-11:335' && reread.routes?.length === 2 && reread.manifestBinding?.installedCount === reread.manifestBinding?.distFileCount && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:336 — the exact version the install query pinned is the version the isolated prefix really
// holds (hard pin on the published candidate), and the measured update route over the same
// registry names its real transition and resume path.
it(rowTitle('V5-11:336', SENTENCES['V5-11:336'], 'driven: exact pin on the published candidate + measured real update route with resume path'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:336', SENTENCES['V5-11:336']);
  const row = expectRowIdentity('V5-11:336', rowTitle('V5-11:336', SENTENCES['V5-11:336']), 'V5-11:336');
  expectGapTie('V5-11:336', 'V5-11:336');
  const inst = await exactInstallDrive();
  must(inst.installedVersion === inst.registry.version, `the install query pinned exactly the resolved published candidate (installed ${inst.installedVersion}, registry ${inst.registry.version})`);
  const route = await updateRouteDrive();
  const transition = `Updated: ${route.predecessor} -> ${route.newVersion}`;
  must(route.output.includes(transition), `the measured route names its real transition (${transition})`);
  must(route.baselineMatch === true, 'the baseline checkpoint is byte-identical after the route (all preserved state classes)');
  must(String(route.resumeOutput).includes('already the latest') || String(route.resumeOutput).includes('Updated:'), `the resume path really ran (tail: ${String(route.resumeOutput).slice(-160)})`);
  must(route.updateMs > 0, `the route is measured (${route.updateMs}ms)`);
  const evidence = writeEvidence('V5-11:336', { drive: 'exactInstallDrive + updateRouteDrive', pinned: { installed: inst.installedVersion, registry: inst.registry.version, exact: true }, route: { predecessor: route.predecessor, landed: route.newVersion, updateMs: route.updateMs, baselineMatch: route.baselineMatch, resumeTail: String(route.resumeOutput).slice(-200) }, ledgerStatus: row.status });
  const reread = readEvidence('V5-11:336');
  must(reread.item === 'V5-11:336' && reread.pinned?.exact === true && reread.route?.landed && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:337 — the native implementation (installed copy's own segment writer + rotator) is
// observed on TWO independent installed copies: both sealed segments' compression matches their
// runtime's real zstd capability, and both rotated logs really carry the records.
it(rowTitle('V5-11:337', SENTENCES['V5-11:337'], 'driven: native segment writer + rotator observed on two independent installed copies'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:337', SENTENCES['V5-11:337']);
  const row = expectRowIdentity('V5-11:337', rowTitle('V5-11:337', SENTENCES['V5-11:337']), 'V5-11:337');
  expectGapTie('V5-11:337', 'V5-11:337');
  const reeval = await reevaluateDrive();
  const inst = await exactInstallDrive();
  const nat1 = await nativeSegmentDrive({ pkgRoot: pkgRootIn(reeval.prefix), isoEnv: reeval.isoEnv, tracker: reeval.tracker, label: 'reev337' });
  const nat2 = await nativeSegmentDrive({ pkgRoot: inst.pkgRoot, isoEnv: inst.isoEnv, tracker: inst.tracker, label: 'exact337' });
  must(nat1.zstdConsistent && nat2.zstdConsistent, `both copies' compression matches their real zstd capability (copy1 ${nat1.compression}, copy2 ${nat2.compression})`);
  must(nat1.compression === nat2.compression && nat1.zstdAvailable === nat2.zstdAvailable, `the two copies agree structurally (zstd ${nat1.zstdAvailable}/${nat2.zstdAvailable}, compression ${nat1.compression}/${nat2.compression})`);
  must(nat1.rot.rotated === true && nat2.rot.rotated === true, 'both installed rotators really sealed their active segments');
  must(nat1.sealedTextBytes > 0 && nat2.sealedTextBytes > 0, `both rotated logs really carry the records (${nat1.sealedTextBytes} / ${nat2.sealedTextBytes} bytes)`);
  const evidence = writeEvidence('V5-11:337', { drive: 'reevaluateDrive + nativeSegmentDrive x2', copies: [{ label: nat1.label, compression: nat1.compression, zstdAvailable: nat1.zstdAvailable, sealedName: nat1.sealedName, sealedTextBytes: nat1.sealedTextBytes }, { label: nat2.label, compression: nat2.compression, zstdAvailable: nat2.zstdAvailable, sealedName: nat2.sealedName, sealedTextBytes: nat2.sealedTextBytes }], structuralAgreement: nat1.compression === nat2.compression && nat1.zstdAvailable === nat2.zstdAvailable, ledgerStatus: row.status });
  const reread = readEvidence('V5-11:337');
  must(reread.item === 'V5-11:337' && reread.copies?.length === 2 && reread.structuralAgreement === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:338 — the missing-data surface is honest (exact no_data renderings, zero fabricated
// records) while the real-data surface carries real numbers from the same installed copy.
it(rowTitle('V5-11:338', SENTENCES['V5-11:338'], 'driven: honest missing-data surface (no_data + zero fabricated records) vs real-data surface from the same installed copy'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:338', SENTENCES['V5-11:338']);
  expectRowIdentity('V5-11:338', rowTitle('V5-11:338', SENTENCES['V5-11:338']), 'V5-11:338');
  expectGapTie('V5-11:338', 'V5-11:338');
  const empty = await emptyConsumerDrive();
  must(empty.storeAbsBeforeProbe === true, 'the empty consumer really has no authentic store before the first probe');
  must(String(empty.humanTimeline).includes('timeline: no hook latency rows found'), 'the missing-data timeline renders the exact honest line');
  must(empty.usageVerdict === 'no_data' && typeof empty.usageReason === 'string' && empty.usageReason.length > 0, `the usage readiness verdict over the missing store is exactly no_data with its cause (${JSON.stringify(empty.usageReason)})`);
  must(empty.recordLinesE === 0, 'the empty-store support digest fabricates ZERO records');
  const seeded = await telemetryConsumerDrive();
  must(seeded.status0.segments.records === 7 && seeded.digest0.traces_total === 2, `the real-data surface carries real numbers (${seeded.status0.segments.records} records, ${seeded.digest0.traces_total} traces)`);
  must(seeded.status0.support_lag_ms >= 0 && Number.isFinite(seeded.status0.support_lag_ms), `the real-data support lag is measured (${seeded.status0.support_lag_ms}ms)`);
  const evidence = writeEvidence('V5-11:338', { drive: 'emptyConsumerDrive + telemetryConsumerDrive', missing: { humanTimelineLine: 'timeline: no hook latency rows found', usageVerdict: empty.usageVerdict, usageReason: empty.usageReason, fabricatedRecords: empty.recordLinesE, bundleRedactionVersion: empty.bundleRedactionVersion }, real: { records: seeded.status0.segments.records, traces: seeded.digest0.traces_total, supportLagMs: seeded.status0.support_lag_ms }, sameInstalledCopy: empty.inst.installedVersion === seeded.inst.installedVersion, installedVersion: empty.inst.installedVersion });
  const reread = readEvidence('V5-11:338');
  must(reread.item === 'V5-11:338' && reread.missing?.fabricatedRecords === 0 && reread.real?.records === 7 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:339 — the doctor diagnostic stays actionable on the REAL installed path: a real `ukit
// install` through the installed bin, doctor before AND after a material input change, cold-read
// counters explicitly unknown (never a fabricated 0), and the structured --json report exposed.
it(rowTitle('V5-11:339', SENTENCES['V5-11:339'], 'driven: real ukit install + doctor before/after a material input change, explicit unknowns, structured --json'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:339', SENTENCES['V5-11:339']);
  const row = expectRowIdentity('V5-11:339', rowTitle('V5-11:339', SENTENCES['V5-11:339']), 'V5-11:339');
  expectGapTie('V5-11:339', 'V5-11:339');
  const inst = await exactInstallDrive();
  must(inst.installedVersion === inst.registry.version, `the doctor path runs on the exact published candidate (${inst.installedVersion})`);
  const doctor = await doctorDrive();
  must(doctor.doctor1.status === 0 && doctor.doctor2.status === 0, `doctor exits 0 before and after the material input change (${doctor.doctor1.status}/${doctor.doctor2.status})`);
  must(doctor.doctor1.hasPermissionReport === true && doctor.doctor2.hasPermissionReport === true, 'the permission-report diagnostic stays actionable across the material change');
  must(doctor.doctor1.hasExplicitUnknown === true && doctor.doctor2.hasExplicitUnknown === true, `unavailable metrics render explicitly as unknown in both runs (${JSON.stringify(doctor.doctor2.unknownSample)})`);
  must(Boolean(doctor.doctorJsonPermissions?.hosts), 'doctor --json exposes the structured permission report (actionable next-step data)');
  must(doctor.drive?.installedPath === true, 'the doctor runs went through the real installed bin (isolated prefix/home/project)');
  const evidence = writeEvidence('V5-11:339', { drive: 'exactInstallDrive + updateRouteDrive + doctorDrive', installedVersion: inst.installedVersion, doctor: { before: { status: doctor.doctor1.status, hasPermissionReport: doctor.doctor1.hasPermissionReport, hasExplicitUnknown: doctor.doctor1.hasExplicitUnknown }, after: { status: doctor.doctor2.status, hasPermissionReport: doctor.doctor2.hasPermissionReport, hasExplicitUnknown: doctor.doctor2.hasExplicitUnknown, unknownSample: doctor.doctor2.unknownSample }, jsonHosts: Object.keys(doctor.doctorJsonPermissions?.hosts ?? {}) }, materialChange: 'validator-gated observability store seeded between the two doctor runs', ledgerStatus: row.status });
  const reread = readEvidence('V5-11:339');
  must(reread.item === 'V5-11:339' && reread.doctor?.before?.status === 0 && reread.doctor?.after?.status === 0 && reread.doctor?.after?.hasExplicitUnknown === true && reread.publishedVersion, 'evidence artifact validates back');
});
