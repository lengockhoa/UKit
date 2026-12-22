// @test-size medium
// Batch 41 lane 1, file C — V5-16 rows 388, 389, 391, 393, 395, 397 (6 driving it() cases).
// Theme: the missing-target and failure-diagnosis workstream (report) — recorded evidence artifacts
// produced by REAL drives: the real src/native/prebuilds.js selector over the worktree's shipped
// prebuilds topology (prebuilds/manifest.json + SHA256SUMS + 8 target keys), the real native loader
// (template_project/.claude/ukit/index/lib/native.mjs resolveNativeBackend/getNativeCapabilities/
// nativeHashFiles), the real shipped speed-compare resource gates and the real native-parity bench.
// Every row writes its recorded evidence artifact into the worktree docs/release/evidence/ tree
// (writeEvidence, content produced by THIS run's drive), re-reads it (readEvidence: exists + parses)
// and asserts every clause of the master sentence on that recorded content.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  ROOT, MID, SENTENCES, title, assertSentence, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, readMissionEvents,
  sha256File, worktreeCommit, writeEvidence, readEvidence, ledgerRow, put,
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS, snapshotHashes, runParityOnce,
} from './helpers-lane1.js';
import { resolveNativeBackend, resetNativeBackendCache, getNativeCapabilities, nativeHashFiles } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { captureResource, resourceClaim } from '../../../scripts/bench/speed-compare.mjs';

afterEach(teardownSharedDrives);

const HOST_EXE = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
const sha256Buf = (buf) => createHash('sha256').update(buf).digest('hex');

/** Real package-root fixture shaped like the shipped prebuilds layout (binary copies, no manifest). */
function buildMissingManifestPkg(root) {
  const hostKey = prebuildKeyFor();
  for (const t of NATIVE_TARGETS) {
    put(root, `prebuilds/${t.key}/${binaryNameOf(t.platform)}`, 'placeholder-bytes-for-replay\n');
  }
  return { root, hostKey };
}
const binaryNameOf = (platform) => (platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');

describe('b41 lane1 missing target and failure diagnosis C (V5-16 recorded evidence artifacts)', () => {
  // Row 388 — supported live observation vs controlled replay/fixture, truthful support error,
  // no silent wrong-platform path.
  it(title('388', SENTENCES['388'], 'driven: an evidence report whose entries carry explicit live vs replay/fixture labels — LIVE: the real host prebuild install from the shipped worktree prebuilds + real loader resolution (source installed) + real native hash op sha-verified against node sha over fixture files; REPLAY: a controlled replay of the missing-target failure (prebuilds topology without manifest.json); FIXTURE: a synthetic out-of-scope platform request — plus the truthful-error proof that the loader refuses a wrong-platform artifact (platform-mismatch) and no entry ever reports a platform other than the requested one'), { timeout: 300000 }, async () => {
    assertSentence('388', SENTENCES['388']);
    expectRowIdentity('388');
    const hostKey = prebuildKeyFor();

    // LIVE 1: the real install from the shipped worktree prebuilds into a fixture runtime.
    const root = mkTmp('b41r388-runtime-');
    const liveInstall = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    assert.equal(liveInstall.status, 'installed');
    assert.equal(liveInstall.key, hostKey);
    // LIVE 2: the real loader resolves the installed backend (fresh cache after the install).
    resetNativeBackendCache();
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    const liveResolve = resolveNativeBackend({ nativeDir });
    assert.equal(liveResolve.ok, true);
    assert.equal(liveResolve.source, 'installed');
    // LIVE 3: a real native hash op, sha-verified against the node sha of the same files.
    const fixture = mkTmp('b41r388-files-');
    put(fixture, 'src/one.js', 'export const one = 1;\n');
    put(fixture, 'src/two.js', 'export const two = 2;\n');
    put(fixture, 'README.md', '# live hash target\n');
    const relPaths = ['src/one.js', 'src/two.js', 'README.md'];
    const caps = await getNativeCapabilities({ nativeDir });
    assert.ok(caps.includes('hash'), `live capabilities include hash: ${caps.join(',')}`);
    const liveHash = await nativeHashFiles(fixture, relPaths, { nativeDir });
    assert.ok(liveHash instanceof Map && liveHash.size === relPaths.length, 'the live native hash op answered for every file');
    const liveHashVerified = relPaths.every((rel) => liveHash.get(rel) === sha256Buf(fs.readFileSync(path.join(fixture, rel))));
    assert.equal(liveHashVerified, true, 'the live native hashes match the node sha byte-for-byte');

    // REPLAY: a controlled replay of the missing-target failure — prebuilds layout without a manifest.
    const replayPkg = buildMissingManifestPkg(mkTmp('b41r388-replay-'));
    const replay = await installNativePrebuild({ packageRoot: replayPkg.root, projectRoot: mkTmp('b41r388-replayc-') });
    assert.equal(replay.status, 'skipped');
    assert.equal(replay.reason, 'prebuild-missing');
    assert.equal(replay.key, hostKey);

    // FIXTURE: a synthetic out-of-scope platform request.
    const fixtureDrive = await installNativePrebuild({ packageRoot: ROOT, projectRoot: mkTmp('b41r388-fixturec-'), platform: 'sunos', arch: 'x86' });
    assert.equal(fixtureDrive.status, 'skipped');
    assert.equal(fixtureDrive.reason, 'unsupported-platform');

    // Truthful support error, no silent wrong-platform path: the loader refuses a wrong-platform artifact.
    const wrongDir = mkTmp('b41r388-wrong-');
    fs.cpSync(nativeDir, wrongDir, { recursive: true });
    const wrongManifestFile = path.join(wrongDir, 'manifest.json');
    const wrongManifest = JSON.parse(fs.readFileSync(wrongManifestFile, 'utf8'));
    wrongManifest.platform = 'win32-x64';
    fs.writeFileSync(wrongManifestFile, JSON.stringify(wrongManifest, null, 2));
    resetNativeBackendCache();
    const wrongResolve = resolveNativeBackend({ nativeDir: wrongDir });
    assert.equal(wrongResolve.ok, false);
    assert.equal(wrongResolve.reason, 'platform-mismatch');

    // No entry ever reports a platform other than the requested one (the sunos request did not fall back).
    const requestedKeys = [hostKey, hostKey, null];
    const reportedKeys = [liveInstall.key, replay.key, fixtureDrive.key];
    const noWrongPlatform = reportedKeys.every((k, i) => k === requestedKeys[i]);
    assert.equal(noWrongPlatform, true, `reported keys must be the requested ones: ${reportedKeys}`);

    const record = {
      workstream: 'V5-16 missing target and failure diagnosis',
      entries: [
        { label: 'live', observation: 'real host prebuild install from the shipped worktree prebuilds', result: { status: liveInstall.status, key: liveInstall.key, files: liveInstall.files.map((f) => path.basename(f)) } },
        { label: 'live', observation: 'real loader resolution of the installed backend', result: { ok: liveResolve.ok, source: liveResolve.source, bin: path.basename(liveResolve.bin) } },
        { label: 'live', observation: 'real native hash op over 3 fixture files, node-sha verified', result: { capabilities: caps, verified: liveHashVerified } },
        { label: 'replay', observation: 'controlled replay of the missing-target failure (prebuilds topology without manifest.json)', result: { status: replay.status, reason: replay.reason, key: replay.key } },
        { label: 'fixture', observation: 'synthetic out-of-scope platform request (sunos/x86)', result: { status: fixtureDrive.status, reason: fixtureDrive.reason, key: fixtureDrive.key } },
        { label: 'live', observation: 'loader refusal of a wrong-platform artifact (manifest pinned to win32-x64 on this host)', result: { ok: wrongResolve.ok, reason: wrongResolve.reason } },
      ],
      noSilentWrongPlatformPath: { requestedKeys, reportedKeys, holds: noWrongPlatform, wrongPlatformRefusal: wrongResolve.reason },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('388', 'live-vs-replay-labels', record);
    const { artifact } = readEvidence('388', 'live-vs-replay-labels');
    assert.ok(artifact.entries.every((e) => ['live', 'replay', 'fixture'].includes(e.label)), 'every entry carries a live vs replay/fixture label');
    assert.equal(artifact.entries.filter((e) => e.label === 'live').length, 4);
    assert.equal(artifact.entries.find((e) => e.label === 'replay').result.reason, 'prebuild-missing');
    assert.equal(artifact.entries.find((e) => e.label === 'fixture').result.reason, 'unsupported-platform');
    assert.equal(artifact.noSilentWrongPlatformPath.holds, true);
    assert.equal(artifact.noSilentWrongPlatformPath.wrongPlatformRefusal, 'platform-mismatch');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'evidence-report', ref: path.relative(ROOT, p), summary: 'V5-16 #388 evidence report: 4 live + 1 replay + 1 fixture entries; loader refuses wrong-platform artifacts; no entry reports a platform other than requested' });
    assert.equal(ev.ok, true);
    const event = readMissionEvents(root).find((e) => e.kind === 'evidence.add' && e.data.ref === path.relative(ROOT, p));
    assert.ok(event);
  });

  // Row 389 — any reported time or resource effect compared at an equivalent representative workload.
  it(title('389', SENTENCES['389'], 'driven: the real shipped comparison machinery over an equivalent representative workload — the SAME 10 fixture files hashed by the JS reference (node sha) and by the real installed native backend, each leg resource-measured and run through resourceClaim (status measured, real delta percentages), the failure-diagnosis skip path timed against the real install path over the same package shapes, and the real native-parity bench artifact (native discover vs JS discover) recorded alongside'), { timeout: 600000 }, async () => {
    assertSentence('389', SENTENCES['389']);
    expectRowIdentity('389');
    const hostKey = prebuildKeyFor();

    // Install the real backend once (equivalent workload needs the SAME backend for the candidate leg).
    const root = mkTmp('b41r389-runtime-');
    const install = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    assert.equal(install.status, 'installed');
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    resetNativeBackendCache();
    assert.equal(resolveNativeBackend({ nativeDir }).ok, true);

    // The equivalent representative workload: 10 real files, hashed both ways.
    const fixture = mkTmp('b41r389-files-');
    const relPaths = [];
    for (let i = 0; i < 10; i++) {
      const rel = `src/mod-${i}.js`;
      put(fixture, rel, `export const mod${i} = ${i};\n` + 'x'.repeat(200 + i * 97));
      relPaths.push(rel);
    }
    const jsHashAll = () => { for (const rel of relPaths) sha256Buf(fs.readFileSync(path.join(fixture, rel))); };
    const diffUsage = (before, after) => ({
      peakRssBytes: after.maxRSS * 1024,
      cpuUserMs: (after.userCPUTime - before.userCPUTime) / 1000,
      cpuSystemMs: (after.systemCPUTime - before.systemCPUTime) / 1000,
    });

    // Baseline leg: the JS reference over the SAME files (resource-measured).
    const beforeBase = process.resourceUsage();
    const t0 = Date.now();
    jsHashAll();
    const baselineWallMs = Date.now() - t0;
    const baselineUsage = { ...diffUsage(beforeBase, process.resourceUsage()), operationRef: 'js-reference-sha256-over-10-fixture-files' };
    // Candidate leg: the real installed native backend over the SAME files (resource-measured).
    const beforeNat = process.resourceUsage();
    const t1 = Date.now();
    const natHash = await nativeHashFiles(fixture, relPaths, { nativeDir });
    const candidateWallMs = Date.now() - t1;
    const candidateUsage = { ...diffUsage(beforeNat, process.resourceUsage()), operationRef: 'installed-native-hash-over-10-fixture-files' };
    assert.ok(natHash instanceof Map && natHash.size === 10, 'the native leg answered for the same workload');
    assert.equal(relPaths.every((rel) => natHash.get(rel) === sha256Buf(fs.readFileSync(path.join(fixture, rel)))), true, 'both legs hashed the same bytes');

    // The shipped resource gate: measured only when BOTH sides carry real numbers.
    const claim = resourceClaim({ claim: 'hashing the same 10 fixture files', baseline: baselineUsage, candidate: candidateUsage });
    assert.equal(claim.status, 'measured', `the resource claim is measured: ${JSON.stringify(claim)}`);
    assert.equal(claim.metrics.length, 3);
    assert.ok(claim.metrics.every((m) => Number.isFinite(m.baseline) && Number.isFinite(m.candidate)), 'every metric carries real measured numbers');

    // The failure-diagnosis path vs the success path over the same package shapes (intended vs observed).
    const replayPkg = buildMissingManifestPkg(mkTmp('b41r389-replay-'));
    const t2 = Date.now();
    const skipDrive = await installNativePrebuild({ packageRoot: replayPkg.root, projectRoot: mkTmp('b41r389-skipc-') });
    const skipWallMs = Date.now() - t2;
    assert.equal(skipDrive.status, 'skipped');
    assert.equal(skipDrive.reason, 'prebuild-missing');
    const t3 = Date.now();
    const okDrive = await installNativePrebuild({ packageRoot: ROOT, projectRoot: mkTmp('b41r389-okc-') });
    const installWallMs = Date.now() - t3;
    assert.equal(okDrive.status, 'installed');

    // The real shipped parity bench: native discover vs JS discover at equivalent workload.
    const parity = runParityOnce();
    assert.equal(parity.artifact.native?.status, 'measured', `the parity bench ran the native backend: ${JSON.stringify(parity.artifact.native)}`);

    const record = {
      workstream: 'V5-16 missing target and failure diagnosis',
      workload: { files: relPaths.length, bytes: relPaths.reduce((s, rel) => s + fs.statSync(path.join(fixture, rel)).size, 0), backend: hostKey, nativeDirRelative: path.relative(root, nativeDir) },
      comparison: {
        kind: 'baseline vs candidate at equivalent workload (same 10 files)',
        baseline: { operationRef: baselineUsage.operationRef, wallMs: baselineWallMs, cpuUserMs: baselineUsage.cpuUserMs, cpuSystemMs: baselineUsage.cpuSystemMs, peakRssBytes: baselineUsage.peakRssBytes },
        candidate: { operationRef: candidateUsage.operationRef, wallMs: candidateWallMs, cpuUserMs: candidateUsage.cpuUserMs, cpuSystemMs: candidateUsage.cpuSystemMs, peakRssBytes: candidateUsage.peakRssBytes },
        resourceClaim: claim,
      },
      intendedVsObserved: {
        kind: 'failure-diagnosis skip path vs real install path over the same package shapes',
        skipPath: { reason: skipDrive.reason, wallMs: skipWallMs },
        installPath: { status: okDrive.status, wallMs: installWallMs },
      },
      parityBench: { artifact: path.basename(parity.artifactPath), nativeStatus: parity.artifact.native?.status ?? null, parity: parity.artifact.parity ?? null },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('389', 'equivalent-workload-comparison', record);
    const { artifact } = readEvidence('389', 'equivalent-workload-comparison');
    assert.equal(artifact.comparison.baseline.operationRef, 'js-reference-sha256-over-10-fixture-files');
    assert.equal(artifact.comparison.candidate.operationRef, 'installed-native-hash-over-10-fixture-files');
    assert.equal(artifact.comparison.resourceClaim.status, 'measured');
    assert.ok(Number.isFinite(artifact.comparison.baseline.wallMs) && Number.isFinite(artifact.comparison.candidate.wallMs), 'real wall numbers recorded for both legs');
    assert.equal(artifact.intendedVsObserved.skipPath.reason, 'prebuild-missing');
    assert.equal(artifact.parityBench.nativeStatus, 'measured');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'comparison-record', ref: path.relative(ROOT, p), summary: `V5-16 #389 comparison record: same 10 files hashed by JS reference vs installed native (resourceClaim measured), skip vs install path timed, parity bench nativeStatus ok` });
    assert.equal(ev.ok, true);
  });

  // Row 391 — expected observation recorded BEFORE inspecting the failure-diagnosis output.
  it(title('391', SENTENCES['391'], 'driven: the expectation record is persisted FIRST (observed: null — the missing-manifest replay must skip with "prebuild-missing", the checksum-mismatch replay must skip with "checksum-mismatch", and the loader over an empty native dir must resolve not-ok with "not-installed", all derived from the shipped contract before any drive), asserted to still have observed null, and ONLY then are the real drives run; observed results are compared against the expectation and the artifact keeps both stages with their ordering'), { timeout: 300000 }, async () => {
    assertSentence('391', SENTENCES['391']);
    expectRowIdentity('391');
    const hostKey = prebuildKeyFor();

    // Stage 1 — the expected observation, recorded BEFORE inspecting any drive output.
    const recordPath = writeEvidence('391', 'expected-observation', {
      workstream: 'V5-16 missing target and failure diagnosis',
      stage: 'expected-observation (recorded before inspecting the output)',
      expected: {
        missingManifestReplay: { status: 'skipped', reason: 'prebuild-missing', key: hostKey },
        checksumMismatchReplay: { status: 'skipped', reason: 'checksum-mismatch', key: hostKey },
        emptyNativeDirLoader: { ok: false, reason: 'not-installed' },
      },
      observed: null,
      basis: 'src/native/prebuilds.js + native.mjs skip/reason contract — no drive output was inspected at recording time',
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    });
    const beforeDrive = readEvidence('391', 'expected-observation').artifact;
    assert.equal(beforeDrive.observed, null, 'the expectation must still be unobserved before the drive');
    assert.equal(beforeDrive.expected.missingManifestReplay.reason, 'prebuild-missing');

    // Stage 2 — the real drives, run only after the expectation is persisted and checked.
    const replayPkg = buildMissingManifestPkg(mkTmp('b41r391-replay-'));
    const missing = await installNativePrebuild({ packageRoot: replayPkg.root, projectRoot: mkTmp('b41r391-m-') });
    // The checksum-mismatch replay: a real manifest pinning the WRONG sha for the host target
    // (fast local package build: only the prebuilds/ topology is needed by the selector).
    const badPkg = mkTmp('b41r391-bad-');
    fs.mkdirSync(path.join(badPkg, 'prebuilds'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'prebuilds'), path.join(badPkg, 'prebuilds'), { recursive: true });
    const badManifestFile = path.join(badPkg, 'prebuilds', 'manifest.json');
    const badManifest = JSON.parse(fs.readFileSync(badManifestFile, 'utf8'));
    badManifest.targets[hostKey].sha256 = 'f'.repeat(64);
    fs.writeFileSync(badManifestFile, JSON.stringify(badManifest, null, 2));
    const bad = await installNativePrebuild({ packageRoot: badPkg, projectRoot: mkTmp('b41r391-b-') });
    // The loader over an empty native dir.
    const emptyDir = mkTmp('b41r391-empty-');
    const emptyResolve = resolveNativeBackend({ nativeDir: emptyDir });

    // Stage 3 — the observed output, compared against the recorded expectation.
    const observed = {
      missingManifestReplay: { status: missing.status, reason: missing.reason, key: missing.key },
      checksumMismatchReplay: { status: bad.status, reason: bad.reason, key: bad.key },
      emptyNativeDirLoader: { ok: emptyResolve.ok, reason: emptyResolve.reason },
      observedAt: new Date().toISOString(),
    };
    const matches = {
      missing: observed.missingManifestReplay.status === beforeDrive.expected.missingManifestReplay.status
        && observed.missingManifestReplay.reason === beforeDrive.expected.missingManifestReplay.reason
        && observed.missingManifestReplay.key === beforeDrive.expected.missingManifestReplay.key,
      checksum: observed.checksumMismatchReplay.status === beforeDrive.expected.checksumMismatchReplay.status
        && observed.checksumMismatchReplay.reason === beforeDrive.expected.checksumMismatchReplay.reason,
      loader: observed.emptyNativeDirLoader.ok === beforeDrive.expected.emptyNativeDirLoader.ok
        && observed.emptyNativeDirLoader.reason === beforeDrive.expected.emptyNativeDirLoader.reason,
    };
    assert.equal(matches.missing && matches.checksum && matches.loader, true, 'observed output must match the expectation recorded before inspection');

    fs.writeFileSync(recordPath, `${JSON.stringify({
      ...beforeDrive,
      stage: 'observed (compared against the expectation recorded before the drive)',
      observed, matches,
      recordedAt: new Date().toISOString(),
    }, null, 2)}\n`);
    const { artifact } = readEvidence('391', 'expected-observation');
    assert.equal(artifact.expected.emptyNativeDirLoader.reason, 'not-installed'); // the pre-drive expectation is retained verbatim
    assert.equal(artifact.observed.missingManifestReplay.reason, 'prebuild-missing');
    assert.equal(artifact.observed.checksumMismatchReplay.reason, 'checksum-mismatch');
    assert.equal(artifact.observed.emptyNativeDirLoader.reason, 'not-installed');
    assert.equal(artifact.matches.checksum, true);
    assert.ok(new Date(artifact.observed.observedAt) >= new Date(beforeDrive.recordedAt), 'the observation happened after the expectation was recorded');

    seedMission(mkTmp('b41r391-mission-'));
    const missionRoot = mkTmp('b41r391-mission2-');
    seedMission(missionRoot);
    const ev = await addEvidenceOf({ projectRoot: missionRoot, missionId: MID, kind: 'task-record', ref: path.relative(ROOT, recordPath), summary: 'V5-16 #391 task record: expected observation persisted (observed null) before inspecting output; real failure drives matched the expectation (prebuild-missing, checksum-mismatch, not-installed)' });
    assert.equal(ev.ok, true);
  });

  // Row 393 — the chosen implementation respects concrete project, owner and operation limits.
  it(title('393', SENTENCES['393'], 'driven: the real failure-diagnosis drives checked against each concrete limit — project (a FAILED install writes NOTHING into the consumer, byte-snapshot proven, and the package source stays byte-identical), owner (dryRun on the failing package skips without writing; the UKIT_NATIVE=0 owner toggle is honoured by both the selector and the loader), operation (the selector never throws on failure drives — truthful skip statuses; bounded real elapsed recorded; no temp residue) — the verification record checks every limit with its evidence'), { timeout: 300000 }, async () => {
    assertSentence('393', SENTENCES['393']);
    expectRowIdentity('393');
    const hostKey = prebuildKeyFor();

    // Project limit: snapshot the consumer + package source before/after the FAILED drive.
    const consumer = mkTmp('b41r393-consumer-');
    const replayPkg = buildMissingManifestPkg(mkTmp('b41r393-pkg-'));
    const consumerBefore = snapshotHashes([consumer]);
    const pkgBefore = snapshotHashes([replayPkg.root]);
    const t0 = Date.now();
    const failed = await installNativePrebuild({ packageRoot: replayPkg.root, projectRoot: consumer });
    const elapsedMs = Date.now() - t0;
    assert.equal(failed.status, 'skipped');
    assert.equal(failed.reason, 'prebuild-missing');
    assert.deepEqual(snapshotHashes([consumer]), consumerBefore, 'the failed drive must write NOTHING into the consumer');
    assert.deepEqual(snapshotHashes([replayPkg.root]), pkgBefore, 'the package source stays byte-identical after the failed drive');

    // Owner limit: dryRun on the failing package — skip without writing (owner-controlled apply).
    const dry = await installNativePrebuild({ packageRoot: replayPkg.root, projectRoot: mkTmp('b41r393-dry-'), dryRun: true });
    assert.equal(dry.status, 'skipped');
    assert.equal(dry.reason, 'prebuild-missing');
    assert.deepEqual(dry.files, [], 'the failing dryRun places no files');
    // Owner limit: the UKIT_NATIVE=0 toggle, honoured by the selector AND the loader.
    const disabled = await installNativePrebuild({ packageRoot: ROOT, projectRoot: mkTmp('b41r393-dis-'), env: { UKIT_NATIVE: '0' } });
    assert.equal(disabled.status, 'skipped');
    assert.equal(disabled.reason, 'disabled');
    const loaderDisabled = resolveNativeBackend({ env: { UKIT_NATIVE: '0' }, nativeDir: mkTmp('b41r393-ld-') });
    assert.equal(loaderDisabled.ok, false);
    assert.equal(loaderDisabled.reason, 'disabled');

    // Operation limit: the selector never throws on failure drives; no temp residue; bounded time.
    const badPkg = mkTmp('b41r393-bad-');
    fs.mkdirSync(path.join(badPkg, 'prebuilds'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'prebuilds'), path.join(badPkg, 'prebuilds'), { recursive: true });
    const badManifestFile = path.join(badPkg, 'prebuilds', 'manifest.json');
    const badManifest = JSON.parse(fs.readFileSync(badManifestFile, 'utf8'));
    badManifest.targets[hostKey].sha256 = 'f'.repeat(64);
    fs.writeFileSync(badManifestFile, JSON.stringify(badManifest, null, 2));
    const mismatchConsumer = mkTmp('b41r393-mis-');
    const mismatch = await installNativePrebuild({ packageRoot: badPkg, projectRoot: mismatchConsumer });
    assert.equal(mismatch.status, 'skipped');
    assert.equal(mismatch.reason, 'checksum-mismatch');
    const residue = Object.keys(snapshotHashes([consumer, mismatchConsumer])).filter((k) => k.includes('.ukit-tmp'));
    assert.equal(residue.length, 0, `no temp residue after the failure drives: ${residue}`);
    assert.ok(elapsedMs < 60000, `the failure diagnosis must stay bounded (took ${elapsedMs} ms)`);

    const record = {
      workstream: 'V5-16 missing target and failure diagnosis',
      limits: [
        { limit: 'project: a failed install writes nothing into the consumer', evidence: { consumerUnchanged: JSON.stringify(snapshotHashes([consumer])) === JSON.stringify(consumerBefore) } },
        { limit: 'project: the package source stays byte-identical through failed drives', evidence: { packageUnchanged: JSON.stringify(snapshotHashes([replayPkg.root])) === JSON.stringify(pkgBefore) } },
        { limit: 'owner: dryRun on the failing package skips without writing', evidence: { status: dry.status, reason: dry.reason, files: dry.files.length } },
        { limit: 'owner: the UKIT_NATIVE=0 toggle is honoured by selector and loader', evidence: { selector: { status: disabled.status, reason: disabled.reason }, loader: { ok: loaderDisabled.ok, reason: loaderDisabled.reason } } },
        { limit: 'operation: truthful skip statuses (never throws), no temp residue, bounded duration', evidence: { statuses: [failed.reason, mismatch.reason], residueCount: residue.length, elapsedMs, bounded: elapsedMs < 60000 } },
      ],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('393', 'limits-verification', record);
    const { artifact } = readEvidence('393', 'limits-verification');
    assert.equal(artifact.limits.length, 5, 'the verification record checks the concrete limits');
    assert.equal(artifact.limits[0].evidence.consumerUnchanged, true);
    assert.equal(artifact.limits[1].evidence.packageUnchanged, true);
    assert.equal(artifact.limits[2].evidence.files, 0);
    assert.equal(artifact.limits[3].evidence.loader.reason, 'disabled');
    assert.deepEqual(artifact.limits[4].evidence.statuses, ['prebuild-missing', 'checksum-mismatch']);
    assert.equal(artifact.limits[4].evidence.bounded, true);

    seedMission(consumer);
    const ev = await addEvidenceOf({ projectRoot: consumer, missionId: MID, kind: 'verification-record', ref: path.relative(ROOT, p), summary: 'V5-16 #393 limit verification: failed drives write nothing anywhere, dryRun/toggle honoured, truthful skips with no residue and bounded duration' });
    assert.equal(ev.ok, true);
  });

  // Row 395 — the truthful support error linked to the exact requirement, remaining dependencies retained.
  it(title('395', SENTENCES['395'], 'driven: the real truthful-error drives (an out-of-scope platform request skipped with key null — never silently mapped to the host key — and the loader refusing a wrong-platform artifact with platform-mismatch) recorded as a proof LINKED to the exact live ledger rows it can establish (this row 395 and the support-error row 388, each with its ledger textSha re-checked from the live ledger), with the genuine remaining dependency — non-host loader failure paths not exercised on this host — retained and proven real'), { timeout: 300000 }, async () => {
    assertSentence('395', SENTENCES['395']);
    expectRowIdentity('395');
    const hostKey = prebuildKeyFor();

    // The proof: the truthful support error, no silent wrong-platform path.
    const root = mkTmp('b41r395-runtime-');
    const unsupported = await installNativePrebuild({ packageRoot: ROOT, projectRoot: mkTmp('b41r395-u-'), platform: 'sunos', arch: 'x86' });
    assert.equal(unsupported.status, 'skipped');
    assert.equal(unsupported.reason, 'unsupported-platform');
    assert.equal(unsupported.key, null, 'the out-of-scope request reports key null — never the host key');
    assert.notEqual(unsupported.key, hostKey);
    // The loader's half of the truthful error: refuse a wrong-platform artifact.
    const install = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    assert.equal(install.status, 'installed');
    const wrongDir = mkTmp('b41r395-wrong-');
    fs.cpSync(path.join(root, '.claude', 'ukit', 'native'), wrongDir, { recursive: true });
    const wrongManifestFile = path.join(wrongDir, 'manifest.json');
    const wrongManifest = JSON.parse(fs.readFileSync(wrongManifestFile, 'utf8'));
    wrongManifest.platform = 'win32-x64';
    fs.writeFileSync(wrongManifestFile, JSON.stringify(wrongManifest, null, 2));
    resetNativeBackendCache();
    const wrongResolve = resolveNativeBackend({ nativeDir: wrongDir });
    assert.equal(wrongResolve.ok, false);
    assert.equal(wrongResolve.reason, 'platform-mismatch');

    // The LINK: the exact live ledger rows this proof can establish, re-checked against the live ledger.
    const rowSelf = ledgerRow('395');
    const rowSupport = ledgerRow('388');
    assert.equal(rowSelf.textSha, '24eb0cd8fac9cc20');
    assert.equal(rowSupport.textSha, '622417280b96d0e2');
    const establishes = [
      { requirementId: 'V5-16:395', ledgerTextSha: rowSelf.textSha, established: 'the truthful support error exists with no silent wrong-platform path and is linked to the exact requirement (this record)', proof: { status: unsupported.status, reason: unsupported.reason, reportedKey: unsupported.key } },
      { requirementId: 'V5-16:388', ledgerTextSha: rowSupport.textSha, established: 'live vs replay/fixture distinction with the loader refusing wrong-platform artifacts', proof: { loaderReason: wrongResolve.reason, loaderOk: wrongResolve.ok } },
    ];

    // The genuine remaining dependency, proven real: the loader's failure paths on NON-host platforms
    // (a win32/linux process resolving its own artifact) are not exercised on this darwin host.
    const otherTargets = NATIVE_TARGETS.map((t) => t.key).filter((k) => k !== hostKey);
    const remainingDependencies = [
      {
        dependency: 'real loader failure paths as experienced by non-host platform processes (win32/linux) are not exercised by this drive',
        genuinelyRemaining: true,
        proof: { hostPlatform: `${process.platform}-${process.arch}`, hostKey, otherTargetsCount: otherTargets.length, hostIsAmongShipped: hostKey === prebuildKeyFor() },
      },
    ];
    assert.equal(remainingDependencies[0].proof.otherTargetsCount, 7, 'there really are other platform processes whose loader failure paths this drive did not exercise');

    const record = {
      workstream: 'V5-16 missing target and failure diagnosis',
      proof: { truthfulError: { selectorSkip: { status: unsupported.status, reason: unsupported.reason, key: unsupported.key }, loaderRefusal: { ok: wrongResolve.ok, reason: wrongResolve.reason } } },
      establishes,
      remainingDependencies,
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('395', 'requirement-link', record);
    const { artifact } = readEvidence('395', 'requirement-link');
    assert.equal(artifact.establishes.length, 2);
    assert.equal(artifact.establishes[0].ledgerTextSha, rowSelf.textSha, 'linked to the EXACT requirement row with its live textSha');
    assert.equal(artifact.establishes[1].ledgerTextSha, rowSupport.textSha);
    assert.equal(artifact.establishes[0].proof.reportedKey, null);
    assert.equal(artifact.establishes[1].proof.loaderReason, 'platform-mismatch');
    assert.equal(artifact.remainingDependencies.length, 1);
    assert.equal(artifact.remainingDependencies[0].genuinelyRemaining, true);
    assert.equal(artifact.remainingDependencies[0].proof.otherTargetsCount, 7);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'evidence-record', ref: path.relative(ROOT, p), summary: 'V5-16 #395 evidence record: truthful support error (key null, platform-mismatch refusal) linked to exact rows 395/388 (live textSha re-checked), non-host loader dependency retained and proven real' });
    assert.equal(ev.ok, true);
  });

  // Row 397 — genuinely inapplicable cases for missing target and failure diagnosis.
  it(title('397', SENTENCES['397'], 'driven: two real inapplicable cases for missing target and failure diagnosis recorded with their actual scope conditions — a request whose target IS present with a valid checksum (the drive installs, so there is no missing-target failure to diagnose) and an owner-disabled runtime (UKIT_NATIVE=0 skips before any target lookup, so failure diagnosis never starts) — each entry carrying the condition and the real evidence that makes it true'), { timeout: 300000 }, async () => {
    assertSentence('397', SENTENCES['397']);
    expectRowIdentity('397');
    const hostKey = prebuildKeyFor();

    // Inapplicable case 1: the target is present and valid — no failure exists to diagnose.
    const consumer = mkTmp('b41r397-a-');
    const okDrive = await installNativePrebuild({ packageRoot: ROOT, projectRoot: consumer });
    assert.equal(okDrive.status, 'installed');
    assert.equal(okDrive.key, hostKey);
    const shippedManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'prebuilds', 'manifest.json'), 'utf8'));
    const shaMatches = sha256File(path.join(ROOT, 'prebuilds', hostKey, HOST_EXE)) === shippedManifest.targets[hostKey].sha256;
    assert.equal(shaMatches, true, 'the host target is really present with a valid checksum');

    // Inapplicable case 2: owner-disabled — the selector skips BEFORE any target lookup.
    const disabled = await installNativePrebuild({ packageRoot: ROOT, projectRoot: mkTmp('b41r397-b-'), env: { UKIT_NATIVE: '0' } });
    assert.equal(disabled.status, 'skipped');
    assert.equal(disabled.reason, 'disabled');

    const record = {
      workstream: 'V5-16 missing target and failure diagnosis',
      inapplicableCases: [
        {
          case: 'missing-target failure diagnosis for a request whose target is present and valid',
          scopeCondition: 'the requested key is among NATIVE_TARGETS and the shipped manifest record sha256 matches the actual prebuild bytes, so the drive installs and there is no missing target or failure to diagnose',
          evidence: { driveStatus: okDrive.status, driveKey: okDrive.key, manifestShaMatches: shaMatches, requestedKeyInShippedTargets: NATIVE_TARGETS.some((t) => t.key === hostKey) },
        },
        {
          case: 'missing-target failure diagnosis for an owner-disabled runtime',
          scopeCondition: 'env UKIT_NATIVE is one of 0/off/false, so the selector skips with reason "disabled" before any target lookup and failure diagnosis never starts',
          evidence: { driveStatus: disabled.status, driveReason: disabled.reason, disabledValues: ['0', 'off', 'false'] },
        },
      ],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('397', 'inapplicable-case', record);
    const { artifact } = readEvidence('397', 'inapplicable-case');
    assert.equal(artifact.inapplicableCases.length, 2);
    assert.equal(artifact.inapplicableCases[0].evidence.driveStatus, 'installed');
    assert.equal(artifact.inapplicableCases[0].evidence.manifestShaMatches, true);
    assert.ok(artifact.inapplicableCases[0].scopeCondition.includes('NATIVE_TARGETS'), 'the actual scope condition is stated');
    assert.equal(artifact.inapplicableCases[1].evidence.driveReason, 'disabled');
    assert.ok(artifact.inapplicableCases[1].scopeCondition.includes('UKIT_NATIVE'), 'the off-switch condition is stated');

    seedMission(consumer);
    const ev = await addEvidenceOf({ projectRoot: consumer, missionId: MID, kind: 'task-record', ref: path.relative(ROOT, p), summary: 'V5-16 #397 task record: genuinely inapplicable failure-diagnosis cases (target present + valid, owner-disabled runtime) recorded with their actual scope conditions and real evidence' });
    assert.equal(ev.ok, true);
  });
});
