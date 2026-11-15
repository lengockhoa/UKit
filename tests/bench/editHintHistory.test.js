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
    expect(r.tests.recall).toBeGreaterThanOrEqual(0.3);
    expect(r.tests.anyHit).toBeGreaterThanOrEqual(0.55);
  }, 120000);
});
