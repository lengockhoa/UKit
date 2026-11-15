import { describe, expect, test } from 'vitest';

import { DEFAULT_WINDOW, historyAvailable, runBench } from '../../scripts/bench/edit-hint-history.mjs';

const available = await historyAvailable(DEFAULT_WINDOW);
if (!available) {
  console.warn(`[editHintHistory] SKIPPED: git history for ${DEFAULT_WINDOW} is unavailable (shallow clone or missing pinned commit).`);
}

describe('edit-hint history replay (pinned window, parent-tree only)', () => {
  test.skipIf(!available)('meets regression floors', async () => {
    const r = await runBench({ window: DEFAULT_WINDOW });
    expect(r.mirrors.recall).toBeGreaterThanOrEqual(0.95);
    expect(r.mirrors.precision).toBeGreaterThanOrEqual(0.9);
    // Co-change must beat the name/import-only baseline.
    expect(r.tests.recall).toBeGreaterThanOrEqual(0.4);
    expect(r.tests.recall).toBeGreaterThan(r.testsBaseline.recall);
    expect(r.tests.precision).toBeGreaterThanOrEqual(r.testsBaseline.precision);
    expect(r.tests.perSourceRecall).toBeGreaterThan(r.testsBaseline.perSourceRecall);
    expect(r.tests.anyHit).toBeGreaterThanOrEqual(0.7);
    // The "together" line stays opt-in: it must not drop below the whole-window precision it was measured at.
    expect(r.together.precision).toBeGreaterThanOrEqual(0.45);
    expect(r.tests.perSourceAnyHit).toBeGreaterThan(r.testsBaseline.perSourceAnyHit);
    expect(r.tests.perSourcePrecision).toBeGreaterThan(r.testsBaseline.perSourcePrecision);
  }, 120000);
});
