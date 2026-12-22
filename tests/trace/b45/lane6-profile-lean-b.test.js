// Batch-45 lane 6, file B of 2 — mixed workstream rows 11-20 (V5-16 hot-path profile 308-319 +
// V5-13 final Lean acceptance 437-440 + V5-12 test-suite/memory feedback 315): measured drives over
// fresh end-to-end hot-path children (JS runtime + native binary + materially different input),
// the real prebuild install/loader resolution, the real shipped gates, and the repo's REAL vitest
// runner as the measured suite under /usr/bin/time.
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
  describe('b45 lane6 B — hot-path profile + final Lean acceptance + test-suite/memory feedback', () => {
    after(() => { teardownLane6Drives(); });

    // row V5-16:308 — measured bottleneck with a direct reference to the actual observed operation
    it(rowTitle('V5-16:308', SENTENCES['V5-16:308'], 'driven: profile the real discover hot path end to end (whole fresh children, not an isolated microbench loop) on both runtimes — wall around each real spawn, peak RSS from process.resourceUsage and /usr/bin/time, repeated-work counts — with every gate bound by operationRef naming the exact child command + fixture, and the bottleneck side named from the measured verdict'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:308', SENTENCES['V5-16:308']);
      const rec = await lane6Record();
      assertRowIdentity('V5-16:308', `[V5-16:308] "${SENTENCES['V5-16:308']}"`, 'lane6-b/V5-16:308');
      const prof = rec.profile;
      if (prof.comparison.complete !== true) throw new Error(`the hot-path comparison record is not fully measured (${JSON.stringify(prof.comparison.gates)})`);
      for (const [g, gate] of Object.entries({ time: prof.gates.speed, resource: prof.gates.resource, repeated: prof.gates.repeated })) {
        if (gate.status !== 'measured') throw new Error(`the ${g} gate is not measured (${JSON.stringify(gate)})`);
        const src = g === 'time' ? gate.result : gate; // the elapsed-time gate keeps its refs in .result (compareRuns shape)
        const refs = [src.baselineRef, src.candidateRef];
        if (!refs.every((r) => typeof r === 'string' && r.includes('tests/fixtures/native-parity'))) throw new Error(`the ${g} gate is not referenced to the actual observed operation (${JSON.stringify(refs)})`);
      }
      const bn = prof.bottleneck;
      if (!['js', 'native', 'equal'].includes(bn.slowerSide)) throw new Error(`the measured bottleneck side is not named from the verdict (${JSON.stringify(bn)})`);
      if (bn.measuredVerdict === 'faster' && bn.bottleneckRef !== prof.js.operationRef) throw new Error('the bottleneck ref does not follow the measured direction');
      if (bn.measuredVerdict === 'slower' && bn.bottleneckRef !== prof.native.operationRef) throw new Error('the bottleneck ref does not follow the measured direction');
      if (!Number.isFinite(prof.js.memory.peakRssBytes) || prof.js.memory.peakRssBytes <= 0) throw new Error('the JS hot-path child produced no real peak-RSS number');
      if (!Number.isFinite(prof.native.memory.peakRssBytes) || prof.native.memory.peakRssBytes <= 0) throw new Error('the native hot-path child produced no real peak-RSS number');
      if (!isSaneMs(prof.js.wallOuterMs) || !isSaneMs(prof.native.wallOuterMs)) throw new Error(`the end-to-end walls are not sane measured numbers (${prof.js.wallOuterMs}/${prof.native.wallOuterMs})`);
      if (prof.js.crossCheckClock.agree === undefined || !Number.isFinite(prof.js.crossCheckClock.diffMs)) throw new Error('the event-vs-wall cross-check did not run on a real observation');
      if (!prof.gates.repeated.rows.every((r) => r.delta === 0) || prof.gates.repeated.verdict !== 'equal') throw new Error(`the repeated-work gate does not show equal real counts (${JSON.stringify(prof.gates.repeated.rows)})`);
      persistRowEvidence('V5-16:308', {
        profile: {
          js: { count: prof.js.count, discoverMs: prof.js.discoverMs, procMs: prof.js.procMs, wallOuterMs: prof.js.wallOuterMs, crossCheckClock: prof.js.crossCheckClock, peakRssBytes: prof.js.memory.peakRssBytes, operationRef: prof.js.operationRef },
          native: { count: prof.native.count, wallOuterMs: prof.native.wallOuterMs, peakRssBytes: prof.native.memory.peakRssBytes, cpuUserMs: prof.native.memory.cpuUserMs, cpuSystemMs: prof.native.memory.cpuSystemMs, operationRef: prof.native.operationRef, timeWrapper: prof.native.timeWrapper },
          bottleneck: bn,
          gates: { elapsed: prof.gates.speed.result, resource: prof.gates.resource.metrics, repeated: prof.gates.repeated.verdict },
          endToEndBasis: 'whole fresh child processes measured around the real spawn (not an in-process microbenchmark loop)',
        },
      });
      const art = readArtifact('V5-16:308');
      if (art.profile.bottleneck.slowerSide === null || art.profile.js.peakRssBytes <= 0) throw new Error('the persisted evidence does not carry the measured bottleneck');
    });

    // row V5-16:309 — real case selection and result scope before calling profiling verified
    it(rowTitle('V5-16:309', SENTENCES['V5-16:309'], 'driven: inspect the real case selection before accepting the profile — the committed fixture labels (9 expected / 3 absent) actually discovered by the child, the selected op (discover) bound into every gate ref, and the result scope recorded explicitly (measured op vs the four unobserved ops, each with its exact prerequisite)'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:309', SENTENCES['V5-16:309']);
      const rec = await lane6Record();
      assertRowIdentity('V5-16:309', `[V5-16:309] "${SENTENCES['V5-16:309']}"`, 'lane6-b/V5-16:309');
      const prof = rec.profile;
      if (JSON.stringify(prof.scope.selectedOps) !== JSON.stringify(['discover'])) throw new Error(`the selected op set is not explicit (${JSON.stringify(prof.scope.selectedOps)})`);
      if (prof.scope.fixture !== 'tests/fixtures/native-parity/project') throw new Error('the profiled fixture is not the real recorded one');
      if (rec.labels.expected.length !== 9 || rec.labels.absent.length !== 3) throw new Error('the case selection is not bound to the real committed labels');
      if (prof.js.count !== rec.labels.expected.length || prof.native.count !== rec.labels.expected.length) throw new Error(`the child case selection does not match the labels (${prof.js.count}/${prof.native.count})`);
      if (prof.scope.caseSelection !== '9 expected + 3 absent labeled files') throw new Error('the result scope does not name the real case selection');
      const unobserved = prof.unobservedOps.map((u) => u.op).sort();
      if (JSON.stringify(unobserved) !== JSON.stringify(['grep', 'hash', 'impact', 'strip'])) throw new Error(`the unobserved ops are not recorded as scope (${JSON.stringify(unobserved)})`);
      if (!prof.unobservedOps.every((u) => u.status === 'unobserved' && u.prerequisite.includes(`op ${u.op}`))) throw new Error('the unobserved-op scope entries lack their exact prerequisite');
      if (!prof.gates.speed.result.baselineRef.includes(prof.scope.fixture) || !prof.gates.speed.result.candidateRef.includes(prof.scope.fixture)) throw new Error('the case selection is not bound into the observed operation refs');
      persistRowEvidence('V5-16:309', {
        caseSelection: { labels: { expected: rec.labels.expected.length, absent: rec.labels.absent.length }, fixture: prof.scope.fixture, jsCount: prof.js.count, nativeCount: prof.native.count, caseSelectionText: prof.scope.caseSelection },
        resultScope: { selectedOps: prof.scope.selectedOps, unobservedOps: prof.unobservedOps, gateRefs: { baseline: prof.gates.speed.result.baselineRef, candidate: prof.gates.speed.result.candidateRef } },
      });
      const art = readArtifact('V5-16:309');
      if (art.resultScope.selectedOps.join() !== 'discover' || art.resultScope.unobservedOps.length !== 4) throw new Error('the persisted evidence does not carry the case selection + scope');
    });

    // row V5-16:314 — bottleneck re-evaluated when material inputs change
    it(rowTitle('V5-16:314', SENTENCES['V5-16:314'], 'driven: change the material input for real (a second fresh JS child over the fixture root instead of the project dir), require its own measured numbers (count, discover wall, peak RSS), require the workload partition to exclude it from the reference comparison with its rationale, and record the re-evaluated claim as not-comparable rather than silently mixed'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:314', SENTENCES['V5-16:314']);
      const rec = await lane6Record();
      assertRowIdentity('V5-16:314', `[V5-16:314] "${SENTENCES['V5-16:314']}"`, 'lane6-b/V5-16:314');
      const alt = rec.profileAlt;
      if (!Number.isFinite(alt.count) || !Number.isFinite(alt.discoverMs) || alt.discoverMs <= 0) throw new Error(`the re-evaluation produced no real measured numbers (${JSON.stringify({ count: alt.count, discoverMs: alt.discoverMs })})`);
      if (!Number.isFinite(alt.memory.peakRssBytes) || alt.memory.peakRssBytes <= 0) throw new Error('the re-evaluation child produced no real peak-RSS number');
      if (alt.materiallyDifferent !== true) throw new Error(`the material input change was not observed (${alt.count} vs ${rec.profile.js.count})`);
      if (!alt.partitionExcluded || !alt.partitionExcluded.rationale.includes('inputFixture')) throw new Error(`the changed input is not partitioned out with its rationale (${JSON.stringify(alt.partitionExcluded)})`);
      if (alt.reevaluatedClaim.status !== 'open') throw new Error(`the re-evaluated claim is not kept open for the different workload (${JSON.stringify(alt.reevaluatedClaim)})`);
      if (alt.inputFixture !== 'tests/fixtures/native-parity') throw new Error('the re-evaluation input is not the materially different recorded tree');
      const cap = rec.repeat.capacity;
      if (!Number.isFinite(cap.before.ram.freeMb) || !Number.isFinite(cap.after.ram.freeMb)) throw new Error('the environment around the re-evaluation was not captured');
      persistRowEvidence('V5-16:314', {
        reevaluation: { inputFixture: alt.inputFixture, count: alt.count, discoverMs: alt.discoverMs, peakRssBytes: alt.memory.peakRssBytes, materiallyDifferent: alt.materiallyDifferent },
        partition: { excluded: alt.partitionExcluded, reevaluatedClaim: { status: alt.reevaluatedClaim.status, prerequisite: alt.reevaluatedClaim.prerequisite ?? null } },
        environment: { beforeFreeMb: cap.before.ram.freeMb, afterFreeMb: cap.after.ram.freeMb, changes: cap.change.changes },
      });
      const art = readArtifact('V5-16:314');
      if (art.reevaluation.materiallyDifferent !== true || art.partition.reevaluatedClaim.status !== 'open') throw new Error('the persisted evidence does not carry the re-evaluation');
    });

    // row V5-16:315 — claimed profiling effects stay open until the authoritative result exists
    it(rowTitle('V5-16:315', SENTENCES['V5-16:315'], 'driven: hold the claimed hotspot effects open with the shipped gates while no authoritative result exists (no-baseline speed claim, missing-side resource claim, missing-counter repeated-work claim — each with its exact prerequisite), then observe the real authoritative result (fresh end-to-end children) and require the same claim shape to become measured with real refs'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:315', SENTENCES['V5-16:315']);
      const rec = await lane6Record();
      assertRowIdentity('V5-16:315', `[V5-16:315] "${SENTENCES['V5-16:315']}"`, 'lane6-b/V5-16:315');
      const open = rec.openProbes;
      if (open.profileSpeedNoBaseline.status !== 'open' || open.profileSpeedNoBaseline.prerequisite !== 'capture a comparable baseline for the same workload') throw new Error(`the unobserved hotspot claim is not open with its exact prerequisite (${JSON.stringify(open.profileSpeedNoBaseline)})`);
      if (open.resourceMissingSide.status !== 'open' || !open.resourceMissingSide.prerequisite.includes('BOTH sides')) throw new Error(`the half-measured resource claim is not open with its prerequisite (${JSON.stringify(open.resourceMissingSide)})`);
      if (open.repeatedMissingCounts.status !== 'open' || !open.repeatedMissingCounts.prerequisite.includes('not counted on every side')) throw new Error(`the missing-counter claim is not open with its prerequisite (${JSON.stringify(open.repeatedMissingCounts)})`);
      if (open.partialComparison.complete !== false) throw new Error('a record with an open gate is presented as a complete comparison');
      const real = rec.profile.gates;
      if (real.speed.status !== 'measured' || !real.speed.result?.baselineRef || !real.speed.result?.candidateRef) throw new Error('the authoritative hotspot result was not observed on real children');
      if (real.resource.status !== 'measured' || real.repeated.status !== 'measured') throw new Error('the authoritative resource/repeated-work result is missing');
      if (rec.profile.comparison.complete !== true) throw new Error('the authoritative record is not complete');
      persistRowEvidence('V5-16:315', {
        openUntilAuthoritative: {
          negativeProbes: { noBaseline: open.profileSpeedNoBaseline, missingSide: open.resourceMissingSide, missingCounts: open.repeatedMissingCounts },
          authoritativeResult: { speed: { status: real.speed.status, verdict: real.speed.result?.verdict ?? null, deltaPct: real.speed.result?.deltaPct ?? null, baselineRef: real.speed.result?.baselineRef ?? null, candidateRef: real.speed.result?.candidateRef ?? null }, resourceStatus: real.resource.status, repeatedStatus: real.repeated.status, complete: rec.profile.comparison.complete },
        },
      });
      const art = readArtifact('V5-16:315');
      if (art.openUntilAuthoritative.negativeProbes.noBaseline.status !== 'open' || art.openUntilAuthoritative.authoritativeResult.complete !== true) throw new Error('the persisted evidence does not carry the open-until-observed pair');
    });

    // row V5-16:319 — a missing authentic observation stays visible, never recorded as a pass
    it(rowTitle('V5-16:319', SENTENCES['V5-16:319'], 'driven: keep every missing observation visible with its exact prerequisite — the partial comparison record completes false with the open gate carrying its named prerequisite, the unobserved ops record status unobserved (never measured/pass), and the empty/single-sample variability gates expose their repeat prerequisites'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:319', SENTENCES['V5-16:319']);
      const rec = await lane6Record();
      assertRowIdentity('V5-16:319', `[V5-16:319] "${SENTENCES['V5-16:319']}"`, 'lane6-b/V5-16:319');
      const open = rec.openProbes;
      const partial = open.partialComparison;
      if (partial.complete !== false) throw new Error('a missing observation is hidden behind a complete record');
      const openGates = Object.values(partial.gates).filter((g) => g.status === 'open');
      if (openGates.length < 1) throw new Error('no open gate is visible in the partial record');
      if (!openGates.every((g) => typeof g.prerequisite === 'string' && g.prerequisite.length > 0 && g.prerequisite !== 'unmeasured')) throw new Error(`the open gate does not carry its exact prerequisite (${JSON.stringify(openGates.map((g) => g.prerequisite))})`);
      if (!openGates.every((g) => g.status !== 'measured' && g.verdict == null)) throw new Error('an open gate carries a measured verdict');
      if (!rec.profile.unobservedOps.every((u) => u.status === 'unobserved' && u.prerequisite && !['measured', 'pass'].includes(u.status))) throw new Error('an unobserved op is recorded as a pass');
      if (open.emptyVariability.prerequisite !== 'record at least two runs' || open.singleSampleVariability.prerequisite !== 'repeat the run to observe variability') throw new Error('the variability prerequisites are not exact');
      if (!open.repeatedMissingCounts.prerequisite.includes('discoveredFiles') && !open.repeatedMissingCounts.prerequisite.includes('hashedBytes')) throw new Error(`the missing counter is not named exactly (${open.repeatedMissingCounts.prerequisite})`);
      persistRowEvidence('V5-16:319', {
        missingObservations: {
          partialComparison: { complete: partial.complete, openGates: openGates.map((g) => ({ gate: g.gate, status: g.status, prerequisite: g.prerequisite })) },
          unobservedOps: rec.profile.unobservedOps,
          variability: { empty: open.emptyVariability, singleSample: open.singleSampleVariability },
          missingCountsPrerequisite: open.repeatedMissingCounts.prerequisite,
        },
        noPassRecorded: { openGateVerdicts: openGates.map((g) => g.verdict), unobservedStatuses: rec.profile.unobservedOps.map((u) => u.status) },
      });
      const art = readArtifact('V5-16:319');
      if (art.missingObservations.partialComparison.complete !== false || art.noPassRecorded.unobservedStatuses.some((s) => s === 'measured')) throw new Error('the persisted evidence does not keep the missing observations visible');
    });

    // row V5-13:437 — expected observation for final Lean acceptance recorded before inspecting output
    it(rowTitle('V5-13:437', SENTENCES['V5-13:437'], 'driven: write the expected final-acceptance observation (both parity runs, decision vocabulary, reproduce tolerance, profile completeness, suite exit codes) to disk before any child is spawned (mtime-ordered proof), then require the observed acceptance record to match every pre-registered field'), { timeout: 300_000 }, async () => {
      assertSentence('V5-13:437', SENTENCES['V5-13:437']);
      const rec = await lane6Record();
      assertRowIdentity('V5-13:437', `[V5-13:437] "${SENTENCES['V5-13:437']}"`, 'lane6-b/V5-13:437');
      if (rec.observedVsExpected.expectationWrittenBeforeOutput !== true) throw new Error('the expected acceptance observation was not recorded before inspecting the output (mtime order)');
      if (!fs.existsSync(path.join(rec.expectation.file, 'expected.json'))) throw new Error('the pre-registered acceptance expectation file is gone');
      const matches = rec.observedVsExpected.matches;
      const failed = Object.entries(matches).filter(([, v]) => !v).map(([k]) => k);
      if (failed.length > 0) throw new Error(`the observed acceptance record broke the pre-registered expectation (${failed.join(', ')})`);
      if (rec.expectation.expected.profile.complete !== true || rec.expectation.expected.suite.exitCode !== 0) throw new Error('the acceptance expectation does not cover the profile and suite legs');
      persistRowEvidence('V5-13:437', {
        expectedObservation: rec.expectation.expected,
        observed: { ...rec.observedVsExpected, matches: undefined },
        order: { expectationWrittenBeforeOutput: rec.observedVsExpected.expectationWrittenBeforeOutput, expectedFile: '<tmp>/expectations/expected.json', firstOutput: '<tmp>/parity-run-1/parity.json' },
        acceptanceLegs: { profileComplete: rec.profile.comparison.complete, suiteComplete: rec.suite.comparison.complete, choice: rec.choice.chosen },
      });
      const art = readArtifact('V5-13:437');
      if (art.order.expectationWrittenBeforeOutput !== true || art.acceptanceLegs.profileComplete !== true) throw new Error('the persisted evidence does not carry the record-before-inspect order');
    });

    // row V5-13:438 — preserved relevant behavior inside the Lean acceptance verification
    it(rowTitle('V5-13:438', SENTENCES['V5-13:438'], 'driven: include the preserved behavior in the acceptance verification — measured JS side with 9/9 labeled classification, identical parity on both bench runs, the loader disabled-mode fallback, finite real JS wall samples, the eligible chosen option, and the real suite passing on both measured runs'), { timeout: 300_000 }, async () => {
      assertSentence('V5-13:438', SENTENCES['V5-13:438']);
      const rec = await lane6Record();
      assertRowIdentity('V5-13:438', `[V5-13:438] "${SENTENCES['V5-13:438']}"`, 'lane6-b/V5-13:438');
      const p = rec.preserved;
      for (const [k, v] of Object.entries(p)) {
        if (v !== true) throw new Error(`the preserved behavior leg '${k}' is not verified (${v})`);
      }
      if (rec.counts.observed.jsChildCount !== 9 || rec.profile.js.count !== 9) throw new Error('the labeled discovery set is not preserved on the measured children');
      const chosenRow = rec.choice.rows.find((r) => r.name === rec.choice.chosen);
      if (chosenRow.eligible !== true) throw new Error(`the accepted choice has no passing end-to-end proof (${JSON.stringify(chosenRow.why)})`);
      if (rec.profile.comparison.complete !== true || rec.suite.comparison.complete !== true) throw new Error('the acceptance verification is missing a measured leg');
      persistRowEvidence('V5-13:438', {
        preservedBehavior: { ...p, benchJsChildCount: rec.counts.observed.jsChildCount, hotPathJsCount: rec.profile.js.count, disabledResolution: rec.loader.disabledResolution },
        verificationIncludes: { chosen: rec.choice.chosen, chosenEligible: chosenRow.eligible, profileComplete: rec.profile.comparison.complete, suiteComplete: rec.suite.comparison.complete, suiteReceipts: rec.counts.observed.suiteReceipts },
      });
      const art = readArtifact('V5-13:438');
      if (art.preservedBehavior.suiteRunsPass !== true || art.verificationIncludes.chosenEligible !== true) throw new Error('the persisted evidence does not carry the included verification');
    });

    // row V5-13:439 — the accepted implementation respects project/owner/operation limits
    it(rowTitle('V5-13:439', SENTENCES['V5-13:439'], 'driven: verify the concrete limits the accepted implementation respects — the native request contract (deadline 30000 ms, 25 extensions, 18 excluded dirs), the install write scope confined under the whole-project guard, the 5-op surface with its unknown-op refusal, and both real suite children completing exit-0 inside their bounded time wrapper'), { timeout: 300_000 }, async () => {
      assertSentence('V5-13:439', SENTENCES['V5-13:439']);
      const rec = await lane6Record();
      assertRowIdentity('V5-13:439', `[V5-13:439] "${SENTENCES['V5-13:439']}"`, 'lane6-b/V5-13:439');
      const lim = rec.limits;
      if (lim.project.deadlineMs !== 30000 || lim.project.extensions !== 25 || lim.project.excludedDirs !== 18) throw new Error(`the project limits are not the real contract (${JSON.stringify(lim.project)})`);
      if (lim.owner.strayWrites.length !== 0 || lim.owner.guardRoots[0] !== '.') throw new Error(`the owner write scope escaped .claude/ukit/native (${JSON.stringify(lim.owner)})`);
      if (JSON.stringify(lim.operation.ops) !== JSON.stringify(['discover', 'hash', 'grep', 'strip', 'impact'])) throw new Error(`the operation surface differs from the shipped contract (${JSON.stringify(lim.operation.ops)})`);
      if (lim.operation.unknownOpRefusal !== 'unknown-op') throw new Error('the unknown-op limit is not enforced by the real binary');
      if (rec.suite.run1.exitCode !== 0 || rec.suite.run2.exitCode !== 0) throw new Error(`the measured suite runs do not respect the exit limit (${rec.suite.run1.exitCode}/${rec.suite.run2.exitCode})`);
      if (!isSaneMs(rec.suite.run1.wallMs, 180_000) || !isSaneMs(rec.suite.run2.wallMs, 180_000)) throw new Error(`the suite run walls are not sane bounded numbers (${rec.suite.run1.wallMs}/${rec.suite.run2.wallMs})`);
      if (rec.optimization.gate.allowed !== true || rec.optimization.negativeUnobserved.allowed !== false) throw new Error('the acceptance gate vocabulary is not respected');
      persistRowEvidence('V5-13:439', {
        limits: lim,
        suiteLimits: { exitCodes: [rec.suite.run1.exitCode, rec.suite.run2.exitCode], walls: [rec.suite.run1.wallMs, rec.suite.run2.wallMs], timeWrapper: rec.suite.timeWrapper, command: rec.suite.workload.command },
        gate: rec.optimization,
      });
      const art = readArtifact('V5-13:439');
      if (art.limits.owner.strayWrites.length !== 0 || art.suiteLimits.exitCodes.join() !== '0,0') throw new Error('the persisted evidence does not carry the respected limits');
    });

    // row V5-13:440 — caller resolution + artifact version before installed-consumer evidence
    it(rowTitle('V5-13:440', SENTENCES['V5-13:440'], 'driven: resolve the installed artifact through the real loader (bin path under the temp consumer, source=installed), bind the artifact version to the installed manifest and the shipped package version, prove the legitimate-cleanup leg (stale binary replaced, write scope confined) and the verified-quality leg (both comparison records complete) before any installed-consumer evidence'), { timeout: 300_000 }, async () => {
      assertSentence('V5-13:440', SENTENCES['V5-13:440']);
      const rec = await lane6Record();
      assertRowIdentity('V5-13:440', `[V5-13:440] "${SENTENCES['V5-13:440']}"`, 'lane6-b/V5-13:440');
      const resolved = rec.loader.resolved;
      if (resolved.ok !== true || resolved.source !== 'installed') throw new Error(`the real loader did not resolve the installed artifact (${JSON.stringify(resolved)})`);
      if (!fs.existsSync(resolved.bin) || !resolved.bin.startsWith(rec.trackerRoot)) throw new Error(`the resolved artifact is not the installed-consumer layout (${resolved.bin})`);
      if (rec.loader.versionFromManifest !== rec.prebuild.installedManifest.version) throw new Error('the loader-resolved version does not match the installed manifest');
      if (rec.prebuild.manifestVersionMatchesPackage !== true) throw new Error(`the artifact version is not the package version (${rec.prebuild.version} vs ${rec.prebuild.pkgVersion})`);
      if (rec.prebuild.installedShaMatchesManifest !== true || rec.prebuild.installedBytesMatchRepo !== true) throw new Error('the artifact does not verify against its manifest/repo checksum');
      if (rec.staleReplace.staleGone !== true || rec.staleReplace.shaAfter !== rec.staleReplace.manifestAfterSha) throw new Error(`the legitimate-cleanup leg is not verified (${JSON.stringify(rec.staleReplace)})`);
      if (rec.limits.owner.strayWrites.length !== 0) throw new Error('the cleanup write scope escaped .claude/ukit/native');
      if (rec.profile.comparison.complete !== true || rec.suite.comparison.complete !== true) throw new Error('the verified-final-quality leg is not complete');
      if (rec.terminal.loaderResolved !== true) throw new Error('the terminal record does not retain the resolution');
      persistRowEvidence('V5-13:440', {
        callerResolution: { ok: resolved.ok, source: resolved.source, bin: '<tmp-consumer>/.claude/ukit/native/' + path.basename(resolved.bin), version: rec.loader.versionFromManifest },
        artifactVersion: { manifestVersion: rec.prebuild.version, pkgVersion: rec.prebuild.pkgVersion, protocol: rec.prebuild.protocol, platform: rec.prebuild.platform, shaVerified: rec.prebuild.installedShaMatchesManifest, bytesMatchRepo: rec.prebuild.installedBytesMatchRepo },
        legitimateCleanup: { staleReplace: rec.staleReplace, strayWrites: rec.limits.owner.strayWrites },
        verifiedFinalQuality: { profileComplete: rec.profile.comparison.complete, suiteComplete: rec.suite.comparison.complete, loaderResolved: rec.terminal.loaderResolved },
      });
      const art = readArtifact('V5-13:440');
      if (art.callerResolution.source !== 'installed' || art.legitimateCleanup.staleReplace.staleGone !== true) throw new Error('the persisted evidence does not carry the resolution + cleanup legs');
    });

    // row V5-12:315 — test-suite and memory feedback effects open until the authoritative result
    it(rowTitle('V5-12:315', SENTENCES['V5-12:315'], 'driven: measure the SAME real suite twice with the repo runner as fresh children under /usr/bin/time (identical recorded command, both exit-0 with a real vitest pass receipt), hold the claimed suite/memory effect open while no baseline exists (exact prerequisite), then require the measured comparison to carry the real verdict, real peak-RSS feedback and a complete record'), { timeout: 300_000 }, async () => {
      assertSentence('V5-12:315', SENTENCES['V5-12:315']);
      const rec = await lane6Record();
      assertRowIdentity('V5-12:315', `[V5-12:315] "${SENTENCES['V5-12:315']}"`, 'lane6-b/V5-12:315');
      const suite = rec.suite;
      const neg = suite.negative.noBaseline;
      if (neg.status !== 'open' || neg.prerequisite !== 'capture a comparable baseline for the same workload') throw new Error(`the claimed suite effect is not open before the authoritative result (${JSON.stringify(neg)})`);
      for (const [n, run] of [['run1', suite.run1], ['run2', suite.run2]]) {
        if (run.exitCode !== 0) throw new Error(`the authoritative ${n} did not exit 0 (${run.exitCode})`);
        if (!/Tests\s+\d+ passed \(\d+\)/.test(run.passReceipt ?? '')) throw new Error(`the authoritative ${n} carries no real pass receipt (${run.passReceipt})`);
        if (!isSaneMs(run.wallMs, 180_000)) throw new Error(`the authoritative ${n} wall is not a sane measured number (${run.wallMs})`);
        if (!Number.isFinite(run.peakRssBytes) || run.peakRssBytes <= 0) throw new Error(`the authoritative ${n} produced no real peak-RSS number`);
      }
      if (suite.fairness.fair !== true) throw new Error(`the two suite runs are not at the identical recorded workload (${JSON.stringify(suite.fairness.reasons)})`);
      if (suite.gates.speed.status !== 'measured' || !suite.gates.speed.result?.verdict) throw new Error(`the suite effect is not measured from the real runs (${JSON.stringify(suite.gates.speed)})`);
      if (!['faster', 'slower', 'equal'].includes(suite.gates.speed.result.verdict)) throw new Error('the measured verdict is not a real comparison outcome');
      if (suite.gates.resource.status !== 'measured' || !suite.gates.resource.metrics.every((m) => Number.isFinite(m.candidate))) throw new Error(`the memory feedback gate is not measured (${JSON.stringify(suite.gates.resource)})`);
      if (suite.comparison.complete !== true) throw new Error('the suite comparison record is not complete');
      persistRowEvidence('V5-12:315', {
        suiteFeedback: {
          command: suite.workload.command, timeWrapper: suite.timeWrapper,
          run1: { exitCode: suite.run1.exitCode, wallMs: suite.run1.wallMs, peakRssBytes: suite.run1.peakRssBytes, passReceipt: suite.run1.passReceipt },
          run2: { exitCode: suite.run2.exitCode, wallMs: suite.run2.wallMs, peakRssBytes: suite.run2.peakRssBytes, passReceipt: suite.run2.passReceipt },
          fairness: suite.fairness,
          measured: { verdict: suite.gates.speed.result.verdict, deltaPct: suite.gates.speed.result.deltaPct, baselineRef: suite.gates.speed.result.baselineRef, candidateRef: suite.gates.speed.result.candidateRef, memoryMetrics: suite.gates.resource.metrics, complete: suite.comparison.complete },
        },
        openBeforeAuthoritative: neg,
      });
      const art = readArtifact('V5-12:315');
      if (art.openBeforeAuthoritative.status !== 'open' || art.suiteFeedback.measured.complete !== true) throw new Error('the persisted evidence does not carry the open-until-observed pair');
    });
  });
}
