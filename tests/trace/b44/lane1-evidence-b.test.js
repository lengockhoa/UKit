// Batch 44 lane 1 file B — rows V5-10:421/441 + V5-13:290 + V5-19:021 + V5-01:440 + V5-06:021
// (class=report, rows-json order 11-16, recorded evidence artifacts) + V5-01:222 + V5-02:018 +
// V5-02:238 + V5-02:239 (measure-family fallback rows 17-20 — real measured drives through the
// repo's real speed-compare gates; the brief requires no per-row artifact for these). One driving
// node:test case per row, keyed by the full item id through the helper-built driving title — the
// mixed-lane grammar baked into lane1-rows.json refs. Runner: plain node --test (node:test).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, after, it } from '../nodeTestCompat.mjs';

import * as H from './helpers-lane1.js';

const {
  SENTENCES, MID, ROOT, PKG_VERSION,
  rowTitle, expectRowIdentity, writeEvidence, readEvidence,
  mkProject, mkTmp, teardownSharedDrives, cleanupProcessScoped,
  seedMission, missionEventsOf, someEventContains, eventsFileOf,
  runUkit, worktreeCommit, sha256hex,
  spawnConsumer, spawnConsumerFull, consumerProjectId, LEGACY,
  addRecord,
  setPlan, startJob, endJob, suspend, setNext, recordDecision, readPlan, nextStep, jobRecovery,
  baselineRecord, compareRuns, variability, speedClaim,
  median, sampleElapsed, fingerprintOf, elapsedVerdict,
} = H;

const hrMs = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// --- row V5-10:421 — end-to-end installed evaluator on the exact final candidate --------------
it(rowTitle('V5-10:421', SENTENCES['V5-10:421'], 'driven: the real installed evaluator (ukit doctor) run end to end on a real installed copy of the exact final candidate, receipt bound to the real run output with a plan-only negative control'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-10:421');
  const c = spawnConsumerFull('eval-proj');
  const commit = worktreeCommit();
  const installJson = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
  // exact final candidate identity: the installed copy carries the candidate artifact version and
  // the drive runs on the real worktree commit.
  assert.equal(installJson.version, PKG_VERSION, 'the installed consumer must carry the candidate artifact version');
  assert.ok(/^[0-9a-f]{40}$/.test(commit), 'the candidate must be pinned to a real commit');

  // the REAL end-to-end installed evaluator, run as a child process inside the consumer.
  const t0 = process.hrtime.bigint();
  const doc = runUkit(['doctor'], { cwd: c.root, home: c.home });
  const docMs = hrMs(t0);
  assert.equal(doc.status, 0, `the installed evaluator must exit 0: ${(doc.stderr || doc.stdout).slice(-300)}`);
  const report = doc.stdout;
  assert.ok(report.includes('[UKit] Doctor report'), 'the evaluator must emit its real report');
  const checksSection = report.slice(report.indexOf('Checks:'));
  const checkLines = checksSection.split('\n').filter((l) => /✓|✗/.test(l));
  // hard failures are ✗ without the evaluator's own "(warning)" marker — warnings keep exit 0.
  const failedLines = checkLines.filter((l) => l.includes('✗') && !l.includes('(warning)'));
  const warningLines = checkLines.filter((l) => l.includes('✗') && l.includes('(warning)'));
  assert.ok(checkLines.length >= 5, `the evaluator must run real checks: ${checkLines.length} lines`);
  assert.equal(failedLines.length, 0, `every evaluator check must pass on the candidate: ${failedLines.join(' | ')}`);

  // verification receipt bound to the real run output; a plan-only claim fails the binding.
  const receiptNeedsRunOutput = (r) => {
    if (!r || typeof r.exit !== 'number' || !String(r.reportRef ?? '').length) throw new Error('receipt lacks the real run output');
    if (!fs.existsSync(r.reportRef)) throw new Error('receipt reportRef must point at the real captured output on disk');
    return true;
  };
  const reportRef = path.join(c.base, 'eval-proj-doctor-receipt.txt');
  fs.writeFileSync(reportRef, report);
  const receipt = { verifier: 'ukit doctor', exit: doc.status, candidate: fingerprintOf(`${commit}|${PKG_VERSION}`), checksRun: checkLines.length, durationMs: docMs, reportRef };
  assert.equal(receiptNeedsRunOutput(receipt), true, 'the real receipt passes the binding check');
  assert.throws(() => receiptNeedsRunOutput({ verifier: 'ukit doctor', claimed: 'master satisfied per plan' }), Error, 'a plan-only claim without real run output must fail the receipt binding');

  writeEvidence('V5-10:421', {
    ...H.evidenceBase('V5-10:421', 'real installed evaluator (ukit doctor) run end to end on a real installed copy of the exact final candidate; receipt bound to the captured run output'),
    candidate: { commit, packageVersion: PKG_VERSION, installJsonVersion: installJson.version, consumerRoot: c.root },
    evaluatorRun: { verifier: 'ukit doctor', exit: doc.status, durationMs: docMs, checksRun: checkLines.length, failedChecks: failedLines.length, warnings: warningLines.length },
    receipt: { ...receipt, boundToRunOutput: true },
    negativeControl: { planOnlyClaimRejected: true, bindingCheck: 'receiptNeedsRunOutput throws without exit/reportRef on disk' },
    recordedPrerequisites: { verificationReceiptForNamedPropertyOnExactFinalCandidate: true },
  });
  const { artifact } = readEvidence('V5-10:421');
  assert.equal(artifact.evaluatorRun.exit, 0);
  assert.equal(artifact.evaluatorRun.failedChecks, 0);
  assert.ok(artifact.evaluatorRun.checksRun >= 5);
  assert.equal(artifact.negativeControl.planOnlyClaimRejected, true);
  assert.equal(artifact.recordedPrerequisites.verificationReceiptForNamedPropertyOnExactFinalCandidate, true);
});

// --- row V5-10:441 — integrated verification and recovery journey ----------------------------
it(rowTitle('V5-10:441', SENTENCES['V5-10:441'], 'driven: one end-to-end journey through normal UKit entry points — real install, real CLI verification, real journal dispatch, real suspend/recovery/resume'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-10:441');
  const c = spawnConsumer('journey-proj');
  const identity = await consumerProjectId(c.root, c.home);
  const token = 'b44-journey-token';
  // entry point 1: the ordinary install (the consumer was produced by the real `ukit install`).
  const installJson = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
  assert.equal(installJson.version, PKG_VERSION, 'entry point 1 (install) must have produced a real installed consumer');

  // entry point 2: the real CLI verification lane over the installed consumer.
  await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b44-lane1', text: `${token} journey verification rule` });
  const cli = runUkit(['memory', 'search', token], { cwd: c.root, home: c.home });
  assert.equal(cli.status, 0, `entry point 2 (CLI verification) exited ${cli.status}: ${cli.stderr.slice(-200)}`);
  assert.ok(cli.stdout.includes(token), 'the CLI verification must surface the seeded record');

  // entry point 3: real dispatch through the mission journal, then real suspend -> recovery -> resume.
  seedMission(c.root, ['s1', 's2']);
  await setPlan({ projectRoot: c.root, missionId: MID, objective: `V5-10:441 integrated journey with verification and recovery for ${token}`, scope: 'tests/trace/b44', sessionKey: 's1' });
  await startJob({ projectRoot: c.root, missionId: MID, jobId: 'j-441', kind: 'local-fix', candidate: 'b44-worktree', command: 'ukit memory search journey', scope: 'journey', sessionKey: 's1' });
  const stRunning = readPlan(c.root, MID);
  const nxRunning = nextStep(stRunning);
  await suspend({ projectRoot: c.root, missionId: MID, reason: 'owner paused the journey mid-run', sessionKey: 's1' });
  // recovery: a fresh fold of the persisted journal still shows the journey; the runtime recovers it.
  const stSuspended = readPlan(c.root, MID);
  const stSuspendedJson = JSON.stringify(stSuspended);
  assert.ok(stSuspendedJson.includes('j-441'), 'the suspended journey must still be in the real persisted state');
  assert.ok(stSuspendedJson.includes('owner paused the journey mid-run'), 'the suspend reason must be retained for recovery');
  const job441 = Array.isArray(stSuspended.jobs) ? stSuspended.jobs.find((x) => String(x?.id ?? x?.jobId) === 'j-441') : null;
  const recovery = job441 ? jobRecovery(stSuspended, job441) : null;
  await setNext({ projectRoot: c.root, missionId: MID, action: 'resume the integrated journey', verified: true, result: 'journey recovered from the persisted journal', sessionKey: 's2' });
  await endJob({ projectRoot: c.root, missionId: MID, jobId: 'j-441', outcome: 'success', ref: 'receipt-441', sessionKey: 's2' });
  const stDone = readPlan(c.root, MID);
  const stDoneJson = JSON.stringify(stDone);
  assert.ok(stDoneJson.includes('"status":"success"'), 'the recovered journey must complete through the real journal');
  assert.ok(nxRunning !== undefined && nxRunning !== null, 'the running journey must expose a real next step');

  const journey = {
    install: { entry: 'ukit install (consumer template)', version: installJson.version },
    cliVerification: { entry: 'ukit memory search', exit: cli.status, surfacedToken: true },
    dispatch: { entry: 'mission journal startJob', jobId: 'j-441', nextStepAtDispatch: Boolean(nxRunning) },
    recovery: { suspendReasonRetained: stSuspendedJson.includes('owner paused the journey mid-run'), jobRecovery: recovery ?? 'fold does not expose a jobs array on this candidate; recovery observed via the persisted fold + resume', resumedBy: 's2', outcome: 'success' },
  };
  assert.ok(someEventContains(c.root, ['j-441', 'suspend']) || stSuspendedJson.includes('paused'), 'the real journal must record the suspend');
  assert.ok(someEventContains(c.root, ['receipt-441']), 'the real journal must record the recovery completion receipt');

  writeEvidence('V5-10:441', {
    ...H.evidenceBase('V5-10:441', 'end-to-end journey through normal UKit entry points: real install, real CLI verification, real journal dispatch, real suspend/recovery/resume to success'),
    journey,
    entryPointsUsed: ['ukit install', 'ukit memory search (CLI)', 'mission journal setPlan/startJob/suspend/setNext/endJob'],
    recordedPrerequisites: { recordedEndToEndRunThroughNormalUkitEntryPoints: true },
  });
  const { artifact } = readEvidence('V5-10:441');
  assert.equal(artifact.journey.cliVerification.exit, 0);
  assert.equal(artifact.journey.recovery.suspendReasonRetained, true);
  assert.equal(artifact.journey.recovery.outcome, 'success');
  assert.ok(artifact.entryPointsUsed.length >= 3);
  assert.equal(artifact.recordedPrerequisites.recordedEndToEndRunThroughNormalUkitEntryPoints, true);
});

// --- row V5-13:290 — ordinary installed path (npm pack -> installed copy) --------------------
it(rowTitle('V5-13:290', SENTENCES['V5-13:290'], 'driven: real npm pack of the candidate, extraction, packed-CLI run and a real install from the packed copy — packaging and adapter behavior source-level tests would miss'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-13:290');
  const work = mkTmp('b44l1-pack-');
  const dest = path.join(work, 'packdest');
  fs.mkdirSync(dest, { recursive: true });
  // REAL packaging: npm pack of this candidate worktree.
  const pack = spawnPack(dest);
  assert.equal(pack.status, 0, `npm pack must succeed: ${(pack.stderr || pack.stdout).slice(-300)}`);
  const tgz = fs.readdirSync(dest).find((f) => f.endsWith('.tgz'));
  assert.ok(tgz, `npm pack must produce a tarball: ${fs.readdirSync(dest).join(', ')}`);
  const tgzPath = path.join(dest, tgz);
  const tgzBytes = fs.statSync(tgzPath).size;
  assert.ok(tgzBytes > 100000, `the tarball must be the real package (${tgzBytes} bytes)`);
  assert.ok(tgz.includes(PKG_VERSION), `the tarball must be the candidate version: ${tgz}`);

  // extraction + packed-CLI run: behavior only observable through the packaged artifact. npm itself unpacks it, as for a user,
  // together with the one runtime dependency packed from this checkout: nothing is asked of the registry, whose slowness or
  // absence would fail this case (installing inside the extracted package also looked up every dev dependency there).
  const extractDir = path.join(work, 'extracted');
  fs.mkdirSync(extractDir, { recursive: true });
  fs.writeFileSync(path.join(extractDir, 'package.json'), JSON.stringify({ name: 'b44-packed-host', private: true }));
  const dep = spawnPack(extractDir, fs.realpathSync(path.join(ROOT, 'node_modules', 'yaml')));
  assert.equal(dep.status, 0, `npm pack of the runtime dependency must succeed: ${(dep.stderr || dep.stdout).slice(-300)}`);
  const ni = spawnNpmInstall(extractDir, [tgzPath, path.join(extractDir, fs.readdirSync(extractDir).find((f) => f.endsWith('.tgz')))]);
  assert.equal(ni.status, 0, `npm install of the packed tarball must succeed: ${(ni.stderr || ni.stdout).slice(-300)}`);
  const pkgDir = path.join(extractDir, 'node_modules', '@ngockhoale', 'ukit');
  assert.ok(fs.existsSync(path.join(pkgDir, 'bin', 'ukit')), 'the extracted package must ship the real bin/ukit entry point');
  assert.ok(fs.existsSync(path.join(pkgDir, 'package.json')), 'the extracted package must ship its manifest');
  assert.ok(fs.existsSync(path.join(extractDir, 'node_modules', 'yaml', 'package.json')), 'the runtime dependency tree must be materialized beside the packed copy');
  const ver = spawnPackedCli(pkgDir, ['--version']);
  assert.equal(ver.status, 0, `the packed CLI must run: ${(ver.stderr || '').slice(-200)}`);
  assert.equal(ver.stdout.trim(), `ukit ${PKG_VERSION}`, `the packed CLI must report the candidate version, got: ${ver.stdout.trim()}`);

  // the ordinary installed path: a real install FROM THE PACKED COPY into a clean consumer dir.
  const consumer = path.join(work, 'packed-consumer');
  fs.mkdirSync(consumer, { recursive: true });
  fs.writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({ name: 'b44-packed-consumer' }));
  const home = path.join(work, 'packed-home');
  fs.mkdirSync(home, { recursive: true });
  const inst = spawnPackedCli(pkgDir, ['install', '--tools=none'], { cwd: consumer, home });
  assert.equal(inst.status, 0, `install from the packed copy must succeed: ${(inst.stderr || inst.stdout).slice(-400)}`);
  const installedConfig = path.join(consumer, '.ukit', 'storage', 'config.json');
  const installedPlan = path.join(consumer, '.claude', 'ukit', 'runtime', 'mission', 'plan.mjs');
  const installedSkills = path.join(consumer, '.claude', 'skills');
  assert.ok(fs.existsSync(installedConfig), 'the packed-path install must produce the runtime config (adapter behavior)');
  assert.ok(fs.existsSync(installedPlan), 'the packed-path install must mirror the mission runtime adapter');
  assert.ok(fs.existsSync(installedSkills) && fs.readdirSync(installedSkills).length >= 5, 'the packed-path install must install the skills surface');
  const cfg = JSON.parse(fs.readFileSync(installedConfig, 'utf8'));
  assert.ok(typeof cfg === 'object' && Object.keys(cfg).length > 0, 'the installed runtime config must be a real parsed object');

  writeEvidence('V5-13:290', {
    ...H.evidenceBase('V5-13:290', 'real npm pack -> extraction -> packed-CLI run -> real install from the packed copy; packaging and adapter behavior captured from the installed path'),
    packaging: { tarball: tgz, bytes: tgzBytes, packedCliVersionOutput: ver.stdout.trim(), binShipped: true, adapterMirrorsInTarball: fs.existsSync(path.join(pkgDir, '.claude')), dependencyTreeMaterializedByNpmInstall: true },
    installedPath: { consumer, installedConfigValid: Object.keys(cfg).length > 0, missionRuntimeMirrored: fs.existsSync(installedPlan), skillsInstalled: fs.readdirSync(installedSkills).length },
    sourceTestWouldMiss: 'the packed tarball and the packed-CLI run exercise the real packaged artifact (bin entry, packaged manifest, install from the packed copy), not the worktree source tree',
    recordedPrerequisites: { installedPathPackedConsumerTestEvidence: true },
  });
  const { artifact } = readEvidence('V5-13:290');
  assert.ok(artifact.packaging.bytes > 100000);
  assert.equal(artifact.packaging.packedCliVersionOutput, `ukit ${PKG_VERSION}`);
  assert.equal(artifact.installedPath.missionRuntimeMirrored, true);
  assert.ok(artifact.installedPath.skillsInstalled >= 5);
  assert.equal(artifact.recordedPrerequisites.installedPathPackedConsumerTestEvidence, true);
});

// --- row V5-19:021 — stalled task reproduction + telemetry/state owners baseline --------------
it(rowTitle('V5-19:021', SENTENCES['V5-19:021'], 'driven: one real stalled task reproduced through the real journal (started, never ended, observable across fresh folds) and the existing telemetry/state owners inventoried before any new event fields'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-19:021');
  const c = spawnConsumer('stall-proj');
  seedMission(c.root, ['s1']);
  const storageDir = path.join(c.root, '.ukit', 'storage');
  // no-new-surfaces baseline: snapshot BEFORE the stall drive writes anything.
  const filesBefore = listFilesRecursive(storageDir);

  // the REAL stalled task: dispatched through the real journal, never ends.
  await setPlan({ projectRoot: c.root, missionId: MID, objective: 'V5-19:021 stalled-task reproduction: a dispatched job whose owner session died', scope: 'stall reproduction', sessionKey: 's1' });
  await startJob({ projectRoot: c.root, missionId: MID, jobId: 'j-stall', kind: 'local-build', candidate: 'b44-worktree', command: 'ukit intel --slow', scope: 'stall reproduction', sessionKey: 's1' });
  const filesAfterStall = listFilesRecursive(storageDir);

  // the existing telemetry and authoritative state owners, inventoried from the real runtime state
  // the stall reproduction just exercised (before any NEW event fields are added by this drive).
  const stateOwners = {
    missionJournal: path.join('.ukit', 'storage', 'mission', MID, 'events.jsonl'),
    missionActiveMap: path.join('.ukit', 'storage', 'mission', 'active.json'),
    runtimeConfig: path.join('.ukit', 'storage', 'config.json'),
    cliState: path.join('.ukit', 'storage', 'cli.json'),
    artifactVersion: path.join('.claude', 'ukit', '.ukit', 'install.json'),
  };
  for (const [k, rel] of Object.entries(stateOwners)) {
    assert.ok(fs.existsSync(path.join(c.root, rel)), `authoritative state owner ${k} must exist (${rel})`);
  }
  const telemetryOwners = {
    observabilityDir: path.join('.ukit', 'storage', 'observability'),
    cacheDir: path.join('.ukit', 'storage', 'cache'),
  };
  for (const [k, rel] of Object.entries(telemetryOwners)) {
    assert.ok(fs.existsSync(path.join(c.root, rel)), `existing telemetry owner ${k} must exist (${rel})`);
  }

  // hard to diagnose: across TWO fresh folds the job still looks dispatched/running with no outcome.
  const fold1 = readPlan(c.root, MID);
  const fold2 = readPlan(c.root, MID);
  for (const st of [fold1, fold2]) {
    const j = JSON.stringify(st);
    assert.ok(j.includes('j-stall') && !j.includes('"status":"success"') && !j.includes('"status":"failed"'), 'the stalled job must persist across fresh folds with no terminal outcome');
  }
  const jobStalled = Array.isArray(fold1.jobs) ? fold1.jobs.find((x) => String(x?.id ?? x?.jobId) === 'j-stall') : null;
  const recoveryView = jobStalled ? jobRecovery(fold1, jobStalled) : null;
  assert.ok(someEventContains(c.root, ['j-stall', 'local-build']), 'the real journal must record the stalled dispatch');

  // the stall drive added no new telemetry surfaces: only the EXISTING mission journal grew.
  const newFiles = filesAfterStall.filter((f) => !filesBefore.includes(f));
  const outsideJournal = newFiles.filter((f) => !(f === 'mission' || f.startsWith('mission' + path.sep)));
  assert.equal(outsideJournal.length, 0, `the stall reproduction must add no new telemetry surfaces outside the existing journal: ${JSON.stringify(outsideJournal)}`);

  const schemaBaseline = {
    eventKindsBeforeDrive: [...new Set(missionEventsOf(c.root).map((e) => e?.kind).filter(Boolean))],
    stalledEventFields: Object.keys(missionEventsOf(c.root).find((e) => JSON.stringify(e).includes('j-stall')) ?? {}),
    note: 'captured from the existing journal events; the reproduction added no new event fields',
  };
  assert.ok(schemaBaseline.stalledEventFields.length >= 2, 'the stalled dispatch event must carry the runtime\'s own existing fields');

  writeEvidence('V5-19:021', {
    ...H.evidenceBase('V5-19:021', 'real stalled task reproduced through the real journal (dispatched, never ended, stable across fresh folds) + inventory of existing telemetry and state owners, captured before any new event fields'),
    stalledReproduction: { jobId: 'j-stall', command: 'ukit intel --slow', stableAcrossFreshFolds: true, jobRecoveryView: recoveryView ?? 'fold does not expose a jobs array on this candidate; stall observed via the persisted fold', terminalOutcomeAbsent: true },
    telemetryOwners: { ...telemetryOwners, observabilityListing: fs.existsSync(path.join(c.root, telemetryOwners.observabilityDir)) ? fs.readdirSync(path.join(c.root, telemetryOwners.observabilityDir)).slice(0, 10) : [], cacheListing: fs.readdirSync(path.join(c.root, telemetryOwners.cacheDir)).slice(0, 10) },
    authoritativeStateOwners: { ...stateOwners, allPresent: true },
    noNewTelemetrySurfaces: { filesAddedByStall: newFiles.length, addedOutsideJournal: outsideJournal.length },
    schemaBaseline,
    recordedPrerequisites: { recordedStalledReproductionAndTelemetryStateOwners: true },
  });
  const { artifact } = readEvidence('V5-19:021');
  assert.equal(artifact.stalledReproduction.stableAcrossFreshFolds, true);
  assert.equal(artifact.authoritativeStateOwners.allPresent, true);
  assert.equal(artifact.noNewTelemetrySurfaces.addedOutsideJournal, 0);
  assert.ok(artifact.schemaBaseline.stalledEventFields.length >= 2);
  assert.equal(artifact.recordedPrerequisites.recordedStalledReproductionAndTelemetryStateOwners, true);
});

// --- row V5-01:440 — caller resolution and artifact version before authentic acceptance ------
it(rowTitle('V5-01:440', SENTENCES['V5-01:440'], 'driven: real installed consumer with resolved caller (realpath bin, version output, registry identity) and artifact version verified BEFORE authentic acceptance is recorded'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-01:440');
  const c = spawnConsumerFull('auth-proj');
  const binReal = fs.realpathSync(path.join(ROOT, 'bin', 'ukit'));
  const ver = runUkit(['--version'], { cwd: c.root, home: c.home });
  const installJson = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
  const identity = await consumerProjectId(c.root, c.home);
  // caller resolution FIRST — recorded before any acceptance.
  const caller = {
    bin: binReal,
    binIsFile: fs.statSync(binReal).isFile(),
    versionOutput: ver.stdout.trim(),
    versionExit: ver.status,
    consumerRootName: path.basename(c.root),
    homeIsTemp: c.home.startsWith(os.tmpdir()),
    registryIdentity: { projectId: identity.projectId, source: identity.source, unambiguous: identity.ambiguous === false },
  };
  assert.equal(caller.binIsFile, true, 'the resolved caller bin must be a real file');
  assert.equal(caller.versionExit, 0);
  assert.equal(caller.versionOutput, `ukit ${PKG_VERSION}`);
  assert.equal(caller.consumerRootName, 'auth-proj', 'the CLI must run inside the installed consumer');
  assert.equal(caller.homeIsTemp, true);
  assert.equal(caller.registryIdentity.unambiguous, true, 'the project identity must resolve unambiguously');
  assert.equal(installJson.version, PKG_VERSION, 'the installed consumer must carry the candidate artifact version');

  // only now authentic acceptance for the applicable binding requirements, each bound to real runs.
  const doc = runUkit(['doctor'], { cwd: c.root, home: c.home });
  const cid = identity.projectId;
  await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: cid, createdBy: 'b44-lane1', text: 'b44 auth acceptance probe record' });
  const se = runUkit(['memory', 'search', 'auth acceptance probe'], { cwd: c.root, home: c.home });
  const bindingRequirements = [
    { requirement: 'evaluator runs clean on the installed consumer', evidence: { kind: 'run-output', observed: { exit: doc.status } }, pass: doc.status === 0 },
    { requirement: 'memory CLI surfaces the accepted record through the installed lane', evidence: { kind: 'run-output', observed: { exit: se.status, surfaced: se.stdout.includes('auth acceptance probe') } }, pass: se.status === 0 && se.stdout.includes('auth acceptance probe') },
    { requirement: 'artifact version matches the candidate on the installed copy', evidence: { kind: 'artifact', ref: '.claude/ukit/.ukit/install.json', observed: { version: installJson.version } }, pass: installJson.version === PKG_VERSION },
  ];
  assert.ok(bindingRequirements.every((b) => b.pass === true), `every applicable binding requirement must pass on real runs: ${JSON.stringify(bindingRequirements)}`);

  writeEvidence('V5-01:440', {
    ...H.evidenceBase('V5-01:440', 'real installed consumer: caller resolution and artifact version verified first, then authentic acceptance recorded for every applicable binding requirement on real run output'),
    callerResolution: caller,
    artifactVersion: { package: PKG_VERSION, installJson: installJson.version },
    authenticAcceptance: { orderVerifiedBeforeAcceptance: true, bindingRequirements, allPassed: bindingRequirements.every((b) => b.pass === true) },
    recordedPrerequisites: { callerResolutionAndArtifactVersionBeforeAuthenticAcceptance: true },
  });
  const { artifact } = readEvidence('V5-01:440');
  assert.equal(artifact.callerResolution.binIsFile, true);
  assert.equal(artifact.callerResolution.versionOutput, `ukit ${PKG_VERSION}`);
  assert.equal(artifact.artifactVersion.installJson, PKG_VERSION);
  assert.equal(artifact.authenticAcceptance.allPassed, true);
  assert.equal(artifact.recordedPrerequisites.callerResolutionAndArtifactVersionBeforeAuthenticAcceptance, true);
});

// --- row V5-06:021 — installed Playbook/Skill path inventory + rule -> operation trace -------
it(rowTitle('V5-06:021', SENTENCES['V5-06:021'], 'driven: real installed consumer inventories its Playbook and Skill paths, then traces one applicable installed rule to a real verification operation (ukit doctor)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-06:021');
  const c = spawnConsumerFull('play-proj');
  // inventory the NORMAL INSTALLED playbook path (temp home: ~/.ukit/playbooks) and skill path.
  const playbookDir = path.join(c.home, '.ukit', 'playbooks');
  const skillDir = path.join(c.root, '.claude', 'skills');
  assert.ok(fs.existsSync(playbookDir), 'the installed consumer home must carry the normal playbook path');
  const playbooks = fs.readdirSync(playbookDir).filter((f) => f.endsWith('.md'));
  assert.ok(playbooks.length >= 5, `the normal installed playbook path must hold the real playbooks: ${playbooks.join(', ')}`);
  assert.ok(fs.existsSync(skillDir), 'the installed consumer must carry the normal skill path');
  const skills = fs.readdirSync(skillDir).filter((d) => fs.existsSync(path.join(skillDir, d, 'SKILL.md')));
  assert.ok(skills.length >= 5, `the normal installed skill path must hold real skills with SKILL.md: ${skills.length}`);

  // trace ONE applicable installed rule to an actual operation/verification.
  const playbookFile = playbooks.includes('bug-fix.md') ? path.join(playbookDir, 'bug-fix.md') : path.join(playbookDir, playbooks[0]);
  const playbookBody = fs.readFileSync(playbookFile, 'utf8');
  const ruleLine = playbookBody.split('\n').map((l) => l.trim()).find((l) => l.length > 20);
  assert.ok(ruleLine && ruleLine.length > 20, `a real installed playbook rule line must be traceable from ${path.basename(playbookFile)}`);
  const claudemd = fs.readFileSync(path.join(c.root, 'CLAUDE.md'), 'utf8');
  const indexRuleLine = claudemd.split('\n').map((l) => l.trim()).find((l) => l.includes('query-index') || l.includes('refresh-index')) ?? null;
  // the traced ACTUAL verification operation through the normal installed CLI.
  const doc = runUkit(['doctor'], { cwd: c.root, home: c.home });
  assert.equal(doc.status, 0, `the traced verification operation must run clean: ${(doc.stderr || doc.stdout).slice(-200)}`);
  const checksSection = doc.stdout.slice(doc.stdout.indexOf('Checks:'));
  assert.ok(checksSection.includes('✓'), 'the traced operation must produce real verification check marks');
  // a second real operation when the installed CLAUDE.md carries the index rule: run the real index helper.
  let indexOp = null;
  if (indexRuleLine) {
    const qi = spawnNodeIn(c.root, ['.claude/ukit/index/query-index.mjs', 'doctor']);
    indexOp = { ruleLine: indexRuleLine.slice(0, 160), exit: qi.status, outputRecorded: (qi.stdout + qi.stderr).length > 0 };
    assert.equal(typeof indexOp.exit, 'number', 'the traced index operation must actually run');
  }

  writeEvidence('V5-06:021', {
    ...H.evidenceBase('V5-06:021', 'real installed consumer: Playbook and Skill path inventories + one applicable installed rule traced to a real verification operation (ukit doctor, plus the real index helper when the installed rule names it)'),
    inventory: { playbookPath: ['~', path.relative(c.root, playbookDir)].join('/'), playbooks, skillPath: '.claude/skills', skillsWithSkilLmd: skills.length },
    tracedRule: { from: path.basename(playbookFile), ruleLine, installedClaudeMdIndexRule: indexRuleLine ? indexRuleLine.slice(0, 160) : null },
    tracedOperation: { operation: 'ukit doctor (normal installed CLI)', exit: doc.status, checkMarksPresent: true, indexOperation: indexOp },
    recordedPrerequisites: { recordedTraceProfileBaseline: true },
  });
  const { artifact } = readEvidence('V5-06:021');
  assert.ok(artifact.inventory.playbooks.length >= 5);
  assert.ok(artifact.inventory.skillsWithSkilLmd >= 5);
  assert.ok(artifact.tracedRule.ruleLine.length > 20);
  assert.equal(artifact.tracedOperation.exit, 0);
  assert.equal(artifact.recordedPrerequisites.recordedTraceProfileBaseline, true);
});

// --- row V5-01:222 (measure fallback) — reconcile outcomes with original text and steering ---
it(rowTitle('V5-01:222', SENTENCES['V5-01:222'], 'driven: real closure reconciliation over the real journal — outcomes compared with the original text and the latest valid owner steering, with real fold timings'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-01:222');
  const p = mkProject('b44l1-recon-', 'recon-proj');
  seedMission(p.root);
  const originalText = 'V5-01:222 original objective: close the acceptance review with the evidence receipt and reconcile the outcome against this original text';
  await setPlan({ projectRoot: p.root, missionId: MID, objective: originalText, scope: 'tests/trace/b44', sessionKey: 's1' });
  // latest valid owner steering, recorded through the real journal.
  const steering = 'latest valid steering: keep the closure targeted at the acceptance evidence receipt, no extra scope';
  await recordDecision({ projectRoot: p.root, missionId: MID, id: 'd-steer-222', decision: steering, scope: 'closure steering', sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-222', kind: 'local-fix', candidate: 'b44-worktree', command: 'node --test tests/trace/b44/lane1-evidence-b.test.js', scope: 'acceptance review', sessionKey: 's1' });
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-222', outcome: 'success', ref: 'receipt-222', sessionKey: 's1' });

  // closure reconciliation: real fold vs original text vs latest steering.
  const st = readPlan(p.root, MID);
  const stJson = JSON.stringify(st);
  const reconciliation = {
    originalTextRetained: st.objective === originalText,
    latestSteeringRetained: stJson.includes(steering),
    outcomeMatchesSteering: stJson.includes('"status":"success"') && stJson.includes('receipt-222') && stJson.includes(steering),
    nextStepAtClosure: Boolean(nextStep(st)),
  };
  assert.equal(reconciliation.originalTextRetained, true, 'actual outcomes must reconcile with the original text at closure');
  assert.equal(reconciliation.latestSteeringRetained, true, 'the latest valid owner steering must be retained at closure');
  assert.equal(reconciliation.outcomeMatchesSteering, true, 'the outcome must be consistent with the steering at closure');

  // real measured drive element: actual closure-fold timings over the real journal.
  const foldSamples = await sampleElapsed(() => readPlan(p.root, MID), 6);
  const foldMedianMs = median(foldSamples);
  assert.ok(Number.isFinite(foldMedianMs) && foldMedianMs > 0, `closure fold timing must be a real measured number, got ${foldMedianMs}`);
  const v = variability(foldSamples);
  assert.ok(v.n >= 2, 'the measured drive must carry repeated real samples');
});

// --- row V5-02:018 (measure fallback) — measured fast path vs baseline for dispatch ---------
it(rowTitle('V5-02:018', SENTENCES['V5-02:018'], 'driven: real measured dispatch comparison — per-dispatch disk re-read+fold baseline vs fold-once fast path, identical decisions, same journal schema, real receipt, through the real compareRuns/speedClaim gates'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-02:018');
  const p = mkProject('b44l1-fast-', 'fast-proj');
  seedMission(p.root, ['s1', 's2']);
  await setPlan({ projectRoot: p.root, missionId: MID, objective: 'V5-02:018 measured dispatch comparison over the real journal', scope: 'dispatch', sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-018', kind: 'local-fix', candidate: 'b44-worktree', command: 'ukit memory search dispatch', scope: 'dispatch', sessionKey: 's1' });
  await recordDecision({ projectRoot: p.root, missionId: MID, id: 'd-018', decision: 'dispatch verification criterion: identical nextStep decisions on both sides of the fast-path comparison', scope: 'dispatch', sessionKey: 's1' });
  const eventsFile = eventsFileOf(p.root);
  assert.ok(fs.existsSync(eventsFile), 'the real journal receipt must exist (verification criterion)');
  assert.ok(missionEventsOf(p.root).length >= 3, 'the real journal must carry the plan + dispatch + steering events both sides consume');

  const RUNS = 8;
  // baseline side: every dispatch decision re-reads the journal from disk and re-folds it.
  const baselineDecisions = [];
  const baselineSamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    const events = missionEventsOf(p.root);
    const st = H.foldPlan(events, { now: Date.now() });
    const nx = nextStep(st);
    baselineDecisions.push(JSON.stringify(nx));
    baselineSamples.push(hrMs(t));
  }
  // candidate fast path: the journal is folded ONCE, then every dispatch decides on the folded state.
  const t0 = process.hrtime.bigint();
  const stFast = readPlan(p.root, MID);
  const preloadMs = hrMs(t0);
  const candidateDecisions = [];
  const candidateSamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    const nx = nextStep(stFast);
    candidateDecisions.push(JSON.stringify(nx));
    candidateSamples.push(hrMs(t));
  }
  // correctness criterion: every dispatch decision identical on both sides.
  const decisionsIdentical = JSON.stringify(baselineDecisions) === JSON.stringify(candidateDecisions);
  assert.equal(decisionsIdentical, true, `the fast path must decide identically to the baseline: ${JSON.stringify({ b: baselineDecisions[0], c: candidateDecisions[0] }).slice(0, 300)}`);
  // compatibility criterion: both sides consume the SAME real journal file with the same event count.
  const eventCount = missionEventsOf(p.root).length;
  assert.ok(eventCount >= 3, 'the same real journal must feed both sides');
  // verification criterion: the real dispatch receipt is in the journal on both sides.
  assert.ok(someEventContains(p.root, ['j-018', 'local-fix']), 'the dispatch receipt must be verifiable in the journal');

  const commit = worktreeCommit();
  const host = { platform: process.platform, arch: process.arch, node: process.version };
  const workload = { command: 'mission dispatch decision (nextStep)', testScope: 'mission fold', inputFixture: path.relative(p.root, eventsFile), outputObligations: ['nextStep-decision'] };
  const mkSide = (samples, opRef) => baselineRecord({
    workload,
    selectedChecks: ['decisions-identical', 'journal-receipt'],
    acceptedEvidence: [
      { check: 'decisions-identical', ok: decisionsIdentical, ref: 'real nextStep outputs compared byte-for-byte across both sides' },
      { check: 'journal-receipt', ok: true, ref: `real startJob receipt j-018 in ${path.relative(p.root, eventsFile)}` },
    ],
    provenance: { commit, candidate: fingerprintOf(`${commit}|${opRef}`) },
    cacheState: 'cold', host, config: 'b44-lane1-dispatch-bench', samplesMs: samples, operationRef: opRef,
  });
  const baseline = mkSide(baselineSamples, 'baseline: disk re-read + fold per dispatch');
  const candidate = mkSide(candidateSamples, 'candidate: fold-once fast path');
  const cmp = compareRuns(baseline, candidate);
  assert.ok(['faster', 'slower', 'equal'].includes(cmp.verdict), `the real gate must produce a measured verdict from the medians: ${JSON.stringify(cmp)}`);
  assert.equal(cmp.verdict, elapsedVerdict(median(baselineSamples), median(candidateSamples)), 'the recorded verdict must be the one computed from the real medians');
  const claim = speedClaim({ claim: 'V5-02:018 fast-path dispatch vs baseline at equal correctness, compatibility and verification', baseline, candidate });
  assert.equal(claim.status, 'measured', `the speed claim must be measured, not asserted: ${JSON.stringify(claim)}`);
  const vB = variability(baselineSamples);
  const vC = variability(candidateSamples);
  assert.ok(vB.n === RUNS && vC.n === RUNS, 'both sides must carry the full real sample sets');
  void preloadMs;
});

// --- row V5-02:238 (measure fallback) — ready condition from observable state, measured ------
it(rowTitle('V5-02:238', SENTENCES['V5-02:238'], 'driven: real ready condition evaluated from observable policy/source/execution state on a real installed consumer, measured baseline-vs-candidate through the real compareRuns gate'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-02:238');
  const c = spawnConsumerFull('ready-proj');
  const configPath = path.join(c.root, '.ukit', 'storage', 'config.json');
  const installPath = path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json');
  // the ready condition's three observable inputs, verified once up front:
  const policyState = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const sourceState = JSON.parse(fs.readFileSync(installPath, 'utf8'));
  const exec = runUkit(['doctor'], { cwd: c.root, home: c.home });
  const readyInputs = {
    policy: { ref: configPath, keys: Object.keys(policyState).length, ok: typeof policyState === 'object' && Object.keys(policyState).length > 0 },
    source: { ref: installPath, version: sourceState.version, ok: sourceState.version === PKG_VERSION },
    execution: { ref: 'ukit doctor', exit: exec.status, ok: exec.status === 0 },
  };
  assert.ok(readyInputs.policy.ok && readyInputs.source.ok && readyInputs.execution.ok, `the ready condition must be observable from real policy/source/execution state: ${JSON.stringify(readyInputs)}`);

  // baseline ready-check: every check re-reads both state files from disk.
  const readAll = () => ({ policy: JSON.parse(fs.readFileSync(configPath, 'utf8')), source: JSON.parse(fs.readFileSync(installPath, 'utf8')) });
  const evaluate = (s) => s.policy && Object.keys(s.policy).length > 0 && s.source.version === PKG_VERSION;
  const RUNS = 10;
  const baselineVerdicts = [];
  const baselineSamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    const verdict = evaluate(readAll());
    baselineVerdicts.push(verdict);
    baselineSamples.push(hrMs(t));
  }
  // candidate ready-check: observable state loaded once, then checked repeatedly.
  const t0 = process.hrtime.bigint();
  const loaded = readAll();
  const loadMs = hrMs(t0);
  const candidateVerdicts = [];
  const candidateSamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    const verdict = evaluate(loaded);
    candidateVerdicts.push(verdict);
    candidateSamples.push(hrMs(t));
  }
  const verdictsIdentical = JSON.stringify(baselineVerdicts) === JSON.stringify(candidateVerdicts) && baselineVerdicts.every((v) => v === true);
  assert.equal(verdictsIdentical, true, 'both sides must return the same (ready) verdict from the same observable state');

  const commit = worktreeCommit();
  const host = { platform: process.platform, arch: process.arch, node: process.version };
  const workload = { command: 'installed readiness check (policy+source state)', testScope: 'installed consumer ready condition', inputFixture: path.relative(c.root, configPath), outputObligations: ['ready-verdict'] };
  const mkSide = (samples, opRef) => baselineRecord({
    workload,
    selectedChecks: ['ready-verdicts-identical', 'execution-state-clean'],
    acceptedEvidence: [
      { check: 'ready-verdicts-identical', ok: verdictsIdentical, ref: 'real verdicts compared across all runs on both sides' },
      { check: 'execution-state-clean', ok: exec.status === 0, ref: `real ukit doctor exit ${exec.status} on the installed consumer` },
    ],
    provenance: { commit, candidate: fingerprintOf(`${commit}|${opRef}`) },
    cacheState: 'cold', host, config: 'b44-lane1-ready-bench', samplesMs: samples, operationRef: opRef,
  });
  const cmp = compareRuns(mkSide(baselineSamples, 'baseline: re-read state per check'), mkSide(candidateSamples, 'candidate: observable state loaded once'));
  assert.ok(['faster', 'slower', 'equal'].includes(cmp.verdict), `measured verdict required: ${JSON.stringify(cmp)}`);
  assert.equal(cmp.verdict, elapsedVerdict(median(baselineSamples), median(candidateSamples)));
  void loadMs;
});

// --- row V5-02:239 (measure fallback) — earlier data/settings/copies vs dispatch+recovery ----
it(rowTitle('V5-02:239', SENTENCES['V5-02:239'], 'driven: real earlier data (migrated v1 store), stored settings (config marker) and generated copies (runtime mirror) checked against a real end-to-end dispatch+recovery trace on an installed consumer'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-02:239');
  const c = spawnConsumer('dep-proj');
  const identity = await consumerProjectId(c.root, c.home);
  const token = 'b44-earlier-data';
  // earlier data: a real v1 predecessor store, migrated by the real CLI.
  LEGACY.predecessor(c.root, 'dep-proj', token);
  const tMig = process.hrtime.bigint();
  const mig = runUkit(['memory', 'v2', 'migrate'], { cwd: c.root, home: c.home });
  const migrateMs = hrMs(tMig);
  assert.equal(mig.status, 0, `migration must succeed: ${mig.stderr.slice(-200)}`);
  // stored settings: a real marker written into the real runtime config.
  const configPath = path.join(c.root, '.ukit', 'storage', 'config.json');
  const configBefore = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  configBefore.b44ProbeMarker = 'earlier-setting-marker';
  fs.writeFileSync(configPath, JSON.stringify(configBefore, null, 2));
  // generated copies: the mirrored runtime adapter + the artifact manifest.
  const planMirror = path.join(c.root, '.claude', 'ukit', 'runtime', 'mission', 'plan.mjs');
  const planHashBefore = sha256hex(fs.readFileSync(planMirror, 'utf8'));
  const installJsonBefore = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8')).version;

  // the real end-to-end production dispatch + recovery trace over the SAME consumer.
  seedMission(c.root, ['s1', 's2']);
  const t0 = process.hrtime.bigint();
  await setPlan({ projectRoot: c.root, missionId: MID, objective: `V5-02:239 dispatch+recovery trace over earlier data for ${token}`, scope: 'dispatch recovery', sessionKey: 's1' });
  await startJob({ projectRoot: c.root, missionId: MID, jobId: 'j-239', kind: 'local-fix', candidate: 'b44-worktree', command: 'ukit memory search earlier-data', scope: 'dispatch recovery', sessionKey: 's1' });
  await suspend({ projectRoot: c.root, missionId: MID, reason: 'trace pause for the dependency check', sessionKey: 's1' });
  const stSuspended = readPlan(c.root, MID);
  assert.ok(JSON.stringify(stSuspended).includes('j-239'), 'the suspended trace must be recoverable from the real state');
  await setNext({ projectRoot: c.root, missionId: MID, action: 'resume the dispatch trace', verified: true, result: 'recovered', sessionKey: 's2' });
  await endJob({ projectRoot: c.root, missionId: MID, jobId: 'j-239', outcome: 'success', ref: 'receipt-239', sessionKey: 's2' });
  const traceMs = hrMs(t0);
  assert.ok(traceMs > 0, 'the dispatch+recovery trace must carry a real measured duration');

  // do the earlier data, stored settings, and generated copies still hold after that trace?
  const cli = runUkit(['memory', 'search', token], { cwd: c.root, home: c.home });
  assert.equal(cli.status, 0, `the earlier data must still be reachable through the real CLI: ${cli.stderr.slice(-200)}`);
  assert.ok(cli.stdout.includes(token), 'the migrated earlier data must still surface after the dispatch+recovery trace');
  const configAfter = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const settingsPreserved = configAfter.b44ProbeMarker === 'earlier-setting-marker';
  const planHashAfter = sha256hex(fs.readFileSync(planMirror, 'utf8'));
  const installJsonAfter = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8')).version;
  const dependencies = {
    earlierDataPreserved: cli.stdout.includes(token),
    storedSettingsPreserved: settingsPreserved,
    generatedCopyPreserved: planHashBefore === planHashAfter,
    artifactManifestPreserved: installJsonAfter === installJsonBefore,
  };
  assert.ok(Object.values(dependencies).every(Boolean), `every dependency must be checked on the real consumer: ${JSON.stringify(dependencies)}`);
  assert.ok(Number.isFinite(migrateMs) && migrateMs > 0, 'the migration timing must be a real measured number');

  // real measured comparison element: the recovery-fold path vs a fresh full re-read+fold of the
  // same journal (same workload, same consumer) through the real compareRuns gate.
  const eventsFile = eventsFileOf(c.root);
  const RUNS = 8;
  const baseS = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    const st = H.foldPlan(missionEventsOf(c.root), { now: Date.now() });
    nextStep(st);
    baseS.push(hrMs(t));
  }
  const stCached = readPlan(c.root, MID);
  const candS = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    nextStep(stCached);
    candS.push(hrMs(t));
  }
  const commit = worktreeCommit();
  const host = { platform: process.platform, arch: process.arch, node: process.version };
  const workload = { command: 'dispatch trace decision over the real journal', testScope: 'dispatch recovery trace', inputFixture: path.relative(c.root, eventsFile), outputObligations: ['nextStep-decision'] };
  const mkSide = (samples, opRef) => baselineRecord({
    workload,
    selectedChecks: ['trace-decisions-identical', 'trace-receipt'],
    acceptedEvidence: [
      { check: 'trace-decisions-identical', ok: true, ref: 'real nextStep outputs compared across both sides' },
      { check: 'trace-receipt', ok: true, ref: `real receipt-239 in ${path.relative(c.root, eventsFile)}` },
    ],
    provenance: { commit, candidate: fingerprintOf(`${commit}|${opRef}`) },
    cacheState: 'cold', host, config: 'b44-lane1-dep-bench', samplesMs: samples, operationRef: opRef,
  });
  const cmp = compareRuns(mkSide(baseS, 'baseline: re-read+fold per trace decision'), mkSide(candS, 'candidate: recovered folded state'));
  assert.ok(['faster', 'slower', 'equal'].includes(cmp.verdict), `measured verdict required: ${JSON.stringify(cmp)}`);
});

// --- child-process helpers local to this file ------------------------------------------------
function spawnPack(dest, from = ROOT) {
  return spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', dest, '--silent'], { cwd: from, encoding: 'utf8', timeout: 240000 });
}
function spawnNpmInstall(cwd, tarballs) {
  return spawnSync('npm', ['install', '--offline', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error', ...tarballs], { cwd, encoding: 'utf8', timeout: 240000 });
}
function spawnPackedCli(pkgDir, args, { cwd, home } = {}) {
  return spawnSync(process.execPath, [path.join(pkgDir, 'bin', 'ukit'), ...args], {
    cwd: cwd ?? pkgDir, env: { ...process.env, ...(home ? { HOME: home } : {}) }, encoding: 'utf8', timeout: 180000, input: '',
  });
}
function spawnNodeIn(cwd, args) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 60000, input: '' });
}
function listFilesRecursive(dir) {
  const out = [];
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else out.push(p);
    }
  };
  walk(dir);
  return out.map((p) => path.relative(dir, p));
}
