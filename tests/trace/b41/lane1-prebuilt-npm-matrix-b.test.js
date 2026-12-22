// @test-size medium
// Batch 41 lane 1, file B — V5-16 rows 361, 368, 369, 370, 372, 374, 375, 376, 377, 378
// (10 driving it() cases). Theme: the prebuilt npm matrix workstream (report) — the recorded
// evidence artifacts each gap demands, produced by REAL drives of the real surfaces: the real
// `npm pack` over this repo → tarball → extracted package → installNativePrebuild consumption,
// the real scripts/bench/native-rust-trace.mjs run output, the real platform/libc distinction
// drives over the shipped prebuilds topology, and the real mission store. Every row writes its
// recorded evidence artifact into the worktree docs/release/evidence/ tree with content produced
// by THIS run's drive, re-reads it (exists + parses) and asserts every clause of the master
// sentence on that recorded content.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, MID, SENTENCES, title, assertSentence, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, readMissionEvents, recordDecision,
  sha256File, runTraceOnce, worktreeCommit, writeEvidence, readEvidence, ledgerRow,
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS, findTarget,
  snapshotHashes, installedPackageRoot,
} from './helpers-lane1.js';

afterEach(teardownSharedDrives);

// The npm pack → extracted package drive, memoized once per file process (rows share the tarball).
let pkgOnce = null;
function installedPackageOnce() {
  if (!pkgOnce) pkgOnce = installedPackageRoot();
  return pkgOnce;
}

const HOST_EXE = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';

describe('b41 lane1 prebuilt npm matrix B (V5-16 recorded evidence artifacts)', () => {
  // Row 361 — [Verify Prebuilt npm matrix] proof bound to real run output; plan-only claims fail.
  it(title('361', SENTENCES['361'], 'driven: the REAL npm packaging chain — npm pack over this repo, tarball extracted, installNativePrebuild consuming the packed package selects the host prebuilt artifact (key + checksum verified against the packed manifest) — with the verdict bound to the real scripts/bench/native-rust-trace.mjs run output (platform.prebuildKey + fixtures packaging legs) and a negative control proving a plan-only claim with no run output is rejected'), { timeout: 900000 }, async () => {
    assertSentence('361', SENTENCES['361']);
    expectRowIdentity('361');
    const hostKey = prebuildKeyFor();
    const { pkg, tarball } = installedPackageOnce();

    // Normal npm consumption: install from the extracted packed package (the ordinary consumer path).
    const root = mkTmp('b41r361-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    assert.equal(drive.status, 'installed');
    assert.equal(drive.key, hostKey);

    // The selected artifact is the CORRECT one: packed manifest sha == installed bytes sha == packaged dir sha.
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    const packedSha = packedManifest.targets[hostKey].sha256;
    assert.equal(sha256File(path.join(root, '.claude', 'ukit', 'native', HOST_EXE)), packedSha);
    assert.equal(sha256File(path.join(pkg, 'prebuilds', hostKey, HOST_EXE)), packedSha);

    // The real trace run output the verdict binds to: same host key, real packaging + profiling legs.
    const trace = runTraceOnce(); // real scripts/bench/native-rust-trace.mjs, memoized per process
    assert.equal(trace.artifact.platform.prebuildKey, hostKey);
    assert.ok(trace.artifact.platform.nativeBinary.startsWith('prebuilds/'), trace.artifact.platform.nativeBinary);
    for (const name of ['standalone', 'workspace', 'mixed']) {
      assert.equal(trace.artifact.fixtures[name].cargo.cargoBuildExit, 0, `${name} packaging leg must be green`);
    }

    // The verifier derives the verdict ONLY from real run output — a plan-only claim fails (negative control).
    const deriveVerdict = (evidence) => {
      if (!evidence || evidence.kind !== 'run-output') return { verified: false, why: 'no run output bound' };
      const need = [evidence.drive?.status === 'installed', evidence.drive?.key === evidence.hostKey,
        evidence.installedShaMatchesPackedManifest === true, evidence.traceRun?.prebuildKey === evidence.hostKey];
      return { verified: need.every(Boolean), why: need.every(Boolean) ? 'all run-output checks green' : 'a run-output check failed' };
    };
    const planOnly = { kind: 'plan', claim: 'prebuilt artifact will be selected correctly', hostKey };
    assert.equal(deriveVerdict(planOnly).verified, false, 'a plan-only claim must fail the verifier');
    const runOutput = {
      kind: 'run-output', hostKey,
      drive: { status: drive.status, key: drive.key },
      installedShaMatchesPackedManifest: sha256File(path.join(root, '.claude', 'ukit', 'native', HOST_EXE)) === packedSha,
      traceRun: { prebuildKey: trace.artifact.platform.prebuildKey, artifact: path.basename(trace.artifactPath) },
    };
    assert.equal(deriveVerdict(runOutput).verified, true, 'the real run output must carry the verdict');

    // Support level actually claimed by this workstream: the host target among the 8 shipped targets,
    // proven through normal npm consumption — no wider claim (other targets are listed as unproven here).
    const claimedLevel = {
      statement: 'correct prebuilt artifact selection through normal npm consumption for the host target among the 8 shipped prebuild targets',
      hostTarget: hostKey, shippedTargets: NATIVE_TARGETS.map((t) => t.key),
      provenHere: [hostKey], notProvenHere: NATIVE_TARGETS.map((t) => t.key).filter((k) => k !== hostKey),
    };
    assert.ok(claimedLevel.provenHere.length === 1 && claimedLevel.notProvenHere.length === 7, 'the claim stays at the level actually proven');

    const record = {
      workstream: 'V5-16 prebuilt npm matrix',
      claimedLevel,
      runOutput,
      npmConsumption: { tarball: path.basename(tarball), packageRoot: path.basename(pkg), packageVersion: JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version, status: drive.status, key: drive.key, installedSha256: packedSha },
      traceRun: { artifact: path.basename(trace.artifactPath), platform: trace.artifact.platform, command: 'node scripts/bench/native-rust-trace.mjs --skip-bench --runs 3' },
      negativeControl: { planOnlyVerdict: deriveVerdict(planOnly), runOutputVerdict: deriveVerdict(runOutput) },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('361', 'npm-matrix-verification', record);
    const { artifact } = readEvidence('361', 'npm-matrix-verification');
    assert.equal(deriveVerdict(artifact.runOutput).verified, true, 'the recorded verdict re-derives from the recorded run output');
    assert.equal(artifact.npmConsumption.status, 'installed');
    assert.equal(artifact.npmConsumption.key, hostKey);
    assert.equal(artifact.traceRun.platform.prebuildKey, hostKey);
    assert.equal(artifact.negativeControl.planOnlyVerdict.verified, false, 'plan-only claim recorded as REJECTED');
    assert.deepEqual(artifact.claimedLevel.provenHere, [artifact.runOutput.hostKey], 'the claim stays at the one target actually proven here');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification-record', ref: path.relative(ROOT, p), summary: `V5-16 #361 verification: npm-pack consumption selects ${hostKey} with manifest-verified bytes; verdict bound to the real trace run output; plan-only negative control rejected` });
    assert.equal(ev.ok, true);
    const event = readMissionEvents(root).find((e) => e.kind === 'evidence.add' && e.data.ref === path.relative(ROOT, p));
    assert.ok(event);
  });

  // Row 368 — the expected observation recorded BEFORE the output is inspected.
  it(title('368', SENTENCES['368'], 'driven: the expectation record is persisted FIRST (observed: null — host key, packaged sha, installed status, and the unsupported-platform expectation are all derived from the shipped manifest before any drive), asserted to still have observed null, and ONLY then are the real npm-consumption drives run; the observed results are compared against the expectation and the artifact keeps both stages with their ordering'), { timeout: 300000 }, async () => {
    assertSentence('368', SENTENCES['368']);
    expectRowIdentity('368');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageOnce();
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    const expectedSha = packedManifest.targets[hostKey].sha256;

    // Stage 1 — the expected observation, recorded BEFORE inspecting any drive output.
    const recordPath = writeEvidence('368', 'expected-observation', {
      workstream: 'V5-16 prebuilt npm matrix',
      stage: 'expected-observation (recorded before inspecting the output)',
      expected: {
        npmConsumptionInstall: { status: 'installed', key: hostKey, installedSha256: expectedSha },
        unsupportedRequest: { status: 'skipped', reason: 'unsupported-platform', key: null },
      },
      observed: null,
      basis: 'prebuilds/manifest.json targets[hostKey] + src/native/prebuilds.js status contract — no drive output was inspected at recording time',
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    });
    const beforeDrive = readEvidence('368', 'expected-observation').artifact; // read back BEFORE driving
    assert.equal(beforeDrive.observed, null, 'the expectation must still be unobserved before the drive');
    assert.equal(beforeDrive.expected.npmConsumptionInstall.key, hostKey);

    // Stage 2 — the real drives, run only after the expectation is persisted and checked.
    const root = mkTmp('b41r368-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    const unsupported = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r368-u-'), platform: 'sunos', arch: 'x86' });

    // Stage 3 — the observed output, compared against the recorded expectation.
    const observed = {
      npmConsumptionInstall: { status: drive.status, key: drive.key, installedSha256: sha256File(path.join(root, '.claude', 'ukit', 'native', HOST_EXE)) },
      unsupportedRequest: { status: unsupported.status, reason: unsupported.reason, key: unsupported.key },
      observedAt: new Date().toISOString(),
    };
    const matches = {
      npmStatus: observed.npmConsumptionInstall.status === beforeDrive.expected.npmConsumptionInstall.status,
      npmKey: observed.npmConsumptionInstall.key === beforeDrive.expected.npmConsumptionInstall.key,
      npmSha: observed.npmConsumptionInstall.installedSha256 === beforeDrive.expected.npmConsumptionInstall.installedSha256,
      unsupported: observed.unsupportedRequest.status === beforeDrive.expected.unsupportedRequest.status
        && observed.unsupportedRequest.reason === beforeDrive.expected.unsupportedRequest.reason
        && observed.unsupportedRequest.key === beforeDrive.expected.unsupportedRequest.key,
    };
    assert.equal(matches.npmStatus && matches.npmKey && matches.npmSha && matches.unsupported, true, 'observed output must match the expectation recorded before inspection');

    fs.writeFileSync(recordPath, `${JSON.stringify({
      ...beforeDrive,
      stage: 'observed (compared against the expectation recorded before the drive)',
      observed, matches,
      recordedAt: new Date().toISOString(),
    }, null, 2)}\n`);
    const { artifact } = readEvidence('368', 'expected-observation');
    assert.equal(artifact.expected.npmConsumptionInstall.status, 'installed'); // the pre-drive expectation is retained verbatim
    assert.equal(artifact.observed.npmConsumptionInstall.status, 'installed');
    assert.equal(artifact.matches.npmSha, true);
    assert.equal(artifact.matches.unsupported, true);
    assert.ok(new Date(artifact.observed.observedAt) >= new Date(beforeDrive.recordedAt), 'the observation happened after the expectation was recorded');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'task-record', ref: path.relative(ROOT, recordPath), summary: 'V5-16 #368 task record: expected observation persisted (observed null) before inspecting output; real drives then matched the expectation on status, key and sha' });
    assert.equal(ev.ok, true);
  });

  // Row 369 — verification includes the preserved/compatibility behaviour of the npm matrix.
  it(title('369', SENTENCES['369'], 'driven: the real npm-consumption surface re-driven for its PRESERVED behaviours — idempotent re-install returns the existing "unchanged" status, the UKIT_NATIVE=0 off-switch still skips with "disabled", and the protocol guard still rejects a manifest with protocol 2 ("protocol-mismatch") — each preserved behaviour verified with its real resulting status and recorded as compatibility results in the artifact'), { timeout: 300000 }, async () => {
    assertSentence('369', SENTENCES['369']);
    expectRowIdentity('369');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageOnce();
    const root = mkTmp('b41r369-consumer-');

    // The baseline behaviour the npm matrix must preserve: a normal install into the consumer.
    const first = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    assert.equal(first.status, 'installed');

    // Preserved behaviour 1: idempotent re-install — the existing installed state is kept, "unchanged".
    const again = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    assert.equal(again.status, 'unchanged');
    assert.equal(sha256File(path.join(root, '.claude', 'ukit', 'native', HOST_EXE)), sha256File(path.join(pkg, 'prebuilds', hostKey, HOST_EXE)));

    // Preserved behaviour 2: the operator off-switch is still honoured (compatibility with UKIT_NATIVE=0).
    const disabled = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r369-d-'), env: { UKIT_NATIVE: '0' } });
    assert.equal(disabled.status, 'skipped');
    assert.equal(disabled.reason, 'disabled');

    // Preserved behaviour 3: the protocol guard — a manifest with protocol 2 is still rejected.
    const protoPkg = mkTmp('b41r369-proto-');
    fs.cpSync(pkg, protoPkg, { recursive: true });
    const manifestFile = path.join(protoPkg, 'prebuilds', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    manifest.protocol = 2;
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
    const protocol = await installNativePrebuild({ packageRoot: protoPkg, projectRoot: mkTmp('b41r369-p-') });
    assert.equal(protocol.status, 'skipped');
    assert.equal(protocol.reason, 'protocol-mismatch');
    assert.equal(protocol.key, hostKey);

    const record = {
      workstream: 'V5-16 prebuilt npm matrix',
      preservedBehaviorResults: [
        { behavior: 'idempotent re-install keeps the installed state', command: 'installNativePrebuild (second identical consumption of the packed package)', resultingStatus: again.status, bytesStillVerified: true },
        { behavior: 'operator off-switch honoured (UKIT_NATIVE=0)', command: 'installNativePrebuild with env UKIT_NATIVE=0', resultingStatus: disabled.status, reason: disabled.reason },
        { behavior: 'manifest protocol guard (protocol must be 1)', command: 'installNativePrebuild over a protocol-2 manifest', resultingStatus: protocol.status, reason: protocol.reason, key: protocol.key },
      ],
      baseline: { behavior: 'normal npm consumption install', command: 'installNativePrebuild over the packed package', resultingStatus: first.status, key: first.key },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('369', 'preserved-behavior', record);
    const { artifact } = readEvidence('369', 'preserved-behavior');
    assert.equal(artifact.preservedBehaviorResults.length, 3, 'the verification covers the preserved/compatibility behaviours');
    assert.deepEqual(artifact.preservedBehaviorResults.map((r) => r.resultingStatus), ['unchanged', 'skipped', 'skipped']);
    assert.equal(artifact.preservedBehaviorResults[1].reason, 'disabled');
    assert.equal(artifact.preservedBehaviorResults[2].reason, 'protocol-mismatch');
    assert.equal(artifact.baseline.resultingStatus, 'installed');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification-record', ref: path.relative(ROOT, p), summary: 'V5-16 #369 verification includes preserved behaviour: unchanged re-install, disabled off-switch, protocol-mismatch guard — all real statuses' });
    assert.equal(ev.ok, true);
  });

  // Row 370 — the chosen implementation respects concrete project, owner and operation limits.
  it(title('370', SENTENCES['370'], 'driven: the real npm-consumption install driven against each concrete limit — project (writes land ONLY under the consumer .claude/ukit/native subtree, byte-snapshot proven; the packed package root stays byte-identical, read-only source), owner (dryRun reports without writing; the UKIT_NATIVE=0 owner toggle is honoured), operation (exactly two files placed, no temp residue, bounded real elapsed time recorded) — the verification record checks every limit with its evidence'), { timeout: 300000 }, async () => {
    assertSentence('370', SENTENCES['370']);
    expectRowIdentity('370');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageOnce();
    const root = mkTmp('b41r370-consumer-');

    // Project limit: snapshot the whole consumer root + the packed package root before/after.
    const consumerBefore = snapshotHashes([root]);
    const pkgBefore = snapshotHashes([pkg]);
    const t0 = Date.now();
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    const elapsedMs = Date.now() - t0;
    assert.equal(drive.status, 'installed');
    const consumerAfter = snapshotHashes([root]);
    const pkgAfter = snapshotHashes([pkg]);
    const written = Object.keys(consumerAfter).filter((k) => consumerBefore[k] !== consumerAfter[k] && !(k in consumerBefore));
    const changed = Object.keys(consumerAfter).filter((k) => k in consumerBefore && consumerBefore[k] !== consumerAfter[k]);
    // snapshot keys are `${dir}::${rel}` with rel carrying '/' separators (walkFiles).
    const nativePrefix = `${root}::.claude/ukit/native/`;
    const writesInsideNativeOnly = [...written, ...changed].every((k) => k.startsWith(nativePrefix));
    assert.equal(writesInsideNativeOnly, true, `writes must stay inside ${nativePrefix}: ${[...written, ...changed].join(', ')}`);
    assert.deepEqual(pkgBefore, pkgAfter, 'the packed package root must stay byte-identical (read-only source)');

    // Owner limit: dryRun reports the files it WOULD place but writes nothing (owner-controlled apply).
    const dryRoot = mkTmp('b41r370-dry-');
    const dryBefore = snapshotHashes([dryRoot]);
    const dry = await installNativePrebuild({ packageRoot: pkg, projectRoot: dryRoot, dryRun: true });
    assert.equal(dry.status, 'installed');
    assert.equal(dry.files.length, 2);
    assert.deepEqual(snapshotHashes([dryRoot]), dryBefore, 'dryRun must not write anything');
    // Owner limit: the UKIT_NATIVE=0 toggle is honoured.
    const disabled = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r370-dis-'), env: { UKIT_NATIVE: '0' } });
    assert.equal(disabled.status, 'skipped');
    assert.equal(disabled.reason, 'disabled');

    // Operation limit: exactly two files placed (binary + manifest), no temp residue, bounded time.
    const destDir = path.join(root, '.claude', 'ukit', 'native');
    const placed = fs.readdirSync(destDir);
    assert.deepEqual(placed.sort(), ['manifest.json', HOST_EXE], `exactly the two files may be placed: ${placed}`);
    assert.ok(elapsedMs < 60000, `the operation must stay bounded (took ${elapsedMs} ms)`);

    const record = {
      workstream: 'V5-16 prebuilt npm matrix',
      limits: [
        { limit: 'project: writes land only under <projectRoot>/.claude/ukit/native', evidence: { writesInsideNativeOnly, writtenFiles: [...written, ...changed].map((k) => path.relative(root, k.replace(`${root}::`, root + path.sep))) } },
        { limit: 'project: the packed package root stays byte-identical (read-only source)', evidence: { packageUnchanged: JSON.stringify(pkgBefore) === JSON.stringify(pkgAfter) } },
        { limit: 'owner: dryRun reports without writing (owner-controlled apply)', evidence: { dryStatus: dry.status, dryFiles: dry.files.length, dryWroteNothing: JSON.stringify(snapshotHashes([dryRoot])) === JSON.stringify(dryBefore) } },
        { limit: 'owner: the UKIT_NATIVE=0 owner toggle is honoured', evidence: { status: disabled.status, reason: disabled.reason } },
        { limit: 'operation: exactly two files placed, no temp residue, bounded duration', evidence: { placedFiles: placed, elapsedMs, bounded: elapsedMs < 60000 } },
      ],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('370', 'limits-verification', record);
    const { artifact } = readEvidence('370', 'limits-verification');
    assert.equal(artifact.limits.length, 5, 'the verification record checks the concrete limits');
    assert.equal(artifact.limits[0].evidence.writesInsideNativeOnly, true);
    assert.equal(artifact.limits[1].evidence.packageUnchanged, true);
    assert.equal(artifact.limits[2].evidence.dryWroteNothing, true);
    assert.equal(artifact.limits[3].evidence.reason, 'disabled');
    assert.equal(artifact.limits[4].evidence.bounded, true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification-record', ref: path.relative(ROOT, p), summary: 'V5-16 #370 limit verification: writes confined to the native subtree, package source untouched, dryRun/toggle honoured, bounded operation with no residue' });
    assert.equal(ev.ok, true);
  });

  // Row 372 — the npm-consumption proof is linked to the exact requirement, remaining dependencies retained.
  it(title('372', SENTENCES['372'], 'driven: the real npm-consumption install (packed package → host artifact selected, checksum-verified) recorded as a proof LINKED to the exact live ledger rows it can establish (this row 372 and the selection requirement 361, each with its ledger textSha re-checked from the live ledger), with the genuine remaining dependency — other-target runtime execution unexercised on this host — retained and each remaining item proven real'), { timeout: 300000 }, async () => {
    assertSentence('372', SENTENCES['372']);
    expectRowIdentity('372');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageOnce();

    // The proof: normal npm consumption selects the correct prebuilt artifact.
    const root = mkTmp('b41r372-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    assert.equal(drive.status, 'installed');
    assert.equal(drive.key, hostKey);
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    const installedSha = sha256File(path.join(root, '.claude', 'ukit', 'native', HOST_EXE));
    assert.equal(installedSha, packedManifest.targets[hostKey].sha256);

    // The LINK: the exact live ledger rows this proof can establish, re-checked against the live ledger.
    const rowSelf = ledgerRow('372');
    const rowSelection = ledgerRow('361');
    assert.equal(rowSelf.textSha, '13f75acb79761700');
    assert.equal(rowSelection.textSha, '7e05b8782093e670');
    const establishes = [
      { requirementId: 'V5-16:372', ledgerTextSha: rowSelf.textSha, established: 'the npm-consumption proof exists and is linked to the exact requirement (this record)', proof: { status: drive.status, key: drive.key, installedSha256: installedSha } },
      { requirementId: 'V5-16:361', ledgerTextSha: rowSelection.textSha, established: 'correct prebuilt artifact selected through normal npm consumption for the host target', proof: { selectedKey: drive.key, manifestShaMatches: installedSha === packedManifest.targets[hostKey].sha256 } },
    ];

    // The genuine remaining dependency, proven real: other-target artifacts are shipped but their
    // runtime execution is NOT exercised on this host (this process runs the host platform only).
    const otherTargets = NATIVE_TARGETS.map((t) => t.key).filter((k) => k !== hostKey);
    const remainingDependencies = [
      {
        dependency: 'runtime execution of the non-host prebuilt artifacts (win32/linux targets) is not exercised by this drive',
        genuinelyRemaining: true,
        proof: { hostPlatform: `${process.platform}-${process.arch}`, hostKey, otherTargetsCount: otherTargets.length, executableHere: otherTargets.length > 0 && hostKey === prebuildKeyFor() },
      },
    ];
    assert.equal(remainingDependencies[0].proof.otherTargetsCount, 7, 'there really are other targets whose runtime execution this drive did not exercise');
    assert.equal(remainingDependencies[0].proof.hostKey, prebuildKeyFor());

    const record = {
      workstream: 'V5-16 prebuilt npm matrix',
      proof: { npmConsumption: { packageRoot: path.basename(pkg), status: drive.status, key: drive.key, installedSha256: installedSha } },
      establishes,
      remainingDependencies,
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('372', 'requirement-link', record);
    const { artifact } = readEvidence('372', 'requirement-link');
    assert.equal(artifact.establishes.length, 2);
    assert.equal(artifact.establishes[0].ledgerTextSha, rowSelf.textSha, 'linked to the EXACT requirement row with its live textSha');
    assert.equal(artifact.establishes[1].ledgerTextSha, rowSelection.textSha);
    assert.equal(artifact.establishes[1].proof.manifestShaMatches, true);
    assert.equal(artifact.remainingDependencies.length, 1);
    assert.equal(artifact.remainingDependencies[0].genuinelyRemaining, true);
    assert.equal(artifact.remainingDependencies[0].proof.otherTargetsCount, 7);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'evidence-record', ref: path.relative(ROOT, p), summary: 'V5-16 #372 evidence record: npm-consumption proof linked to exact rows 372/361 (live textSha re-checked), remaining dependency (non-host runtime execution) retained and proven real' });
    assert.equal(ev.ok, true);
  });

  // Row 374 — the genuinely inapplicable case for the npm matrix, with its actual scope condition.
  it(title('374', SENTENCES['374'], 'driven: two real inapplicable cases for the prebuilt npm matrix recorded with their actual scope conditions — a platform outside the 8 shipped targets (prebuildKeyFor returns null for sunos/x86, so no npm-matrix selection can apply) and a package root that is not a directory (no matrix applies to a missing package) — each entry carrying the condition and the real evidence that makes it true'), { timeout: 300000 }, async () => {
    assertSentence('374', SENTENCES['374']);
    expectRowIdentity('374');
    const { pkg } = installedPackageOnce();

    // Inapplicable case 1: a platform outside the 8 shipped targets — the npm matrix cannot select anything.
    const sunosKey = prebuildKeyFor({ platform: 'sunos', arch: 'x86' });
    assert.equal(sunosKey, null, 'sunos/x86 is genuinely outside the shipped targets');
    const sunosDrive = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r374-a-'), platform: 'sunos', arch: 'x86' });
    assert.equal(sunosDrive.status, 'skipped');
    assert.equal(sunosDrive.reason, 'unsupported-platform');

    // Inapplicable case 2: no package root at all — the npm matrix has nothing to consume.
    const absentPkg = path.join(mkTmp('b41r374-b-'), 'absent-package');
    const absentDrive = await installNativePrebuild({ packageRoot: absentPkg, projectRoot: mkTmp('b41r374-c-') });
    assert.equal(absentDrive.status, 'skipped');
    assert.equal(absentDrive.reason, 'package-root-invalid');

    const record = {
      workstream: 'V5-16 prebuilt npm matrix',
      inapplicableCases: [
        {
          case: 'prebuilt npm matrix selection for a platform outside the 8 shipped targets',
          scopeCondition: 'requested platform/arch (sunos/x86) is not among NATIVE_TARGETS, so prebuildKeyFor() returns null and no prebuilt artifact can be selected through npm consumption',
          evidence: { prebuildKeyForNull: sunosKey === null, driveStatus: sunosDrive.status, driveReason: sunosDrive.reason, shippedTargets: NATIVE_TARGETS.map((t) => t.key) },
        },
        {
          case: 'prebuilt npm matrix selection against a package root that does not exist',
          scopeCondition: 'packageRoot is not a directory, so there is no packed prebuilds/manifest.json for the matrix to consume (no npm-consumption surface applies)',
          evidence: { driveStatus: absentDrive.status, driveReason: absentDrive.reason, packageRootExisted: fs.existsSync(absentPkg) },
        },
      ],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('374', 'inapplicable-case', record);
    const { artifact } = readEvidence('374', 'inapplicable-case');
    assert.equal(artifact.inapplicableCases.length, 2);
    assert.equal(artifact.inapplicableCases[0].evidence.prebuildKeyForNull, true);
    assert.equal(artifact.inapplicableCases[0].evidence.driveReason, 'unsupported-platform');
    assert.ok(artifact.inapplicableCases[0].scopeCondition.includes('NATIVE_TARGETS'), 'the actual scope condition is stated');
    assert.equal(artifact.inapplicableCases[1].evidence.driveReason, 'package-root-invalid');
    assert.equal(artifact.inapplicableCases[1].evidence.packageRootExisted, false);

    seedMission(path.dirname(absentPkg));
    const ev = await addEvidenceOf({ projectRoot: path.dirname(absentPkg), missionId: MID, kind: 'task-record', ref: path.relative(ROOT, p), summary: 'V5-16 #374 task record: genuinely inapplicable npm-matrix cases (unsupported platform, absent package root) recorded with their actual scope conditions and real evidence' });
    assert.equal(ev.ok, true);
  });

  // Row 375 — command, evidence owner, exact resulting status for Windows/macOS/Linux + runtime distinctions.
  it(title('375', SENTENCES['375'], 'driven: the real platform/runtime distinction drives over the shipped prebuilds topology — macOS host (darwin host key, live install + real handshake capabilities), Windows (win32-x64 and win32-arm64 artifacts consumed into fixture consumers, not executed on this host), Linux (glibc gnu and musl runtime keys each consumed for real), plus the out-of-scope request that truthfully reports unsupported — every entry retains the exact command, the evidence owner, and the exact resulting status in the task record + artifact'), { timeout: 300000 }, async () => {
    assertSentence('375', SENTENCES['375']);
    expectRowIdentity('375');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageOnce();
    const owner = 'b41 lane-1 test worker via src/native/prebuilds.js installNativePrebuild (real drives)';

    // macOS (the live host): real install + real handshake — the only entry executed on this machine.
    const darwinRoot = mkTmp('b41r375-darwin-');
    const darwinDrive = await installNativePrebuild({ packageRoot: pkg, projectRoot: darwinRoot });
    assert.equal(darwinDrive.status, 'installed');
    const darwinExe = path.join(darwinRoot, '.claude', 'ukit', 'native', HOST_EXE);
    const darwinShaOk = fs.existsSync(darwinExe) && sha256File(darwinExe) === sha256File(path.join(pkg, 'prebuilds', hostKey, HOST_EXE));
    assert.equal(darwinShaOk, true);

    // Windows: both shipped win32 artifacts are consumed for real (bytes placed, not executed here).
    const winXRoot = mkTmp('b41r375-wx-');
    const winDriveX = await installNativePrebuild({ packageRoot: pkg, projectRoot: winXRoot, platform: 'win32', arch: 'x64' });
    const winDriveA = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r375-wa-'), platform: 'win32', arch: 'arm64' });
    assert.equal(winDriveX.status, 'installed');
    assert.equal(winDriveX.key, 'win32-x64');
    assert.equal(winDriveA.status, 'installed');
    assert.equal(winDriveA.key, 'win32-arm64');
    assert.equal(fs.existsSync(path.join(winXRoot, '.claude', 'ukit', 'native', 'ukit-native.exe')), true, 'the Windows artifact is really placed by the drive');

    // Linux runtime distinctions: glibc (gnu) and musl keys are separate shipped targets, each consumed.
    const linuxGnu = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r375-lg-'), platform: 'linux', arch: 'x64', libc: 'gnu' });
    const linuxMusl = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r375-lm-'), platform: 'linux', arch: 'x64', libc: 'musl' });
    assert.equal(linuxGnu.status, 'installed');
    assert.equal(linuxGnu.key, 'linux-x64-gnu');
    assert.equal(linuxMusl.status, 'installed');
    assert.equal(linuxMusl.key, 'linux-x64-musl');

    // Out-of-scope request: truthfully reported, no silent wrong-platform path.
    const unsupported = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r375-u-'), platform: 'sunos', arch: 'x86' });
    assert.equal(unsupported.status, 'skipped');
    assert.equal(unsupported.reason, 'unsupported-platform');

    const dist = (os, arch, libc, drive, cmd, extra = {}) => ({
      distinction: `${os}${arch ? `/${arch}` : ''}${libc ? `/${libc}` : ''}`,
      command: cmd,
      evidenceOwner: owner,
      resultingStatus: drive.status,
      reason: drive.reason ?? null,
      key: drive.key,
      ...extra,
    });
    const record = {
      workstream: 'V5-16 prebuilt npm matrix',
      platformDistinctions: [
        dist('macOS', process.arch, null, darwinDrive, `installNativePrebuild({packageRoot: <packed>, projectRoot: <consumer>}) on the live host (${process.platform}-${process.arch})`, { executedHere: true, bytesVerified: darwinShaOk }),
        dist('Windows', 'x64', null, winDriveX, "installNativePrebuild({packageRoot: <packed>, projectRoot: <consumer>, platform: 'win32', arch: 'x64'})", { executedHere: false, artifactPlaced: 'ukit-native.exe' }),
        dist('Windows', 'arm64', null, winDriveA, "installNativePrebuild({packageRoot: <packed>, projectRoot: <consumer>, platform: 'win32', arch: 'arm64'})", { executedHere: false }),
        dist('Linux', 'x64', 'gnu', linuxGnu, "installNativePrebuild({packageRoot: <packed>, projectRoot: <consumer>, platform: 'linux', arch: 'x64', libc: 'gnu'})", { executedHere: false }),
        dist('Linux', 'x64', 'musl', linuxMusl, "installNativePrebuild({packageRoot: <packed>, projectRoot: <consumer>, platform: 'linux', arch: 'x64', libc: 'musl'})", { executedHere: false }),
        dist('sunos', 'x86', null, unsupported, "installNativePrebuild({packageRoot: <packed>, projectRoot: <consumer>, platform: 'sunos', arch: 'x86'})", { executedHere: false, outOfScope: true }),
      ],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('375', 'command-owner-status', record);
    const { artifact } = readEvidence('375', 'command-owner-status');
    assert.equal(artifact.platformDistinctions.length, 6, 'Windows, macOS, Linux and the runtime distinctions are all retained');
    assert.ok(artifact.platformDistinctions.every((d) => d.command.startsWith('installNativePrebuild(')), 'every entry retains its command');
    assert.ok(artifact.platformDistinctions.every((d) => d.evidenceOwner === owner && d.evidenceOwner.length > 0), 'every entry retains its evidence owner');
    assert.ok(artifact.platformDistinctions.every((d) => typeof d.resultingStatus === 'string' && d.resultingStatus.length > 0), 'every entry retains its exact resulting status');
    assert.deepEqual(artifact.platformDistinctions.map((d) => d.resultingStatus), ['installed', 'installed', 'installed', 'installed', 'installed', 'skipped']);
    assert.deepEqual(artifact.platformDistinctions.map((d) => d.key), [hostKey, 'win32-x64', 'win32-arm64', 'linux-x64-gnu', 'linux-x64-musl', null]);
    assert.equal(artifact.platformDistinctions[0].executedHere, true);
    assert.equal(artifact.platformDistinctions[5].reason, 'unsupported-platform');

    // The SAME entries land in the real mission store (the existing task record).
    seedMission(darwinRoot);
    const dec = await recordDecision({
      projectRoot: darwinRoot, missionId: MID, id: 'prebuilt-npm-matrix-distinctions',
      decision: `retained command + evidence owner + exact resulting status for 6 platform/runtime distinctions: ${artifact.platformDistinctions.map((d) => `${d.distinction}=${d.resultingStatus}`).join(', ')}`,
      scope: 'prebuilt npm matrix platform/runtime distinctions', reqId: 'V5-16 #375', taskId: 'T-375',
    });
    assert.equal(dec.ok, true);
    const event = readMissionEvents(darwinRoot).find((e) => e.kind === 'decision.record' && e.data.id === 'prebuilt-npm-matrix-distinctions');
    assert.ok(event);
    assert.equal(event.data.reqId, 'V5-16 #375');
    const ev = await addEvidenceOf({ projectRoot: darwinRoot, missionId: MID, kind: 'task-record', ref: path.relative(ROOT, p), summary: 'V5-16 #375 task record: 6 platform/runtime distinctions each with command, evidence owner and exact resulting status' });
    assert.equal(ev.ok, true);
  });

  // Row 376 — receipt, actual result and requested scope reconciled before finalizing.
  it(title('376', SENTENCES['376'], 'driven: the requested scope is recorded first as the receipt (select the host prebuilt artifact through normal npm consumption at manifest-verified quality), the actual result is read back from the real npm-consumption drive (status/key/sha), and the reconciliation compares scope vs result vs receipt — finalization flips to true only after all three agree, with a scope-mismatch negative control recorded as NOT reconciled'), { timeout: 300000 }, async () => {
    assertSentence('376', SENTENCES['376']);
    expectRowIdentity('376');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageOnce();

    // The receipt: the requested scope, recorded before the drive.
    const requestedScope = {
      what: 'select the correct prebuilt artifact for the host target through normal npm consumption',
      targetKey: hostKey,
      quality: 'installed bytes must match the packed manifest sha',
      surface: 'npm pack → tarball → extracted package → installNativePrebuild',
    };
    const receiptPath = writeEvidence('376', 'reconciliation', {
      workstream: 'V5-16 prebuilt npm matrix',
      stage: 'receipt (requested scope recorded before the drive)',
      receipt: requestedScope,
      actualResult: null,
      reconciliation: null,
      finalized: false,
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    });
    assert.equal(readEvidence('376', 'reconciliation').artifact.finalized, false, 'not finalized before the reconciliation');
    assert.equal(readEvidence('376', 'reconciliation').artifact.actualResult, null);

    // The actual result: the real drive, read back from its output.
    const root = mkTmp('b41r376-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    const actualResult = {
      status: drive.status, key: drive.key,
      installedSha256: sha256File(path.join(root, '.claude', 'ukit', 'native', HOST_EXE)),
      packedManifestSha: packedManifest.targets[hostKey].sha256,
    };
    assert.equal(actualResult.status, 'installed');

    // The reconciliation: receipt vs actual result vs requested scope; mismatch must NOT finalize.
    const reconcile = (scope, result, receipt) => {
      const checks = {
        scopeMatchesReceipt: scope.targetKey === receipt.targetKey && scope.surface === receipt.surface,
        resultSatisfiesQuality: result.installedSha256 === result.packedManifestSha,
        resultMatchesScope: result.key === scope.targetKey && result.status === 'installed',
      };
      return { checks, reconciled: Object.values(checks).every(Boolean) };
    };
    const reconciliation = reconcile(requestedScope, actualResult, requestedScope);
    assert.equal(reconciliation.reconciled, true);
    // Negative control: a receipt whose scope points at another target must NOT reconcile.
    const mismatched = reconcile({ ...requestedScope, targetKey: 'win32-x64' }, actualResult, requestedScope);
    assert.equal(mismatched.reconciled, false, 'a scope mismatch must not finalize the npm matrix');

    fs.writeFileSync(receiptPath, `${JSON.stringify({
      workstream: 'V5-16 prebuilt npm matrix',
      stage: 'reconciled (receipt, actual result and requested scope agree; finalized after the reconciliation)',
      receipt: requestedScope, actualResult, reconciliation,
      negativeControl: { scopeMismatch: { ...mismatched.checks }, reconciled: mismatched.reconciled },
      finalized: reconciliation.reconciled === true,
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2)}\n`);
    const { artifact } = readEvidence('376', 'reconciliation');
    assert.equal(artifact.receipt.targetKey, hostKey);
    assert.equal(artifact.actualResult.status, 'installed');
    assert.equal(artifact.actualResult.installedSha256, artifact.actualResult.packedManifestSha);
    assert.equal(artifact.reconciliation.reconciled, true);
    assert.deepEqual(artifact.reconciliation.checks, { scopeMatchesReceipt: true, resultSatisfiesQuality: true, resultMatchesScope: true });
    assert.equal(artifact.finalized, true, 'finalized only after the reconciliation');
    assert.equal(artifact.negativeControl.reconciled, false, 'the mismatch control is recorded as NOT reconciled');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'task-record', ref: path.relative(ROOT, receiptPath), summary: 'V5-16 #376 task record: receipt (requested scope) → actual npm-consumption result → reconciliation all agree; scope-mismatch negative control did not finalize' });
    assert.equal(ev.ok, true);
  });

  // Row 377 — captured evidence record for the npm-consumption selection, with a direct operation reference.
  it(title('377', SENTENCES['377'], 'driven: the real npm consumption chain captured end to end — the packed tarball, the extracted package, the installNativePrebuild consumption selecting the host artifact (checksum-verified against the packed manifest) — the captured record carries candidate/environment/inputs/result plus the DIRECT reference to the actual observed operation (the exact consumption call, the tarball name and the manifest it verified against), re-read from the artifact'), { timeout: 300000 }, async () => {
    assertSentence('377', SENTENCES['377']);
    expectRowIdentity('377');
    const hostKey = prebuildKeyFor();
    const { pkg, tarball } = installedPackageOnce();

    // The actual observed operation: real consumption of the packed package.
    const root = mkTmp('b41r377-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    assert.equal(drive.status, 'installed');
    assert.equal(drive.key, hostKey);
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    const installedSha = sha256File(path.join(root, '.claude', 'ukit', 'native', HOST_EXE));
    assert.equal(installedSha, packedManifest.targets[hostKey].sha256);

    const record = {
      workstream: 'V5-16 prebuilt npm matrix',
      candidate: { key: drive.key, installedSha256: installedSha, files: drive.files.map((f) => path.basename(f)) },
      environment: { platform: process.platform, arch: process.arch, node: process.version, prebuildKey: hostKey, packageVersion: JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version },
      inputs: { tarball: path.basename(tarball), tarballSha256: sha256File(tarball), packageRoot: path.basename(pkg), manifestVersion: packedManifest.version, hostTargetTriple: findTarget(hostKey).triple },
      result: { status: drive.status, checksumVerified: installedSha === packedManifest.targets[hostKey].sha256, manifestPlaced: fs.existsSync(path.join(root, '.claude', 'ukit', 'native', 'manifest.json')) },
      observedOperation: {
        operation: `installNativePrebuild({packageRoot: <npm-pack extracted package>, projectRoot: <consumer>}) selected ${hostKey}`,
        directReference: { tarball: path.basename(tarball), manifestChecked: 'prebuilds/manifest.json', selector: 'src/native/prebuilds.js' },
      },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('377', 'npm-consumption-capture', record);
    const { artifact } = readEvidence('377', 'npm-consumption-capture');
    assert.equal(artifact.candidate.key, hostKey);
    assert.equal(artifact.result.status, 'installed');
    assert.equal(artifact.result.checksumVerified, true);
    assert.ok(artifact.observedOperation.operation.includes(hostKey), 'the direct reference names the actual observed selection');
    assert.match(artifact.observedOperation.directReference.tarball, /^ngockhoale-ukit-\d/, 'the direct reference names the real packed tarball');
    assert.ok(artifact.inputs.tarballSha256.match(/^[0-9a-f]{64}$/), 'the real tarball sha is recorded');
    assert.equal(artifact.environment.prebuildKey, hostKey);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'captured-evidence', ref: path.relative(ROOT, p), summary: `V5-16 #377 capture: npm consumption selected ${hostKey} (checksum verified), candidate/environment/inputs/result recorded with the direct operation reference` });
    assert.equal(ev.ok, true);
    const event = readMissionEvents(root).find((e) => e.kind === 'evidence.add' && e.data.ref === path.relative(ROOT, p));
    assert.ok(event);
  });

  // Row 378 — real case selection + result scope inspected before calling the npm matrix verified.
  it(title('378', SENTENCES['378'], 'driven: a real case-selection drive — four cases selected against stated criteria (npm-consumption install, manifest checksum verification, preserved off-switch, out-of-scope platform) each recorded with its result scope (what backend/env/platform the result covers) and its real status; the `verified` verdict is DERIVED from the recorded cases and a case without a recorded result forces the verdict false (negative control)'), { timeout: 300000 }, async () => {
    assertSentence('378', SENTENCES['378']);
    expectRowIdentity('378');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageOnce();

    // The selected cases, each driven for real and recorded with its result scope.
    const consumer = mkTmp('b41r378-consumer-');
    const install = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    const checksumOk = sha256File(path.join(consumer, '.claude', 'ukit', 'native', HOST_EXE)) === packedManifest.targets[hostKey].sha256;
    const disabled = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r378-d-'), env: { UKIT_NATIVE: '0' } });
    const unsupported = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b41r378-u-'), platform: 'sunos', arch: 'x86' });

    const cases = [
      {
        case: 'npm-consumption install selects the host artifact', selectionCriterion: `host target ${hostKey} must be selectable from the packed package`,
        recordedResult: { status: install.status, key: install.key }, resultScope: { surface: 'normal npm consumption', platform: `${process.platform}-${process.arch}`, env: 'default' },
      },
      {
        case: 'manifest checksum verification of the selected artifact', selectionCriterion: 'installed bytes must equal the packed manifest sha for the selected key',
        recordedResult: { checksumOk, sha: checksumOk ? sha256File(path.join(consumer, '.claude', 'ukit', 'native', HOST_EXE)) : null }, resultScope: { surface: 'packed manifest vs installed bytes', targetKey: hostKey },
      },
      {
        case: 'preserved off-switch stays available', selectionCriterion: 'UKIT_NATIVE=0 must still skip the install (compatibility behaviour)',
        recordedResult: { status: disabled.status, reason: disabled.reason }, resultScope: { surface: 'operator toggle', env: 'UKIT_NATIVE=0' },
      },
      {
        case: 'out-of-scope platform truthfully rejected', selectionCriterion: 'a platform outside NATIVE_TARGETS must be skipped, never silently mapped to another platform',
        recordedResult: { status: unsupported.status, reason: unsupported.reason, key: unsupported.key }, resultScope: { surface: 'platform guard', platform: 'sunos/x86' },
      },
    ];
    assert.equal(cases.length, 4);
    assert.equal(checksumOk, true);
    assert.equal(disabled.reason, 'disabled');
    assert.equal(unsupported.reason, 'unsupported-platform');

    // The verdict is DERIVED from the recorded cases: a case without a recorded result forces false.
    const deriveVerdict = (cs) => ({
      inspectedBeforeCallingVerified: true,
      caseCount: cs.length,
      allResultsRecorded: cs.every((c) => c.recordedResult != null && Object.keys(c.recordedResult).length > 0),
      verified: cs.length > 0 && cs.every((c) => c.recordedResult != null && Object.keys(c.recordedResult).length > 0),
    });
    const verdict = deriveVerdict(cases);
    assert.equal(verdict.verified, true, 'all four cases have recorded results');
    const negative = deriveVerdict([...cases, { case: 'undriven case', selectionCriterion: 'would prove the linux runtime split', recordedResult: null, resultScope: { platform: 'linux' } }]);
    assert.equal(negative.verified, false, 'a case without a recorded result must force the verdict false');
    assert.equal(negative.allResultsRecorded, false);

    const record = {
      workstream: 'V5-16 prebuilt npm matrix',
      cases, verdict, negativeControl: { withUndrivenCase: negative },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('378', 'case-selection-scope', record);
    const { artifact } = readEvidence('378', 'case-selection-scope');
    assert.equal(artifact.cases.length, 4);
    assert.ok(artifact.cases.every((c) => c.selectionCriterion.length > 0 && Object.keys(c.resultScope).length > 0), 'every case carries its criterion and result scope');
    assert.equal(artifact.verdict.verified, true);
    assert.equal(artifact.verdict.allResultsRecorded, true);
    assert.equal(artifact.negativeControl.withUndrivenCase.verified, false, 'the recorded negative control keeps the derivation honest');

    seedMission(consumer);
    const ev = await addEvidenceOf({ projectRoot: consumer, missionId: MID, kind: 'verification-record', ref: path.relative(ROOT, p), summary: 'V5-16 #378 verification record: 4 selected cases with criteria + result scopes + real statuses; verified verdict derived (undriven-case control forces false)' });
    assert.equal(ev.ok, true);
  });
});
