// @test-serial
// Batch-43 lane 5, file A of 2 — V5-13 (single workstream, deep pool 3/3): measured native-replacement
// drives over the real speed-compare gates (comparisonRecord/chooseApproach/optimizationGate), the
// real native-parity bench child, real prebuild installs, the real runtime loader and real resource
// children. Rows here: 360 reevaluate on material change · 361 equivalent outputs/speed/one active
// implementation · 364 notable errors + unique behavior · 367 A27 quality + measured effect ·
// 368 expected observation before output · 369 preserved behavior included · 370 project/owner/
// operation limits · 371 caller resolution + artifact version · 372 requirement links + remaining
// dependency · 373 material input/capability variation.
// Numbers come from helpers-lane5.js (real child processes, real scripts, no invented metrics).
//
// Suites register only under a test runner (../nodeTestCompat.mjs).
import { after, describe, it, registering } from '../nodeTestCompat.mjs';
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

const readArtifact = (id) => JSON.parse(fs.readFileSync(evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch43-lane5-V5-13-${id}.json`)), 'utf8'));
const underNativeDir = (p) => String(p).includes('.claude/ukit/native');

if (!registering) {
  // not running under a test runner — register nothing here
} else {
  describe('b43 lane5 A — V5-13 measured native replacement (reevaluation, proof, errors, A27, expectation, preserved behavior, limits, resolution, links, variation)', () => {
    after(() => { teardownLane5Drives(); });

    it(title('360', SENTENCES['360'], 'driven: run the shipped reevaluation gates over real measured runs — optimizationGate on a 3-sample real baseline, a complete 3-gate comparisonRecord, real resource captures under a createGuard watch, and a real material input change (cold->warm) that triggers the reevaluation on the pre-integration candidate'), { timeout: 300_000 }, async () => {
      assertSentence('360', SENTENCES['360']);
      const rec = await lane5Record();
      assertRowIdentity('360', `[V5-13:360] "${SENTENCES['360']}"`, 'lane5-a/360');
      const og = rec.optimization.gate;
      if (og.allowed !== true) throw new Error(`the reevaluation gate is not allowed on the real baseline (${JSON.stringify(og.missing)})`);
      if (!Number.isFinite(rec.speed.jsMedianMs) || rec.speed.jsWallSamples.length < 2) throw new Error('no reproducible real baseline (>=2 samples) backs the gate');
      if (rec.comparison.complete !== true) throw new Error('the equivalent full suite comparison record is not complete (all three gates measured)');
      if (rec.speed.fair.fair !== true) throw new Error(`the compared suite sides are not equivalent (${JSON.stringify(rec.speed.fair.reasons)})`);
      if (rec.resources.gate.status !== 'measured') throw new Error('sound resource use was not measured (resource gate open)');
      const stray = rec.prebuild.guardDiff.filter((c) => !underNativeDir(c));
      if (stray.length > 0) throw new Error(`resource use was not sound: writes escaped the native dir (${JSON.stringify(stray)})`);
      if (rec.capacity.change.changed !== true) throw new Error('the material input change was not detected between the two real captures');
      if (!rec.capacity.change.changes.some((c) => c.what === 'cache-state')) throw new Error(`no recorded cache-state material change (${JSON.stringify(rec.capacity.change.changes)})`);
      if (!/^[0-9a-f]{40}$/.test(rec.commit)) throw new Error('the candidate provenance is not a real commit');
      const file = persistRowEvidence('360', {
        reevaluation: { gate: og, baselineSamples: rec.speed.jsWallSamples, taskEntry: 'scripts/bench/native-parity.mjs' },
        equivalentSuite: { complete: rec.comparison.complete, fair: rec.speed.fair, gates: rec.comparison.record.gates },
        resourceSoundness: { gate: rec.resources.gate, guardDiff: rec.prebuild.guardDiff },
        materialInputChange: rec.capacity.change,
        candidateCommit: rec.commit,
      });
      const art = readArtifact('360');
      if (art.reevaluation.gate.allowed !== true || art.materialInputChange.changed !== true) throw new Error('the persisted 360 evidence does not carry the recorded prerequisites');
      if (!isSaneMs(rec.speed.jsMedianMs)) throw new Error('the reevaluation consumed no real measured time');
    });

    it(title('361', SENTENCES['361'], 'driven: prove equivalent outputs on the real parity run (identical classification), bind the speed verdict to the real measured samples (recomputed verdict + delta), resolve exactly one active implementation per side through the real loader, and refuse the plan-only claim'), { timeout: 300_000 }, async () => {
      assertSentence('361', SENTENCES['361']);
      const rec = await lane5Record();
      assertRowIdentity('361', `[V5-13:361] "${SENTENCES['361']}"`, 'lane5-a/361');
      const report = rec.parity.report;
      if (report.parity.identical !== true) throw new Error(`outputs are not equivalent on the real run (${JSON.stringify(report.parity)})`);
      if (report.js.classification.exactCorrect !== 9 || report.native.classification.exactCorrect !== 9) throw new Error('the equivalent-output proof does not cover the labeled fixture on both sides');
      const claim = rec.speed.claim;
      if (claim.status !== 'measured') throw new Error(`the speed gate is not measured (${JSON.stringify(claim)})`);
      const recomputedVerdict = rec.speed.nativeMedianMs < rec.speed.jsMedianMs ? 'faster' : rec.speed.nativeMedianMs > rec.speed.jsMedianMs ? 'slower' : 'equal';
      if (claim.result.verdict !== recomputedVerdict) throw new Error(`the speed verdict is not bound to the real samples (${claim.result.verdict} vs recomputed ${recomputedVerdict})`);
      const recomputedDelta = Math.round(((rec.speed.nativeMedianMs - rec.speed.jsMedianMs) / rec.speed.jsMedianMs) * 1000) / 10;
      if (claim.result.deltaPct !== recomputedDelta) throw new Error(`the delta is not the real one (${claim.result.deltaPct} vs ${recomputedDelta})`);
      const win = report.js.discoverMs.medianMs / report.native.coldMs.medianMs;
      const expectedDecision = win >= 2 ? 'consider-native' : 'keep-js';
      if (report.decision.decision !== expectedDecision) throw new Error(`the support-level decision does not follow the real measured win (${report.decision.decision} vs win ${win.toFixed(2)}x)`);
      if (rec.loader.resolved.source !== 'installed' || rec.loader.resolved.ok !== true) throw new Error('no single active implementation resolved by the real loader');
      if (rec.loader.disabledResolution.reason !== 'disabled') throw new Error('the JS-only mode did not resolve through the real loader (one active implementation per side)');
      if (claim.result.baselineRef === claim.result.candidateRef) throw new Error('the two measured sides collapsed to one operation');
      if (rec.speed.negativePlanOnlyClaim.status !== 'open') throw new Error('the plan-only claim was not refused');
      const unmeasured = rec.choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
      if (unmeasured.eligible !== false || !unmeasured.why.includes('end-to-end proof missing')) throw new Error(`the plan-only option was not refused (${JSON.stringify(unmeasured.why)})`);
      persistRowEvidence('361', {
        equivalentOutputs: { identical: report.parity.identical, js: report.js.classification, native: report.native.classification },
        realSpeed: { verdict: claim.result.verdict, deltaPct: claim.result.deltaPct, jsMedianMs: rec.speed.jsMedianMs, nativeMedianMs: rec.speed.nativeMedianMs, fixtureWinVsCold: +win.toFixed(2), decision: report.decision.decision, decisionReason: report.decision.reason },
        oneActiveImplementation: { loader: rec.loader.resolved, jsOnlyMode: rec.loader.disabledResolution, ops: rec.loader.nativeOps },
        negativeControl: { planOnlyClaim: rec.speed.negativePlanOnlyClaim, unmeasuredOption: unmeasured },
      });
      const art = readArtifact('361');
      if (art.equivalentOutputs.identical !== true || art.realSpeed.verdict !== recomputedVerdict) throw new Error('the persisted 361 evidence does not carry the recorded proof');
    });

    it(title('364', SENTENCES['364'], 'driven: exercise the real error paths — the native binary error codes for malformed/unknown/missing-root requests, the checksum-mismatch and unsupported-platform install refusals, and the recorded unique JS-vs-native missing-root behavior'), { timeout: 300_000 }, async () => {
      assertSentence('364', SENTENCES['364']);
      const rec = await lane5Record();
      assertRowIdentity('364', `[V5-13:364] "${SENTENCES['364']}"`, 'lane5-a/364');
      const malformed = rec.parity.report.malformedRequest;
      if (malformed.native.badJson !== 'bad-request') throw new Error(`the bad-JSON error was not exercised (${JSON.stringify(malformed.native)})`);
      if (malformed.native.unknownOp !== 'unknown-op') throw new Error(`the unknown-op error was not exercised (${JSON.stringify(malformed.native)})`);
      if (malformed.native.missingRoot !== 'root-unavailable') throw new Error(`the missing-root error was not exercised (${JSON.stringify(malformed.native)})`);
      if (malformed.js.missingRoot !== 'empty-result') throw new Error(`the JS missing-root behavior was not exercised (${JSON.stringify(malformed.js)})`);
      if (rec.refusals.tampered.status !== 'skipped' || rec.refusals.tampered.reason !== 'checksum-mismatch') throw new Error(`the checksum error path was not exercised (${JSON.stringify(rec.refusals.tampered)})`);
      if (rec.refusals.unsupported.reason !== 'unsupported-platform') throw new Error('the unsupported-platform error path was not exercised');
      const caveat = rec.parity.report.caveats.find((c) => c.includes('A missing root is NOT at parity'));
      if (!caveat) throw new Error('the unique missing-root behavior is not recorded in the real report caveats');
      persistRowEvidence('364', {
        errors: { nativeMalformed: malformed.native, jsMissingRoot: malformed.js, installRefusals: rec.refusals },
        uniqueBehavior: { caveat, jsVsNativeMissingRoot: { js: malformed.js.missingRoot, native: malformed.native.missingRoot } },
      });
      const art = readArtifact('364');
      if (art.errors.nativeMalformed.badJson !== 'bad-request' || !art.uniqueBehavior.caveat) throw new Error('the persisted 364 evidence does not carry the exercised errors');
    });

    it(title('367', SENTENCES['367'], 'driven: persist the A27 record from the real run — equivalent quality (identical classification on both sides) plus the real measured effect (elapsed delta and resource deltas from the shipped gates)'), { timeout: 300_000 }, async () => {
      assertSentence('367', SENTENCES['367']);
      const rec = await lane5Record();
      assertRowIdentity('367', `[V5-13:367] "${SENTENCES['367']}"`, 'lane5-a/367');
      const report = rec.parity.report;
      if (report.parity.identical !== true) throw new Error('the A27 record has no equivalent-quality proof');
      if (report.js.classification.exactCorrect !== 9 || report.native.classification.exactCorrect !== 9) throw new Error('A27 quality is not equivalent on the labeled fixture');
      const effect = {
        elapsed: { verdict: rec.speed.claim.result.verdict, deltaPct: rec.speed.claim.result.deltaPct, jsMedianMs: rec.speed.jsMedianMs, nativeMedianMs: rec.speed.nativeMedianMs },
        resources: rec.resources.gate.metrics.map((m) => ({ metric: m.metric, deltaPct: m.deltaPct, direction: m.direction })),
      };
      if (!Number.isFinite(effect.elapsed.deltaPct)) throw new Error('A27 carries no real measured elapsed effect');
      if (effect.resources.length !== 3) throw new Error('A27 carries no real measured resource effect (3 metrics expected)');
      persistRowEvidence('367', {
        a27: {
          quality: { identical: report.parity.identical, jsExactCorrect: report.js.classification.exactCorrect, nativeExactCorrect: report.native.classification.exactCorrect },
          measuredEffect: effect,
          refs: { report: path.relative(ROOT, rec.parity.reportPath), baselineRef: rec.speed.baselineOperationRef, candidateRef: rec.speed.candidateOperationRef },
        },
      });
      const art = readArtifact('367');
      if (art.a27.quality.identical !== true || !Number.isFinite(art.a27.measuredEffect.elapsed.deltaPct)) throw new Error('the persisted A27 record does not carry quality + measured effect');
    });

    it(title('368', SENTENCES['368'], 'driven: write the expected observation to disk BEFORE spawning the bench child (mtime-ordered proof), then inspect the real output and require the observed run to match every pre-registered expectation'), { timeout: 300_000 }, async () => {
      assertSentence('368', SENTENCES['368']);
      const rec = await lane5Record();
      assertRowIdentity('368', `[V5-13:368] "${SENTENCES['368']}"`, 'lane5-a/368');
      if (rec.parity.expectedWrittenBeforeOutputMs !== true) throw new Error('the expected observation was not recorded before inspecting the output (mtime order)');
      if (!fs.existsSync(path.join(rec.expectation.file, 'expected.json'))) throw new Error('the pre-registered expectation file is gone');
      const matches = rec.observedVsExpected.matches;
      const failed = Object.entries(matches).filter(([, v]) => !v).map(([k]) => k);
      if (failed.length > 0) throw new Error(`the observed run broke the pre-registered expectation (${failed.join(', ')})`);
      if (rec.observedVsExpected.expectationWrittenBeforeOutput !== true) throw new Error('the record does not name the record-before-inspect order');
      persistRowEvidence('368', {
        expectedObservation: rec.expectation.expected,
        observed: { ...rec.observedVsExpected, matches: undefined },
        order: { expectationWrittenBeforeOutput: rec.parity.expectedWrittenBeforeOutputMs, expectedFile: path.relative(ROOT, rec.expectation.file), reportFile: path.relative(ROOT, rec.parity.reportPath) },
      });
      const art = readArtifact('368');
      if (art.order.expectationWrittenBeforeOutput !== true) throw new Error('the persisted 368 evidence does not carry the record-before-inspect order');
    });

    it(title('369', SENTENCES['369'], 'driven: include the preserved JS runtime behavior in the verification — the measured JS side on the labeled fixture, the real loader disabled-mode fallback, and real fresh JS discovery children that keep returning the full labeled set'), { timeout: 300_000 }, async () => {
      assertSentence('369', SENTENCES['369']);
      const rec = await lane5Record();
      assertRowIdentity('369', `[V5-13:369] "${SENTENCES['369']}"`, 'lane5-a/369');
      const report = rec.parity.report;
      if (report.js.status !== 'measured') throw new Error(`the preserved JS side is not included in the verification (${report.js.status})`);
      if (report.js.classification.exactCorrect !== 9 || report.js.classification.missing !== 0 || report.js.classification.stale !== 0) throw new Error('the preserved JS behavior does not match its labeled baseline');
      if (report.js.childReportedCount !== 9) throw new Error('the fresh JS child did not preserve the full discovery set');
      if (rec.loader.disabledResolution.reason !== 'disabled') throw new Error('the loader fallback (native off -> JS) was not verified through the real loader');
      if (!rec.speed.jsWallSamples.every((x) => Number.isFinite(x) && x > 0)) throw new Error(`the preserved runtime produced no real measured runs (${JSON.stringify(rec.speed.jsWallSamples)})`);
      if (report.native.status !== 'measured') throw new Error('the candidate side is missing from the same verification');
      persistRowEvidence('369', {
        preservedBehavior: {
          jsStatus: report.js.status, jsClassification: report.js.classification, jsChildCount: report.js.childReportedCount,
          loaderFallback: rec.loader.disabledResolution, jsWallSamples: rec.speed.jsWallSamples,
        },
        verificationIncludes: { jsSide: report.js.status, nativeSide: report.native.status, parity: report.parity.identical },
      });
      const art = readArtifact('369');
      if (art.preservedBehavior.jsStatus !== 'measured' || art.verificationIncludes.nativeSide !== 'measured') throw new Error('the persisted 369 evidence does not carry the included verification');
    });

    it(title('370', SENTENCES['370'], 'driven: verify the real limits — the native request contract (deadlineMs + extension/exclusion policy), the install write scope under a whole-project createGuard watch, and the shipped 9-op capability surface, each operation answering a real request through the installed artifact, with its unknown-op refusal'), { timeout: 300_000 }, async () => {
      assertSentence('370', SENTENCES['370']);
      const rec = await lane5Record();
      assertRowIdentity('370', `[V5-13:370] "${SENTENCES['370']}"`, 'lane5-a/370');
      const nat = rec.resources.native;
      if (nat.deadlineMs !== 30000) throw new Error(`the operation deadline limit is not the real contract (${nat.deadlineMs})`);
      if (nat.extensions !== 25 || nat.excludedDirs !== 18) throw new Error(`the project policy limits are not the real contract (ext ${nat.extensions}, excl ${nat.excludedDirs})`);
      if (nat.respOk !== true) throw new Error('the contract-bounded operation did not complete');
      const stray = rec.prebuild.guardDiff.filter((c) => !underNativeDir(c));
      if (rec.prebuild.guardDiff.length !== 2 || stray.length > 0) throw new Error(`the owner write scope escaped .claude/ukit/native (${JSON.stringify(rec.prebuild.guardDiff)})`);
      if (rec.prebuild.guardRoots[0] !== '.') throw new Error('the guard did not watch the whole project root');
      if (JSON.stringify(rec.loader.nativeOps) !== JSON.stringify(['discover', 'hash', 'grep', 'strip', 'impact', 'schedule', 'select', 'judge', 'execute', 'mentions', 'closure', 'codemode'])) throw new Error(`the operation surface differs from the shipped contract (${JSON.stringify(rec.loader.nativeOps)})`);
      if (JSON.stringify(rec.loader.capabilities) !== JSON.stringify(rec.loader.nativeOps)) throw new Error(`the installed artifact does not offer exactly the contract (${JSON.stringify(rec.loader.capabilities)})`);
      const wantedAnswers = { discover: ['a.js'], hash: true, grep: [1], strip: 'const keep = 1; \n', schedule: [['a.js']], select: ['required', 'unaffected'], judge: ['FAIL', ['a']], mentions: [[1, 1]], closure: [[0, 1, 2]], impact: ['cold-state'], execute: [null, [], '42'] };
      if (JSON.stringify(rec.loader.opAnswers) !== JSON.stringify(wantedAnswers)) throw new Error(`an operation did not give its real answer (${JSON.stringify(rec.loader.opAnswers)})`);
      if (rec.loader.unknownOp !== 'unknown-op') throw new Error(`the loader accepted an operation outside the contract (${rec.loader.unknownOp})`);
      if (rec.parity.report.malformedRequest.native.unknownOp !== 'unknown-op') throw new Error('the unknown-op limit is not enforced by the real binary');
      persistRowEvidence('370', {
        limits: {
          project: { deadlineMs: nat.deadlineMs, extensions: nat.extensions, excludedDirs: nat.excludedDirs, fixture: rec.speed.workload.testScope },
          owner: { guardRoots: rec.prebuild.guardRoots, guardDiff: rec.prebuild.guardDiff, strayWrites: stray },
          operation: { ops: rec.loader.nativeOps, answers: rec.loader.opAnswers, unknownOpRefusal: rec.parity.report.malformedRequest.native.unknownOp },
        },
      });
      const art = readArtifact('370');
      if (art.limits.owner.strayWrites.length !== 0 || art.limits.operation.ops.length !== 11 || Object.keys(art.limits.operation.answers).length !== 11) throw new Error('the persisted 370 evidence does not carry the verified limits');
    });

    it(title('371', SENTENCES['371'], 'driven: resolve the installed artifact through the real runtime loader in the installed-consumer layout (bin path, source=installed) and bind the artifact version to the installed manifest and the shipped package version'), { timeout: 300_000 }, async () => {
      assertSentence('371', SENTENCES['371']);
      const rec = await lane5Record();
      assertRowIdentity('371', `[V5-13:371] "${SENTENCES['371']}"`, 'lane5-a/371');
      const resolved = rec.loader.resolved;
      if (resolved.ok !== true || resolved.source !== 'installed') throw new Error(`the real loader did not resolve the installed artifact (${JSON.stringify(resolved)})`);
      if (!fs.existsSync(resolved.bin)) throw new Error(`the resolved artifact does not exist (${resolved.bin})`);
      if (!resolved.bin.startsWith(rec.trackerRoot)) throw new Error('the resolution is not the installed-consumer layout (expected under the temp consumer project)');
      if (rec.loader.versionFromManifest !== rec.prebuild.installedManifest.version) throw new Error('the loader-resolved artifact version does not match the installed manifest');
      const manifest = rec.prebuild.installedManifest;
      if (manifest.protocol !== 1 || manifest.platform !== rec.host.platformKey) throw new Error(`the installed artifact is not bound to this host/protocol (${JSON.stringify({ protocol: manifest.protocol, platform: manifest.platform })})`);
      if (rec.prebuild.installedShaMatchesManifest !== true) throw new Error('the resolved artifact does not verify against its manifest checksum');
      if (rec.prebuild.manifestVersionMatchesPackage !== true) throw new Error(`the artifact version is not the package version (${manifest.version} vs ${rec.prebuild.pkgVersion})`);
      persistRowEvidence('371', {
        callerResolution: { ok: resolved.ok, source: resolved.source, bin: path.relative(ROOT, resolved.bin).replace(/^[./]*/, '<tmp>/'), version: rec.loader.versionFromManifest },
        artifactVersion: { manifestVersion: manifest.version, pkgVersion: rec.prebuild.pkgVersion, protocol: manifest.protocol, platform: manifest.platform, shaVerified: rec.prebuild.installedShaMatchesManifest },
      });
      const art = readArtifact('371');
      if (art.callerResolution.source !== 'installed' || art.artifactVersion.shaVerified !== true) throw new Error('the persisted 371 evidence does not carry the resolution + version');
    });

    it(title('372', SENTENCES['372'], 'driven: link each proven claim to the exact requirement id with its real ref (report/classification file + operation refs) and retain the genuine remaining dependency backed by the real recorded caveat and the manifest checksum dependency'), { timeout: 300_000 }, async () => {
      assertSentence('372', SENTENCES['372']);
      const rec = await lane5Record();
      assertRowIdentity('372', `[V5-13:372] "${SENTENCES['372']}"`, 'lane5-a/372');
      const links = rec.claimLinks;
      for (const key of ['equivalentOutputs', 'realSpeedGain', 'oneActiveImplementation']) {
        if (links[key].requirement !== 'V5-13:361') throw new Error(`${key} is not linked to the exact requirement (${links[key].requirement})`);
        if (!links[key].basis || !links[key].ref) throw new Error(`${key} carries no real basis/ref`);
      }
      if (!fs.existsSync(rec.parity.reportPath)) throw new Error('the claim ref points at no real recorded report');
      if (!fs.existsSync(rec.prebuild.repoBinPath)) throw new Error('the implementation ref points at no real artifact');
      if (rec.speed.claim.status !== 'measured') throw new Error('the linked speed claim is not measured');
      const dep = links.remainingDependency;
      if (!dep.realBasis || !dep.realBasis.includes('timings are dominated by process startup')) throw new Error(`no genuine remaining dependency retained from the real caveats (${JSON.stringify(dep.realBasis)})`);
      if (!dep.second.includes('manifest.json sha256')) throw new Error('the second genuine dependency (manifest checksum) is not retained');
      persistRowEvidence('372', {
        claimLinks: links,
        verifiedBases: { parityIdentical: rec.parity.report.parity.identical, speedStatus: rec.speed.claim.status, loaderSource: rec.loader.resolved.source },
      });
      const art = readArtifact('372');
      if (art.claimLinks.equivalentOutputs.requirement !== 'V5-13:361' || !art.claimLinks.remainingDependency.realBasis) throw new Error('the persisted 372 evidence does not carry the links + dependency');
    });

    it(title('373', SENTENCES['373'], 'driven: check the measured candidate and superseded runtime on real contract-covered variations — an absent-root input (distinct native error vs JS empty list), malformed/truncated file inputs on the labeled fixture, and the deadline capability bound'), { timeout: 300_000 }, async () => {
      assertSentence('373', SENTENCES['373']);
      const rec = await lane5Record();
      assertRowIdentity('373', `[V5-13:373] "${SENTENCES['373']}"`, 'lane5-a/373');
      const report = rec.parity.report;
      const malformed = report.malformedRequest;
      if (malformed.native.missingRoot !== 'root-unavailable' || malformed.js.missingRoot !== 'empty-result') throw new Error(`the absent-root variation was not checked on both sides (${JSON.stringify(malformed)})`);
      const mf = report.malformedFiles;
      if (!Array.isArray(mf.labeled) || mf.labeled.length < 4) throw new Error(`the malformed-input variation is not covered by the fixture labels (${JSON.stringify(mf.labeled)})`);
      if (!mf.labeled.every((r) => mf.jsHandledExactly.includes(r))) throw new Error(`the JS side does not handle exactly the labeled malformed inputs (${JSON.stringify(mf.jsHandledExactly)})`);
      if (report.native.status === 'measured' && !mf.labeled.every((r) => mf.nativeHandledExactly.includes(r))) throw new Error(`the native side does not handle exactly the labeled malformed inputs (${JSON.stringify(mf.nativeHandledExactly)})`);
      if (rec.resources.native.deadlineMs !== 30000 || rec.resources.native.respOk !== true) throw new Error('the deadline capability bound was not checked on a real bounded run');
      if (report.parity.identical !== true) throw new Error('the variation check lost the equivalent-output baseline');
      persistRowEvidence('373', {
        variations: {
          absentRoot: { native: malformed.native.missingRoot, js: malformed.js.missingRoot },
          malformedInputs: { labeled: mf.labeled, jsHandledExactly: mf.jsHandledExactly, nativeHandledExactly: mf.nativeHandledExactly },
          capabilityBound: { deadlineMs: rec.resources.native.deadlineMs, completed: rec.resources.native.respOk },
        },
        baseline: { parityIdentical: report.parity.identical, classifications: { js: report.js.classification, native: report.native.classification } },
      });
      const art = readArtifact('373');
      if (art.variations.absentRoot.native !== 'root-unavailable' || art.variations.malformedInputs.labeled.length < 4) throw new Error('the persisted 373 evidence does not carry the checked variations');
    });
  });
}
