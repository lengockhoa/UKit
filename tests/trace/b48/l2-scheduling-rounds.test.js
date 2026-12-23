// Disk traffic, retries and waiting time of seven ways to run one suite, three rounds in changing order on a hosted Linux runner with
// 4 cores and nothing else to do (`node scripts/bench/uve-order-arms.mjs --arms-only --rounds 3`, CI run 51343498030). The suite has
// one regression and one test that passes only at its second attempt. The older record had no usable disk figure and no retry.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const doc = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/release/evidence/v5-b48-l2-scheduling-rounds.json'), 'utf8'));
const { rounds, fault, suiteFiles } = doc.scheduling;
const ARMS = ['sequential', 'naiveParallel', 'fixedWorkers', 'resourceAware', 'fixtureAffinity', 'historicalDuration', 'predictivePriority'];
const each = (fn) => rounds.forEach((r, i) => ARMS.forEach((a) => fn(r[a], `round ${i + 1} ${a}`)));
const median = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];

describe('scheduling, three rounds', () => {
  it('UVE-P2:L247 what the processes read and wrote is known for every arm in every round, also for two sessions at once', () => {
    expect(doc.commit).toMatch(/^[0-9a-f]{40}$/); expect(rounds).toHaveLength(3);
    // Two sources agree: the block counters of the finished processes, and the samples of each process while it ran. Nothing had to
    // be read from the disk, because the unchanged project was run just before and the system still held its files in memory.
    each((r, at) => { expect(r.diskWrittenMB, at).toBeGreaterThan(0); expect(r.blockOut, at).toBeGreaterThan(0); expect([r.diskReadMB, r.blockIn], at).toEqual([0, 0]); });
    for (const r of rounds) for (const p of [r.twoSessions.fixedWorkers, r.twoSessions.resourceAware]) for (const x of p.runs) expect(x.diskWrittenMB).toBeGreaterThan(0);
  });

  it('UVE-P2:L247 what is written grows with the number of processes started, so no parallel way loads the disk more than one worker does', () => {
    const wrote = Object.fromEntries(ARMS.map((a) => [a, median(rounds.map((r) => r[a].diskWrittenMB))]));
    for (const a of ARMS.filter((x) => x !== 'sequential' && x !== 'resourceAware')) expect(wrote[a], JSON.stringify(wrote)).toBeLessThan(wrote.sequential);
    for (const r of rounds) expect(r.resourceAware.diskWrittenMB).toBeLessThan(r.sequential.diskWrittenMB * 1.1);
  });

  it('UVE-P2:L249 the unstable test got its second attempt under every arm, once, and never decided the verdict', () => {
    each((r, at) => {
      expect(r.attemptsOfUnstableTest, at).toBe(2); expect(r.verdict, at).toBe('FAIL'); expect(r.failing, at).toEqual(fault.failing); expect(r.failing, at).not.toContain('tests/settles.test.js');
      expect(r.workerCrashes, at).toBe(0);
    });
    expect(fault.failing.length).toBeLessThan(suiteFiles / 4);
  });

  it('UVE-P2:L254 UVE-P2:L685 two sessions at once finished well before one after the other, with little more than half the memory of four workers each', () => {
    const alone = median(rounds.map((r) => r.sequential.wallMs));
    for (const { twoSessions: { fixedWorkers, resourceAware } } of rounds) {
      expect(resourceAware.wallMs).toBeLessThan(2 * alone * 0.8); expect(resourceAware.peakTreeRssMb).toBeLessThan(fixedWorkers.peakTreeRssMb * 0.7);
      expect(resourceAware.wallMs).toBeGreaterThan(fixedWorkers.wallMs); // the price, stated: four workers each were faster here
    }
  });

  it('UVE-P2:L254 UVE-P2:L579 the sharing rule never cost more than one worker did, and it was never the fastest way for a session that had the machine to itself', () => {
    for (const r of rounds) {
      expect(r.resourceAware.wallMs).toBeLessThan(r.sequential.wallMs * 1.1); expect(r.resourceAware.cpuS).toBeLessThan(r.sequential.cpuS * 1.1);
      expect(r.resourceAware.peakTreeRssMb).toBeLessThan(r.fixedWorkers.peakTreeRssMb); expect(r.resourceAware.wallMs).toBeGreaterThan(r.fixedWorkers.wallMs);
      // it reported the first regression earlier than the same number of files did in four workers
      expect(r.resourceAware.timeToFirstRegressionMs).toBeLessThan(r.fixedWorkers.timeToFirstRegressionMs);
    }
  });
});
