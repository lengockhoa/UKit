import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { GOLD_PATH, runGold } from '../../scripts/bench/index-gold.mjs';

const load = (name) => JSON.parse(fs.readFileSync(new URL(`../../scripts/bench/baselines/${name}`, import.meta.url), 'utf8'));
// "before" is frozen (pre-3.5.3); "after" is the regression floor for 3.5.5 (node-walk,
// no-ripgrep run; index-gold-3.5.3.json and index-gold-3.5.4.json were removed in 3.5.35).
const BEFORE = load('index-gold.json');
const AFTER = load('index-gold-3.5.5.json');
// Regression floor only: committed 3.5.5 numbers, no wall-clock assertions.
// Results are deterministic (no sampling).
describe('source index gold gate (in-process)', () => {
  it('does not drop below the 3.5.5 per-category floor and beats the frozen baseline', async () => {
    const realHome = process.env.HOME;
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-index-gold-'));
    process.env.HOME = home;
    try {
      const report = await runGold({ goldPath: GOLD_PATH });
      expect(report.defects).toEqual([]);
      for (const [category, floor] of Object.entries(AFTER.categories)) {
        // The error-string content lane is bounded by file/byte counts in a stable priority
        // order, so these floors do not depend on machine load.
        const now = report.categories[category];
        expect(now.queries, `${category} query count`).toBe(floor.queries);
        expect(now.top1, `${category} top1`).toBeGreaterThanOrEqual(floor.top1);
        expect(now.top3, `${category} top3`).toBeGreaterThanOrEqual(floor.top3);
        expect(now.top1, `${category} top1 vs frozen baseline`).toBeGreaterThanOrEqual(BEFORE.categories[category].top1);
        expect(now.top3, `${category} top3 vs frozen baseline`).toBeGreaterThanOrEqual(BEFORE.categories[category].top3);
      }
      expect(report.categories['exported-symbol'].top1).toBeGreaterThan(BEFORE.categories['exported-symbol'].top1);
      expect(report.categories.path.top1).toBeGreaterThan(BEFORE.categories.path.top1);
    } finally {
      process.env.HOME = realHome;
      fs.rmSync(home, { recursive: true, force: true });
    }
  }, 120_000);
});
