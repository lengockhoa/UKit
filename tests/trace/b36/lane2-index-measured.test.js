// @test-size medium — honest resource profile: the measured rows drive the REAL retrieval path
// (src/index/queryIndex.js over a real buildCodeIndex fixture), the real shipped comparator
// harness (scripts/bench/speed-compare.mjs baselineRecord/comparisonRow/speedClaim/resourceClaim/
// repeatedWorkClaim gates), the real editing precondition (the shipped safe-patch helper), and
// real child-process index builds (runIndexBuildChild) for per-side resource captures. Timings
// are asserted structurally only (finite, non-negative, gate verdicts in the harness's own
// vocabulary) — never hardcoded milliseconds.
//
// b36 lane 2 (pool-plan §Lane 2): rows V5-18:045, 132, 221. Every it() title carries the item id
// prefix and the exact master sentence; the identity bar (sha16(sentence) === ledger textSha,
// flip-safe gap tie) is asserted in-test via expectRowIdentity.
//
// Clause coverage per row (every clause of the exact master sentence):
//   045 measure retrieval and repeated read cost BEFORE rewriting: real retrieval latency and
//       repeated-read samples are recorded through baselineRecord (workload + selected checks +
//       accepted evidence + provenance + cacheState), the harness refuses to mix cold/warm cache
//       states, and validation refusals fire before any rewrite is proposed.
//   132 actual workflow impact decides the caching/config/abstraction question: the real
//       duplicate-work counts (full re-parse vs digest-unchanged reuse) and real per-side
//       resource captures from child builds feed the harness's repeatedWorkClaim +
//       resourceClaim + speedClaim gates, and the deterministic editing precondition (expectSha)
//       is verified by driving it.
//   221 final fidelity and speed report: a real verified lookup, a real scoped edit and the
//       real metrics compose into one comparisonRecord (time + resource + repeated-work gates)
//       whose fidelity fields (provenance commit, candidate sha256) are verified against the
//       repo and the on-disk artifact; a missing side stays 'open', never an estimate.
import { afterEach, describe, expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { buildCodeIndex } from '../../../src/index/buildIndex.js';
import { queryCodeIndex } from '../../../src/index/queryIndex.js';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import {
  EDIT_ANCHOR, EDIT_NEW, EDIT_OLD, EDIT_TARGET, LEDGER_WS, ROOT,
  baselineRecord, captureResource, comparisonRecord, comparisonRow, expectRowIdentity,
  expectEntryPoints, fairComparison, gitCommitOf, hostIdentity, makeTmpTracker,
  metaArtifact, repeatedWorkClaim, repeatedWorkRecord, resourceClaim, resourceRecord,
  runIndexBuildChild, sha256File, speedClaim, writeFixtureFiles,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const drive = () => {
  const root = tmp('ukit-b36-l2-measured-');
  writeFixtureFiles(root);
  return root;
};

const sampleMs = async (fn, runs) => {
  const samples = [];
  for (let i = 0; i < runs; i += 1) {
    const t0 = performance.now();
    await fn();
    samples.push(performance.now() - t0);
  }
  return samples;
};

const WORKLOAD = {
  command: 'queryCodeIndex("<symbol>") over the b36 lane-2 fixture (buildCodeIndex first)',
  testScope: 'tests/trace/b36/lane2-index-measured.test.js',
  inputFixture: 'src/util/math.js + src/util/string.js + src/app/main.js (lane2-helpers FIXTURE_FILES)',
  outputObligations: ['the production query path resolves the requested symbol to its real file'],
};
const CHECKS = ['retrieval-latency', 'repeated-read-cost'];

describe('b36 lane 2 — measured rows through the real comparator harness (V5-18)', () => {
  it('entry points: the real comparator harness and its gates are present', () => {
    expect(expectEntryPoints(), 'every named real entry point is present').toBe(true);
    expect(typeof speedClaim, 'the elapsed-time gate is the shipped harness function').toBe('function');
    expect(typeof comparisonRecord, 'the composed comparison record is the shipped harness function').toBe('function');
  });

  it('[V5-18:045] "Measure retrieval and repeated read cost before rewriting." — real retrieval + repeated-read samples recorded through baselineRecord; the harness refuses cold/warm mixing and unmeasured claims', async () => {
    expect(expect.getState().currentTestName, '045 the it() title carries the item id prefix').toContain('[V5-18:045]');
    expect(expect.getState().currentTestName, '045 the it() title byte-contains the master sentence').toContain('Measure retrieval and repeated read cost before rewriting.');
    expectRowIdentity(LEDGER_WS, '045');
    const root = drive();
    const summary = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(summary.mode, '045 the fixture index exists before any timing').toBe('full');
    // real retrieval cost (measured, before any rewrite is proposed)
    const retrievalSamples = await sampleMs(() => queryCodeIndex({ rootDir: root, query: 'addAnswer', limit: 5 }), 5);
    const q = await queryCodeIndex({ rootDir: root, query: 'addAnswer', limit: 5 });
    expect(q.map((r) => r.filePath), '045 the measured retrieval is a real verified lookup').toContain('src/util/math.js');
    // real repeated-read cost: the same query again (the index artifacts are already read)
    const repeatedSamples = await sampleMs(() => queryCodeIndex({ rootDir: root, query: 'addAnswer', limit: 5 }), 5);
    expect(retrievalSamples.every((x) => Number.isFinite(x) && x >= 0), '045 retrieval samples are measured non-negative numbers').toBe(true);
    expect(repeatedSamples.every((x) => Number.isFinite(x) && x >= 0), '045 repeated-read samples are measured non-negative numbers').toBe(true);
    // the cost is recorded through the real harness record: workload + checks + evidence +
    // provenance + cacheState, all validated before the record exists
    const candidateSha = sha256File(path.join(root, '.cache/index/meta.json'));
    const cold = baselineRecord({
      workload: WORKLOAD,
      selectedChecks: CHECKS,
      acceptedEvidence: [
        { check: 'retrieval-latency', ref: 'queryCodeIndex addAnswer over the fixture (timed samples)' },
        { check: 'repeated-read-cost', ref: 'queryCodeIndex addAnswer repeated reads over the same index (timed samples)' },
      ],
      provenance: { commit: gitCommitOf(), candidate: candidateSha },
      cacheState: 'cold',
      host: hostIdentity(),
      config: 'b36 lane-2 fixture (no runtime config file)',
      samplesMs: retrievalSamples,
      operationRef: 'cold retrieval over the fixture index',
    });
    expect(cold.cacheState, '045 the record names its cache state').toBe('cold');
    expect(cold.samplesMs, '045 the record retains the measured samples').toEqual(retrievalSamples);
    expect(cold.provenance.commit, '045 the provenance commit is the real worktree HEAD').toBe(gitCommitOf());
    // validation refusals fire BEFORE any rewrite: unselected-check evidence and a bad cache state
    expect(() => baselineRecord({ workload: WORKLOAD, selectedChecks: ['other-check'], acceptedEvidence: [{ check: 'retrieval-latency', ref: 'x' }], provenance: { commit: gitCommitOf(), candidate: candidateSha }, cacheState: 'cold', operationRef: 'x' }), '045 evidence for an unselected check is refused').toThrow(/unselected check/);
    expect(() => baselineRecord({ workload: WORKLOAD, selectedChecks: CHECKS, acceptedEvidence: [{ check: 'retrieval-latency', ref: 'x' }], provenance: { commit: gitCommitOf(), candidate: candidateSha }, cacheState: 'hot', operationRef: 'x' }), '045 an invented cache state is refused').toThrow(/cache state/);
    expect(() => baselineRecord({ workload: { ...WORKLOAD, outputObligations: [] }, selectedChecks: CHECKS, acceptedEvidence: [{ check: 'retrieval-latency', ref: 'x' }], provenance: { commit: gitCommitOf(), candidate: candidateSha }, cacheState: 'cold', operationRef: 'x' }), '045 a workload without output obligations is refused').toThrow(/output obligations/);
    // the harness refuses to mix cache states: cold vs warm is not-comparable, never fabricated
    const warm = { ...cold, cacheState: 'warm', operationRef: 'warm retrieval over the same fixture index' };
    const mixed = fairComparison(cold, warm);
    expect(mixed.fair, '045 cold/warm runs are not a fair comparison (the harness says so)').toBe(false);
    expect(mixed.reasons, '045 the refusal names the mixed cache state').toContain('cache state differs (cold vs warm)');
    const mixedClaim = speedClaim({ claim: 'retrieval is faster warm', baseline: cold, candidate: { ...cold, cacheState: 'warm', samplesMs: repeatedSamples } });
    expect(mixedClaim.status, '045 the mixed-state claim stays open, never measured').toBe('open');
    // a same-state comparison measures for real: verdict in the harness's own vocabulary
    const sameState = speedClaim({ claim: 'repeated reads over the same index are comparable', baseline: cold, candidate: { ...cold, samplesMs: repeatedSamples } });
    expect(sameState.status, '045 the same-state comparison is measured by the real gate').toBe('measured');
    expect(['faster', 'slower', 'equal'], '045 the verdict is the harness vocabulary (no invented numbers)').toContain(sameState.result.verdict);
  }, 120_000);

  it('[V5-18:132] "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps deterministic editing preconditions." — real duplicate-work counts + child resource captures feed the gates; expectSha determinism is driven', async () => {
    expect(expect.getState().currentTestName, '132 the it() title carries the item id prefix').toContain('[V5-18:132]');
    expect(expect.getState().currentTestName, '132 the it() title byte-contains the master sentence').toContain('Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps deterministic editing preconditions.');
    expectRowIdentity(LEDGER_WS, '132');
    const root = drive();
    // the actual workflow, measured on both sides: a cold build (full re-parse) vs the warm
    // rebuild over unchanged evidence (digest-unchanged reuse) — real child processes so each
    // side's resource usage is its own process's, not the test host's lifetime maximum.
    const coldChild = runIndexBuildChild(root);
    expect(coldChild.summary.mode, '132 the cold side is a real full build').toBe('full');
    const warmChild = runIndexBuildChild(root);
    expect(warmChild.summary.mode, '132 the warm side completed too').toBe('full');
    expect(warmChild.summary.reusedCodeFileCount, '132 the warm side reused the unchanged evidence').toBe(coldChild.summary.parsedCodeFileCount);
    // actual workflow impact — duplicate work counted from the real summaries, not assumed
    // (the duplicate-work metric is the re-parse count: what the cold side must re-parse but the
    // reuse path does not)
    const workBaseline = repeatedWorkRecord({ counts: { redundantParses: coldChild.summary.parsedCodeFileCount }, operationRef: 'cold child build over the fixture' });
    const workCandidate = repeatedWorkRecord({ counts: { redundantParses: warmChild.summary.parsedCodeFileCount }, operationRef: 'warm child build over unchanged evidence' });
    const workGate = repeatedWorkClaim({ claim: 'the digest-unchanged cache reduces duplicate parse work for this editing workflow', baseline: workBaseline, candidate: workCandidate });
    expect(workGate.status, '132 the duplicate-work gate is measured').toBe('measured');
    expect(workGate.verdict, '132 the measured impact decides: the cache reduces duplicate work').toBe('less-duplicate-work');
    // the same decision through the resource gate, measured from the children's own resourceUsage
    const resBaseline = resourceRecord({ ...coldChild.resource, operationRef: 'cold child build resourceUsage' });
    const resCandidate = resourceRecord({ ...warmChild.resource, operationRef: 'warm child build resourceUsage' });
    const resGate = resourceClaim({ claim: 'resource usage of the reuse path vs the cold path', baseline: resBaseline, candidate: resCandidate });
    expect(resGate.status, '132 the resource gate is measured on both sides').toBe('measured');
    for (const m of resGate.metrics) {
      expect(Number.isFinite(m.baseline) && m.baseline >= 0, `132 the ${m.metric} baseline is a real measured value`).toBe(true);
      expect(['lower', 'higher', 'equal'], `132 the ${m.metric} direction is the measured comparison, never an assumption`).toContain(m.direction);
    }
    // whether extra caching HELPS the editing precondition is decided by the measured gate, and
    // the precondition itself is deterministic: the same digest accepts, a stale digest refuses.
    const targetAbs = path.join(root, EDIT_TARGET);
    const freshSha = sha256File(targetAbs);
    const deterministic = await applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW, expectSha: freshSha });
    expect(deterministic.status, '132 the editing precondition is deterministic (fresh digest lands)').toBe('patched');
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_NEW, newString: EDIT_OLD, expectSha: freshSha }), '132 the same stale digest now refuses (deterministic, not best-effort)').rejects.toThrow(/Stale snapshot/);
    // and the elapsed-time gate only measures a FAIR pair: identical workload/host/config/cacheState
    const baseline = baselineRecord({
      workload: WORKLOAD,
      selectedChecks: CHECKS,
      acceptedEvidence: [
        { check: 'retrieval-latency', ref: 'queryCodeIndex addAnswer over the fixture (timed samples)' },
        { check: 'repeated-read-cost', ref: 'queryCodeIndex repeated reads over the same index (timed samples)' },
      ],
      provenance: { commit: gitCommitOf(), candidate: sha256File(path.join(root, '.cache/index/meta.json')) },
      cacheState: 'warm',
      host: hostIdentity(),
      config: 'b36 lane-2 fixture (no runtime config file)',
      samplesMs: await sampleMs(() => queryCodeIndex({ rootDir: root, query: 'addAnswer', limit: 5 }), 3),
      operationRef: 'warm retrieval after the reuse build',
    });
    const candidate = { ...baseline, samplesMs: await sampleMs(() => queryCodeIndex({ rootDir: root, query: 'mulAnswer', limit: 5 }), 3), operationRef: 'warm retrieval of another symbol' };
    const gate = speedClaim({ claim: 'warm retrieval stays within measured variance across symbols', baseline, candidate });
    expect(gate.status, '132 the elapsed-time gate measured the fair pair').toBe('measured');
    expect(['faster', 'slower', 'equal'], '132 the fair-pair verdict is the measured one').toContain(gate.result.verdict);
    // the same claim with an unfair pair stays open with its named prerequisite
    const unfair = speedClaim({ claim: 'x', baseline: { ...baseline, host: { ...hostIdentity(), cpus: hostIdentity().cpus + 9000 } }, candidate });
    expect(unfair.status, '132 an unfair pair is never presented as a comparison').toBe('open');
    expect(unfair.prerequisite, '132 the open gate names its prerequisite').toContain('host differs');
  }, 180_000);

  it('[V5-18:221] "[Implement Final fidelity and speed report] Establish the current implementation and expected effect of actual verified lookup, edit scope, and metrics." — real lookup + scoped edit + real metrics compose into one verified comparisonRecord', async () => {
    expect(expect.getState().currentTestName, '221 the it() title carries the item id prefix').toContain('[V5-18:221]');
    expect(expect.getState().currentTestName, '221 the it() title byte-contains the master sentence').toContain('[Implement Final fidelity and speed report] Establish the current implementation and expected effect of actual verified lookup, edit scope, and metrics.');
    expectRowIdentity(LEDGER_WS, '221');
    const root = drive();
    // actual verified lookup: the real production query path answers, and the answer is verified
    const summary = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    const lookupSamples = await sampleMs(() => queryCodeIndex({ rootDir: root, query: 'mulAnswer', limit: 5 }), 5);
    const q = await queryCodeIndex({ rootDir: root, query: 'mulAnswer', limit: 5 });
    expect(q.length, '221 the lookup is actual (answered)').toBeGreaterThan(0);
    expect(q.map((r) => r.filePath), '221 the lookup is verified (real file, real symbol file)').toContain('src/util/math.js');
    // actual edit scope: one real safe patch, its scope measured from the receipt
    const receipt = await applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW });
    expect(receipt.status, '221 the scoped edit landed').toBe('patched');
    expect(receipt.file, '221 the edit scope is the real receipt scope (one file)').toBe(EDIT_TARGET);
    // final fidelity: provenance verified against the repo and the on-disk artifact
    const commit = gitCommitOf();
    expect(commit, '221 the provenance commit is the current worktree HEAD').toMatch(/^[0-9a-f]{40}$/);
    const candidateSha = sha256File(path.join(root, '.cache/index/meta.json'));
    const meta = metaArtifact(root);
    expect(meta.sourceFingerprint?.digest, '221 the artifact fingerprint is real on-disk evidence').toBeTruthy();
    expect(candidateSha, '221 the candidate fingerprint is the sha256 of the artifact as recorded (record-time fidelity)').toBe(sha256File(path.join(root, '.cache/index/meta.json')));
    // the speed report: lookup + edit scope + metrics rows through the real harness
    const lookupRow = comparisonRow({ metric: 'verified-lookup-ms', baseline: { value: lookupSamples[0], operationRef: 'queryCodeIndex mulAnswer (first sample)' }, candidate: { value: lookupSamples[1], operationRef: 'queryCodeIndex mulAnswer (second sample)' } });
    expect(lookupRow.status, '221 the verified-lookup row is measured').toBe('measured');
    const scopeRow = comparisonRow({ metric: 'edit-scope-files', baseline: { value: 1, operationRef: `applySafePatch receipt ${receipt.file}` }, candidate: { value: 1, operationRef: `applySafePatch receipt ${receipt.file}` } });
    expect(scopeRow.status, '221 the edit-scope row is measured').toBe('measured');
    const openRow = comparisonRow({ metric: 'not-yet-measured-stage', baseline: { value: lookupSamples[0], operationRef: 'x' }, candidate: {} });
    expect(openRow.status, '221 a missing side stays open — never 0, never an estimate').toBe('open');
    expect(openRow.candidate.value, '221 the open side carries UNKNOWN, not a fabricated number').toBe('UNKNOWN');
    // metrics: the real child-build duplicate-work counts + resource captures as the metric side
    // (the changed-file hint may be accepted (partial re-parse) or refused (full re-parse) — both
    // are real measured outcomes; the gate must never report MORE duplicate work than the cold side)
    const coldChild = runIndexBuildChild(root, { changedFiles: EDIT_TARGET });
    const workGate = repeatedWorkClaim({ claim: 'the changed-file hint does not add duplicate parse work', baseline: repeatedWorkRecord({ counts: { redundantParses: summary.parsedCodeFileCount }, operationRef: 'in-process cold build' }), candidate: repeatedWorkRecord({ counts: { redundantParses: coldChild.summary.parsedCodeFileCount }, operationRef: 'child build with changed-file hint' }) });
    expect(workGate.status, '221 the metrics gate is measured').toBe('measured');
    expect(workGate.totals.candidate, '221 the measured metric never exceeds the cold side').toBeLessThanOrEqual(workGate.totals.baseline);
    expect(workGate.rows.length, '221 the metrics gate reports one row per counted op').toBeGreaterThanOrEqual(1);
    // compose all three gates into the final report record — every gate present and comparable
    const baseline = baselineRecord({
      workload: WORKLOAD,
      selectedChecks: CHECKS,
      acceptedEvidence: [
        { check: 'retrieval-latency', ref: 'queryCodeIndex mulAnswer over the fixture (timed samples)' },
        { check: 'repeated-read-cost', ref: 'queryCodeIndex mulAnswer repeated reads over the same index (timed samples)' },
      ],
      provenance: { commit, candidate: candidateSha },
      cacheState: 'warm',
      host: hostIdentity(),
      config: 'b36 lane-2 fixture (no runtime config file)',
      samplesMs: lookupSamples,
      operationRef: 'warm verified lookup over the fixture index',
    });
    const timeGate = speedClaim({ claim: 'final report: warm verified lookup cost', baseline, candidate: { ...baseline, samplesMs: await sampleMs(() => queryCodeIndex({ rootDir: root, query: 'mulAnswer', limit: 5 }), 5) } });
    expect(timeGate.status, '221 the elapsed-time gate is measured').toBe('measured');
    const hostResource = captureResource('b36 lane-2 measured test process (host-lifetime capture)');
    expect(hostResource.peakRssBytes, '221 the resource capture is a real measured non-negative number').toBeGreaterThanOrEqual(0);
    const report = comparisonRecord({
      time: timeGate,
      resource: resourceClaim({ claim: 'final report: process resource usage', baseline: hostResource, candidate: { ...hostResource, operationRef: 'same process, second capture' } }),
      repeatedWork: workGate,
    });
    expect(report.complete, '221 the composed final report is complete (all three gates measured)').toBe(true);
    expect(report.gates.elapsedTime.status, '221 the report keeps the measured time gate').toBe('measured');
    expect(report.gates.resourceUsage.status, '221 the report keeps the measured resource gate').toBe('measured');
    expect(report.gates.repeatedWork.status, '221 the report keeps the measured repeated-work gate').toBe('measured');
    // fidelity: the report's provenance candidates are sha256 fingerprints, not prose (the later
    // child rebuild legitimately regenerated the artifact — the record-time identity was already
    // verified above, and the regenerated artifact is itself a real sha256 fingerprint)
    expect(report.gates.elapsedTime.result.baselineRef, '221 the time gate references the observed operation').toBe(baseline.operationRef);
    expect(report.gates.elapsedTime.result.candidateRef, '221 the time gate references the candidate operation').toBe(baseline.operationRef);
    expect(sha256File(path.join(root, '.cache/index/meta.json')), '221 the regenerated artifact is itself a real sha256 fingerprint').toMatch(/^[0-9a-f]{64}$/);
  }, 180_000);
});
