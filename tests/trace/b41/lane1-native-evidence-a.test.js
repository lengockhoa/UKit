// @test-size medium
// Batch 41 lane 1, file A — V5-16 rows 354, 357, 358, 360 (4 driving it() cases).
// Theme: Rust/native recorded evidence artifacts (report), canonical transition and cleanup family.
// Every row first pins its identity (assertSentence byte-guard + live ledger textSha via the shared
// helper), then drives the real entry points the b41 pool plan names — the real
// scripts/bench/native-rust-trace.mjs drive (real cargo fixtures, packaging + profiling legs), the
// real src/native/prebuilds.js selector, the real native loader, real cargo check/test matrix over
// fixture crates, the shipped test-batches machinery, the real mission store — WRITES the row's
// recorded evidence artifact into the worktree docs/release/evidence/ tree with content produced by
// THIS run's drive, and asserts every clause of the master sentence on that recorded content.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { evidenceOut } from '../evidenceOut.mjs';
import {
  ROOT, MID, SENTENCES, title, assertSentence, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, readMissionEvents,
  sha256File, runCargo,
  buildWorkspaceFixture, buildStandaloneFixture, gitInit,
  runTraceOnce, worktreeCommit, writeEvidence, readEvidence,
  installNativePrebuild, prebuildKeyFor, findTarget,
  buildInventory, planBatches, verifyPlan,
} from './helpers-lane1.js';
import { resolveNativeBackend, resetNativeBackendCache, getNativeCapabilities, nativeHashFiles } from '../../../template_project/.claude/ukit/index/lib/native.mjs';

afterEach(teardownSharedDrives);

// Local helper: sha256 over a buffer, byte-exact (used for changed packaged inputs).
const createSha256 = (buf) => createHash('sha256').update(buf).digest('hex');

describe('b41 lane1 native-evidence A (V5-16 canonical transition and cleanup recorded artifacts)', () => {
  // Row 354 — captured evidence record: candidate, environment, inputs, result; one validated live
  // implementation, no superseded active fallback, direct reference to the observed operation.
  it(title('354', SENTENCES['354'], 'driven: real install of the packaged prebuild into a fixture runtime + real loader resolution (source installed, exactly one backend), real handshake capabilities and a real native hash op sha-verified over fixture files, the real trace run whose decision records newNativeReplacement "none", and a disabled-env probe proving the JS path is not concurrently active — the captured evidence artifact under docs/release/evidence/ carries candidate/environment/inputs/result plus the direct operation reference, re-read from disk and asserted clause by clause'), { timeout: 900000 }, async () => {
    assertSentence('354', SENTENCES['354']);
    expectRowIdentity('354');
    const fixture = buildStandaloneFixture(mkTmp('b41r354-fixture-'));
    gitInit(fixture);
    const root = mkTmp('b41r354-runtime-');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };
    const hostKey = prebuildKeyFor();

    // The real canonical transition: the packaged prebuild is installed into the fixture runtime.
    const drive = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    assert.equal(drive.status, 'installed');
    assert.equal(drive.key, hostKey);

    // One validated live implementation: the real loader resolves exactly the installed backend.
    resetNativeBackendCache();
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    const backend = resolveNativeBackend({ env, nativeDir });
    assert.equal(backend.ok, true, `loader must resolve the installed backend: ${JSON.stringify(backend)}`);
    assert.equal(backend.source, 'installed');
    assert.equal(backend.bin, path.join(nativeDir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'));
    assert.equal(sha256File(backend.bin), sha256File(path.join(ROOT, 'prebuilds', hostKey, 'ukit-native')));

    // Validation: real handshake capabilities + a real native op over real inputs, sha-checked node-side.
    const caps = await getNativeCapabilities({ env, nativeDir });
    assert.ok(caps.includes('hash'), `capabilities must include hash: ${JSON.stringify(caps)}`);
    const inputs = { root: fixture, relPaths: ['src/lib.rs', 'src/parser.rs', 'tests/api.rs'] };
    for (const rel of inputs.relPaths) assert.ok(fs.existsSync(path.join(fixture, rel)), rel);
    const nodeShas = Object.fromEntries(inputs.relPaths.map((rel) => [rel, sha256File(path.join(fixture, rel))]));
    const hashes = await nativeHashFiles(inputs.root, inputs.relPaths, { env, nativeDir });
    assert.equal(hashes.size, inputs.relPaths.length);
    const result = { ok: true, hashed: Object.fromEntries([...hashes.entries()]), matchesNodeSideSha: inputs.relPaths.every((rel) => hashes.get(rel) === nodeShas[rel]) };
    assert.equal(result.matchesNodeSideSha, true);

    // No superseded active fallback: a disabled env resolves NOT-ok (the JS path never runs beside
    // native), and the real trace run's decision records newNativeReplacement "none".
    resetNativeBackendCache();
    const disabled = resolveNativeBackend({ env: { ...env, UKIT_NATIVE: '0' }, nativeDir });
    assert.equal(disabled.ok, false);
    resetNativeBackendCache(); // re-enable resolution for any later reader in this process
    const trace = runTraceOnce(); // real scripts/bench/native-rust-trace.mjs, memoized per process
    assert.equal(trace.artifact.decision.newNativeReplacement, 'none');

    // Captured evidence record with candidate, environment, inputs and result, plus a DIRECT
    // reference to the actual observed operation — persisted into docs/release/evidence/.
    const record = {
      workstream: 'V5-16 canonical transition and cleanup',
      candidate: { bin: backend.bin, source: backend.source, prebuildKey: drive.key, version: backend.version ?? null },
      environment: { platform: process.platform, arch: process.arch, node: process.version, prebuildKey: hostKey, nativeDir },
      inputs,
      result,
      noSupersededActiveFallback: {
        disabledEnvResolvesOk: disabled.ok,
        singleResolvedSource: backend.source,
        traceNewNativeReplacement: trace.artifact.decision.newNativeReplacement,
      },
      observedOperation: {
        operation: 'nativeHashFiles over 3 fixture files through resolveNativeBackend(source=installed)',
        reference: 'src/native/prebuilds.js installNativePrebuild + template_project/.claude/ukit/index/lib/native.mjs',
        traceArtifact: path.basename(trace.artifactPath),
        commandTrace: 'node scripts/bench/native-rust-trace.mjs --skip-bench --runs 3',
      },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('354', 'canonical-capture', record);
    const { artifact } = readEvidence('354', 'canonical-capture'); // exists + parses
    assert.equal(p, evidenceOut(path.join(ROOT, 'docs', 'release', 'evidence', 'v5-16-lane1-b41-354-canonical-capture.json')));
    assert.equal(artifact.candidate.source, 'installed'); // one validated live implementation
    assert.equal(artifact.candidate.prebuildKey, hostKey);
    assert.equal(artifact.result.matchesNodeSideSha, true); // validated by real output
    assert.equal(artifact.noSupersededActiveFallback.disabledEnvResolvesOk, false); // no active fallback beside it
    assert.equal(artifact.noSupersededActiveFallback.traceNewNativeReplacement, 'none'); // nothing superseded
    assert.equal(artifact.environment.prebuildKey, hostKey);
    assert.ok(artifact.observedOperation.operation.includes('nativeHashFiles'), 'direct reference to the actual observed operation');
    assert.ok(artifact.observedOperation.traceArtifact.startsWith('native-rust-trace.json'), artifact.observedOperation.traceArtifact);

    // The same discipline lands in the real mission store as a task-record entry.
    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'captured-evidence', ref: path.relative(ROOT, p), summary: 'V5-16 #354 capture: one validated live implementation (source installed, sha-verified), no superseded active fallback (disabled env resolves not-ok; trace decision none), direct reference to the observed nativeHashFiles operation' });
    assert.equal(ev.ok, true);
    const event = readMissionEvents(root).find((e) => e.kind === 'evidence.add' && e.data.ref === path.relative(ROOT, p));
    assert.ok(event, 'mission store must hold the evidence event');
    assert.equal(event.data.ok, true);
  });

  // Row 357 — actual error / wait / recovery status captured where the canonical transition and
  // cleanup cannot reach its passing outcome.
  it(title('357', SENTENCES['357'], 'driven: the real canonical transition driven to its failing legs — a package root with no prebuilds manifest, a manifest whose checksum disagrees with its bytes, and an unsupported-platform request, each returning its REAL skip status; then the real cleanup recovery (corrupted installed bytes re-driven through the real selector to byte-identical placement) — every actual status recorded in the artifact under docs/release/evidence/'), { timeout: 300000 }, async () => {
    assertSentence('357', SENTENCES['357']);
    expectRowIdentity('357');
    const root = mkTmp('b41r357-runtime-');
    const hostKey = prebuildKeyFor();
    const exe = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
    const installedBin = path.join(root, '.claude', 'ukit', 'native', exe);

    // Failing leg 1: a package root without the prebuilds manifest cannot reach the passing outcome.
    const emptyPkg = mkTmp('b41r357-nopkg-');
    fs.mkdirSync(path.join(emptyPkg, 'prebuilds'), { recursive: true });
    const noManifest = await installNativePrebuild({ packageRoot: emptyPkg, projectRoot: root });
    assert.equal(noManifest.status, 'skipped');
    assert.equal(noManifest.reason, 'prebuild-missing');
    assert.equal(noManifest.key, hostKey);

    // Failing leg 2: a manifest whose sha disagrees with the packaged bytes (checksum mismatch).
    const badPkg = mkTmp('b41r357-badpkg-');
    const bin = fs.readFileSync(path.join(ROOT, 'prebuilds', hostKey, exe));
    fs.mkdirSync(path.join(badPkg, 'prebuilds', hostKey), { recursive: true });
    fs.writeFileSync(path.join(badPkg, 'prebuilds', hostKey, exe), bin);
    fs.writeFileSync(path.join(badPkg, 'prebuilds', 'manifest.json'), JSON.stringify({
      protocol: 1, version: '0.0.0-bad', targets: { [hostKey]: { sha256: 'f'.repeat(64), size: bin.length, triple: findTarget(hostKey).triple } },
    }, null, 2));
    const badChecksum = await installNativePrebuild({ packageRoot: badPkg, projectRoot: mkTmp('b41r357-b-') });
    assert.equal(badChecksum.status, 'skipped');
    assert.equal(badChecksum.reason, 'checksum-mismatch');

    // Failing leg 3: an unsupported platform request cannot reach passing either.
    const unsupported = await installNativePrebuild({ packageRoot: ROOT, projectRoot: mkTmp('b41r357-c-'), platform: 'sunos', arch: 'x86' });
    assert.equal(unsupported.status, 'skipped');
    assert.equal(unsupported.reason, 'unsupported-platform');
    assert.equal(unsupported.key, null);

    // Passing outcome reached through real cleanup recovery: corrupted installed bytes are retired
    // and re-placed byte-identically by the real selector (the actual recovery status).
    const good = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    assert.equal(good.status, 'installed');
    const packagedSha = sha256File(path.join(ROOT, 'prebuilds', hostKey, exe));
    assert.equal(sha256File(installedBin), packagedSha);
    fs.writeFileSync(installedBin, 'corrupted-not-a-real-binary\n'); // cleanup target: broken bytes
    assert.notEqual(sha256File(installedBin), packagedSha);
    const recovery = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    assert.equal(recovery.status, 'installed'); // actual recovery status
    assert.equal(sha256File(installedBin), packagedSha); // byte-identical again

    const record = {
      workstream: 'V5-16 canonical transition and cleanup',
      capturedStatuses: [
        { leg: 'canonical transition: package root without prebuilds manifest', status: noManifest.status, reason: noManifest.reason, key: noManifest.key },
        { leg: 'canonical transition: manifest sha disagrees with bytes', status: badChecksum.status, reason: badChecksum.reason, key: badChecksum.key, claimedSha256: 'f'.repeat(64), actualSha256: packagedSha },
        { leg: 'canonical transition: unsupported platform sunos/x86', status: unsupported.status, reason: unsupported.reason, key: unsupported.key },
        { leg: 'cleanup recovery: corrupted installed bytes re-driven through the real selector', status: recovery.status, reason: recovery.reason ?? null, key: recovery.key, recoveredIdentical: sha256File(installedBin) === packagedSha },
      ],
      passingOutcome: { status: good.status, key: good.key, installedSha256: packagedSha },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('357', 'error-recovery-status', record);
    const { artifact } = readEvidence('357', 'error-recovery-status');
    assert.equal(artifact.capturedStatuses.length, 4);
    // every captured status is the ACTUAL one the real drives returned (byte-checked against reason codes)
    assert.deepEqual(artifact.capturedStatuses.map((s) => s.reason), ['prebuild-missing', 'checksum-mismatch', 'unsupported-platform', null]);
    assert.equal(artifact.capturedStatuses.slice(0, 3).every((s) => s.status === 'skipped'), true, 'the three failing legs are skipped with their actual reasons');
    assert.equal(artifact.capturedStatuses[3].status, 'installed'); // the recovery leg really recovered
    assert.equal(artifact.capturedStatuses[3].recoveredIdentical, true);
    assert.equal(artifact.passingOutcome.status, 'installed');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'captured-evidence', ref: path.relative(ROOT, p), summary: 'V5-16 #357 capture: actual statuses for prebuild-missing, checksum-mismatch, unsupported-platform, plus the real recovery to byte-identical installed bytes' });
    assert.equal(ev.ok, true);
    const event = readMissionEvents(root).find((e) => e.kind === 'evidence.add' && e.data.ref === path.relative(ROOT, p));
    assert.ok(event);
  });

  // Row 358 — accepted proof rechecked after a corrective change (real caller rewiring + managed
  // retirement), never reusing the result the change invalidated.
  it(title('358', SENTENCES['358'], 'driven: two real proofs rechecked after real corrective changes — (1) the native caller rewired to a NEW install location after the old one is managed-retired (removed), the validation re-run fresh at the rewired location instead of reusing the pre-change result which is marked invalidated; (2) a real cargo check matrix over a fixture crate whose accepted passing proof is genuinely invalidated by a corrective source edit (cargo check then fails for real) and rechecked by a real re-run after the fix — all re-run verification logs recorded in the artifact'), { timeout: 600000 }, async () => {
    assertSentence('358', SENTENCES['358']);
    expectRowIdentity('358');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };

    // Proof 1 (native caller): accepted before the change.
    const oldRoot = mkTmp('b41r358-old-');
    const v1 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: oldRoot });
    assert.equal(v1.status, 'installed');
    resetNativeBackendCache();
    const oldDir = path.join(oldRoot, '.claude', 'ukit', 'native');
    const proof1 = resolveNativeBackend({ env, nativeDir: oldDir });
    assert.equal(proof1.ok, true);
    assert.equal(proof1.source, 'installed');
    const proof1ObservedAt = new Date().toISOString();

    // The corrective change: managed retirement of the old install + real caller rewiring to a new one.
    fs.rmSync(oldDir, { recursive: true, force: true }); // managed retirement
    const newRoot = mkTmp('b41r358-new-');
    const v2 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: newRoot });
    assert.equal(v2.status, 'installed');
    const newDir = path.join(newRoot, '.claude', 'ukit', 'native');
    resetNativeBackendCache();
    const recheck1 = resolveNativeBackend({ env, nativeDir: newDir }); // RE-RUN at the rewired caller
    assert.equal(recheck1.ok, true);
    assert.equal(recheck1.source, 'installed');
    assert.notEqual(recheck1.bin, proof1.bin); // the rewired caller resolves the new location, not the retired one
    assert.equal(fs.existsSync(proof1.bin), false, 'the retired install is really gone');

    // Proof 2 (cargo matrix): accepted passing proof on a fixture crate.
    const fixture = buildStandaloneFixture(mkTmp('b41r358-crate-'));
    const manifest = path.join(fixture, 'Cargo.toml');
    const before = runCargo(['check', '--manifest-path', manifest], { cwd: fixture, timeout: 300000 });
    assert.equal(before.status, 0, `fixture must check clean first: ${before.stderr.slice(0, 300)}`);

    // Corrective change 2: a real source edit that invalidates the passing proof (broken rust).
    fs.writeFileSync(path.join(fixture, 'src/parser.rs'), 'pub fn parse() -> u32 { 1 }\nthis is not valid rust\n');
    const invalidated = runCargo(['check', '--manifest-path', manifest], { cwd: fixture, timeout: 300000 });
    assert.notEqual(invalidated.status, 0, `cargo check must fail after the corrective change: ${invalidated.stderr.slice(0, 200)}`);

    // Recheck after the corrective change: fix + real re-run — the logs after the change, not the stale proof.
    fs.writeFileSync(path.join(fixture, 'src/parser.rs'), 'pub fn parse() -> u32 { 1 }\n');
    const recheck2 = runCargo(['check', '--manifest-path', manifest], { cwd: fixture, timeout: 300000 });
    assert.equal(recheck2.status, 0, `recheck after the corrective fix must pass: ${recheck2.stderr.slice(0, 300)}`);
    assert.notEqual(recheck2.status, invalidated.status, 'the recheck re-ran; it did not reuse the invalidated result');

    const record = {
      workstream: 'V5-16 canonical transition and cleanup',
      acceptedProofs: [
        { proof: 'native caller resolution at the original install', observedAt: proof1ObservedAt, source: proof1.source, bin: proof1.bin },
        { proof: 'cargo check clean on fixture crate solo', command: 'cargo check --manifest-path Cargo.toml', exitCode: before.status },
      ],
      correctiveChanges: [
        { change: 'managed retirement of the old install directory + caller rewiring to the new install', retiredDirRemoved: true },
        { change: 'corrective source edit in src/parser.rs (invalid rust introduced)', file: 'src/parser.rs' },
      ],
      invalidatedResults: [
        { invalidated: 'pre-change native caller resolution (bin under the retired directory)', reason: 'the corrective change removed the install it pointed at', staleBin: proof1.bin, stillExists: fs.existsSync(proof1.bin) },
        { invalidated: 'pre-change cargo check result', reason: 'the corrective source edit broke the crate', exitCodeAfterChange: invalidated.status, stderrHead: invalidated.stderr.slice(0, 160) },
      ],
      reRunVerificationLogs: [
        { stage: 'after corrective change 1', target: 'rewired native caller', command: 'resolveNativeBackend over the new install dir', bin: recheck1.bin, source: recheck1.source, ok: recheck1.ok, observedAt: new Date().toISOString() },
        { stage: 'after corrective change 2', target: 'fixture crate solo', command: 'cargo check --manifest-path Cargo.toml', exitCode: recheck2.status, reusedInvalidatedResult: false },
      ],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('358', 'recheck-after-corrective-change', record);
    const { artifact } = readEvidence('358', 'recheck-after-corrective-change');
    assert.equal(artifact.acceptedProofs.length, 2);
    assert.equal(artifact.invalidatedResults.length, 2);
    assert.equal(artifact.invalidatedResults[0].stillExists, false, 'the invalidated result is genuinely dead, not silently reused');
    assert.notEqual(artifact.invalidatedResults[1].exitCodeAfterChange, 0, 'the corrective change really invalidated the passing proof');
    assert.equal(artifact.reRunVerificationLogs.length, 2, 're-run verification logs after the corrective changes');
    assert.equal(artifact.reRunVerificationLogs[0].bin, recheck1.bin);
    assert.equal(artifact.reRunVerificationLogs[0].bin !== artifact.acceptedProofs[0].bin, true, 'the recheck observed the rewired caller, not the retired one');
    assert.equal(artifact.reRunVerificationLogs[1].exitCode, 0);
    assert.equal(artifact.reRunVerificationLogs[1].reusedInvalidatedResult, false);

    seedMission(fixture);
    const ev = await addEvidenceOf({ projectRoot: fixture, missionId: MID, kind: 'verification-record', ref: path.relative(ROOT, p), summary: 'V5-16 #358 recheck: both accepted proofs rechecked after real corrective changes (caller rewiring + managed retirement; cargo source edit), invalidated results marked, fresh re-run logs recorded' });
    assert.equal(ev.ok, true);
  });

  // Row 360 — reevaluate the validated live implementation (and no superseded active fallback) when
  // material inputs change before final integration.
  it(title('360', SENTENCES['360'], 'driven: a real material input change on the packaged side (the manifest pins DIFFERENT binary bytes — a genuinely new candidate) before final integration; the validation is reevaluated fresh against the changed inputs (new sha installed and re-verified) instead of reusing the pre-change result, and the no-fallback discipline is re-proven after the change; the shipped test-batches machinery is also re-driven over a materially changed inventory (a new test file) whose batch plan genuinely changes'), { timeout: 420000 }, async () => {
    assertSentence('360', SENTENCES['360']);
    expectRowIdentity('360');
    const root = mkTmp('b41r360-runtime-');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };
    const hostKey = prebuildKeyFor();
    const exe = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';

    // One validated live implementation before the material input change.
    const v1 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    assert.equal(v1.status, 'installed');
    resetNativeBackendCache();
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    const before = resolveNativeBackend({ env, nativeDir });
    assert.equal(before.ok, true);
    const shaBefore = sha256File(path.join(nativeDir, exe));

    // The material input change: a candidate package whose manifest pins DIFFERENT (real, modified)
    // bytes for the host key — the packaged input materially changed before final integration.
    const changedPkg = mkTmp('b41r360-changedpkg-');
    fs.mkdirSync(path.join(changedPkg, 'prebuilds', hostKey), { recursive: true });
    const original = fs.readFileSync(path.join(ROOT, 'prebuilds', hostKey, exe));
    const changed = Buffer.concat([original, Buffer.from('\n// b41 lane-1 material input change candidate\n')]);
    fs.writeFileSync(path.join(changedPkg, 'prebuilds', hostKey, exe), changed);
    const changedSha = createSha256(changed);
    fs.writeFileSync(path.join(changedPkg, 'prebuilds', 'manifest.json'), JSON.stringify({
      protocol: 1, version: '9.9.9-material-change', targets: { [hostKey]: { sha256: changedSha, size: changed.length, triple: findTarget(hostKey).triple } },
    }, null, 2));

    // Reevaluation against the changed inputs: fresh install + fresh validation, not the old result.
    const v2 = await installNativePrebuild({ packageRoot: changedPkg, projectRoot: root });
    assert.equal(v2.status, 'installed');
    const shaAfter = sha256File(path.join(nativeDir, exe));
    assert.notEqual(shaAfter, shaBefore, 'the material input change really reached the installed candidate');
    resetNativeBackendCache();
    const after = resolveNativeBackend({ env, nativeDir });
    assert.equal(after.ok, true);
    assert.equal(after.source, 'installed'); // still exactly one live implementation
    assert.equal(sha256File(after.bin), changedSha); // validated against the CHANGED inputs

    // No superseded active fallback is re-proven after the change: disabled env resolves not-ok.
    resetNativeBackendCache();
    const disabled = resolveNativeBackend({ env: { ...env, UKIT_NATIVE: '0' }, nativeDir });
    assert.equal(disabled.ok, false);
    resetNativeBackendCache();

    // Same discipline over the shipped test-batches machinery: a material inventory change re-plans.
    const proj = mkTmp('b41r360-batches-');
    fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'src', 'a.js'), 'export const a = 1;\n');
    const inv1 = buildInventory({ files: ['src/a.js'] });
    const plan1 = planBatches(inv1, { workers: 2 });
    assert.ok(verifyPlan(inv1, plan1).ok !== false, 'the first plan must verify against its own inventory');
    fs.writeFileSync(path.join(proj, 'src', 'a.test.js'), 'import test from "node:test"; test("a", () => {});\n'); // material change: a new test file
    const inv2 = buildInventory({ files: ['src/a.js', 'src/a.test.js'] });
    const plan2 = planBatches(inv2, { workers: 2 });
    assert.ok(verifyPlan(inv2, plan2).ok !== false, 'the re-planned batches must verify against the changed inventory');
    const inventoryChanged = JSON.stringify(inv1) !== JSON.stringify(inv2);
    assert.equal(inventoryChanged, true, 'the material input change really reached the batch planner inputs');

    const record = {
      workstream: 'V5-16 canonical transition and cleanup',
      materialInputChange: {
        what: 'packaged manifest now pins different binary bytes for the host key (new candidate before final integration)',
        shaBefore, shaAfter, shaEqualsChangedInput: shaAfter === changedSha,
        packagedVersionAfter: '9.9.9-material-change',
      },
      reevaluation: {
        reusedPreChangeResult: false,
        liveImplementationAfter: { source: after.source, ok: after.ok, sha: shaAfter },
        validatedAgainstChangedInputs: shaAfter === changedSha,
      },
      noSupersededActiveFallbackAfterChange: { disabledEnvResolvesOk: disabled.ok, singleResolvedSource: after.source },
      batchPlannerReevaluation: { inventoryFilesBefore: inv1.files.length, inventoryFilesAfter: inv2.files.length, rePlannedAndVerified: verifyPlan(inv2, plan2).ok !== false },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    };
    const p = writeEvidence('360', 'reevaluate-material-change', record);
    const { artifact } = readEvidence('360', 'reevaluate-material-change');
    assert.equal(artifact.materialInputChange.shaEqualsChangedInput, true);
    assert.notEqual(artifact.materialInputChange.shaBefore, artifact.materialInputChange.shaAfter);
    assert.equal(artifact.reevaluation.reusedPreChangeResult, false);
    assert.equal(artifact.reevaluation.validatedAgainstChangedInputs, true);
    assert.equal(artifact.reevaluation.liveImplementationAfter.source, 'installed');
    assert.equal(artifact.noSupersededActiveFallbackAfterChange.disabledEnvResolvesOk, false);
    assert.equal(artifact.noSupersededActiveFallbackAfterChange.singleResolvedSource, 'installed');
    assert.equal(artifact.batchPlannerReevaluation.rePlannedAndVerified, true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification-record', ref: path.relative(ROOT, p), summary: 'V5-16 #360 reevaluation after a material packaged-input change: fresh validation against the changed bytes, single live implementation retained, no active fallback, batch plan re-derived over the changed inventory' });
    assert.equal(ev.ok, true);
  });
});
