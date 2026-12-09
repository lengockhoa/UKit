import { describe, it, expect } from 'vitest';
import { syntheticMaster, measureOnce } from '../../scripts/bench/mission-intake.mjs';

describe('mission master intake perf (V5-01)', () => {
  it('synthetic master is deterministic with 750 sentences', () => {
    const a = syntheticMaster(750);
    expect(a).toBe(syntheticMaster(750));
    expect(a.split('\n')).toHaveLength(750);
    expect(/[ạảấềộ]/.test(a)).toBe(true);
  });

  it('750-sentence intake completes under a generous bound and keeps every requirement', async () => {
    const r = await measureOnce(syntheticMaster(750));
    expect(r.ms).toBeLessThan(10000);
    expect(r.requirements).toBeGreaterThanOrEqual(750);
    expect(r.journalBytes).toBeGreaterThan(0);
  }, 30000);
});
