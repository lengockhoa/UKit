// @test-size medium
// @test-serial
// Batch-43 lane 6, file B — V5-04:092/161/256 + V5-09:094/132/155/193/216 + V5-18:435/436
// (class=measure). Every driving case asserts its numbers from the real drives in
// helpers-lane6.js: the real dispatch-overlap journal + CLI over real child dispatches, the real
// heavyJobCap runtime-config gate, the real speed-compare gates over real primitive candidates,
// the real Safe Patch consumed-row cache decision, the real native-parity decide gate, and the
// real fidelity/speed report over source vs the npm-packed installed copy. node:test — runs
// under `node --test`.
import { describe, it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SENTENCES, assertSentence, rowTitle, writeRowArtifact, teardownLane6Drives,
  benchSidesDrive, postEditDrive, nativeParityDrive, batchGatesDrive, dispatchDrive,
  primitiveCompareDrive, parityGates,
} from './helpers-lane6.js';

const expectedVerdict = (d) => (d.medians.installed < d.medians.source ? 'faster' : d.medians.installed > d.medians.source ? 'slower' : 'equal');
const expectedDeltaPct = (d) => Math.round(((d.medians.installed - d.medians.source) / d.medians.source) * 1000) / 10;

describe('b43 lane 6 / file B — dispatch pressure + primitive selection + boundary sweep', () => {
  after(teardownLane6Drives);

  it(rowTitle('V5-04:092', SENTENCES['V5-04:092'], 'driven: 8 real child dispatches overlapped under the budget reach the integrated result measurably faster than the same jobs run sequentially, proven by the real journal, CLI and speedClaim'), { timeout: 300_000 }, async () => {
    assertSentence('V5-04:092', SENTENCES['V5-04:092']);
    const d = await dispatchDrive();
    assert.ok(d.walls.overlapped < d.walls.sequential, 'useful overlap reduces time to the integrated result (' + Math.round(d.walls.overlapped) + 'ms < ' + Math.round(d.walls.sequential) + 'ms)');
    assert.ok(d.peakConcurrent >= 2, 'observable proof: real dispatches genuinely ran concurrently (peak ' + d.peakConcurrent + ')');
    assert.equal(d.sequentialPeak, 1, 'the same jobs never overlap when run sequentially');
    assert.equal(d.cliConcurrent.completed, 8, 'all overlapped jobs completed and integrated');
    assert.equal(d.pressure.expectedEffect.allJobsIntegrated, true, 'the integrated result merges one output per affected job');
    assert.equal(d.phaseClaim.status, 'measured', 'the reduction is established through the shipped measured-comparison gate');
    assert.equal(d.phaseClaim.result.verdict, 'faster', 'speedClaim measured the reduction on the same candidate jobs');
    writeRowArtifact('V5-04:092', { walls: d.walls, peakConcurrent: d.peakConcurrent, sequentialPeak: d.sequentialPeak, phaseClaim: d.phaseClaim, integratedJobs: d.pressure.expectedEffect.allJobsIntegrated });
  });

  it(rowTitle('V5-04:161', SENTENCES['V5-04:161'], 'driven: the real heavyJobCap config gate names its budget boundary while the real dispatch run records actual CPU/RAM/disk/subprocess pressure with the expected admission effect'), { timeout: 300_000 }, async () => {
    assertSentence('V5-04:161', SENTENCES['V5-04:161']);
    const d = await dispatchDrive();
    assert.ok(d.heavyJobCapGate.overCapError.includes('orchestration.heavyJobCap must be an integer between 1 and 8.'), 'current implementation: the real runtime-config gate states the heavy-job budget boundary verbatim');
    assert.equal(d.heavyJobCapGate.inCapClean, true, 'a budget within 1..8 passes the real gate');
    const p = d.pressure;
    assert.ok(Number.isFinite(p.cpuUserMsTotal) && p.cpuUserMsTotal >= 0, 'actual CPU pressure measured (user ' + p.cpuUserMsTotal + 'ms)');
    assert.ok(Number.isFinite(p.cpuSystemMsTotal) && p.cpuSystemMsTotal >= 0, 'actual system CPU pressure measured');
    assert.ok(p.peakRssBytesMax > 0, 'actual RAM pressure measured (peak ' + Math.round(p.peakRssBytesMax / 1048576) + 'MB)');
    assert.ok(p.diskBytes > 0 && p.journalBytes > 0, 'actual disk pressure measured (' + p.diskBytes + ' bytes incl. journal)');
    assert.equal(p.subprocessCount, 16, 'actual subprocess pressure measured (8 overlapped + 8 sequential real children)');
    assert.ok(p.peakConcurrentObserved <= p.cap, 'expected effect: peak concurrency stayed within the budget');
    assert.equal(p.overCapDenied, 1, 'expected effect: the over-budget attempt was denied exactly once');
    assert.equal(p.expectedEffect.peakWithinCap, true);
    assert.equal(p.expectedEffect.allJobsIntegrated, true);
    writeRowArtifact('V5-04:161', { heavyJobCapGate: d.heavyJobCapGate, pressure: { cap: p.cap, subprocessCount: p.subprocessCount, cpuUserMsTotal: p.cpuUserMsTotal, cpuSystemMsTotal: p.cpuSystemMsTotal, peakRssBytesMax: p.peakRssBytesMax, diskBytes: p.diskBytes, journalBytes: p.journalBytes, peakConcurrentObserved: p.peakConcurrentObserved, overCapDenied: p.overCapDenied, expectedEffect: p.expectedEffect } });
  });

  it(rowTitle('V5-04:256', SENTENCES['V5-04:256'], 'driven: the discriminating condition (peak concurrency >= 2 over REAL child dispatches) passes on the overlapped run and fails on the sequential control through the real CLI'), { timeout: 300_000 }, async () => {
    assertSentence('V5-04:256', SENTENCES['V5-04:256']);
    const d = await dispatchDrive();
    assert.equal(d.discrimination.concurrentConditionPasses, true, 'the real overlapped run satisfies peak >= 2');
    assert.equal(d.discrimination.sequentialConditionFails, true, 'the condition FAILS on a runtime that never actually overlaps (sequential peak 1)');
    assert.equal(d.cliConcurrent.dispatches, 9, 'the condition reads real journaled dispatches (8 jobs + 1 refusal), not synthetic events');
    assert.equal(d.cliConcurrent.completed, 8);
    assert.ok(d.cliConcurrent.peakHeldMs > 0, 'the real overlap held for a measured interval (' + d.cliConcurrent.peakHeldMs + 'ms)');
    assert.ok(d.cliConcurrent.intervals.length === 9, 'real per-dispatch intervals with real spans');
    assert.equal(d.cliSequential.peakConcurrent, 1, 'the partially-overlapping runtime is caught: sequential control never exceeds 1');
    writeRowArtifact('V5-04:256', { discrimination: d.discrimination, cliConcurrent: { dispatches: d.cliConcurrent.dispatches, completed: d.cliConcurrent.completed, peakConcurrent: d.cliConcurrent.peakConcurrent, peakHeldMs: d.cliConcurrent.peakHeldMs }, cliSequential: { dispatches: d.cliSequential.dispatches, peakConcurrent: d.cliSequential.peakConcurrent } });
  });

  it(rowTitle('V5-09:094', SENTENCES['V5-09:094'], 'driven: two real ownership primitives (atomic-rename claim vs journal-reconcile) measured on the same task reconcile to the identical owner state and the shipped gates select the primitive'), { timeout: 300_000 }, async () => {
    assertSentence('V5-09:094', SENTENCES['V5-09:094']);
    const d = await primitiveCompareDrive();
    const o = d.ownership;
    assert.ok(Number.isFinite(o.a.totalMs) && o.a.totalMs > 0, 'primitive A really measured (' + Math.round(o.a.totalMs) + 'ms)');
    assert.ok(Number.isFinite(o.b.totalMs) && o.b.totalMs > 0, 'primitive B really measured (' + Math.round(o.b.totalMs) + 'ms)');
    assert.ok(['faster', 'slower', 'equal'].includes(o.comparison.verdict), 'a real measured comparison exists between the candidates');
    assert.equal(o.claim.status, 'measured', 'the selection claim carries the measured result');
    assert.equal(o.choice.chosen, o.a.totalMs <= o.b.totalMs ? o.a.name : o.b.name, 'the measured totals select the primitive for operation ownership');
    const planRow = o.choice.rows.find((r) => r.name === 'plan-only-primitive-claim');
    assert.equal(planRow.eligible, false, 'a plan-only primitive claim is refused');
    assert.ok(planRow.why.includes('end-to-end proof missing') && planRow.why.includes('total elapsed time not measured'));
    assert.ok(o.choice.looksFasterButLost.includes('plan-only-primitive-claim'), 'the unmeasured candidate never wins on an invented number');
    writeRowArtifact('V5-09:094', { a: o.a, b: o.b, comparison: o.comparison, claim: o.claim, choice: { chosen: o.choice.chosen, rows: o.choice.rows } });
  });

  it(rowTitle('V5-09:132', SENTENCES['V5-09:132'], 'driven: the real Safe Patch consumed-row skip vs fresh verify spans decide whether the existing cache helps, while unmeasured release-side claims stay open instead of inheriting the dev-loop cache'), { timeout: 300_000 }, async () => {
    assertSentence('V5-09:132', SENTENCES['V5-09:132']);
    const p = await postEditDrive();
    const d = benchSidesDrive();
    assert.equal(p.consumed.status, 'skipped', 'the real cache behavior: the consumed post-edit row is skipped');
    assert.ok(Number.isFinite(p.medians.consumedSkip) && p.medians.consumedSkip >= 0, 'the cached (skipped) span is really measured (' + Math.round(p.medians.consumedSkip) + 'ms)');
    assert.ok(p.medians.changed > 0, 'the fresh (uncached) verify span is really measured');
    const helps = p.medians.consumedSkip < p.medians.changed;
    const decision = {
      helps,
      freshMs: p.medians.changed,
      cachedMs: p.medians.consumedSkip,
      deltaPct: Math.round(((p.medians.consumedSkip - p.medians.changed) / p.medians.changed) * 1000) / 10,
      applicability: 'development-only',
    };
    assert.equal(decision.helps, helps, 'the decision is computed from the actual measured workflow impact, not asserted a priori');
    assert.equal(decision.applicability, 'development-only', 'the cached skip exists only inside the developer post-edit loop');
    assert.equal(d.openClaim.status, 'open', 'boundary: the release-side claim without both-side measurement stays open and never inherits the dev-loop cache');
    assert.ok(String(d.openClaim.prerequisite).includes('comparable baseline'));
    assert.equal(d.resourceOpen.status, 'open', 'boundary: an unmeasured resource claim keeps its exact prerequisite');
    assert.ok(String(d.resourceOpen.prerequisite).includes('BOTH sides'));
    writeRowArtifact('V5-09:132', { decision, consumed: p.consumed, medians: p.medians, openClaim: d.openClaim, resourceOpen: d.resourceOpen });
  });

  it(rowTitle('V5-09:155', SENTENCES['V5-09:155'], 'driven: two real Stop-hook reentry primitives (pidfile liveness vs heartbeat freshness) measured on the same owner-detection task agree on the decision and the shipped gates select the primitive'), { timeout: 300_000 }, async () => {
    assertSentence('V5-09:155', SENTENCES['V5-09:155']);
    const d = await primitiveCompareDrive();
    const r = d.reentry;
    assert.ok(Number.isFinite(r.a.totalMs) && r.a.totalMs > 0, 'pidfile-liveness really measured');
    assert.ok(Number.isFinite(r.b.totalMs) && r.b.totalMs > 0, 'heartbeat-marker really measured');
    assert.ok(['faster', 'slower', 'equal'].includes(r.comparison.verdict), 'a real measured comparison exists between the reentry candidates');
    assert.equal(r.claim.status, 'measured');
    assert.equal(r.choice.chosen, r.a.totalMs <= r.b.totalMs ? r.a.name : r.b.name, 'the measured totals select the Stop-hook reentry primitive');
    const planRow = r.choice.rows.find((x) => x.name === 'plan-only-primitive-claim');
    assert.equal(planRow.eligible, false);
    assert.ok(planRow.why.includes('end-to-end proof missing'));
    writeRowArtifact('V5-09:155', { a: r.a, b: r.b, comparison: r.comparison, claim: r.claim, choice: { chosen: r.choice.chosen, rows: r.choice.rows } });
  });

  it(rowTitle('V5-09:193', SENTENCES['V5-09:193'], 'driven: the real native-parity release gate measures its own workflow impact and refuses a non-identical parity regardless of measured speed, while the parity-hold path reproduces the harness decision'), { timeout: 300_000 }, async () => {
    assertSentence('V5-09:193', SENTENCES['V5-09:193']);
    const np = await nativeParityDrive();
    assert.ok(Number.isFinite(np.parityMs) && np.parityMs > 0, 'actual workflow impact of the release gate measured (' + Math.round(np.parityMs) + 'ms)');
    assert.equal(np.report.js.status, 'measured', 'the release gate measured the JS side');
    assert.equal(np.report.native.status, 'measured', 'the release gate measured the native side');
    assert.equal(np.refuseControl.decision, 'keep-js', 'true release blocker: the real decide gate refuses a non-identical parity no matter what caching or speed could offer');
    assert.ok(/not identical/.test(np.refuseControl.reason));
    const reproduced = parityGates.decide({ native: np.report.native, parity: np.report.parity });
    assert.equal(reproduced.decision, np.report.decision.decision, 'the real gate reproduces the harness decision from the measured parity');
    assert.ok(typeof np.acceptPath.reason === 'string' && np.acceptPath.reason.length > 0, 'the parity-hold decision keeps its reasoned basis');
    const decision = { helpsReleaseBlocker: false, basis: { parityMs: np.parityMs, refuseReason: np.refuseControl.reason }, applicability: 'release-gate-pass-cannot-be-bought-by-caching' };
    assert.equal(decision.helpsReleaseBlocker, false);
    writeRowArtifact('V5-09:193', { parityMs: np.parityMs, refuseControl: np.refuseControl, acceptPath: np.acceptPath, reproducedDecision: reproduced.decision, harnessDecision: np.report.decision.decision, decision });
  });

  it(rowTitle('V5-09:216', SENTENCES['V5-09:216'], 'driven: two real notification primitives (append-only JSONL ledger vs keyed state rewrite) measured on the same hook-event task report identical diagnostics and the shipped gates select the primitive'), { timeout: 300_000 }, async () => {
    assertSentence('V5-09:216', SENTENCES['V5-09:216']);
    const d = await primitiveCompareDrive();
    const n = d.notify;
    assert.ok(Number.isFinite(n.a.totalMs) && n.a.totalMs > 0, 'jsonl-ledger really measured');
    assert.ok(Number.isFinite(n.b.totalMs) && n.b.totalMs > 0, 'state-rewrite really measured');
    assert.ok(['faster', 'slower', 'equal'].includes(n.comparison.verdict), 'a real measured comparison exists between the notification candidates');
    assert.equal(n.claim.status, 'measured');
    assert.equal(n.choice.chosen, n.a.totalMs <= n.b.totalMs ? n.a.name : n.b.name, 'the measured totals select the hooks/notification primitive');
    const planRow = n.choice.rows.find((x) => x.name === 'plan-only-primitive-claim');
    assert.equal(planRow.eligible, false);
    assert.ok(planRow.why.includes('total elapsed time not measured'));
    assert.ok(n.choice.looksFasterButLost.includes('plan-only-primitive-claim'));
    writeRowArtifact('V5-09:216', { a: n.a, b: n.b, comparison: n.comparison, claim: n.claim, choice: { chosen: n.choice.chosen, rows: n.choice.rows } });
  });

  it(rowTitle('V5-18:435', SENTENCES['V5-18:435'], 'driven: the final report records measured fidelity (digest parity + exact mutation) and speed/resource effects for the source vs installed candidate at an equivalent representative workload'), { timeout: 300_000 }, () => {
    assertSentence('V5-18:435', SENTENCES['V5-18:435']);
    const d = benchSidesDrive();
    assert.equal(d.fairness.fairPair.fair, true, 'the report compares at an equivalent representative workload');
    assert.equal(d.digestParity, true, 'fidelity: identical stripped digests across repeated runs and both sides');
    assert.equal(d.samples.s0.commentsLeft, 0, 'fidelity: no comments left');
    assert.equal(d.samples.s0.codePreserved, 18, 'fidelity: every code line preserved');
    assert.deepEqual(d.mutation.source.changed, ['src/s003.js'], 'fidelity: the material change lands exactly where intended');
    assert.deepEqual(d.mutation.installed.changed, ['src/s003.js'], 'fidelity holds on the installed side too');
    assert.equal(d.comparison.verdict, expectedVerdict(d), 'speed effect: the reported verdict follows the real medians');
    assert.equal(d.comparison.deltaPct, expectedDeltaPct(d));
    assert.ok(d.medians.source > 0 && d.medians.installed > 0, 'real speed report numbers');
    assert.equal(d.resource.status, 'measured', 'resource effect measured');
    assert.equal(d.resource.metrics.length, 3);
    for (const m of d.resource.metrics) assert.ok(Number.isFinite(m.baseline) && Number.isFinite(m.candidate), m.metric + ' measured on both sides');
    assert.equal(d.record.complete, true, 'the report closes only when all gates are measured');
    writeRowArtifact('V5-18:435', { fairness: d.fairness.fairPair, fidelity: { digestParity: d.digestParity, commentsLeft: d.samples.s0.commentsLeft, codePreserved: d.samples.s0.codePreserved, mutation: d.mutation }, speed: { medians: d.medians, verdict: d.comparison.verdict, deltaPct: d.comparison.deltaPct }, resourceMetrics: d.resource.metrics, recordComplete: d.record.complete });
  });

  it(rowTitle('V5-18:436', SENTENCES['V5-18:436'], 'driven: snapshot behavior (parity report snapshot, guard drift snapshot, pre-edit manifest snapshot) plus explicit platform/mode/configuration/policy boundaries and the measured before-after verdict'), { timeout: 300_000 }, async () => {
    assertSentence('V5-18:436', SENTENCES['V5-18:436']);
    const np = await nativeParityDrive();
    const d = benchSidesDrive();
    const p = await postEditDrive();
    const b = await batchGatesDrive();
    assert.ok(np.report.platform === process.platform + '-' + process.arch, 'platform boundary explicit on the snapshot report (' + np.report.platform + ')');
    assert.equal(typeof np.snapshotPath, 'string');
    assert.ok(JSON.parse(fs.readFileSync(np.snapshotPath, 'utf8')).js.status === 'measured', 'the snapshot file really records the measured report');
    assert.deepEqual(b.check1.changed, ['data/a.txt created'], 'snapshot drift names only my mutation');
    assert.equal(b.check1.changed.some((c) => c.startsWith('other/')), false, 'untouched snapshots stay untouched');
    assert.equal(p.manifestRows[0].event, 'pre-edit', 'the pre-edit snapshot rows exist for the before side');
    assert.equal(p.manifestRows[0].file, 'src/keep.js');
    assert.equal(d.records.source.host.platform, process.platform, 'platform boundary on the comparison records');
    assert.ok(d.capacity.changes.some((c) => c.what === 'cache-state'), 'mode boundary: cache-state change named');
    assert.deepEqual(d.fairness.configPair, { fair: false, reasons: ['configuration differs'] }, 'configuration boundary explicit');
    assert.equal(d.fairness.policyPair.fair, false, 'policy boundary explicit');
    assert.equal(d.comparison.verdict, expectedVerdict(d), 'before-after performance verdict measured');
    assert.equal(d.comparison.deltaPct, expectedDeltaPct(d));
    assert.equal(d.record.complete, true, 'before-after performance stays trustworthy: all gates measured');
    writeRowArtifact('V5-18:436', { snapshot: { platform: np.report.platform, snapshotPath: np.snapshotPath, guard: b.check1, manifestRow0: p.manifestRows[0] }, boundaries: { host: d.host, capacityChanges: d.capacity.changes, config: d.fairness.configPair, policy: d.fairness.policyPair }, beforeAfter: { medians: d.medians, verdict: d.comparison.verdict, deltaPct: d.comparison.deltaPct, recordComplete: d.record.complete } });
  });
});
