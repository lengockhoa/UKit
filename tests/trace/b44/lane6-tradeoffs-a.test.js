// Batch-44 lane 6, file A of 2 — V5-13 (single workstream, deep pool 2/2): measured-comparison drives
// over the real speed-compare gates (comparisonRecord/chooseApproach/optimizationGate), the real
// native-parity bench child, real prebuild installs, the real runtime loader and real resource
// children. Rows here: 413 coverage boundaries · 414 expected observation before output ·
// 415 preserved behavior included · 416 project/owner/operation limits · 417 caller resolution +
// artifact version · 418 requirement links + remaining dependency · 419 scoped cleanup + equivalent
// end-to-end work under variation · 420 inapplicable cases · 421 final Lean acceptance proof ·
// 424 A27 when a native owner was selected.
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
  lane6Record,
  persistRowEvidence,
  teardownLane6Drives,
  title,
} from './helpers-lane6.js';
import { evidenceOut } from '../evidenceOut.mjs';

const readArtifact = (id) => JSON.parse(fs.readFileSync(evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch44-lane6-V5-13-${id}.json`)), 'utf8'));
const underNativeDir = (p) => String(p).includes('.claude/ukit/native');

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b44 lane6 A — V5-13 measured comparisons (boundaries, expectation, preserved behavior, limits, resolution, links, variation, inapplicable, Lean acceptance, A27)', () => {
    after(() => { teardownLane6Drives(); });

    it(title('413', SENTENCES['413'], 'driven: probe the real coverage boundaries on the measured run — platform (host key vs shipped targets, sunos refusal), mode (native on/off loader resolutions), configuration (cache-state and config mismatches the shipped fairComparison refuses), policy (deadline, extension/exclusion counts, confined write scope) — with the coverage itself intact on both sides'), { timeout: 300_000 }, async () => {
      assertSentence('413', SENTENCES['413']);
      const rec = await lane6Record();
      assertRowIdentity('413', `[V5-13:413] "${SENTENCES['413']}"`, 'lane6-a/413');
      const b = rec.boundaries;
      if (b.platform.hostSupported !== true || !b.platform.supportedTargets.includes(b.platform.hostKey)) throw new Error(`the platform boundary is not explicit (${JSON.stringify(b.platform)})`);
      if (b.platform.installedPlatform !== rec.host.platformKey || b.platform.protocol !== 1) throw new Error('the installed artifact is not bound to the real platform/protocol');
      if (b.platform.unsupportedRefusal.reason !== 'unsupported-platform' || b.platform.sunosResolvesNoKey !== true) throw new Error('the out-of-scope platform boundary was not probed on the real installer');
      if (b.mode.nativeOn.source !== 'installed' || b.mode.nativeOff.reason !== 'disabled' || b.mode.nativeOps.length !== 5) throw new Error(`the mode boundary is not explicit (${JSON.stringify(b.mode)})`);
      if (JSON.stringify(b.configuration.cacheStates) !== JSON.stringify(['cold', 'warm'])) throw new Error(`the cache-state vocabulary is not the shipped one (${JSON.stringify(b.configuration.cacheStates)})`);
      if (b.configuration.cacheStateMismatch.fair !== false || !b.configuration.cacheStateMismatch.reasons.some((r) => r.includes('cache state'))) throw new Error(`the configuration boundary does not refuse a cache-state mix (${JSON.stringify(b.configuration.cacheStateMismatch.reasons)})`);
      if (b.configuration.configurationMismatch.fair !== false || !b.configuration.configurationMismatch.reasons.includes('configuration differs')) throw new Error('the configuration boundary does not refuse a differing config');
      if (b.policy.deadlineMs !== 30000 || b.policy.extensions !== 25 || b.policy.excludedDirs !== 18) throw new Error(`the policy boundary is not explicit (${JSON.stringify({ deadlineMs: b.policy.deadlineMs, ext: b.policy.extensions, excl: b.policy.excludedDirs })})`);
      if (b.policy.writeScopeConfined !== true || b.policy.strayWrites.length > 0) throw new Error(`the write-scope policy was not verified (${JSON.stringify(b.policy.strayWrites)})`);
      const report = rec.parity.report;
      if (rec.speed.claim.status !== 'measured') throw Error('the shorter-time claim is not measured');
      if (report.parity.identical !== true || report.js.classification.exactCorrect !== 9 || report.native.classification.exactCorrect !== 9) throw new Error('coverage was weakened by the faster side');
      persistRowEvidence('413', {
        boundaries: b,
        coverageNotWeakened: { parityIdentical: report.parity.identical, jsExactCorrect: report.js.classification.exactCorrect, nativeExactCorrect: report.native.classification.exactCorrect, speedClaimStatus: rec.speed.claim.status, fixtureWinVsCold: +(report.js.discoverMs.medianMs / report.native.coldMs.medianMs).toFixed(2) },
      });
      const art = readArtifact('413');
      if (art.boundaries.platform.hostSupported !== true || art.boundaries.policy.writeScopeConfined !== true) throw new Error('the persisted 413 evidence does not carry the explicit boundaries');
      if (art.coverageNotWeakened.parityIdentical !== true) throw new Error('the persisted 413 evidence does not carry the intact coverage');
    });

    it(title('414', SENTENCES['414'], 'driven: write the expected observation to disk BEFORE spawning the bench child (mtime-ordered proof), then inspect the real output and require the observed run to match every pre-registered expectation field'), { timeout: 300_000 }, async () => {
      assertSentence('414', SENTENCES['414']);
      const rec = await lane6Record();
      assertRowIdentity('414', `[V5-13:414] "${SENTENCES['414']}"`, 'lane6-a/414');
      if (rec.parity.expectedWrittenBeforeOutputMs !== true) throw new Error('the expected observation was not recorded before inspecting the output (mtime order)');
      if (!fs.existsSync(path.join(rec.expectation.file, 'expected.json'))) throw new Error('the pre-registered expectation file is gone');
      const matches = rec.observedVsExpected.matches;
      const failed = Object.entries(matches).filter(([, v]) => !v).map(([k]) => k);
      if (failed.length > 0) throw new Error(`the observed run broke the pre-registered expectation (${failed.join(', ')})`);
      if (rec.observedVsExpected.expectationWrittenBeforeOutput !== true) throw new Error('the record does not name the record-before-inspect order');
      persistRowEvidence('414', {
        expectedObservation: rec.expectation.expected,
        observed: { ...rec.observedVsExpected, matches: undefined },
        order: { expectationWrittenBeforeOutput: rec.parity.expectedWrittenBeforeOutputMs, expectedFile: '<tmp>/expectations/expected.json', reportFile: path.relative(ROOT, rec.parity.reportPath) },
      });
      const art = readArtifact('414');
      if (art.order.expectationWrittenBeforeOutput !== true || art.observed.parityIdentical !== true) throw new Error('the persisted 414 evidence does not carry the record-before-inspect order');
    });

    it(title('415', SENTENCES['415'], 'driven: include the preserved JS runtime behavior in the verification — the measured JS side on the labeled fixture, the real loader disabled-mode fallback, and real fresh JS discovery children that keep returning the full labeled set'), { timeout: 300_000 }, async () => {
      assertSentence('415', SENTENCES['415']);
      const rec = await lane6Record();
      assertRowIdentity('415', `[V5-13:415] "${SENTENCES['415']}"`, 'lane6-a/415');
      const report = rec.parity.report;
      if (report.js.status !== 'measured') throw new Error(`the preserved JS side is not included in the verification (${report.js.status})`);
      if (report.js.classification.exactCorrect !== 9 || report.js.classification.missing !== 0 || report.js.classification.stale !== 0) throw new Error('the preserved JS behavior does not match its labeled baseline');
      if (report.js.childReportedCount !== 9) throw new Error('the fresh JS child did not preserve the full discovery set');
      if (rec.loader.disabledResolution.reason !== 'disabled') throw new Error('the loader fallback (native off -> JS) was not verified through the real loader');
      if (!rec.speed.jsWallSamples.every((x) => Number.isFinite(x) && x > 0)) throw new Error(`the preserved runtime produced no real measured runs (${JSON.stringify(rec.speed.jsWallSamples)})`);
      if (report.native.status !== 'measured') throw new Error('the candidate side is missing from the same verification');
      persistRowEvidence('415', {
        preservedBehavior: {
          jsStatus: report.js.status, jsClassification: report.js.classification, jsChildCount: report.js.childReportedCount,
          loaderFallback: rec.loader.disabledResolution, jsWallSamples: rec.speed.jsWallSamples,
        },
        verificationIncludes: { jsSide: report.js.status, nativeSide: report.native.status, parity: report.parity.identical },
      });
      const art = readArtifact('415');
      if (art.preservedBehavior.jsStatus !== 'measured' || art.verificationIncludes.nativeSide !== 'measured') throw new Error('the persisted 415 evidence does not carry the included verification');
    });

    it(title('416', SENTENCES['416'], 'driven: verify the real limits the chosen implementation respects — the native request contract (deadlineMs + extension/exclusion policy), the install write scope under a whole-project guard watch, and the shipped 5-op capability surface with its unknown-op refusal'), { timeout: 300_000 }, async () => {
      assertSentence('416', SENTENCES['416']);
      const rec = await lane6Record();
      assertRowIdentity('416', `[V5-13:416] "${SENTENCES['416']}"`, 'lane6-a/416');
      const nat = rec.resources.native;
      if (nat.deadlineMs !== 30000) throw new Error(`the operation deadline limit is not the real contract (${nat.deadlineMs})`);
      if (nat.extensions !== 25 || nat.excludedDirs !== 18) throw new Error(`the project policy limits are not the real contract (ext ${nat.extensions}, excl ${nat.excludedDirs})`);
      if (nat.respOk !== true) throw new Error('the contract-bounded operation did not complete');
      const stray = rec.prebuild.guardDiff.filter((c) => !underNativeDir(c));
      if (rec.prebuild.guardDiff.length !== rec.prebuild.installFilesCount || stray.length > 0) throw new Error(`the owner write scope escaped .claude/ukit/native (${JSON.stringify(rec.prebuild.guardDiff)})`);
      if (rec.prebuild.guardRoots[0] !== '.') throw new Error('the guard did not watch the whole project root');
      if (JSON.stringify(rec.loader.nativeOps) !== JSON.stringify(['discover', 'hash', 'grep', 'strip', 'impact'])) throw new Error(`the operation surface differs from the shipped contract (${JSON.stringify(rec.loader.nativeOps)})`);
      if (rec.parity.report.malformedRequest.native.unknownOp !== 'unknown-op') throw new Error('the unknown-op limit is not enforced by the real binary');
      persistRowEvidence('416', {
        limits: {
          project: { deadlineMs: nat.deadlineMs, extensions: nat.extensions, excludedDirs: nat.excludedDirs, fixture: rec.speed.workload.testScope },
          owner: { guardRoots: rec.prebuild.guardRoots, guardDiff: rec.prebuild.guardDiff, strayWrites: stray },
          operation: { ops: rec.loader.nativeOps, unknownOpRefusal: rec.parity.report.malformedRequest.native.unknownOp },
        },
      });
      const art = readArtifact('416');
      if (art.limits.owner.strayWrites.length !== 0 || art.limits.operation.ops.length !== 5) throw new Error('the persisted 416 evidence does not carry the verified limits');
    });

    it(title('417', SENTENCES['417'], 'driven: resolve the installed artifact through the real runtime loader in the installed-consumer layout (bin path, source=installed) and bind the artifact version to the installed manifest and the shipped package version before any installed-consumer claim'), { timeout: 300_000 }, async () => {
      assertSentence('417', SENTENCES['417']);
      const rec = await lane6Record();
      assertRowIdentity('417', `[V5-13:417] "${SENTENCES['417']}"`, 'lane6-a/417');
      const resolved = rec.loader.resolved;
      if (resolved.ok !== true || resolved.source !== 'installed') throw new Error(`the real loader did not resolve the installed artifact (${JSON.stringify(resolved)})`);
      if (!fs.existsSync(resolved.bin)) throw new Error(`the resolved artifact does not exist (${resolved.bin})`);
      if (!resolved.bin.startsWith(rec.trackerRoot)) throw new Error('the resolution is not the installed-consumer layout (expected under the temp consumer project)');
      if (rec.loader.versionFromManifest !== rec.prebuild.installedManifest.version) throw new Error('the loader-resolved artifact version does not match the installed manifest');
      const manifest = rec.prebuild.installedManifest;
      if (manifest.protocol !== 1 || manifest.platform !== rec.host.platformKey) throw new Error(`the installed artifact is not bound to this host/protocol (${JSON.stringify({ protocol: manifest.protocol, platform: manifest.platform })})`);
      if (rec.prebuild.installedShaMatchesManifest !== true) throw new Error('the resolved artifact does not verify against its manifest checksum');
      if (rec.prebuild.manifestVersionMatchesPackage !== true) throw new Error(`the artifact version is not the package version (${manifest.version} vs ${rec.prebuild.pkgVersion})`);
      persistRowEvidence('417', {
        callerResolution: { ok: resolved.ok, source: resolved.source, bin: '<tmp-consumer>/.claude/ukit/native/' + path.basename(resolved.bin), version: rec.loader.versionFromManifest },
        artifactVersion: { manifestVersion: manifest.version, pkgVersion: rec.prebuild.pkgVersion, protocol: manifest.protocol, platform: manifest.platform, shaVerified: rec.prebuild.installedShaMatchesManifest },
      });
      const art = readArtifact('417');
      if (art.callerResolution.source !== 'installed' || art.artifactVersion.shaVerified !== true) throw new Error('the persisted 417 evidence does not carry the resolution + version');
    });

    it(title('418', SENTENCES['418'], 'driven: link the measured shorter-time/coverage claim to the exact requirement ids with real refs (report file + operation refs) and retain the genuine remaining dependency backed by the real recorded startup caveat and the manifest checksum dependency'), { timeout: 300_000 }, async () => {
      assertSentence('418', SENTENCES['418']);
      const rec = await lane6Record();
      assertRowIdentity('418', `[V5-13:418] "${SENTENCES['418']}"`, 'lane6-a/418');
      const links = rec.claimLinks;
      for (const key of ['shorterVerifiedTime', 'noWeakenedCoverage', 'installedConsumerEvidence']) {
        if (!/^V5-13:\d+$/.test(links[key].requirement)) throw new Error(`${key} is not linked to an exact V5-13 requirement (${links[key].requirement})`);
        if (!links[key].basis || !links[key].ref) throw new Error(`${key} carries no real basis/ref`);
      }
      if (!fs.existsSync(rec.parity.reportPath)) throw new Error('the claim ref points at no real recorded report');
      if (!fs.existsSync(rec.prebuild.repoBinPath)) throw new Error('the implementation ref points at no real artifact');
      if (rec.speed.claim.status !== 'measured') throw new Error('the linked speed claim is not measured');
      const dep = links.remainingDependency;
      if (!dep.realBasis || !dep.realBasis.includes('timings are dominated by process startup')) throw new Error(`no genuine remaining dependency retained from the real caveats (${JSON.stringify(dep.realBasis)})`);
      if (!dep.second.includes('manifest.json sha256')) throw new Error('the second genuine dependency (manifest checksum) is not retained');
      persistRowEvidence('418', {
        claimLinks: links,
        verifiedBases: { parityIdentical: rec.parity.report.parity.identical, speedStatus: rec.speed.claim.status, loaderSource: rec.loader.resolved.source },
      });
      const art = readArtifact('418');
      if (art.claimLinks.shorterVerifiedTime.requirement !== 'V5-13:413' || !art.claimLinks.remainingDependency.realBasis) throw new Error('the persisted 418 evidence does not carry the links + dependency');
    });

    it(title('419', SENTENCES['419'], 'driven: check scoped cleanup (stale installed binary replaced, write scope confined) and equivalent end-to-end work (fair comparison, repeated-work counts equal on both sides) for real contract-covered variations — absent root, malformed inputs, deadline bound'), { timeout: 300_000 }, async () => {
      assertSentence('419', SENTENCES['419']);
      const rec = await lane6Record();
      assertRowIdentity('419', `[V5-13:419] "${SENTENCES['419']}"`, 'lane6-a/419');
      const stale = rec.staleReplace;
      if (stale.staleGone !== true || stale.shaAfter !== stale.manifestAfterSha || stale.staleShaBefore === stale.shaAfter) throw new Error(`scoped cleanup did not replace the stale binary (${JSON.stringify(stale)})`);
      const stray = rec.boundaries.policy.strayWrites;
      if (stray.length > 0) throw new Error(`cleanup was not scoped (${JSON.stringify(stray)})`);
      if (rec.speed.fair.fair !== true) throw new Error(`the end-to-end work is not compared at an equivalent workload (${JSON.stringify(rec.speed.fair.reasons)})`);
      const repeated = rec.comparison.repeated;
      if (repeated.status !== 'measured') throw new Error(`the repeated-work gate is not measured (${JSON.stringify(repeated)})`);
      if (!repeated.rows.every((r) => r.delta === 0) || repeated.totals.baseline !== repeated.totals.candidate) throw new Error(`the equivalent work is not the same on both sides (${JSON.stringify(repeated)})`);
      const malformed = rec.parity.report.malformedRequest;
      if (malformed.native.missingRoot !== 'root-unavailable' || malformed.js.missingRoot !== 'empty-result') throw new Error(`the absent-root variation was not checked on both sides (${JSON.stringify(malformed)})`);
      const mf = rec.parity.report.malformedFiles;
      if (!Array.isArray(mf.labeled) || mf.labeled.length < 4) throw new Error(`the malformed-input variation is not covered by the fixture labels (${JSON.stringify(mf.labeled)})`);
      if (!mf.labeled.every((r) => mf.jsHandledExactly.includes(r))) throw new Error(`the JS side does not handle exactly the labeled malformed inputs (${JSON.stringify(mf.jsHandledExactly)})`);
      if (!mf.labeled.every((r) => mf.nativeHandledExactly.includes(r))) throw new Error(`the native side does not handle exactly the labeled malformed inputs (${JSON.stringify(mf.nativeHandledExactly)})`);
      if (rec.resources.native.deadlineMs !== 30000 || rec.resources.native.respOk !== true) throw new Error('the deadline capability bound was not checked on a real bounded run');
      if (rec.parity.report.parity.identical !== true) throw new Error('the variation check lost the equivalent-output baseline');
      persistRowEvidence('419', {
        scopedCleanup: { staleReplaced: stale, strayWrites: stray, guardDiff: rec.prebuild.guardDiff },
        equivalentWork: { fair: rec.speed.fair, repeatedWork: { rows: repeated.rows, totals: repeated.totals, verdict: repeated.verdict } },
        variations: {
          absentRoot: { native: malformed.native.missingRoot, js: malformed.js.missingRoot },
          malformedInputs: { labeled: mf.labeled, jsHandledExactly: mf.jsHandledExactly, nativeHandledExactly: mf.nativeHandledExactly },
          capabilityBound: { deadlineMs: rec.resources.native.deadlineMs, completed: rec.resources.native.respOk },
        },
      });
      const art = readArtifact('419');
      if (art.scopedCleanup.staleReplaced.staleGone !== true || art.equivalentWork.repeatedWork.rows[0].delta !== 0) throw new Error('the persisted 419 evidence does not carry the cleanup + equivalent work');
    });

    it(title('420', SENTENCES['420'], 'driven: record the genuinely inapplicable cases from the real run — index/query ops absent from the binary contract with their N/A scope caveat — plus the unsupported-platform refusal with its actual host scope condition'), { timeout: 300_000 }, async () => {
      assertSentence('420', SENTENCES['420']);
      const rec = await lane6Record();
      assertRowIdentity('420', `[V5-13:420] "${SENTENCES['420']}"`, 'lane6-a/420');
      const native = rec.parity.report.native;
      if (native.coldIndexMs !== 'N/A (no index op)' || native.queryLatencyMs !== 'N/A (no query op)') throw new Error(`the inapplicable ops are not recorded with their N/A scope (${native.coldIndexMs}/${native.queryLatencyMs})`);
      const caveat = rec.parity.report.caveats.find((c) => c.includes('Native binary exposes discover/hash/grep/strip/impact only'));
      if (!caveat) throw new Error('the scope condition of the inapplicable case is not recorded in the real caveats');
      if (rec.refusals.unsupported.status !== 'skipped' || rec.refusals.unsupported.reason !== 'unsupported-platform') throw new Error(`the genuinely inapplicable platform was not recorded (${JSON.stringify(rec.refusals.unsupported)})`);
      if (rec.refusals.unsupportedKeyForSunos !== null) throw new Error('an unsupported host must resolve no prebuild key');
      const supportedKeys = rec.boundaries.platform.supportedTargets;
      if (!supportedKeys.includes(rec.prebuild.key)) throw new Error('the supported scope does not include the real host key');
      persistRowEvidence('420', {
        inapplicable: {
          nativeIndexOps: native.coldIndexMs, nativeQueryOps: native.queryLatencyMs, scopeCaveat: caveat,
          unsupportedPlatform: { refusal: rec.refusals.unsupported, resolvedKey: rec.refusals.unsupportedKeyForSunos },
        },
        supportedScope: { hostKey: rec.prebuild.key, targets: supportedKeys, protocol: rec.prebuild.protocol },
      });
      const art = readArtifact('420');
      if (art.inapplicable.nativeIndexOps !== 'N/A (no index op)' || art.inapplicable.unsupportedPlatform.refusal.reason !== 'unsupported-platform') throw new Error('the persisted 420 evidence does not carry the inapplicable cases');
    });

    it(title('421', SENTENCES['421'], 'driven: prove the three Lean-acceptance legs on the real run — canonical reuse (the shipped gates composed over real samples), legitimate cleanup (stale replaced, confined scope), verified final quality (identical parity + measured gates) at the measured support level — and refuse the plan-only negative control'), { timeout: 300_000 }, async () => {
      assertSentence('421', SENTENCES['421']);
      const rec = await lane6Record();
      assertRowIdentity('421', `[V5-13:421] "${SENTENCES['421']}"`, 'lane6-a/421');
      const gates = rec.comparison.record.gates;
      if (rec.comparison.complete !== true) throw new Error('the canonical reuse does not compose into a complete measured record');
      for (const g of ['elapsedTime', 'resourceUsage', 'repeatedWork']) {
        const src = g === 'elapsedTime' ? gates[g].result : gates[g];
        if (gates[g].status !== 'measured' || !src.baselineRef || !src.candidateRef) throw new Error(`the ${g} gate is not bound to real observed operations (${JSON.stringify(gates[g])})`);
      }
      if (rec.staleReplace.staleGone !== true || rec.boundaries.policy.writeScopeConfined !== true) throw new Error('the cleanup leg is not legitimate on the real run');
      const report = rec.parity.report;
      const claim = rec.speed.claim;
      const recomputedVerdict = rec.speed.nativeMedianMs < rec.speed.jsMedianMs ? 'faster' : rec.speed.nativeMedianMs > rec.speed.jsMedianMs ? 'slower' : 'equal';
      if (report.parity.identical !== true || claim.status !== 'measured' || claim.result.verdict !== recomputedVerdict) throw new Error('the final-quality leg is not verified on the real run');
      const win = report.js.discoverMs.medianMs / report.native.coldMs.medianMs;
      const expectedDecision = win >= 2 ? 'consider-native' : 'keep-js';
      if (report.decision.decision !== expectedDecision) throw new Error(`the support level does not follow the real measured win (${report.decision.decision} vs win ${win.toFixed(2)}x)`);
      if (!['js-discover-superseded-runtime', 'native-ukit-native-candidate'].includes(rec.choice.chosen)) throw new Error(`the selection is not the measured support level (${rec.choice.chosen})`);
      const unmeasured = rec.choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
      if (unmeasured.eligible !== false || !unmeasured.why.includes('end-to-end proof missing')) throw new Error(`the plan-only option was not refused (${JSON.stringify(unmeasured.why)})`);
      if (rec.speed.negativePlanOnlyClaim.status !== 'open') throw new Error('the plan-only claim was not refused');
      persistRowEvidence('421', {
        finalLeanAcceptance: {
          canonicalReuse: { complete: rec.comparison.complete, gateRefs: Object.fromEntries(['elapsedTime', 'resourceUsage', 'repeatedWork'].map((g) => { const src = g === 'elapsedTime' ? gates[g].result : gates[g]; return [g, { status: gates[g].status, baselineRef: src.baselineRef, candidateRef: src.candidateRef }]; })), shippedGatesDriven: 'tests/trace/b44/helpers-lane6.js imports scripts/bench/speed-compare.mjs' },
          legitimateCleanup: { staleReplaced: rec.staleReplace, writeScopeConfined: rec.boundaries.policy.writeScopeConfined },
          verifiedFinalQuality: { parityIdentical: report.parity.identical, speedVerdict: claim.result.verdict, deltaPct: claim.result.deltaPct, loaderSource: rec.loader.resolved.source },
          supportLevel: { decision: report.decision.decision, decisionReason: report.decision.reason, chosen: rec.choice.chosen, fixtureWinVsCold: +win.toFixed(2) },
        },
        negativeControls: { planOnlyClaim: rec.speed.negativePlanOnlyClaim, unmeasuredOption: unmeasured },
      });
      const art = readArtifact('421');
      if (art.finalLeanAcceptance.canonicalReuse.complete !== true || art.finalLeanAcceptance.supportLevel.decision !== expectedDecision) throw new Error('the persisted 421 evidence does not carry the Lean-acceptance proof');
    });

    it(title('424', SENTENCES['424'], 'driven: read the real owner selection (chooseApproach over the measured totals), exercise the A27 record with equivalent quality + real measured elapsed/resource effect when the native owner wins, and record the honest not-selected basis when it does not'), { timeout: 300_000 }, async () => {
      assertSentence('424', SENTENCES['424']);
      const rec = await lane6Record();
      assertRowIdentity('424', `[V5-13:424] "${SENTENCES['424']}"`, 'lane6-a/424');
      const a27 = rec.a27;
      if (a27.nativeOwnerSelected !== (rec.choice.chosen === 'native-ukit-native-candidate')) throw new Error('the owner selection does not follow the real measured totals');
      if (a27.applies !== a27.nativeOwnerSelected) throw new Error('the A27 applicability condition is not bound to the owner selection');
      if (!Number.isFinite(a27.selectionBasis.chosenTotalMs)) throw new Error(`the selected owner has no measured total (${JSON.stringify(a27.selectionBasis)})`);
      if (a27.nativeOwnerSelected) {
        if (a27.quality.identical !== true || a27.quality.nativeExactCorrect !== 9) throw new Error('the exercised A27 record has no equivalent-quality proof');
        if (!Number.isFinite(a27.measuredEffect.elapsed.deltaPct)) throw new Error('the exercised A27 carries no real measured elapsed effect');
        if (a27.measuredEffect.resources.length !== 3 || !a27.measuredEffect.resources.every((m) => Number.isFinite(m.deltaPct) && m.direction)) throw new Error(`the exercised A27 carries no real measured resource effect (${JSON.stringify(a27.measuredEffect.resources)})`);
        if (!fs.existsSync(rec.parity.reportPath) || !a27.measuredEffect.refs.candidateRef) throw new Error('the A27 measured effect is not referenced to the real operations');
      } else {
        if (!Number.isFinite(a27.selectionBasis.nativeTotalMs)) throw new Error('the native owner was measured nowhere, so the not-selected record has no basis');
      }
      persistRowEvidence('424', { a27 });
      const art = readArtifact('424');
      if (art.a27.applies !== art.a27.nativeOwnerSelected || !Number.isFinite(art.a27.selectionBasis.chosenTotalMs)) throw new Error('the persisted 424 evidence does not carry the owner-conditional A27 record');
    });
  });
}
