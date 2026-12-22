// Batch-45 lane 6, file A of 2 — mixed workstream rows 1-10 (V5-12 optimization choice 437-440 +
// V5-12 measurement hygiene/repeatability 392-399): measured drives over the real speed-compare
// gates (reproduce/variability/fairComparison/chooseApproach/optimizationGate), the real
// native-parity bench child run TWICE on the same host/config with recorded inputs, real prebuild
// installs and the real runtime loader.
// Numbers come from helpers-lane6.js (real child processes, real scripts, no invented metrics).
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module registers nothing;
// `node --test` sets NODE_TEST_CONTEXT and registers everything below.
import { after, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  EVIDENCE_DIR,
  ROOT,
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  isSaneMs,
  lane6Record,
  persistRowEvidence,
  rowTitle,
  teardownLane6Drives,
} from './helpers-lane6.js';
import { evidenceOut } from '../evidenceOut.mjs';

const readArtifact = (item) => JSON.parse(fs.readFileSync(evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch45-lane6-${item.replace(':', '-')}.json`)), 'utf8'));

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b45 lane6 A — V5-12 measured comparisons (optimization choice + measurement hygiene/repeatability)', () => {
    after(() => { teardownLane6Drives(); });

    // row V5-12:437 — expected observation recorded before inspecting the output
    it(rowTitle('V5-12:437', SENTENCES['V5-12:437'], 'driven: write the expected observation (parity verdicts, decision vocabulary, reproduce tolerance, profile gates, suite exit codes) to disk BEFORE spawning the bench children (mtime-ordered proof), then require the observed runs to match every pre-registered field'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:437', SENTENCES['V5-12:437']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:437', `[V5-12:437] "${SENTENCES['V5-12:437']}"`, 'lane6-a/V5-12:437');
      if (rec.observedVsExpected.expectationWrittenBeforeOutput !== true) throw new Error('the expected observation was not recorded before inspecting the output (mtime order)');
      if (!fs.existsSync(path.join(rec.expectation.file, 'expected.json'))) throw new Error('the pre-registered expectation file is gone');
      const matches = rec.observedVsExpected.matches;
      const failed = Object.entries(matches).filter(([, v]) => !v).map(([k]) => k);
      if (failed.length > 0) throw new Error(`the observed run broke the pre-registered expectation (${failed.join(', ')})`);
      persistRowEvidence('V5-12:437', {
        expectedObservation: rec.expectation.expected,
        observed: { ...rec.observedVsExpected, matches: undefined },
        order: { expectationWrittenBeforeOutput: rec.observedVsExpected.expectationWrittenBeforeOutput, expectedFile: '<tmp>/expectations/expected.json', firstOutput: '<tmp>/parity-run-1/parity.json' },
      });
      const art = readArtifact('V5-12:437');
      if (art.order.expectationWrittenBeforeOutput !== true || art.observed.parityIdentical1 !== true) throw new Error('the persisted evidence does not carry the record-before-inspect order');
    });

    // row V5-12:438 — preserved relevant behavior inside the optimization-choice verification
    it(rowTitle('V5-12:438', SENTENCES['V5-12:438'], 'driven: include the preserved runtime behavior in the choice verification — the measured JS side on the labeled fixture (9/9), identical parity in both bench runs, the loader disabled-mode fallback, finite real JS wall samples, and the chosen option carrying a passing end-to-end proof'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:438', SENTENCES['V5-12:438']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:438', `[V5-12:438] "${SENTENCES['V5-12:438']}"`, 'lane6-a/V5-12:438');
      const p = rec.preserved;
      if (p.jsSideMeasured !== true || p.parityIdenticalBoth !== true) throw new Error('the preserved JS behavior is not included in the verification');
      if (rec.counts.observed.jsChildCount !== 9) throw new Error(`the bench JS side did not preserve the full labeled set (${rec.counts.observed.jsChildCount})`);
      if (p.loaderDisabledFallback !== true) throw new Error('the loader fallback (native off -> JS) was not verified through the real loader');
      if (p.jsWallSamplesFinite !== true) throw new Error('the preserved runtime produced no real measured wall samples');
      const chosenRow = rec.choice.rows.find((r) => r.name === rec.choice.chosen);
      if (chosenRow.eligible !== true) throw new Error(`the chosen option has no passing end-to-end proof (${JSON.stringify(chosenRow.why)})`);
      if (rec.profile.js.count !== 9) throw new Error('the fresh JS hot-path child did not preserve the labeled discovery set');
      persistRowEvidence('V5-12:438', {
        preservedBehavior: { ...p, benchJsChildCount: rec.counts.observed.jsChildCount, hotPathJsCount: rec.profile.js.count, disabledResolution: rec.loader.disabledResolution },
        verificationIncludes: { chosen: rec.choice.chosen, chosenEligible: chosenRow.eligible, chosenTotalMs: chosenRow.totalMs, parityIdenticalBoth: p.parityIdenticalBoth },
      });
      const art = readArtifact('V5-12:438');
      if (art.preservedBehavior.jsSideMeasured !== true || art.verificationIncludes.chosenEligible !== true) throw new Error('the persisted evidence does not carry the included verification');
    });

    // row V5-12:439 — the chosen implementation respects project/owner/operation limits
    it(rowTitle('V5-12:439', SENTENCES['V5-12:439'], 'driven: verify the real limits the chosen implementation respects — the native request contract (deadlineMs + 25 extensions + 18 excluded dirs), the install write scope under a whole-project guard watch, the shipped 5-op capability surface with its unknown-op refusal, and the optimization gate refusing an unobserved bottleneck'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:439', SENTENCES['V5-12:439']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:439', `[V5-12:439] "${SENTENCES['V5-12:439']}"`, 'lane6-a/V5-12:439');
      const lim = rec.limits;
      if (lim.project.deadlineMs !== 30000 || lim.project.extensions !== 25 || lim.project.excludedDirs !== 18) throw new Error(`the project policy limits are not the real contract (${JSON.stringify(lim.project)})`);
      if (lim.operation.nativeRespOk !== true) throw new Error('the contract-bounded operation did not complete');
      if (lim.owner.strayWrites.length !== 0 || lim.owner.guardRoots[0] !== '.') throw new Error(`the owner write scope escaped .claude/ukit/native (${JSON.stringify(lim.owner)})`);
      if (rec.prebuild.guardDiff.length !== rec.prebuild.installFilesCount) throw new Error(`the guard did not see exactly the install writes (${rec.prebuild.guardDiff.length} vs ${rec.prebuild.installFilesCount})`);
      if (lim.operation.unknownOpRefusal !== 'unknown-op') throw new Error('the unknown-op limit is not enforced by the real binary');
      if (rec.optimization.gate.allowed !== true) throw new Error(`the optimization gate did not allow the measured bottleneck (${JSON.stringify(rec.optimization.gate.missing)})`);
      if (rec.optimization.negativeUnobserved.allowed !== false || !rec.optimization.negativeUnobserved.missing.some((m) => m.includes('bottleneck query'))) throw new Error('the gate does not refuse an unobserved bottleneck with its exact prerequisite');
      persistRowEvidence('V5-12:439', {
        limits: lim,
        gate: rec.optimization,
        chosenRow: rec.choice.rows.find((r) => r.name === rec.choice.chosen),
      });
      const art = readArtifact('V5-12:439');
      if (art.limits.owner.strayWrites.length !== 0 || art.gate.negativeUnobserved.allowed !== false) throw new Error('the persisted evidence does not carry the verified limits');
    });

    // row V5-12:440 — caller resolution + artifact version before installed-consumer evidence
    it(rowTitle('V5-12:440', SENTENCES['V5-12:440'], 'driven: resolve the installed artifact through the real runtime loader in the installed-consumer layout (bin path, source=installed), bind the artifact version to the installed manifest and the shipped package version, and keep the clear open measurements visible alongside the justified faster approach'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:440', SENTENCES['V5-12:440']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:440', `[V5-12:440] "${SENTENCES['V5-12:440']}"`, 'lane6-a/V5-12:440');
      const resolved = rec.loader.resolved;
      if (resolved.ok !== true || resolved.source !== 'installed') throw new Error(`the real loader did not resolve the installed artifact (${JSON.stringify(resolved)})`);
      if (!fs.existsSync(resolved.bin)) throw new Error(`the resolved artifact does not exist (${resolved.bin})`);
      if (!resolved.bin.startsWith(rec.trackerRoot)) throw new Error('the resolution is not the installed-consumer layout (expected under the temp consumer project)');
      if (rec.loader.versionFromManifest !== rec.prebuild.installedManifest.version) throw new Error('the loader-resolved artifact version does not match the installed manifest');
      if (rec.prebuild.installedShaMatchesManifest !== true || rec.prebuild.installedBytesMatchRepo !== true) throw new Error('the resolved artifact does not verify against its manifest/repo checksum');
      if (rec.prebuild.manifestVersionMatchesPackage !== true) throw new Error(`the artifact version is not the package version (${rec.prebuild.version} vs ${rec.prebuild.pkgVersion})`);
      if (rec.prebuild.protocol !== 1 || rec.prebuild.platform !== rec.host.platformKey) throw new Error(`the installed artifact is not bound to this host/protocol (${JSON.stringify({ protocol: rec.prebuild.protocol, platform: rec.prebuild.platform })})`);
      const open = rec.openProbes.profileSpeedNoBaseline;
      if (open.status !== 'open') throw new Error('the clear open measurement is not retained visible in the record');
      const faster = rec.profile.gates.speed;
      if (faster.status !== 'measured') throw new Error('the justified faster approach is not measured on real children');
      persistRowEvidence('V5-12:440', {
        callerResolution: { ok: resolved.ok, source: resolved.source, bin: '<tmp-consumer>/.claude/ukit/native/' + path.basename(resolved.bin), version: rec.loader.versionFromManifest },
        artifactVersion: { manifestVersion: rec.prebuild.version, pkgVersion: rec.prebuild.pkgVersion, protocol: rec.prebuild.protocol, platform: rec.prebuild.platform, shaVerified: rec.prebuild.installedShaMatchesManifest },
        justifiedFaster: { status: faster.status, verdict: faster.result?.verdict ?? null, deltaPct: faster.result?.deltaPct ?? null, baselineRef: faster.result?.baselineRef ?? null, candidateRef: faster.result?.candidateRef ?? null },
        openMeasurements: { profileSpeedNoBaseline: open, suiteNoBaseline: rec.suite.negative.noBaseline },
      });
      const art = readArtifact('V5-12:440');
      if (art.callerResolution.source !== 'installed' || art.artifactVersion.shaVerified !== true) throw new Error('the persisted evidence does not carry the resolution + version');
    });

    // row V5-12:392 — preserved behavior inside the repeatability verification
    it(rowTitle('V5-12:392', SENTENCES['V5-12:392'], 'driven: re-run the real bench on the same host/config with the same recorded inputs (two fresh children, identical command modulo the receipt path) and require the reported comparison to reproduce — same decision, identical parity and 9/9 classification on both runs, a fair comparison, and the shipped reproduce() gate green with its real deviation'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:392', SENTENCES['V5-12:392']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:392', `[V5-12:392] "${SENTENCES['V5-12:392']}"`, 'lane6-a/V5-12:392');
      const rep = rec.repeat;
      if (rep.parityBoth !== true) throw new Error('the preserved behavior (identical parity) does not hold on both runs');
      if (!rep.decisionReproduces) throw new Error(`the reported comparison does not reproduce (${rep.decision1} vs ${rep.decision2})`);
      if (rec.observedVsExpected.jsExactCorrect !== 9 || rec.observedVsExpected.nativeExactCorrect !== 9) throw new Error('the labeled classification is not preserved on the measured run');
      if (rep.fairness.fair !== true) throw new Error(`the re-run is not on the same host and configuration (${JSON.stringify(rep.fairness.reasons)})`);
      if (rep.reproduce.reproduced !== true) throw new Error(`the shipped reproduce gate did not close (${JSON.stringify(rep.reproduce)})`);
      if (!Number.isFinite(rep.reproduce.devPct)) throw new Error('the reproduce gate carries no real deviation number');
      if (rep.commandsIdenticalModuloOut !== true) throw new Error('the recorded inputs are not identical between the runs');
      persistRowEvidence('V5-12:392', {
        repeatability: {
          command1: rep.command1, command2: rep.command2, commandsIdenticalModuloOut: rep.commandsIdenticalModuloOut,
          wall1Ms: rep.wall1Ms, wall2Ms: rep.wall2Ms, devPct: rep.reproduce.devPct, reproduced: rep.reproduce.reproduced,
          decision1: rep.decision1, decision2: rep.decision2, decisionReproduces: rep.decisionReproduces, parityBoth: rep.parityBoth,
          fairness: rep.fairness, tolerancePct: 25,
        },
        preservedBehavior: rec.preserved,
      });
      const art = readArtifact('V5-12:392');
      if (art.repeatability.reproduced !== true || art.preservedBehavior.parityIdenticalBoth !== true) throw new Error('the persisted evidence does not carry the reproduced comparison');
    });

    // row V5-12:393 — the repeatability implementation respects project/owner/operation limits
    it(rowTitle('V5-12:393', SENTENCES['V5-12:393'], 'driven: verify the limits the re-run respects — identical recorded inputs (--runs 2, labeled fixture), both receipts written only into the lane temp scope, exit code 0 twice, the deadline-bounded native request, and the same-host/config fairness vocabulary of the shipped gates'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:393', SENTENCES['V5-12:393']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:393', `[V5-12:393] "${SENTENCES['V5-12:393']}"`, 'lane6-a/V5-12:393');
      const rep = rec.repeat;
      if (rep.runsRequested !== 2 || rep.config.runs !== 2) throw new Error('the re-run does not respect the recorded operation config (runs=2)');
      if (rep.exit1 !== 0 || rep.exit2 !== 0) throw new Error(`the re-run does not respect the operation exit limit (${rep.exit1}/${rep.exit2})`);
      for (const p of rep.reportPaths) {
        if (!p.startsWith(rec.trackerRoot)) throw new Error(`the receipt escaped the lane owner scope (${p})`);
        if (!fs.existsSync(p)) throw new Error(`the receipt is gone (${p})`);
      }
      if (rec.limits.project.deadlineMs !== 30000) throw new Error('the project deadline limit is not the real contract');
      if (!rep.command1.includes('--runs 2') || !rep.command2.includes('--runs 2')) throw new Error('the recorded commands do not carry the requested scope');
      if (!isSaneMs(rep.wall1Ms) || !isSaneMs(rep.wall2Ms)) throw new Error(`the run walls are not sane measured numbers (${rep.wall1Ms}/${rep.wall2Ms})`);
      persistRowEvidence('V5-12:393', {
        limitsRespected: {
          project: rec.limits.project,
          owner: { receiptsUnderTmpScope: true, trackerRoot: '<tmp>', exitCodes: [rep.exit1, rep.exit2] },
          operation: { runsRequested: rep.runsRequested, config: rep.config, commandsCarryScope: true, walls: [rep.wall1Ms, rep.wall2Ms] },
        },
        fairness: rep.fairness,
      });
      const art = readArtifact('V5-12:393');
      if (art.limitsRespected.operation.runsRequested !== 2 || art.limitsRespected.owner.exitCodes.join() !== '0,0') throw new Error('the persisted evidence does not carry the respected limits');
    });

    // row V5-12:396 — fixtures, counters and environment under a material variation
    it(rowTitle('V5-12:396', SENTENCES['V5-12:396'], 'driven: check the real benchmark fixture (9 expected / 3 absent labels), the run counters (runs=2 on both reports, child counts) and the captured environment (loadavg/freeMb before and after) against a materially different input — a real alternate-fixture child whose discovery count differs and whose partition entry is excluded with a rationale'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:396', SENTENCES['V5-12:396']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:396', `[V5-12:396] "${SENTENCES['V5-12:396']}"`, 'lane6-a/V5-12:396');
      if (rec.labels.expected.length !== 9 || rec.labels.absent.length !== 3) throw new Error('the benchmark fixture labels are not the real contract');
      if (rec.repeat.reconcile.runsMatch !== true) throw new Error(`the run counters do not match the requested scope (${JSON.stringify(rec.repeat.reconcile)})`);
      const alt = rec.profileAlt;
      if (!Number.isFinite(alt.count) || !Number.isFinite(alt.discoverMs) || alt.discoverMs <= 0) throw new Error(`the alternate-fixture child produced no real measured numbers (${JSON.stringify({ count: alt.count, discoverMs: alt.discoverMs })})`);
      if (alt.materiallyDifferent !== true) throw new Error(`the material input variation was not observed (${alt.count} vs ${rec.profile.js.count})`);
      if (!alt.partitionExcluded || !alt.partitionExcluded.rationale.includes('inputFixture')) throw new Error('the changed input is not partitioned out with its rationale');
      const cap = rec.repeat.capacity;
      if (!Number.isFinite(cap.before.ram.freeMb) || !Number.isFinite(cap.after.ram.freeMb)) throw new Error('the observed environment was not captured with real numbers');
      if (!Array.isArray(cap.change.changes) || (cap.change.changed !== (cap.change.changes.length > 0))) throw new Error('the capacity-change record is not internally consistent');
      if (rec.counts.observed.hotPathJsCount !== 9 || rec.counts.observed.hotPathNativeCount !== 9) throw new Error('the hot-path counters do not match the labeled fixture');
      persistRowEvidence('V5-12:396', {
        fixture: { labels: { expected: rec.labels.expected.length, absent: rec.labels.absent.length }, fixturePath: 'tests/fixtures/native-parity' },
        counters: rec.counts,
        environment: { before: cap.before, after: cap.after, change: cap.change },
        materialVariation: { count: alt.count, discoverMs: alt.discoverMs, partitionExcluded: alt.partitionExcluded, reevaluatedClaimStatus: alt.reevaluatedClaim.status },
      });
      const art = readArtifact('V5-12:396');
      if (art.materialVariation.partitionExcluded == null || art.counters.observed.report1Runs !== 2) throw new Error('the persisted evidence does not carry the variation check');
    });

    // row V5-12:397 — genuinely inapplicable cases recorded with their actual scope condition
    it(rowTitle('V5-12:397', SENTENCES['V5-12:397'], 'driven: record the real inapplicable cases — the shipped variability gate refusing empty and single-sample inputs with exact prerequisites, the native index/query ops absent from the binary contract with their N/A scope caveat, and the unsupported-platform refusal resolving no prebuild key'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:397', SENTENCES['V5-12:397']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:397', `[V5-12:397] "${SENTENCES['V5-12:397']}"`, 'lane6-a/V5-12:397');
      const empty = rec.openProbes.emptyVariability;
      if (empty.status !== 'unobserved' || empty.prerequisite !== 'record at least two runs') throw new Error(`the empty-sample case is not recorded with its exact scope (${JSON.stringify(empty)})`);
      const single = rec.openProbes.singleSampleVariability;
      if (single.status !== 'single-sample' || single.prerequisite !== 'repeat the run to observe variability') throw new Error(`the single-sample case is not recorded with its exact scope (${JSON.stringify(single)})`);
      const inapp = rec.inapplicable;
      if (inapp.nativeIndexOps !== 'N/A (no index op)' || inapp.nativeQueryOps !== 'N/A (no query op)') throw new Error(`the inapplicable native ops are not recorded with their N/A scope (${inapp.nativeIndexOps}/${inapp.nativeQueryOps})`);
      if (!inapp.scopeCaveat || !inapp.scopeCaveat.includes('Native binary exposes')) throw new Error('the scope condition of the inapplicable case is not recorded in the real caveats');
      if (inapp.unsupportedPlatform.refusal.reason !== 'unsupported-platform' || inapp.unsupportedPlatform.resolvedKey !== null) throw new Error(`the genuinely inapplicable platform was not recorded (${JSON.stringify(inapp.unsupportedPlatform)})`);
      persistRowEvidence('V5-12:397', {
        inapplicable: rec.inapplicable,
        supportedScope: { hostKey: rec.prebuild.key, targets: rec.targets.map((t) => t.key), protocol: rec.prebuild.protocol },
      });
      const art = readArtifact('V5-12:397');
      if (art.inapplicable.emptyVariability.status !== 'unobserved' || art.inapplicable.unsupportedPlatform.refusal.reason !== 'unsupported-platform') throw new Error('the persisted evidence does not carry the inapplicable cases');
    });

    // row V5-12:398 — command, evidence owner and exact resulting status retained in the record
    it(rowTitle('V5-12:398', SENTENCES['V5-12:398'], 'driven: require the task record to retain the exact child commands (with --runs 2 and receipt paths), the evidence owner (commit + provenance sha + operation refs naming the real operations) and the exact resulting status (exit codes, parity, decision, reproduce deviation) for the fixtures, counters and environment'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:398', SENTENCES['V5-12:398']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:398', `[V5-12:398] "${SENTENCES['V5-12:398']}"`, 'lane6-a/V5-12:398');
      const rep = rec.repeat;
      if (!rep.command1.includes('scripts/bench/native-parity.mjs') || !rep.command2.includes('scripts/bench/native-parity.mjs')) throw new Error('the record does not retain the exact commands');
      if (!/^[0-9a-f]{40}$/.test(rec.commit)) throw new Error(`the evidence owner commit is not a real revision (${rec.commit})`);
      if (!/^[0-9a-f]{64}$/.test(rec.recordProvenance)) throw new Error(`the record carries no candidate fingerprint (${rec.recordProvenance})`);
      if (!fs.existsSync(rec.repeat.reportPaths[0]) || !fs.existsSync(rec.repeat.reportPaths[1])) throw new Error('the record references receipts that do not exist on disk');
      if (rec.terminal.parityExit1 !== 0 || rec.terminal.parityExit2 !== 0) throw new Error('the exact resulting status (exit codes) is not retained');
      if (rep.parityBoth !== true || typeof rep.decision1 !== 'string') throw new Error('the exact resulting status (parity/decision) is not retained');
      if (!Number.isFinite(rep.reproduce.devPct)) throw new Error('the exact resulting status (reproduce deviation) is not retained');
      persistRowEvidence('V5-12:398', {
        retained: {
          commands: [rep.command1.replace(rec.trackerRoot, '<tmp>'), rep.command2.replace(rec.trackerRoot, '<tmp>')],
          evidenceOwner: { commit: rec.commit, candidateFingerprint: rec.recordProvenance, operationRefs: ['b45-lane6 native-parity run 1 (fresh child, recorded inputs: fixture + --runs 2)', 'b45-lane6 native-parity re-run (fresh child, same host/config/recorded inputs)'], receipts: ['<tmp>/parity-run-1/parity.json', '<tmp>/parity-run-2/parity.json'] },
          resultingStatus: { exitCodes: [rec.terminal.parityExit1, rec.terminal.parityExit2], parityBoth: rep.parityBoth, decisions: [rep.decision1, rep.decision2], reproduce: rep.reproduce, environmentCaptured: rec.repeat.capacity.change },
        },
      });
      const art = readArtifact('V5-12:398');
      if (art.retained.evidenceOwner.commit !== rec.commit || art.retained.resultingStatus.parityBoth !== true) throw new Error('the persisted evidence does not carry the retained record fields');
    });

    // row V5-12:399 — receipt, actual result and requested scope reconciled before finalizing
    it(rowTitle('V5-12:399', SENTENCES['V5-12:399'], 'driven: reconcile the requested scope (--runs 2 over the labeled fixture, two receipt paths) with the actual results (report runs counters, 9/9 fixture classification, receipts on disk and fresh) before accepting the repeatability record — the shipped reproduce gate closed with its deviation and the fairness vocabulary green'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:399', SENTENCES['V5-12:399']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:399', `[V5-12:399] "${SENTENCES['V5-12:399']}"`, 'lane6-a/V5-12:399');
      const rep = rec.repeat;
      const rc = rep.reconcile;
      if (rc.runsMatch !== true) throw new Error(`the requested runs do not reconcile with the actual reports (${rec.observedVsExpected.runs1}/${rec.observedVsExpected.runs2})`);
      if (rc.fixtureMatches !== true) throw new Error('the requested fixture does not reconcile with the actual classification');
      if (rc.receiptsExist !== true || !fs.existsSync(rep.reportPaths[0]) || !fs.existsSync(rep.reportPaths[1])) throw new Error('the receipts do not reconcile with the requested --out scope');
      if (rep.reportsFresh.every(Boolean) !== true) throw new Error('the receipts are not fresh artifacts of this run');
      if (rep.reproduce.reproduced !== true || !Number.isFinite(rep.reproduce.devPct)) throw new Error('the repeatability gate did not close before finalizing');
      if (rep.fairness.fair !== true) throw new Error('the comparison vocabulary did not reconcile (host/config)');
      if (rep.requestedScope.runs !== 2 || rep.requestedScope.inputFixture !== 'tests/fixtures/native-parity/project') throw new Error('the requested scope is not retained in the record');
      persistRowEvidence('V5-12:399', {
        reconcile: { requested: rep.requestedScope, actual: { runs: [rec.observedVsExpected.runs1, rec.observedVsExpected.runs2], exactCorrect: [rec.observedVsExpected.jsExactCorrect, rec.observedVsExpected.nativeExactCorrect], receiptsExist: rc.receiptsExist, receiptsFresh: rep.reportsFresh }, matched: rc.matched },
        finalized: { reproduce: rep.reproduce, fairness: rep.fairness, decisionReproduces: rep.decisionReproduces },
      });
      const art = readArtifact('V5-12:399');
      if (art.reconcile.matched !== true || art.finalized.reproduce.reproduced !== true) throw new Error('the persisted evidence does not carry the reconciled finalization');
    });
  });
}
