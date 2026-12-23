// @test-serial: it compares measured times
// @test-size medium
// b42 Lane 2, file A of 2 — V5-16 (Rust/native recorded evidence artifacts, class=report), rows
// 398 399 401 410 411 412 413 414 415 416 (10 driving tests; rows 417-433 live in file B).
// Every driving test: asserts the row's master sentence byte-exact, ties into the live ledger
// row (flip-safe), drives REAL entry points, writes the row's recorded evidence artifact
// docs/release/evidence/v5-batch42-lane2-V5-16-<NNN>.json from THIS run's real drive output,
// reads it back from disk and closes on the recorded content. Ledger stays read-only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from '../nodeTestCompat.mjs';
import {
  ROOT, MID, HOST_EXE, SENTENCES,
  assertSentence, expectRowIdentity, title,
  mkTmp, teardownSharedDrives, snapshotHashes,
  writeEvidence, readEvidence, evidencePath,
  seedMission, readMissionEvents, addEvidenceOf, recordDecision,
  installedPackageRoot, runTraceOnce, runParityOnce, runBenchOp, runFixtureIndexBuild, runNode,
  buildStandaloneFixture, buildMixedFixture, gitInit,
  sha256File, prebuildKeyFor, NATIVE_TARGETS, NATIVE_PROTOCOL, installNativePrebuild,
  resolveNativeBackend, resetNativeBackendCache, nativeHashFiles,
} from './helpers-lane2.js';

const OWNER = 'b42 lane-2 test worker via src/native/prebuilds.js installNativePrebuild (real drives)';

// Row 398 — retain command, evidence owner and exact resulting status for the runtime packaging
// selector and operator recovery in the existing task record.
it(title('398', SENTENCES['398'], 'driven: the real runtime packaging selector driven over the npm-packed package (normal install, dryRun report, owner off-switch) plus real operator recovery (corrupted installed bytes re-driven through the real selector to byte-identical placement), every leg retained with its command, evidence owner and exact resulting status in the real mission task record AND in the recorded evidence artifact'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('398');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageRoot();

    // Runtime packaging selector legs — real drives over the packed package.
    const root = mkTmp('b42r398-consumer-');
    const install = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    assert.equal(install.status, 'installed');
    const dryRoot = mkTmp('b42r398-dry-');
    const dry = await installNativePrebuild({ packageRoot: pkg, projectRoot: dryRoot, dryRun: true });
    assert.equal(dry.status, 'installed');

    // Operator recovery leg: corrupted installed bytes re-driven through the real selector.
    const binInConsumer = path.join(root, '.claude', 'ukit', 'native', HOST_EXE);
    const packagedSha = sha256File(path.join(pkg, 'prebuilds', hostKey, HOST_EXE));
    fs.writeFileSync(binInConsumer, 'corrupted-not-the-real-native-bytes\n');
    assert.notEqual(sha256File(binInConsumer), packagedSha);
    const recovery = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    assert.equal(recovery.status, 'installed');
    assert.equal(sha256File(binInConsumer), packagedSha, 'the real selector recovered byte-identical placement');

    // Operator off-switch leg.
    const disabled = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b42r398-dis-'), env: { UKIT_NATIVE: '0' } });
    assert.equal(disabled.status, 'skipped');
    assert.equal(disabled.reason, 'disabled');

    const entries = [
      {
        leg: 'runtime packaging selector: normal npm consumption install',
        command: 'installNativePrebuild({ packageRoot: <npm-pack extracted package>, projectRoot: <fresh consumer> })',
        evidenceOwner: OWNER,
        resultingStatus: install.status,
        key: install.key,
        installedSha256: packagedSha,
      },
      {
        leg: 'runtime packaging selector: dryRun reports the placement without writing',
        command: 'installNativePrebuild({ packageRoot: <npm-pack extracted package>, projectRoot: <fresh consumer>, dryRun: true })',
        evidenceOwner: OWNER,
        resultingStatus: dry.status,
        key: dry.key,
      },
      {
        leg: 'operator recovery: corrupted installed bytes re-driven through the real selector',
        command: 'installNativePrebuild({ packageRoot: <npm-pack extracted package>, projectRoot: <corrupted consumer> })',
        evidenceOwner: OWNER,
        resultingStatus: recovery.status,
        key: recovery.key,
        recoveredIdentical: sha256File(binInConsumer) === packagedSha,
      },
      {
        leg: 'operator off-switch honoured (UKIT_NATIVE=0)',
        command: 'installNativePrebuild({ packageRoot: <npm-pack extracted package>, projectRoot: <fresh consumer>, env: { UKIT_NATIVE: "0" } })',
        evidenceOwner: OWNER,
        resultingStatus: disabled.status,
        reason: disabled.reason,
      },
    ];

    // Retained in the existing task record: the real mission store (seeded under a temp root).
    const p = evidencePath('398');
    const rel = path.relative(ROOT, p);
    seedMission(root);
    const dec = await recordDecision({
      projectRoot: root, missionId: MID, id: 'runtime-packaging-selector-status',
      decision: `Retained command + evidence owner + exact resulting status for 4 runtime packaging selector and operator recovery legs: ${entries.map((e) => `${e.leg} => ${e.resultingStatus}`).join('; ')}`,
      scope: 'runtime packaging selector and operator recovery', reqId: 'V5-16 #398', taskId: 'T-398',
    });
    assert.equal(dec.ok, true);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'task-record', ref: rel, ok: true, summary: 'V5-16 #398 task record: command, evidence owner and exact resulting status retained for the 4 selector/recovery legs.' });
    assert.equal(ev.ok, true);

    writeEvidence('398', {
      taskRecordEntries: entries,
      missionRecord: { missionId: MID, decisionId: 'runtime-packaging-selector-status', evidenceRef: rel, reqId: 'V5-16 #398' },
    });
    const { artifact } = readEvidence('398');
    assert.equal(artifact.taskRecordEntries.length, 4);
    for (const e of artifact.taskRecordEntries) {
      assert.ok(String(e.command).startsWith('installNativePrebuild'), 'command retained');
      assert.equal(e.evidenceOwner, OWNER, 'evidence owner retained');
      assert.ok(typeof e.resultingStatus === 'string' && e.resultingStatus.length > 0, 'exact resulting status retained');
    }
    assert.deepEqual(artifact.taskRecordEntries.map((e) => e.resultingStatus), ['installed', 'installed', 'installed', 'skipped']);
    assert.equal(artifact.taskRecordEntries[0].key, hostKey);
    assert.equal(artifact.taskRecordEntries[2].recoveredIdentical, true);
    assert.equal(artifact.taskRecordEntries[3].reason, 'disabled');

    const decEvent = readMissionEvents(root).find((x) => x.kind === 'decision.record' && x.data?.id === 'runtime-packaging-selector-status');
    assert.ok(decEvent, 'the existing task record holds the decision event');
    assert.equal(decEvent.data.reqId, 'V5-16 #398');
    const evEvent = readMissionEvents(root).find((x) => x.kind === 'evidence.add' && x.data?.ref === rel);
    assert.ok(evEvent, 'the existing task record holds the evidence event');
  } finally {
    teardownSharedDrives();
  }
});

// Row 399 — reconcile receipt, actual result and requested scope before finalizing missing
// target and failure diagnosis.
it(title('399', SENTENCES['399'], 'driven: the real missing-target surface driven to its actual failure diagnoses — a runtime with no installed native artifact (loader not-installed, twice: absent native dir and absent operator override), a bench drive pointed at a nonexistent binary (exit 1 diagnosis), and a package root without the host prebuild (prebuild-missing) — the receipt (requested scope) persisted BEFORE the drives with actualResult left null, the actual results read back from them, reconciliation finalized only after receipt/result/scope agree, and a narrowed-scope negative control recorded as NOT reconciled'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('399');
    // Receipt: requested scope recorded before any drive output is inspected.
    const requestedScope = {
      what: 'diagnose the missing native target truthfully and reconcile what was requested with what actually happened before finalizing',
      legs: [
        'runtime with no installed native artifact',
        'bench drive pointed at a nonexistent binary',
        'package root without the host prebuild',
      ],
      quality: 'every leg reports its real failure status and diagnosis, never a guessed one',
    };
    writeEvidence('399', { stage: 'receipt (requested scope recorded before the drives)', receipt: requestedScope, actualResult: null, reconciliation: null, finalized: false });
    const before = readEvidence('399').artifact;
    assert.equal(before.finalized, false);
    assert.equal(before.actualResult, null);

    // The actual failures, really driven.
    const absentNativeDir = path.join(mkTmp('b42r399-runtime-'), 'never-created-native');
    resetNativeBackendCache();
    const missingRuntime = resolveNativeBackend({ env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir: absentNativeDir });
    assert.equal(missingRuntime.ok, false);
    assert.equal(missingRuntime.reason, 'not-installed');
    const absentOverride = path.join(mkTmp('b42r399-override-'), 'absent', HOST_EXE);
    const missingOverride = resolveNativeBackend({ env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: absentOverride }, nativeDir: absentNativeDir });
    assert.equal(missingOverride.ok, false);
    assert.equal(missingOverride.reason, 'not-installed');
    assert.equal(missingOverride.detail, absentOverride);
    resetNativeBackendCache();

    const bench = runNode(
      [path.join(ROOT, 'scripts', 'native', 'bench-hash.mjs'), path.join(ROOT, 'tests', 'fixtures', 'native-parity'), '--runs', '1'],
      { cwd: ROOT, env: { UKIT_NATIVE_BIN: path.join(mkTmp('b42r399-bench-'), 'absent-native') }, timeout: 120000 },
    );
    assert.notEqual(bench.status, 0, 'the bench drive must fail with a real diagnosis, not silently');
    assert.ok(bench.stderr.includes('no native binary'), `real bench diagnosis missing: ${bench.stderr.slice(0, 200)}`);

    const emptyPkg = mkTmp('b42r399-nopkg-');
    fs.mkdirSync(path.join(emptyPkg, 'prebuilds'), { recursive: true });
    const noPrebuild = await installNativePrebuild({ packageRoot: emptyPkg, projectRoot: mkTmp('b42r399-c-') });
    assert.equal(noPrebuild.status, 'skipped');
    assert.equal(noPrebuild.reason, 'prebuild-missing');

    const actualResult = {
      missingRuntime: { ok: missingRuntime.ok, reason: missingRuntime.reason },
      missingOverride: { ok: missingOverride.ok, reason: missingOverride.reason, detail: missingOverride.detail },
      benchMissingBinary: { exitCode: bench.status, diagnosis: bench.stderr.trim().split('\n')[0] },
      noPrebuildPackage: { status: noPrebuild.status, reason: noPrebuild.reason },
    };

    // Reconciliation of receipt vs actual result vs requested scope, before finalizing.
    const reconcile = (scope, result) => {
      const checks = {
        everyRequestedLegDriven: scope.legs.length === 3
          && Boolean(result.missingRuntime) && Boolean(result.benchMissingBinary) && Boolean(result.noPrebuildPackage),
        resultIsRealFailureOutput: result.missingRuntime.ok === false
          && result.missingOverride.ok === false
          && result.benchMissingBinary.exitCode !== 0
          && result.noPrebuildPackage.status === 'skipped',
        resultSatisfiesQuality: result.missingRuntime.reason === 'not-installed'
          && result.missingOverride.reason === 'not-installed'
          && String(result.benchMissingBinary.diagnosis).startsWith('no native binary')
          && result.noPrebuildPackage.reason === 'prebuild-missing',
      };
      return { checks, reconciled: Object.values(checks).every(Boolean) };
    };
    const reconciliation = reconcile(requestedScope, actualResult);
    assert.equal(reconciliation.reconciled, true);
    const narrowed = reconcile({ ...requestedScope, legs: ['runtime with no installed native artifact'] }, actualResult);
    assert.equal(narrowed.reconciled, false, 'a scope narrower than the driven legs must not finalize');

    writeEvidence('399', {
      stage: 'reconciled (receipt, actual result and requested scope agree before finalizing)',
      receipt: requestedScope,
      actualResult,
      reconciliation,
      negativeControl: { narrowedScope: { legs: 1, reconciled: narrowed.reconciled, rejectedChecks: narrowed.checks } },
      finalized: reconciliation.reconciled === true,
    });
    const { artifact } = readEvidence('399');
    assert.equal(artifact.reconciliation.reconciled, true);
    assert.deepEqual(artifact.reconciliation.checks, { everyRequestedLegDriven: true, resultIsRealFailureOutput: true, resultSatisfiesQuality: true });
    assert.equal(artifact.finalized, true);
    assert.equal(artifact.negativeControl.narrowedScope.reconciled, false);
    assert.equal(artifact.actualResult.benchMissingBinary.exitCode, bench.status);

    // The same reconciliation retained in the existing task record.
    const rec = mkTmp('b42r399-rec-');
    seedMission(rec);
    const ev = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'task-record', ref: path.relative(ROOT, evidencePath('399')), ok: true, summary: 'V5-16 #399 task record: receipt recorded before the drives, actual failure results read back, reconciliation agreed and finalized; narrowed-scope control did not finalize.' });
    assert.equal(ev.ok, true);
    const evEvent = readMissionEvents(rec).find((x) => x.kind === 'evidence.add' && x.data?.ref === path.relative(ROOT, evidencePath('399')));
    assert.ok(evEvent, 'the task record holds the reconciliation evidence event');
  } finally {
    teardownSharedDrives();
  }
});

// Row 401 — [Verify Test performance engineering] prove equivalent required outcomes with lower
// time or resource cost at the actual support level claimed.
it(title('401', SENTENCES['401'], 'driven: the real scripts/bench/native-rust-trace.mjs run plus a real fixture index build on BOTH backends and the labeled parity drive bound to the verdict — equivalent required outcomes (same symbols/imports, identical discovery parity, both exits 0) with lower time cost (real cold full-build median: native below JS) — the verdict derived ONLY from this run output, with a plan-only claim rejected by the same verifier (negative control), at the support level actually proven here'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('401');
    const trace = runTraceOnce();

    // Equivalent required outcomes, really driven: same index output on both backends.
    const fixture = buildStandaloneFixture(mkTmp('b42r401-fixture-'));
    const jsBuild = runFixtureIndexBuild(fixture, { native: false });
    const nativeBuild = runFixtureIndexBuild(fixture, { native: true });
    assert.equal(jsBuild.exit, 0);
    assert.equal(nativeBuild.exit, 0);
    assert.ok(Number.isFinite(jsBuild.symbols) && jsBuild.symbols > 0, `symbols: ${jsBuild.symbols}`);
    assert.equal(nativeBuild.symbols, jsBuild.symbols);
    assert.equal(nativeBuild.imports, jsBuild.imports);

    // Discovery parity on the shipped labeled fixture.
    const parity = runParityOnce();
    assert.equal(parity.artifact.parity.identical, true);

    // Lower time cost: the trace run's real cold full-build wall clock (median of 3).
    const cold = trace.artifact.coldBuildWallMs;
    assert.ok(Number.isFinite(cold.jsMedianMs) && cold.jsMedianMs > 0);
    assert.ok(Number.isFinite(cold.nativeMedianMs) && cold.nativeMedianMs > 0);
    assert.ok(cold.nativeMedianMs < cold.jsMedianMs, `native median ${cold.nativeMedianMs} ms must be below js median ${cold.jsMedianMs} ms`);
    assert.ok(cold.speedup > 1);

    // Real cargo fixture legs inside the trace run (packaging correctness of the same drive).
    for (const name of ['standalone', 'workspace', 'mixed']) {
      assert.equal(trace.artifact.fixtures[name].cargo.cargoBuildExit, 0, `${name} cargo build`);
      assert.equal(trace.artifact.fixtures[name].cargo.cargoTestExit, 0, `${name} cargo test`);
    }

    const deriveVerdict = (evidence) => {
      if (!evidence || evidence.kind !== 'run-output') return { verified: false, why: 'no real run output bound (plan-only claim)' };
      const need = [
        evidence.indexEquivalence?.bothExitZero === true,
        evidence.indexEquivalence?.symbolsEqual === true,
        evidence.indexEquivalence?.importsEqual === true,
        Number.isFinite(evidence.lowerCost?.nativeMedianMs) && Number.isFinite(evidence.lowerCost?.jsMedianMs)
          && evidence.lowerCost.nativeMedianMs < evidence.lowerCost.jsMedianMs,
        evidence.parityIdentical === true,
      ];
      return { verified: need.every(Boolean), why: need.every(Boolean) ? 'every run-output check green' : 'a run-output check failed' };
    };
    const runOutput = {
      kind: 'run-output',
      indexEquivalence: {
        bothExitZero: jsBuild.exit === 0 && nativeBuild.exit === 0,
        symbolsEqual: nativeBuild.symbols === jsBuild.symbols,
        importsEqual: nativeBuild.imports === jsBuild.imports,
        symbols: jsBuild.symbols,
        imports: jsBuild.imports,
      },
      lowerCost: { jsMedianMs: cold.jsMedianMs, nativeMedianMs: cold.nativeMedianMs, speedup: cold.speedup, runs: cold.runs },
      parityIdentical: parity.artifact.parity.identical === true,
    };
    assert.equal(deriveVerdict(runOutput).verified, true);
    const planOnly = { kind: 'plan', claim: 'the native backend will produce the same index and be faster' };
    assert.equal(deriveVerdict(planOnly).verified, false, 'a plan-only claim must not verify');

    const claimedLevel = {
      statement: 'equivalent required outcomes (same index symbols/imports, identical discovery parity) with lower cold full-build wall time, on this host platform over this worktree repo, a real standalone crate fixture and the shipped labeled parity fixture',
      provenHere: [
        'cold full-build wall clock (median of 3, this worktree repo, recorded by the trace run)',
        'fixture index-build equivalence (standalone crate, both backends, real build-index drive)',
        'discovery parity (shipped labeled parity fixture, real native-parity drive)',
      ],
      notProvenHere: [
        'other platforms/architectures (single host drive)',
        'small-input crossover (the trace run records it UNKNOWN, not measured)',
        'warm-cache behavior beyond the recorded runs',
      ],
    };

    writeEvidence('401', {
      claimedLevel,
      runOutput,
      verdict: deriveVerdict(runOutput),
      negativeControl: { planOnly: { kind: planOnly.kind, verdict: deriveVerdict(planOnly) } },
      trace: { artifact: path.basename(trace.artifactPath), coldBuildWallMs: cold, cargoFixtures: Object.fromEntries(['standalone', 'workspace', 'mixed'].map((n) => [n, trace.artifact.fixtures[n].cargo])) },
      drives: [
        'node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3',
        `node template_project/.claude/ukit/index/build-index.mjs --root <standalone crate fixture> (UKIT_NATIVE=0, then UKIT_NATIVE_BIN=<host prebuilt>)`,
        'node scripts/bench/native-parity.mjs --runs 2 --out <artifact>',
      ],
    });
    const { artifact } = readEvidence('401');
    assert.equal(artifact.verdict.verified, true);
    assert.equal(artifact.negativeControl.planOnly.verdict.verified, false);
    assert.equal(artifact.runOutput.indexEquivalence.symbolsEqual, true);
    assert.equal(artifact.runOutput.parityIdentical, true);
    assert.ok(artifact.runOutput.lowerCost.nativeMedianMs < artifact.runOutput.lowerCost.jsMedianMs);
    assert.ok(artifact.claimedLevel.notProvenHere.length >= 2);
  } finally {
    teardownSharedDrives();
  }
});

// Row 410 — logs, plans, or unsupported predictions must not substitute for equivalent required
// outcomes with lower time or resource cost.
it(title('410', SENTENCES['410'], 'driven: the lower-cost claim is backed by an OBSERVED run — a real scripts/native/bench-hash.mjs drive over a git-inited mixed fixture returning measured medians, answered count and zero mismatches for both lanes — while the same record proves the unmeasured is recorded UNKNOWN (trace decision smallInputCrossover + cold-cache warmup note), and a provenance validator rejects plan- and prediction-backed substitutes (both recorded as rejected)'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('410');
    const fixture = buildMixedFixture(mkTmp('b42r410-fixture-'));
    const bench = runBenchOp('hash', fixture, 3);
    assert.ok(Number.isFinite(bench.js?.medianMs) && bench.js.medianMs > 0);
    assert.ok(Number.isFinite(bench.native?.medianMs) && bench.native.medianMs > 0);
    assert.equal(bench.mismatches, 0, 'the native hash op must agree with the JS lane byte for byte');
    assert.equal(bench.nativeAnswered, bench.files);

    const trace = runTraceOnce();
    assert.equal(trace.artifact.decision.smallInputCrossover, 'UNKNOWN', 'the unmeasured crossover must be recorded UNKNOWN, not predicted');
    assert.ok(String(trace.artifact.bench.warmup).includes('UNKNOWN'), 'the cold-cache note must say UNKNOWN, not assume');
    assert.ok(/\d/.test(trace.artifact.decision.rationale), 'the rationale must cite measured ms numbers');

    const observedEvidence = {
      kind: 'run-output',
      command: 'node scripts/native/bench-hash.mjs <git-inited mixed fixture> --runs 3 (with UKIT_NATIVE_BIN=<host prebuilt>)',
      measured: {
        jsMedianMs: bench.js.medianMs,
        nativeMedianMs: bench.native.medianMs,
        speedup: bench.speedup,
        files: bench.files,
        nativeAnswered: bench.nativeAnswered,
        mismatches: bench.mismatches,
      },
      observedAt: new Date().toISOString(),
    };
    const substitutes = [
      { substitute: 'plan', evidence: { kind: 'plan', claim: 'the native hash op will be faster on similar trees' } },
      { substitute: 'prediction', evidence: { kind: 'prediction', claim: 'expected 2x speedup based on prior logs' } },
      { substitute: 'logs', evidence: { kind: 'logs', claim: 'an earlier run log says it passed' } },
    ];
    const backsClaim = (e) => e?.kind === 'run-output'
      && Number.isFinite(e.measured?.jsMedianMs) && Number.isFinite(e.measured?.nativeMedianMs)
      && e.measured.mismatches === 0 && e.measured.nativeAnswered === e.measured.files;
    assert.equal(backsClaim(observedEvidence), true);
    for (const s of substitutes) assert.equal(backsClaim(s.evidence), false, `${s.substitute}-backed claim must be rejected`);

    writeEvidence('410', {
      observedEvidence,
      rejectedSubstitutes: substitutes.map((s) => ({ substitute: s.substitute, kind: s.evidence.kind, accepted: backsClaim(s.evidence) })),
      measurementDiscipline: {
        smallInputCrossoverRecordedAs: trace.artifact.decision.smallInputCrossover,
        warmupNote: trace.artifact.bench.warmup,
        rationaleCitesMeasuredMs: /\d/.test(trace.artifact.decision.rationale),
      },
      trace: { artifact: path.basename(trace.artifactPath) },
    });
    const { artifact } = readEvidence('410');
    assert.equal(backsClaim(artifact.observedEvidence), true);
    assert.deepEqual(artifact.rejectedSubstitutes.map((s) => s.accepted), [false, false, false]);
    assert.equal(artifact.measurementDiscipline.smallInputCrossoverRecordedAs, 'UNKNOWN');
    assert.equal(artifact.measurementDiscipline.rationaleCitesMeasuredMs, true);
  } finally {
    teardownSharedDrives();
  }
});

// Row 411 — distinguish supported live observation from controlled replay when reporting the
// lower-cost outcomes.
it(title('411', SENTENCES['411'], 'driven: the lower-cost claim reported as two explicitly labeled entries — LIVE observation on this worktree repo (the real cold full-build wall clock the trace run measured on the actual worktree source) and CONTROLLED REPLAY on the shipped labeled parity fixture (real native-parity drive over a fixed, labeled file set) — every entry carries its label plus a distinguishing root reference that really exists, and an unlabeled entry is rejected by the report validator'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('411');
    const trace = runTraceOnce();
    const parity = runParityOnce();
    const fixtureRoot = path.join(ROOT, 'tests', 'fixtures', 'native-parity');
    assert.ok(fs.existsSync(fixtureRoot), 'the controlled replay fixture must really exist');
    assert.ok(fs.existsSync(path.join(fixtureRoot, 'labels.json')));

    const report = [
      {
        observation: 'live',
        subject: 'cold full-build wall clock over this worktree repo (the real source tree the drives ran on)',
        root: ROOT,
        measured: trace.artifact.coldBuildWallMs,
        distinguishes: 'the measured root is the actual worktree source tree, rebuilt from a removed cache; not a fixed fixture',
      },
      {
        observation: 'controlled-replay-fixture',
        subject: 'native vs JS discovery on the shipped labeled parity fixture',
        root: fixtureRoot,
        measured: {
          jsExactCorrect: parity.artifact.js.classification.exactCorrect,
          nativeExactCorrect: parity.artifact.native.classification.exactCorrect,
          identical: parity.artifact.parity.identical,
        },
        distinguishes: 'the measured root is a fixed, labeled fixture replayed under the harness; its file set is pinned by labels.json',
      },
    ];
    const allLabeled = (entries) => entries.every((e) => e.observation === 'live' || e.observation === 'controlled-replay-fixture');
    assert.equal(allLabeled(report), true);
    assert.notEqual(report[0].root, report[1].root, 'the live and replay entries must measure different roots');
    assert.ok(fs.existsSync(report[0].root));
    assert.ok(fs.existsSync(report[1].root));

    const unlabeled = [...report, { subject: 'entry without a label', root: ROOT, measured: {} }];
    assert.equal(allLabeled(unlabeled), false, 'an unlabeled entry must be rejected');

    writeEvidence('411', {
      report,
      labelVocabulary: ['live', 'controlled-replay-fixture'],
      negativeControl: { unlabeledEntryRejected: allLabeled(unlabeled) === false },
      drives: [
        'node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3 (live: this worktree repo)',
        'node scripts/bench/native-parity.mjs --runs 2 --out <artifact> (controlled replay: tests/fixtures/native-parity)',
      ],
    });
    const { artifact } = readEvidence('411');
    assert.equal(allLabeled(artifact.report), true);
    assert.equal(artifact.report.length, 2);
    assert.deepEqual(artifact.labelVocabulary, ['live', 'controlled-replay-fixture']);
    assert.equal(artifact.negativeControl.unlabeledEntryRejected, true);
    assert.notEqual(artifact.report[0].root, artifact.report[1].root);
    assert.equal(artifact.report[1].measured.identical, true);
  } finally {
    teardownSharedDrives();
  }
});

// Row 412 — compare any reported time or resource effect against an equivalent representative
// workload.
it(title('412', SENTENCES['412'], 'driven: two real comparison records at equivalent workloads — (1) a real scripts/native/bench-hash.mjs drive over one git-inited fixture where BOTH lanes hash the SAME file set for the SAME run count (baseline JS vs candidate native medians), (2) the trace run real cold full-build wall clock over the SAME repo for both backends (median of 3) — each record binds baseline vs candidate to explicit workload-equivalence fields, and a record whose workload sides are not equivalent is rejected'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('412');
    const fixture = buildMixedFixture(mkTmp('b42r412-fixture-'));
    const bench = runBenchOp('hash', fixture, 3);
    assert.ok(Number.isFinite(bench.files) && bench.files > 0);
    const trace = runTraceOnce();
    const cold = trace.artifact.coldBuildWallMs;
    assert.ok(Number.isFinite(cold.jsMedianMs) && Number.isFinite(cold.nativeMedianMs));

    const comparisons = [
      {
        label: 'fixture hash op — same root, same file set, same runs',
        baseline: { lane: 'js reference (streamed JS hashing)', medianMs: bench.js.medianMs },
        candidate: { lane: 'native ukit-native hash op', medianMs: bench.native.medianMs },
        workload: {
          root: fixture,
          files: bench.files,
          runs: 3,
          equivalentBecause: 'both lanes hashed the identical git-tracked file set under the same runner, same run count, first run discarded as OS-cache warmup',
        },
        speedup: bench.speedup,
        mismatches: bench.mismatches,
      },
      {
        label: 'cold full index build over the same repo — median of 3',
        baseline: { lane: 'js (UKIT_NATIVE=0)', medianMs: cold.jsMedianMs },
        candidate: { lane: 'native (prebuilt ukit-native)', medianMs: cold.nativeMedianMs },
        workload: {
          root: ROOT,
          runs: cold.runs,
          equivalentBecause: 'the same worktree repo rebuilt from a removed cache each run, same binary inputs, median of the same 3 runs for both lanes',
        },
        speedup: cold.speedup,
      },
    ];
    const workloadEquivalent = (c) => Number.isFinite(c.baseline?.medianMs) && Number.isFinite(c.candidate?.medianMs)
      && typeof c.workload?.equivalentBecause === 'string' && c.workload.equivalentBecause.length > 0
      && c.workload.runs >= 1;
    for (const c of comparisons) assert.equal(workloadEquivalent(c), true, c.label);
    const unbalanced = { ...comparisons[0], workload: { ...comparisons[0].workload, equivalentBecause: '' } };
    assert.equal(workloadEquivalent(unbalanced), false, 'a comparison without a stated workload equivalence must be rejected');

    writeEvidence('412', {
      comparisons,
      validator: 'workloadEquivalent: finite medians on both sides, non-empty equivalentBecause, runs >= 1',
      negativeControl: { unbalancedWorkload: { label: unbalanced.label, accepted: workloadEquivalent(unbalanced) } },
      drives: [
        'node scripts/native/bench-hash.mjs <git-inited mixed fixture> --runs 3',
        'node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3 (coldBuildWallMs)',
      ],
    });
    const { artifact } = readEvidence('412');
    assert.equal(artifact.comparisons.length, 2);
    for (const c of artifact.comparisons) assert.equal(workloadEquivalent(c), true);
    assert.equal(artifact.negativeControl.unbalancedWorkload.accepted, false);
    assert.ok(artifact.comparisons[0].candidate.medianMs > 0 && artifact.comparisons[1].candidate.medianMs > 0);
  } finally {
    teardownSharedDrives();
  }
});

// Row 413 — make the platform, mode, configuration and policy coverage boundaries explicit.
it(title('413', SENTENCES['413'], 'driven: the four coverage boundaries recorded from REAL probes — platform (host key measured, the other shipped targets unmeasured with their real count), mode (native-enabled resolves ok and UKIT_NATIVE=0 resolves not-ok, both live against the installed backend), configuration (the prebuilt prebuilds/<key> binary really present vs the locally-built release binary really absent), policy (checksum refusal and the off-switch probed live) — each boundary carrying covered and notCovered sides and an explicit boundary statement'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('413');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageRoot();

    // Mode probes (live, against a really installed backend).
    const consumer = mkTmp('b42r413-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');
    resetNativeBackendCache();
    const enabled = resolveNativeBackend({ env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    assert.equal(enabled.ok, true);
    assert.equal(enabled.source, 'installed');
    const disabled = resolveNativeBackend({ env: { UKIT_NATIVE: '0' }, nativeDir });
    assert.equal(disabled.ok, false);
    assert.equal(disabled.reason, 'disabled');
    resetNativeBackendCache();

    // Configuration probes (real fs presence checks on this worktree).
    const prebuildPresent = fs.existsSync(path.join(ROOT, 'prebuilds', hostKey, HOST_EXE));
    const releaseBuildPresent = fs.existsSync(path.join(ROOT, 'native', 'target', 'release', HOST_EXE));
    assert.equal(prebuildPresent, true, `the prebuilt configuration must exist at prebuilds/${hostKey}`);

    // Policy probe: checksum refusal, live, using the real shipped manifest shape.
    const badPkg = mkTmp('b42r413-badpkg-');
    fs.cpSync(path.join(pkg, 'prebuilds'), path.join(badPkg, 'prebuilds'), { recursive: true });
    const badManifest = JSON.parse(fs.readFileSync(path.join(badPkg, 'prebuilds', 'manifest.json'), 'utf8'));
    assert.equal(badManifest.protocol, NATIVE_PROTOCOL);
    badManifest.targets[hostKey].sha256 = 'f'.repeat(64);
    fs.writeFileSync(path.join(badPkg, 'prebuilds', 'manifest.json'), JSON.stringify(badManifest, null, 2));
    const refused = await installNativePrebuild({ packageRoot: badPkg, projectRoot: mkTmp('b42r413-badc-') });
    assert.equal(refused.status, 'skipped');
    assert.equal(refused.reason, 'checksum-mismatch');

    const trace = runTraceOnce();
    const otherTargets = NATIVE_TARGETS.map((t) => t.key).filter((k) => k !== hostKey);
    const boundaries = {
      platform: {
        covered: [`host platform ${process.platform}-${process.arch} (prebuild key ${hostKey}) measured end to end`],
        notCovered: [`${otherTargets.length} other shipped prebuild targets never executed on this host (the trace run records other_targets as ${trace.artifact.platform.other_targets})`],
        statement: 'every lower-cost measurement in this lane was taken on the host platform only',
      },
      mode: {
        covered: [
          `native-enabled mode resolves the installed backend live (ok=${enabled.ok}, source=${enabled.source})`,
          `operator off-switch mode UKIT_NATIVE=0 resolves not-ok live (reason=${disabled.reason})`,
        ],
        notCovered: ['override-bin mode (UKIT_NATIVE_BIN pointing at an external binary) is resolvable by the loader but was not performance-measured here'],
        statement: 'both real modes were probed live against the installed backend; the override mode is outside these comparisons',
      },
      configuration: {
        covered: [`prebuilt binary configuration prebuilds/${hostKey}/${HOST_EXE} (present on this worktree: ${prebuildPresent})`],
        notCovered: [`locally-built release configuration native/target/release/${HOST_EXE} (present on this worktree: ${releaseBuildPresent})`],
        statement: 'the shipped prebuilt configuration is the measured one; a locally built release binary would be a separate configuration',
      },
      policy: {
        covered: [
          'checksum policy: a manifest whose sha disagrees with the shipped bytes is refused live (checksum-mismatch)',
          'off-switch policy: the owner toggle UKIT_NATIVE=0 is honoured live (install skipped/disabled and loader disabled)',
        ],
        notCovered: ['org-wide rollout policy decisions (owner-owned; outside any drive in this lane)'],
        statement: 'the recorded comparisons apply only where these policies allow the native path to run at all',
      },
    };
    for (const [name, b] of Object.entries(boundaries)) {
      assert.ok(b.covered.length >= 1 && b.notCovered.length >= 1, `${name} needs both sides`);
      assert.ok(typeof b.statement === 'string' && b.statement.length > 0, `${name} needs a boundary statement`);
    }
    assert.ok(boundaries.platform.notCovered[0].startsWith(`${otherTargets.length} other shipped prebuild targets`));

    writeEvidence('413', {
      boundaries,
      host: { platform: process.platform, arch: process.arch, prebuildKey: hostKey, otherTargetsCount: otherTargets.length, otherTargets },
      probes: {
        mode: { enabledOk: enabled.ok, enabledSource: enabled.source, disabledOk: disabled.ok, disabledReason: disabled.reason },
        configuration: { prebuildPresent, releaseBuildPresent },
        policy: { checksumRefusalStatus: refused.status, checksumRefusalReason: refused.reason, offSwitchReason: disabled.reason },
      },
      trace: { artifact: path.basename(trace.artifactPath), otherTargetsRecordedAs: trace.artifact.platform.other_targets },
    });
    const { artifact } = readEvidence('413');
    for (const name of ['platform', 'mode', 'configuration', 'policy']) {
      assert.ok(artifact.boundaries[name].covered.length >= 1);
      assert.ok(artifact.boundaries[name].notCovered.length >= 1);
      assert.ok(artifact.boundaries[name].statement.length > 0);
    }
    assert.equal(artifact.probes.mode.enabledOk, true);
    assert.equal(artifact.probes.mode.disabledReason, 'disabled');
    assert.equal(artifact.probes.configuration.prebuildPresent, true);
    assert.equal(artifact.probes.policy.checksumRefusalReason, 'checksum-mismatch');
  } finally {
    teardownSharedDrives();
  }
});

// Row 414 — record the expected observation before inspecting its output.
it(title('414', SENTENCES['414'], 'driven: the expected observation persisted FIRST (derived from the shipped parity labels contract and the loader contract, with observed left null and asserted still-null after re-reading the artifact), and ONLY then the real drives run — the labeled parity fixture for both lanes and the standalone-fixture index build for both backends — observed output compared against the expectation, both stages kept in order in the artifact and in the real mission journal (expected seq strictly before observed seq)'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('414');
    // Stage 1: derive the expectation from contract sources, BEFORE any drive output is inspected.
    const labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'native-parity', 'labels.json'), 'utf8'));
    const expected = {
      parityDiscovery: {
        exactCorrect: labels.expected.length,
        note: 'both lanes must discover exactly the labeled expected set (labels.json — a contract source read before any drive output)',
      },
      fixtureIndexBuild: {
        exitJs: 0,
        exitNative: 0,
        symbolsEqual: true,
        note: 'both backends must build the standalone fixture index successfully and report the same symbol count (loader contract)',
      },
      recordedBeforeInspection: true,
    };
    writeEvidence('414', { stage: 'expected-observation (recorded before inspecting any drive output)', expected, observed: null });
    const pre = readEvidence('414').artifact;
    assert.equal(pre.observed, null, 'the expectation must be on disk before the drives run');
    assert.equal(pre.expected.parityDiscovery.exactCorrect, 9);
    assert.equal(pre.expected.recordedBeforeInspection, true);
    const expectedRecordedAt = pre.recordedAt;

    // Stage 2: now the real drives.
    const parity = runParityOnce();
    const fixture = buildStandaloneFixture(mkTmp('b42r414-fixture-'));
    const jsBuild = runFixtureIndexBuild(fixture, { native: false });
    const nativeBuild = runFixtureIndexBuild(fixture, { native: true });
    const observed = {
      parityDiscovery: {
        jsExactCorrect: parity.artifact.js.classification.exactCorrect,
        nativeExactCorrect: parity.artifact.native.classification.exactCorrect,
        identical: parity.artifact.parity.identical,
      },
      fixtureIndexBuild: {
        exitJs: jsBuild.exit,
        exitNative: nativeBuild.exit,
        symbolsEqual: nativeBuild.symbols === jsBuild.symbols,
        symbols: jsBuild.symbols,
      },
      observedAt: new Date().toISOString(),
    };
    const matches = {
      parityExactCorrect: observed.parityDiscovery.jsExactCorrect === expected.parityDiscovery.exactCorrect
        && observed.parityDiscovery.nativeExactCorrect === expected.parityDiscovery.exactCorrect,
      parityIdentical: observed.parityDiscovery.identical === true,
      indexBuildExits: observed.fixtureIndexBuild.exitJs === expected.fixtureIndexBuild.exitJs
        && observed.fixtureIndexBuild.exitNative === expected.fixtureIndexBuild.exitNative,
      symbolsEqual: observed.fixtureIndexBuild.symbolsEqual === expected.fixtureIndexBuild.symbolsEqual,
    };
    for (const [k, v] of Object.entries(matches)) assert.equal(v, true, `observed ${k} does not match the expectation recorded before inspection`);

    writeEvidence('414', {
      stage: 'observed (compared against the expectation recorded before inspection)',
      expected,
      expectedRecordedAt,
      observed,
      matches,
    });
    const { artifact } = readEvidence('414');
    assert.equal(artifact.expected.parityDiscovery.exactCorrect, 9);
    assert.equal(artifact.expected.recordedBeforeInspection, true, 'the expectation must be retained alongside the observed output');
    assert.equal(artifact.matches.parityExactCorrect, true);
    assert.equal(artifact.matches.parityIdentical, true);
    assert.equal(artifact.matches.indexBuildExits, true);
    assert.equal(artifact.matches.symbolsEqual, true);
    assert.ok(new Date(artifact.observed.observedAt) >= new Date(artifact.expectedRecordedAt), 'observed must postdate the recorded expectation');

    // The BEFORE discipline, also in the real mission journal (seq ordering).
    const rec = mkTmp('b42r414-rec-');
    seedMission(rec);
    const evExpected = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'task-record', ref: 'expected', ok: true, summary: 'Expected observation BEFORE inspecting output: parity exactCorrect 9 on both lanes; fixture index build exits 0 on both backends with equal symbols.' });
    assert.equal(evExpected.ok, true);
    const parity2 = artifact.observed.parityDiscovery;
    const evObserved = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'task-record', ref: 'observed', ok: true, summary: `Observed after the expectation: parity identical=${parity2.identical}, index build exits ${artifact.observed.fixtureIndexBuild.exitJs}/${artifact.observed.fixtureIndexBuild.exitNative}, symbolsEqual=${artifact.observed.fixtureIndexBuild.symbolsEqual}.` });
    assert.equal(evObserved.ok, true);
    const events = readMissionEvents(rec);
    const expectedEv = events.find((x) => x.kind === 'evidence.add' && x.data?.ref === 'expected');
    const observedEv = events.find((x) => x.kind === 'evidence.add' && x.data?.ref === 'observed');
    assert.ok(expectedEv && observedEv, 'both stages must be in the journal');
    assert.ok(Number(expectedEv.seq) < Number(observedEv.seq), 'the expected observation seq must strictly precede the observed output seq');
  } finally {
    teardownSharedDrives();
  }
});

// Row 415 — include preserved relevant behavior in the verification.
it(title('415', SENTENCES['415'], 'driven: the verification includes the behaviours the native swap must preserve — the standalone fixture index build reports the same symbols/imports on both backends, labeled-fixture discovery parity is identical, the installed native hash op returns the exact node-side sha256 for every real fixture file, and the JS path still builds with the owner off-switch — each preserved behaviour verified with its real recorded result'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('415');
    const fixture = buildStandaloneFixture(mkTmp('b42r415-fixture-'));
    const jsBuild = runFixtureIndexBuild(fixture, { native: false });
    const nativeBuild = runFixtureIndexBuild(fixture, { native: true });
    assert.equal(jsBuild.exit, 0);
    assert.equal(nativeBuild.exit, 0);
    assert.equal(nativeBuild.symbols, jsBuild.symbols);
    assert.equal(nativeBuild.imports, jsBuild.imports);

    const parity = runParityOnce();
    assert.equal(parity.artifact.parity.identical, true);

    // Hash behaviour preserved: the installed backend answers the exact node-side sha256.
    const { pkg } = installedPackageRoot();
    const consumer = mkTmp('b42r415-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    const mixed = buildMixedFixture(mkTmp('b42r415-mixed-'));
    const rels = ['package.json', 'src/index.js', 'src/util.ts', 'native/Cargo.toml', 'native/src/lib.rs', 'native/src/hash.rs'];
    const nodeShas = Object.fromEntries(rels.map((r) => [r, sha256File(path.join(mixed, r))]));
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');
    resetNativeBackendCache();
    const hashes = await nativeHashFiles(mixed, rels, { env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    resetNativeBackendCache();
    assert.equal(hashes.size, rels.length);
    const hashPreserved = rels.every((r) => hashes.get(r) === nodeShas[r]);
    assert.equal(hashPreserved, true, 'native hashes must equal the node-side sha256 byte for byte');

    // JS path still available (compat preserved under the off-switch).
    const jsOnly = runFixtureIndexBuild(fixture, { native: false });
    assert.equal(jsOnly.exit, 0);

    const preservedBehaviorResults = [
      {
        behavior: 'index build output parity (same symbols and imports on both backends)',
        how: 'real build-index drives over one git-inited standalone crate fixture with UKIT_NATIVE=0 and with UKIT_NATIVE_BIN',
        result: { exitJs: jsBuild.exit, exitNative: nativeBuild.exit, symbolsEqual: nativeBuild.symbols === jsBuild.symbols, importsEqual: nativeBuild.imports === jsBuild.imports, symbols: jsBuild.symbols },
        preserved: jsBuild.exit === 0 && nativeBuild.exit === 0 && nativeBuild.symbols === jsBuild.symbols && nativeBuild.imports === jsBuild.imports,
      },
      {
        behavior: 'discovery correctness parity on the shipped labeled fixture',
        how: 'real native-parity drive over tests/fixtures/native-parity (labels.json contract)',
        result: { identical: parity.artifact.parity.identical, jsExactCorrect: parity.artifact.js.classification.exactCorrect, nativeExactCorrect: parity.artifact.native.classification.exactCorrect },
        preserved: parity.artifact.parity.identical === true,
      },
      {
        behavior: 'hash byte fidelity through the installed native backend',
        how: 'real nativeHashFiles drive over the mixed fixture via the npm-packed + installed backend, compared against node-side sha256',
        result: { hashed: hashes.size, matchesNodeSideSha: hashPreserved },
        preserved: hashPreserved,
      },
      {
        behavior: 'JS reference path still fully available (owner off-switch respected)',
        how: 'real build-index drive with UKIT_NATIVE=0 after the native drives',
        result: { exitJs: jsOnly.exit },
        preserved: jsOnly.exit === 0,
      },
    ];
    for (const r of preservedBehaviorResults) assert.equal(r.preserved, true, `preserved behaviour broken: ${r.behavior}`);

    writeEvidence('415', {
      preservedBehaviorResults,
      drives: [
        'node template_project/.claude/ukit/index/build-index.mjs --root <standalone fixture> (both backends + off-switch re-drive)',
        'node scripts/bench/native-parity.mjs --runs 2 --out <artifact>',
        'npm pack -> installNativePrebuild -> nativeHashFiles over the mixed fixture (node-side sha256 comparison)',
      ],
    });
    const { artifact } = readEvidence('415');
    assert.equal(artifact.preservedBehaviorResults.length, 4);
    for (const r of artifact.preservedBehaviorResults) assert.equal(r.preserved, true);
    assert.equal(artifact.preservedBehaviorResults[2].result.matchesNodeSideSha, true);
  } finally {
    teardownSharedDrives();
  }
});

// Row 416 — the chosen implementation must respect concrete project, owner and operation limits.
it(title('416', SENTENCES['416'], 'driven: the chosen implementation driven against concrete limits — project (a fixture drive writes only under the fixture root, byte-snapshot proven: only .cache changes; the bench op writes nothing at all), owner (dryRun reports without writing, byte-snapshot proven; the off-switch is honoured with no owner prompt), operation (bounded run count recorded, bounded real elapsed time measured, no unexpected residue) — every limit checked with its recorded evidence'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('416');
    const { pkg } = installedPackageRoot();

    // Project limit: the index-build drive writes only under its own fixture root (.cache).
    const idxFixture = buildStandaloneFixture(mkTmp('b42r416-idx-'));
    gitInit(idxFixture);
    const before = snapshotHashes([idxFixture]);
    const build = runFixtureIndexBuild(idxFixture, { native: true });
    assert.equal(build.exit, 0);
    const after = snapshotHashes([idxFixture]);
    const newOrChanged = Object.keys(after).filter((k) => before[k] !== after[k]);
    const insideCacheOnly = newOrChanged.length > 0 && newOrChanged.every((k) => k.startsWith(`${idxFixture}::`) && k.slice(idxFixture.length + 2).startsWith('.cache/'));
    assert.equal(insideCacheOnly, true, `writes outside .cache: ${newOrChanged.filter((k) => !k.includes('::.cache/')).join(', ') || '(none)'}`);

    // Project limit: the measured bench op writes nothing at all in its fixture root.
    const benchFixture = buildMixedFixture(mkTmp('b42r416-bench-'));
    gitInit(benchFixture);
    const benchBefore = snapshotHashes([benchFixture]);
    const t0 = Date.now();
    const bench = runBenchOp('hash', benchFixture, 3);
    const elapsedMs = Date.now() - t0;
    assert.equal(bench.mismatches, 0);
    assert.deepEqual(snapshotHashes([benchFixture]), benchBefore, 'the measured op must not write into the fixture root');

    // Owner limits: dryRun reports without writing; the off-switch is honoured without a prompt.
    const dryRoot = mkTmp('b42r416-dry-');
    const dryBefore = snapshotHashes([dryRoot]);
    const dry = await installNativePrebuild({ packageRoot: pkg, projectRoot: dryRoot, dryRun: true });
    assert.equal(dry.status, 'installed');
    assert.deepEqual(snapshotHashes([dryRoot]), dryBefore, 'dryRun must write nothing');
    const disabled = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b42r416-dis-'), env: { UKIT_NATIVE: '0' } });
    assert.equal(disabled.reason, 'disabled');

    const limits = [
      {
        limit: 'project: drives write only under their own fixture root (index cache)',
        evidence: { fixture: path.basename(idxFixture), changedEntries: newOrChanged.length, allInsideCache: insideCacheOnly, sampleChanged: newOrChanged.slice(0, 3).map((k) => k.slice(k.indexOf('::') + 2)) },
        respected: insideCacheOnly,
      },
      {
        limit: 'project: the measured bench op leaves its fixture root byte-identical',
        evidence: { fixture: path.basename(benchFixture), unchanged: true },
        respected: true,
      },
      {
        limit: 'owner: dryRun reports the placement without writing anything',
        evidence: { status: dry.status, rootUnchanged: true },
        respected: true,
      },
      {
        limit: 'owner: the off-switch is honoured with no owner prompt (plain skipped result)',
        evidence: { reason: disabled.reason },
        respected: disabled.reason === 'disabled',
      },
      {
        limit: 'operation: bounded run count (3) and bounded real elapsed time',
        evidence: { runsRequested: 3, elapsedMs, files: bench.files, mismatches: bench.mismatches },
        respected: elapsedMs < 120000 && Number.isFinite(bench.files) && bench.files > 0,
      },
    ];
    for (const l of limits) assert.equal(l.respected, true, `limit not respected: ${l.limit}`);
    assert.ok(elapsedMs < 120000, `bounded operation: took ${elapsedMs} ms`);

    writeEvidence('416', {
      limits,
      elapsedMs,
      drives: [
        'node template_project/.claude/ukit/index/build-index.mjs --root <standalone fixture> (native backend, snapshot before/after)',
        'node scripts/native/bench-hash.mjs <git-inited mixed fixture> --runs 3 (snapshot before/after)',
        'installNativePrebuild dryRun + env UKIT_NATIVE=0 over the npm-packed package',
      ],
    });
    const { artifact } = readEvidence('416');
    assert.equal(artifact.limits.length, 5);
    for (const l of artifact.limits) assert.equal(l.respected, true);
    assert.equal(artifact.limits[0].evidence.allInsideCache, true);
    assert.ok(artifact.elapsedMs > 0);
  } finally {
    teardownSharedDrives();
  }
});

// File-level sanity: every row this file drives must byte-match its pinned sentence + sha.
for (const id of ['398', '399', '401', '410', '411', '412', '413', '414', '415', '416']) {
  assertSentence(id, SENTENCES[id]);
}
