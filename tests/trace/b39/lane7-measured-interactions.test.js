// @test-serial: it compares measured times
// @test-size medium
// b39 lane 7 — measured comparisons (owner turns / no-progress workstream), V5-12 rows
// 361/364/368/369. Every case drives the REAL feedback lane (src/cli/commands/feedback.js
// runFeedback) over a fixture task pair: the expected observation pre-registered before the output
// is inspected, the counted before/after owner-turns + duplicate-operation record, one repeated
// error scenario reproduced before and after the corrective change, and the preserved relevant
// behaviors verified on the record.
import { describe, it, afterAll } from 'vitest';
import {
  title, expectRowIdentity, expectGapTie, teardownLane7Drives, interactionsDrive,
} from './helpers-lane7.js';

const L = 'b39 lane7 interactions';

afterAll(teardownLane7Drives);

describe('b39 lane7 — measured comparisons: V5-12 owner turns / no-progress workstream', () => {
  it(title('361', 'driven: counted before/after record over the real feedback lane on a fixture task pair — owner turns and outcome records counted from the real disk rows per task, and the duplicate-operation count from a real replayed correction (exactly one replay counted)'), { timeout: 300_000 }, async () => {
    expectRowIdentity('361', title('361', 'driven: counted before/after record over the real feedback lane on a fixture task pair — owner turns and outcome records counted from the real disk rows per task, and the duplicate-operation count from a real replayed correction (exactly one replay counted)'), L);
    expectGapTie('361', L);
    const d = await interactionsDrive();
    const c = d.countedRecord;
    if (c.before.manualRows !== 1 || c.before.outcomeRecords !== 1) throw new Error(`the before record is not the real single-interaction state: ${JSON.stringify(c.before)}`);
    if (c.after.manualRows !== 2 || c.after.outcomeRecords !== 2) throw new Error(`the after record is not the real two-interaction state: ${JSON.stringify(c.after)}`);
    if (c.deltas.manualRows !== 1 || c.deltas.outcomeRecords !== 1) throw new Error(`the second equivalent task did not add exactly one interaction per lane: ${JSON.stringify(c.deltas)}`);
    if (c.before.target !== 'src/feature-a.js' || c.after.target !== 'src/feature-b.js') throw new Error(`the task pair did not really run on both fixtures: ${JSON.stringify({ before: c.before.target, after: c.after.target })}`);
    if (c.duplicateOperations !== 1) throw new Error(`the duplicate-operation counter is not the real replay count: ${c.duplicateOperations}`);
    if (!c.duplicateCounterBasis.includes('identical text+target')) throw new Error(`the counter basis is not the real disk basis: ${c.duplicateCounterBasis}`);
    if (c.fewerDuplicateOperationsWhenDeduped !== true) throw new Error('the deduped task pair did not show fewer duplicate operations on the counted record');
    if (c.row.status !== 'measured' || !(c.row.baseline.value === 1) || !(c.row.candidate.value === 2)) throw new Error(`the before/after owner-turns row is not measured: ${JSON.stringify(c.row)}`);
    if (d.countersConsistent !== true) throw new Error('the manual-row and outcome-record counters diverge on the real lane');
  });

  it(title('364', 'driven: one repeated error scenario reproduced before and after — the unknown-flag feedback call errors twice in a row on the real lane writing nothing, then the same correction records on the fixed path after the corrective change (drop the bad flag)'), { timeout: 300_000 }, async () => {
    expectRowIdentity('364', title('364', 'driven: one repeated error scenario reproduced before and after — the unknown-flag feedback call errors twice in a row on the real lane writing nothing, then the same correction records on the fixed path after the corrective change (drop the bad flag)'), L);
    expectGapTie('364', L);
    const d = await interactionsDrive();
    const r = d.repeatedError;
    if (!r.scenario.includes('--bogus-flag')) throw new Error(`the repeated error scenario is not named: ${r.scenario}`);
    if (r.before.replays.length !== 2) throw new Error(`the scenario was not reproduced twice before the change: ${r.before.replays.length}`);
    if (r.before.reproducedBothTimes !== true) throw new Error(`the error did not repeat on the old path: ${JSON.stringify(r.before.replays)}`);
    if (r.before.replays.some((x) => x.exitCode === 0)) throw new Error(`an error replay exited clean: ${JSON.stringify(r.before.replays)}`);
    if (r.before.wroteNothing !== true) throw new Error(`an error replay wrote to the real lane: ${JSON.stringify(r.before.replays)}`);
    if (r.after.run.status !== 'ok' || !(r.after.run.manualRowsWritten === 1) || !(r.after.run.outcomesWritten === 1)) throw new Error(`the fixed path did not really record after the corrective change: ${JSON.stringify(r.after.run)}`);
    if (!r.after.fixedBy.includes('unknown flag')) throw new Error(`the corrective change is not named: ${r.after.fixedBy}`);
    if (r.bothRunsRecorded !== true) throw new Error('the before/after runs are not both on the record');
  });

  it(title('368', 'driven: expected observation pre-registered before the output is inspected — the task-A expectation (rows, target, rejected user-correction verdicts) is registered first, the real output then matches it, and a deliberately wrong expectation fails the same predicate'), { timeout: 300_000 }, async () => {
    expectRowIdentity('368', title('368', 'driven: expected observation pre-registered before the output is inspected — the task-A expectation (rows, target, rejected user-correction verdicts) is registered first, the real output then matches it, and a deliberately wrong expectation fails the same predicate'), L);
    expectGapTie('368', L);
    const d = await interactionsDrive();
    const e = d.expectedObservation;
    if (e.preRegistered.registeredBeforeRun !== true) throw new Error('the expectation was not registered before the run output was inspected');
    if (e.preRegistered.manualRows !== 1 || e.preRegistered.outcomeRecords !== 1) throw new Error(`the pre-registered expectation is not the concrete task-A shape: ${JSON.stringify(e.preRegistered)}`);
    if (e.preRegistered.target !== 'src/feature-a.js') throw new Error(`the pre-registered target is not the real fixture task: ${e.preRegistered.target}`);
    if (e.preRegistered.verdict !== 'rejected' || e.preRegistered.kind !== 'user-correction' || e.preRegistered.source !== 'ukit-feedback') throw new Error(`the pre-registered outcome shape is not the real contract: ${JSON.stringify(e.preRegistered)}`);
    if (e.matched !== true) throw new Error('the observed output did not match the pre-registered expectation');
    if (e.wrongExpectationFails !== true) throw new Error('the expectation predicate has no teeth: a wrong pre-registered count did not fail it');
    if (d.outcomePayload.verdict !== 'rejected' || d.outcomePayload.kind !== 'user-correction') throw new Error(`the observed outcome shape is not the real contract: ${JSON.stringify(d.outcomePayload)}`);
  });

  it(title('369', 'driven: preserved relevant behavior on the record — the feedback text never leaks into a provider-side payload, every manual row names its real task target, the outcome keeps the rejected user-correction shape, and the sessionId envelope join survives'), { timeout: 300_000 }, async () => {
    expectRowIdentity('369', title('369', 'driven: preserved relevant behavior on the record — the feedback text never leaks into a provider-side payload, every manual row names its real task target, the outcome keeps the rejected user-correction shape, and the sessionId envelope join survives'), L);
    expectGapTie('369', L);
    const d = await interactionsDrive();
    if (!Array.isArray(d.preserved) || d.preserved.length !== 4) throw new Error(`the preserved-behavior list is not the real four checks: ${d.preserved.length}`);
    for (const p of d.preserved) {
      if (p.verified !== true) throw new Error(`a preserved relevant behavior failed on the record: ${JSON.stringify(p)}`);
      if (!p.behavior || p.behavior.length < 20) throw new Error(`a preserved behavior is not concrete: ${p.behavior}`);
    }
    if (!d.preserved[0].behavior.includes('never leaks')) throw new Error(`the no-leak behavior is not on the record: ${d.preserved[0].behavior}`);
    if (!d.preserved[3].behavior.includes('sessionId')) throw new Error(`the envelope-join behavior is not on the record: ${d.preserved[3].behavior}`);
    // The preserved targets come from the real manual rows of the real lane.
    if (!d.manualTargets.every((t) => t === null || /^src\/feature-[ab]\.js$/.test(t))) throw new Error(`a manual row names a foreign target: ${JSON.stringify(d.manualTargets)}`);
    if (d.manualTargets.filter(Boolean).length < 4) throw new Error(`the real lane did not record the target-bearing rows: ${JSON.stringify(d.manualTargets)}`);
  });
});
