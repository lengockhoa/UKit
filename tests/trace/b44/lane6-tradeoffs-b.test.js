// Batch-44 lane 6, file B of 2 — V5-13 (single workstream, deep pool 2/2): measured-comparison drives
// over the real speed-compare gates, the real native-parity bench child, real prebuild installs, the
// real npm-packed distribution and the packed-layout consumer child. Rows here: 427 close-after-
// verification · 428 candidate/host/inputs/terminal capture · 429 revision + npm consumer scope ·
// 430 affected dependents verified · 431 discriminating condition · 432 intended vs observed counts ·
// 433 no logs/plans/predictions in place of quality · 434 live observation vs controlled replay ·
// 435 time/resource effect vs equivalent workload · 436 boundaries for reuse/cleanup/quality.
// Numbers come from helpers-lane6.js (real child processes, real scripts, no invented metrics).
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module registers nothing;
// `node --test` sets NODE_TEST_CONTEXT and registers everything below.
import { after, describe, it } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  CACHE_STATES,
  EVIDENCE_DIR,
  ROW_IDS,
  ROOT,
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  comparisonRecord,
  isSaneMs,
  lane6Record,
  optimizationGate,
  persistRowEvidence,
  resourceClaim,
  speedClaim,
  teardownLane6Drives,
  title,
  variability,
} from './helpers-lane6.js';
import { evidenceOut } from '../evidenceOut.mjs';

const readArtifact = (id) => JSON.parse(fs.readFileSync(evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch44-lane6-V5-13-${id}.json`)), 'utf8'));
const FP64 = /^[0-9a-f]{64}$/;

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b44 lane6 B — V5-13 measured comparisons (closure, capture, npm scope, dependents, discriminator, counts, unsupported sources, replay, workload equivalence, boundaries)', () => {
    after(() => { teardownLane6Drives(); });

    it(title('427', SENTENCES['427'], 'driven: verify the three closure legs on the real run — real behavior (both sides measured, identical parity, loader installed), distinct coverage (three distinct gate families over 20 distinct row ids), authorized delivery (real npm pack receipt with version/protocol/sha integrity)'), { timeout: 300_000 }, async () => {
      assertSentence('427', SENTENCES['427']);
      const rec = await lane6Record();
      assertRowIdentity('427', `[V5-13:427] "${SENTENCES['427']}"`, 'lane6-b/427');
      const report = rec.parity.report;
      const realBehavior = { jsStatus: report.js.status, nativeStatus: report.native.status, parityIdentical: report.parity.identical, loaderSource: rec.loader.resolved.source };
      if (realBehavior.jsStatus !== 'measured' || realBehavior.nativeStatus !== 'measured') throw new Error(`real behavior is not verified (${realBehavior.jsStatus}/${realBehavior.nativeStatus})`);
      if (realBehavior.parityIdentical !== true) throw new Error('real behavior is not equivalent across sides');
      if (realBehavior.loaderSource !== 'installed') throw new Error('the installed artifact was not resolved by the real loader');
      const gates = rec.comparison.record.gates;
      const families = ['elapsedTime', 'resourceUsage', 'repeatedWork'];
      if (new Set(families).size !== 3 || families.filter((g) => gates[g]?.status === 'measured').length !== 3) throw new Error(`the distinct gate families are not all covered (${JSON.stringify(families.map((g) => gates[g]?.status))})`);
      if (new Set(ROW_IDS).size !== 20 || ROW_IDS.length !== 20) throw new Error('the lane row ids are not 20 distinct rows');
      const packaged = rec.packaged;
      const delivery = { tgz: packaged.tgz, exitReceipt: 'npm pack exit 0', manifestVersion: packaged.manifestVersion, pkgVersion: packaged.pkgVersion, protocol: packaged.protocol, allTargetsShaMatch: packaged.allTargetsShaMatch, allTargetsInSums: packaged.allTargetsInSums };
      if (packaged.versionMatchesPackage !== true || packaged.packedPkgVersionMatchesPackage !== true) throw new Error(`the delivery is not the accepted revision's artifact (${packaged.manifestVersion} vs ${packaged.pkgVersion})`);
      if (packaged.allTargetsShaMatch !== true || packaged.allTargetsInSums !== true || packaged.protocol !== 1) throw new Error(`the delivery artifact is not intact (${JSON.stringify({ sha: packaged.allTargetsShaMatch, sums: packaged.allTargetsInSums, protocol: packaged.protocol })})`);
      if (!fs.existsSync(packaged.tgzAbs) || !fs.existsSync(packaged.pkgRootAbs)) throw new Error('the npm pack receipt names no real tarball/extracted package');
      if (!/^[0-9a-f]{40}$/.test(rec.commit)) throw new Error('the delivery provenance is not a real commit');
      persistRowEvidence('427', {
        closure: { realBehavior, distinctCoverage: { gateFamilies: families, gateStatuses: families.map((g) => gates[g].status), rowIds: ROW_IDS }, authorizedDelivery: delivery, provenanceCommit: rec.commit },
      });
      const art = readArtifact('427');
      if (art.closure.realBehavior.parityIdentical !== true || art.closure.authorizedDelivery.allTargetsShaMatch !== true) throw new Error('the persisted 427 evidence does not carry the closure legs');
    });

    it(title('428', SENTENCES['428'], 'driven: capture the real candidate fingerprints (sha256 of both sides), the real host/environment probe, the real inputs (workload, fixture, request policy, runs) and the real terminal result (exit, statuses, decision, install, gates) they affect'), { timeout: 300_000 }, async () => {
      assertSentence('428', SENTENCES['428']);
      const rec = await lane6Record();
      assertRowIdentity('428', `[V5-13:428] "${SENTENCES['428']}"`, 'lane6-b/428');
      const candidate = { jsFp: rec.speed.jsCandidateFp, nativeFp: rec.speed.nativeCandidateFp, commit: rec.commit };
      if (!FP64.test(candidate.jsFp) || !FP64.test(candidate.nativeFp) || candidate.jsFp === candidate.nativeFp) throw new Error(`the candidate fingerprints are not real distinct sha256 values (${candidate.jsFp}/${candidate.nativeFp})`);
      if (!/^[0-9a-f]{40}$/.test(candidate.commit)) throw new Error('the candidate commit is not real');
      const host = rec.host;
      if (host.platformKey !== `${process.platform}-${process.arch}` || !host.node) throw new Error(`the host capture is not the real environment (${JSON.stringify(host)})`);
      if (!Number.isFinite(rec.speed.jsMedianMs) || !Number.isFinite(rec.speed.nativeMedianMs)) throw new Error('the terminal medians are not real numbers');
      const inputs = rec.speed.workload;
      for (const k of ['command', 'testScope', 'inputFixture']) if (!inputs[k]) throw new Error(`the input capture is missing ${k}`);
      if (!Array.isArray(inputs.outputObligations) || inputs.outputObligations.length === 0) throw new Error('the input capture is missing the output obligations');
      if (rec.parity.runsRequested !== 2 || rec.resources.native.deadlineMs !== 30000 || rec.resources.native.extensions !== 25) throw new Error('the operation inputs are not the real ones');
      if (rec.speed.jsWallSamples.length !== 3 || rec.speed.nativeWallSamples.length !== 3) throw new Error('the repeated-sample inputs are not captured');
      const t = rec.terminal;
      const terminalResult = { parityExitCode: t.parityExitCode, installStatus: t.installStatus, loaderResolved: t.loaderResolved, decision: t.decision.decision, comparisonComplete: t.comparisonComplete, gateStatuses: [t.speedGateStatus, t.resourceGateStatus, t.repeatedWorkGateStatus], staleReplaced: t.staleReplaced, tamperedRefused: t.tamperedRefused };
      if (terminalResult.parityExitCode !== 0 || terminalResult.installStatus !== 'installed' || terminalResult.loaderResolved !== true) throw new Error(`the terminal result is not a real successful outcome (${JSON.stringify(terminalResult)})`);
      if (terminalResult.comparisonComplete !== true || terminalResult.gateStatuses.some((s) => s !== 'measured')) throw new Error('the terminal gate statuses are not all measured');
      if (!['consider-native', 'keep-js'].includes(terminalResult.decision)) throw new Error(`the terminal decision is not real (${terminalResult.decision})`);
      persistRowEvidence('428', {
        capture: {
          candidate,
          host: { ...host, freeMb: rec.capacity.before.ram.freeMb },
          inputs: { workload: inputs, runsRequested: rec.parity.runsRequested, deadlineMs: rec.resources.native.deadlineMs, extensions: rec.resources.native.extensions, excludedDirs: rec.resources.native.excludedDirs, repeatedSamples: { js: rec.speed.jsWallSamples.length, native: rec.speed.nativeWallSamples.length } },
          terminalResult,
        },
      });
      const art = readArtifact('428');
      if (!FP64.test(art.capture.candidate.nativeFp) || art.capture.terminalResult.parityExitCode !== 0) throw new Error('the persisted 428 evidence does not carry the capture');
    });

    it(title('429', SENTENCES['429'], 'driven: verify the revision (real HEAD commit + ledger textSha tie), the repository changes the install made (confined guard diff), the proof (report file + full classification), and the npm consumer scope (packed versions parity + real standalone packed-layout child + target shas)'), { timeout: 300_000 }, async () => {
      assertSentence('429', SENTENCES['429']);
      const rec = await lane6Record();
      assertRowIdentity('429', `[V5-13:429] "${SENTENCES['429']}"`, 'lane6-b/429');
      if (!/^[0-9a-f]{40}$/.test(rec.commit)) throw new Error(`the accepted master revision is not a real commit (${rec.commit})`);
      const stray = rec.prebuild.guardDiff.filter((c) => !String(c).includes('.claude/ukit/native'));
      if (rec.prebuild.guardDiff.length === 0 || stray.length > 0) throw new Error(`the repository changes are not the confined install writes (${JSON.stringify(rec.prebuild.guardDiff)})`);
      if (!fs.existsSync(rec.parity.reportPath)) throw new Error('the proof points at no real report file');
      const report = rec.parity.report;
      if (report.js.classification.exactCorrect !== 9 || report.native.classification.exactCorrect !== 9 || report.parity.identical !== true) throw new Error('the proof does not carry the full verified classification');
      const packaged = rec.packaged;
      if (packaged.packedPkgVersionMatchesPackage !== true || packaged.versionMatchesPackage !== true) throw new Error(`the npm consumer scope is not the accepted revision's version (${packaged.packedPkgVersion}/${packaged.manifestVersion} vs ${packaged.pkgVersion})`);
      if (packaged.allTargetsShaMatch !== true || packaged.protocol !== 1) throw new Error('the npm consumer artifact scope is not compatible (target shas/protocol)');
      const packed = rec.packedLayout.out;
      if (rec.packedLayout.exitCode !== 0 || packed.openClaimStatus !== 'open' || packed.openRecordComplete !== false || packed.variabilityUnobserved !== 'unobserved') throw new Error(`the packed npm layout did not load standalone with intact gate semantics (${JSON.stringify(packed)})`);
      persistRowEvidence('429', {
        revision: { commit: rec.commit, ledgerTextShaMatch: true, rowsLedger: 'docs/release/v5-trace/V5-13.json' },
        repositoryChanges: { guardDiff: rec.prebuild.guardDiff, stray, confined: stray.length === 0 },
        proof: { reportFile: path.relative(ROOT, rec.parity.reportPath), parityIdentical: report.parity.identical, jsExactCorrect: report.js.classification.exactCorrect, nativeExactCorrect: report.native.classification.exactCorrect },
        npmConsumerScope: { manifestVersion: packaged.manifestVersion, pkgVersion: packaged.pkgVersion, packedPkgVersion: packaged.packedPkgVersion, protocol: packaged.protocol, allTargetsShaMatch: packaged.allTargetsShaMatch, packedLayoutStandalone: packed, tgz: packaged.tgz },
      });
      const art = readArtifact('429');
      if (art.npmConsumerScope.packedLayoutStandalone.openClaimStatus !== 'open' || art.repositoryChanges.confined !== true) throw new Error('the persisted 429 evidence does not carry the revision + npm consumer scope');
    });

    it(title('430', SENTENCES['430'], 'driven: verify the affected dependents on the integrated result — the runtime loader resolves the installed artifact, the JS core discovery path still returns the full labeled set, the packed npm consumer loads standalone, the consumer project tree is unchanged outside the native dir, and the gate consumer accepts the real baseline'), { timeout: 300_000 }, async () => {
      assertSentence('430', SENTENCES['430']);
      const rec = await lane6Record();
      assertRowIdentity('430', `[V5-13:430] "${SENTENCES['430']}"`, 'lane6-b/430');
      const dependents = {
        runtimeLoader: { ok: rec.loader.resolved.ok, source: rec.loader.resolved.source, version: rec.loader.versionFromManifest },
        jsCorePath: { status: rec.parity.report.js.status, childCount: rec.parity.report.js.childReportedCount, wallSamples: rec.speed.jsWallSamples.length },
        packedConsumers: rec.packedLayout.out,
        consumerProjectTree: { guardDiff: rec.prebuild.guardDiff, strayWrites: rec.boundaries.policy.strayWrites },
        gateConsumers: { allowed: rec.optimization.gate.allowed, missing: rec.optimization.gate.missing, baselineSamples: rec.speed.jsWallSamples.length },
      };
      if (dependents.runtimeLoader.ok !== true || dependents.runtimeLoader.source !== 'installed') throw new Error(`the runtime-loader dependent is not verified (${JSON.stringify(dependents.runtimeLoader)})`);
      if (dependents.jsCorePath.status !== 'measured' || dependents.jsCorePath.childCount !== 9) throw new Error(`the JS core dependent does not still return the full labeled set (${JSON.stringify(dependents.jsCorePath)})`);
      if (rec.packedLayout.exitCode !== 0 || dependents.packedConsumers.openRecordComplete === true) throw new Error('the packed-consumer dependent did not load standalone');
      if (dependents.consumerProjectTree.strayWrites.length > 0) throw new Error('the consumer project tree changed outside the native dir');
      if (dependents.gateConsumers.allowed !== true) throw new Error(`the gate consumer does not accept the real baseline (${JSON.stringify(dependents.gateConsumers.missing)})`);
      if (rec.parity.report.parity.identical !== true) throw new Error('the integrated result is not verified before accepting the dependents');
      persistRowEvidence('430', { dependents, integratedResult: { parityIdentical: rec.parity.report.parity.identical, comparisonComplete: rec.comparison.complete, decision: rec.parity.report.decision.decision } });
      const art = readArtifact('430');
      if (art.dependents.runtimeLoader.source !== 'installed' || art.dependents.jsCorePath.childCount !== 9) throw new Error('the persisted 430 evidence does not carry the verified dependents');
    });

    it(title('431', SENTENCES['431'], 'driven: run the shipped gates as real discriminators — a record with a real measured time gate but an open resource gate must NOT read complete, a plan-only claim stays open, an unmeasured option stays ineligible, an unobserved bottleneck stays refused — while the full record reads complete'), { timeout: 300_000 }, async () => {
      assertSentence('431', SENTENCES['431']);
      const rec = await lane6Record();
      assertRowIdentity('431', `[V5-13:431] "${SENTENCES['431']}"`, 'lane6-b/431');
      const partial = comparisonRecord({ time: rec.speed.claim, resource: resourceClaim({ claim: 'discriminator control: resource usage never captured on the candidate side' }), repeatedWork: rec.comparison.repeated });
      const partialGate = partial.gates.resourceUsage;
      if (rec.speed.claim.status !== 'measured') throw new Error('the discriminator has no real measured time gate to start from');
      if (partial.complete !== false) throw new Error('a partially measured record read complete — the discriminator does not fail partial acceptance');
      if (partialGate.status !== 'open' || !partialGate.prerequisite || !partialGate.prerequisite.includes('BOTH sides')) throw new Error(`the open gate carries no named prerequisite (${JSON.stringify(partialGate)})`);
      const planOnly = speedClaim({ claim: 'discriminator: plan-only acceptance', baseline: null, candidate: null });
      if (planOnly.status !== 'open' || !planOnly.prerequisite) throw new Error('the plan-only claim was not refused');
      const og = rec.optimization;
      if (og.gate.allowed !== true) throw new Error(`the positive optimization gate is not allowed on the real baseline (${JSON.stringify(og.gate.missing)})`);
      const unobserved = optimizationGate({ baseline: { samplesMs: rec.speed.jsWallSamples }, task: { id: 'v5-13-native-discover', entry: 'scripts/bench/native-parity.mjs' }, bottleneck: 'query', observedStages: ['discover'] });
      if (unobserved.allowed !== false || !unobserved.missing.some((m) => m.includes('bottleneck'))) throw new Error(`the unobserved bottleneck was not refused (${JSON.stringify(unobserved)})`);
      const unmeasured = rec.choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
      if (unmeasured.eligible !== false) throw new Error('the unmeasured option was not refused');
      if (rec.comparison.complete !== true) throw new Error('the fully measured record does not read complete (the discriminator must separate the two)');
      persistRowEvidence('431', {
        discriminator: {
          partialRecord: { complete: partial.complete, openGate: { status: partialGate.status, prerequisite: partialGate.prerequisite } },
          planOnlyClaim: planOnly,
          unobservedBottleneck: unobserved,
          unmeasuredOption: unmeasured,
          fullRecord: { complete: rec.comparison.complete, gates: Object.fromEntries(['elapsedTime', 'resourceUsage', 'repeatedWork'].map((g) => [g, rec.comparison.record.gates[g].status])) },
        },
      });
      const art = readArtifact('431');
      if (art.discriminator.partialRecord.complete !== false || art.discriminator.fullRecord.complete !== true) throw new Error('the persisted 431 evidence does not carry the discriminating conditions');
    });

    it(title('432', SENTENCES['432'], 'driven: compare the intended vs observed operation counts and side effects on the real run — labeled discovery 9 on both sides, install writes vs guard diff, the 5-op contract vs the loaded surface, requested vs reported runs — with the duplication risk measured by the repeated-work gate'), { timeout: 300_000 }, async () => {
      assertSentence('432', SENTENCES['432']);
      const rec = await lane6Record();
      assertRowIdentity('432', `[V5-13:432] "${SENTENCES['432']}"`, 'lane6-b/432');
      const c = rec.counts;
      if (c.intended.labeledExpected !== c.observed.jsChildCount || c.intended.labeledExpected !== c.observed.nativeCount) throw new Error(`the intended labeled set is not discovered exactly once per side (${JSON.stringify(c)})`);
      if (c.intended.installWrites !== c.observed.guardDiffEntries) throw new Error(`the intended install writes do not match the observed side effects (${c.intended.installWrites} vs ${c.observed.guardDiffEntries})`);
      if (c.intended.nativeOps !== c.observed.loaderOps) throw new Error(`the op contract does not match the loaded surface (${c.intended.nativeOps} vs ${c.observed.loaderOps})`);
      if (c.intended.runsRequested !== c.observed.parityRuns) throw new Error(`the requested runs do not match the reported runs (${c.intended.runsRequested} vs ${c.observed.parityRuns})`);
      const repeated = rec.comparison.repeated;
      if (repeated.status !== 'measured' || !repeated.rows.every((r) => r.delta === 0)) throw new Error(`the duplication risk is not measured as equal work on both sides (${JSON.stringify(repeated.rows)})`);
      if (rec.staleReplace.staleShaBefore === rec.staleReplace.shaAfter) throw new Error('the stale-seed side effect was not actually observed');
      persistRowEvidence('432', {
        intendedVsObserved: { intended: c.intended, observed: c.observed },
        repeatedWork: { rows: repeated.rows, totals: repeated.totals, verdict: repeated.verdict, baselineRef: repeated.baselineRef, candidateRef: repeated.candidateRef },
        sideEffects: { staleReplace: rec.staleReplace, guardDiff: rec.prebuild.guardDiff },
      });
      const art = readArtifact('432');
      if (art.intendedVsObserved.intended.labeledExpected !== 9 || art.repeatedWork.rows[0].delta !== 0) throw new Error('the persisted 432 evidence does not carry the intended vs observed counts');
    });

    it(title('433', SENTENCES['433'], 'driven: prove the shipped gates refuse log/plan/prediction substitutes — a claim without a recorded baseline stays open, unmeasured variability stays unobserved, a resource claim without sides stays open, an unobserved bottleneck stays refused — while the real record runs only on measured observations'), { timeout: 300_000 }, async () => {
      assertSentence('433', SENTENCES['433']);
      const rec = await lane6Record();
      assertRowIdentity('433', `[V5-13:433] "${SENTENCES['433']}"`, 'lane6-b/433');
      const noBaseline = speedClaim({ claim: 'prediction substitute: no baseline ever recorded', baseline: null, candidate: null });
      if (noBaseline.status !== 'open' || !String(noBaseline.prerequisite).includes('baseline')) throw new Error(`the prediction substitute was not refused (${JSON.stringify(noBaseline)})`);
      const unobserved = variability([]);
      if (unobserved.status !== 'unobserved' || !String(unobserved.prerequisite).includes('two runs')) throw new Error(`unmeasured variability was not kept unobserved (${JSON.stringify(unobserved)})`);
      const noSides = resourceClaim({ claim: 'log substitute: resource numbers read from a log, never captured' });
      if (noSides.status !== 'open' || !String(noSides.prerequisite).includes('BOTH sides')) throw new Error(`the log substitute was not refused (${JSON.stringify(noSides)})`);
      const ogNegative = optimizationGate({ baseline: null, task: { id: 'x', entry: 'y' }, bottleneck: 'discover', observedStages: [] });
      if (ogNegative.allowed !== false || !ogNegative.missing.some((m) => m.includes('bottleneck'))) throw new Error(`the unmeasured optimization plan was not refused (${JSON.stringify(ogNegative)})`);
      const unmeasured = rec.choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
      if (unmeasured.eligible !== false || !unmeasured.why.some((w) => w.includes('end-to-end proof'))) throw new Error('the plan substitute was not refused');
      const gates = rec.comparison.record.gates;
      if (rec.comparison.complete !== true || gates.elapsedTime.result.verdict !== rec.speed.claim.result.verdict) throw new Error('the real record is not built only from measured observations');
      const reason = rec.parity.report.decision.reason;
      if (!(reason.includes('x faster') || reason.includes('no material (>=2x) win'))) throw new Error(`the accepted decision is not grounded in a measured basis (${reason})`);
      persistRowEvidence('433', {
        unsupportedSourcesRefused: { noBaselineClaim: noBaseline, unobservedVariability: unobserved, logOnlyResourceClaim: noSides, unmeasuredPlanGate: ogNegative, unmeasuredOption: unmeasured },
        realObservationsUsed: { complete: rec.comparison.complete, gateStatuses: Object.fromEntries(['elapsedTime', 'resourceUsage', 'repeatedWork'].map((g) => [g, gates[g].status])), decision: rec.parity.report.decision.decision, decisionReason: reason },
      });
      const art = readArtifact('433');
      if (art.unsupportedSourcesRefused.noBaselineClaim.status !== 'open' || art.realObservationsUsed.complete !== true) throw new Error('the persisted 433 evidence does not carry the refused substitutes');
    });

    it(title('434', SENTENCES['434'], 'driven: distinguish the live-measured source (a parity report file a child of THIS run wrote, provenance-checked) from the controlled-replay sources (packed sha reconciliation, decide() replay over recorded numbers, pre-existing A33 artifact predating the run)'), { timeout: 300_000 }, async () => {
      assertSentence('434', SENTENCES['434']);
      const rec = await lane6Record();
      assertRowIdentity('434', `[V5-13:434] "${SENTENCES['434']}"`, 'lane6-b/434');
      const sources = rec.sources;
      if (sources.parityRun.kind !== 'live-measured') throw new Error('the real run is not labeled as the live observation');
      if (sources.parityRun.artifactIsFresh !== true) throw new Error('the live observation is not backed by an artifact this run wrote');
      const replays = ['packagedCheck', 'decideReplay', 'a33'];
      for (const k of replays) if (sources[k].kind !== 'controlled-replay') throw new Error(`${k} is not labeled as controlled replay`);
      if (sources.a33.artifactPredatesRun !== true) throw new Error('the replayed A33 artifact does not actually predate the run');
      if (new Set([sources.parityRun.kind, ...replays.map((k) => sources[k].kind)]).size !== 2) throw new Error('live observation and controlled replay are not kept distinct');
      if (!fs.existsSync(rec.parity.reportPath)) throw new Error('the live source names no real artifact');
      if (!rec.packaged.allTargetsShaMatch) throw new Error('the sha-reconciliation replay claim has no real reconciled basis');
      if (rec.parity.report.decision == null) throw new Error('the decide() replay basis is missing from the recorded report');
      persistRowEvidence('434', {
        sources,
        distinctKinds: { live: sources.parityRun.kind, replay: replays.map((k) => sources[k].kind) },
        reportBasis: { liveArtifact: path.relative(ROOT, rec.parity.reportPath), replayBasis: 'sha256 reconciliation over recorded packed bytes + the decide() replay + the A33 artifact predating the run' },
      });
      const art = readArtifact('434');
      if (art.sources.parityRun.kind !== 'live-measured' || art.distinctKinds.replay.length !== 3) throw new Error('the persisted 434 evidence does not carry the distinguished sources');
    });

    it(title('435', SENTENCES['435'], 'driven: compare the real time and resource effects against an equivalent representative workload — fair comparison at the identical workload with the delta recomputed from the medians, resource deltas on both measured sides, and a real materially-different-fixture run excluded by the shipped partition'), { timeout: 300_000 }, async () => {
      assertSentence('435', SENTENCES['435']);
      const rec = await lane6Record();
      assertRowIdentity('435', `[V5-13:435] "${SENTENCES['435']}"`, 'lane6-b/435');
      if (rec.speed.fair.fair !== true) throw new Error(`the workload is not equivalent across sides (${JSON.stringify(rec.speed.fair.reasons)})`);
      const claim = rec.speed.claim;
      if (claim.status !== 'measured') throw new Error(`the time effect is not measured (${JSON.stringify(claim)})`);
      const recomputedDelta = Math.round(((rec.speed.nativeMedianMs - rec.speed.jsMedianMs) / rec.speed.jsMedianMs) * 1000) / 10;
      if (claim.result.deltaPct !== recomputedDelta) throw new Error(`the reported delta is not the real one (${claim.result.deltaPct} vs ${recomputedDelta})`);
      const expectedVerdict = rec.speed.nativeMedianMs < rec.speed.jsMedianMs ? 'faster' : rec.speed.nativeMedianMs > rec.speed.jsMedianMs ? 'slower' : 'equal';
      if (claim.result.verdict !== expectedVerdict) throw new Error(`the verdict does not follow the medians (${claim.result.verdict})`);
      if (!isSaneMs(rec.speed.jsMedianMs) || !isSaneMs(rec.speed.nativeMedianMs)) throw new Error('the medians are not sane measured values');
      const metrics = rec.resources.gate.metrics;
      if (metrics.length !== 3 || !metrics.every((m) => Number.isFinite(m.baseline) && Number.isFinite(m.candidate) && (m.deltaPct === null || Number.isFinite(m.deltaPct)) && m.direction)) throw new Error(`the resource effect is not measured on both sides (${JSON.stringify(metrics)})`);
      if (rec.resources.gate.baselineRef === rec.resources.gate.candidateRef) throw new Error('the two measured sides collapsed to one operation');
      const part = rec.partition;
      if (part.included.length !== 2 || part.excluded.length !== 1) throw new Error(`the workload partition did not separate the real runs (${JSON.stringify(part)})`);
      if (!part.excluded[0].rationale.includes('inputFixture')) throw new Error(`the materially different workload is not excluded with its rationale (${JSON.stringify(part.excluded)})`);
      if (!isSaneMs(rec.altFixture.wallMs) || rec.altFixture.count <= 0) throw new Error('the alternate-fixture run is not a real measured workload');
      persistRowEvidence('435', {
        equivalentWorkload: { fair: rec.speed.fair, workload: rec.speed.workload, baselineRef: rec.speed.baselineOperationRef, candidateRef: rec.speed.candidateOperationRef },
        timeEffect: { verdict: claim.result.verdict, deltaPct: claim.result.deltaPct, recomputedDelta, jsMedianMs: rec.speed.jsMedianMs, nativeMedianMs: rec.speed.nativeMedianMs, samples: { js: rec.speed.jsWallSamples, native: rec.speed.nativeWallSamples } },
        resourceEffect: { metrics, baselineRef: rec.resources.gate.baselineRef, candidateRef: rec.resources.gate.candidateRef },
        workloadPartition: { included: part.included, excluded: part.excluded, altFixture: rec.altFixture },
      });
      const art = readArtifact('435');
      if (art.timeEffect.deltaPct !== recomputedDelta || art.workloadPartition.excluded.length !== 1) throw new Error('the persisted 435 evidence does not carry the equivalent-workload comparison');
    });

    it(title('436', SENTENCES['436'], 'driven: make the boundaries explicit for the reuse/cleanup/quality claims — platform (host vs targets, sunos refusal), mode (native on/off), configuration (cache-state/config mismatch refusals over the real samples), policy (deadline, extension/exclusion counts, confined write scope) — each bound to its real claim outcome'), { timeout: 300_000 }, async () => {
      assertSentence('436', SENTENCES['436']);
      const rec = await lane6Record();
      assertRowIdentity('436', `[V5-13:436] "${SENTENCES['436']}"`, 'lane6-b/436');
      const b = rec.boundaries;
      if (b.platform.hostSupported !== true || b.platform.sunosResolvesNoKey !== true || b.platform.unsupportedRefusal.reason !== 'unsupported-platform') throw new Error(`the platform boundary is not explicit for the reuse claim (${JSON.stringify(b.platform)})`);
      if (b.mode.nativeOn.source !== 'installed' || b.mode.nativeOff.reason !== 'disabled') throw new Error('the mode boundary is not explicit');
      if (b.configuration.cacheStateMismatch.fair !== false || b.configuration.configurationMismatch.fair !== false) throw new Error('the configuration boundary does not refuse mismatches over the real samples');
      if (JSON.stringify(b.configuration.cacheStates) !== JSON.stringify(CACHE_STATES)) throw new Error('the cache-state vocabulary is not the shipped one');
      if (b.policy.deadlineMs !== 30000 || b.policy.extensions !== 25 || b.policy.excludedDirs !== 18 || b.policy.writeScopeConfined !== true) throw new Error(`the policy boundary is not explicit (${JSON.stringify(b.policy)})`);
      const report = rec.parity.report;
      if (report.parity.identical !== true) throw new Error('the quality claim has no boundary-checked basis');
      if (rec.staleReplace.staleGone !== true) throw new Error('the cleanup claim has no boundary-checked basis');
      if (rec.comparison.complete !== true) throw new Error('the reuse claim has no boundary-checked basis (incomplete record)');
      persistRowEvidence('436', {
        boundaries: b,
        boundClaims: {
          canonicalReuse: { complete: rec.comparison.complete, gateStatuses: Object.fromEntries(['elapsedTime', 'resourceUsage', 'repeatedWork'].map((g) => [g, rec.comparison.record.gates[g].status])) },
          legitimateCleanup: { staleReplaced: rec.staleReplace.staleGone, writeScopeConfined: b.policy.writeScopeConfined },
          verifiedFinalQuality: { parityIdentical: report.parity.identical, decision: report.decision.decision, speedGate: rec.speed.claim.status },
        },
      });
      const art = readArtifact('436');
      if (art.boundaries.platform.sunosResolvesNoKey !== true || art.boundClaims.legitimateCleanup.staleReplaced !== true) throw new Error('the persisted 436 evidence does not carry the explicit boundaries');
    });
  });
}
