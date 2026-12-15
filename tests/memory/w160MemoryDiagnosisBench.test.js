// @test-size small
// V5-17 #405: the diagnosis bench's measure function, run once on its real fixture through the
// real CLI. Counts must come from actual child-process output, not constants.
import { describe, expect, it } from 'vitest';

import { buildFixture, seedFixture, measureOnce } from '../../scripts/bench/memory-diagnosis.mjs';

describe('w160 memory diagnosis bench', () => {
  it('explain path names both root causes (superseded and out of scope); counts derive from real output', async () => {
    const fx = buildFixture();
    try {
      const ids = await seedFixture(fx);
      const r = await measureOnce(fx, ids);

      expect(r.explain.allExit0).toBe(true);
      expect(r.explain.cliInvocations).toBe(1);
      expect(r.explain.named.superseded).toBe(true);
      // the out-of-scope record is named by id with its exclusion reason (ids only, no content)
      expect(r.explain.named.outOfScope).toBe(true);
      expect(r.explain.named.outOfScopeReasonOnly).toBe(false);

      // pre-existing path: invocations = search + one expand per returned id + export
      expect(r.preExisting.searchReturnedIds).toBeGreaterThan(0);
      expect(r.preExisting.cliInvocations).toBe(2 + r.preExisting.searchReturnedIds);
      expect(r.preExisting.namedByCliOnly.superseded).toBe(false);
      expect(r.preExisting.named.superseded).toBe(true); // only via records.json
      expect(r.preExisting.bytesReadWithRecordsJson).toBeGreaterThan(r.preExisting.bytesRead);

      // bytes/wall are measured: positive, non-round, and they differ between the two paths
      expect(r.explain.bytesRead).toBeGreaterThan(100);
      expect(r.explain.wallMs).toBeGreaterThan(0);
      expect(r.preExisting.bytesRead).not.toBe(r.explain.bytesRead);
      expect(r.preExisting.wallMs).toBeGreaterThan(0);
    } finally { fx.cleanup(); }
  }, 20000);

  it('a wrong root-cause id is not reported as named (the check can fail)', async () => {
    const fx = buildFixture();
    try {
      const ids = await seedFixture(fx);
      const r = await measureOnce(fx, { ...ids, staleId: 'mem_000000000000' });
      expect(r.explain.named.superseded).toBe(false);
      expect(r.preExisting.named.superseded).toBe(false);
    } finally { fx.cleanup(); }
  }, 20000);
});
