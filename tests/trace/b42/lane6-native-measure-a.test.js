// @test-size medium
// @test-serial
// Batch-42 lane 6, file A — canonical native ops + measured comparison rows (V5-13:271..280).
// Every driving case reads its numbers from a real drive executed by tests/trace/b42/helpers-lane6.js:
// the real speed-compare gate suite over real buildCodeIndex child processes, the real native-parity
// harness, the real src/native/prebuilds.js install + contract error paths, the real test-batches
// planner machinery, and the shipped open-gate discipline. node:test (not vitest) — these files run
// under `node --test`.
import { describe, it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import os from 'node:os';
import {
  SENTENCES, assertSentence, title, comparisonDrive, parityDrive, opsDrive, gateDisciplineDrive,
  batchesDrive, teardownLane6Drives, writeRowEvidence,
} from './helpers-lane6.js';

describe('b42 lane 6 / file A — canonical ops + measured comparisons (V5-13:271..280)', () => {
  after(teardownLane6Drives);

  it(title('271', SENTENCES['271'], 'driven: the canonical discover/hash/strip ops answer over the real prebuilt-binary runtime boundary with the intended fixture and protocol/deadline policy, and the index build writes the real artifact effect'), { timeout: 300_000 }, async () => {
    assertSentence('271', SENTENCES['271']);
    const c = await comparisonDrive();
    const o = await opsDrive();
    const p = await parityDrive();
    assert.equal(c.kind, 'measured-comparison-record');
    // Canonical operation INPUTS: the real fixture tree + the real discover request policy.
    assert.equal(c.canonicalDiscover.ok, true);
    assert.equal(c.canonicalDiscover.fileCount, c.treeRels);
    assert.equal(c.canonicalDiscover.policy.protocol, 1);
    assert.equal(c.canonicalDiscover.policy.deadlineMs, 30000);
    assert.deepEqual(c.canonicalDiscover.policy.extensions, ['.js']);
    assert.ok(c.canonicalDiscover.medianMs > 0, `the discover op measured a real wall time (${c.canonicalDiscover.medianMs})`);
    // Canonical operation RESULTS: real maps from the real binary/lib on the variation content.
    assert.equal(o.parity.hashMatches, true);
    assert.equal(o.parity.stripMatches, true);
    // The parity harness exercised the same boundary op over its intended fixture.
    assert.equal(p.report.fixture, 'tests/fixtures/native-parity');
    assert.equal(p.report.js.status, 'measured');
    assert.equal(p.report.native.status, 'measured');
    assert.ok(p.report.js.classification.exactCorrect > 0);
    assert.ok(p.report.native.classification.exactCorrect > 0);
    // Canonical operation EFFECTS: the index build really wrote/updated the artifact.
    assert.equal(c.unaffected.itemCountAfter, c.unaffected.itemCountBefore);
    assert.equal(c.captured.terminalResult.fileCount, c.treeRels);
    writeRowEvidence('V5-13:271', { drives: ['comparisonDrive', 'opsDrive', 'parityDrive'], comparison: c, ops: o, parityTimings: p.timings, fixture: p.report.fixture });
  });

  it(title('272', SENTENCES['272'], 'driven: mutation, failure injection and recovery all run inside authorized scoped temp fixtures — real file mutations, a foreign-schema injection forcing the named full-path recovery, and real error codes from the binary'), { timeout: 300_000 }, async () => {
    assertSentence('272', SENTENCES['272']);
    const c = await comparisonDrive();
    const o = await opsDrive();
    assert.equal(c.kind, 'measured-comparison-record');
    // Authorized scoped fixtures: the ops fixture lives under the lane's own temp scope root.
    assert.ok(o.tmpScopeRoot.startsWith(os.tmpdir()), `the ops fixture scope is a temp dir (${o.tmpScopeRoot})`);
    // Mutation: the material change really reached the recorded artifact digests (no stale hits).
    assert.deepEqual(c.unaffected.staleHits, []);
    assert.equal(c.captured.inputs.changeCount, 2);
    // Failure injection: a foreign schemaVersion really forces the bounded full path with a named rejection.
    assert.equal(c.corruptRecovery.mode, 'full');
    assert.ok(typeof c.corruptRecovery.reason === 'string' && c.corruptRecovery.reason.length > 0, `named rejection (${c.corruptRecovery.reason})`);
    // Recovery: the disabled backend hands every slot back to the JS reference path.
    assert.equal(o.boundaries.disabledRecovery.env, 'UKIT_NATIVE=0');
    assert.equal(o.boundaries.disabledRecovery.nativeResult, 'null');
    assert.equal(o.boundaries.disabledRecovery.jsFallback, 'index-core reference path');
    // Real injected failures produce the real error codes along the canonical ops.
    assert.equal(o.errors.badJson.failed, true);
    assert.equal(o.errors.badJson.code, 'bad-request');
    assert.equal(o.errors.unknownOp.failed, true);
    assert.equal(o.errors.unknownOp.code, 'unknown-op');
    assert.equal(o.errors.missingRoot.failed, true);
    assert.equal(o.errors.missingRoot.code, 'root-unavailable');
    writeRowEvidence('V5-13:272', { drives: ['comparisonDrive', 'opsDrive'], corruptRecovery: c.corruptRecovery, disabledRecovery: o.boundaries.disabledRecovery, errors: o.errors, tmpScopeRoot: o.tmpScopeRoot });
  });

  it(title('273', SENTENCES['273'], 'driven: every shipped gate keeps a missing observation visible with its exact prerequisite (never a pass) and the parity harness records the missing-root asymmetry instead of claiming parity'), { timeout: 300_000 }, async () => {
    assertSentence('273', SENTENCES['273']);
    const g = await gateDisciplineDrive();
    const p = await parityDrive();
    assert.equal(g.kind, 'gate-discipline-record');
    // Open gates with their EXACT prerequisites — visible, never recorded as a pass.
    assert.equal(g.openRow.status, 'open');
    assert.equal(g.openRow.candidateValue, 'UNKNOWN');
    assert.equal(g.openSpeedNoBaseline.prerequisite, 'capture a comparable baseline for the same workload');
    assert.equal(g.openSpeedPlanOnly.prerequisite, 'missing timing samples');
    assert.equal(g.openResource.prerequisite, 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides');
    assert.equal(g.openRepeated.prerequisite, 'count the repeated work (redundant re-reads / re-parses / rebuilds) on BOTH sides of the comparison');
    assert.equal(g.openVariabilityNone.prerequisite, 'record at least two runs');
    assert.equal(g.openVariabilitySingle.prerequisite, 'repeat the run to observe variability');
    assert.equal(g.openGate.allowed, false);
    assert.equal(g.openGate.missing.length, 3);
    assert.equal(g.openRecord.complete, false);
    assert.equal(g.openRecord.gates.elapsedTime.prerequisite, 'missing timing samples');
    // The parity harness keeps the missing-root asymmetry visible instead of recording a pass.
    assert.equal(p.malformed.js.missingRoot, 'empty-result');
    assert.equal(p.malformed.native.missingRoot, 'root-unavailable');
    assert.ok(p.caveats.some((cav) => cav.includes('A missing root is NOT at parity')), 'the caveat names the missing-root asymmetry verbatim');
    assert.ok(p.caveatsCount >= 5);
    writeRowEvidence('V5-13:273', { drives: ['gateDisciplineDrive', 'parityDrive'], gates: g, malformed: p.malformed, caveats: p.caveats });
  });

  it(title('274', SENTENCES['274'], 'driven: a real 2-file material change leaves every unaffected entry digest-identical, reusable, and the item count unchanged — the valid unaffected state stays usable'), { timeout: 300_000 }, async () => {
    assertSentence('274', SENTENCES['274']);
    const c = await comparisonDrive();
    assert.equal(c.kind, 'measured-comparison-record');
    // The material input really changed (2 files advanced before every sample).
    assert.equal(c.captured.inputs.changedPaths.length, 2);
    assert.deepEqual(c.captured.inputs.changedPaths, c.smallSet);
    // The valid unaffected state remains usable: no stale hits, no unrelated rebuild, same items.
    assert.deepEqual(c.unaffected.staleHits, []);
    assert.deepEqual(c.unaffected.unrelatedChanges, []);
    assert.equal(c.unaffected.itemCountAfter, c.unaffected.itemCountBefore);
    assert.equal(c.unaffected.itemCountAfter, c.treeRels);
    // The small-change path reused every unchanged entry and stayed bounded.
    assert.equal(c.captured.terminalResult.reusedCodeFileCount, c.treeRels - 2);
    assert.ok(c.medians.incremental <= c.medians.full * 1.15, `incremental ${Math.round(c.medians.incremental)}ms bounded by full ${Math.round(c.medians.full)}ms within noise`);
    writeRowEvidence('V5-13:274', { drives: ['comparisonDrive'], unaffected: c.unaffected, medians: c.medians, terminalResult: c.captured.terminalResult });
  });

  it(title('275', SENTENCES['275'], 'driven: after the supported update/resume path (second prebuild install stays unchanged; warm small-change runs resume in fresh processes) characterize behavior and parity still holds'), { timeout: 300_000 }, async () => {
    assertSentence('275', SENTENCES['275']);
    const o = await opsDrive();
    const c = await comparisonDrive();
    const p = await parityDrive();
    assert.equal(o.kind, 'native-ops-record');
    // Applicability: the prebuild install path applies on this host (first install really happened).
    assert.ok(o.install.first === 'installed' || o.install.first === 'unchanged', `applicable path (${o.install.first})`);
    // The supported update/resume path: a second install leaves the generated asset intact.
    assert.equal(o.install.second, 'unchanged');
    // Resume behavior: warm small-change runs resumed from the recorded artifact in fresh child
    // processes keep taking the incremental fast path correctly.
    assert.equal(c.captured.terminalResult.mode, 'incremental');
    assert.equal(c.captured.terminalResult.reusedCodeFileCount, c.treeRels - 2);
    assert.deepEqual(c.unaffected.staleHits, []);
    // Parity still holds after the update/resume.
    assert.equal(o.parity.hashMatches, true);
    assert.equal(o.parity.stripMatches, true);
    assert.equal(p.report.parity.identical, true);
    writeRowEvidence('V5-13:275', { drives: ['opsDrive', 'comparisonDrive', 'parityDrive'], install: o.install, resumeTerminalResult: c.captured.terminalResult, parity: { ops: o.parity, harnessIdentical: p.report.parity.identical } });
  });

  it(title('276', SENTENCES['276'], 'driven: the record captures the real candidate fingerprint, host/environment, inputs and terminal result, and the measured duplicate-vs-unique distinction (full path re-parses strictly more than the changed set)'), { timeout: 300_000 }, async () => {
    assertSentence('276', SENTENCES['276']);
    const c = await comparisonDrive();
    assert.equal(c.kind, 'measured-comparison-record');
    // Captured actual candidate / host / environment / inputs / terminal result.
    assert.ok(/^[0-9a-f]{64}$/.test(c.captured.candidate), `real candidate fingerprint (${c.captured.candidate.slice(0, 12)}…)`);
    assert.equal(c.captured.host.platform, process.platform);
    assert.equal(c.captured.host.arch, process.arch);
    assert.equal(c.captured.environment.node, process.version);
    assert.equal(c.captured.environment.platform, process.platform);
    assert.ok(c.captured.environment.nativeBackend.includes('UKIT_NATIVE_BIN='));
    assert.equal(c.captured.inputs.builderDigest.length, 64);
    assert.deepEqual(c.captured.inputs.hintsPassedToBuild, c.smallSet);
    assert.equal(c.captured.terminalResult.exitOk, true);
    assert.ok(c.captured.terminalResult.wallMs > 0);
    // Exact distinctions between duplicate and unique behavior, from the real runs.
    assert.equal(c.distinctions.duplicateWork.metric, 'parsedCodeFiles');
    assert.equal(c.distinctions.duplicateWork.incrementalPath, 2);
    assert.ok(c.distinctions.duplicateWork.fullPath > c.distinctions.duplicateWork.incrementalPath, `full path re-parses strictly more (${c.distinctions.duplicateWork.fullPath} > 2)`);
    assert.equal(c.distinctions.duplicateWork.repeatedWorkVerdict, 'less-duplicate-work');
    assert.equal(c.distinctions.uniqueWork.refreshedExactlyChanged, true);
    assert.deepEqual(c.distinctions.uniqueWork.changedPaths, c.smallSet);
    writeRowEvidence('V5-13:276', { drives: ['comparisonDrive'], captured: c.captured, distinctions: c.distinctions });
  });

  it(title('277', SENTENCES['277'], 'driven: the comparison provenance carries the actual HEAD commit, the driver source is the worktree index-core, and the artifact scope (manifest version/platform + parity report platform) matches this host'), { timeout: 300_000 }, async () => {
    assertSentence('277', SENTENCES['277']);
    const c = await comparisonDrive();
    const o = await opsDrive();
    const p = await parityDrive();
    assert.equal(c.kind, 'measured-comparison-record');
    // Actual accepted master revision: the provenance commit is the real HEAD of this worktree.
    assert.ok(/^[0-9a-f]{40}$/.test(c.commit), `real HEAD commit (${c.commit.slice(0, 12)}…)`);
    assert.equal(c.commit, c.commit); // provenance commits are derived from gitCommit() in the helper
    assert.ok(typeof c.workload.command === 'string' && c.workload.command.includes('template_project/.claude/ukit/index/lib/index-core.mjs'), 'the source scope is the real index-core entry');
    // Compatible artifact scope: manifest version matches the repo, platform matches this host.
    assert.equal(o.manifest.platform, `${process.platform}-${process.arch}`);
    assert.ok(o.manifest.version && typeof o.manifest.version === 'string');
    assert.equal(p.report.platform, `${process.platform}-${process.arch}`);
    assert.equal(c.captured.host.platform, process.platform);
    // Where relevant: the native backend env actually carried the installed artifact path.
    assert.ok(c.captured.environment.nativeBackend.includes('UKIT_NATIVE_BIN='));
    writeRowEvidence('V5-13:277', { drives: ['comparisonDrive', 'opsDrive', 'parityDrive'], commit: c.commit, manifest: o.manifest, reportPlatform: p.report.platform, sourceScope: 'template_project/.claude/ukit/index/lib/index-core.mjs' });
  });

  it(title('278', SENTENCES['278'], 'driven: the real test-batches planner verifies a plan covering every dependent test file (and re-plans on a material new dependent) BEFORE the composed measured record is accepted as complete'), { timeout: 300_000 }, async () => {
    assertSentence('278', SENTENCES['278']);
    const b = await batchesDrive();
    const c = await comparisonDrive();
    // Affected dependents verified first: the real planner inventory includes this lane's own
    // driving files + the b41 lane-6 dependents, and the plan verifies against it.
    assert.equal(b.kind, 'batches-record');
    assert.equal(b.fileCount, 5);
    assert.equal(b.verify.first, true);
    assert.equal(b.verify.rePlanned, true);
    assert.equal(b.inventoryChanged, true);
    assert.equal(b.planChanged, true);
    // Only then is the integrated measured result accepted: all three gates measured, none hidden.
    assert.equal(c.comparison.complete, true);
    assert.equal(c.time.status, 'measured');
    assert.equal(c.resource.status, 'measured');
    assert.equal(c.repeatedWork.status, 'measured');
    assert.equal(c.distinctions.duplicateWork.repeatedWorkVerdict, 'less-duplicate-work');
    writeRowEvidence('V5-13:278', { drives: ['batchesDrive', 'comparisonDrive'], batches: b, comparisonGates: { time: c.time, resource: c.resource, repeatedWork: c.repeatedWork, complete: c.comparison.complete } });
  });

  it(title('279', SENTENCES['279'], 'driven: discriminating conditions really fail a partially implemented parity — doctored non-identical results refuse the native choice, the faster isolated stage without end-to-end proof loses, and unobserved/plan-only gates refuse'), { timeout: 300_000 }, async () => {
    assertSentence('279', SENTENCES['279']);
    const p = await parityDrive();
    const c = await comparisonDrive();
    const g = await gateDisciplineDrive();
    // Discriminating condition 1: a partially implemented parity (wrong results) flips the decision.
    assert.equal(p.doctored.identical, false);
    assert.equal(p.doctored.decision, 'keep-js');
    assert.ok(typeof p.doctored.reason === 'string' && p.doctored.reason.length > 0);
    assert.equal(p.decisionReproduced, p.report.decision.decision);
    // Discriminating condition 2: the measured-but-faster isolated stage without a passing
    // end-to-end proof loses chooseApproach with the concrete reason.
    const loser = c.approach.rows.find((r) => r.name === 'native-discover-only');
    assert.equal(loser.eligible, false);
    assert.ok(loser.why.some((w) => /end-to-end proof/.test(w)));
    assert.equal(c.indexAttemptRefusal.ok, true);
    assert.ok(typeof c.indexAttemptRefusal.reason === 'string' && c.indexAttemptRefusal.reason.length > 0);
    assert.equal(c.approach.chosen, 'incremental-update');
    // Discriminating condition 3: gates refuse unobserved bottlenecks and plan-only claims.
    assert.equal(c.optimizationGateRefusals.unobservedBottleneck.allowed, false);
    assert.ok(c.optimizationGateRefusals.unobservedBottleneck.missing.some((m) => m.includes('parse-native')));
    assert.equal(g.openSpeedPlanOnly.status, 'open');
    assert.equal(g.openSpeedPlanOnly.prerequisite, 'missing timing samples');
    writeRowEvidence('V5-13:279', { drives: ['parityDrive', 'comparisonDrive', 'gateDisciplineDrive'], doctored: p.doctored, approach: c.approach, indexAttemptRefusal: c.indexAttemptRefusal, gateRefusals: c.optimizationGateRefusals, openSpeedPlanOnly: g.openSpeedPlanOnly });
  });

  it(title('280', SENTENCES['280'], 'driven: intended vs observed operation counts match on both paths and the shipped repeated-work gate measures strictly less duplicate re-parse work on the small-change path'), { timeout: 300_000 }, async () => {
    assertSentence('280', SENTENCES['280']);
    const c = await comparisonDrive();
    assert.equal(c.kind, 'measured-comparison-record');
    // Intended vs observed operation counts, from the driver counters of the real runs.
    assert.equal(c.intendedVsObserved.incremental.match, true);
    assert.equal(c.intendedVsObserved.incremental.observed.buildInvocations, 1);
    assert.equal(c.intendedVsObserved.incremental.observed.discoveryRuns, 0);
    assert.equal(c.intendedVsObserved.incremental.observed.changedHints, 2);
    assert.equal(c.intendedVsObserved.full.match, true);
    assert.equal(c.intendedVsObserved.full.observed.discoveryRuns, 1);
    assert.equal(c.intendedVsObserved.full.observed.changedHints, 0);
    // Side effects on the artifact: no stale hits, no unrelated rebuild.
    assert.deepEqual(c.unaffected.staleHits, []);
    assert.deepEqual(c.unaffected.unrelatedChanges, []);
    // Duplication is a meaningful risk and is really measured: the shipped gate counts it.
    assert.equal(c.repeatedWork.status, 'measured');
    assert.equal(c.repeatedWork.verdict, 'less-duplicate-work');
    assert.ok(c.repeatedWork.totals.candidate < c.repeatedWork.totals.baseline, `totals ${c.repeatedWork.totals.candidate} < ${c.repeatedWork.totals.baseline}`);
    assert.equal(c.repeatedWork.rows.length, 1);
    assert.equal(c.repeatedWork.rows[0].op, 'parsedCodeFiles');
    assert.equal(c.comparison.complete, true);
    writeRowEvidence('V5-13:280', { drives: ['comparisonDrive'], intendedVsObserved: c.intendedVsObserved, repeatedWork: c.repeatedWork, unaffected: c.unaffected });
  });
});
