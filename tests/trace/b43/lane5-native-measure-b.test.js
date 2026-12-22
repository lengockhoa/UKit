// Batch-43 lane 5, file B of 2 — V5-13 (single workstream, deep pool 3/3): measured native-replacement
// drives over the real native-parity bench child, real prebuild installs, the real npm-packed
// distribution and the shipped speed-compare gates. Rows here: 374 inapplicable cases + scope ·
// 375 command/owner/status retention · 376 receipt/result/scope reconcile · 377 direct operation
// references · 378 case selection + result scope · 379 baseline matching where improvement is
// claimed · 380 error/wait/recovery capture · 381 packaged fidelity (no stale active copies) ·
// 387 A33 evidence at supported scope · 388 live observation vs controlled replay.
// Numbers come from helpers-lane5.js (real child processes, real scripts, no invented metrics).
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module registers nothing;
// `node --test` sets NODE_TEST_CONTEXT and registers everything below.
import { after, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  EVIDENCE_DIR,
  NATIVE_TARGETS,
  ROOT,
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  lane5Record,
  persistRowEvidence,
  title,
  teardownLane5Drives,
} from './helpers-lane5.js';
import { evidenceOut } from '../evidenceOut.mjs';

const readArtifact = (id) => JSON.parse(fs.readFileSync(evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch43-lane5-V5-13-${id}.json`)), 'utf8'));

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b43 lane5 B — V5-13 measured native replacement (inapplicable, retention, receipt, refs, selection, baseline match, failure capture, packaged fidelity, A33, sources)', () => {
    after(() => { teardownLane5Drives(); });

    it(title('374', SENTENCES['374'], 'driven: record the genuinely inapplicable native cases from the real run — index/query ops absent from the binary contract with their scope caveat — plus the unsupported-platform refusal with its actual host scope condition'), { timeout: 300_000 }, async () => {
      assertSentence('374', SENTENCES['374']);
      const rec = await lane5Record();
      assertRowIdentity('374', `[V5-13:374] "${SENTENCES['374']}"`, 'lane5-b/374');
      const native = rec.parity.report.native;
      if (native.coldIndexMs !== 'N/A (no index op)' || native.queryLatencyMs !== 'N/A (no query op)') throw new Error(`the inapplicable ops are not recorded with their N/A scope (${native.coldIndexMs}/${native.queryLatencyMs})`);
      const caveat = rec.parity.report.caveats.find((c) => c.includes('Native binary exposes discover/hash/grep/strip/impact only'));
      if (!caveat) throw new Error('the scope condition of the inapplicable case is not recorded in the real caveats');
      if (rec.refusals.unsupported.status !== 'skipped' || rec.refusals.unsupported.reason !== 'unsupported-platform') throw new Error(`the genuinely inapplicable platform was not recorded (${JSON.stringify(rec.refusals.unsupported)})`);
      if (rec.refusals.unsupportedKeyForSunos !== null) throw new Error('an unsupported host must resolve no prebuild key');
      const supportedKeys = NATIVE_TARGETS.map((t) => t.key);
      if (!supportedKeys.includes(rec.prebuild.key)) throw new Error('the supported scope does not include the real host key');
      persistRowEvidence('374', {
        inapplicable: {
          nativeIndexOps: native.coldIndexMs, nativeQueryOps: native.queryLatencyMs, scopeCaveat: caveat,
          unsupportedPlatform: { refusal: rec.refusals.unsupported, resolvedKey: rec.refusals.unsupportedKeyForSunos },
        },
        supportedScope: { hostKey: rec.prebuild.key, targets: supportedKeys, protocol: rec.prebuild.protocol },
      });
      const art = readArtifact('374');
      if (art.inapplicable.nativeIndexOps !== 'N/A (no index op)' || art.inapplicable.unsupportedPlatform.refusal.reason !== 'unsupported-platform') throw new Error('the persisted 374 evidence does not carry the inapplicable cases');
    });

    it(title('375', SENTENCES['375'], 'driven: retain the exact real commands (parity bench argv, resource children, install), the evidence owner (worktree commit + helper file) and the exact resulting statuses for both measured sides in the row task record'), { timeout: 300_000 }, async () => {
      assertSentence('375', SENTENCES['375']);
      const rec = await lane5Record();
      assertRowIdentity('375', `[V5-13:375] "${SENTENCES['375']}"`, 'lane5-b/375');
      const commands = {
        parityBench: rec.parity.cmd,
        jsResourceChild: "node -e 'captureResource over discoverProjectFiles with UKIT_NATIVE=off'",
        nativeResourceChild: `/usr/bin/time -l ${path.relative(ROOT, rec.prebuild.repoBinPath)} discover`,
        nativeWallChild: `${path.relative(ROOT, rec.prebuild.repoBinPath)} discover (protocol 1 request, 3 repeats)`,
      };
      if (commands.parityBench !== 'node scripts/bench/native-parity.mjs --runs 2 --out ' + rec.parity.reportPath) throw new Error(`the retained command is not the exact real argv (${commands.parityBench})`);
      if (!/^[0-9a-f]{40}$/.test(rec.commit)) throw new Error('the evidence owner commit is not a real commit');
      const statuses = {
        parityBench: rec.parity.exitCode === 0 ? 'ok' : `exit ${rec.parity.exitCode}`,
        jsSide: rec.parity.report.js.status,
        nativeSide: rec.parity.report.native.status,
        prebuildInstall: rec.prebuild.installStatus,
        decision: rec.parity.report.decision.decision,
        speedGate: rec.speed.claim.status,
        resourceGate: rec.resources.gate.status,
        comparisonRecord: rec.comparison.complete === true ? 'complete' : 'open',
      };
      if (statuses.jsSide !== 'measured' || statuses.nativeSide !== 'measured') throw new Error(`the measured sides do not have exact statuses (${statuses.jsSide}/${statuses.nativeSide})`);
      if (statuses.comparisonRecord !== 'complete') throw new Error('the comparison record status is not exact');
      persistRowEvidence('375', { commands, evidenceOwner: { commit: rec.commit, helper: 'tests/trace/b43/helpers-lane5.js', worktree: 'b33/int @ 3700dfed' }, statuses });
      const art = readArtifact('375');
      if (art.commands.parityBench !== commands.parityBench || art.statuses.nativeSide !== 'measured') throw new Error('the persisted 375 task record does not retain command/owner/status');
    });

    it(title('376', SENTENCES['376'], 'driven: reconcile the real receipt (exit code + the --out file the child wrote), the actual result (parsed report: requested runs, schema) and the requested scope (fixture + discover operation only, no scale run requested)'), { timeout: 300_000 }, async () => {
      assertSentence('376', SENTENCES['376']);
      const rec = await lane5Record();
      assertRowIdentity('376', `[V5-13:376] "${SENTENCES['376']}"`, 'lane5-b/376');
      if (rec.parity.exitCode !== 0) throw new Error(`the receipt is not a successful child exit (${rec.parity.exitCode})`);
      if (!fs.existsSync(rec.parity.reportPath)) throw new Error('the requested --out receipt file does not exist');
      const report = rec.parity.report;
      if (report.runs !== rec.parity.runsRequested) throw new Error(`the actual result does not match the requested runs (${report.runs} vs ${rec.parity.runsRequested})`);
      if (report.schema !== 'ukit.native-parity/1') throw new Error(`the actual result schema is not the shipped one (${report.schema})`);
      if (report.fixture !== 'tests/fixtures/native-parity') throw new Error(`the requested scope is not the named fixture (${report.fixture})`);
      if (!String(report.operation).startsWith('discover (enumerate+stat+sha256)')) throw new Error(`the requested operation scope differs (${report.operation})`);
      if (report.scaleRun !== undefined) throw new Error('the run exceeded the requested scope (scale run present but never requested)');
      if (rec.speed.workload.command !== 'node scripts/bench/native-parity.mjs --runs 2') throw new Error('the workload does not name the exact requested command');
      persistRowEvidence('376', {
        receipt: { exitCode: rec.parity.exitCode, reportFile: path.relative(ROOT, rec.parity.reportPath), requestedRuns: rec.parity.runsRequested },
        actualResult: { runs: report.runs, schema: report.schema, platform: report.platform, node: report.node },
        requestedScope: { fixture: report.fixture, operation: report.operation, scaleRun: report.scaleRun ?? null, workloadCommand: rec.speed.workload.command },
      });
      const art = readArtifact('376');
      if (art.receipt.exitCode !== 0 || art.actualResult.runs !== 2 || art.requestedScope.scaleRun !== null) throw new Error('the persisted 376 evidence does not carry the reconciled receipt/result/scope');
    });

    it(title('377', SENTENCES['377'], 'driven: capture the claims with direct references to the actual observed operations — the parity run file, the real prebuild binary and the gate-level operation refs on both measured sides'), { timeout: 300_000 }, async () => {
      assertSentence('377', SENTENCES['377']);
      const rec = await lane5Record();
      assertRowIdentity('377', `[V5-13:377] "${SENTENCES['377']}"`, 'lane5-b/377');
      const result = rec.speed.claim.result;
      if (!result.baselineRef || !result.candidateRef) throw new Error('the measured claim carries no direct operation reference');
      if (!result.baselineRef.includes(rec.parity.cmd)) throw new Error(`the baseline ref does not name the real observed run (${result.baselineRef})`);
      if (!result.candidateRef.includes(path.relative(ROOT, rec.prebuild.repoBinPath))) throw new Error(`the candidate ref does not name the real binary (${result.candidateRef})`);
      if (!fs.existsSync(rec.prebuild.repoBinPath) || !fs.existsSync(rec.parity.reportPath)) throw new Error('an operation reference points at nothing real');
      const gates = rec.comparison.record.gates;
      const refOf = (g) => (g === 'elapsedTime' ? gates[g].result : gates[g]);
      for (const g of ['elapsedTime', 'resourceUsage', 'repeatedWork']) {
        if (!refOf(g).baselineRef || !refOf(g).candidateRef) throw new Error(`the ${g} gate lost its operation references (${JSON.stringify(gates[g])})`);
      }
      if (gates.elapsedTime.result.candidateRef !== result.candidateRef) throw new Error('the record refs diverge from the real observed operations');
      if (gates.resourceUsage.candidateRef !== rec.resources.gate.candidateRef) throw new Error('the resource gate refs diverge from the real observed operations');
      persistRowEvidence('377', {
        directReferences: {
          reportFile: path.relative(ROOT, rec.parity.reportPath),
          candidateBinary: path.relative(ROOT, rec.prebuild.repoBinPath),
          baselineOperationRef: result.baselineRef,
          candidateOperationRef: result.candidateRef,
          gateRefs: Object.fromEntries(['elapsedTime', 'resourceUsage', 'repeatedWork'].map((g) => [g, { baselineRef: refOf(g).baselineRef, candidateRef: refOf(g).candidateRef }])),
        },
        claims: { parityIdentical: rec.parity.report.parity.identical, speedVerdict: result.verdict, loaderSource: rec.loader.resolved.source },
      });
      const art = readArtifact('377');
      if (art.directReferences.gateRefs.elapsedTime.candidateRef !== result.candidateRef) throw new Error('the persisted 377 evidence does not carry the direct references');
    });

    it(title('378', SENTENCES['378'], 'driven: inspect the real case selection (labels.json: 9 expected / 3 absent) against the actual classification of both sides, and the result scope (index/query excluded for the candidate) before accepting any verified claim'), { timeout: 300_000 }, async () => {
      assertSentence('378', SENTENCES['378']);
      const rec = await lane5Record();
      assertRowIdentity('378', `[V5-13:378] "${SENTENCES['378']}"`, 'lane5-b/378');
      const labels = rec.labels;
      const report = rec.parity.report;
      if (labels.expected.length !== 9 || labels.absent.length !== 3) throw Error('the fixture case selection is not the real labeled set');
      const check = (side) => {
        const c = report[side].classification;
        if (c.exactCorrect !== labels.expected.length) throw new Error(`${side} did not select the full expected case set (${c.exactCorrect}/${labels.expected.length})`);
        if (c.missing !== 0) throw new Error(`${side} missed expected cases (${c.missing})`);
        if (c.misplaced !== 0) throw new Error(`${side} discovered unlabeled files (${c.misplaced})`);
        return true;
      };
      if (report.js.status === 'measured' && !check('js')) throw new Error('js selection out of scope');
      if (report.native.status === 'measured' && !check('native')) throw new Error('native selection out of scope');
      const absentSkipped = report.malformedFiles.unsupportedSkippedByJs;
      if (!Array.isArray(absentSkipped) || !labels.absent.every((r) => absentSkipped.includes(r))) throw new Error(`the absent case scope was not verified (${JSON.stringify(absentSkipped)})`);
      if (report.native.coldIndexMs !== 'N/A (no index op)') throw new Error('the result scope does not exclude the candidate-unowned index result');
      if (report.parity.identical !== true) throw new Error('the inspected selection does not agree across sides');
      persistRowEvidence('378', {
        caseSelection: { expected: labels.expected.length, absent: labels.absent.length, expectedFiles: labels.expected, absentFiles: labels.absent },
        resultScope: { js: report.js.classification, native: report.native.classification, absentSkippedByJs: absentSkipped, nativeIndexScope: report.native.coldIndexMs, parityIdentical: report.parity.identical },
      });
      const art = readArtifact('378');
      if (art.caseSelection.expected !== 9 || art.resultScope.parityIdentical !== true) throw new Error('the persisted 378 evidence does not carry the inspected selection/scope');
    });

    it(title('379', SENTENCES['379'], 'driven: match both sides to their baseline — identical classification where compatibility is claimed, and where improvement is claimed the delta must equal the recomputation from the real medians (the shipped decide() replay must agree with the same numbers)'), { timeout: 300_000 }, async () => {
      assertSentence('379', SENTENCES['379']);
      const rec = await lane5Record();
      assertRowIdentity('379', `[V5-13:379] "${SENTENCES['379']}"`, 'lane5-b/379');
      const report = rec.parity.report;
      if (report.parity.identical !== true) throw new Error(`behavior is not matched to the baseline (${JSON.stringify(report.parity)})`);
      const claim = rec.speed.claim;
      const recomputedDelta = Math.round(((rec.speed.nativeMedianMs - rec.speed.jsMedianMs) / rec.speed.jsMedianMs) * 1000) / 10;
      if (claim.result.deltaPct !== recomputedDelta) throw new Error(`the claimed improvement is not the measured one (${claim.result.deltaPct} vs ${recomputedDelta})`);
      const expectedVerdict = rec.speed.nativeMedianMs < rec.speed.jsMedianMs ? 'faster' : rec.speed.nativeMedianMs > rec.speed.jsMedianMs ? 'slower' : 'equal';
      if (claim.result.verdict !== expectedVerdict) throw new Error(`the improvement verdict does not follow the medians (${claim.result.verdict})`);
      const win = report.js.discoverMs.medianMs / report.native.coldMs.medianMs;
      const replayDecision = win >= 2 ? 'consider-native' : 'keep-js';
      if (report.decision.decision !== replayDecision) throw Error(`the shipped decide() replay disagrees (${report.decision.decision} vs win ${win.toFixed(2)}x)`);
      const reasonLooksConsistent = replayDecision === 'keep-js' ? report.decision.reason.includes('no material (>=2x) win') : report.decision.reason.includes('x faster');
      if (!reasonLooksConsistent) throw new Error(`the decision reason does not carry the measured basis (${report.decision.reason})`);
      persistRowEvidence('379', {
        baselineMatch: { parityIdentical: report.parity.identical, classifications: { js: report.js.classification, native: report.native.classification } },
        measuredImprovement: { verdict: claim.result.verdict, deltaPct: claim.result.deltaPct, jsMedianMs: rec.speed.jsMedianMs, nativeMedianMs: rec.speed.nativeMedianMs, recomputedDelta, fixtureWinVsCold: +win.toFixed(2), decision: report.decision.decision, decisionReason: report.decision.reason },
      });
      const art = readArtifact('379');
      if (art.measuredImprovement.deltaPct !== recomputedDelta) throw new Error('the persisted 379 evidence does not carry the matched baseline numbers');
    });

    it(title('380', SENTENCES['380'], 'driven: capture the real failure path status (tampered prebuild refused, never thrown), the real wait bounds (bench child timeout, native deadline, repeated-run bound) and the recovery status (loader disabled-mode + fresh JS children still succeeding)'), { timeout: 300_000 }, async () => {
      assertSentence('380', SENTENCES['380']);
      const rec = await lane5Record();
      assertRowIdentity('380', `[V5-13:380] "${SENTENCES['380']}"`, 'lane5-b/380');
      const tampered = rec.refusals.tampered;
      if (tampered.status !== 'skipped' || tampered.reason !== 'checksum-mismatch') throw new Error(`the actual error status was not captured (${JSON.stringify(tampered)})`);
      const waits = {
        parityBenchChildTimeoutMs: 240_000,
        nativeDiscoverDeadlineMs: rec.resources.native.deadlineMs,
        repeatedChildTimeoutMs: 60_000,
      };
      if (waits.nativeDiscoverDeadlineMs !== 30000) throw new Error('the real wait bound is not the recorded deadline');
      if (!rec.speed.jsWallSamples.every((x) => x > 0 && x < waits.repeatedChildTimeoutMs)) throw new Error('the real children did not complete inside the wait bound');
      if (rec.loader.disabledResolution.reason !== 'disabled') throw new Error('the recovery status (native off -> JS only) was not captured through the loader');
      if (rec.parity.report.js.status !== 'measured' || rec.parity.report.js.childReportedCount !== 9) throw new Error('the recovery path (JS keeps working without native) was not captured');
      if (rec.prebuild.installStatus !== 'installed') throw new Error('the healthy path did not reach its passing outcome while the failure path was captured');
      persistRowEvidence('380', {
        errorStatus: tampered,
        waitBounds: waits,
        recoveryStatus: { loaderDisabled: rec.loader.disabledResolution, jsWithoutNative: { status: rec.parity.report.js.status, count: rec.parity.report.js.childReportedCount }, healthyPathOutcome: rec.prebuild.installStatus },
      });
      const art = readArtifact('380');
      if (art.errorStatus.reason !== 'checksum-mismatch' || art.recoveryStatus.jsWithoutNative.count !== 9) throw new Error('the persisted 380 evidence does not carry the error/wait/recovery statuses');
    });

    it(title('381', SENTENCES['381'], 'driven: prove packaged fidelity over the real npm pack — every shipped target binary matches its manifest sha256 and SHA256SUMS line, protocol/version are current, a stale installed binary is replaced, and the loader refuses tampered active copies'), { timeout: 300_000 }, async () => {
      assertSentence('381', SENTENCES['381']);
      const rec = await lane5Record();
      assertRowIdentity('381', `[V5-13:381] "${SENTENCES['381']}"`, 'lane5-b/381');
      const packaged = rec.packaged;
      if (packaged.targets.length !== NATIVE_TARGETS.length) throw new Error(`the distribution does not ship the ${NATIVE_TARGETS.length} declared targets (${packaged.targets.length})`);
      if (packaged.allTargetsShaMatch !== true) throw new Error(`stale bytes shipped: ${JSON.stringify(packaged.targets.filter((t) => !t.shaMatch))}`);
      if (packaged.allTargetsInSums !== true) throw new Error('SHA256SUMS does not cover every shipped binary');
      if (packaged.protocol !== 1) throw new Error(`the shipped protocol is not current (${packaged.protocol})`);
      if (packaged.versionMatchesPackage !== true) throw new Error(`the shipped manifest version is stale vs the package (${packaged.manifestVersion} vs ${packaged.pkgVersion})`);
      const stale = rec.staleReplace;
      if (stale.staleGone !== true || stale.shaAfter !== stale.manifestAfterSha) throw new Error(`a stale active copy survived in the installed consumer (${JSON.stringify({ staleShaBefore: stale.staleShaBefore, shaAfter: stale.shaAfter })})`);
      if (stale.staleShaBefore === stale.shaAfter) throw new Error('the stale seed was not actually stale');
      if (rec.refusals.tampered.reason !== 'checksum-mismatch') throw new Error('the loader/installer does not refuse a tampered active copy');
      if (rec.prebuild.installedShaMatchesManifest !== true) throw new Error('the installed active copy does not verify against its manifest');
      persistRowEvidence('381', {
        packagedFidelity: {
          tgz: packaged.tgz, manifestVersion: packaged.manifestVersion, pkgVersion: packaged.pkgVersion, protocol: packaged.protocol,
          targets: packaged.targets.map((t) => ({ key: t.key, shaMatch: t.shaMatch, shaInSums: t.shaInSums })),
          allTargetsShaMatch: packaged.allTargetsShaMatch, allTargetsInSums: packaged.allTargetsInSums,
        },
        installedCopies: { staleReplaced: stale, installedShaMatchesManifest: rec.prebuild.installedShaMatchesManifest, tamperedRefusal: rec.refusals.tampered },
      });
      const art = readArtifact('381');
      if (art.packagedFidelity.allTargetsShaMatch !== true || art.installedCopies.staleReplaced.staleGone !== true) throw new Error('the persisted 381 evidence does not carry the packaged-fidelity proof');
    });

    it(title('387', SENTENCES['387'], 'driven: verify the recorded A33 evidence artifact at the actual supported scope — the persisted cross-version run receipt, the A33 acceptance-reference test files in this repo, and the host/protocol scope binding'), { timeout: 300_000 }, async () => {
      assertSentence('387', SENTENCES['387']);
      const rec = await lane5Record();
      assertRowIdentity('387', `[V5-13:387] "${SENTENCES['387']}"`, 'lane5-b/387');
      const a33 = rec.a33;
      if (a33.evidenceHasRunHeader !== true || a33.evidenceHasPassReceipt !== true) throw new Error(`the A33 evidence artifact does not carry its recorded run receipt (${a33.evidenceFile})`);
      if (!fs.existsSync(path.join(ROOT, a33.evidenceFile))) throw new Error('the recorded A33 evidence file is missing');
      const missing = a33.testFiles.filter((t) => !t.exists);
      if (missing.length > 0) throw new Error(`the A33 acceptance-reference tests are not in this repo (${missing.map((t) => t.rel).join(', ')})`);
      if (a33.scope.prebuildKey !== rec.prebuild.key || a33.scope.protocol !== 1) throw new Error(`the evidence scope is not the actual supported scope (${JSON.stringify(a33.scope)})`);
      if (a33.scope.platformKey !== rec.host.platformKey) throw new Error('the scope is not bound to the real host platform');
      persistRowEvidence('387', {
        a33Evidence: { file: a33.evidenceFile, hasRunHeader: a33.evidenceHasRunHeader, hasPassReceipt: a33.evidenceHasPassReceipt, testFiles: a33.testFiles },
        supportedScope: a33.scope,
      });
      const art = readArtifact('387');
      if (art.a33Evidence.hasPassReceipt !== true || art.supportedScope.protocol !== 1) throw new Error('the persisted 387 evidence does not carry the verified A33 evidence');
    });

    it(title('388', SENTENCES['388'], 'driven: distinguish the live-measured source (a report file a child of THIS run wrote, provenance-checked) from the controlled-replay sources (packed bytes, decide() replay over recorded numbers, pre-existing A33 artifact predating the run)'), { timeout: 300_000 }, async () => {
      assertSentence('388', SENTENCES['388']);
      const rec = await lane5Record();
      assertRowIdentity('388', `[V5-13:388] "${SENTENCES['388']}"`, 'lane5-b/388');
      const sources = rec.sources;
      if (sources.parityRun.kind !== 'live-measured') throw new Error('the real run is not labeled as the live observation');
      if (sources.parityRun.artifactIsFresh !== true) throw new Error('the live observation is not backed by an artifact this run wrote');
      const replays = ['packagedCheck', 'decideReplay', 'a33'];
      for (const k of replays) if (sources[k].kind !== 'controlled-replay') throw new Error(`${k} is not labeled as controlled replay`);
      if (sources.a33.artifactPredatesRun !== true) throw new Error('the replayed A33 artifact does not actually predate the run');
      if (new Set([sources.parityRun.kind, ...replays.map((k) => sources[k].kind)]).size !== 2) throw new Error('live observation and controlled replay are not kept distinct');
      if (!fs.existsSync(rec.parity.reportPath)) throw new Error('the live source names no real artifact');
      const staleClaimBasis = { live: 'native-parity report written by a child of this run', replay: 'sha256 reconciliation over recorded packaged bytes + the decide() replay + the A33 artifact predating the run' };
      if (!rec.packaged.allTargetsShaMatch) throw new Error('the no-stale-copies replay claim has no real reconciled basis');
      persistRowEvidence('388', {
        sources,
        staleCopiesReport: { claim: 'no stale active copies survive user distribution', liveBasis: staleClaimBasis.live, replayBasis: staleClaimBasis.replay, packagedTargetsShaMatch: rec.packaged.allTargetsShaMatch, installedStaleGone: rec.staleReplace.staleGone },
        distinctKinds: { live: sources.parityRun.kind, replay: replays.map((k) => sources[k].kind) },
      });
      const art = readArtifact('388');
      if (art.sources.parityRun.kind !== 'live-measured' || art.distinctKinds.replay.length !== 3) throw new Error('the persisted 388 evidence does not carry the distinguished sources');
    });
  });
}
