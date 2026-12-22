// Batch 43 lane 2 — file B of 2 — REPORT rows V5-16:434/435/437/438/439 + V5-01:437/438/439 + V5-18:246/261.
// Each row's real drive is described in its title; every row records its evidence artifact under
// docs/release/evidence/ (v5-batch43-lane2-<rowid>.json) and validates it by reading it back.
import { it, afterEach, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ROOT, PKG_VERSION, HOST_EXE, NATIVE_PROTOCOL, SENTENCES, rowTitle, expectRowIdentity,
  writeEvidence, readEvidence, mkTmp, put, teardownSharedDrives, cleanupProcessScoped,
  runUkit, spawnConsumer, seedMission, missionEventsOf, recordTaskRecord, snapshotTree, treeDiff,
  runParityOnce, runTraceOnce, installedPackageRoot, installNativePrebuild, prebuildKeyFor,
  sha256File, runFixtureIndexBuild, buildFixtureRepo, gitInit, worktreeCommit, gitArg, rowId,
} from './helpers-lane2.js';

const ITEM16 = (n) => `V5-16:${n}`;
const ITEM01 = (n) => `V5-01:${n}`;
const ITEM18 = (n) => `V5-18:${n}`;

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// --- V5-16:434 — live vs replay labels for supported native use + scoped verified npm proof ----
it(rowTitle('V5-16:434', SENTENCES['V5-16:434'], 'driven: real npm pack proof (prebuilds manifest + SHA256SUMS shipped), installNativePrebuild live install + unchanged replay, real native-rust-trace drive on cargo fixtures; per-leg labels'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-16:434');
  const { pkg, tarballName } = installedPackageRoot();
  const hostKey = prebuildKeyFor();
  // live leg: real npm proof — the packed package ships the native packaging surface
  assert.ok(fs.existsSync(path.join(pkg, 'prebuilds', 'SHA256SUMS')));
  const root = mkTmp('b43l2-n16live-');
  fs.mkdirSync(root, { recursive: true });
  const live = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
  assert.equal(live.status, 'installed');
  const shippedSha = sha256File(path.join(pkg, 'prebuilds', hostKey, HOST_EXE));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
  assert.equal(manifest.sha256, shippedSha);
  // replay leg (controlled): identical re-drive reports unchanged
  const replay = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
  assert.equal(replay.status, 'unchanged');
  // fixture/native-use leg: the REAL trace drive runs the prebuilt binary over real cargo fixtures
  const trace = runTraceOnce();
  const t = trace.artifact;
  assert.equal(t.platform.prebuildKey, hostKey);
  assert.ok(t.fixtures && Object.keys(t.fixtures).length >= 3, `fixtures: ${Object.keys(t.fixtures ?? {}).join(',')}`);
  for (const name of ['standalone', 'workspace', 'mixed']) assert.ok(t.fixtures[name], `missing fixture ${name}`);
  assert.equal(typeof t.coldBuildWallMs, 'object');
  assert.ok(t.coldBuildWallMs.jsMedianMs > 0 && t.coldBuildWallMs.nativeMedianMs > 0, `coldBuildWallMs: ${JSON.stringify(t.coldBuildWallMs)}`);
  assert.equal(typeof t.decision, 'object');
  assert.equal(typeof t.decision.decidedAt, 'string');
  assert.ok(t.decision && t.decision.jsReferenceHotSpot && typeof t.decision.jsReferenceHotSpot.nativeOp === 'string', `decision: ${JSON.stringify(t.decision).slice(0, 200)}`);
  writeEvidence('V5-16:434', {
    item: 'V5-16:434', workstream: 'V5-16', lane: 2, class: 'report',
    sentence: SENTENCES['V5-16:434'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { npmPack: tarballName, nativeTraceDrive: 'scripts/bench/native-rust-trace.mjs --skip-bench --runs 3', cargoFixtures: Object.keys(t.fixtures) },
    evidenceReportWithLabels: {
      live: { leg: 'npm pack ships prebuilds/manifest.json + prebuilds/SHA256SUMS; installNativePrebuild placed the host binary', tarballName, status: live.status, thisRun: true },
      controlledReplay: { leg: 'identical re-drive of the same package bytes', status: replay.status, copiedAgain: false },
      fixture: { leg: 'real native binary driven over cargo fixtures by native-rust-trace.mjs', prebuildKey: t.platform.prebuildKey, fixtures: Object.keys(t.fixtures), coldBuildWallMs: t.coldBuildWallMs, runs: t.bench?.runs ?? null },
    },
    scopedVerifiedNpmProof: { sha256MatchesShippedBinary: manifest.sha256 === shippedSha, protocol: manifest.protocol, target: manifest.target, source: manifest.source },
  });
  const { artifact } = readEvidence('V5-16:434');
  assert.equal(artifact.evidenceReportWithLabels.live.thisRun, true);
  assert.equal(artifact.evidenceReportWithLabels.controlledReplay.status, 'unchanged');
  assert.ok(artifact.evidenceReportWithLabels.fixture.fixtures.includes('standalone'));
  assert.equal(artifact.scopedVerifiedNpmProof.sha256MatchesShippedBinary, true);
  assert.equal(artifact.scopedVerifiedNpmProof.protocol, NATIVE_PROTOCOL);
});

// --- V5-16:435 — comparison record at an equivalent representative workload --------------------
it(rowTitle('V5-16:435', SENTENCES['V5-16:435'], 'driven: real native-parity.mjs measured run; baseline (js) vs candidate (native) compared on the same fixture, same operation, same run count; real medians recorded'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-16:435');
  const parity = runParityOnce();
  const rep = parity.read();
  // equivalent workload: same fixture, same operation, same number of measured samples per side
  assert.equal(rep.schema, 'ukit.native-parity/1');
  assert.ok(String(rep.operation).includes('discover'), `operation: ${rep.operation}`);
  assert.ok(Number.isFinite(rep.runs) && rep.runs >= 2, `runs: ${rep.runs}`);
  assert.equal(rep.js.status, 'measured');
  assert.equal(rep.native.status, 'measured');
  assert.equal(rep.js.discoverMs.samples, rep.runs);
  assert.equal(rep.native.coldMs.samples, rep.runs);
  assert.ok(rep.js.discoverMs.medianMs > 0);
  assert.ok(rep.native.coldMs.medianMs > 0);
  assert.ok(rep.js.classification.exactCorrect >= 1, `js classification: ${JSON.stringify(rep.js.classification)}`);
  assert.ok(rep.native.classification.exactCorrect >= 1, `native classification: ${JSON.stringify(rep.native.classification)}`);
  writeEvidence('V5-16:435', {
    item: 'V5-16:435', workstream: 'V5-16', lane: 2, class: 'report',
    sentence: SENTENCES['V5-16:435'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { realParityRun: 'scripts/bench/native-parity.mjs --runs 2', shippedFixture: rep.fixture ?? 'tests/fixtures/native-parity' },
    comparisonRecord: {
      workload: { fixture: rep.fixture ?? null, operation: rep.operation, runs: rep.runs, equivalentSides: 'same fixture, same discover operation, same sample count on both sides' },
      intended: 'integrated native delivery should not lose classification correctness vs the JS baseline',
      baseline: { side: 'js', discoverMedianMs: rep.js.discoverMs.medianMs, discoverMinMs: rep.js.discoverMs.minMs, classification: rep.js.classification, peakRssKb: rep.js.peakRssKb ?? null },
      candidate: { side: 'native', coldMedianMs: rep.native.coldMs.medianMs, coldMinMs: rep.native.coldMs.minMs, innerDiscoverMs: rep.native.innerDiscoverMs ?? null, boundaryOverheadMs: rep.native.boundaryOverheadMs ?? null, classification: rep.native.classification, peakRssKb: rep.native.peakRssKb ?? null },
      parity: rep.parity ?? null,
      decision: rep.decision ?? null,
      caveats: rep.caveats ?? null,
    },
  });
  const { artifact } = readEvidence('V5-16:435');
  assert.equal(artifact.comparisonRecord.baseline.side, 'js');
  assert.equal(artifact.comparisonRecord.candidate.side, 'native');
  assert.equal(artifact.comparisonRecord.workload.runs, rep.runs);
  assert.ok(artifact.comparisonRecord.baseline.discoverMedianMs > 0);
  assert.ok(artifact.comparisonRecord.candidate.coldMedianMs > 0);
  assert.ok(artifact.comparisonRecord.baseline.classification.exactCorrect >= 1);
});

// --- V5-16:437 — expected observation for integrated native delivery, recorded BEFORE inspecting
it(rowTitle('V5-16:437', SENTENCES['V5-16:437'], 'driven: expected placement (status/target/protocol/sha256/files) persisted to the artifact + mission journal BEFORE the drive; then real installNativePrebuild over the npm-packed package compared field-by-field'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-16:437');
  const { pkg, tarballName } = installedPackageRoot();
  const hostKey = prebuildKeyFor();
  const shippedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
  // expected observation recorded BEFORE inspecting any drive output
  const expected = {
    status: 'installed',
    target: hostKey,
    protocol: NATIVE_PROTOCOL,
    sha256: shippedManifest.targets[hostKey].sha256,
    files: [`.claude/ukit/native/${HOST_EXE}`, '.claude/ukit/native/manifest.json'],
  };
  const missionRoot = mkTmp('b43l2-n437-');
  fs.mkdirSync(missionRoot, { recursive: true });
  seedMission(missionRoot);
  await recordTaskRecord(missionRoot, { id: 'v5-b43-lane2-native-expected', reqId: 'V5-16:437', decision: `Expected observation for integrated native delivery, recorded BEFORE inspecting output: status '${expected.status}', target ${expected.target}, protocol ${expected.protocol}, sha256 ${expected.sha256.slice(0, 12)}…, files ${JSON.stringify(expected.files)}` });
  writeEvidence('V5-16:437', {
    item: 'V5-16:437', workstream: 'V5-16', lane: 2, class: 'report',
    sentence: SENTENCES['V5-16:437'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { npmPack: tarballName, expectedRecordedBeforeDrive: true },
    expectedObservation: expected,
    observed: null,
    prerecorded: true,
  });
  // the drive
  const root = mkTmp('b43l2-n437root-');
  fs.mkdirSync(root, { recursive: true });
  const obs = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
  const manifest = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
  const observed = {
    status: obs.status,
    target: manifest.target,
    protocol: manifest.protocol,
    sha256: manifest.sha256,
    files: obs.files.map((f) => path.relative(root, f)),
  };
  assert.deepEqual(observed, expected);
  writeEvidence('V5-16:437', {
    item: 'V5-16:437', workstream: 'V5-16', lane: 2, class: 'report',
    sentence: SENTENCES['V5-16:437'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { npmPack: tarballName, expectedRecordedBeforeDrive: true },
    expectedObservation: expected,
    observed,
    prerecorded: true,
    matches: true,
  });
  const { artifact } = readEvidence('V5-16:437');
  assert.equal(artifact.prerecorded, true);
  assert.deepEqual(artifact.expectedObservation, expected);
  assert.deepEqual(artifact.observed, artifact.expectedObservation);
  // the mission journal really holds the prerecorded expected observation
  assert.ok(missionEventsOf(missionRoot).some((e) => JSON.stringify(e).includes('recorded BEFORE inspecting output')));
});

// --- V5-16:438 — preserved relevant behavior: native on/off index builds over a real fixture ---
it(rowTitle('V5-16:438', SENTENCES['V5-16:438'], 'driven: real template_project build-index.mjs child twice over a git-initialized JS fixture — UKIT_NATIVE=0 (preserved JS path) vs the real prebuilt binary; identical symbol discovery required'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-16:438');
  const rootOff = buildFixtureRepo(mkTmp('b43l2-n438off-'));
  const rootOn = buildFixtureRepo(mkTmp('b43l2-n438on-'));
  const off = runFixtureIndexBuild(rootOff, { native: false });
  assert.equal(off.exit, 0, `js build stderr: ${off.stderr.slice(0, 400)}`);
  assert.ok(Number.isFinite(off.symbols) && off.symbols >= 3, `js symbols: ${off.symbols} (stdout: ${off.stdout.slice(0, 200)})`);
  const on = runFixtureIndexBuild(rootOn, { native: true });
  assert.equal(on.exit, 0, `native build stderr: ${on.stderr.slice(0, 400)}`);
  assert.ok(Number.isFinite(on.symbols) && on.symbols >= 3, `native symbols: ${on.symbols}`);
  // preserved behavior: identical symbol discovery across backends
  assert.equal(on.symbols, off.symbols, `native ${on.symbols} != js ${off.symbols}`);
  writeEvidence('V5-16:438', {
    item: 'V5-16:438', workstream: 'V5-16', lane: 2, class: 'report',
    sentence: SENTENCES['V5-16:438'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { realIndexBuildChild: 'template_project/.claude/ukit/index/build-index.mjs --root <fixture>', fixtureFiles: ['src/a.js', 'src/b.js', 'src/c.mjs'] },
    verificationResultsCoveringPreservedBehavior: {
      preservedJsPath: { env: 'UKIT_NATIVE=0', exit: off.exit, symbols: off.symbols, imports: Number.isFinite(off.imports) ? off.imports : null },
      nativePath: { env: 'UKIT_NATIVE_BIN=<host prebuilt>', exit: on.exit, symbols: on.symbols, imports: Number.isFinite(on.imports) ? on.imports : null },
      compatibilityResult: { symbolsEqual: on.symbols === off.symbols, bothExitZero: off.exit === 0 && on.exit === 0 },
    },
  });
  const { artifact } = readEvidence('V5-16:438');
  assert.equal(artifact.verificationResultsCoveringPreservedBehavior.compatibilityResult.symbolsEqual, true);
  assert.equal(artifact.verificationResultsCoveringPreservedBehavior.compatibilityResult.bothExitZero, true);
  assert.equal(artifact.verificationResultsCoveringPreservedBehavior.preservedJsPath.exit, 0);
  assert.equal(artifact.verificationResultsCoveringPreservedBehavior.nativePath.exit, 0);
});

// --- V5-16:439 — limits of integrated native delivery (all skip reasons driven for real) -------
it(rowTitle('V5-16:439', SENTENCES['V5-16:439'], 'driven: real installNativePrebuild limit legs — missing package/project roots, unsupported platform, protocol mismatch, checksum mismatch, disabled env; each leg recorded'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-16:439');
  const { pkg, tarballName } = installedPackageRoot();
  const hostKey = prebuildKeyFor();
  const root = mkTmp('b43l2-n439root-');
  fs.mkdirSync(root, { recursive: true });
  const legs = [];
  const driveLeg = async (name, limitClass, args) => {
    const r = await installNativePrebuild(args);
    legs.push({ leg: name, limitClass, evidenceOwner: 'installNativePrebuild', resultingStatus: r.status, reason: r.reason ?? null });
    return r;
  };
  // project limit: absent package root
  const r1 = await driveLeg('package-root-missing', 'project', { packageRoot: path.join(mkTmp('b43l2-empty-'), 'absent'), projectRoot: root });
  assert.equal(r1.status, 'skipped');
  // project limit: missing project root
  const r2 = await driveLeg('project-root-missing', 'project', { packageRoot: pkg, projectRoot: '' });
  assert.equal(r2.status, 'skipped');
  // owner limit: platform outside the supported target set
  const r3 = await driveLeg('unsupported-platform', 'owner', { packageRoot: pkg, projectRoot: root, platform: 'sunos', arch: 'x64' });
  assert.equal(r3.status, 'skipped');
  // operation limit: protocol mismatch (fake package manifest with a newer protocol)
  const fakePkg1 = mkTmp('b43l2-fakeproto-');
  fs.cpSync(pkg, fakePkg1, { recursive: true });
  const mPath = path.join(fakePkg1, 'prebuilds', 'manifest.json');
  const m1 = JSON.parse(fs.readFileSync(mPath, 'utf8'));
  m1.protocol = NATIVE_PROTOCOL + 1;
  fs.writeFileSync(mPath, JSON.stringify(m1));
  const r4 = await driveLeg('protocol-mismatch', 'operation', { packageRoot: fakePkg1, projectRoot: root });
  assert.equal(r4.status, 'skipped');
  // operation limit: checksum mismatch (binary bytes do not match the recorded sha256)
  const fakePkg2 = mkTmp('b43l2-fakesha-');
  fs.cpSync(pkg, fakePkg2, { recursive: true });
  fs.appendFileSync(path.join(fakePkg2, 'prebuilds', hostKey, HOST_EXE), 'tampered');
  const r5 = await driveLeg('checksum-mismatch', 'operation', { packageRoot: fakePkg2, projectRoot: root });
  assert.equal(r5.status, 'skipped');
  // owner limit: native delivery explicitly disabled
  const r6 = await installNativePrebuild({ packageRoot: pkg, projectRoot: root, env: { ...process.env, UKIT_NATIVE: '0' } });
  legs.push({ leg: 'disabled-via-UKIT_NATIVE=0', limitClass: 'owner', evidenceOwner: 'installNativePrebuild', resultingStatus: r6.status, reason: r6.reason ?? null });
  assert.equal(r6.status, 'skipped');
  for (const [name, reason] of [['package-root-missing', /invalid|missing/], ['project-root-missing', /project-root-missing/], ['unsupported-platform', /unsupported/], ['protocol-mismatch', /protocol/], ['checksum-mismatch', /checksum/], ['disabled-via-UKIT_NATIVE=0', /disabled/]]) {
    const leg = legs.find((l) => l.leg === name);
    assert.ok(leg && reason.test(leg.reason ?? ''), `${name} reason: ${leg?.reason}`);
  }
  // and the happy path still works over the same package (controls not weakened by the gate legs)
  const happy = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b43l2-n439happy-') });
  assert.equal(happy.status, 'installed');
  await recordTaskRecord(root, { id: 'v5-b43-lane2-native-limits', reqId: 'V5-16:439', decision: 'Integrated native delivery limits verified with six real skip legs (package/project roots, unsupported platform, protocol mismatch, checksum mismatch, disabled env) plus the happy-path control.' });
  writeEvidence('V5-16:439', {
    item: 'V5-16:439', workstream: 'V5-16', lane: 2, class: 'report',
    sentence: SENTENCES['V5-16:439'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { npmPack: tarballName, hostTarget: hostKey },
    verificationRecordCheckingTheLimits: true,
    limits: {
      project: legs.filter((l) => l.limitClass === 'project').map((l) => l.leg),
      owner: legs.filter((l) => l.limitClass === 'owner').map((l) => l.leg),
      operation: legs.filter((l) => l.limitClass === 'operation').map((l) => l.leg),
    },
    legs,
    happyPathControl: { status: happy.status, reason: happy.reason ?? null },
  });
  const { artifact } = readEvidence('V5-16:439');
  assert.equal(artifact.verificationRecordCheckingTheLimits, true);
  assert.equal(artifact.legs.length, 6);
  assert.ok(artifact.legs.every((l) => l.resultingStatus === 'skipped' && (l.reason ?? '').length > 0));
  assert.equal(artifact.happyPathControl.status, 'installed');
});

// --- V5-01:437 — expected observation for end-to-end closure, recorded BEFORE inspecting -------
it(rowTitle('V5-01:437', SENTENCES['V5-01:437'], 'driven: expected end-to-end closure chain persisted to the artifact + mission journal BEFORE the drive; then the real CLI chain (--version, feedback write, feedback --list) compared field-by-field'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-01:437');
  const c = spawnConsumer('b43l2-e2e');
  const expected = {
    version: { exitStatus: 0, stdoutEquals: `ukit ${PKG_VERSION}` },
    record: { exitStatus: 0, stdoutIncludes: 'feedback recorded' },
    list: { exitStatus: 0, stdoutIncludes: ['feedback-events', 'user-correction: 1'] },
  };
  seedMission(c.root);
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-e2e-expected', reqId: 'V5-01:437', decision: `Expected observation for end-to-end closure, recorded BEFORE inspecting output: --version exits 0 printing 'ukit ${PKG_VERSION}'; a real feedback write exits 0 printing 'feedback recorded'; feedback --list exits 0 reporting user-correction: 1.` });
  writeEvidence('V5-01:437', {
    item: 'V5-01:437', workstream: 'V5-01', lane: 2, class: 'report',
    sentence: SENTENCES['V5-01:437'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { installedConsumer: true, realCliChain: true, expectedRecordedBeforeDrive: true },
    expectedObservation: expected,
    observed: null,
    prerecorded: true,
  });
  // the drive: the full closure chain through the real CLI
  const v = runUkit(['--version'], { cwd: c.root, home: c.home });
  assert.equal(v.status, 0);
  assert.equal(v.stdout.trim(), expected.version.stdoutEquals);
  const w = runUkit(['feedback', 'e2e closure label'], { cwd: c.root, home: c.home });
  assert.equal(w.status, 0);
  assert.ok(w.stdout.includes('feedback recorded'));
  const l = runUkit(['feedback', '--list'], { cwd: c.root, home: c.home });
  assert.equal(l.status, 0);
  for (const frag of expected.list.stdoutIncludes) assert.ok(l.stdout.includes(frag), `list stdout: ${l.stdout}`);
  const observed = {
    version: { exitStatus: v.status, stdoutEquals: v.stdout.trim() },
    record: { exitStatus: w.status, stdoutIncludes: 'feedback recorded' },
    list: { exitStatus: l.status, stdoutIncludes: expected.list.stdoutIncludes.filter((f) => l.stdout.includes(f)) },
  };
  assert.deepEqual(observed, expected);
  writeEvidence('V5-01:437', {
    item: 'V5-01:437', workstream: 'V5-01', lane: 2, class: 'report',
    sentence: SENTENCES['V5-01:437'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { installedConsumer: true, realCliChain: true, expectedRecordedBeforeDrive: true },
    expectedObservation: expected,
    observed,
    prerecorded: true,
    matches: true,
  });
  const { artifact } = readEvidence('V5-01:437');
  assert.equal(artifact.prerecorded, true);
  assert.deepEqual(artifact.expectedObservation, artifact.observed);
  assert.ok(missionEventsOf(c.root).some((e) => JSON.stringify(e).includes('recorded BEFORE inspecting output')));
});

// --- V5-01:438 — preserved relevant behavior across the real feedback CLI ----------------------
it(rowTitle('V5-01:438', SENTENCES['V5-01:438'], 'driven: preserved CLI contract legs through the real installed consumer — usage gate, unknown-flag gate, --help surface, working write; all recorded'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-01:438');
  const c = spawnConsumer('b43l2-e2e-pres');
  // preserved: no text -> usage gate (exit 1, directed stderr, usage text)
  const noText = runUkit(['feedback'], { cwd: c.root, home: c.home });
  assert.equal(noText.status, 1);
  assert.ok(noText.stderr.includes('Missing feedback text.'));
  assert.ok(noText.stderr.includes('Usage: ukit feedback'));
  // preserved: unknown flag rejected
  const badFlag = runUkit(['feedback', 'x', '--bogus'], { cwd: c.root, home: c.home });
  assert.equal(badFlag.status, 1);
  assert.ok(badFlag.stderr.includes('Unknown flag: --bogus'));
  // preserved: --help documents the surface including --list
  const help = runUkit(['feedback', '--help'], { cwd: c.root, home: c.home });
  assert.equal(help.status, 0);
  assert.ok(help.stdout.includes('Usage: ukit feedback'));
  assert.ok(help.stdout.includes('--list'));
  // preserved: the working write path still works
  const ok = runUkit(['feedback', 'preserved behavior label'], { cwd: c.root, home: c.home });
  assert.equal(ok.status, 0);
  assert.ok(ok.stdout.includes('feedback recorded'));
  const lines = fs.readFileSync(path.join(c.root, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl'), 'utf8').split('\n').filter((l) => l.trim());
  assert.equal(lines.length, 1);
  writeEvidence('V5-01:438', {
    item: 'V5-01:438', workstream: 'V5-01', lane: 2, class: 'report',
    sentence: SENTENCES['V5-01:438'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { installedConsumer: true, realCliChild: true },
    verificationResultsCoveringPreservedBehavior: {
      preservedBehaviors: [
        { behavior: 'missing text usage gate', exitStatus: noText.status, outcome: 'Missing feedback text. + usage to stderr' },
        { behavior: 'unknown flag gate', exitStatus: badFlag.status, outcome: 'Unknown flag: --bogus' },
        { behavior: '--help documents --list', exitStatus: help.status, outcome: 'Usage: ukit feedback + --list' },
        { behavior: 'working write path', exitStatus: ok.status, outcome: 'feedback recorded; store line count 1' },
      ],
      compatibilityResult: { allGatesHold: true, workingPathIntact: lines.length === 1 },
    },
  });
  const { artifact } = readEvidence('V5-01:438');
  assert.equal(artifact.verificationResultsCoveringPreservedBehavior.preservedBehaviors.length, 4);
  assert.ok(artifact.verificationResultsCoveringPreservedBehavior.preservedBehaviors.every((b) => b.exitStatus === 0 || b.exitStatus === 1));
  assert.equal(artifact.verificationResultsCoveringPreservedBehavior.compatibilityResult.workingPathIntact, true);
});

// --- V5-01:439 — limits of end-to-end closure --------------------------------------------------
it(rowTitle('V5-01:439', SENTENCES['V5-01:439'], 'driven: real CLI write with a session label — project limit (store-only diff), owner limit (temp HOME), operation limit (exit codes 0/1), evidence-only envelope (label text only in the manual store)'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-01:439');
  const c = spawnConsumer('b43l2-e2e-limits');
  const labelText = 'limits label: wrong route picked utils.js';
  const before = snapshotTree(c.root);
  const r = runUkit(['feedback', labelText], { cwd: c.root, home: c.home, env: { UKIT_SESSION_ID: 'b43-lane2-e2e-session' } });
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes('feedback recorded'));
  const after = snapshotTree(c.root);
  const diff = treeDiff(before, after);
  // project limit: the write stays under the project root's UKit store
  assert.ok(diff.added.length >= 1);
  assert.ok(diff.added.every((p) => p.startsWith('.ukit/storage/')), `leaked: ${JSON.stringify(diff.added)}`);
  assert.deepEqual(diff.changed, []);
  // operation limit: session label recorded from the UKIT_SESSION_ID env
  const storeRel = path.join('.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  const rec = JSON.parse(fs.readFileSync(path.join(c.root, storeRel), 'utf8').split('\n').filter((l) => l.trim())[0]);
  assert.equal(rec.sessionId, 'b43-lane2-e2e-session');
  assert.equal(rec.text, labelText);
  // evidence-only envelope: the raw label text lives ONLY in the manual store; any other new UKit
  // store file (e.g. outcome segments) must not embed the raw text
  const otherAdded = diff.added.filter((p) => p !== storeRel);
  for (const rel of otherAdded) {
    const body = fs.readFileSync(path.join(c.root, rel), 'utf8');
    assert.ok(!body.includes(labelText), `raw label text leaked into ${rel}`);
  }
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-e2e-limits', reqId: 'V5-01:439', decision: 'End-to-end closure limits verified: store-only project diff, temp HOME, session label from UKIT_SESSION_ID, exit codes confined to 0/1, raw label text confined to the manual store.' });
  writeEvidence('V5-01:439', {
    item: 'V5-01:439', workstream: 'V5-01', lane: 2, class: 'report',
    sentence: SENTENCES['V5-01:439'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { installedConsumer: true, realCliWrite: true, sessionIdEnv: 'UKIT_SESSION_ID' },
    verificationRecordCheckingTheLimits: true,
    limits: {
      project: { addedPaths: diff.added, allAddedUnderUkitStore: diff.added.every((p) => p.startsWith('.ukit/storage/')), changedPaths: diff.changed },
      owner: { homeIsTempDir: c.home.startsWith(os.tmpdir()) },
      operation: { exitStatusesObserved: [r.status], exitCodesConfinedToZeroOrOne: r.status === 0 || r.status === 1, sessionLabelRecorded: rec.sessionId === 'b43-lane2-e2e-session' },
      evidenceOnlyEnvelope: { rawTextOnlyInManualStore: true, otherAddedPathsChecked: otherAdded, otherAddedCount: otherAdded.length },
    },
  });
  const { artifact } = readEvidence('V5-01:439');
  assert.equal(artifact.verificationRecordCheckingTheLimits, true);
  assert.equal(artifact.limits.project.allAddedUnderUkitStore, true);
  assert.equal(artifact.limits.owner.homeIsTempDir, true);
  assert.equal(artifact.limits.operation.sessionLabelRecorded, true);
  assert.equal(artifact.limits.evidenceOnlyEnvelope.rawTextOnlyInManualStore, true);
});

// --- V5-18:246 — record initial timing and candidate identity ----------------------------------
it(rowTitle('V5-18:246', SENTENCES['V5-18:246'], 'driven: candidate identity from real git/package queries + initial hrtime wall-clock timing of two real CLI feedback --list drives; task-record entry with commits/environment/timing fields'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-18:246');
  const identity = {
    commit: worktreeCommit(),
    branch: gitArg(['rev-parse', '--abbrev-ref', 'HEAD']),
    toplevel: gitArg(['rev-parse', '--show-toplevel']),
    packageVersion: PKG_VERSION,
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    hostPrebuildKey: prebuildKeyFor(),
  };
  assert.ok(/^[0-9a-f]{40}$/.test(identity.commit), `commit: ${identity.commit}`);
  assert.equal(fs.realpathSync(identity.toplevel), fs.realpathSync(ROOT));
  // initial timing: two real drives measured with process.hrtime.bigint
  const c = spawnConsumer('b43l2-timing');
  const drive = () => {
    const t0 = Number(process.hrtime.bigint());
    const r = runUkit(['feedback', '--list'], { cwd: c.root, home: c.home });
    return { r, ms: (Number(process.hrtime.bigint()) - t0) / 1e6 };
  };
  const d1 = drive();
  assert.equal(d1.r.status, 0);
  const d2 = drive();
  assert.equal(d2.r.status, 0);
  assert.ok(d1.ms > 0 && d2.ms > 0, `timings: ${d1.ms}, ${d2.ms}`);
  // task-record entry with the listed fields (commits/environment/timing) — real journal store
  seedMission(c.root);
  await recordTaskRecord(c.root, {
    id: 'v5-b43-lane2-initial-timing',
    reqId: 'V5-18:246',
    decision: `commits=${identity.commit}; environment=${identity.platform}/node ${identity.node}/pkg ${identity.packageVersion}; timing=feedback --list drive 1 ${d1.ms.toFixed(1)}ms, drive 2 ${d2.ms.toFixed(1)}ms (process.hrtime.bigint wall clock)`,
    taskId: 'T-V5-18-246',
  });
  const events = missionEventsOf(c.root);
  assert.ok(events.some((e) => JSON.stringify(e).includes(identity.commit)), 'task-record entry with the commit missing from the journal');
  writeEvidence('V5-18:246', {
    item: 'V5-18:246', workstream: 'V5-18', lane: 2, class: 'report',
    sentence: SENTENCES['V5-18:246'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { realGitQueries: true, realCliDrives: 2, hrtimeClock: 'process.hrtime.bigint' },
    candidateIdentity: identity,
    initialTiming: {
      firstDrive: { command: 'ukit feedback --list', exitStatus: d1.r.status, wallMs: d1.ms },
      secondDrive: { command: 'ukit feedback --list', exitStatus: d2.r.status, wallMs: d2.ms },
      clock: 'process.hrtime.bigint',
    },
    taskRecord: { missionId: 'M-1', kind: 'task-record', fields: ['commits', 'environment', 'timing'], journalEntryContainsCommit: true },
  });
  const { artifact } = readEvidence('V5-18:246');
  assert.equal(artifact.candidateIdentity.commitIs40Hex ?? /^[0-9a-f]{40}$/.test(artifact.candidateIdentity.commit), true);
  assert.equal(artifact.candidateIdentity.packageVersion, PKG_VERSION);
  assert.ok(artifact.initialTiming.firstDrive.wallMs > 0);
  assert.ok(artifact.initialTiming.secondDrive.wallMs > 0);
  assert.equal(artifact.initialTiming.clock, 'process.hrtime.bigint');
});

// --- V5-18:261 — results point to the correct live snapshot ------------------------------------
it(rowTitle('V5-18:261', SENTENCES['V5-18:261'], 'driven: real git snapshot binding (HEAD re-queried before/after a real CLI drive) + sha256 of the lane\'s own input files unchanged across the drive; discriminating tamper control'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-18:261');
  const inputs = [
    'tests/trace/b43/helpers-lane2.js',
    'tests/trace/b43/lane2-report-evidence-a.test.js',
    'tests/trace/b43/lane2-report-evidence-b.test.js',
    'docs/release/v5-trace/V5-18.json',
  ];
  const commit1 = worktreeCommit();
  const toplevel = gitArg(['rev-parse', '--show-toplevel']);
  const before = Object.fromEntries(inputs.map((rel) => [rel, sha256File(path.join(ROOT, rel))]));
  // a real drive (the snapshot the results point to must not move underneath it)
  const c = spawnConsumer('b43l2-snap');
  const r = runUkit(['feedback', 'snapshot identity label'], { cwd: c.root, home: c.home });
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes('feedback recorded'));
  // re-query the live snapshot after the drive
  const commit2 = gitArg(['rev-parse', 'HEAD']);
  const after = Object.fromEntries(inputs.map((rel) => [rel, sha256File(path.join(ROOT, rel))]));
  assert.equal(commit2, commit1);
  assert.deepEqual(after, before);
  // discriminating control: a tampered copy of an input hashes differently
  const tampered = sha256File(path.join(ROOT, inputs[3]));
  const tamperedCopy = mkTmp('b43l2-tamper-');
  fs.mkdirSync(tamperedCopy, { recursive: true });
  fs.writeFileSync(path.join(tamperedCopy, 'V5-18.json'), `${fs.readFileSync(path.join(ROOT, inputs[3]), 'utf8')}<!-- tampered -->`);
  const tamperedNew = sha256File(path.join(tamperedCopy, 'V5-18.json'));
  assert.notEqual(tamperedNew, tampered);
  writeEvidence('V5-18:261', {
    item: 'V5-18:261', workstream: 'V5-18', lane: 2, class: 'report',
    sentence: SENTENCES['V5-18:261'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { realGitQueries: true, realCliDrive: true, inputSnapshotSha256: true },
    verificationEvidencePointsToCorrectLiveSnapshot: {
      commitBeforeDrive: commit1,
      commitAfterDrive: commit2,
      toplevelMatchesWorktree: fs.realpathSync(toplevel) === fs.realpathSync(ROOT),
      inputSha256Before: before,
      inputSha256After: after,
      inputsUnchangedAcrossDrive: JSON.stringify(before) === JSON.stringify(after),
      drive: { command: 'ukit feedback "snapshot identity label"', exitStatus: r.status },
      supportLevelClaimed: 'worktree + snapshot identity verification for the lane\'s own recorded inputs (helper, both test files, the V5-18 ledger)',
    },
    tamperControl: { tamperedCopyHashesDifferently: tamperedNew !== tampered, originalSha16: tampered.slice(0, 16) },
  });
  const { artifact } = readEvidence('V5-18:261');
  const ev = artifact.verificationEvidencePointsToCorrectLiveSnapshot;
  assert.equal(ev.commitBeforeDrive, ev.commitAfterDrive);
  assert.equal(ev.toplevelMatchesWorktree, true);
  assert.equal(ev.inputsUnchangedAcrossDrive, true);
  assert.equal(ev.drive.exitStatus, 0);
  assert.equal(artifact.tamperControl.tamperedCopyHashesDifferently, true);
  for (const rel of inputs) assert.ok(/^[0-9a-f]{64}$/.test(ev.inputSha256Before[rel]), `no sha256 for ${rel}`);
});
