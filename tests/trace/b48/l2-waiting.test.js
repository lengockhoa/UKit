// Waiting time against resources, over the three rounds of docs/release/evidence/v5-b48-l1-schedule-bench.json (three projects that
// verify at the same time on a busy machine) and the scale record. Nothing here says that sharing beats uncoordinated workers in
// speed: those were three to four times faster and took at least twice the memory.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decideSlots } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';
import { REPO } from './l2-project.mjs';

const read = (n) => JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence', n), 'utf8'));
const bench = read('v5-b48-l1-schedule-bench.json').schedule; const scale = read('v5-b48-l2-scale.json').current;
const rounds = [1, 2, 3].map((rep) => Object.fromEntries(['sequential', 'fixed', 'scheduler'].map((n) => [n, bench.find((r) => r.arm === n && r.rep === rep)])));

describe('UVE part 2: waiting time and resources together', () => {
  it('UVE-P2:L254 UVE-P2:L685 in each of three rounds sharing the machine finished before one-after-the-other with about half the memory of uncoordinated workers', () => {
    for (const r of rounds) {
      for (const a of Object.values(r)) expect(a.runs.map((x) => x.verdict)).toEqual(['PASS', 'PASS', 'PASS']);
      expect(r.scheduler.wallMs).toBeLessThan(r.sequential.wallMs * 0.8);
      expect(r.scheduler.treeRssPeakMB).toBeLessThan(r.fixed.treeRssPeakMB * 0.55);
      expect(r.scheduler.wallMs).toBeGreaterThan(r.fixed.wallMs); // the price, stated
      expect(r.scheduler.worstPressure).toBe('normal'); expect(r.scheduler.lowestAvailableMb).toBeGreaterThan(r.scheduler.treeRssPeakMB);
      // the shipped rule takes the decision that was measured: a loaded machine gives every project one worker at once, nobody is made to wait
      for (const x of r.scheduler.runs) { const load = Number(/^load ([\d.]+) > (\d+)x1\.5/.exec(x.lease)[1]); const cores = Number(/> (\d+)x/.exec(x.lease)[1]); expect(decideSlots({ requested: 4, budget: 8, load1: load, logicalCores: cores })).toEqual({ slots: x.workers, reason: x.lease }); }
    }
    expect(decideSlots({ requested: 4, budget: 8, load1: 0, logicalCores: 10 }).slots).toBe(4); // and an idle one does not hold a run back
  });

  it('UVE-P2:L579 a selective run saved most of the time and processor work at every size that was run, and neither it nor the scheduler cost more memory or notable extra work', () => {
    const ran = scale.sizes.filter((s) => s.scenarios.localizedRun && s.scenarios.coldRun); expect(ran.length).toBeGreaterThanOrEqual(3);
    for (const { cases, scenarios: { coldRun, localizedRun, warmUnchanged } } of ran) {
      for (const x of [localizedRun, warmUnchanged]) {
        expect(x.verdict, cases).toBe('PASS'); expect(x.wallMs, cases).toBeLessThan(coldRun.wallMs / 3); expect(x.cpuS, cases).toBeLessThan(coldRun.cpuS / 3); expect(x.peakRssMb, cases).toBeLessThanOrEqual(coldRun.peakRssMb * 1.1);
      }
    }
    for (const r of rounds) { expect(r.scheduler.cpuS).toBeLessThan(r.sequential.cpuS * 1.15); expect(r.scheduler.treeRssPeakMB).toBeLessThan(r.fixed.treeRssPeakMB); }
  });
});
