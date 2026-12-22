// @test-size large
// b44 lane 7 file A — V5-11 rows (308-317), LIVE class. One driving it() per row, exactly once
// across the two lane-7 files. Every row drives the real published package surfaces (registry reads,
// real npm installs into isolated temp consumers, the real `ukit update` route, the installed CLI's
// telemetry/validator boundary) and persists one evidence artifact per row stamped with the observed
// published version. V5-19 rows live in lane7-provenance-b.test.js.
import { after } from '../nodeTestCompat.mjs';
import { it } from '../nodeTestCompat.mjs';
import {
  POOL_STAMP, SENTENCES, assertSentence, expectGapTie, expectRowIdentity, readEvidence, rowTitle,
  writeEvidence, must, semverAtLeast, teardownLane7Drives,
  exactInstallDrive, updateRouteDrive, reevaluateDrive, telemetryConsumerDrive,
  emptyConsumerDrive, mutationRecoveryDrive, validatorNegativeControl,
} from './helpers-lane7.js';

after(() => { teardownLane7Drives(); });

// V5-11:308 — the original job and control state remain recoverable after update, with a DIRECT
// REFERENCE to the actual observed operation: the route output names the real predecessor->candidate
// transition verbatim, the fold's running job still folds as a pending receipt after the update, and
// the stored settings + user memory (control state) read back unchanged.
it(rowTitle('V5-11:308', SENTENCES['V5-11:308'], 'driven: real update route over live registry, original fold job + settings/memory recoverable, transition named verbatim'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:308', SENTENCES['V5-11:308']);
  const row = expectRowIdentity('V5-11:308', rowTitle('V5-11:308', SENTENCES['V5-11:308']), 'V5-11:308');
  expectGapTie('V5-11:308', 'V5-11:308');
  const route = await updateRouteDrive();
  const transition = `Updated: ${route.predecessor} -> ${route.newVersion}`;
  must(route.output.includes(transition), `the route output carries the direct reference to the actual observed operation (${transition})`);
  must(route.predecessor && route.newVersion && route.newVersion !== route.predecessor, 'the update operation really happened on the installed copy');
  must(route.pendingAfter.includes('jB44UpdRunning'), `the ORIGINAL job is recoverable after the update (pending receipts: ${JSON.stringify(route.pendingAfter)})`);
  must(route.settingsAfterBytes === route.seeded.settingsBytes, 'the control state (stored settings) reads back byte-identical after the update');
  must(route.memoryAfter.includes('b44 lane7 user memory anchor preserved across update'), 'the control state (user memory) reads back after the update');
  const evidence = writeEvidence('V5-11:308', { drive: 'updateRouteDrive', observedOperation: transition, predecessor: route.predecessor, landed: route.newVersion, updateMs: route.updateMs, ledgerStatus: row.status, originalJobReceipts: route.pendingAfter, controlState: { settingsPreserved: true, memoryPreserved: true }, registry: route.registry });
  const reread = readEvidence('V5-11:308');
  must(reread.item === 'V5-11:308' && reread.textSha16 === '01569d4baf0bbc83' && reread.observedOperation === transition && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:309 — inspect the REAL case selection and result scope before calling active tasks, jobs,
// and STOP verified: the seeded consumer's real scope (7 validated records, exactly 2 traces) and
// the real case selection the fold produces (one FRESH running job -> pending, one 7h-stalled
// running job -> stale with its real age) are inspected from the installed CLI before any verdict.
it(rowTitle('V5-11:309', SENTENCES['V5-11:309'], 'driven: installed CLI scope inspection (7 records, 2 traces) + real case selection (fresh pending, 7h stale)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:309', SENTENCES['V5-11:309']);
  expectRowIdentity('V5-11:309', rowTitle('V5-11:309', SENTENCES['V5-11:309']), 'V5-11:309');
  expectGapTie('V5-11:309', 'V5-11:309');
  const drive = await telemetryConsumerDrive();
  // Result scope, read from the INSTALLED CLI over the real store:
  must(drive.status0.segments.records === drive.seeded.recordsJson.length, `the inspected scope counts every seeded record (${drive.status0.segments.records}/${drive.seeded.recordsJson.length})`);
  must(drive.digest0.traces_total === 2, `the inspected scope holds exactly 2 traces (got ${drive.digest0.traces_total})`);
  must(drive.timeline0.tracesTotal === 2, `the timeline inspects exactly 2 grouped traces (got ${drive.timeline0.tracesTotal})`);
  // Real case selection: two distinct real cases selected from the fold, before any verified call.
  must(drive.fresh0 && drive.fresh0.status === 'pending', `case 1 selected: the fresh running job folds as pending (got ${JSON.stringify(drive.fresh0)})`);
  must(drive.stale0 && drive.stale0.status === 'stale' && drive.stale0.ageMin >= 360 && drive.stale0.ageMin <= 480, `case 2 selected: the 7h-stalled job folds as stale with its real age (got ${JSON.stringify(drive.stale0)})`);
  must(Number.isFinite(drive.status0.support_lag_ms), `the scope inspection carries a real measured support lag (${drive.status0.support_lag_ms}ms)`);
  const evidence = writeEvidence('V5-11:309', { drive: 'telemetryConsumerDrive', scope: { records: drive.status0.segments.records, traces: drive.digest0.traces_total, timelineTraces: drive.timeline0.tracesTotal }, caseSelection: { freshPending: { id: drive.fresh0?.id, status: drive.fresh0?.status }, stale: { id: drive.stale0?.id, status: drive.stale0?.status, ageMin: drive.stale0?.ageMin } }, supportLagMs: drive.status0.support_lag_ms, installedVersion: drive.inst.installedVersion });
  const reread = readEvidence('V5-11:309');
  must(reread.item === 'V5-11:309' && reread.scope?.traces === 2 && reread.caseSelection?.stale?.status === 'stale' && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:310 — match the behavior of task-state migration and adapter restoration to its BASELINE:
// the full consumer state (settings bytes, memory bytes, Skills inventory, task-state receipts,
// store record count, digest trace count) is checkpointed BEFORE the route and byte-compared after
// — the compatibility claim is bound to that measured match, never asserted in the abstract.
it(rowTitle('V5-11:310', SENTENCES['V5-11:310'], 'driven: full state baseline checkpointed before the real route, byte-compared after (compatibility match)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:310', SENTENCES['V5-11:310']);
  expectRowIdentity('V5-11:310', rowTitle('V5-11:310', SENTENCES['V5-11:310']), 'V5-11:310');
  expectGapTie('V5-11:310', 'V5-11:310');
  const route = await updateRouteDrive();
  must(route.baseline && route.afterCheckpoint, 'the baseline and post-route checkpoints were both captured from the real consumer');
  must(route.baselineMatch === true, 'the post-update behavior byte-matches the pre-update baseline across every state class');
  must(route.baseline.taskStatePending.includes('jB44UpdRunning') && route.afterCheckpoint.taskStatePending.includes('jB44UpdRunning'), 'the task-state migration preserved the fold receipt on both sides of the baseline match');
  must(route.baseline.recordsCount === route.afterCheckpoint.recordsCount && route.baseline.tracesTotal === route.afterCheckpoint.tracesTotal, `store + digest behavior matched (records ${route.baseline.recordsCount}=${route.afterCheckpoint.recordsCount}, traces ${route.baseline.tracesTotal}=${route.afterCheckpoint.tracesTotal})`);
  must(semverAtLeast(route.newVersion, POOL_STAMP), `the migration ran against the real support level or later (landed ${route.newVersion})`);
  const evidence = writeEvidence('V5-11:310', { drive: 'updateRouteDrive', baselineMatch: route.baselineMatch, baseline: route.baseline, afterCheckpoint: route.afterCheckpoint, predecessor: route.predecessor, landed: route.newVersion, updateMs: route.updateMs });
  const reread = readEvidence('V5-11:310');
  must(reread.item === 'V5-11:310' && reread.baselineMatch === true && reread.baseline?.taskStatePending?.includes('jB44UpdRunning') && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:311 — capture the ACTUAL error, wait, or recovery status when active tasks/jobs/STOP cannot
// reach its passing outcome: the corrupt-line failure injection surfaces its real typed read gap,
// the recovery restores zero gaps, and the never-completing 7h running job folds as stale with its
// real measured wait age — all captured from real runs, none synthesized.
it(rowTitle('V5-11:311', SENTENCES['V5-11:311'], 'driven: corrupt-line typed read gap captured + recovery to zero gaps + 7h stale wait status with real age'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:311', SENTENCES['V5-11:311']);
  expectRowIdentity('V5-11:311', rowTitle('V5-11:311', SENTENCES['V5-11:311']), 'V5-11:311');
  expectGapTie('V5-11:311', 'V5-11:311');
  const mutation = await mutationRecoveryDrive();
  const drive = await telemetryConsumerDrive();
  must(mutation.injection.readGapsAfter >= 1, `the actual error is captured: the injected corrupt line surfaces as a typed read gap (got ${mutation.injection.readGapsAfter})`);
  must(mutation.recovery.readGapsAfter === 0 && mutation.recovery.recordsRead === 2, `the recovery status is captured: zero gaps and the whole digest again (${mutation.recovery.recordsRead} records)`);
  must(drive.stale0 && drive.stale0.status === 'stale', `the wait status is captured: the never-completing job folds as stale (got ${JSON.stringify(drive.stale0)})`);
  must(drive.stale0.ageMin >= 360 && drive.stale0.ageMin <= 480, `the captured wait carries the real measured age (${drive.stale0.ageMin}min)`);
  const evidence = writeEvidence('V5-11:311', { drive: 'mutationRecoveryDrive+telemetryConsumerDrive', errorCapture: { mechanism: 'corrupt segment line', readGaps: mutation.injection.readGapsAfter }, waitCapture: { jobId: drive.stale0?.id, status: drive.stale0?.status, ageMin: drive.stale0?.ageMin }, recoveryCapture: { readGapsAfter: mutation.recovery.readGapsAfter, recordsRead: mutation.recovery.recordsRead } });
  const reread = readEvidence('V5-11:311');
  must(reread.item === 'V5-11:311' && reread.errorCapture?.readGaps >= 1 && reread.recoveryCapture?.readGapsAfter === 0 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:312 — recheck accepted proof for task-state migration after a corrective change instead of
// reusing a result the change invalidated: the first landed candidate's proof is INVALIDATED by a
// real npm downgrade (the installed asset regresses to the predecessor), route 2 then re-runs the
// whole verification fresh from the downgraded input and re-lands — checkpoints byte-identical.
it(rowTitle('V5-11:312', SENTENCES['V5-11:312'], 'driven: real npm downgrade invalidates the landed proof -> route 2 re-verifies fresh, checkpoints byte-identical'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:312', SENTENCES['V5-11:312']);
  expectRowIdentity('V5-11:312', rowTitle('V5-11:312', SENTENCES['V5-11:312']), 'V5-11:312');
  expectGapTie('V5-11:312', 'V5-11:312');
  const reeval = await reevaluateDrive();
  must(reeval.materialInputChange.changed === true && reeval.materialInputChange.from !== reeval.materialInputChange.to, `the accepted result was really invalidated (${reeval.materialInputChange.mechanism}: ${reeval.materialInputChange.from} -> ${reeval.materialInputChange.to})`);
  must(reeval.materialInputChange.to === reeval.predecessor, 'the invalidated state is the real downgraded predecessor, not a simulated one');
  must(reeval.routes.length === 2 && reeval.routes[0].exitCode === 0 && reeval.routes[1].exitCode === 0, 'both route runs completed and the second is a FRESH re-verification, not a replay');
  must(reeval.routes[1].from === reeval.predecessor && reeval.routes[1].to === reeval.landed2, `route 2 rechecked its proof from the invalidated input (got ${reeval.routes[1].from} -> ${reeval.routes[1].to})`);
  must(reeval.landed2 !== reeval.predecessor && semverAtLeast(reeval.landed2, reeval.landed1), `the rechecked proof re-lands at or ahead of route 1 (${reeval.landed1} -> ${reeval.landed2})`);
  must(reeval.checkpoints.length === 3 && JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[2]), 'the rechecked state is byte-identical to the original accepted state (no corruption)');
  const evidence = writeEvidence('V5-11:312', { drive: 'reevaluateDrive', invalidatedProof: reeval.materialInputChange, freshRecheck: { route: reeval.routes[1], landed1: reeval.landed1, landed2: reeval.landed2 }, checkpointsIdentical: JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[2]), preserved: reeval.preserved });
  const reread = readEvidence('V5-11:312');
  must(reread.item === 'V5-11:312' && reread.invalidatedProof?.changed === true && reread.freshRecheck?.landed2 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:313 — the ORDINARY INSTALLED PATH for active tasks, jobs, and STOP: the published package is
// really installed (`npm i -g` into a temp prefix), every verify step runs through the installed bin
// with a temp project cwd and an isolated HOME — no repo source tree involved — so packaging and
// adapter behavior (bin shim, node_modules layout, installed identity) is what was exercised.
it(rowTitle('V5-11:313', SENTENCES['V5-11:313'], 'driven: npm i -g temp prefix bin + installed verify steps over temp HOME/project, no repo src'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:313', SENTENCES['V5-11:313']);
  expectRowIdentity('V5-11:313', rowTitle('V5-11:313', SENTENCES['V5-11:313']), 'V5-11:313');
  expectGapTie('V5-11:313', 'V5-11:313');
  const inst = await exactInstallDrive();
  const route = await updateRouteDrive();
  must(inst.binPath.startsWith(inst.prefix), `the ordinary installed path is the npm-global bin under the temp prefix (got ${inst.binPath})`);
  must(inst.installedPkg.version === inst.registry.version, `the installed copy really is the published ${inst.registry.version}`);
  must(inst.pkgRoot.includes('node_modules/@ngockhoale/ukit'), 'the installed packaging root is the real node_modules layout (source-level trees are not exercised)');
  must(route.binPath.startsWith(route.prefix) && route.project.startsWith(route.tracker.root), 'the route verify steps ran through the installed bin with a temp project cwd');
  must(route.installedPkgAfter.version === route.newVersion, `the adapter behavior was exercised on the landed installed copy (${route.installedPkgAfter.version})`);
  must(route.pendingAfter.includes('jB44UpdRunning'), 'the installed-path task state (fold receipt) is observable through the installed CLI after the route');
  const evidence = writeEvidence('V5-11:313', { drive: 'exactInstallDrive+updateRouteDrive', installedBin: inst.binPath, installedVersion: inst.installedPkg.version, publishedVersion: inst.registry.version, pkgRoot: inst.pkgRoot, routeLanded: route.newVersion, routeProject: 'temp cwd (no repo source tree)', receipts: route.pendingAfter });
  const reread = readEvidence('V5-11:313');
  must(reread.item === 'V5-11:313' && reread.installedVersion && reread.routeLanded && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:314 — reevaluate "original job and control state remain recoverable after update" if
// material inputs change before final integration: route -> REAL npm downgrade -> route again, with
// the original job receipt, settings, Skills, memory, and store records checkpointed byte-exact at
// all three checkpoints and no double-applying (exactly one transition per route).
it(rowTitle('V5-11:314', SENTENCES['V5-11:314'], 'driven: route -> real npm downgrade (material change) -> route again, original job + control state byte-recoverable at 3 checkpoints'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:314', SENTENCES['V5-11:314']);
  expectRowIdentity('V5-11:314', rowTitle('V5-11:314', SENTENCES['V5-11:314']), 'V5-11:314');
  expectGapTie('V5-11:314', 'V5-11:314');
  const reeval = await reevaluateDrive();
  must(reeval.materialInputChange.changed === true, `the material input really changed (${reeval.materialInputChange.mechanism})`);
  must(reeval.routes.length === 2 && reeval.routes[0].exitCode === 0 && reeval.routes[1].exitCode === 0, 'the reevaluation ran both routes to completion');
  must(reeval.routes[0].from === reeval.predecessor && reeval.routes[0].to === reeval.landed1, 'route 1 applied exactly one transition');
  must(reeval.routes[1].from === reeval.predecessor && reeval.routes[1].to === reeval.landed2, 'route 2 reevaluated from the regressed input and applied exactly one transition (no double-apply)');
  must(reeval.checkpoints.length === 3 && JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[1]) && JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[2]), 'the original job and control state are byte-recoverable across all 3 checkpoints');
  must(reeval.preserved.taskState === true, 'the ORIGINAL job receipt (fold running job) is recoverable at every checkpoint');
  must(reeval.preserved.settings === true && reeval.preserved.memory === true && reeval.preserved.skills === true, 'the control state (settings, memory, Skills) is recoverable at every checkpoint');
  must(reeval.hostHomeUntouched === true, 'the real host home is untouched throughout');
  const evidence = writeEvidence('V5-11:314', { drive: 'reevaluateDrive', predecessor: reeval.predecessor, landed1: reeval.landed1, landed2: reeval.landed2, materialInputChange: reeval.materialInputChange, routes: reeval.routes, checkpointsIdentical: true, preserved: reeval.preserved, updateMs: reeval.routes.map((r) => r.updateMs) });
  const reread = readEvidence('V5-11:314');
  must(reread.item === 'V5-11:314' && reread.landed1 && reread.landed2 && reread.preserved?.taskState === true && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:315 — an effect claimed for active tasks, jobs, and STOP stays OPEN until the actual
// authoritative result can be observed: the empty consumer honestly reports no store/no receipts
// (the effect is open), and only the real seeded store read by the installed CLI makes the effect
// observable (the fold's running job as a real pending receipt).
it(rowTitle('V5-11:315', SENTENCES['V5-11:315'], 'driven: empty consumer honestly open (no store/receipts) -> authoritative observation via installed CLI (pending receipt)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:315', SENTENCES['V5-11:315']);
  expectRowIdentity('V5-11:315', rowTitle('V5-11:315', SENTENCES['V5-11:315']), 'V5-11:315');
  expectGapTie('V5-11:315', 'V5-11:315');
  const empty = await emptyConsumerDrive();
  const drive = await telemetryConsumerDrive();
  must(empty.storeAbsBeforeProbe === true, 'before any observation the claimed effect is OPEN: the authentic store does not exist');
  must((empty.statusE?.segments?.records ?? 0) === 0, `the open state is visible as no-data, not a fabricated pass (records: ${JSON.stringify(empty.statusE?.segments?.records)})`);
  must(((empty.timelineE?.traces ?? [])).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]).length === 0, 'no receipt is fabricated while the effect is unobserved');
  must(drive.fresh0 && drive.fresh0.status === 'pending', `the authoritative result IS observed after the real drive (pending receipt: ${drive.fresh0?.id})`);
  must(drive.status0.segments.records === drive.seeded.recordsJson.length, `the authoritative observation reads the real store (${drive.status0.segments.records} records)`);
  const evidence = writeEvidence('V5-11:315', { drive: 'emptyConsumerDrive+telemetryConsumerDrive', openState: { storeAbsent: empty.storeAbsBeforeProbe, records: empty.statusE?.segments?.records ?? 0, receipts: 0 }, authoritativeObservation: { pendingId: drive.fresh0?.id, status: drive.fresh0?.status, records: drive.status0.segments.records } });
  const reread = readEvidence('V5-11:315');
  must(reread.item === 'V5-11:315' && reread.openState?.storeAbsent === true && reread.authoritativeObservation?.status === 'pending' && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:316 — the user-facing result / supported diagnostic of task-state migration and adapter
// restoration is usable in the normal workflow: the update route's stdout names the real transition
// and the resume verdict, the landed CLI's diagnostics (status/digest/timeline) respond, and the
// installed CLI's own version line answers — all real surfaces a user actually drives.
it(rowTitle('V5-11:316', SENTENCES['V5-11:316'], 'driven: route stdout transition + resume verdict + landed CLI diagnostics + installed version all usable'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:316', SENTENCES['V5-11:316']);
  expectRowIdentity('V5-11:316', rowTitle('V5-11:316', SENTENCES['V5-11:316']), 'V5-11:316');
  expectGapTie('V5-11:316', 'V5-11:316');
  const inst = await exactInstallDrive();
  const route = await updateRouteDrive();
  const transition = `Updated: ${route.predecessor} -> ${route.newVersion}`;
  must(route.output.includes(transition), `the user-facing result names the real transition (${transition})`);
  must(route.resumeOutput.includes('(already the latest)'), 'the resume diagnostic answers the normal next question (already the latest)');
  must(route.drive.dependentsVerifiedBeforeAccept === true && route.statusAfter && route.digestAfter && route.timelineAfter, 'the landed CLI\'s supported diagnostics (status/digest/timeline) answered during the real workflow');
  must(route.digestAfter.traces_total === 2, `the digest diagnostic is usable over the migrated state (got ${route.digestAfter.traces_total})`);
  must(inst.installedPkg.version === inst.registry.version, `the installed CLI's own identity is usable (${inst.installedPkg.version})`);
  const evidence = writeEvidence('V5-11:316', { drive: 'exactInstallDrive+updateRouteDrive', userFacingResult: transition, resumeDiagnostic: route.resumeOutput.trim().slice(-160), diagnosticsAvailable: ['telemetry status', 'telemetry digest', 'telemetry timeline'], digestTraces: route.digestAfter.traces_total, installedVersion: inst.installedPkg.version });
  const reread = readEvidence('V5-11:316');
  must(reread.item === 'V5-11:316' && reread.userFacingResult?.includes('Updated:') && reread.digestTraces === 2 && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:317 — task-state migration and adapter restoration exercised through a SUPPORTED RUNTIME
// BOUNDARY with the intended fixture and policy: the boundary is the installed CLI + the installed
// copy's shipped schema validator; the fixtures are validator-gated observability records + a real
// goal-fold; the policy is proven with a NEGATIVE CONTROL (a malformed fixture is rejected).
it(rowTitle('V5-11:317', SENTENCES['V5-11:317'], 'driven: installed CLI + shipped validator boundary, validator-gated fixtures, malformed-fixture negative control'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:317', SENTENCES['V5-11:317']);
  expectRowIdentity('V5-11:317', rowTitle('V5-11:317', SENTENCES['V5-11:317']), 'V5-11:317');
  expectGapTie('V5-11:317', 'V5-11:317');
  const drive = await telemetryConsumerDrive();
  const negative = await validatorNegativeControl(drive.inst, 'V5-11:317');
  must(drive.supportRedactionVersion && drive.supportRedactionVersion.length > 0, 'the boundary policy resolved the INSTALLED copy\'s own shipped constant (no hardcoded stamp)');
  must(drive.seeded.recordsJson.length === 7 && drive.status0.segments.records === 7, `the intended fixtures crossed the boundary after validator gating and read back whole (7 records)`);
  must(drive.digest0.traces_total === 2, `the fold fixture joined the boundary policy (2 traces: got ${drive.digest0.traces_total})`);
  must(negative.rejected === true && negative.errorCount > 0, `the policy has teeth: the malformed fixture is REJECTED by the installed validator (${negative.errorCount} errors)`);
  const evidence = writeEvidence('V5-11:317', { drive: 'telemetryConsumerDrive+validatorNegativeControl', boundary: { cli: 'installed ukit telemetry', validator: 'src/core/observability/schema/validate.js (installed copy)', redactionVersion: drive.supportRedactionVersion }, fixtures: { records: drive.seeded.recordsJson.length, traces: drive.digest0.traces_total }, negativeControl: negative });
  const reread = readEvidence('V5-11:317');
  must(reread.item === 'V5-11:317' && reread.negativeControl?.rejected === true && reread.fixtures?.records === 7 && reread.publishedVersion, 'evidence artifact validates back');
});
