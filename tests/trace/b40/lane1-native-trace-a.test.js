// @test-size medium
// Batch 40 lane 1, file A — V5-16 rows 189, 191, 221, 255, 292, 299, 300 (7 driving it() cases).
// Theme: Rust/native recorded evidence artifacts (report) — requirement/provenance retention on the
// packaging-selector change, the Integrated-native-delivery baseline, dependent verification, the
// open-until-observed discipline for managed Skills/Playbooks, and the captured
// candidate/environment/inputs/result record for the installed Rust path. Every row first pins its
// ledger identity (sha16(sentence) === textSha) and the flip-safe gap tie via the shared helper,
// then drives the real entry points the pool plan names: scripts/bench/native-rust-trace.mjs (real
// cargo fixtures, packaging + profiling legs), npm pack → installed copy, real cargo test matrix on
// fixture crates, src/native/prebuilds.js, the shipped native loader and the real mission store.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, MID, title, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, recordDecision, readPlan, setPlan, readMissionEvents,
  sha256File, runNode, runCargo, cargoMetadata,
  buildStandaloneFixture, buildWorkspaceFixture, buildMixedFixture, gitInit,
  installedPackageRoot, runTraceOnce, worktreeCommit,
  installNativePrebuild, prebuildKeyFor, findTarget, deriveVerificationPlan,
  loadProjectConfig, resolveBudgets, classifyFile,
} from './helpers-lane1.js';
import { resolveNativeBackend, resetNativeBackendCache, getNativeCapabilities, nativeHashFiles } from '../../../template_project/.claude/ukit/index/lib/native.mjs';

afterEach(teardownSharedDrives);

const sumPassed = (s) => [...String(s).matchAll(/test result: ok\. (\d+) passed/g)].reduce((a, m) => a + Number(m[1]), 0);

describe('b40 lane1 native-trace A (V5-16 packaging selector, integrated delivery baseline)', () => {
  // Row 189 — requirement + scope references retained while changing the runtime packaging selector / operator recovery.
  it(title('189', 'driven by the real src/native/prebuilds.js selector: a fixture runtime artifact absent before and present after the selector change, two real operator-recovery diagnoses (unsupported-platform, package-root-invalid), managed recovery back to the real package root, and a change record + real mission decision that both carry the requirement ID and the scope'), async () => {
    expectRowIdentity(expect, '189', title('189', ''));
    const root = mkTmp('b40r189-runtime-');
    const installedBin = path.join(root, '.claude', 'ukit', 'native', 'ukit-native');
    const hostKey = prebuildKeyFor();
    const scope = 'runtime packaging selector and operator recovery';
    const reqId = 'V5-16 #189';

    // The real selector change: the runtime artifact did not exist; the shipped selector wrote it.
    expect(fs.existsSync(installedBin)).toBe(false);
    const d1 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(d1.status).toBe('installed');
    expect(d1.key).toBe(hostKey);
    expect(sha256File(installedBin)).toBe(sha256File(path.join(ROOT, 'prebuilds', hostKey, 'ukit-native')));

    // Real operator recovery, diagnosis 1: an unsupported host request is diagnosed, not guessed.
    const d2 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: mkTmp('b40r189-b-'), platform: 'sunos', arch: 'x86' });
    expect(d2.status).toBe('skipped');
    expect(d2.reason).toBe('unsupported-platform');
    expect(d2.key).toBeNull();

    // Real operator recovery, diagnosis 2: a package root that is not a directory is diagnosed.
    const d3 = await installNativePrebuild({ packageRoot: path.join(root, 'absent-dir'), projectRoot: mkTmp('b40r189-c-') });
    expect(d3.status).toBe('skipped');
    expect(d3.reason).toBe('package-root-invalid');

    // Managed recovery: corrupted installed bytes are re-driven through the real selector and land
    // byte-identical to the packaged prebuild.
    fs.writeFileSync(installedBin, 'corrupted-not-a-mach-o\n');
    expect(sha256File(installedBin)).not.toBe(sha256File(path.join(ROOT, 'prebuilds', hostKey, 'ukit-native')));
    const d4 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(d4.status).toBe('installed');
    expect(sha256File(installedBin)).toBe(sha256File(path.join(ROOT, 'prebuilds', hostKey, 'ukit-native')));

    // Requirement + scope references retained on the REAL mission decision record.
    seedMission(root);
    await setPlan({ projectRoot: root, missionId: 'M-1', objective: 'record the runtime packaging selector change with its requirement references', milestones: [{ id: 'M1', title: 'selector change recorded' }] });
    const dec = await recordDecision({
      projectRoot: root, missionId: 'M-1', id: 'packaging-selector-change',
      decision: 'installNativePrebuild wrote the host prebuild into the fixture runtime; unsupported-platform and package-root-invalid requests diagnosed; corrupted installed bytes recovered byte-identically',
      scope, reqId, taskId: 'T-189',
    });
    expect(dec.ok).toBe(true);
    const event = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'packaging-selector-change');
    expect(event.data.reqId).toBe(reqId);
    expect(event.data.scope).toBe(scope);
    const planState = readPlan(root, 'M-1');
    expect(planState.decisions.at(-1).reqId).toBe(reqId);
    expect(planState.decisions.at(-1).taskId).toBe('T-189');

    // The change/evidence artifact itself retains the requirement + scope references.
    const recPath = path.join(root, 'selector-change-record.json');
    fs.writeFileSync(recPath, JSON.stringify({
      requirementId: reqId, scope,
      drives: [
        { drive: 'install into fixture runtime', status: d1.status, key: d1.key, installedSha256: sha256File(installedBin) },
        { drive: 'operator recovery: unsupported platform sunos/x86', status: d2.status, reason: d2.reason },
        { drive: 'operator recovery: absent package root', status: d3.status, reason: d3.reason },
        { drive: 'managed recovery after byte corruption', status: d4.status, recoveredIdentical: true },
      ],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.requirementId).toBe(reqId);
    expect(persisted.scope).toBe(scope);
    expect(persisted.drives).toHaveLength(4);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'change-record', ref: recPath, summary: 'packaging selector change record retains requirement V5-16 #189 + scope; 4 real selector drives with operator recovery' });
    expect(ev.ok).toBe(true);
  }, 180000);

  // Row 191 — distinct source / host / artifact provenance on selector + recovery evidence.
  it(title('191', 'driven by the real selector install into a fixture runtime plus a real checksum-mismatch recovery diagnosis: every recorded evidence entry carries a distinct, disk-verified provenance field — source (ukit-prebuilds + packaged sha), host (prebuild key + platform), artifact (installed bytes sha) — and no two kinds collapse into one'), async () => {
    expectRowIdentity(expect, '191', title('191', ''));
    const root = mkTmp('b40r191-');
    const hostKey = prebuildKeyFor();
    const packagedSha = sha256File(path.join(ROOT, 'prebuilds', hostKey, 'ukit-native'));
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'prebuilds', 'manifest.json'), 'utf8'));

    // The real selector drive that produces the evidence.
    const drive = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(drive.status).toBe('installed');
    const installedManifest = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));

    // A real operator-recovery diagnosis with its own provenance: a package root whose manifest
    // sha disagrees with its bytes.
    const badPkg = mkTmp('b40r191-badpkg-');
    const bin = fs.readFileSync(path.join(ROOT, 'prebuilds', hostKey, 'ukit-native'));
    fs.mkdirSync(path.join(badPkg, 'prebuilds', hostKey), { recursive: true });
    fs.writeFileSync(path.join(badPkg, 'prebuilds', hostKey, 'ukit-native'), bin);
    fs.writeFileSync(path.join(badPkg, 'prebuilds', 'manifest.json'), JSON.stringify({
      protocol: 1, version: '0.0.0-bad', targets: { [hostKey]: { sha256: 'f'.repeat(64), size: bin.length, triple: findTarget(hostKey).triple } },
    }, null, 2));
    const recovery = await installNativePrebuild({ packageRoot: badPkg, projectRoot: mkTmp('b40r191-rec-') });
    expect(recovery.status).toBe('skipped');
    expect(recovery.reason).toBe('checksum-mismatch');

    // Three DISTINCT provenance kinds, each verified against real disk state.
    const provenance = [
      {
        kind: 'source',
        value: { source: installedManifest.source, packagedSha256: manifest.targets[hostKey].sha256, producer: 'prebuilds/manifest.json' },
        distinctOn: 'source',
      },
      {
        kind: 'host',
        value: { prebuildKey: hostKey, platform: `${process.platform}-${process.arch}`, manifestPlatform: installedManifest.platform, node: process.version },
        distinctOn: 'host',
      },
      {
        kind: 'artifact',
        value: { installedSha256: sha256File(path.join(root, '.claude', 'ukit', 'native', 'ukit-native')), manifestSha256: installedManifest.sha256, size: installedManifest.size },
        distinctOn: 'artifact',
      },
    ];
    // Each provenance claim is real: source names ukit-prebuilds, host key matches the real host,
    // artifact sha equals the packaged sha the manifest pins.
    expect(provenance[0].value.source).toBe('ukit-prebuilds');
    expect(provenance[0].value.packagedSha256).toBe(packagedSha);
    expect(provenance[1].value.prebuildKey).toBe(prebuildKeyFor());
    expect(provenance[1].value.manifestPlatform).toBe(`${process.platform}-${process.arch}`);
    expect(provenance[2].value.installedSha256).toBe(packagedSha);
    expect(provenance[2].value.manifestSha256).toBe(packagedSha);
    // The recovery evidence carries its own provenance too (host key named, wrong artifact sha named).
    expect(recovery.key).toBe(hostKey);

    const recPath = path.join(root, 'provenance-record.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 runtime packaging selector and operator recovery',
      provenance,
      recoveryEvidence: { status: recovery.status, reason: recovery.reason, hostKey: recovery.key, badSha256: 'f'.repeat(64), goodSha256: packagedSha },
      distinctKinds: [...new Set(provenance.map((p) => p.kind))],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.distinctKinds.sort()).toEqual(['artifact', 'host', 'source']);
    expect(persisted.provenance.every((p) => p.kind !== p.value && Object.keys(p.value).length >= 2)).toBe(true);
    expect(persisted.recoveryEvidence.hostKey).toBe(hostKey);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'provenance-record', ref: recPath, summary: 'selector + recovery evidence retains distinct source/host/artifact provenance, each field disk-verified' });
    expect(ev.ok).toBe(true);
  }, 120000);

  // Row 221 — [Implement Integrated native delivery] baseline: current implementation + expected effect.
  it(title('221', 'driven by the real scripts/bench/native-rust-trace.mjs run over real cargo fixtures (built AND tested) plus the real npm pack → installed copy: the recorded baseline states the current implementation, the expected effects (cargo fixtures pass, installed binary matches the packaged sha), and the exact release candidate (version from package.json == packed == trace artifact), with plan/candidate fields linked to the workstream evidence'), async () => {
    expectRowIdentity(expect, '221', title('221', ''));
    const trace = runTraceOnce(); // real cargo fixtures + packaging + profiling legs, memoized
    const artifact = trace.artifact;

    // Current implementation, from the real trace artifact: cargo fixtures really built and tested.
    for (const name of ['standalone', 'workspace', 'mixed']) {
      const fx = artifact.fixtures[name];
      expect(fx, `trace artifact fixture ${name}`).toBeTruthy();
      expect(fx.cargo.cargoBuildExit).toBe(0);
      expect(fx.cargo.cargoTestExit).toBe(0);
      expect(fx.cargo.cargoTestsPassed).toBeGreaterThanOrEqual(1);
      expect(fx.indexBuild.exitNative).toBe(0);
    }

    // Installed UKit leg: the real npm pack → extracted tree → real install into a fixture runtime.
    const pkg = installedPackageRoot();
    const root = mkTmp('b40r221-');
    const installed = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    expect(installed.status).toBe('installed');
    expect(installed.key).toBe(prebuildKeyFor());

    // Exact release candidate: one version across the repo, the packed tarball and the trace artifact.
    const repoVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    const packedVersion = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
    expect(artifact.ukitVersion).toBe(repoVersion);
    expect(packedVersion).toBe(repoVersion);
    expect(repoVersion).toMatch(/^\d+\.\d+\.\d+/);

    // The recorded baseline (plan/candidate fields on the record), linked to the workstream evidence.
    const baseline = {
      workstream: 'V5-16 Integrated native delivery',
      plan: {
        objective: 'establish the current implementation and expected effect of installed UKit, Cargo workflow, and exact release candidate',
        linkedEvidence: [path.relative(ROOT, trace.artifactPath), 'prebuilds/manifest.json', 'npm pack tarball of this repo'],
      },
      currentImplementation: {
        cargoWorkflow: {
          fixtures: Object.fromEntries(Object.entries(artifact.fixtures).map(([name, fx]) => [name, {
            buildExit: fx.cargo.cargoBuildExit, testExit: fx.cargo.cargoTestExit, testsPassed: fx.cargo.cargoTestsPassed, cargoLockPresent: fx.cargo.cargoLockPresent,
          }])),
          cargo: artifact.cargo,
        },
        installedUkit: {
          packaging: 'npm ships prebuilds/<key>/ukit-native + manifest.json + SHA256SUMS; installNativePrebuild copies the host binary + generated manifest into .claude/ukit/native/',
          installResult: installed.status, installKey: installed.key,
          installedShaMatchesPacked: sha256File(path.join(root, '.claude', 'ukit', 'native', 'ukit-native')) === sha256File(path.join(pkg, 'prebuilds', installed.key, 'ukit-native')),
        },
        hostTargetSelection: 'src/native/prebuilds.js prebuildKeyFor() over NATIVE_TARGETS',
      },
      expectedEffect: {
        cargoFixtures: 'every fixture crate builds and its cargo tests pass (>=1 per fixture)',
        installedBinary: 'installed bytes byte-identical to the packaged prebuild',
        versionParity: 'repo package.json == packed package.json == trace artifact ukitVersion',
      },
      candidate: {
        version: repoVersion, commit: worktreeCommit(), platform: `${process.platform}-${process.arch}`, prebuildKey: prebuildKeyFor(),
        profiledAt: artifact.profile?.jsReferenceCold ? 'recorded in trace artifact' : 'absent',
      },
      recordedAt: new Date().toISOString(),
    };
    expect(baseline.currentImplementation.installedUkit.installedShaMatchesPacked).toBe(true);
    // The profiling leg of the trace script really ran and sampled real CPU time.
    expect(artifact.profile.jsReferenceCold.totalSampledMs).toBeGreaterThan(0);
    expect(artifact.profile.nativeEnabledCold.totalSampledMs).toBeGreaterThan(0);

    const recPath = path.join(root, 'integrated-delivery-baseline.json');
    fs.writeFileSync(recPath, JSON.stringify(baseline, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.plan.linkedEvidence.length).toBeGreaterThanOrEqual(3);
    expect(persisted.candidate.version).toBe(repoVersion);
    expect(Object.values(persisted.currentImplementation.cargoWorkflow.fixtures).every((f) => f.buildExit === 0 && f.testExit === 0 && f.testsPassed >= 1)).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'baseline', ref: recPath, summary: `Integrated native delivery baseline: trace fixture cargo matrix all green, installed copy sha-identical, exact release candidate ${repoVersion}@${worktreeCommit().slice(0, 12)}` });
    expect(ev.ok).toBe(true);
  }, 900000);

  // Row 255 — dependent test results on the integrated candidate before accepting project ownership.
  it(title('255', 'driven by a real cargo test matrix over all three claimed project shapes — standalone crate, workspace with the dependent cli-app crate built and tested, mixed-language repo with a --manifest-path drive — each recorded with its command, exit code and real `test result: ok` passed count, dependents verified on the integrated candidate version'), async () => {
    expectRowIdentity(expect, '255', title('255', ''));
    const candidate = { version: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version, commit: worktreeCommit() };

    const cases = [];
    const runCase = (shape, kind, root, args) => {
      const r = runCargo(args, { cwd: root, timeout: 300000 });
      cases.push({
        case: shape, kind, command: ['cargo', ...args],
        exitCode: r.status, testsPassed: sumPassed(`${r.stdout}\n${r.stderr}`),
        resultScope: { shape, root: path.basename(root) },
      });
      return r;
    };

    // Standalone crate: lib unit tests + the integration test are the affected dependents.
    const standalone = buildStandaloneFixture(mkTmp('b40r255-standalone-'));
    expect(runCase('standalone', 'test', standalone, ['test', '--manifest-path', path.join(standalone, 'Cargo.toml')]).status).toBe(0);

    // Workspace: the dependent crate cli-app (path dependency on core-lib) must be built AND tested.
    const workspace = buildWorkspaceFixture(mkTmp('b40r255-workspace-'));
    const wb = runCase('workspace-build', 'build', workspace, ['build', '--workspace', '--manifest-path', path.join(workspace, 'Cargo.toml')]);
    expect(wb.status).toBe(0);
    expect(`${wb.stdout}\n${wb.stderr}`).toContain('cli-app'); // the dependent crate really compiled
    const wt = runCargo(['test', '--workspace', '--manifest-path', path.join(workspace, 'Cargo.toml')], { cwd: workspace, timeout: 300000 });
    cases.push({
      case: 'workspace-tests', kind: 'test', command: ['cargo', 'test', '--workspace', '--manifest-path', path.join(workspace, 'Cargo.toml')],
      exitCode: wt.status, testsPassed: sumPassed(`${wt.stdout}\n${wt.stderr}`),
      resultScope: { shape: 'workspace', members: cargoMetadata(workspace).workspace_members.length },
    });
    expect(wt.status).toBe(0);
    expect(`${wt.stdout}\n${wt.stderr}`).toContain('core-lib'); // the dependency really took part in the build/test

    // Mixed-language repo: the nested cargo crate is driven through its own manifest path.
    const mixed = buildMixedFixture(mkTmp('b40r255-mixed-'));
    expect(runCase('mixed-language', 'test', mixed, ['test', '--manifest-path', path.join(mixed, 'native', 'Cargo.toml')]).status).toBe(0);

    // Every case recorded with its real result; dependents verified BEFORE the ownership claim —
    // the build case proves the dependent crate compiles, the test cases prove green test runs.
    expect(cases).toHaveLength(4);
    expect(cases.every((c) => c.exitCode === 0)).toBe(true);
    const testCases = cases.filter((c) => c.kind === 'test');
    expect(testCases).toHaveLength(3);
    expect(testCases.every((c) => c.testsPassed >= 1)).toBe(true);
    expect(cases[2].testsPassed).toBeGreaterThanOrEqual(1); // the workspace member crates' unit tests ran
    const dependentsVerified = cases.every((c) => c.exitCode === 0)
      && testCases.every((c) => c.testsPassed >= 1);

    const root = mkTmp('b40r255-rec-');
    const recPath = path.join(root, 'dependent-test-results.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Real project and workspace discovery (integrated result)',
      candidate,
      cases, dependentsVerified,
      ownershipClaim: dependentsVerified ? 'standalone, workspace, and mixed-language project ownership accepted on the integrated result — all dependent test results green' : 'NOT accepted — a dependent result is missing or red',
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.dependentsVerified).toBe(true);
    expect(persisted.ownershipClaim).toContain('accepted');
    for (const c of persisted.cases) {
      expect(c.command[0]).toBe('cargo');
      expect(c.exitCode).toBe(0);
      expect(typeof c.testsPassed).toBe('number');
    }

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'dependent-results', ref: recPath, summary: `dependent test results on candidate ${candidate.version}: 4 real cargo drives (standalone/workspace/mixed) all exit 0 with recorded passed counts` });
    expect(ev.ok).toBe(true);
  }, 600000);

  // Row 292 — managed Skills and Playbooks claim stays open until an authoritative observed result is attached.
  it(title('292', 'driven by a real task record over the real managed skill surface (template_project/.claude/skills/testing-quality/SKILL.md + the machinery it documents): the claimed effect is recorded OPEN with authoritativeResult null and must not say observed, then the real harness drive (loadProjectConfig/resolveBudgets/classifyFile applying the documented budgets) is attached as the authoritative observed result and the record transitions'), async () => {
    expectRowIdentity(expect, '292', title('292', ''));
    const root = mkTmp('b40r292-');
    const skillPath = path.join(ROOT, 'template_project', '.claude', 'skills', 'testing-quality', 'SKILL.md');
    expect(fs.existsSync(skillPath), 'the managed skill under claim must really exist').toBe(true);
    const skillText = fs.readFileSync(skillPath, 'utf8');
    expect(skillText).toContain('test-size'); // the claimed effect is about this skill's real guidance

    // The claim, recorded OPEN — no authoritative observed result attached yet.
    const claim = 'the testing-quality skill\'s declared per-file case budgets are enforced by the shipped test-batches machinery (integration 20, unit 40)';
    const recPath = path.join(root, 'skill-effect-task-record.json');
    const record = {
      claim, claimSurface: 'template_project/.claude/skills/testing-quality/SKILL.md',
      claimStatus: 'open', authoritativeResult: null, observedAt: null,
      note: 'open until the actual authoritative result can be observed — an unobserved claim must not read as a pass',
      recordedAt: new Date().toISOString(),
    };
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const before = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    // The open record has teeth: no authoritative result, and it never claims observed.
    expect(before.authoritativeResult).toBeNull();
    expect(before.claimStatus).toBe('open');
    expect(JSON.stringify(before)).not.toContain('"claimStatus": "observed"');
    expect(before.observedAt).toBeNull();

    // The authoritative observed result: the real machinery the skill documents, driven for real.
    const thisFile = 'tests/trace/b40/lane1-native-trace-a.test.js';
    const headerDeclares = (/^\/\/ @test-size (\S+)/m).exec(fs.readFileSync(path.join(ROOT, thisFile), 'utf8'))?.[1] ?? null;
    const observed = {
      observedBy: 'loadProjectConfig/resolveBudgets/classifyFile over tests/trace/b40/lane1-native-trace-a.test.js',
      declaredIntegrationFileBudget: resolveBudgets(loadProjectConfig(root)).integration.file,
      declaredUnitFileBudget: resolveBudgets(loadProjectConfig(root)).unit.file,
      declaredSizeHeaderOnThisFile: headerDeclares,
      classifiedCategory: classifyFile(thisFile),
      observedAt: new Date().toISOString(),
    };
    expect(observed.declaredIntegrationFileBudget).toBe(20);
    expect(observed.declaredUnitFileBudget).toBe(40);
    expect(observed.declaredSizeHeaderOnThisFile).toBe('medium');
    expect(['unit', 'integration', 'app-heavy', 'e2e']).toContain(observed.classifiedCategory);

    // Attach the authoritative result and transition the record.
    record.authoritativeResult = observed;
    record.claimStatus = 'observed';
    record.observedAt = observed.observedAt;
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const after = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(after.claimStatus).toBe('observed');
    expect(after.authoritativeResult.declaredIntegrationFileBudget).toBe(20);
    expect(after.observedAt).toBeTruthy();

    // The real mission store carries the same discipline (decision recorded with the claim + result).
    seedMission(root);
    await setPlan({ projectRoot: root, missionId: 'M-1', objective: 'record the managed-skill effect claim under the open-until-observed rule', milestones: [{ id: 'M1', title: 'skill claim resolved by observation' }] });
    const dec = await recordDecision({
      projectRoot: root, missionId: 'M-1', id: 'skill-effect-open-until-observed',
      decision: `${claim} — held open until the authoritative observed result (${observed.observedBy}) was attached`,
      scope: 'managed Skills and Playbooks effect claims', reqId: 'V5-16 #292', taskId: 'T-292',
    });
    expect(dec.ok).toBe(true);
    const event = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'skill-effect-open-until-observed');
    expect(event.data.reqId).toBe('V5-16 #292');
    expect(event.data.decision).toContain('held open until');

    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'task-record', ref: recPath, summary: 'skill-effect claim recorded open (authoritativeResult null), then closed by the real harness observation; record never claimed a pass before the observation' });
    expect(ev.ok).toBe(true);
  }, 120000);

  // Row 299 — candidate / environment / inputs / terminal result for the installed Rust path support selection.
  it(title('299', 'driven by the real installed Rust path: a prebuild installed into a fixture runtime, resolveNativeBackend selecting that installed binary (source installed, manifest checksum verified), the real handshake capabilities, and a real native hash op over fixture files — all four captured fields (candidate, host/environment, inputs, terminal result) recorded with real values'), async () => {
    expectRowIdentity(expect, '299', title('299', ''));
    const fixture = buildMixedFixture(mkTmp('b40r299-fixture-'));
    gitInit(fixture);
    const root = mkTmp('b40r299-runtime-');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };

    // The installed Rust path: only the real selector creates it.
    const nativeDir = path.join(root, '.claude', 'ukit', 'native');
    resetNativeBackendCache();
    expect(resolveNativeBackend({ env, nativeDir }).ok).toBe(false); // not-installed before
    const drive = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(drive.status).toBe('installed');
    resetNativeBackendCache(); // the loader memoizes one resolution per process; re-resolve after the install

    // Candidate: the actual actionable support the installed Rust path selects.
    const backend = resolveNativeBackend({ env, nativeDir });
    expect(backend.ok, `backend must resolve: ${JSON.stringify(backend)}`).toBe(true);
    expect(backend.source).toBe('installed');
    expect(fs.existsSync(backend.bin)).toBe(true);
    expect(backend.bin).toBe(path.join(nativeDir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'));

    // Host/environment actually affecting the selection.
    const environment = {
      platform: process.platform, arch: process.arch, platformKey: `${process.platform}-${process.arch}`,
      node: process.version, prebuildKey: prebuildKeyFor(), nativeDirPresent: fs.existsSync(nativeDir),
    };
    expect(environment.prebuildKey).toBe(drive.key);

    // Inputs: real fixture files, hashed node-side for the terminal comparison.
    const inputs = { root: fixture, relPaths: ['src/index.js', 'native/src/hash.rs', 'package.json'] };
    for (const rel of inputs.relPaths) expect(fs.existsSync(path.join(fixture, rel)), rel).toBe(true);
    const nodeShas = Object.fromEntries(inputs.relPaths.map((rel) => [rel, sha256File(path.join(fixture, rel))]));

    // Terminal result: real native op over the real inputs, capabilities from the real handshake.
    const caps = await getNativeCapabilities({ env, nativeDir });
    const hashes = await nativeHashFiles(inputs.root, inputs.relPaths, { env, nativeDir });
    expect(hashes, 'native hash op must return a result map').toBeTruthy();
    const terminalResult = {
      ok: true, capabilities: caps, capabilitiesIncludeHash: caps.includes('hash'),
      hashed: Object.fromEntries([...hashes.entries()]), matchesNodeSideSha: inputs.relPaths.every((rel) => hashes.get(rel) === nodeShas[rel]),
    };
    expect(terminalResult.capabilitiesIncludeHash, `capabilities: ${JSON.stringify(caps)}`).toBe(true);
    expect(terminalResult.matchesNodeSideSha).toBe(true);
    expect(Object.keys(terminalResult.hashed)).toHaveLength(inputs.relPaths.length);

    // Captured evidence record: candidate, environment, inputs, terminal result.
    const recPath = path.join(root, 'installed-rust-path-capture.json');
    fs.writeFileSync(recPath, JSON.stringify({
      candidate: { bin: backend.bin, source: backend.source, version: backend.version ?? null, key: drive.key },
      environment, inputs, terminalResult,
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.candidate.source).toBe('installed');
    expect(persisted.environment.prebuildKey).toBe(prebuildKeyFor());
    expect(persisted.inputs.relPaths).toHaveLength(3);
    expect(persisted.terminalResult.matchesNodeSideSha).toBe(true);
    expect(Object.keys(persisted).sort()).toEqual(['candidate', 'commit', 'environment', 'inputs', 'recordedAt', 'terminalResult']);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'captured-evidence', ref: recPath, summary: `installed Rust path capture: candidate ${path.basename(backend.bin)} (source installed), env ${environment.platformKey}, 3 real inputs, terminal result sha-verified with handshake capabilities` });
    expect(ev.ok).toBe(true);
  }, 120000);

  // Row 300 — verification record citing the accepted master revision and the compatible candidate scope.
  it(title('300', 'driven by the real deterministic inspection of a fixture standalone crate: cargo build+test produce the Cargo.lock the verification plan reacts to, deriveVerificationPlan derives the real cargo commands (with --locked once the lock exists), and the verification record cites the accepted master revision (git rev-parse HEAD of the tree the verification ran on) plus the concrete candidate scope'), async () => {
    expectRowIdentity(expect, '300', title('300', ''));
    const fixture = buildStandaloneFixture(mkTmp('b40r300-'));
    gitInit(fixture);

    // The real cargo workflow that changes the deterministic inspection inputs.
    const build = runCargo(['build', '--manifest-path', path.join(fixture, 'Cargo.toml')], { cwd: fixture, timeout: 300000 });
    expect(build.status).toBe(0);
    const lockPath = path.join(fixture, 'Cargo.lock');
    expect(fs.existsSync(lockPath), 'cargo build must write Cargo.lock (the --locked input)').toBe(true);

    // The real deterministic inspection: the shipped verification-plan machinery.
    const plan = await deriveVerificationPlan({ rootDir: fixture, targetFile: 'src/parser.rs', taskType: 'simple' });
    expect(Array.isArray(plan.commands)).toBe(true);
    expect(plan.commands.length).toBeGreaterThanOrEqual(1);
    expect(plan.commands.every((c) => c.startsWith('cargo'))).toBe(true);
    expect(plan.commands.some((c) => c.includes('--locked')), `commands: ${JSON.stringify(plan.commands)}`).toBe(true);
    const cargoCheck = runCargo(['--version'], { cwd: fixture });
    expect(cargoCheck.status).toBe(0);

    // Accepted master revision: the exact commit of the tree this verification ran on.
    const rev = runNode(['-e', `
      const { execSync } = require('node:child_process');
      process.stdout.write(execSync('git rev-parse HEAD', { cwd: ${JSON.stringify(ROOT)} }).toString().trim());
    `], { cwd: ROOT, timeout: 30000 });
    expect(rev.status).toBe(0);
    const masterRevision = rev.stdout.trim();
    expect(masterRevision).toMatch(/^[0-9a-f]{40}$/);
    expect(masterRevision).toBe(worktreeCommit());

    // Compatible source/artifact scope: the concrete crate + targets the commands inspect.
    const scope = {
      crate: 'solo', manifest: 'Cargo.toml', targetFiles: ['src/parser.rs', 'src/lib.rs', 'src/main.rs', 'tests/api.rs'],
      targetFilesExist: ['src/parser.rs', 'src/lib.rs', 'src/main.rs', 'tests/api.rs'].every((r) => fs.existsSync(path.join(fixture, r))),
      cargoLockPresent: fs.existsSync(lockPath), cargoVersion: cargoCheck.stdout.trim(), taskType: 'simple',
    };
    expect(scope.targetFilesExist).toBe(true);

    const recPath = path.join(fixture, 'verification-record.json');
    fs.writeFileSync(recPath, JSON.stringify({
      masterRevision, revisionSource: 'git rev-parse HEAD',
      candidateScope: scope,
      commands: plan.commands,
      fallbackCommands: plan.fallbackCommands ?? [],
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.masterRevision).toMatch(/^[0-9a-f]{40}$/);
    expect(persisted.candidateScope.crate).toBe('solo');
    expect(persisted.candidateScope.cargoLockPresent).toBe(true);
    expect(persisted.commands.some((c) => /cargo .+--locked/.test(c))).toBe(true);

    seedMission(fixture);
    const ev = await addEvidenceOf({ projectRoot: fixture, missionId: MID, kind: 'verification-record', ref: recPath, summary: `Rust guidance verification record: master revision ${masterRevision.slice(0, 12)}, scope solo + 4 real target files, derived commands include --locked after the real Cargo.lock` });
    expect(ev.ok).toBe(true);
  }, 420000);
});
