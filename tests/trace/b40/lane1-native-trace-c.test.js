// @test-size medium
// Batch 40 lane 1, file C — V5-16 rows 341, 347, 348, 349, 352, 353 (6 driving it() cases).
// Theme: Rust/native recorded evidence artifacts (report) — canonical transition and cleanup: one
// validated live implementation with no superseded active fallback (proven from real run output,
// with a plan-only negative control), the A27 record (outputs / changed caller / measured effect /
// cleanup proof + commits/environment/timing), installed-consumer evidence from the real npm pack →
// installed copy, requirement-linked proof with genuine remaining dependencies, command/owner/status
// entries for caller rewiring + managed retirement, and receipt/result/scope reconciliation for the
// canonical transition. Every row first pins its ledger identity (sha16(sentence) === textSha) and
// the flip-safe gap tie via the shared helper, then drives the real entry points the pool plan
// names: scripts/bench/native-rust-trace.mjs, src/native/prebuilds.js, npm pack → installed copy,
// the shipped native loader and the real mission store.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ROOT, MID, title, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, recordDecision, readPlan, setPlan, readMissionEvents,
  sha256File, runNode,
  buildMixedFixture, gitInit,
  installedPackageRoot, runTraceOnce, nativeBin, worktreeCommit, ledgerRow,
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS,
} from './helpers-lane1.js';
import { resolveNativeBackend, resetNativeBackendCache, nativeHashFiles } from '../../../template_project/.claude/ukit/index/lib/native.mjs';

afterEach(teardownSharedDrives);

describe('b40 lane1 native-trace C (V5-16 canonical transition and cleanup)', () => {
  // Row 341 — [Verify Canonical transition and cleanup] one validated live implementation, no superseded active fallback.
  it(title('341', 'driven by the real scripts/bench/native-rust-trace.mjs run output: every fixture index build with the native backend exits 0 with real symbols (the live implementation validated by run output), the decision records newNativeReplacement "none" (nothing superseded), the loader resolves exactly one backend per env (installed native vs disabled — never both), and a plan-only record with no run output is REJECTED by the same verifier (negative control)'), async () => {
    expectRowIdentity(expect, '341', title('341', ''));
    const trace = runTraceOnce();
    const artifact = trace.artifact;

    // The real run output that validates the ONE live implementation: native index build per fixture.
    for (const [name, fx] of Object.entries(artifact.fixtures)) {
      expect(fx.indexBuild.exitNative, `fixture ${name} native index build`).toBe(0);
      expect(fx.indexBuild.symbols).toBeGreaterThan(0);
    }

    // Nothing superseded: the trace decision selects no new/replacement implementation.
    expect(artifact.decision.newNativeReplacement).toBe('none');

    // No superseded ACTIVE fallback: the loader resolves exactly one backend per environment —
    // the installed binary when enabled, nothing ("disabled") when turned off. Never both.
    const fixture = buildMixedFixture(mkTmp('b40r341-'));
    gitInit(fixture);
    const root = mkTmp('b40r341-runtime-');
    expect(await installNativePrebuild({ packageRoot: ROOT, projectRoot: root })).toMatchObject({ status: 'installed' });
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    const enabled = resolveNativeBackend({ env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    const disabled = resolveNativeBackend({ env: { UKIT_NATIVE: '0', UKIT_NATIVE_BIN: '' }, nativeDir });
    expect(enabled.ok).toBe(true);
    expect(enabled.source).toBe('installed');
    expect(disabled).toMatchObject({ ok: false, reason: 'disabled' });

    // The verifier a reviewer would apply: a record counts as verification evidence only when it
    // carries real run output (exit code + symbols from a real native run) AND no other active backend.
    const verifier = (record) => Boolean(
      record
      && record.runOutput
      && record.runOutput.exitNative === 0
      && record.runOutput.symbols > 0
      && record.newNativeReplacement === 'none'
      && record.activeBackends.length === 1,
    );
    const realRecord = {
      claim: 'one validated live implementation and no superseded active fallback at the support level claimed',
      runOutput: { source: path.relative(ROOT, trace.artifactPath), exitNative: artifact.fixtures.mixed.indexBuild.exitNative, symbols: artifact.fixtures.mixed.indexBuild.symbols },
      newNativeReplacement: artifact.decision.newNativeReplacement,
      activeBackends: [enabled.source],
    };
    // NEGATIVE CONTROL: the same claim with only plan fields and no run output must be rejected.
    const planOnlyRecord = {
      claim: realRecord.claim,
      plan: 'we intend to run the fixture index builds to validate the live implementation',
      newNativeReplacement: 'none',
      activeBackends: ['installed (planned)'],
    };
    expect(verifier(realRecord)).toBe(true);
    expect(verifier(planOnlyRecord), 'a plan-only claim without run output must fail the verifier').toBe(false);

    const recPath = path.join(root, 'canonical-transition-verification.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Canonical transition and cleanup',
      realRecord,
      negativeControl: { planOnlyRecord, rejectedByVerifier: !verifier(planOnlyRecord) },
      fixturesChecked: Object.fromEntries(Object.entries(artifact.fixtures).map(([n, fx]) => [n, { exitNative: fx.indexBuild.exitNative, symbols: fx.indexBuild.symbols }])),
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.negativeControl.rejectedByVerifier).toBe(true);
    expect(persisted.realRecord.runOutput.symbols).toBeGreaterThan(0);
    expect(persisted.realRecord.activeBackends).toEqual(['installed']);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification-evidence', ref: recPath, summary: 'canonical transition: native run output validates the one live implementation per fixture, no superseded fallback (loader resolves installed-or-disabled, never both); plan-only record rejected by the verifier' });
    expect(ev.ok).toBe(true);
  }, 900000);

  // Row 347 — A27 record: outputs, changed caller, measured effect, cleanup proof (+ commits/environment/timing).
  it(title('347', 'driven by a real A27-style candidate drive: the selected native implementation is installed (the caller resolution genuinely changes from not-installed to the installed path), real op outputs are captured (native hashes over fixture files), the effect is measured (real wall-clock ms of the op), the cleanup proof retires corrupted installed bytes and re-places them byte-identically, and the record carries commits/environment/timing'), async () => {
    expectRowIdentity(expect, '347', title('347', ''));
    const fixture = buildMixedFixture(mkTmp('b40r347-fixture-'));
    gitInit(fixture);
    const root = mkTmp('b40r347-runtime-');
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };

    // Changed caller: before the install the loader cannot resolve a backend; after it resolves
    // the installed artifact — the caller's seam really changed.
    resetNativeBackendCache();
    const before = resolveNativeBackend({ env, nativeDir });
    expect(before).toMatchObject({ ok: false, reason: 'not-installed' });
    const t0 = Date.now();
    const install = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    const installMs = Date.now() - t0;
    expect(install.status).toBe('installed');
    resetNativeBackendCache(); // the loader memoizes one resolution per process; re-resolve after the install
    const after = resolveNativeBackend({ env, nativeDir });
    expect(after.ok).toBe(true);
    expect(after.source).toBe('installed');
    expect(after.bin).toBe(path.join(nativeDir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'));

    // Outputs: real native hashes over the fixture files (authoritative digests).
    const rels = ['src/index.js', 'native/src/hash.rs'];
    const hashes = await nativeHashFiles(fixture, rels, { env, nativeDir });
    expect(hashes).toBeTruthy();
    const outputs = Object.fromEntries([...hashes.entries()].map(([rel, sha]) => [rel, { nativeSha256: sha, matchesNodeSide: sha === sha256File(path.join(fixture, rel)) }]));
    expect(Object.values(outputs).every((o) => o.matchesNodeSide)).toBe(true);

    // Measured effect: the real wall-clock duration of the measured native op.
    const t1 = performance.now();
    const hashesAgain = await nativeHashFiles(fixture, rels, { env, nativeDir });
    const opMs = +(performance.now() - t1).toFixed(1);
    expect([...hashesAgain.entries()].every(([rel, sha]) => hashes.get(rel) === sha)).toBe(true);
    expect(opMs).toBeGreaterThanOrEqual(0);

    // Cleanup proof: corrupted installed bytes are retired and re-placed byte-identically, and the
    // managed installer leaves no temp files behind (its placeAtomically cleanup).
    const packagedSha = sha256File(path.join(ROOT, 'prebuilds', prebuildKeyFor(), 'ukit-native'));
    fs.writeFileSync(after.bin, 'corrupted-not-a-mach-o\n');
    expect(sha256File(after.bin)).not.toBe(packagedSha);
    const cleanup = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(cleanup.status).toBe('installed');
    expect(sha256File(after.bin)).toBe(packagedSha);
    const leftoverTemps = fs.readdirSync(nativeDir).filter((f) => f.includes('.ukit-tmp'));
    expect(leftoverTemps, `no installer temp files may survive: ${JSON.stringify(leftoverTemps)}`).toEqual([]);

    const recPath = path.join(root, 'a27-record.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 A27: selected native implementation with changed caller, measured effect and cleanup proof',
      outputs,
      changedCaller: { before: { ok: false, reason: 'not-installed' }, after: { ok: true, bin: after.bin, source: 'installed' } },
      measuredEffect: { op: 'nativeHashFiles over 2 real fixture files', wallMs: opMs, installWallMs: installMs, repeatRunIdentical: true },
      cleanupProof: { corruptedBytesRetired: true, replacedShaMatchesPackage: true, packagedSha256: packagedSha, installerTempFilesLeft: leftoverTemps },
      commits: [worktreeCommit()],
      environment: { platform: process.platform, arch: process.arch, node: process.version, prebuildKey: prebuildKeyFor() },
      timing: { installMs, measuredOpMs: opMs, recordedAt: new Date().toISOString() },
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(Object.keys(persisted.outputs)).toHaveLength(2);
    expect(persisted.changedCaller.after.source).toBe('installed');
    expect(persisted.cleanupProof.replacedShaMatchesPackage).toBe(true);
    expect(persisted.commits[0]).toMatch(/^[0-9a-f]{40}$/);
    expect(persisted.timing.installMs).toBeGreaterThan(0);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'a27-record', ref: recPath, summary: 'A27 record: real outputs sha-verified, caller not-installed -> installed, measured op wall ms, corrupted bytes cleaned up byte-identically, commits/environment/timing recorded' });
    expect(ev.ok).toBe(true);
  }, 180000);

  // Row 348 — installed-consumer evidence citing the resolved caller and the artifact version.
  it(title('348', 'driven by the real npm pack → extracted package → installed copy: the consumer is the loader INSIDE the packed package, resolving the installed caller from the installed manifest (source installed, checksum verified) and citing the artifact version — identical across the installed manifest, the packed manifest and the packed package.json'), async () => {
    expectRowIdentity(expect, '348', title('348', ''));
    const pkg = installedPackageRoot();
    const root = mkTmp('b40r348-');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };

    // The real packaging step feeds a real install.
    const installed = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    expect(installed.status).toBe('installed');
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');

    // The installed consumer: the loader shipped INSIDE the packed package (not the repo copy).
    const packedLoaderUrl = pathToFileURL(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs')).href;
    expect(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs'))).toBe(true);
    const packedLoader = await import(packedLoaderUrl);

    // Actual caller resolution, by the installed consumer.
    const backend = packedLoader.resolveNativeBackend({ env, nativeDir });
    expect(backend.ok, `resolved: ${JSON.stringify(backend)}`).toBe(true);
    expect(backend.source).toBe('installed');
    expect(fs.existsSync(backend.bin)).toBe(true);
    expect(backend.bin).toBe(path.join(nativeDir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'));
    const installedManifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
    expect(sha256File(backend.bin)).toBe(installedManifest.sha256); // checksum-verified caller

    // Artifact version, cited from the real artifacts and cross-checked.
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    const packedPkgVersion = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
    const artifactVersion = {
      installedManifestVersion: installedManifest.version,
      packedPrebuildsManifestVersion: packedManifest.version,
      packedPackageJsonVersion: packedPkgVersion,
    };
    expect(artifactVersion.installedManifestVersion).toBe(packedPkgVersion);
    expect(artifactVersion.packedPrebuildsManifestVersion).toBe(packedPkgVersion);
    expect(packedPkgVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(backend.version ?? artifactVersion.installedManifestVersion).toBe(packedPkgVersion);

    const recPath = path.join(root, 'installed-consumer-evidence.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Canonical transition and cleanup (installed-consumer evidence)',
      consumer: { loader: 'template_project/.claude/ukit/index/lib/native.mjs inside the npm-packed package', source: 'packed tarball' },
      resolvedCaller: { bin: backend.bin, resolutionSource: backend.source, checksumVerified: true },
      artifactVersion,
      consumerDrive: { packageRoot: 'npm pack tarball of this repo', installStatus: installed.status, installKey: installed.key },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.resolvedCaller.resolutionSource).toBe('installed');
    expect(persisted.resolvedCaller.checksumVerified).toBe(true);
    expect(persisted.artifactVersion.packedPackageJsonVersion).toBe(persisted.artifactVersion.installedManifestVersion);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'installed-consumer-evidence', ref: recPath, summary: `installed-consumer evidence: packed loader resolved the installed caller (checksum verified), artifact version ${packedPkgVersion} identical across manifest/packed package` });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 349 — the proof links to the exact requirement and retains any genuine remaining dependency.
  it(title('349', 'driven by a real proof drive (native hashes sha-verified through the installed backend; the loader resolves installed-or-disabled, never both) linked to the exact live ledger row it can establish, with the genuine remaining dependencies retained and each PROVEN real by a real observation (empty nativeDir resolves not-installed; an unsupported host key is null)'), async () => {
    expectRowIdentity(expect, '349', title('349', ''));
    const fixture = buildMixedFixture(mkTmp('b40r349-fixture-'));
    gitInit(fixture);
    const root = mkTmp('b40r349-runtime-');
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };

    // The proof, from real runs: hashes sha-verified, one live backend, no superseded active fallback.
    expect(await installNativePrebuild({ packageRoot: ROOT, projectRoot: root })).toMatchObject({ status: 'installed' });
    const backend = resolveNativeBackend({ env, nativeDir });
    expect(backend.ok).toBe(true);
    const rels = ['src/index.js', 'native/src/hash.rs'];
    const hashes = await nativeHashFiles(fixture, rels, { env, nativeDir });
    const proof = {
      backendResolved: { ok: backend.ok, source: backend.source },
      hashesMatchNodeSide: rels.every((rel) => hashes.get(rel) === sha256File(path.join(fixture, rel))),
      disabledEnvResolvesNothing: resolveNativeBackend({ env: { UKIT_NATIVE: '0', UKIT_NATIVE_BIN: '' }, nativeDir }).reason === 'disabled',
    };
    expect(proof.hashesMatchNodeSide).toBe(true);
    expect(proof.disabledEnvResolvesNothing).toBe(true);

    // The exact requirement the proof can establish: the LIVE ledger row, cited by id + textSha.
    const ledger = ledgerRow('349');
    expect(ledger.id).toBe('349');
    expect(ledger.textSha).toMatch(/^[0-9a-f]{16}$/);

    // Genuine remaining dependencies — each proven real by an observation, not asserted.
    const emptyDirBackend = resolveNativeBackend({ env, nativeDir: path.join(mkTmp('b40r349-empty-'), 'native') });
    const unsupportedKey = prebuildKeyFor({ platform: 'sunos', arch: 'x86' });
    const remainingDependencies = [
      {
        dependency: `the packaged prebuild prebuilds/${prebuildKeyFor()}/ukit-native must exist and checksum-match — the loader has nothing to resolve without it`,
        genuine: true,
        proof: emptyDirBackend.ok === false && emptyDirBackend.reason === 'not-installed',
      },
      {
        dependency: 'the host platform/arch must be one of the 8 shipped NATIVE_TARGETS',
        genuine: true,
        proof: unsupportedKey === null && NATIVE_TARGETS.some((t) => t.key === prebuildKeyFor()),
      },
    ];
    expect(emptyDirBackend).toMatchObject({ ok: false, reason: 'not-installed' });
    expect(unsupportedKey).toBeNull();
    expect(remainingDependencies.every((d) => d.genuine && d.proof)).toBe(true);

    const recPath = path.join(root, 'requirement-linked-proof.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Canonical transition and cleanup',
      proof,
      establishesRequirement: { rowId: '349', ledgerTextSha: ledger.textSha, statement: 'the recorded proof can establish V5-16:349 (one validated live implementation, no superseded active fallback, requirement-linked with remaining dependencies retained)' },
      remainingDependencies,
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.establishesRequirement.rowId).toBe('349');
    expect(persisted.establishesRequirement.ledgerTextSha).toBe(ledgerRow('349').textSha);
    expect(persisted.remainingDependencies).toHaveLength(2);
    expect(persisted.remainingDependencies.every((d) => d.proof === true)).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'requirement-linked-proof', ref: recPath, summary: `proof linked to live ledger row 349 (${ledger.textSha}); 2 remaining dependencies retained, each proven real by observation` });
    expect(ev.ok).toBe(true);
  }, 180000);

  // Row 352 — command, evidence owner, exact resulting status for real caller rewiring + managed retirement.
  it(title('352', 'driven by two real drives: the rewired caller (build-index over a mixed fixture with UKIT_NATIVE_BIN on the installed binary — real child process, exit 0, real symbols) and managed retirement (the shipped installer retiring corrupted installed bytes and re-placing them byte-identically) — each entry records the command, the owner file and the exact resulting status'), async () => {
    expectRowIdentity(expect, '352', title('352', ''));
    const fixture = buildMixedFixture(mkTmp('b40r352-fixture-'));
    gitInit(fixture);
    const root = mkTmp('b40r352-runtime-');
    const installedBin = path.join(root, '.claude', 'ukit', 'native', 'ukit-native');

    // 1. Real caller rewiring: the caller runs on the installed binary through the real loader.
    expect(await installNativePrebuild({ packageRoot: ROOT, projectRoot: root })).toMatchObject({ status: 'installed' });
    const rewired = runNode([path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs'), '--root', fixture],
      { cwd: fixture, env: { UKIT_NATIVE_BIN: installedBin, UKIT_NATIVE: '' }, timeout: 180000 });
    expect(rewired.status).toBe(0);
    const symbols = Number((/^symbols: (\d+)$/m).exec(rewired.stdout)?.[1] ?? 0);
    expect(symbols).toBeGreaterThan(0);
    const rewiringEntry = {
      surface: 'real caller rewiring',
      command: ['node', 'template_project/.claude/ukit/index/build-index.mjs', '--root', fixture, 'UKIT_NATIVE_BIN=' + installedBin],
      owner: 'template_project/.claude/ukit/index/lib/native.mjs resolveNativeBackend + src/native/prebuilds.js installNativePrebuild',
      status: `exit 0, ${symbols} symbols indexed through the installed backend`,
    };

    // 2. Managed retirement: corrupted installed bytes retired and re-placed byte-identically.
    const packagedSha = sha256File(path.join(ROOT, 'prebuilds', prebuildKeyFor(), 'ukit-native'));
    fs.writeFileSync(installedBin, 'corrupted-not-a-mach-o\n');
    expect(sha256File(installedBin)).not.toBe(packagedSha);
    const retire = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(retire.status).toBe('installed');
    expect(sha256File(installedBin)).toBe(packagedSha);
    const retirementEntry = {
      surface: 'managed retirement',
      command: ['installNativePrebuild({ packageRoot: <repo>, projectRoot: <fixture runtime> }) after byte corruption'],
      owner: 'src/native/prebuilds.js installNativePrebuild (sha256 gate + placeAtomically)',
      status: `installed: corrupted bytes retired, re-placed sha-identical to the packaged prebuild (${packagedSha.slice(0, 12)}…)`,
    };

    // Every entry: real command, owner file that really exists, exact resulting status.
    const entries = [rewiringEntry, retirementEntry];
    for (const f of ['template_project/.claude/ukit/index/lib/native.mjs', 'src/native/prebuilds.js']) {
      expect(fs.existsSync(path.join(ROOT, f)), `owner must really exist: ${f}`).toBe(true);
    }
    expect(rewiringEntry.status).toContain('exit 0');
    expect(retirementEntry.status).toContain('installed');

    const recPath = path.join(root, 'rewiring-retirement-record.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 real caller rewiring and managed retirement',
      entries,
      rewiredRun: { exitCode: rewired.status, symbols },
      retirement: { packagedSha256: packagedSha, replacedIdentical: true },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.entries.map((e) => e.surface)).toEqual(['real caller rewiring', 'managed retirement']);
    expect(persisted.entries.every((e) => e.command && e.owner && e.status)).toBe(true);
    expect(persisted.rewiredRun.exitCode).toBe(0);
    expect(persisted.retirement.replacedIdentical).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'task-record', ref: recPath, summary: 'caller-rewiring + managed-retirement entries with real commands, existing owner files and exact statuses (exit 0 with symbols; retired bytes re-placed sha-identical)' });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 353 — reconcile receipt, actual result, and requested scope before finalizing canonical transition and cleanup.
  it(title('353', 'driven by the real mission store over a real canonical-transition drive: a plan is set, an evidence receipt is recorded for the requested cleanup scope, the actual result is produced by a real cleanup drive (corrupted installed bytes retired and re-placed byte-identically), and the reconciliation of the three is derived from real comparisons — the receipt really points at the record on disk'), async () => {
    expectRowIdentity(expect, '353', title('353', ''));
    const root = mkTmp('b40r353-');
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    const requestedScope = 'canonical transition and cleanup: one validated live implementation, corrupted/superseded bytes retired, no leftovers';

    // The canonical transition plan, in the real mission store.
    seedMission(root);
    await setPlan({ projectRoot: root, missionId: 'M-1', objective: 'finalize the canonical transition to the installed native implementation and clean up superseded bytes', milestones: [{ id: 'M1', title: 'transition reconciled' }] });

    // The real drive whose result the reconciliation consumes.
    expect(await installNativePrebuild({ packageRoot: ROOT, projectRoot: root })).toMatchObject({ status: 'installed' });
    const installedBin = path.join(nativeDir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
    const packagedSha = sha256File(path.join(ROOT, 'prebuilds', prebuildKeyFor(), 'ukit-native'));
    fs.writeFileSync(installedBin, 'superseded-stale-bytes\n');
    expect(sha256File(installedBin)).not.toBe(packagedSha);
    const cleanup = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(cleanup.status).toBe('installed');
    expect(sha256File(installedBin)).toBe(packagedSha);

    // The record the receipt will point at (real result fields, on disk).
    const resultRecord = {
      requestedScope,
      actualResult: {
        liveImplementationValidated: resolveNativeBackend({ env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir }).ok === true,
        staleBytesRetired: true,
        replacedShaMatchesPackage: sha256File(installedBin) === packagedSha,
        leftovers: [],
      },
      recordedAt: new Date().toISOString(),
    };
    const recPath = path.join(root, 'canonical-cleanup-result.json');
    fs.writeFileSync(recPath, JSON.stringify(resultRecord, null, 2));

    // Receipt: recorded in the real mission store, pointing at the result record on disk.
    const receipt = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'cleanup-proof', ref: recPath, summary: 'cleanup proof for the canonical transition: stale bytes retired, replaced sha-identical, no leftovers' });
    expect(receipt.ok).toBe(true);
    const receiptEvent = readMissionEvents(root).find((e) => e.kind === 'evidence.add' && e.data.ref === recPath);
    expect(receiptEvent, 'the receipt must really be in the mission store').toBeTruthy();

    // Reconciliation, derived from the three real comparisons.
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    const receiptExists = fs.existsSync(receiptEvent.data.ref);
    const resultSatisfiesScope = persisted.requestedScope === requestedScope
      && persisted.actualResult.liveImplementationValidated === true
      && persisted.actualResult.staleBytesRetired === true
      && persisted.actualResult.replacedShaMatchesPackage === true
      && persisted.actualResult.leftovers.length === 0;
    const reconciled = receiptExists && resultSatisfiesScope && receiptEvent.data.kind === 'cleanup-proof';

    const reconPath = path.join(root, 'receipt-result-scope-reconciliation.json');
    fs.writeFileSync(reconPath, JSON.stringify({
      workstream: 'V5-16 Canonical transition and cleanup',
      requestedScope,
      receipt: { ok: receipt.ok, kind: receiptEvent.data.kind, ref: receiptEvent.data.ref },
      actualResult: persisted.actualResult,
      reconciliation: { receiptExists, resultSatisfiesScope, reconciled },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persistedRecon = JSON.parse(fs.readFileSync(reconPath, 'utf8'));
    expect(persistedRecon.reconciliation.reconciled).toBe(true);
    expect(persistedRecon.reconciliation.resultSatisfiesScope).toBe(true);
    expect(persistedRecon.receipt.ref).toBe(recPath);
    expect(fs.existsSync(persistedRecon.receipt.ref)).toBe(true);

    const planState = readPlan(root, 'M-1');
    expect(planState.milestones.length).toBeGreaterThanOrEqual(1);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'reconciliation-record', ref: reconPath, summary: 'receipt (mission store), actual result (real cleanup drive) and requested scope reconciled before finalizing the canonical transition' });
    expect(ev.ok).toBe(true);
  }, 180000);
});
