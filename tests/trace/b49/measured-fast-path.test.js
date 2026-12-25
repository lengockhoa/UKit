// @test-size small
// Item 018 of the numbered workstreams: "Prefer a measured fast path that meets the same correctness, compatibility, and
// verification criteria." Each case takes a committed measurement of two ways to do the same work, requires the same accepted
// result from both, and only then compares the time. Plan: 2 cases on two committed records.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (n) => JSON.parse(fs.readFileSync(`docs/release/evidence/${n}.json`, 'utf8'));
const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];

describe('a faster way is used only where the result is the same', () => {
  it('V5-01:018 a second resume answers from the saved task state: quicker in every round of both versions, with the same admitted task', () => {
    const { samples } = read('v5-b48-l5-admission-measure');
    for (const arm of ['published', 'candidate']) {
      expect(samples[arm]).toHaveLength(5);
      for (const s of samples[arm]) {
        expect([s.accepted.requirements, s.accepted.original, s.accepted.refused, s.accepted.english], `${arm} ${s.round}`).toEqual([true, true, true, true]);
        expect(s.ms.restoreAgain, `${arm} ${s.round}`).toBeLessThan(s.ms.restore);
      }
    }
  });

  it('V5-05:018 a small task done directly was no slower at the median than sent to a worker, with equal results, and ordinary work goes the direct way', () => {
    const { runs } = read('v5-b48-l3-delivery'); const of = (arm) => runs.filter((r) => r.arm === arm);
    for (const arm of ['ordinary', 'delegated']) { expect(of(arm)).toHaveLength(5); for (const r of of(arm)) expect([r.quality.values, r.quality.npmTest, r.quality.percentUnchanged]).toEqual([{ add: 5, avg: 3, empty: 0, percent: 25 }, 0, true]); }
    // the gap is smaller than the spread of the runs, so no gain in time is claimed, only that the direct way loses nothing
    expect(median(of('ordinary').map((r) => r.waitMs))).toBeLessThanOrEqual(median(of('delegated').map((r) => r.waitMs)));
    expect(of('ordinary').every((r) => r.workers === 0)).toBe(true); // nobody told these sessions to skip the worker
  });
});
