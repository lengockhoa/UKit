// Batch-44 lane 5, file B of 2 — V5-13 (single workstream, deep pool 1/2): measured
// performance-tradeoff drives over the real speed-compare gates and the real recorded artifacts.
// Rows here: 399 receipt/result/scope reconciliation · 400 direct references to the observed
// operations · 401 performance+scope-tradeoff proof at the claimed support level · 403 environment/
// cache/test/package conditions matched · 407 Vietnamese measured-benefit + compatibility-scope
// report · 408 discriminating conditions · 409 intended vs observed operation counts · 410 no
// log/plan substitution · 411 live observation vs controlled replay · 412 time/resource effect vs
// equivalent workload (performance tradeoffs).
// Numbers come from helpers-lane5.js (real child processes, real scripts, no invented metrics).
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
  lane5Record,
  persistRowEvidence,
  title,
  teardownLane5Drives,
} from './helpers-lane5.js';
import { evidenceOut } from '../evidenceOut.mjs';

const readArtifact = (id) => JSON.parse(fs.readFileSync(evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch44-lane5-V5-13-${id}.json`)), 'utf8'));

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b44 lane5 B — V5-13 measured performance tradeoffs (receipts, refs, proof, conditions, Vietnamese report, discriminators, counts, no substitution, live vs replay, effect)', () => {
    after(() => { teardownLane5Drives(); });

    it(title('399', SENTENCES['399'], 'driven: reconcile the real receipts before finalizing — the --out parity receipt exists and echoes the requested runs=2 and fixture scope, both sides report measured, the decision matches the one recomputed from the real medians, and the install receipt matches the files actually on disk'), { timeout: 300_000 }, async () => {
      assertSentence('399', SENTENCES['399']);
      const rec = await lane5Record();
      assertRowIdentity('399', `[V5-13:399] "${SENTENCES['399']}"`, 'lane5-b/399');
      const report = rec.parity.report;
      if (!fs.existsSync(rec.parity.reportPath)) throw new Error('the requested --out receipt does not exist');
      if (report.runs !== rec.parity.runsRequested) throw new Error(`the receipt does not echo the requested scope (runs ${report.runs} vs requested ${rec.parity.runsRequested})`);
      if (report.fixture !== rec.speed.workload.testScope) throw new Error('the receipt scope differs from the requested fixture scope');
      if (report.operation == null || !String(report.operation).includes('discover')) throw new Error('the receipt does not name the requested operation');
      if (report.js.status !== 'measured' || report.native.status !== 'measured') throw new Error('the actual result is not measured on both sides');
      const win = report.js.discoverMs.medianMs / report.native.coldMs.medianMs;
      const expectedDecision = win >= 2 ? 'consider-native' : 'keep-js';
      if (report.decision.decision !== expectedDecision) throw new Error(`the decision is not reconciled with the actual result (${report.decision.decision} vs win ${win.toFixed(2)}x)`);
      if (report.parity.identical !== true) throw new Error('the actual parity result is not identical');
      if (rec.prebuild.installFiles.length !== 2) throw new Error('the install receipt does not match the two delivered files');
      persistRowEvidence('399', {
        receipt: { path: path.relative(ROOT, rec.parity.reportPath), runs: report.runs, runsRequested: rec.parity.runsRequested, fixture: report.fixture, operation: report.operation, cmd: rec.parity.cmd },
        actualResult: { jsStatus: report.js.status, nativeStatus: report.native.status, parityIdentical: report.parity.identical, decision: report.decision.decision, reason: report.decision.reason, fixtureWinVsCold: +win.toFixed(2) },
        installReceipt: rec.prebuild.installFiles,
      });
      const art = readArtifact('399');
      if (art.receipt.runs !== 2 || art.actualResult.parityIdentical !== true) throw new Error('the persisted 399 evidence does not carry the reconciliation');
    });

    it(title('400', SENTENCES['400'], 'driven: capture the no-stale-copies proof with direct references — the stale file path with its sha before/after, the installed/repo/packed binary paths with identical shas, the manifest target sha, and the real parity receipt path'), { timeout: 300_000 }, async () => {
      assertSentence('400', SENTENCES['400']);
      const rec = await lane5Record();
      assertRowIdentity('400', `[V5-13:400] "${SENTENCES['400']}"`, 'lane5-b/400');
      const refs = rec.directRefs;
      if (!fs.existsSync(refs.staleFilePath) || refs.staleShaBefore === refs.staleShaAfter) throw new Error('the stale replacement is not referenced with its real before/after shas');
      if (refs.staleShaAfter !== refs.repoBinSha) throw new Error('the replaced bytes are not the current bytes');
      for (const p of [refs.installedBinPath, refs.repoBinPath, refs.packedBinPath, refs.receiptPath, refs.generatedManifestPath]) {
        if (!fs.existsSync(p)) throw new Error(`a direct reference points at no real artifact (${p})`);
      }
      if (refs.installedBinSha !== refs.repoBinSha || refs.packedBinSha !== refs.repoBinSha || refs.manifestTargetSha !== refs.repoBinSha) throw new Error('installed, repo, packed or manifest sha diverge (a stale active copy survives)');
      persistRowEvidence('400', { directRefs: refs, staleReplacement: rec.staleReplace, packagedTargets: rec.packaged.targets.map((t) => ({ key: t.key, shaMatch: t.shaMatch, shaInSums: t.shaInSums })) });
      const art = readArtifact('400');
      if (art.directRefs.installedBinSha !== art.directRefs.repoBinSha || art.staleReplacement.staleGone !== true) throw new Error('the persisted 400 evidence does not carry the direct references');
    });

    it(title('401', SENTENCES['401'], 'driven: prove shorter verified time at the claimed support level on the real run — the speed verdict recomputed from the real samples, coverage NOT weakened (9/9 classification + exact malformed handling on both sides), the support decision bound to the measured win, and the weakened-coverage negative refused'), { timeout: 300_000 }, async () => {
      assertSentence('401', SENTENCES['401']);
      const rec = await lane5Record();
      assertRowIdentity('401', `[V5-13:401] "${SENTENCES['401']}"`, 'lane5-b/401');
      const report = rec.parity.report;
      const claim = rec.speed.claim;
      if (claim.status !== 'measured') throw new Error(`the speed gate is not measured (${JSON.stringify(claim)})`);
      const recomputedVerdict = rec.speed.nativeMedianMs < rec.speed.jsMedianMs ? 'faster' : rec.speed.nativeMedianMs > rec.speed.jsMedianMs ? 'slower' : 'equal';
      if (claim.result.verdict !== recomputedVerdict) throw new Error(`the speed verdict is not bound to the real samples (${claim.result.verdict} vs recomputed ${recomputedVerdict})`);
      const recomputedDelta = Math.round(((rec.speed.nativeMedianMs - rec.speed.jsMedianMs) / rec.speed.jsMedianMs) * 1000) / 10;
      if (claim.result.deltaPct !== recomputedDelta) throw new Error(`the delta is not the real one (${claim.result.deltaPct} vs ${recomputedDelta})`);
      if (report.js.classification.exactCorrect !== 9 || report.native.classification.exactCorrect !== 9) throw new Error('coverage was weakened: the labeled 9-file set is not fully classified on both sides');
      const mf = report.malformedFiles;
      if (!mf.labeled.every((r) => mf.jsHandledExactly.includes(r)) || !mf.labeled.every((r) => mf.nativeHandledExactly.includes(r))) throw new Error('coverage was weakened: the labeled malformed inputs are not handled exactly');
      const win = report.js.discoverMs.medianMs / report.native.coldMs.medianMs;
      const expectedDecision = win >= 2 ? 'consider-native' : 'keep-js';
      if (report.decision.decision !== expectedDecision) throw new Error(`the support level does not follow the real measured win (${report.decision.decision} vs win ${win.toFixed(2)}x)`);
      if (rec.negative.partialCoverage.status !== 'open') throw new Error(`the weakened-coverage claim was not refused (${JSON.stringify(rec.negative.partialCoverage)})`);
      if (rec.speed.negativePlanOnlyClaim.status !== 'open') throw new Error('the plan-only claim was not refused');
      persistRowEvidence('401', {
        shorterVerifiedTime: { verdict: claim.result.verdict, deltaPct: claim.result.deltaPct, jsMedianMs: rec.speed.jsMedianMs, nativeMedianMs: rec.speed.nativeMedianMs, parityReportMedians: rec.speed.parityReportMedians },
        coverageNotWeakened: { jsClassification: report.js.classification, nativeClassification: report.native.classification, malformedLabeled: mf.labeled, jsHandledExactly: mf.jsHandledExactly, nativeHandledExactly: mf.nativeHandledExactly },
        supportLevel: { decision: report.decision.decision, reason: report.decision.reason, measuredWin: +win.toFixed(2) },
        negativeControls: { partialCoverage: rec.negative.partialCoverage, planOnly: rec.speed.negativePlanOnlyClaim },
      });
      const art = readArtifact('401');
      if (art.shorterVerifiedTime.verdict !== recomputedVerdict || art.supportLevel.measuredWin !== +win.toFixed(2)) throw new Error('the persisted 401 evidence does not carry the proof');
    });

    it(title('403', SENTENCES['403'], 'driven: match the real comparison conditions — identical workload/checks/host/config/cache between the two baselines (fairComparison with zero reasons), one shared host probe, the recorded cold cache state on both sides, and the captured cold->warm material change'), { timeout: 300_000 }, async () => {
      assertSentence('403', SENTENCES['403']);
      const rec = await lane5Record();
      assertRowIdentity('403', `[V5-13:403] "${SENTENCES['403']}"`, 'lane5-b/403');
      if (rec.speed.fair.fair !== true || rec.speed.fair.reasons.length !== 0) throw new Error(`the conditions do not match (${JSON.stringify(rec.speed.fair.reasons)})`);
      if (rec.speed.baselineHostKey !== rec.speed.candidateHostKey) throw new Error('the two sides did not run on the same captured host');
      if (rec.speed.baselineCacheState !== 'cold' || rec.speed.candidateCacheState !== 'cold') throw new Error(`the cache conditions differ (${rec.speed.baselineCacheState} vs ${rec.speed.candidateCacheState})`);
      if (JSON.stringify(rec.speed.baselineConfig) !== JSON.stringify(rec.speed.candidateConfig)) throw new Error('the test/package conditions (config) differ');
      if (rec.speed.workload.command !== 'node scripts/bench/native-parity.mjs --runs 2' || rec.speed.workload.testScope !== 'tests/fixtures/native-parity' || rec.speed.workload.inputFixture !== 'tests/fixtures/native-parity/project') throw new Error('the test conditions do not name the real bench command and fixture');
      if (rec.capacity.change.changed !== true || !rec.capacity.change.changes.some((c) => c.what === 'cache-state')) throw new Error(`the material cache change was not captured between the two environment snapshots (${JSON.stringify(rec.capacity.change.changes)})`);
      const v = rec.speed.variabilityBaseline;
      if (v.n < 2 || !['stable', 'noisy', 'single-sample'].includes(v.status)) throw new Error(`the recorded samples carry no variability observation (${JSON.stringify(v)})`);
      persistRowEvidence('403', {
        conditions: { fair: rec.speed.fair, hostMatch: rec.speed.baselineHostKey === rec.speed.candidateHostKey, cacheStates: [rec.speed.baselineCacheState, rec.speed.candidateCacheState], config: rec.speed.baselineConfig, workload: rec.speed.workload },
        variability: { baseline: rec.speed.variabilityBaseline, candidate: rec.speed.variabilityCandidate },
        materialChange: rec.capacity.change,
      });
      const art = readArtifact('403');
      if (art.conditions.fair.fair !== true || art.materialChange.changed !== true) throw new Error('the persisted 403 evidence does not carry the matched conditions');
    });

    it(title('407', SENTENCES['407'], 'driven: render the measured benefit and compatibility scope in Vietnamese from the real run numbers and require the exact measured medians, verdict, platform, protocol, prebuild key, target count and fixture scope to appear verbatim in the persisted report'), { timeout: 300_000 }, async () => {
      assertSentence('407', SENTENCES['407']);
      const rec = await lane5Record();
      assertRowIdentity('407', `[V5-13:407] "${SENTENCES['407']}"`, 'lane5-b/407');
      const text = rec.vietnamese.report;
      for (const marker of rec.vietnamese.markers) {
        if (!text.includes(marker)) throw new Error(`the Vietnamese report does not carry the section (${marker})`);
      }
      if (!text.includes(String(rec.speed.jsMedianMs)) || !text.includes(String(rec.speed.nativeMedianMs))) throw new Error('the Vietnamese benefit line does not carry the real measured medians');
      if (!text.includes(rec.speed.claim.result.verdict) || !text.includes(String(rec.speed.claim.result.deltaPct))) throw new Error('the Vietnamese benefit line does not carry the real measured verdict/delta');
      if (!text.includes(rec.host.platformKey) || !text.includes(rec.prebuild.key) || !text.includes(String(rec.packaged.intendedTargets)) || !text.includes(rec.speed.workload.testScope)) throw new Error('the Vietnamese scope line does not carry the real compatibility scope');
      if (!text.includes(String(rec.prebuild.pkgVersion))) throw new Error('the Vietnamese scope line does not carry the real package version');
      persistRowEvidence('407', { vietnameseReport: text, markers: rec.vietnamese.markers, numbers: { jsMedianMs: rec.speed.jsMedianMs, nativeMedianMs: rec.speed.nativeMedianMs, verdict: rec.speed.claim.result.verdict, deltaPct: rec.speed.claim.result.deltaPct }, scope: { platformKey: rec.host.platformKey, protocol: rec.prebuild.protocol, prebuildKey: rec.prebuild.key, targets: rec.packaged.intendedTargets, fixture: rec.speed.workload.testScope, version: rec.prebuild.pkgVersion } });
      const art = readArtifact('407');
      if (!art.vietnameseReport.includes('Lợi ích đo được') || !art.vietnameseReport.includes(String(rec.speed.nativeMedianMs))) throw new Error('the persisted 407 artifact does not carry the Vietnamese report');
    });

    it(title('408', SENTENCES['408'], 'driven: run the real discriminating conditions — the measured gates pass on the real samples while a plan-only claim, a log-substituted claim, a weakened-coverage claim, an unobserved bottleneck and a proof-missing option are all refused by the shipped gates'), { timeout: 300_000 }, async () => {
      assertSentence('408', SENTENCES['408']);
      const rec = await lane5Record();
      assertRowIdentity('408', `[V5-13:408] "${SENTENCES['408']}"`, 'lane5-b/408');
      const neg = rec.negative;
      if (rec.speed.claim.status !== 'measured') throw new Error('the positive speed gate is not measured (the discriminator has no contrast)');
      if (rec.optimization.gate.allowed !== true) throw new Error(`the positive optimization gate is not allowed (${JSON.stringify(rec.optimization.gate.missing)})`);
      if (neg.noBaseline.status !== 'open') throw new Error('the plan-only claim is not discriminated (open expected)');
      if (neg.logsOnly.status !== 'open' || !String(neg.logsOnly.prerequisite).includes('missing timing samples')) throw new Error(`the log-substituted claim is not discriminated (${JSON.stringify(neg.logsOnly)})`);
      if (neg.partialCoverage.status !== 'open' || !String(neg.partialCoverage.prerequisite).includes('no accepted evidence')) throw new Error(`the weakened-coverage claim is not discriminated (${JSON.stringify(neg.partialCoverage)})`);
      if (neg.unobservedBottleneck.allowed !== false || !neg.unobservedBottleneck.missing.some((m) => m.includes('bottleneck'))) throw new Error(`the unobserved bottleneck is not discriminated (${JSON.stringify(neg.unobservedBottleneck)})`);
      const partial = neg.partialCoverageChoice.rows.find((r) => r.name === 'partial-implementation');
      const real = neg.partialCoverageChoice.rows.find((r) => r.name === 'measured-candidate');
      if (partial.eligible !== false || !partial.why.some((w) => w.includes('end-to-end proof')) || real.eligible !== true || neg.partialCoverageChoice.chosen !== 'measured-candidate') throw new Error(`the partial-implementation option is not discriminated (${JSON.stringify(neg.partialCoverageChoice)})`);
      persistRowEvidence('408', {
        positive: { speedStatus: rec.speed.claim.status, optimizationAllowed: rec.optimization.gate.allowed, chosen: rec.choice.chosen },
        discriminatingNegatives: neg,
      });
      const art = readArtifact('408');
      if (art.discriminatingNegatives.noBaseline.status !== 'open' || art.positive.speedStatus !== 'measured') throw new Error('the persisted 408 evidence does not carry the discriminator contrast');
    });

    it(title('409', SENTENCES['409'], 'driven: compare the intended vs observed operation counts on the real run — install files 2 vs guard-observed 2, an update re-run duplicating no writes, one request producing exactly one ok response, repeatedWork verdict equal, 3 approach options in/out, and all 8 pack targets present'), { timeout: 300_000 }, async () => {
      assertSentence('409', SENTENCES['409']);
      const rec = await lane5Record();
      assertRowIdentity('409', `[V5-13:409] "${SENTENCES['409']}"`, 'lane5-b/409');
      const ops = rec.operations;
      if (ops.install.intended !== ops.install.observed || ops.install.observed !== 2) throw new Error(`the install side-effect count diverges (${JSON.stringify(ops.install)})`);
      if (ops.updateRerun.newWrites.length !== 0 || ops.updateRerun.status !== 'unchanged') throw new Error(`the update re-run duplicated side effects (${JSON.stringify(ops.updateRerun)})`);
      if (ops.nativeRequest.requests !== ops.nativeRequest.okResponses || ops.nativeRequest.okResponses !== 1) throw new Error(`the request/response counts diverge (${JSON.stringify(ops.nativeRequest)})`);
      if (ops.repeatedWork.verdict !== 'equal' || !ops.repeatedWork.rows.every((r) => r.delta === 0)) throw new Error(`the repeated-work comparison is not duplication-free (${JSON.stringify(ops.repeatedWork)})`);
      if (ops.approach.intended !== ops.approach.observed || ops.approach.observed !== 3) throw new Error(`the approach table counts diverge (${JSON.stringify(ops.approach)})`);
      if (ops.pack.intendedTargets !== ops.pack.observedTargets || ops.pack.observedTargets !== 8) throw new Error(`the pack target counts diverge (${JSON.stringify(ops.pack)})`);
      persistRowEvidence('409', { operations: ops });
      const art = readArtifact('409');
      if (art.operations.install.observed !== 2 || art.operations.pack.observedTargets !== 8) throw new Error('the persisted 409 evidence does not carry the count comparison');
    });

    it(title('410', SENTENCES['410'], 'driven: verify no substitution — a log/plan-only baseline with zero samples is refused (missing timing samples), the plan-only claim stays open, the accepted verdict is recomputed from finite real medians, and the accepted refs name the real measured operations'), { timeout: 300_000 }, async () => {
      assertSentence('410', SENTENCES['410']);
      const rec = await lane5Record();
      assertRowIdentity('410', `[V5-13:410] "${SENTENCES['410']}"`, 'lane5-b/410');
      const claim = rec.speed.claim;
      if (claim.status !== 'measured') throw new Error(`the accepted claim is not measured (${JSON.stringify(claim)})`);
      if (rec.negative.logsOnly.status !== 'open' || !String(rec.negative.logsOnly.prerequisite).includes('missing timing samples')) throw new Error(`a log-substituted baseline was accepted (${JSON.stringify(rec.negative.logsOnly)})`);
      if (rec.speed.negativePlanOnlyClaim.status !== 'open' || !String(rec.speed.negativePlanOnlyClaim.prerequisite).includes('comparable baseline')) throw new Error(`a plan-only claim was accepted (${JSON.stringify(rec.speed.negativePlanOnlyClaim)})`);
      if (!Number.isFinite(rec.speed.jsMedianMs) || !Number.isFinite(rec.speed.nativeMedianMs) || !isSaneMs(rec.speed.jsMedianMs) || !isSaneMs(rec.speed.nativeMedianMs)) throw new Error('the accepted verdict does not rest on finite real medians');
      if (rec.speed.variabilityBaseline.n < 2 || rec.speed.variabilityCandidate.n < 2) throw new Error('the accepted verdict does not rest on repeated real runs');
      if (!String(claim.result.baselineRef).includes('3 fresh node discovery children') || !String(claim.result.candidateRef).includes('3 fresh prebuilds/') || !String(claim.result.candidateRef).includes('discover runs')) throw new Error(`the accepted refs are not the real measured operations (${JSON.stringify({ b: claim.result.baselineRef, c: claim.result.candidateRef })})`);
      if (rec.speed.jsCandidateFp === rec.speed.nativeCandidateFp) throw new Error('the two measured sides collapsed to one artifact (the verdict would not be discriminating)');
      persistRowEvidence('410', {
        accepted: { verdict: claim.result.verdict, deltaPct: claim.result.deltaPct, baselineRef: claim.result.baselineRef, candidateRef: claim.result.candidateRef, jsMedianMs: rec.speed.jsMedianMs, nativeMedianMs: rec.speed.nativeMedianMs, n: [rec.speed.variabilityBaseline.n, rec.speed.variabilityCandidate.n] },
        refusedSubstitutes: { logsOnly: rec.negative.logsOnly, planOnly: rec.speed.negativePlanOnlyClaim },
        fingerprints: { js: rec.speed.jsCandidateFp, native: rec.speed.nativeCandidateFp },
      });
      const art = readArtifact('410');
      if (art.accepted.verdict !== claim.result.verdict || art.refusedSubstitutes.logsOnly.status !== 'open') throw new Error('the persisted 410 evidence does not carry the no-substitution proof');
    });

    it(title('411', SENTENCES['411'], 'driven: distinguish the supported live observation from controlled replay by real provenance — the parity report and generated manifest are fresh artifacts this run wrote (mtime after run start) while the recorded A33 evidence file predates the run'), { timeout: 300_000 }, async () => {
      assertSentence('411', SENTENCES['411']);
      const rec = await lane5Record();
      assertRowIdentity('411', `[V5-13:411] "${SENTENCES['411']}"`, 'lane5-b/411');
      const s = rec.sources;
      if (s.parityRun.kind !== 'live-measured' || s.parityRun.artifactIsFresh !== true) throw new Error('the live observation is not distinguished by a fresh artifact');
      if (s.buildGeneration.kind !== 'live-measured' || s.buildGeneration.artifactIsFresh !== true) throw new Error('the second live source is not distinguished by a fresh artifact');
      if (!fs.existsSync(path.join(ROOT, s.parityRun.artifact))) throw new Error('the live artifact ref does not resolve');
      if (s.a33.kind !== 'controlled-replay' || s.a33.artifactPredatesRun !== true) throw new Error('the recorded replay source is not distinguished by a predating artifact');
      if (!fs.existsSync(path.join(ROOT, s.a33.artifact))) throw new Error('the replay artifact does not exist on disk');
      if (s.packagedCheck.kind !== 'controlled-replay' || !s.packagedCheck.basis.includes('sha256 reconciliation')) throw new Error('the packaged reconciliation is not labeled as controlled replay');
      const live = [s.parityRun, s.buildGeneration].filter((x) => x.kind === 'live-measured').length;
      const replay = [s.packagedCheck, s.a33].filter((x) => x.kind === 'controlled-replay').length;
      if (live !== 2 || replay !== 2) throw new Error(`the two report sources are not separated (${live} live / ${replay} replay)`);
      persistRowEvidence('411', { sources: s, counts: { live, replay } });
      const art = readArtifact('411');
      if (art.counts.live !== 2 || art.counts.replay !== 2 || art.sources.a33.artifactPredatesRun !== true) throw new Error('the persisted 411 evidence does not carry the live/replay distinction');
    });

    it(title('412', SENTENCES['412'], 'driven: compare the reported time and resource effects for the performance tradeoffs against the equivalent representative workload — the complete 3-gate comparisonRecord (elapsed + resource + repeated work, all measured), a fair zero-reason comparison, and real metric deltas'), { timeout: 300_000 }, async () => {
      assertSentence('412', SENTENCES['412']);
      const rec = await lane5Record();
      assertRowIdentity('412', `[V5-13:412] "${SENTENCES['412']}"`, 'lane5-b/412');
      const cmp = rec.comparison.record;
      if (rec.comparison.complete !== true) throw new Error('the comparison record is not complete (an open gate was hidden)');
      if (cmp.gates.elapsedTime.status !== 'measured' || cmp.gates.resourceUsage.status !== 'measured' || cmp.gates.repeatedWork.status !== 'measured') throw new Error('not every gate is measured on the real run');
      if (rec.speed.fair.fair !== true) throw new Error(`the workload is not equivalent on both sides (${JSON.stringify(rec.speed.fair.reasons)})`);
      if (rec.speed.workload.inputFixture !== 'tests/fixtures/native-parity/project' || rec.resources.js.count !== rec.resources.native.count) throw new Error('the representative workload is not identical for both sides');
      if (rec.resources.gate.metrics.length !== 3 || !rec.resources.gate.metrics.every((m) => Number.isFinite(m.deltaPct) || m.deltaPct === null)) throw new Error(`the resource deltas are not real measured numbers (${JSON.stringify(rec.resources.gate.metrics)})`);
      if (!isSaneMs(rec.speed.jsMedianMs) || !isSaneMs(rec.speed.nativeMedianMs)) throw new Error('the reported times are not real measured numbers');
      if (!cmp.gates.elapsedTime.result || cmp.gates.elapsedTime.result.baselineRef === cmp.gates.elapsedTime.result.candidateRef) throw new Error('the two compared operations collapsed to one ref');
      persistRowEvidence('412', {
        comparisonRecord: cmp,
        complete: rec.comparison.complete,
        fairness: rec.speed.fair,
        workload: rec.speed.workload,
        realDeltas: { time: { verdict: rec.speed.claim.result.verdict, deltaPct: rec.speed.claim.result.deltaPct }, resource: rec.resources.gate.metrics.map((m) => ({ metric: m.metric, deltaPct: m.deltaPct, direction: m.direction })) },
      });
      const art = readArtifact('412');
      if (art.complete !== true || art.comparisonRecord.gates.elapsedTime.status !== 'measured') throw new Error('the persisted 412 evidence does not carry the complete comparison');
    });
  });
}
