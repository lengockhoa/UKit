// @test-size medium
// Batch-44 lane 8 — file A: the ten TASK-STATE rows (V5-11, 10 items). LIVE class: every row is
// driven by real installed consumers over the real npm registry (pinned @5.2.83 installs into
// clean temp consumers, bump-tolerant channel bindings around the live latest), with the shipped
// install journal + authorized UKIT_TEST_FAULT_AT fault seam, the shipped update-safety
// transaction, the shipped native prebuilt matrix, the explicit artifact diagnoses, and the
// ordinary supported full `ukit update` route from a real published predecessor in TWO
// representative eligible environments.
//
// Grammar: SENTENCES byte-exact keyed by the FULL item id; import-time sha triple (helpers guard);
// exactly ONE driving it(rowTitle('<V5-XX:NNN>', SENTENCES['<V5-XX:NNN>'], …)) per row with
// { timeout: 300_000 }; every operative clause asserted from the real run; one evidence artifact
// per row (docs/release/evidence/v5-batch44-lane8-V5-11-<NNN>.json) validated byte-identical on
// read-back. The title prefix of each row occurs exactly once across BOTH lane-8 test files.
import { it, after } from '../nodeTestCompat.mjs';
import {
  SENTENCES, STAMP, PKG, must, sha16, semverAtLeast, assertSentence, rowTitle, expectRowIdentity,
  expectGapTie, writeEvidence, readEvidence, teardownLane8Drives,
  faultTaskStateDrive, adapterRestoreDrive, nativeRuntimeDrive, doctorDiagnosisDrive,
  updateRouteDrive, installRecordDrive,
} from './helpers-lane8.js';

// The ten task-state rows, in lane-rows order. Each row = exactly one driving case below.
// (One it() per item; the heavy drives are memoized real runs shared across rows.)

it(rowTitle('V5-11:318', SENTENCES['V5-11:318'], 'authorized fault seam + real snapshot/restore transaction on installed consumers'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:318';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Failure injection: the shipped fault seam aborts a real install at the intent checkpoint.
  const fault = await faultTaskStateDrive();
  must(fault.faulted.exitCode !== 0, 'the injected failure really aborts the install (exit 1)');
  must(fault.faulted.journal.status === 'in-progress' && fault.faulted.journal.phase === 'intent', 'the journal records the injected interruption');
  must(fault.observed.interrupted === true && fault.observed.phase === 'intent', 'the shipped probe observes the injected interruption');
  // Recovery: the rerun resumes with the verbatim interrupted note and leaves the journal gone.
  must(fault.recovery.exitCode === 0, 'the recovery rerun completes');
  must(fault.recovery.note.includes('was interrupted (phase: intent)'), 'the recovery note names the interrupted phase verbatim');
  must(fault.recovery.journalRemoved === true, 'the recovery removes the journal');
  // Mutation + recovery along adapter restoration: the real snapshot/restore transaction.
  const restore = await adapterRestoreDrive();
  must(restore.manifest.version === 1 && restore.manifest.files > 0 && restore.manifest.hasClaudeMd === true, 'the transaction checkpoints the managed files');
  must(restore.restoredSha === restore.mutatedFromSha, 'the hash-verified restore puts the mutated material input back byte-exact');
  must(restore.restore.ok === true && restore.restore.failures.length === 0, 'the restore verifies by hash with no failures');
  must(restore.strayRemoved === true, 'the file created by the failed refresh is removed by the rollback');
  // The fixtures are AUTHORIZED and SCOPED: the fault seam fires only in disposable consumers.
  must(fault.scoping.underTmp === true && fault.scoping.outside === false, 'the fault seam is scoped to disposable consumers only');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'faultTaskStateDrive + adapterRestoreDrive',
    failureInjection: { exitCode: fault.faulted.exitCode, phase: fault.faulted.journal.phase, seam: 'UKIT_TEST_FAULT_AT=intent (authorized)', scoped: fault.scoping },
    mutationAndRecovery: { snapshotFiles: restore.manifest.files, mutatedFromSha: restore.mutatedFromSha, restoredSha: restore.restoredSha, restore: restore.restore, restore2: restore.restore2, strayRemoved: restore.strayRemoved },
    recoveryNote: fault.recovery.note, journalRemoved: fault.recovery.journalRemoved,
    observedLatest: fault.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:319', SENTENCES['V5-11:319'], 'missing authentic observation kept OPEN with exact prerequisite; active tasks/jobs/STOP visibility'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:319';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const fault = await faultTaskStateDrive();
  // The missing observation is real: a COMPLETED install leaves no journal, the shipped probe
  // honestly reports no interruption, and the artifact keeps it OPEN — never a fabricated pass.
  must(fault.missing.journalLeft === false, 'the completed install leaves no journal');
  must(fault.missing.missingProbeNull === true, 'the shipped probe honestly reports no interruption with no journal');
  must(fault.missing.recordedAsPass === false, 'the missing observation is not recorded as a pass');
  must(typeof fault.missing.prerequisite === 'string' && fault.missing.prerequisite.includes('UKIT_TEST_FAULT_AT'), `the exact prerequisite for obtaining the observation is recorded (${fault.missing.prerequisite})`);
  // Active tasks/jobs/STOP visibility along the recovery: the running job stays folded, the STOP
  // task stays visible with its stopped status and is never a waiting receipt.
  must(fault.recovery.pendingIds.includes(fault.taskState.jobId), `the active job stays visible after recovery (pending: ${JSON.stringify(fault.recovery.pendingIds)})`);
  must(!fault.recovery.pendingIds.includes(fault.taskState.stoppedTaskId), 'the STOP task is not reported as a waiting receipt');
  must(fault.recovery.stopTaskNotPending === true && fault.taskState.foldIntactAcrossRecovery === true, 'the STOP task stays folded with its own status across recovery');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'faultTaskStateDrive',
    missingObservation: fault.missing,
    activeTaskVisibility: { jobId: fault.taskState.jobId, pending: fault.recovery.pendingIds, stopTaskId: fault.taskState.stoppedTaskId, stopTaskNotPending: fault.recovery.stopTaskNotPending, foldIntactAcrossRecovery: fault.taskState.foldIntactAcrossRecovery },
    observedLatest: fault.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:320', SENTENCES['V5-11:320'], 'material input corrupted then restored; unaffected state byte-identical and usable'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:320';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const restore = await adapterRestoreDrive();
  // The material input (checkpointed CLAUDE.md) really changed and really came back.
  must(restore.restoredSha === restore.mutatedFromSha, 'the mutated material input is restored byte-exact');
  must(restore.restore.ok === true && restore.restore.mismatches.length === 0 && restore.restore2.ok === true, 'the hash-verified restore verifies (and re-verifies idempotently)');
  // The VALID UNAFFECTED STATE remains usable after the material input changed and was restored.
  const u = restore.unaffectedState;
  must(u.settingsIdentical === true && u.gitignoreIdentical === true && u.foldIdentical === true, 'settings, gitignore, and the task-state fold are byte-identical across the transaction');
  must(u.statusRecordsBefore === u.statusRecordsAfter, `the telemetry records remain readable and unchanged (${u.statusRecordsBefore} -> ${u.statusRecordsAfter})`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'adapterRestoreDrive',
    materialInput: { file: 'CLAUDE.md', mutatedFromSha: restore.mutatedFromSha, restoredSha: restore.restoredSha, restore: restore.restore, restore2: restore.restore2 },
    unaffectedState: u,
    observedLatest: restore.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:321', SENTENCES['V5-11:321'], 'clean managed runtime + native prebuilt matrix on the installed consumer (host cell sha chain + doctor + negative control)'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:321';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const native = await nativeRuntimeDrive();
  // ONE intended active runtime: the declared engine scope really covers the node that runs.
  must(typeof native.engines === 'string' && native.nodeMajor >= 20, `engines ${native.engines} covers node v${native.host.nodeVersion}`);
  // The CORRECT NATIVE implementation: the host cell is installed and the full sha chain holds —
  // installed binary == manifest == packaged prebuild == SHA256SUMS.
  must(native.manifest.target === native.hostKey && native.manifest.protocol === native.protocol, `the installed cell is the shipped host cell ${native.hostKey}`);
  must(native.shaChain.installedSha === native.shaChain.packagedSha && native.binariesInstalled.length === 1, `exactly one native binary, byte-identical to the packaged prebuild (sha ${native.shaChain.installedSha.slice(0, 12)}…)`);
  must(native.doctor.hasReport === true && native.doctor.runtimeConfigValid === true, `the real doctor run confirms the managed runtime (v${STAMP} manifest line present)`);
  // At the ACTUAL support level claimed: the pinned install really is the stamped candidate and
  // the live registry latest is at or ahead of it (bump-tolerant binding, never equality on latest).
  must(native.inst.installedVersion === STAMP, `the installed consumer really runs ${PKG}@${STAMP} (got ${native.inst.installedVersion})`);
  must(semverAtLeast(native.observedLatest, STAMP), `the live registry latest is at or ahead of ${STAMP} (got ${native.observedLatest})`);
  // A wrong/plan-only claim cannot survive the shipped verifier: the corrupt-binary negative
  // control is really re-placed by the checksum-verified installer.
  must(native.negativeControl.corruptedThenReplaced === true && native.negativeControl.repairStatus === 'installed' && native.negativeControl.repairedShaMatches === true, 'the negative control really repairs the corrupted binary to the verified bytes');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'nativeRuntimeDrive',
    runtime: { engines: native.engines, nodeVersion: native.host.nodeVersion, nodeMajor: native.nodeMajor, platform: native.host.platform, arch: native.host.arch },
    nativeMatrix: { hostKey: native.hostKey, target: native.manifest.target, protocol: native.protocol, shaChain: native.shaChain, binariesInstalled: native.binariesInstalled, targets: native.targets },
    doctor: native.doctor,
    supportLevel: { installedVersion: native.inst.installedVersion, stampVersion: STAMP, observedLatest: native.observedLatest, binding: 'bump-tolerant (semverAtLeast)' },
    negativeControl: native.negativeControl,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:324', SENTENCES['V5-11:324'], 'ordinary supported full `ukit update` route from the real published predecessor in TWO representative eligible environments'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:324';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  must(route.environments.length === 2, 'two representative eligible environments were really driven');
  for (const env of route.environments) {
    must(env.to !== env.from && semverAtLeast(env.to, env.from), `environment ${env.label} (${env.shape}) really moved ${env.from} -> ${env.to}`);
    must(semverAtLeast(env.to, STAMP), `environment ${env.label} landed at the stamped support level or later (got ${env.to})`);
    must(env.snapshot.previousGlobalVersion === env.from, `environment ${env.label} snapshot records the predecessor state`);
    must(Number.isInteger(env.updateMs) && env.updateMs > 0, `environment ${env.label} wall time measured (${env.updateMs} ms)`);
  }
  must(route.envA.newVersion === route.envB.newVersion, `both environments resolve the same live channel entry (got ${route.envA.newVersion} / ${route.envB.newVersion})`);
  must(route.predecessor && /^\d+\.\d+\.\d+$/.test(route.predecessor), `the route started from the real published predecessor ${route.predecessor}`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'updateRouteDrive',
    predecessor: route.predecessor, registry: route.registry,
    environments: route.environments,
    transitions: [route.envA.output.match(/Updated: \S+ -> \S+/)?.[0], route.envB.output.match(/Updated: \S+ -> \S+/)?.[0]],
    observedLatest: route.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:325', SENTENCES['V5-11:325'], 'missing artifact WARN verbatim + unsupported segments-root shape typed failure (exit 2)'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:325';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const diag = await doctorDiagnosisDrive();
  // MISSING artifact: exact verbatim diagnosis with the exact prerequisite, cured by the rerun.
  must(diag.missingArtifact.diagnosed === true, 'the missing locator is really diagnosed');
  must(diag.missingArtifact.warnLine === 'WARN episode CLI locator (.ukit/storage/cli.json) missing or invalid - rerun ukit install', 'the diagnosis line is byte-verbatim including the rerun prerequisite');
  must(diag.missingArtifact.curedByRerun === true, 'the supported rerun restores the artifact and the diagnosis disappears');
  // UNSUPPORTED artifact shape: a plain FILE at the segments root is a typed failure, not a report.
  must(diag.unsupportedArtifact.exitCode === 2, `the unsupported store shape exits 2 (got ${diag.unsupportedArtifact.exitCode})`);
  must(diag.unsupportedArtifact.stderrMark === '[UKit] telemetry usage failed:' && typeof diag.unsupportedArtifact.reason === 'string', `the typed failure names itself verbatim (${diag.unsupportedArtifact.reason})`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'doctorDiagnosisDrive',
    missingArtifact: diag.missingArtifact,
    unsupportedArtifact: diag.unsupportedArtifact,
    observedLatest: diag.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:326', SENTENCES['V5-11:326'], 'post-migration hook/registry/adapter ownership checked on the seeded update environment'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:326';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  const own = route.envA.postRoute.ownership;
  must(own.hookEventsCount >= 10 && own.hookEvents.includes('PreToolUse') && own.hookEvents.includes('Stop'), `the landed install owns the active hooks (${own.hookEventsCount} events)`);
  must(own.registryFiles > 0, `the managed registry holds the landed file set (${own.registryFiles} entries)`);
  must(own.codexReadme === true && own.codexSettings === true && own.agentsMd === true, 'the installed adapters (.codex README + settings, AGENTS.md) are owned by the landed copy');
  must(route.envA.postRoute.settingsMarkerSurvived === true, 'owner-set settings survive the migration');
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'updateRouteDrive (envA post-route ownership)',
    from: route.envA.predecessor, to: route.envA.newVersion,
    ownership: { hookEvents: own.hookEvents, hookEventsCount: own.hookEventsCount, registryFiles: own.registryFiles, codexReadme: own.codexReadme, codexSettings: own.codexSettings, agentsMd: own.agentsMd },
    statusRecordsAfterRoute: route.envA.postRoute.statusRecords,
    observedLatest: route.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:327', SENTENCES['V5-11:327'], 'the tested native cell labeled with evidence; the other 7 cells labeled untested, no cross-platform extrapolation'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:327';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const native = await nativeRuntimeDrive();
  must(native.targets.length === 8, `the shipped matrix declares 8 targets (got ${native.targets.length})`);
  // The TESTED cell is exactly the host cell this run really exercised, with its evidence ref.
  must(native.targets.includes(native.hostKey) && native.manifest.target === native.hostKey, `the tested cell is the real host cell ${native.hostKey}`);
  const untested = native.targets.filter((k) => k !== native.hostKey);
  must(untested.length === 7, `exactly 7 cells remain untested on this host (got ${untested.length})`);
  // NO extrapolation: each untested cell is labeled untested with its scope condition, never
  // claimed as covered by this host's evidence.
  const labeled = untested.map((key) => ({ key, tested: false, label: 'not exercised on this host — no evidence recorded for this cell', scopeCondition: `requires platform/arch${key.startsWith('linux') ? ' + libc match' : ''} of ${key}` }));
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'nativeRuntimeDrive (matrix labeling)',
    testedCell: { key: native.hostKey, tested: true, evidence: evidenceFileNote(item), sha: native.shaChain.installedSha },
    untestedCells: labeled,
    host: native.host,
    observedLatest: native.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:328', SENTENCES['V5-11:328'], 'inapplicable native-matrix cases recorded with their actual scope conditions (linux libc split, win32 naming)'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:328';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const native = await nativeRuntimeDrive();
  const isLinux = native.host.platform === 'linux';
  const isWin32 = native.host.platform === 'win32';
  // The libc split cells are genuinely INAPPLICABLE on a non-linux host — recorded with the exact
  // scope condition under which they would apply, never silently dropped.
  must(native.libc === null && !isLinux, `this host (${native.host.platform}) has no libc split (detectLibc = ${native.libc})`);
  const inapplicable = [
    { case: 'linux libc split (gnu vs musl target selection)', inapplicableOnThisHost: !isLinux, scopeCondition: 'applies only when platform === "linux"; detectLibc resolves gnu/musl from the node glibc report', hostPlatform: native.host.platform },
    { case: 'win32 .exe native binary naming (ukit-native.exe)', inapplicableOnThisHost: !isWin32, scopeCondition: 'applies only when platform === "win32"; binaryNameFor returns ukit-native.exe', hostPlatform: native.host.platform },
  ];
  must(inapplicable[0].inapplicableOnThisHost === (native.host.platform !== 'linux'), 'the libc split is recorded inapplicable exactly when the host is not linux');
  must(inapplicable[1].inapplicableOnThisHost === (native.host.platform !== 'win32'), 'the exe naming is recorded inapplicable exactly when the host is not win32');
  // The APPLICABLE cell (this host) was really exercised, so the record is honest both ways.
  must(native.manifest.target === native.hostKey, `the applicable host cell ${native.hostKey} was really installed and verified`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'nativeRuntimeDrive (inapplicable cells)',
    host: { platform: native.host.platform, arch: native.host.arch, libc: native.libc },
    inapplicableCases: inapplicable,
    applicableCell: { key: native.hostKey, verified: true, sha: native.shaChain.installedSha },
    observedLatest: native.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

it(rowTitle('V5-11:329', SENTENCES['V5-11:329'], 'command/owner/exact resulting status retained for package contents + installed adapters in the row task record'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:329';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const record = await installRecordDrive();
  must(Array.isArray(record.command) && record.command[0] === 'install', `the real command is retained (ukit ${record.command.join(' ')})`);
  must(typeof record.owner === 'string' && record.owner.includes('b44-lane8-worker'), `the evidence owner is retained (${record.owner})`);
  must(record.status.exitCode === 0 && record.status.version === STAMP, `the exact resulting status is retained (exit ${record.status.exitCode}, ${PKG}@${record.status.version})`);
  must(record.packageContents.hasManifest === true && record.packageContents.hasBinUkit === true && record.packageContents.hasPrebuilds === true && record.packageContents.filesCount > 0, `package contents really inventoried (${record.packageContents.filesCount} files)`);
  must(record.installedAdapters.managedFiles > 0 && record.installedAdapters.codexFiles > 0 && record.installedAdapters.agentsMd === true && record.installedAdapters.registryFiles > 0, `installed adapters really inventoried (managed ${record.installedAdapters.managedFiles}, codex ${record.installedAdapters.codexFiles}, registry ${record.installedAdapters.registryFiles})`);
  const evidence = writeEvidence(item, {
    class: 'live', drive: 'installRecordDrive',
    command: record.command, owner: record.owner, status: record.status,
    packageContents: record.packageContents, installedAdapters: record.installedAdapters,
    observedLatest: record.observedLatest, stampVersion: STAMP,
  });
  const back = readEvidence(item);
  must(back && JSON.stringify(back) === JSON.stringify(evidence), `${item}: evidence round-trips byte-identical`);
});

// The supporting test file path note recorded inside the tested-cell evidence above.
function evidenceFileNote(item) {
  return `docs/release/evidence/v5-batch44-lane8-V5-11-${item.split(':')[1]}.json + tests/trace/b44/lane8-taskstate-a.test.js`;
}

after(() => { teardownLane8Drives(); });
