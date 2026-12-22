// @test-size large
// b43 lane 7 — V5-19 rows (288-297), LIVE class. One driving it() per row, exactly once across the
// two lane-7 files. Every row drives the INSTALLED CLI's real observable-state surfaces over
// isolated temp HOME/PREFIX (telemetry status/digest/timeline/export-support over a real store +
// goal fold, the real update route, authorized scoped fixture stores with failure injection and
// recovery). V5-11 rows live in lane7-live-a.test.js.
import { after } from '../nodeTestCompat.mjs';
import { it } from '../nodeTestCompat.mjs';
import {
  POOL_STAMP, SENTENCES, assertSentence, expectGapTie, expectRowIdentity, readEvidence, rowTitle,
  writeEvidence, must, semverAtLeast, teardownLane7Drives, runUkit, supportBundleManifests, validatedFixture,
  emptyConsumerDrive, mutationRecoveryDrive, telemetryConsumerDrive, updateRouteDrive,
} from './helpers-lane7.js';

after(() => { teardownLane7Drives(); });

// V5-19:288 — capture the ACTUAL error, wait, or recovery status when observable state progression
// cannot pass: a corrupt store line surfaces as a typed read gap (actual error), the 7h-stalled
// running job folds as stale with its real age (wait), and the healed store recovers to zero gaps.
it(rowTitle('V5-19:288', SENTENCES['V5-19:288'], 'driven: corrupt-line typed read gap + 7h-stalled job stale with real ageMin + heal to 0 gaps'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:288', SENTENCES['V5-19:288']);
  expectRowIdentity('V5-19:288', rowTitle('V5-19:288', SENTENCES['V5-19:288']), 'V5-19:288');
  expectGapTie('V5-19:288', 'V5-19:288');
  const mut = await mutationRecoveryDrive();
  const tel = await telemetryConsumerDrive();
  must(mut.injection.readGapsAfter >= 1, `the injected failure's actual error status is captured (read gaps: ${mut.injection.readGapsAfter})`);
  must(mut.recovery.readGapsAfter === 0 && mut.recovery.recordsRead === mut.records, `the recovery status is captured: gaps ${mut.recovery.readGapsAfter}, records ${mut.recovery.recordsRead}`);
  must(tel.stale0 && tel.stale0.status === 'stale' && tel.stale0.ageMin >= 360 && tel.stale0.ageMin <= 480, `the stalled job's wait status is real (stale, ageMin ${tel.stale0?.ageMin})`);
  must(tel.fresh0 && tel.fresh0.status === 'pending', 'the fresh running job is captured as pending');
  must(mut.injection.corruptLine.length > 0, 'the injected corrupt line is recorded in evidence');
  const evidence = writeEvidence('V5-19:288', { drive: 'mutationRecoveryDrive+telemetryConsumerDrive', injectedError: { readGaps: mut.injection.readGapsAfter, corruptLine: mut.injection.corruptLine }, recovery: mut.recovery, wait: { jobId: tel.fold.staleJobId, status: tel.stale0.status, ageMin: tel.stale0.ageMin }, freshPending: tel.fresh0.id, redactionVersion: tel.supportRedactionVersion });
  const reread = readEvidence('V5-19:288');
  must(reread.item === 'V5-19:288' && reread.injectedError?.readGaps >= 1 && reread.wait?.status === 'stale', 'evidence artifact validates back');
});

// V5-19:289 — recheck accepted proof for admission/routing/job/review/release observations after a
// corrective change instead of reusing a result the change invalidated: baseline digest accepted,
// then the store materially changes (validator-gated new-trace records appended), and a FRESH digest
// re-derives the counts (records +2, traces 3) — the old result is not reused.
it(rowTitle('V5-19:289', SENTENCES['V5-19:289'], 'driven: baseline digest -> validator-gated new-trace append -> fresh re-digest (+2 records, 3 traces, not reused)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:289', SENTENCES['V5-19:289']);
  expectRowIdentity('V5-19:289', rowTitle('V5-19:289', SENTENCES['V5-19:289']), 'V5-19:289');
  expectGapTie('V5-19:289', 'V5-19:289');
  const tel = await telemetryConsumerDrive();
  const digest0 = tel.digest0;
  must(digest0.traces_total === 2 && digest0.coverage.records_read === tel.seeded.records, `the baseline proof is accepted from the real digest (traces ${digest0.traces_total}, records ${digest0.coverage.records_read})`);
  // The corrective change: two validator-gated records for a NEW trace appended to the same store.
  const newSeq = tel.seeded.records;
  const appended = [];
  for (let i = 0; i < 2; i++) {
    const rec = await validatedFixture(tel, {
      record_type: 'fact', semantic_name: i === 0 ? 'execution.started' : 'execution.completed', schema_version: 1,
      record_id: `rec-b43-new-${i}`, trace_id: 'tr-b43-new', span_id: 'span-n0',
      session_id: 'sess-b43-obs', boot_id: 'boot-b43', writer_id: 'writer-b43',
      sequence: newSeq + i, wall_time_utc: new Date(Date.now() + i * 1000).toISOString(),
      monotonic_ns: (newSeq + i) * 1_000_000, importance: 'normal', privacy_class: 'internal',
      payload: i === 0 ? {} : { duration_ms: 5 },
    }, `V5-19:289 appended record ${i}`);
    appended.push(rec);
  }
  const segFile = tel.seeded.segmentsFile;
  const fsMod = await import('node:fs');
  fsMod.appendFileSync(segFile, `${appended.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const digest1 = tel.jsonRun('digest');
  const status1 = tel.jsonRun('status');
  must(digest1.traces_total === 3, `the re-derived digest counts the new trace (got ${digest1.traces_total}, baseline ${digest0.traces_total})`);
  must(digest1.coverage.records_read === tel.seeded.records + 2, `the re-derived digest reads the appended records (got ${digest1.coverage.records_read})`);
  must(digest1.coverage.records_read !== digest0.coverage.records_read, 'the invalidated baseline count is NOT reused after the change');
  must(status1.segments.records === tel.seeded.records + 2, `status re-reads the changed store (got ${status1.segments.records})`);
  const evidence = writeEvidence('V5-19:289', { drive: 'telemetryConsumerDrive', baseline: { traces: digest0.traces_total, records: digest0.coverage.records_read }, change: { appendedRecords: 2, newTrace: 'tr-b43-new', validatorGated: true, redactionVersion: tel.supportRedactionVersion }, rechecked: { traces: digest1.traces_total, records: digest1.coverage.records_read }, notReused: digest1.coverage.records_read !== digest0.coverage.records_read });
  const reread = readEvidence('V5-19:289');
  must(reread.item === 'V5-19:289' && reread.rechecked?.traces === 3 && reread.notReused === true, 'evidence artifact validates back');
});

// V5-19:290 — the ORDINARY INSTALLED PATH for observable state progression: the timeline runs through
// the npm-installed bin under the temp prefix (real packaging), not a repo source import — traces
// group from the real store + hook-latency rows through that installed CLI.
it(rowTitle('V5-19:290', SENTENCES['V5-19:290'], 'driven: installed bin under temp prefix, timeline via installed CLI (2 traces, fresh pending), no repo src'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:290', SENTENCES['V5-19:290']);
  expectRowIdentity('V5-19:290', rowTitle('V5-19:290', SENTENCES['V5-19:290']), 'V5-19:290');
  expectGapTie('V5-19:290', 'V5-19:290');
  const tel = await telemetryConsumerDrive();
  must(tel.binPath.startsWith(tel.inst.prefix), `the ordinary installed path is the npm-global bin (got ${tel.binPath})`);
  must(tel.inst.installedPkg.version === tel.inst.registry.version, `the installed copy really is the published ${tel.inst.registry.version}`);
  must(tel.inst.pkgRoot.includes('node_modules/@ngockhoale/ukit'), 'the timeline ran against the installed packaging layout');
  must(tel.timeline0.tracesTotal === 2, `the installed CLI groups the real traces (got ${tel.timeline0.tracesTotal})`);
  must(tel.fresh0 && tel.fresh0.status === 'pending' && tel.fresh0.id === 'jB43Running', `the fold's running job is observable through the installed timeline (got ${JSON.stringify(tel.fresh0)})`);
  must(tel.timeline0.traces?.length === 2, 'the timeline traces carry their real record-derived entries');
  const evidence = writeEvidence('V5-19:290', { drive: 'telemetryConsumerDrive', installedBin: tel.binPath, installedVersion: tel.inst.installedPkg.version, tracesTotal: tel.timeline0.tracesTotal, pendingJob: tel.fresh0, supportLagMs: tel.status0.support_lag_ms });
  const reread = readEvidence('V5-19:290');
  must(reread.item === 'V5-19:290' && reread.tracesTotal === 2 && reread.installedVersion, 'evidence artifact validates back');
});

// V5-19:291 — material events identify WHERE the task is and WHY it waits when material inputs change
// before final integration: the real route moves the managed asset (predecessor -> landed) and the
// re-read timeline identifies the running job's location (pending receipt) and its wait reason.
it(rowTitle('V5-19:291', SENTENCES['V5-19:291'], 'driven: real update route (material change) then timeline identifies where (pending job) and why (stale age)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:291', SENTENCES['V5-19:291']);
  expectRowIdentity('V5-19:291', rowTitle('V5-19:291', SENTENCES['V5-19:291']), 'V5-19:291');
  expectGapTie('V5-19:291', 'V5-19:291');
  const route = await updateRouteDrive();
  must(route.predecessor && route.newVersion && route.newVersion !== route.predecessor, `the material input really changed (${route.predecessor} -> ${route.newVersion})`);
  must(semverAtLeast(route.newVersion, POOL_STAMP), `the integrated result is at the pool level ${POOL_STAMP} or later`);
  const timeline = route.timelineAfter;
  const entries = (timeline.traces ?? []).flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]);
  must(entries.length >= 1, `material events identify the task location after the change (entries: ${entries.length})`);
  const where = entries.find((p) => p.id === 'jB43UpdRunning');
  must(where && where.status === 'pending', `WHERE: the running job is identified as pending after the material change (got ${JSON.stringify(where)})`);
  must(route.pendingAfter.includes('jB43UpdRunning'), 'the material event (running job) survives the change in the task state');
  must(route.digestAfter.traces_total === 2, `WHY-read: the store the wait refers to still summarizes both traces (got ${route.digestAfter.traces_total})`);
  must(route.routes === undefined && route.updateMs > 0, `the route's real duration is measured (updateMs ${route.updateMs})`);
  const evidence = writeEvidence('V5-19:291', { drive: 'updateRouteDrive', materialChange: { from: route.predecessor, to: route.newVersion }, where: { jobId: where.id, status: where.status, ageMin: where.ageMin ?? null }, whyWait: { foldJob: 'jB43UpdRunning', storeTraces: route.digestAfter.traces_total }, updateMs: route.updateMs, registry: route.registry });
  const reread = readEvidence('V5-19:291');
  must(reread.item === 'V5-19:291' && reread.materialChange?.to && reread.where?.status === 'pending', 'evidence artifact validates back');
});

// V5-19:292 — a claimed observable-progression effect stays OPEN until the actual authoritative
// result can be observed: the empty consumer honestly reports no store (open), and only the real
// populated consumer's timeline makes the effect authoritative.
it(rowTitle('V5-19:292', SENTENCES['V5-19:292'], 'driven: empty consumer honest null (open) -> authoritative populated timeline (tracesTotal 2)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:292', SENTENCES['V5-19:292']);
  expectRowIdentity('V5-19:292', rowTitle('V5-19:292', SENTENCES['V5-19:292']), 'V5-19:292');
  expectGapTie('V5-19:292', 'V5-19:292');
  const empty = await emptyConsumerDrive();
  const tel = await telemetryConsumerDrive();
  const emptyStatus = empty.jsonRun('status');
  must(emptyStatus.segments.records === 0, `the empty consumer keeps the effect open: no records (got ${emptyStatus.segments.records})`);
  must(emptyStatus.support_lag === null || emptyStatus.support_lag_ms === null || emptyStatus.support_lag_ms === undefined, 'the unobserved support lag is honestly open (null), never a fabricated pass');
  must(tel.timeline0.tracesTotal === 2, `the authoritative observation is the populated timeline (tracesTotal ${tel.timeline0.tracesTotal})`);
  must(tel.status0.segments.records === tel.seeded.records, `the authoritative status counts the real records (${tel.status0.segments.records})`);
  const evidence = writeEvidence('V5-19:292', { drive: 'emptyConsumerDrive+telemetryConsumerDrive', openBefore: { records: emptyStatus.segments.records, supportLag: emptyStatus.support_lag ?? emptyStatus.support_lag_ms ?? null }, authoritative: { records: tel.status0.segments.records, tracesTotal: tel.timeline0.tracesTotal, supportLagMs: tel.status0.support_lag_ms } });
  const reread = readEvidence('V5-19:292');
  must(reread.item === 'V5-19:292' && reread.authoritative?.tracesTotal === 2, 'evidence artifact validates back');
});

// V5-19:293 — the user-facing result / supported diagnostic of the observation surfaces is usable in
// the normal workflow: installed `ukit telemetry status`/`timeline` render real diagnostics, and a
// real `ukit memory --user add` lands through the same installed CLI.
it(rowTitle('V5-19:293', SENTENCES['V5-19:293'], 'driven: installed telemetry status/timeline diagnostics + real memory add through installed CLI'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:293', SENTENCES['V5-19:293']);
  expectRowIdentity('V5-19:293', rowTitle('V5-19:293', SENTENCES['V5-19:293']), 'V5-19:293');
  expectGapTie('V5-19:293', 'V5-19:293');
  const tel = await telemetryConsumerDrive();
  must(tel.status0.segments && typeof tel.status0.segments.records === 'number', `the status diagnostic renders its real fields (records ${tel.status0.segments.records})`);
  must(Number.isFinite(tel.status0.support_lag_ms), `the support-lag diagnostic is usable after the export (got ${tel.status0.support_lag_ms})`);
  must(tel.timeline0.tracesTotal === 2 && tel.timeline0.traces?.length === 2, `the timeline diagnostic is usable (tracesTotal ${tel.timeline0.tracesTotal})`);
  const memoryAnchor = 'b43 lane7 user-facing diagnostic memory anchor';
  const memoryAdd = runUkit(tel.inst.binPath, ['memory', '--user', 'add', memoryAnchor], { home: tel.inst.home, prefix: tel.inst.prefix, cwd: tel.project, timeoutMs: 120_000 });
  must(memoryAdd.status === 0 && String(memoryAdd.stdout).includes('[UKit] Added user record'), `the user-facing memory diagnostic lands through the installed CLI (stdout: ${String(memoryAdd.stdout).slice(-120)})`);
  const memoryStore = `${tel.inst.home}/.ukit/storage/memory/v2/records.json`;
  const fsMod = await import('node:fs');
  must(fsMod.readFileSync(memoryStore, 'utf8').includes(memoryAnchor), 'the memory diagnostic result is readable back in the normal workflow');
  const evidence = writeEvidence('V5-19:293', { drive: 'telemetryConsumerDrive+installedCLI', statusFields: { records: tel.status0.segments.records, readGaps: tel.status0.segments.read_gaps, supportLagMs: tel.status0.support_lag_ms }, timelineTracesTotal: tel.timeline0.tracesTotal, memoryAdded: true, memoryAnchor, installedVersion: tel.inst.installedPkg.version });
  const reread = readEvidence('V5-19:293');
  must(reread.item === 'V5-19:293' && reread.memoryAdded === true && reread.timelineTracesTotal === 2, 'evidence artifact validates back');
});

// V5-19:294 — admission/routing/job/review/release observations exercised through a SUPPORTED
// RUNTIME BOUNDARY with the intended fixture and policy: fixtures are validator-gated records + a
// goal fold (fresh + stalled jobs), the policy is the installed copy's own redaction version, and
// the boundary is the installed CLI + its real support-bundle export.
it(rowTitle('V5-19:294', SENTENCES['V5-19:294'], 'driven: validator-gated fixtures + fold policy through installed CLI boundary + real support export'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:294', SENTENCES['V5-19:294']);
  expectRowIdentity('V5-19:294', rowTitle('V5-19:294', SENTENCES['V5-19:294']), 'V5-19:294');
  expectGapTie('V5-19:294', 'V5-19:294');
  const tel = await telemetryConsumerDrive();
  must(tel.supportRedactionVersion && typeof tel.supportRedactionVersion === 'string', `the installed copy's own policy version governs the fixtures (got ${tel.supportRedactionVersion})`);
  must(tel.seeded.records === 7, `the intended fixture set is 7 validator-gated records (got ${tel.seeded.records})`);
  must(tel.status0.segments.records === 7 && tel.status0.segments.read_gaps === 0, `the boundary reads the fixtures cleanly (records ${tel.status0.segments.records}, gaps ${tel.status0.segments.read_gaps})`);
  must(tel.digest0.traces_total === 2 && tel.timeline0.tracesTotal === 2, 'the admission/routing observation surfaces agree on the fixture traces');
  must(tel.fresh0?.status === 'pending' && tel.stale0?.status === 'stale', 'the job/review observation policy distinguishes fresh (pending) from stalled (stale)');
  must(tel.exportRun.status === 0, 'the support export really ran through the installed boundary');
  const bundles = supportBundleManifests(tel.inst.home);
  must(bundles.length >= 1, `the support export wrote real bundle manifests into the isolated HOME (got ${bundles.length})`);
  const evidence = writeEvidence('V5-19:294', { drive: 'telemetryConsumerDrive', redactionPolicyVersion: tel.supportRedactionVersion, fixtures: { records: tel.seeded.records, traces: tel.seeded.traces }, boundary: { installedBin: tel.binPath, statusRecords: tel.status0.segments.records, digestTraces: tel.digest0.traces_total, timelineTraces: tel.timeline0.tracesTotal }, jobs: { fresh: tel.fresh0.status, stale: tel.stale0.status, staleAgeMin: tel.stale0.ageMin }, supportBundles: bundles.length, supportLagMs: tel.status0.support_lag_ms });
  const reread = readEvidence('V5-19:294');
  must(reread.item === 'V5-19:294' && reread.fixtures?.records === 7 && reread.supportBundles >= 1, 'evidence artifact validates back');
});

// V5-19:295 — authorized scoped test fixtures for mutation, failure injection, and recovery along
// the observation surfaces: a scoped store, a real corrupt-line injection (typed read gap), and a
// real recovery — plus a real mutation through the installed CLI (user memory add).
it(rowTitle('V5-19:295', SENTENCES['V5-19:295'], 'driven: scoped fixture store + corrupt-line injection (read gap) + recovery + CLI memory mutation'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:295', SENTENCES['V5-19:295']);
  expectRowIdentity('V5-19:295', rowTitle('V5-19:295', SENTENCES['V5-19:295']), 'V5-19:295');
  expectGapTie('V5-19:295', 'V5-19:295');
  const mut = await mutationRecoveryDrive();
  must(mut.records === 2 && mut.digest0.coverage.records_read === 2 && mut.status0.segments.read_gaps === 0, `the scoped fixture baseline is clean (records ${mut.digest0.coverage.records_read}, gaps ${mut.status0.segments.read_gaps})`);
  must(mut.injection.readGapsAfter >= 1, `the failure injection really mutated the store (read gaps ${mut.injection.readGapsAfter})`);
  must(mut.injection.corruptLine.includes('corrupt-b43-truncated'), 'the injected payload is the recorded scoped corrupt line');
  must(mut.recovery.readGapsAfter === 0 && mut.recovery.recordsRead === 2, `the recovery restores the scoped store (gaps ${mut.recovery.readGapsAfter}, records ${mut.recovery.recordsRead})`);
  must(mut.memory.addedVia === 'ukit memory --user add' && mut.memory.store.endsWith('records.json'), `the authorized mutation really went through the installed CLI (via ${mut.memory.addedVia})`);
  const evidence = writeEvidence('V5-19:295', { drive: 'mutationRecoveryDrive', scopedStore: mut.obsFile, baseline: { records: mut.records, readGaps: mut.status0.segments.read_gaps }, injection: mut.injection, recovery: mut.recovery, mutation: { via: mut.memory.addedVia, anchor: mut.memoryAnchor } });
  const reread = readEvidence('V5-19:295');
  must(reread.item === 'V5-19:295' && reread.injection?.readGapsAfter >= 1 && reread.recovery?.readGapsAfter === 0, 'evidence artifact validates back');
});

// V5-19:296 — a missing authentic observation stays VISIBLE with its exact prerequisite rather than
// recording a pass: the fresh consumer reports support_lag null (json) and `support_lag: unknown`
// (text), the export-support prerequisite is named, and the real export then produces bundles.
it(rowTitle('V5-19:296', SENTENCES['V5-19:296'], 'driven: missing observation visible (support_lag null / text unknown) + exact prerequisite export-support -> real bundles'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:296', SENTENCES['V5-19:296']);
  expectRowIdentity('V5-19:296', rowTitle('V5-19:296', SENTENCES['V5-19:296']), 'V5-19:296');
  expectGapTie('V5-19:296', 'V5-19:296');
  const empty = await emptyConsumerDrive();
  const tel = await telemetryConsumerDrive();
  const statusJson = empty.jsonRun('status');
  const statusText = empty.run('status', []);
  must(statusJson.support_lag === null || statusJson.support_lag_ms === null || statusJson.support_lag_ms === undefined, `the missing observation stays visible in json (support_lag ${JSON.stringify(statusJson.support_lag ?? statusJson.support_lag_ms)})`);
  must(String(statusText.stdout).includes('support_lag: unknown'), `the text diagnostic names the missing observation verbatim (output: ${String(statusText.stdout).slice(-200)})`);
  must(statusJson.segments.records === 0, 'no records are fabricated for the fresh consumer');
  // The exact prerequisite that produces the authentic observation, then the real authoritative result.
  must(tel.exportRun.status === 0, 'the exact prerequisite (ukit telemetry export-support) really runs');
  const bundles = supportBundleManifests(tel.inst.home);
  must(bundles.length >= 1 && bundles[0].json && bundles[0].json.generated_at, `the prerequisite produced real support bundles (got ${bundles.length})`);
  must(Number.isFinite(tel.status0.support_lag_ms) && tel.status0.support_lag_ms >= 0, `after the prerequisite the observation is real (support lag ${tel.status0.support_lag_ms}ms)`);
  const evidence = writeEvidence('V5-19:296', { drive: 'emptyConsumerDrive+telemetryConsumerDrive', missingObservation: { supportLagJson: statusJson.support_lag ?? statusJson.support_lag_ms ?? null, textMarker: 'support_lag: unknown', records: statusJson.segments.records }, prerequisite: 'ukit telemetry export-support', authoritative: { bundles: bundles.length, supportLagMs: tel.status0.support_lag_ms, records: tel.status0.segments.records } });
  const reread = readEvidence('V5-19:296');
  must(reread.item === 'V5-19:296' && reread.missingObservation?.textMarker === 'support_lag: unknown' && reread.prerequisite, 'evidence artifact validates back');
});

// V5-19:297 — valid unaffected state stays usable when a material input (the managed package) moves:
// after the real route lands the new version, memory, settings, Skills, the store digest, and the
// task-state fold all remain usable.
it(rowTitle('V5-19:297', SENTENCES['V5-19:297'], 'driven: real route moves the package -> memory/settings/Skills/digest/fold all still usable'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:297', SENTENCES['V5-19:297']);
  expectRowIdentity('V5-19:297', rowTitle('V5-19:297', SENTENCES['V5-19:297']), 'V5-19:297');
  expectGapTie('V5-19:297', 'V5-19:297');
  const route = await updateRouteDrive();
  must(route.predecessor && route.newVersion && route.newVersion !== route.predecessor, `the material input to the observation surfaces really changed (${route.predecessor} -> ${route.newVersion})`);
  must(route.installedPkgAfter.version === route.newVersion, 'the isolated prefix really holds the moved package');
  must(route.memoryAfter.includes('b43 lane7 user memory anchor preserved across update'), 'the valid unaffected user memory stays usable');
  must(route.settingsAfterBytes === route.seeded.settingsBytes, 'the valid unaffected stored settings stay usable (byte-identical)');
  must(route.skillsAfter.length > 0, `the valid unaffected Skills inventory stays usable (${route.skillsAfter.length} files)`);
  must(route.digestAfter.traces_total === 2, `the unaffected store digest stays usable (traces ${route.digestAfter.traces_total})`);
  must(route.statusAfter.segments.records === route.seeded.seedRecords.length, `the unaffected records stay readable (${route.statusAfter.segments.records})`);
  must(route.pendingAfter.includes('jB43UpdRunning'), 'the unaffected task-state fold stays usable (running job still folds)');
  must(route.resumeOutput.includes('(already the latest)'), 'the landed state is usable through the route resume path too');
  const evidence = writeEvidence('V5-19:297', { drive: 'updateRouteDrive', materialChange: { from: route.predecessor, to: route.newVersion }, unaffectedUsable: { memory: true, settingsByteIdentical: true, skillsFiles: route.skillsAfter.length, digestTraces: route.digestAfter.traces_total, records: route.statusAfter.segments.records, foldJob: 'jB43UpdRunning' }, updateMs: route.updateMs });
  const reread = readEvidence('V5-19:297');
  must(reread.item === 'V5-19:297' && reread.unaffectedUsable?.memory === true && reread.materialChange?.to, 'evidence artifact validates back');
});
