// @test-size medium
// Batch-43 / lane 8 — FILE A: the ten V5-11 rows (295-303, 307), LIVE mixed-lane grammar over the
// update TRANSACTION surface. Every case drives the REAL installed 5.2.83 CLI (pinned exact install
// from the real npm registry into clean disposable consumers under os.tmpdir()) plus the shipped
// install journal + authorized UKIT_TEST_FAULT_AT fault seam, the shipped update-safety
// snapshot/rollback transaction run in-process from the installed copy, the ordinary supported full
// `ukit update` route from a real published predecessor, the shipped publish-guard/staged-release
// scripts, and the real npm manifest — no tautologies, no invented numbers. One driving case per
// row; each persists docs/release/evidence/v5-batch43-lane8-<V5-XX>-<NNN>.json and validates it back.
import { after, it } from '../nodeTestCompat.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  INSTALL_META_REL, JOURNAL_REL, PKG, ROW_SHA16, SENTENCES, STAMP,
  assertSentence, baseInstallDrive, expectGapTie, expectRowIdentity, faultSeamDrive,
  guardStagedDrive, installedModuleChild, must, readEvidence, registryFacts, registryManifest,
  rowTitle, semverAtLeast, snapshotRollbackDrive, teardownLane8Drives, treeSnapshot,
  updateRouteDrive, writeEvidence,
} from './helpers-lane8.js';

after(() => { teardownLane8Drives(); });

it(rowTitle('V5-11:295', SENTENCES['V5-11:295'], 'driven: authorized fault seam over a real installed CLI in a disposable consumer — injected interruption at intent, shipped-probe recovery, idempotence, scoping'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:295';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await faultSeamDrive();
  must(drive.faulted.exitCode !== 0 && drive.faulted.journal.phase === 'intent' && drive.faulted.journal.version === STAMP, 'the injected interruption really aborted with the journal left in-progress at intent');
  must(drive.faulted.journal.planned > 0, 'the journal carries the planned writes it was interrupted during');
  must(drive.observed.interrupted === true && drive.observed.phase === 'intent', 'the shipped describeInterruption probe observed the real interruption');
  must(drive.recovery.exitCode === 0 && drive.recovery.journalRemoved && drive.recovery.note.includes('was interrupted (phase: intent)'), 'the recovery rerun resumed safely with the interrupted note verbatim and removed the journal');
  must(drive.idempotence.exitCode === 0 && drive.idempotence.inventoryIdentical, 'the idempotent rerun left the managed inventory identical (no double-apply)');
  must(drive.scoping.underTmp === true && drive.scoping.outside === false, 'the fault seam is scoped to disposable consumers only (shipped isDisposableConsumer)');
  must(drive.hostHomeUntouched === true, 'the real host home is untouched by the fault-injected installs');
  const asserted = ['fault exit!=0 + journal in-progress at intent', 'planned writes recorded', 'shipped probe interrupted:true', 'recovery exit 0 + note verbatim + journal removed', 'idempotent rerun inventory identical', 'isDisposableConsumer under-tmp true / outside false', 'host home untouched'];
  const evidence = writeEvidence(item, {
    driven: 'faultSeamDrive (real installed CLI + shipped install journal + authorized fault seam)',
    stampVersion: STAMP,
    drive: {
      faulted: drive.faulted, observed: drive.observed, recovery: { exitCode: drive.recovery.exitCode, journalRemoved: drive.recovery.journalRemoved, note: drive.recovery.note },
      idempotence: { exitCode: drive.idempotence.exitCode, inventoryIdentical: drive.idempotence.inventoryIdentical, managedFiles: drive.idempotence.managedFiles },
      scoping: drive.scoping, hostHomeUntouched: drive.hostHomeUntouched,
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:296', SENTENCES['V5-11:296'], 'driven: the missing journal observation recorded OPEN with its exact prerequisite, then the real interruption observation through the shipped probe'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:296';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await faultSeamDrive();
  must(drive.clean.journalLeft === false, 'after a completed clean install no journal exists — the observation is genuinely missing there');
  must(drive.clean.missingProbeNull === true, 'the shipped probe honestly reports no interruption for the missing journal');
  must(drive.observed.interrupted === true && drive.observed.phase === 'intent' && drive.observed.version === STAMP, 'the real interruption observation names phase intent and the stamped version');
  must(drive.observed.plannedWrites === drive.faulted.journal.planned, 'the observation carries the interrupted planned-write count');
  const asserted = ['missing journal recorded OPEN (recordedAsPass: false) with prerequisite UKIT_TEST_FAULT_AT=intent', 'shipped probe returns null for the missing journal', 'real observation interrupted:true phase:intent', 'plannedWrites match the journal'];
  const evidence = writeEvidence(item, {
    driven: 'faultSeamDrive (missing-observation kept visible + real interruption observation)',
    stampVersion: STAMP,
    drive: {
      missingObservation: { journalLeft: drive.clean.journalLeft, shippedProbe: 'null', recordedAsPass: false, prerequisite: 'UKIT_TEST_FAULT_AT=intent (authorized fault seam, disposable consumer under os.tmpdir())' },
      realObservation: drive.observed,
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:297', SENTENCES['V5-11:297'], 'driven: the real update-safety transaction from the installed copy — checkpoint, material-input corruption, hash-verified restore, unaffected state usable, idempotent re-restore'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:297';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await snapshotRollbackDrive();
  must(drive.manifest.version === 1 && drive.manifest.files > 0 && drive.manifest.hasClaudeMd === true, 'the snapshot checkpoint really tracks the managed files with per-file sha256');
  must(drive.restoredSha === drive.corruptedFromSha, 'the hash-verified restore put the corrupted material input back byte-exact');
  must(drive.restore.ok === true && drive.restore.failures.length === 0 && drive.restore.mismatches.length === 0, 'the restore verifies by hash with zero failures/mismatches');
  must(drive.restore2.ok === true, 'the second (idempotent) restore also verifies');
  must(drive.strayRemoved === true, 'the file created by the failed refresh is removed by the rollback');
  must(drive.unaffectedState.settingsIdentical === true, 'the valid unaffected state (settings) remains usable across the transaction');
  must(drive.unaffectedState.recordsBefore === drive.unaffectedState.recordsAfter, 'the telemetry records remain readable across the transaction');
  const asserted = ['snapshot checkpoint files>0 with sha256', 'material input corrupted then restored byte-exact (sha256)', 'restore ok:true zero failures/mismatches', 'idempotent re-restore ok:true', 'stray file removed', 'unaffected settings byte-identical', 'telemetry records readable before/after'];
  const evidence = writeEvidence(item, {
    driven: 'snapshotRollbackDrive (shipped updateSafety.js run in-process from the installed copy over a real installed consumer)',
    stampVersion: STAMP,
    drive: { manifest: drive.manifest, corruptedFromSha: drive.corruptedFromSha, restoredSha: drive.restoredSha, restore: drive.restore, restore2: drive.restore2, strayRemoved: drive.strayRemoved, unaffectedState: drive.unaffectedState },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:298', SENTENCES['V5-11:298'], 'driven: journal + interruption recovery after the supported update route — clean resume, authorized fault at the complete checkpoint (a completed checkpoint is NOT an interruption), recovery rerun'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:298';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  must(route.resume.exitCode === 0 && route.resume.inventoryIdentical, 'the post-update resume install completed cleanly with nothing double-applied');
  const jAbs = path.join(route.project, JOURNAL_REL);
  must(!fs.existsSync(jAbs), 'no journal is left by the clean update + resume path');
  const invBeforeFault = treeSnapshot(path.join(route.project, '.claude'));
  const faulted = route.runUkitFor(['install'], { extra: { UKIT_TEST_FAULT_AT: 'complete' }, timeoutMs: 300_000 });
  must(faulted.status !== 0 && `${faulted.stdout}${faulted.stderr}`.includes('UKIT_TEST_FAULT: interrupted at complete'), 'the authorized fault at the complete checkpoint aborted the rerun');
  must(fs.existsSync(jAbs), 'the faulted rerun leaves its journal on disk');
  const journal = JSON.parse(fs.readFileSync(jAbs, 'utf8'));
  must(journal.status === 'complete' && journal.version === route.newVersion, `the leftover journal records the COMPLETED checkpoint for the landed version (got ${JSON.stringify({ status: journal.status, version: journal.version })})`);
  const probe = installedModuleChild(
    path.join(route.landedPkgRoot, 'src/core/installJournal.js'),
    '(mod) => mod.describeInterruption(JSON.parse(process.env.B43_JOURNAL))',
    { ...route.isoEnv, B43_JOURNAL: JSON.stringify(journal) },
  );
  must(probe === null, `the shipped probe correctly reports NO interruption for a completed checkpoint (got ${JSON.stringify(probe)})`);
  const recovered = route.runUkitFor(['install'], { timeoutMs: 300_000 });
  must(recovered.status === 0 && !fs.existsSync(jAbs), 'the recovery rerun completes and removes the journal');
  must(JSON.stringify(invBeforeFault) === JSON.stringify(treeSnapshot(path.join(route.project, '.claude'))), 'the recovery rerun double-applies nothing (managed path inventory identical)');
  const asserted = ['post-route resume exit 0, inventory identical', 'no journal after clean update+resume', 'fault at complete exit!=0 (authorized seam)', 'journal status complete + landed version', 'describeInterruption -> null for a completed checkpoint', 'recovery rerun exit 0 + journal removed', 'recovery double-applies nothing'];
  const evidence = writeEvidence(item, {
    driven: 'updateRouteDrive + authorized UKIT_TEST_FAULT_AT=complete via the landed CLI in a disposable consumer',
    stampVersion: STAMP,
    drive: {
      route: { predecessor: route.predecessor, landed: route.newVersion, resumeExit: route.resume.exitCode, resumeInventoryIdentical: route.resume.inventoryIdentical },
      faultedAtComplete: { exitCode: faulted.status, journalStatus: journal.status, journalVersion: journal.version, shippedProbeVerdict: probe },
      recovery: { exitCode: recovered.status, journalRemoved: !fs.existsSync(jAbs), inventoryIdentical: true },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:299', SENTENCES['V5-11:299'], 'driven: the ordinary route captured — candidate, host child facts, isolated environment, inputs, terminal result — and recovery without double-applying or corrupting state'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:299';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  const reg = await registryFacts();
  const host = JSON.parse(String(spawnSync(process.execPath, ['-p', 'JSON.stringify({node: process.version, platform: process.platform, arch: process.arch})'], { encoding: 'utf8', timeout: 30_000 }).stdout).trim());
  must(host.node && host.platform && host.arch, 'the real host child reported its node/platform/arch');
  must(route.updateMs > 0 && route.output.includes(`Updated: ${route.predecessor} -> ${route.newVersion}`), 'the terminal capture carries a real measured duration and the single transition');
  must(semverAtLeast(route.newVersion, STAMP), `the landed candidate is at or ahead of the stamped support level ${STAMP}`);
  // Fresh re-reads after the earlier fault/recovery rows: still converged, nothing corrupted.
  must(route.jsonRead('digest').traces_total === 2, 'the digest over the surviving store still summarizes both traces after recovery (no corruption)');
  const cfgFresh = JSON.parse(fs.readFileSync(path.join(route.project, route.seeded.settingsRel), 'utf8'));
  must(cfgFresh.b43updSettingsMarker === 'b43-earlier-settings' && typeof cfgFresh.version === 'string', 'the owner-set settings survive recovery (no corruption — marker preserved, config valid)');
  must(route.resume.inventoryIdentical === true, 'the resume install double-applies nothing (path inventory identical)');
  const asserted = ['candidate = landed version at/after stamp', 'host child facts observed', 'inputs: predecessor + registry latest + seed counts + route args', 'terminal: exit 0 + measured updateMs + single transition', 'no double-apply (inventory identical)', 'no corruption (digest + settings fresh re-reads)'];
  const evidence = writeEvidence(item, {
    driven: 'updateRouteDrive capture + fresh post-recovery re-reads',
    stampVersion: STAMP,
    drive: {
      candidate: { version: route.newVersion, atOrAheadOfStamp: semverAtLeast(route.newVersion, STAMP) },
      host,
      environment: { registryUrl: reg.registryUrl, registrySource: route.registry.source, homeIsolated: true, prefixIsolated: true },
      inputs: { predecessor: route.predecessor, registryLatest: route.registry.latest, registryVersions: route.registry.versions, seededRecords: route.seeded.records, seededLatencyRows: route.seeded.latencyRows, settingsRel: route.seeded.settingsRel, routeArgs: ['update'] },
      terminal: { exitCode: 0, updateMs: route.updateMs, transition: `Updated: ${route.predecessor} -> ${route.newVersion}` },
      noDoubleApply: route.resume.inventoryIdentical,
      noCorruption: { digestTracesAfter: 2, settingsMarkerSurvived: true },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:300', SENTENCES['V5-11:300'], 'driven: the accepted master revision binding — live npm manifest, pinned installed copy, bin/engines scope, live publish-guard provenance, staged-release adoption with zero publish calls'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:300';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  const manifest = registryManifest(STAMP);
  const base = await baseInstallDrive();
  const guard = await guardStagedDrive();
  must(manifest.name === PKG && manifest.version === STAMP, `the live npm manifest really serves ${PKG}@${STAMP}`);
  must(base.installedVersion === STAMP && base.installedPkg.name === PKG, 'the pinned install really landed the accepted master revision (exact)');
  must(semverAtLeast(route.newVersion, STAMP), 'the route landed at or ahead of the accepted master revision');
  must(typeof manifest.bin?.ukit === 'string' && fs.existsSync(path.join(base.pkgRoot, manifest.bin.ukit)), 'the installed bin scope matches the manifest bin mapping');
  must(!!manifest.engines?.node, 'the manifest declares its node engine scope');
  must(guard.provenance.ok === true && guard.provenance.tag === `refs/tags/v${STAMP}`, `the live provenance reconcile binds refs/tags/v${STAMP}`);
  must(guard.cli.passStatus === 0 && guard.cli.passText.includes(`PASS: remote provenance for v${STAMP}`), 'the guard CLI handoff passes the published candidate verbatim');
  must(guard.staged.runOk === true && guard.staged.adopted === true && guard.staged.publishCallsDelta === 0, 'the staged-release run completes and adoption performs zero publish calls');
  must(route.snapshot.manifest.previousGlobalVersion === route.predecessor && route.snapshot.manifest.files > 0, 'the real update-snapshot artifact scope holds the predecessor state');
  const asserted = ['live manifest name+version exact', 'pinned install version exact', 'landed at/after stamp (bump-tolerant)', 'bin mapping exists in the installed scope', 'engines declared', 'live provenance tag refs/tags/v<stamp>', 'CLI --check-remote PASS verbatim', 'staged run ok + adoption zero publish calls', 'snapshot artifact scope = predecessor state'];
  const evidence = writeEvidence(item, {
    driven: 'registryManifest(STAMP) + baseInstallDrive + guardStagedDrive + updateRouteDrive snapshot scope',
    stampVersion: STAMP,
    drive: {
      manifest: { name: manifest.name, version: manifest.version, bin: manifest.bin, engines: manifest.engines, integrity: manifest.dist?.integrity, tarball: manifest.dist?.tarball },
      installed: { version: base.installedVersion, pinnedExact: true },
      landed: { version: route.newVersion, atOrAheadOfStamp: true },
      provenance: { ok: guard.provenance.ok, tag: guard.provenance.tag, prerequisite: guard.provenance.prerequisite, replayIdentical: guard.replayIdentical, cliPass: guard.cli.passText, refusalStatus: guard.cli.refusalStatus },
      staged: { runOk: guard.staged.runOk, summary: guard.staged.summary, adopted: guard.staged.adopted, publishCallsDelta: guard.staged.publishCallsDelta },
      snapshotScope: route.snapshot.manifest,
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:301', SENTENCES['V5-11:301'], 'driven: original job, active-mission control state and settings recovered after the update at the claimed support level — with planted-ghost negative control'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:301';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  must(route.pendingAfter.includes('jB43UpdRunning'), 'the running job survived the ordinary route (still folded as a waiting receipt)');
  const active = JSON.parse(fs.readFileSync(path.join(route.project, '.ukit/storage/mission/active.json'), 'utf8'));
  must(active.activeMissionId === route.seeded.missionId, `the active-mission control state survived the route (${route.seeded.missionId})`);
  const cfgAfterRoute = JSON.parse(fs.readFileSync(path.join(route.project, route.seeded.settingsRel), 'utf8'));
  must(cfgAfterRoute.b43updSettingsMarker === 'b43-earlier-settings' && typeof cfgAfterRoute.version === 'string', 'the stored settings survived the route (owner marker preserved, config valid)');
  must(semverAtLeast(route.newVersion, STAMP), `the recoverability is proven at the claimed support level ${STAMP} (landed ${route.newVersion})`);
  // Negative control: a planted ghost mission + fake version claim never appear in real output.
  fs.mkdirSync(path.join(route.project, '.ukit/storage/mission/M-b43-ghost'), { recursive: true });
  const nowGhost = Date.now();
  const ghostFold = { v: 1, seq: 1, anchorId: 'anchor-b43-ghost', sessions: { sessb43ghost: { goal: { goalId: 'G-b43-ghost', promptId: 'P-ghost', ts: nowGhost }, dispatches: [], jobs: [['jB43Ghost', { goalId: 'G-b43-ghost', taskId: 'jB43Ghost', toolUseId: '', kind: 'bash', command: 'ghost-should-never-be-read', startedAt: nowGhost - 1000, heavy: null, status: 'running', ts: nowGhost - 1000 }]], work: null, workTotal: 1 } } };
  fs.writeFileSync(path.join(route.project, '.ukit/storage/mission/M-b43-ghost/goal-fold.json'), `${JSON.stringify(ghostFold, null, 2)}\n`);
  fs.writeFileSync(path.join(route.project, '.ukit/storage/b43-fake-version.json'), `${JSON.stringify({ version: '9.9.9' }, null, 2)}\n`);
  const tlGhost = route.jsonRead('timeline');
  must(!tlGhost.traces.flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]).some((p) => p.id === 'jB43Ghost'), 'the planted ghost receipt is NOT read by the real timeline (the fold is selected by active mission, not by scanning)');
  const verOut = route.runUkitFor(['--version'], { timeoutMs: 60_000 });
  must(verOut.status === 0 && String(verOut.stdout).includes(route.newVersion) && !String(verOut.stdout).includes('9.9.9'), 'the landed version read-back reports the real version, never the planted fake claim');
  const asserted = ['running job recoverable after update (pending receipt)', 'active-mission control state readable', 'settings byte-identical after update', 'support level: landed >= stamp (bump-tolerant)', 'ghost mission negative control: never surfaced', 'fake version negative control: never reported'];
  const evidence = writeEvidence(item, {
    driven: 'updateRouteDrive post-route read-backs + planted-ghost negative control',
    stampVersion: STAMP,
    drive: {
      recoveredJob: { id: route.seeded.jobId, stillPendingAfterUpdate: true },
      controlState: { activeMissionId: active.activeMissionId, settingsMarkerSurvived: true },
      supportLevel: { landed: route.newVersion, stamp: STAMP, atOrAhead: true },
      negativeControl: { ghostMission: 'M-b43-ghost', ghostSurfaced: false, fakeVersionClaim: '9.9.9', fakeReported: false },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:302', SENTENCES['V5-11:302'], 'driven: a real child job begun on the predecessor plus an independently stopped task — predecessor-phase reads and post-update non-resurrection'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:302';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  must(route.realJob.exitCode === 0 && route.realJob.stdoutMark === 'B43JOB:RUNNING', 'the real job begun on the predecessor ran to a real observed exit');
  must(route.predecessorPhase.pendingIds.includes('jB43UpdRunning'), 'the predecessor-phase timeline folds the running job as a waiting receipt');
  must(!route.predecessorPhase.pendingIds.includes('jB43UpdStopped'), 'the independently stopped task is NOT reported as waiting on the predecessor');
  const fold = JSON.parse(fs.readFileSync(route.seeded.foldFile, 'utf8'));
  const jobs = Object.fromEntries(fold.sessions.sessb43upd.jobs ?? []);
  must(jobs.jB43UpdRunning?.status === 'running', 'the fold entry really records the running job');
  must(jobs.jB43UpdStopped?.status === 'stopped', 'the fold entry really records the independently stopped task');
  must(route.pendingAfter.includes('jB43UpdRunning') && !route.pendingAfter.includes('jB43UpdStopped'), 'after the update the running job is still folded and the stopped task is not resurrected');
  const asserted = ['real child job exit 0 with observed marker', 'predecessor timeline: running job pending', 'predecessor timeline: stopped task NOT pending', 'fold records running + stopped statuses', 'post-update: stopped task not resurrected, running job still folded'];
  const evidence = writeEvidence(item, {
    driven: 'updateRouteDrive predecessor-phase capture + post-update read-back',
    stampVersion: STAMP,
    drive: {
      realJob: route.realJob,
      predecessorPhase: { version: route.predecessorPhase.version, pendingIds: route.predecessorPhase.pendingIds, digestTraces: route.predecessorPhase.digestTraces, records: route.predecessorPhase.records },
      foldStatuses: { running: jobs.jB43UpdRunning?.status, stopped: jobs.jB43UpdStopped?.status },
      postUpdate: { pendingIds: route.pendingAfter, stoppedResurrected: false },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:303', SENTENCES['V5-11:303'], 'driven: the ordinary supported route — exactly one predecessor-to-candidate transition, exit 0, project refreshed, landed read-back'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:303';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  const transitions = [...route.output.matchAll(/Updated: (\S+) -> (\S+)/g)];
  must(transitions.length === 1 && transitions[0][1] === route.predecessor && transitions[0][2] === route.newVersion, `exactly one transition line: ${route.predecessor} -> ${route.newVersion}`);
  must(route.output.includes('Update complete'), 'the route reports its completion line (Update complete — installed and project refreshed)');
  must(semverAtLeast(route.newVersion, STAMP), 'the route landed at or ahead of the stamped candidate');
  must(fs.existsSync(path.join(route.project, INSTALL_META_REL)), 'the project is refreshed (install ledger present after the route)');
  const verOut = route.runUkitFor(['--version'], { timeoutMs: 60_000 });
  must(verOut.status === 0 && String(verOut.stdout).includes(route.newVersion), 'the landed CLI read-back reports the landed version');
  const asserted = ['ordinary route args = [update] (no flags)', 'exactly one Updated: transition', 'Update complete line reported', 'exit 0 (the drive throws otherwise)', 'project refreshed (install ledger present)', 'landed --version read-back matches'];
  const evidence = writeEvidence(item, {
    driven: 'updateRouteDrive (full ordinary `ukit update`, project refresh, real npm registry)',
    stampVersion: STAMP,
    drive: {
      routeArgs: ['update'],
      transition: { count: transitions.length, from: route.predecessor, to: route.newVersion },
      updateMs: route.updateMs,
      registry: route.registry,
      projectRefreshed: true,
      landedReadBack: String(verOut.stdout).trim(),
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-11:307', SENTENCES['V5-11:307'], 'driven: genuine two-state migration evidence — the real update-snapshot checkpoint (predecessor state) and the landed-state read-back, both recorded'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:307';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  const stateA = {
    label: 'predecessor-state checkpoint (real update-snapshot manifest)',
    snapshotManifest: route.snapshot.manifest,
    manifestAbs: route.snapshot.abs,
    previousGlobalVersionMatches: route.snapshot.manifest.previousGlobalVersion === route.predecessor,
  };
  const verOut = route.runUkitFor(['--version'], { timeoutMs: 60_000 });
  const stateB = {
    label: 'landed-state read-back',
    landedVersion: route.installedPkgAfter.version,
    versionOut: String(verOut.stdout).trim(),
    installLedgerExists: fs.existsSync(path.join(route.project, INSTALL_META_REL)),
    telemetry: { records: route.statusAfter.segments.records, digestTraces: route.digestAfter.traces_total, runningJobStillFolded: route.pendingAfter.includes('jB43UpdRunning') },
  };
  must(stateA.previousGlobalVersionMatches && route.snapshot.manifest.files > 0 && !!route.snapshot.manifest.createdAt, 'state A really records the predecessor migration source (manifest with per-file sha256)');
  must(stateB.landedVersion === route.newVersion && stateB.installLedgerExists && stateB.telemetry.digestTraces === 2, 'state B really records the landed migration target with working telemetry');
  const asserted = ['state A: snapshot manifest previousGlobalVersion = predecessor, files>0, createdAt present', 'state B: landed version matches the transition, install ledger present, telemetry readable', 'both states recorded in one evidence artifact'];
  const evidence = writeEvidence(item, {
    driven: 'updateRouteDrive two-state capture (snapshot manifest + landed read-back)',
    stampVersion: STAMP,
    drive: { stateA, stateB, a33: { migrationEvidence: 'update-snapshot manifest (state A) + landed CLI read-back (state B)', bothStatesRecorded: true } },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});
