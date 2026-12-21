// @test-size medium
// V5-12 lane 6 — measured comparisons, theme: suite + interactions (rows 082/084/087/104/209/307).
// Measure class: every case runs the REAL batch-runner planning gates over real inventories at the
// allowed concurrency levels, a real child-process scheduler per level, REAL slot waits (uve-slots),
// real ps sampling + RSS accumulation telemetry, and the real proof-parity / omitted-check gates.
import { afterAll, describe, it } from 'vitest';
import {
  SENTENCES, concurrencyDrive, expectGapTie, expectRowIdentity, teardownLane6Drives, title, writeArtifact,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

describe('V5-12 lane 6 — suite and interactions (measured)', () => {
  it(title('082', SENTENCES['082'], 'driven: concurrency levels 1/4/8 measured on the real child scheduler'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:082';
    expectRowIdentity('082', title('082', SENTENCES['082'], 'driven: concurrency levels 1/4/8 measured on the real child scheduler'), label);
    expectGapTie('082', label);
    const d = await concurrencyDrive();
    if (!(d.levels.join(',') === '1,4,8')) throw new Error(`082: exactly the allowed levels one, four, and eight must be tested (${d.levels.join(',')})`);
    if (!(d.hostPermits.cpus >= 1 && typeof d.hostPermits.levels[8] === 'boolean')) throw new Error(`082: where the host permits must be recorded from the real host (${JSON.stringify(d.hostPermits)})`);
    for (const level of d.levels) {
      if (!(d.samplesMs[level].length === 2 && d.levelMediansMs[level] > 0)) throw new Error(`082: level ${level} must carry real measured samples (${JSON.stringify(d.samplesMs[level])})`);
      if (!(d.counts[level].unitsProcessed === 8 && d.counts[level].subprocessSpawns === 8)) throw new Error(`082: level ${level} must really run the 8 real units (${JSON.stringify(d.counts[level])})`);
    }
    if (d.digestsEqualAcrossLevels !== true) throw new Error('082: all three levels must produce identical digests (equivalent verified outcomes)');
    writeArtifact('lane6-concurrency.json', d);
  });

  it(title('084', SENTENCES['084'], 'driven: task graph readiness measured and real slot wait from the coordinator'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:084';
    expectRowIdentity('084', title('084', SENTENCES['084'], 'driven: task graph readiness measured and real slot wait from the coordinator'), label);
    expectGapTie('084', label);
    const d = await concurrencyDrive();
    if (!(d.planning.readinessMs > 0 && d.planning.planVerified === true && d.planning.batches > 0)) throw new Error(`084: task graph readiness must be measured over a real plan (${JSON.stringify(d.planning)})`);
    if (!(d.slotWait.queuedMs >= 220)) throw new Error(`084: the real slot wait must be measured from the coordinator metrics (queuedMs ${d.slotWait.queuedMs})`);
    if (!(d.slotWait.busyWaitedMs >= 170 && d.slotWait.busyHolders === 1 && d.slotWait.contentionSlots >= 1)) throw new Error(`084: the busy-timeout refusal must record the real wait, holder and contention (${JSON.stringify({ busyWaitedMs: d.slotWait.busyWaitedMs, busyHolders: d.slotWait.busyHolders, contentionSlots: d.slotWait.contentionSlots })})`);
  });

  it(title('087', SENTENCES['087'], 'driven: capacity chosen from the measured bottleneck over the eligible work'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:087';
    expectRowIdentity('087', title('087', SENTENCES['087'], 'driven: capacity chosen from the measured bottleneck over the eligible work'), label);
    expectGapTie('087', label);
    const d = await concurrencyDrive();
    const c = d.capacity;
    if (!(c.choice.chosen === `workers-${c.fastestLevel}`)) throw new Error(`087: the capacity choice must follow the measured totals (chose ${c.choice.chosen}, fastest ${c.fastestLevel}, medians ${JSON.stringify(d.levelMediansMs)})`);
    if (!(c.bottleneckMs >= c.fastestMs)) throw new Error(`087: the recorded bottleneck must be the slowest measured level (${c.bottleneckLevel} at ${c.bottleneckMs} ms vs ${c.fastestMs} ms)`);
    const loserRow = c.choice.rows.find((r) => r.name === `workers-${c.bottleneckLevel}`);
    if (!(loserRow.why.some((w) => /^slower end to end \(/.test(w)))) throw new Error(`087: the bottleneck level must carry the concrete slower-end-to-end observation (${loserRow.why.join('; ')})`);
    if (!(c.partitionIncluded === 1 && c.partitionExcluded.length === 1 && /materially different workload: inputFixture/.test(c.partitionExcluded[0].rationale))) throw new Error(`087: only eligible work is compared; the rest is excluded with its rationale (${JSON.stringify(c.partitionExcluded)})`);
  });

  it(title('104', SENTENCES['104'], 'driven: real accumulation telemetry and competing heavy processes identified'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:104';
    expectRowIdentity('104', title('104', SENTENCES['104'], 'driven: real accumulation telemetry and competing heavy processes identified'), label);
    expectGapTie('104', label);
    const d = await concurrencyDrive();
    const a = d.accumulation;
    if (!(a.psRows >= 5 && a.topHeavy.length === 3 && a.topHeavy.every((r) => Number.isFinite(r.pcpu)))) throw new Error(`104: real competing processes must be parsed from the live process table (${a.psRows} rows, top ${JSON.stringify(a.topHeavy)})`);
    if (a.heavyChildObserved !== true) throw new Error('104: the real heavy child must be observed in the sampled process table');
    if (!(a.samples === 5 && a.key === 'b40-lane6-accumulation')) throw new Error(`104: the RSS accumulation must be kept in the real telemetry store (${a.key}: ${a.samples} samples)`);
    if (!(typeof a.capacityDelta.changed === 'boolean')) throw new Error(`104: the capacity detector must produce a definite answer over real readings (${JSON.stringify(a.capacityDelta)})`);
  });

  it(title('209', SENTENCES['209'], 'driven: the exact recovery condition for a material proof-parity failure'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:209';
    expectRowIdentity('209', title('209', SENTENCES['209'], 'driven: the exact recovery condition for a material proof-parity failure'), label);
    expectGapTie('209', label);
    const d = await concurrencyDrive();
    const p = d.parityRecovery;
    if (!(p.brokenReasons.includes('newly failing on candidate: conc-equivalence'))) throw new Error(`209: the material failure must carry its EXACT condition (${p.brokenReasons.join('; ')})`);
    if (!(p.droppedReasons.includes('checks not run on candidate: conc-wall-clock'))) throw new Error(`209: an omitted check must be named exactly (${p.droppedReasons.join('; ')})`);
    if (p.recovered !== true) throw new Error('209: re-running the verifier on the reconciled candidate must restore proof parity');
    if (!(p.recoveryCondition && p.recoveryCondition.includes('newly failing on candidate'))) throw new Error(`209: the retained recovery condition must be exact (${p.recoveryCondition})`);
  });

  it(title('307', SENTENCES['307'], 'driven: an omitted check can never produce an apparent speedup'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:307';
    expectRowIdentity('307', title('307', SENTENCES['307'], 'driven: an omitted check can never produce an apparent speedup'), label);
    expectGapTie('307', label);
    const d = await concurrencyDrive();
    const o = d.omittedChecks;
    if (!(o.verdict === 'not-accepted' && o.reasons.includes('check conc-wall-clock has no accepted evidence on the candidate'))) throw new Error(`307: the omitted-check comparison must be refused with its exact reason (${JSON.stringify(o.reasons)})`);
    if (!(o.verdict !== 'faster')) throw new Error('307: no verdict can be faster when a selected check is omitted');
    if (!(o.measuredVerdict && ['faster', 'slower', 'equal'].includes(o.measuredVerdict))) throw new Error(`307: the all-checks comparison must still yield a real measured verdict (${o.measuredVerdict})`);
  });
});
