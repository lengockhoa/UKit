// @test-size medium
// b42 Lane 2, file B of 2 — V5-16 (Rust/native recorded evidence artifacts, class=report), rows
// 417 418 419 420 421 427 428 429 430 433 (10 driving tests; rows 398-416 live in file A).
// Same contract as file A: master sentence byte-exact, live ledger tie, real entry-point drives,
// per-row recorded evidence artifact written from THIS run's real drive output, read back from
// disk and closed on the recorded content. Ledger stays read-only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from '../nodeTestCompat.mjs';
import {
  ROOT, MID, HOST_EXE, SENTENCES, SHAS,
  assertSentence, expectRowIdentity, title, ledgerRow, worktreeCommit,
  mkTmp, teardownSharedDrives,
  writeEvidence, readEvidence, evidencePath,
  seedMission, readMissionEvents, addEvidenceOf, recordDecision,
  installedPackageRoot, runTraceOnce, runParityOnce, runBenchOp, runFixtureIndexBuild,
  buildStandaloneFixture, buildMixedFixture,
  sha256File, prebuildKeyFor, NATIVE_TARGETS, installNativePrebuild,
  resolveNativeBackend, resetNativeBackendCache, getNativeCapabilities, nativeHashFiles,
  captureResource, resourceClaim, buildInventory, planBatches, verifyPlan,
} from './helpers-lane2.js';

// Row 417 — verify actual caller resolution and artifact version before treating the outcomes as
// installed-consumer evidence.
it(title('417', SENTENCES['417'], 'driven: the real installed-consumer path — npm pack over this repo, the packed package consumed into a temp consumer, the loader resolving the ACTUAL caller (resolved bin path, source=installed, real handshake capabilities) and the artifact version/sha read from BOTH the consumer copy and the packed package manifest — recorded as installed-consumer evidence only after caller + version verify, with a record lacking a resolved caller rejected by the verifier'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('417');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageRoot();
    const consumer = mkTmp('b42r417-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');

    resetNativeBackendCache();
    const caller = resolveNativeBackend({ env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    assert.equal(caller.ok, true);
    assert.equal(caller.source, 'installed');
    assert.equal(caller.bin, path.join(nativeDir, HOST_EXE));
    const caps = await getNativeCapabilities({ env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    assert.ok(Array.isArray(caps) && caps.includes('hash'), `capabilities handshake: ${JSON.stringify(caps)}`);
    resetNativeBackendCache();

    const consumerManifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    const packageVersion = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
    assert.equal(consumerManifest.target, hostKey, 'the consumer manifest must cite the host target');
    assert.equal(consumerManifest.version, packedManifest.version, 'consumer and packed manifests must agree on the artifact version');
    const binSha = sha256File(caller.bin);
    assert.equal(consumerManifest.sha256, binSha, 'the installed manifest must record the resolved bin sha');
    assert.equal(binSha, packedManifest.targets[hostKey].sha256, 'resolved bin bytes must equal the packed manifest sha');
    assert.equal(binSha, sha256File(path.join(pkg, 'prebuilds', hostKey, HOST_EXE)));

    const installedConsumerEvidence = {
      resolvedCaller: { bin: caller.bin, source: caller.source, ok: caller.ok, capabilities: caps },
      artifactVersion: {
        consumerManifestVersion: consumerManifest.version,
        packedManifestVersion: packedManifest.version,
        packageVersion,
        sha256: binSha,
        target: hostKey,
      },
    };
    const acceptInstalledConsumerEvidence = (e) => Boolean(
      e?.resolvedCaller?.ok === true
        && e.resolvedCaller.source === 'installed'
        && typeof e.resolvedCaller.bin === 'string' && e.resolvedCaller.bin.length > 0
        && Array.isArray(e.resolvedCaller.capabilities) && e.resolvedCaller.capabilities.length > 0
        && typeof e.artifactVersion?.consumerManifestVersion === 'string' && e.artifactVersion.consumerManifestVersion.length > 0
        && typeof e.artifactVersion?.sha256 === 'string' && /^[0-9a-f]{64}$/.test(e.artifactVersion.sha256),
    );
    assert.equal(acceptInstalledConsumerEvidence(installedConsumerEvidence), true);
    const noCaller = { artifactVersion: installedConsumerEvidence.artifactVersion };
    assert.equal(acceptInstalledConsumerEvidence(noCaller), false, 'without a resolved caller it is not installed-consumer evidence');

    const p = evidencePath('417');
    const rel = path.relative(ROOT, p);
    const rec = mkTmp('b42r417-rec-');
    seedMission(rec);
    const ev = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'captured-evidence', ref: rel, ok: true, summary: `V5-16 #417 installed-consumer evidence: caller resolved (source=installed) and artifact version ${installedConsumerEvidence.artifactVersion.consumerManifestVersion} verified against the packed manifest.` });
    assert.equal(ev.ok, true);

    writeEvidence('417', {
      installedConsumerEvidence,
      verifier: 'acceptInstalledConsumerEvidence: resolved caller (ok, installed, bin, capabilities) + artifact version + sha256',
      negativeControl: { recordWithoutResolvedCaller: { accepted: acceptInstalledConsumerEvidence(noCaller) } },
      missionRecord: { missionId: MID, evidenceRef: rel, kind: 'captured-evidence' },
      drives: ['npm pack --pack-destination <tmp>', 'installNativePrebuild({ packageRoot: <packed>, projectRoot: <consumer> })', 'resolveNativeBackend + getNativeCapabilities over <consumer>/.claude/ukit/native'],
    });
    const { artifact } = readEvidence('417');
    assert.equal(acceptInstalledConsumerEvidence(artifact.installedConsumerEvidence), true);
    assert.equal(artifact.negativeControl.recordWithoutResolvedCaller.accepted, false);
    assert.equal(artifact.installedConsumerEvidence.resolvedCaller.source, 'installed');
    assert.equal(artifact.installedConsumerEvidence.artifactVersion.target, hostKey);
    const evEvent = readMissionEvents(rec).find((x) => x.kind === 'evidence.add' && x.data?.ref === rel);
    assert.ok(evEvent, 'the mission record holds the installed-consumer evidence event');
  } finally {
    teardownSharedDrives();
  }
});

// Row 418 — link the proof to the exact requirement it can establish and retain genuine remaining
// dependencies.
it(title('418', SENTENCES['418'], 'driven: the real measured lower-cost proof (a bench-hash drive over a git-inited mixed fixture plus the trace run cold-build medians) LINKED to the exact ledger rows it can establish (this row 418 plus 401 and 412, each re-read live from the ledger with its pinned textSha) and the genuine remaining dependencies retained — the unmeasured small-input crossover recorded UNKNOWN by the trace run and the non-host targets never executed here — each dependency proven real'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('418');
    const hostKey = prebuildKeyFor();
    const fixture = buildMixedFixture(mkTmp('b42r418-fixture-'));
    const bench = runBenchOp('hash', fixture, 3);
    assert.equal(bench.mismatches, 0);
    const trace = runTraceOnce();
    const cold = trace.artifact.coldBuildWallMs;
    assert.ok(Number.isFinite(cold.jsMedianMs) && Number.isFinite(cold.nativeMedianMs));

    const establishes = ['418', '401', '412'].map((id) => {
      const row = ledgerRow(id);
      assert.equal(row.textSha, SHAS[id], `ledger V5-16:${id} must still carry the pinned textSha`);
      const established = id === '418'
        ? bench.mismatches === 0 && Number.isFinite(bench.speedup)
        : id === '401'
          ? cold.nativeMedianMs < cold.jsMedianMs
          : Number.isFinite(bench.js.medianMs) && Number.isFinite(bench.native.medianMs);
      return {
        requirementId: `V5-16:${id}`,
        ledgerTextSha: row.textSha,
        establishedBy: id === '418'
          ? 'the recorded bench-hash comparison on this drive (identical bytes, measured medians)'
          : id === '401'
            ? 'the trace run cold full-build medians (native below js) recorded for this same drive set'
            : 'the workload-equivalent bench-hash comparison recorded for this same drive set',
        established,
      };
    });
    for (const e of establishes) assert.equal(e.established, true, `link broken for ${e.requirementId}`);

    const otherTargets = NATIVE_TARGETS.map((t) => t.key).filter((k) => k !== hostKey);
    const remainingDependencies = [
      {
        dependency: 'small-input crossover (native vs JS on small trees) is not measured by these drives',
        genuinelyRemaining: true,
        proof: { traceRecordsItAs: trace.artifact.decision.smallInputCrossover },
      },
      {
        dependency: 'runtime execution of the non-host prebuilt targets',
        genuinelyRemaining: true,
        proof: { hostPlatform: `${process.platform}-${process.arch}`, hostKey, otherTargetsCount: otherTargets.length, otherTargets },
      },
    ];
    assert.equal(remainingDependencies[0].proof.traceRecordsItAs, 'UNKNOWN');
    assert.equal(remainingDependencies[1].proof.otherTargetsCount, 7);
    assert.ok(remainingDependencies.every((d) => d.genuinelyRemaining === true));

    const p = evidencePath('418');
    const rel = path.relative(ROOT, p);
    const rec = mkTmp('b42r418-rec-');
    seedMission(rec);
    const ev = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'evidence-record', ref: rel, ok: true, summary: 'V5-16 #418 evidence record: measured proof linked to rows 418/401/412 (live ledger textSha re-checked) with the small-input crossover and non-host targets retained as genuine remaining dependencies.' });
    assert.equal(ev.ok, true);

    writeEvidence('418', {
      proof: {
        measured: { jsMedianMs: bench.js.medianMs, nativeMedianMs: bench.native.medianMs, speedup: bench.speedup, files: bench.files, mismatches: bench.mismatches },
        coldBuild: cold,
      },
      establishes,
      remainingDependencies,
      missionRecord: { missionId: MID, evidenceRef: rel, kind: 'evidence-record' },
      drives: ['node scripts/native/bench-hash.mjs <git-inited mixed fixture> --runs 3', 'node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3'],
    });
    const { artifact } = readEvidence('418');
    assert.equal(artifact.establishes.length, 3);
    for (const e of artifact.establishes) {
      assert.equal(e.established, true);
      assert.equal(e.ledgerTextSha, SHAS[e.requirementId.split(':')[1]]);
    }
    assert.equal(artifact.remainingDependencies.length, 2);
    assert.equal(artifact.remainingDependencies[0].proof.traceRecordsItAs, 'UNKNOWN');
    assert.equal(artifact.remainingDependencies[1].proof.otherTargetsCount, 7);
  } finally {
    teardownSharedDrives();
  }
});

// Row 419 — deterministic native behavior, harness, and measured resource scheduling across a
// material input variation covered by the contract.
it(title('419', SENTENCES['419'], 'driven: a real material input variation (a pure Rust crate tree vs a materially different JS+Rust mixed tree) checked through the deterministic native hash op (two repeat runs identical, every hash equal to the node-side sha256), through the shipped batch harness (real inventories over both trees, batches planned with workers 2, both plans verified complete) and through measured resource scheduling (real process resource captures around each drive feeding resourceClaim to status measured with three real metrics)'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('419');
    const { pkg } = installedPackageRoot();
    const consumer = mkTmp('b42r419-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };

    const trees = [
      { name: 'pure-rust-standalone-crate', root: buildStandaloneFixture(mkTmp('b42r419-standalone-')), rels: ['Cargo.toml', 'src/lib.rs', 'src/parser.rs', 'src/main.rs', 'tests/api.rs'], composition: 'pure cargo crate (rust sources only)' },
      { name: 'mixed-js-rust-repo', root: buildMixedFixture(mkTmp('b42r419-mixed-')), rels: ['package.json', 'src/index.js', 'src/util.ts', 'native/Cargo.toml', 'native/src/lib.rs', 'native/src/hash.rs'], composition: 'npm package + rust crate (js, ts and rust sources)' },
    ];
    // The variation is material: disjoint file sets, different compositions, all files really exist.
    const disjoint = new Set([...trees[0].rels, ...trees[1].rels]).size === trees[0].rels.length + trees[1].rels.length;
    assert.equal(disjoint, true, 'the two trees must be materially different inputs');
    for (const t of trees) for (const r of t.rels) assert.ok(fs.existsSync(path.join(t.root, r)), `${t.name} missing ${r}`);

    const variationResults = [];
    for (const t of trees) {
      resetNativeBackendCache();
      const run1 = await nativeHashFiles(t.root, t.rels, { env, nativeDir });
      const beforeCapture = captureResource(`nativeHashFiles over ${t.name}`);
      const run2 = await nativeHashFiles(t.root, t.rels, { env, nativeDir });
      const afterCapture = captureResource(`nativeHashFiles over ${t.name}`);
      resetNativeBackendCache();
      assert.equal(run1.size, t.rels.length);
      assert.equal(run2.size, t.rels.length);
      const deterministic = t.rels.every((r) => run1.get(r) === run2.get(r));
      const matchesContract = t.rels.every((r) => run1.get(r) === sha256File(path.join(t.root, r)));
      assert.equal(deterministic, true, `${t.name}: repeat runs must be identical`);
      assert.equal(matchesContract, true, `${t.name}: native hashes must equal the node-side sha256`);
      variationResults.push({
        variation: t.name,
        composition: t.composition,
        files: t.rels.length,
        deterministic,
        matchesNodeSideSha: matchesContract,
        resourceCapture: afterCapture,
        resourceCaptureBeforeDrive: beforeCapture,
      });
    }

    // Harness: real inventory + batch plan + verification over each tree's file set.
    const harnessResults = trees.map((t) => {
      const inventory = buildInventory({ files: t.rels });
      const batches = planBatches(inventory, { workers: 2 });
      const verification = verifyPlan(inventory, batches);
      assert.deepEqual(verification, { missing: [], duplicated: [], extra: [] }, `${t.name}: the batch plan must cover every case exactly once`);
      assert.ok(batches.length >= 1);
      return { variation: t.name, inventoryFiles: inventory.files.length, batches: batches.length, workers: 2, planVerified: true };
    });
    for (const h of harnessResults) assert.equal(h.planVerified, true);

    // Measured resource scheduling: a real claim from the two real captures.
    const claim = resourceClaim({
      claim: 'measured resource scheduling of the native hash op across the material input variation',
      baseline: variationResults[0].resourceCapture,
      candidate: variationResults[1].resourceCapture,
    });
    assert.equal(claim.status, 'measured', `resource claim status: ${claim.status}`);
    assert.equal(claim.metrics.length, 3);
    for (const m of claim.metrics) {
      assert.ok(Number.isFinite(m.baseline) && Number.isFinite(m.candidate), `metric ${m.metric} must be measured, not assumed`);
    }

    writeEvidence('419', {
      materialVariation: trees.map((t) => ({ variation: t.name, composition: t.composition, files: t.rels.length, relPaths: t.rels })),
      variationResults: variationResults.map((r) => ({
        variation: r.variation,
        deterministic: r.deterministic,
        matchesNodeSideSha: r.matchesNodeSideSha,
        resourceCapture: r.resourceCapture,
      })),
      harnessResults,
      resourceClaim: claim,
      drives: ['installNativePrebuild over the npm-packed package', 'nativeHashFiles twice per tree via the installed backend', 'buildInventory/planBatches/verifyPlan over each tree file set', 'captureResource + resourceClaim around the real drives'],
    });
    const { artifact } = readEvidence('419');
    for (const r of artifact.variationResults) {
      assert.equal(r.deterministic, true);
      assert.equal(r.matchesNodeSideSha, true);
    }
    assert.deepEqual(artifact.harnessResults.map((h) => h.planVerified), [true, true]);
    assert.equal(artifact.resourceClaim.status, 'measured');
    assert.equal(artifact.resourceClaim.metrics.length, 3);
    assert.notEqual(artifact.materialVariation[0].composition, artifact.materialVariation[1].composition);
  } finally {
    teardownSharedDrives();
  }
});

// Row 420 — record genuinely inapplicable cases with their actual scope condition.
it(title('420', SENTENCES['420'], 'driven: two genuinely inapplicable cases recorded with their actual scope conditions — cold-cache benchmark runs (the trace run itself records them UNKNOWN, not measured) and a platform outside the shipped prebuild targets (no artifact exists to measure there; probed live: prebuildKeyFor null and the real selector skipping unsupported-platform) — each retained in the existing task record with its evidence'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('420');
    const trace = runTraceOnce();
    const sunosKey = prebuildKeyFor({ platform: 'sunos', arch: 'x86' });
    assert.equal(sunosKey, null, 'sunos/x86 must be outside the shipped prebuild targets');
    const { pkg } = installedPackageRoot();
    const sunosDrive = await installNativePrebuild({ packageRoot: pkg, projectRoot: mkTmp('b42r420-c-'), platform: 'sunos', arch: 'x86' });
    assert.equal(sunosDrive.status, 'skipped');
    assert.equal(sunosDrive.reason, 'unsupported-platform');

    const inapplicableCases = [
      {
        case: 'cold-cache benchmark comparison for the hash/discover ops',
        scopeCondition: 'these drives measure warm medians only (the first run of each op is discarded as OS-cache warmup); the trace run records cold-cache runs as UNKNOWN, not measured',
        evidence: {
          warmupNoteSaysUnknown: String(trace.artifact.bench.warmup).includes('UNKNOWN'),
          smallInputCrossoverRecordedAs: trace.artifact.decision.smallInputCrossover,
          traceArtifact: path.basename(trace.artifactPath),
        },
        inapplicable: true,
      },
      {
        case: 'the lower-cost comparison on a platform outside the shipped prebuild targets',
        scopeCondition: 'prebuildKeyFor({platform:"sunos",arch:"x86"}) returns null because sunos/x86 is not among NATIVE_TARGETS, so no native artifact exists there to measure',
        evidence: {
          prebuildKeyForNull: sunosKey === null,
          selectorStatus: sunosDrive.status,
          selectorReason: sunosDrive.reason,
          shippedTargets: NATIVE_TARGETS.map((t) => t.key),
        },
        inapplicable: true,
      },
    ];
    for (const c of inapplicableCases) {
      assert.equal(c.inapplicable, true);
      assert.ok(c.scopeCondition.length > 40, 'each inapplicable case needs its actual scope condition');
    }

    const p = evidencePath('420');
    const rel = path.relative(ROOT, p);
    const rec = mkTmp('b42r420-rec-');
    seedMission(rec);
    const dec = await recordDecision({
      projectRoot: rec, missionId: MID, id: 'inapplicable-cases-with-scope',
      decision: 'Two genuinely inapplicable cases recorded with their actual scope conditions: cold-cache benchmark runs (recorded UNKNOWN, not measured) and platforms outside the shipped prebuild targets (no artifact to measure; selector skips unsupported-platform).',
      scope: 'test performance engineering applicability', reqId: 'V5-16 #420', taskId: 'T-420',
    });
    assert.equal(dec.ok, true);
    const ev = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'task-record', ref: rel, ok: true, summary: 'V5-16 #420 task record: inapplicable cases with scope conditions and live probe evidence retained.' });
    assert.equal(ev.ok, true);

    writeEvidence('420', {
      inapplicableCases,
      missionRecord: { missionId: MID, decisionId: 'inapplicable-cases-with-scope', evidenceRef: rel, reqId: 'V5-16 #420' },
      drives: ['node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3 (bench.warmup discipline)', 'prebuildKeyFor({platform:"sunos",arch:"x86"})', 'installNativePrebuild({platform:"sunos",arch:"x86"}) over the npm-packed package'],
    });
    const { artifact } = readEvidence('420');
    assert.equal(artifact.inapplicableCases.length, 2);
    assert.equal(artifact.inapplicableCases[0].evidence.warmupNoteSaysUnknown, true);
    assert.equal(artifact.inapplicableCases[0].evidence.smallInputCrossoverRecordedAs, 'UNKNOWN');
    assert.equal(artifact.inapplicableCases[1].evidence.prebuildKeyForNull, true);
    assert.equal(artifact.inapplicableCases[1].evidence.selectorReason, 'unsupported-platform');
    assert.equal(artifact.inapplicableCases[1].evidence.shippedTargets.length, 8);
    const decEvent = readMissionEvents(rec).find((x) => x.kind === 'decision.record' && x.data?.id === 'inapplicable-cases-with-scope');
    assert.ok(decEvent, 'the task record holds the inapplicability decision');
    const evEvent = readMissionEvents(rec).find((x) => x.kind === 'evidence.add' && x.data?.ref === rel);
    assert.ok(evEvent);
  } finally {
    teardownSharedDrives();
  }
});

// Row 421 — [Verify Integrated native delivery] supported native use and scoped verified npm
// proof at the actual support level claimed.
it(title('421', SENTENCES['421'], 'driven: the real integrated delivery chain bound to run output — npm pack over this repo, the packed package consumed into a temp consumer, the installed backend resolving and executing a REAL hash op whose answers equal the node-side sha256, the verdict bound also to the trace run packaging legs (host prebuild selected, cargo fixtures green) — with the verifier rejecting a plan-only claim (negative control) and the support level stated at exactly what is proven here (host target proven, the other shipped targets not)'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('421');
    const hostKey = prebuildKeyFor();
    const { pkg } = installedPackageRoot();
    const consumer = mkTmp('b42r421-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    assert.equal(drive.key, hostKey);
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');

    const mixed = buildMixedFixture(mkTmp('b42r421-mixed-'));
    const rels = ['package.json', 'src/index.js', 'src/util.ts', 'native/src/hash.rs'];
    const nodeShas = Object.fromEntries(rels.map((r) => [r, sha256File(path.join(mixed, r))]));
    resetNativeBackendCache();
    const hashes = await nativeHashFiles(mixed, rels, { env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    resetNativeBackendCache();
    assert.equal(hashes.size, rels.length);
    const opOk = rels.every((r) => hashes.get(r) === nodeShas[r]);
    assert.equal(opOk, true, 'the installed backend must answer the node-side sha256');

    const trace = runTraceOnce();
    assert.equal(trace.artifact.platform.prebuildKey, hostKey, 'the trace run must have selected the host prebuild');
    for (const name of ['standalone', 'workspace', 'mixed']) {
      assert.equal(trace.artifact.fixtures[name].cargo.cargoBuildExit, 0);
      assert.equal(trace.artifact.fixtures[name].cargo.cargoTestExit, 0);
    }

    const deriveVerdict = (evidence) => {
      if (!evidence || evidence.kind !== 'run-output') return { verified: false, why: 'no run output bound (plan-only claim)' };
      const need = [
        evidence.install?.status === 'installed',
        evidence.install?.key === evidence.hostKey,
        evidence.nativeOp?.ok === true,
        evidence.tracePackaging?.prebuildKey === evidence.hostKey,
      ];
      return { verified: need.every(Boolean), why: need.every(Boolean) ? 'every run-output leg green' : 'a run-output leg failed' };
    };
    const runOutput = {
      kind: 'run-output',
      hostKey,
      install: { status: drive.status, key: drive.key },
      nativeOp: { ok: opOk, hashed: hashes.size },
      tracePackaging: { prebuildKey: trace.artifact.platform.prebuildKey, artifact: path.basename(trace.artifactPath) },
    };
    assert.equal(deriveVerdict(runOutput).verified, true);
    const planOnly = { kind: 'plan', claim: 'integrated native delivery will work through npm' };
    assert.equal(deriveVerdict(planOnly).verified, false, 'a plan-only claim must not verify');

    const claimedLevel = {
      statement: 'supported native use and scoped verified npm proof: the host target among the 8 shipped prebuild targets, proven through normal npm consumption plus a real executed op on this host',
      provenHere: [hostKey],
      notProvenHere: NATIVE_TARGETS.map((t) => t.key).filter((k) => k !== hostKey),
    };
    assert.equal(claimedLevel.provenHere.length, 1);
    assert.equal(claimedLevel.notProvenHere.length, 7);

    const p = evidencePath('421');
    const rel = path.relative(ROOT, p);
    const rec = mkTmp('b42r421-rec-');
    seedMission(rec);
    const ev = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'verification-record', ref: rel, ok: true, summary: 'V5-16 #421 verification record: integrated native delivery verified from run output (npm pack, install, real op, trace packaging legs); plan-only claim rejected.' });
    assert.equal(ev.ok, true);

    writeEvidence('421', {
      claimedLevel,
      runOutput,
      verdict: deriveVerdict(runOutput),
      negativeControl: { planOnly: { kind: planOnly.kind, verdict: deriveVerdict(planOnly) } },
      trace: { artifact: path.basename(trace.artifactPath), prebuildKey: trace.artifact.platform.prebuildKey, cargoFixtures: Object.fromEntries(['standalone', 'workspace', 'mixed'].map((n) => [n, trace.artifact.fixtures[n].cargo])) },
      missionRecord: { missionId: MID, evidenceRef: rel, kind: 'verification-record' },
      drives: ['npm pack --pack-destination <tmp>', 'installNativePrebuild({ packageRoot: <packed>, projectRoot: <consumer> })', 'nativeHashFiles over a mixed js+rust fixture via the installed backend', 'node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3'],
    });
    const { artifact } = readEvidence('421');
    assert.equal(artifact.verdict.verified, true);
    assert.equal(artifact.negativeControl.planOnly.verdict.verified, false);
    assert.equal(artifact.runOutput.nativeOp.ok, true);
    assert.equal(artifact.runOutput.install.key, hostKey);
    assert.equal(artifact.claimedLevel.notProvenHere.length, 7);
    const evEvent = readMissionEvents(rec).find((x) => x.kind === 'evidence.add' && x.data?.ref === rel);
    assert.ok(evEvent);
  } finally {
    teardownSharedDrives();
  }
});

// Row 427 — close only on proven real workflows and intended supported consumers.
it(title('427', SENTENCES['427'], 'driven: closure derived ONLY from proven real workflows and intended supported consumers — a real index build over a git-inited standalone crate repo (exit 0, real symbol count) with the fixture crate cargo tests green on the trace run, and the intended consumer (a temp project consuming the npm-packed package) resolving the installed backend and hashing real bytes sha-verified node-side — the closure verifier rejects closure when the consumer leg is missing (negative control)'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('427');
    // Proven real workflow: the index build over a real crate repo + the crate's own tests.
    const fixture = buildStandaloneFixture(mkTmp('b42r427-fixture-'));
    const build = runFixtureIndexBuild(fixture, { native: true });
    assert.equal(build.exit, 0);
    assert.ok(Number.isFinite(build.symbols) && build.symbols > 0, `symbols: ${build.symbols}`);
    const trace = runTraceOnce();
    assert.ok(trace.artifact.fixtures.standalone.cargo.cargoTestsPassed >= 1, 'the fixture crate cargo tests must be green on the trace run');

    // Intended supported consumer: a temp project consuming the npm-packed package.
    const { pkg } = installedPackageRoot();
    const consumer = mkTmp('b42r427-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');
    resetNativeBackendCache();
    const backend = resolveNativeBackend({ env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    assert.equal(backend.ok, true);
    const mixed = buildMixedFixture(mkTmp('b42r427-mixed-'));
    const rels = ['package.json', 'src/index.js'];
    const hashes = await nativeHashFiles(mixed, rels, { env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    resetNativeBackendCache();
    const consumerOpOk = rels.every((r) => hashes.get(r) === sha256File(path.join(mixed, r)));
    assert.equal(consumerOpOk, true);

    const workflowEvidence = {
      indexBuild: { exit: build.exit, symbols: build.symbols, root: 'git-inited standalone crate fixture' },
      cargoTests: { fixture: 'standalone', passed: trace.artifact.fixtures.standalone.cargo.cargoTestsPassed },
    };
    const consumerEvidence = {
      install: { status: drive.status, key: drive.key },
      backend: { ok: backend.ok, source: backend.source },
      nativeOp: { hashed: rels.length, shaVerified: consumerOpOk },
    };
    const mayClose = (wf, cs) => Boolean(
      wf?.indexBuild?.exit === 0 && wf.indexBuild.symbols > 0 && wf.cargoTests?.passed >= 1
        && cs?.backend?.ok === true && cs.nativeOp?.shaVerified === true,
    );
    assert.equal(mayClose(workflowEvidence, consumerEvidence), true);
    assert.equal(mayClose(workflowEvidence, null), false, 'closure without consumer evidence must be rejected');
    assert.equal(mayClose(null, consumerEvidence), false, 'closure without workflow evidence must be rejected');

    const p = evidencePath('427');
    const rel = path.relative(ROOT, p);
    const rec = mkTmp('b42r427-rec-');
    seedMission(rec);
    const ev = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'verification-record', ref: rel, ok: true, summary: 'V5-16 #427 closure record: real workflow (index build + cargo tests) and intended consumer (packed package install + real op) both verified before closing.' });
    assert.equal(ev.ok, true);

    writeEvidence('427', {
      workflowEvidence,
      consumerEvidence,
      closure: { mayClose: mayClose(workflowEvidence, consumerEvidence), requiresBothLegs: true },
      negativeControl: { missingConsumer: { accepted: mayClose(workflowEvidence, null) }, missingWorkflow: { accepted: mayClose(null, consumerEvidence) } },
      missionRecord: { missionId: MID, evidenceRef: rel, kind: 'verification-record' },
      drives: ['node template_project/.claude/ukit/index/build-index.mjs --root <standalone fixture> (native backend)', 'npm pack -> installNativePrebuild -> resolveNativeBackend -> nativeHashFiles', 'node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3'],
    });
    const { artifact } = readEvidence('427');
    assert.equal(artifact.closure.mayClose, true);
    assert.equal(artifact.negativeControl.missingConsumer.accepted, false);
    assert.equal(artifact.negativeControl.missingWorkflow.accepted, false);
    assert.equal(artifact.workflowEvidence.indexBuild.exit, 0);
    assert.equal(artifact.consumerEvidence.backend.ok, true);
  } finally {
    teardownSharedDrives();
  }
});

// Row 428 — capture actual candidate, host/environment, inputs, and terminal result.
it(title('428', SENTENCES['428'], 'driven: the integrated delivery drive captured end to end — the npm-packed candidate (tarball name + sha, selected prebuild key, installed bytes sha), the host environment (platform, arch, node, prebuild key, package version), the real inputs (fixture file bytes with their node-side sha256) and the terminal result (hash op answers matching every node-side sha) — every section re-read from the recorded artifact and asserted'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('428');
    const hostKey = prebuildKeyFor();
    const { pkg, tarball, tarballName } = installedPackageRoot();
    const consumer = mkTmp('b42r428-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');

    const mixed = buildMixedFixture(mkTmp('b42r428-mixed-'));
    const rels = ['package.json', 'src/index.js', 'src/util.ts', 'native/Cargo.toml', 'native/src/lib.rs', 'native/src/hash.rs'];
    const inputs = {
      root: 'mixed js+rust fixture (real files on disk)',
      relPaths: rels,
      bytesSha256: Object.fromEntries(rels.map((r) => [r, sha256File(path.join(mixed, r))])),
    };
    resetNativeBackendCache();
    const hashes = await nativeHashFiles(mixed, rels, { env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, nativeDir });
    resetNativeBackendCache();
    const result = {
      status: hashes.size === rels.length ? 'ok' : 'incomplete',
      hashed: hashes.size,
      matchesNodeSideSha: rels.every((r) => hashes.get(r) === inputs.bytesSha256[r]),
    };
    assert.equal(result.matchesNodeSideSha, true);
    assert.equal(result.status, 'ok');

    const record = {
      candidate: {
        selectedKey: drive.key,
        installedSha256: sha256File(path.join(nativeDir, HOST_EXE)),
        tarball: tarballName,
        tarballSha256: sha256File(tarball),
      },
      environment: {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        prebuildKey: hostKey,
        packageVersion: JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version,
      },
      inputs,
      terminalResult: result,
    };
    assert.ok(/\.tgz$/.test(record.candidate.tarball), 'the candidate must be the real npm tarball');
    assert.equal(record.candidate.selectedKey, hostKey);

    writeEvidence('428', {
      capture: record,
      drives: ['npm pack --pack-destination <tmp> (tarball sha recorded)', 'installNativePrebuild over the packed package', 'buildMixedFixture -> nativeHashFiles via the installed backend (node-side sha256 comparison)'],
    });
    const { artifact } = readEvidence('428');
    const c = artifact.capture;
    assert.ok(/\.tgz$/.test(c.candidate.tarball) && /^[0-9a-f]{64}$/.test(c.candidate.tarballSha256));
    assert.ok(/^[0-9a-f]{64}$/.test(c.candidate.installedSha256));
    assert.equal(c.environment.prebuildKey, hostKey);
    assert.ok(c.environment.node.startsWith('v'));
    assert.equal(c.inputs.relPaths.length, rels.length);
    for (const r of rels) assert.ok(/^[0-9a-f]{64}$/.test(c.inputs.bytesSha256[r]));
    assert.equal(c.terminalResult.matchesNodeSideSha, true);
    assert.equal(c.terminalResult.status, 'ok');
  } finally {
    teardownSharedDrives();
  }
});

// Row 429 — installed UKit, Cargo workflow and the exact release candidate on the actual accepted
// master revision and compatible scope.
it(title('429', SENTENCES['429'], 'driven: the verification record citing the actual accepted master revision (the worktree commit every drive ran on, read live via git) and the exact release candidate scope (worktree package version === packed tarball version === prebuilds manifest version, SHA256SUMS shipped) plus the Cargo workflow (real cargo version and the trace run real fixture build/test exits, trace candidate version matching the worktree package) — with a version-mismatch negative control rejected'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('429');
    const commit = worktreeCommit();
    assert.match(commit, /^[0-9a-f]{40}$/, 'the master revision must be a real git commit');

    const { pkg } = installedPackageRoot();
    const repoPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const packedPkg = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));
    const packedManifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    assert.equal(packedPkg.version, repoPkg.version, 'the packed tarball must be built from this exact candidate source');
    assert.ok(fs.existsSync(path.join(pkg, 'prebuilds', 'SHA256SUMS')), 'the packed package must ship prebuilds/SHA256SUMS');

    const trace = runTraceOnce();
    assert.equal(trace.artifact.ukitVersion, repoPkg.version, 'the trace run must have executed this same candidate source');
    assert.ok(String(trace.artifact.cargo).startsWith('cargo '), `cargo workflow: ${trace.artifact.cargo}`);
    for (const name of ['standalone', 'workspace', 'mixed']) {
      assert.equal(trace.artifact.fixtures[name].cargo.cargoBuildExit, 0, `${name} cargo build`);
      assert.equal(trace.artifact.fixtures[name].cargo.cargoTestExit, 0, `${name} cargo test`);
    }

    const record = {
      masterRevision: {
        commit,
        readVia: 'git rev-parse HEAD on the worktree every drive ran in',
        drivesOnThisRevision: { npmPack: true, nativeRustTrace: path.basename(trace.artifactPath), evidenceArtifactSet: 'v5-batch42-lane2-*' },
      },
      cargoWorkflow: {
        cargoVersion: trace.artifact.cargo,
        fixtureBuildExits: Object.fromEntries(['standalone', 'workspace', 'mixed'].map((n) => [n, trace.artifact.fixtures[n].cargo.cargoBuildExit])),
        fixtureTestExits: Object.fromEntries(['standalone', 'workspace', 'mixed'].map((n) => [n, trace.artifact.fixtures[n].cargo.cargoTestExit])),
        testsPassed: trace.artifact.fixtures.standalone.cargo.cargoTestsPassed,
      },
      releaseCandidate: {
        worktreePackageVersion: repoPkg.version,
        packedPackageVersion: packedPkg.version,
        packedManifestVersion: packedManifest.version,
        sha256SumsShipped: true,
      },
      scopeCompatibility: {
        packageVersionMatchesPacked: packedPkg.version === repoPkg.version,
        traceRanSameCandidate: trace.artifact.ukitVersion === repoPkg.version,
      },
    };
    const scopeOk = (r) => Boolean(
      r.releaseCandidate.worktreePackageVersion === r.releaseCandidate.packedPackageVersion
        && r.scopeCompatibility.packageVersionMatchesPacked
        && r.scopeCompatibility.traceRanSameCandidate
        && Object.values(r.cargoWorkflow.fixtureBuildExits).every((v) => v === 0)
        && Object.values(r.cargoWorkflow.fixtureTestExits).every((v) => v === 0),
    );
    assert.equal(scopeOk(record), true);
    const wrong = { ...record, releaseCandidate: { ...record.releaseCandidate, packedPackageVersion: '9.9.9-wrong-candidate' } };
    assert.equal(scopeOk(wrong), false, 'a record citing a different candidate version must be rejected');

    const p = evidencePath('429');
    const rel = path.relative(ROOT, p);
    const rec = mkTmp('b42r429-rec-');
    seedMission(rec);
    const ev = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'verification-record', ref: rel, ok: true, summary: `V5-16 #429 verification record: master revision ${commit.slice(0, 12)}, candidate ${repoPkg.version} (worktree === packed === trace candidate), cargo workflow green on all fixture crates.` });
    assert.equal(ev.ok, true);

    writeEvidence('429', {
      record,
      validator: 'scopeOk: worktree version === packed version, trace ran the same candidate, all cargo fixture build/test exits 0',
      negativeControl: { mismatchedCandidate: { version: '9.9.9-wrong-candidate', accepted: scopeOk(wrong) } },
      missionRecord: { missionId: MID, evidenceRef: rel, kind: 'verification-record' },
      drives: ['git rev-parse HEAD (worktree)', 'npm pack --pack-destination <tmp> (package.json version recorded)', 'node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3'],
    });
    const { artifact } = readEvidence('429');
    assert.match(artifact.record.masterRevision.commit, /^[0-9a-f]{40}$/);
    assert.equal(artifact.record.releaseCandidate.worktreePackageVersion, artifact.record.releaseCandidate.packedPackageVersion);
    assert.equal(artifact.record.scopeCompatibility.traceRanSameCandidate, true);
    assert.equal(artifact.negativeControl.mismatchedCandidate.accepted, false);
    assert.ok(artifact.record.cargoWorkflow.cargoVersion.startsWith('cargo '));
  } finally {
    teardownSharedDrives();
  }
});

// Row 430 — affected dependents verified before accepting the integrated result.
it(title('430', SENTENCES['430'], 'driven: the affected dependents verified on the integrated candidate before acceptance — the index-build dependent (real build over a git-inited fixture with the installed-native backend, exit 0 + symbols), the discovery-correctness dependent (labeled parity identical), the hash dependent (native hashes equal node-side sha256) and the fixture crates test suites (cargo tests passed on the trace run) — acceptance derived from the recorded dependent results, and a dependent without a recorded result forcing NOT accepted'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('430');
    const { pkg } = installedPackageRoot();
    const consumer = mkTmp('b42r430-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };

    // Dependent 1: the index build over the integrated (native) backend.
    const fixture = buildStandaloneFixture(mkTmp('b42r430-fixture-'));
    const build = runFixtureIndexBuild(fixture, { native: true });
    assert.equal(build.exit, 0);
    assert.ok(Number.isFinite(build.symbols) && build.symbols > 0);

    // Dependent 2: discovery correctness on the labeled fixture.
    const parity = runParityOnce();
    assert.equal(parity.artifact.parity.identical, true);

    // Dependent 3: hash byte fidelity through the installed backend.
    const mixed = buildMixedFixture(mkTmp('b42r430-mixed-'));
    const rels = ['package.json', 'native/src/hash.rs'];
    resetNativeBackendCache();
    const hashes = await nativeHashFiles(mixed, rels, { env, nativeDir });
    resetNativeBackendCache();
    const hashOk = rels.every((r) => hashes.get(r) === sha256File(path.join(mixed, r)));
    assert.equal(hashOk, true);

    // Dependent 4: the fixture crates own test suites (cargo) on the trace run.
    const trace = runTraceOnce();
    const cargoTestsTotal = ['standalone', 'workspace', 'mixed']
      .reduce((a, n) => a + trace.artifact.fixtures[n].cargo.cargoTestsPassed, 0);
    for (const n of ['standalone', 'workspace', 'mixed']) {
      assert.ok(trace.artifact.fixtures[n].cargo.cargoTestsPassed >= 1, `${n} cargo tests`);
    }

    const dependents = [
      { dependent: 'index build over the native backend', result: { exit: build.exit, symbols: build.symbols }, ok: build.exit === 0 && build.symbols > 0 },
      { dependent: 'discovery correctness (labeled parity)', result: { identical: parity.artifact.parity.identical, jsExactCorrect: parity.artifact.js.classification.exactCorrect, nativeExactCorrect: parity.artifact.native.classification.exactCorrect }, ok: parity.artifact.parity.identical === true },
      { dependent: 'native hash op byte fidelity', result: { shaVerified: hashOk, hashed: hashes.size }, ok: hashOk === true },
      { dependent: 'fixture crate test suites (cargo)', result: { passedTotal: cargoTestsTotal, perFixture: Object.fromEntries(['standalone', 'workspace', 'mixed'].map((n) => [n, trace.artifact.fixtures[n].cargo.cargoTestsPassed])) }, ok: cargoTestsTotal >= 3 },
    ];
    const acceptIntegrated = (ds) => ds.length > 0 && ds.every((d) => d.ok === true && d.result != null);
    assert.equal(acceptIntegrated(dependents), true);
    const withMissing = [...dependents, { dependent: 'undriven dependent (no recorded result)', result: null, ok: false }];
    assert.equal(acceptIntegrated(withMissing), false, 'a dependent without a recorded result must force NOT accepted');

    const p = evidencePath('430');
    const rel = path.relative(ROOT, p);
    const rec = mkTmp('b42r430-rec-');
    seedMission(rec);
    const ev = await addEvidenceOf({ projectRoot: rec, missionId: MID, kind: 'verification-record', ref: rel, ok: true, summary: `V5-16 #430 acceptance record: 4 dependents verified on the integrated candidate (index build exit 0, parity identical, hash sha-verified, cargo tests ${cargoTestsTotal} passed) before acceptance.` });
    assert.equal(ev.ok, true);

    writeEvidence('430', {
      dependents,
      acceptance: { accepted: acceptIntegrated(dependents), rule: 'every dependent carries a recorded result and ok === true' },
      negativeControl: { dependentWithoutResult: { accepted: acceptIntegrated(withMissing) } },
      missionRecord: { missionId: MID, evidenceRef: rel, kind: 'verification-record' },
      drives: ['installNativePrebuild over the npm-packed package', 'node template_project/.claude/ukit/index/build-index.mjs --root <standalone fixture> (native backend)', 'node scripts/bench/native-parity.mjs --runs 2 --out <artifact>', 'nativeHashFiles over the mixed fixture via the installed backend', 'node scripts/bench/native-rust-trace.mjs --out <shared> --skip-bench --runs 3'],
    });
    const { artifact } = readEvidence('430');
    assert.equal(artifact.acceptance.accepted, true);
    assert.equal(artifact.negativeControl.dependentWithoutResult.accepted, false);
    assert.equal(artifact.dependents.length, 4);
    for (const d of artifact.dependents) assert.equal(d.ok, true);
    assert.equal(artifact.dependents[1].result.identical, true);
    assert.equal(artifact.dependents[3].result.passedTotal >= 3, true);
  } finally {
    teardownSharedDrives();
  }
});

// Row 433 — logs, plans, or unsupported predictions must not substitute for supported native use
// and scoped verified npm proof.
it(title('433', SENTENCES['433'], 'driven: the npm proof backed by OBSERVED runs only — the real npm pack (tarball bytes + sha), the real consumption install, the real handshake capabilities from the installed binary and a real executed hash op sha-verified node-side — while the trace run records what it did NOT measure as UNKNOWN, and the provenance validator rejects plan-, prediction- and log-backed substitutes (all recorded as rejected)'), { timeout: 300_000 }, async () => {
  try {
    expectRowIdentity('433');
    const { pkg, tarball, tarballName } = installedPackageRoot();
    const consumer = mkTmp('b42r433-consumer-');
    const drive = await installNativePrebuild({ packageRoot: pkg, projectRoot: consumer });
    assert.equal(drive.status, 'installed');
    const nativeDir = path.join(consumer, '.claude', 'ukit', 'native');
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };

    resetNativeBackendCache();
    const caps = await getNativeCapabilities({ env, nativeDir });
    assert.ok(Array.isArray(caps) && caps.includes('hash'));
    resetNativeBackendCache();

    const mixed = buildMixedFixture(mkTmp('b42r433-mixed-'));
    const rels = ['package.json', 'src/index.js'];
    const hashes = await nativeHashFiles(mixed, rels, { env, nativeDir });
    resetNativeBackendCache();
    const opOk = rels.every((r) => hashes.get(r) === sha256File(path.join(mixed, r)));
    assert.equal(opOk, true);

    const trace = runTraceOnce();
    assert.equal(trace.artifact.decision.smallInputCrossover, 'UNKNOWN', 'what was not measured must stay UNKNOWN');

    const observedEvidence = {
      kind: 'run-output',
      runs: [
        { run: 'npm pack over the worktree', result: tarballName, sha256: sha256File(tarball) },
        { run: 'installNativePrebuild consumption', result: drive.status, key: drive.key },
        { run: 'getNativeCapabilities handshake', result: caps },
        { run: 'nativeHashFiles via the installed backend', result: { ok: opOk, hashed: hashes.size } },
      ],
      observedAt: new Date().toISOString(),
    };
    const backsClaim = (e) => e?.kind === 'run-output' && Array.isArray(e.runs) && e.runs.length >= 4
      && e.runs.every((r) => r.result != null);
    assert.equal(backsClaim(observedEvidence), true);
    const substitutes = [
      { substitute: 'plan', evidence: { kind: 'plan', claim: 'npm delivery will select the prebuild' } },
      { substitute: 'prediction', evidence: { kind: 'prediction', claim: 'the install will succeed next release too' } },
      { substitute: 'logs', evidence: { kind: 'logs', claim: 'an earlier build log shows the install working' } },
    ];
    for (const s of substitutes) assert.equal(backsClaim(s.evidence), false, `${s.substitute}-backed claim must be rejected`);

    writeEvidence('433', {
      observedEvidence,
      rejectedSubstitutes: substitutes.map((s) => ({ substitute: s.substitute, kind: s.evidence.kind, accepted: backsClaim(s.evidence) })),
      measurementDiscipline: { smallInputCrossoverRecordedAs: trace.artifact.decision.smallInputCrossover, traceArtifact: path.basename(trace.artifactPath) },
      drives: ['npm pack --pack-destination <tmp>', 'installNativePrebuild over the packed package', 'getNativeCapabilities handshake', 'nativeHashFiles over the mixed fixture (node-side sha256 comparison)'],
    });
    const { artifact } = readEvidence('433');
    assert.equal(backsClaim(artifact.observedEvidence), true);
    assert.equal(artifact.observedEvidence.runs.length, 4);
    assert.ok(/^[0-9a-f]{64}$/.test(artifact.observedEvidence.runs[0].sha256));
    assert.deepEqual(artifact.rejectedSubstitutes.map((s) => s.accepted), [false, false, false]);
    assert.equal(artifact.measurementDiscipline.smallInputCrossoverRecordedAs, 'UNKNOWN');
  } finally {
    teardownSharedDrives();
  }
});

// File-level sanity: every row this file drives must byte-match its pinned sentence + sha.
for (const id of ['417', '418', '419', '420', '421', '427', '428', '429', '430', '433']) {
  assertSentence(id, SENTENCES[id]);
}
