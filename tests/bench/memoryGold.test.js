import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

import { GOLD_PATH, runGold } from '../../scripts/bench/memory-gold.mjs';

const BASELINE = JSON.parse(fs.readFileSync(
  new URL('../../scripts/bench/baselines/memory-gold.baseline.json', import.meta.url),
  'utf8',
));

// Release 3.5.1 gate: recall over docs/MEMORY.md must answer paraphrased
// questions in the top 3 and abstain on questions the corpus cannot answer.
describe('memory recall gold gate (in-process)', () => {
  it('beats the committed baseline and abstains on every no-answer question', async () => {
    const report = await runGold({ mode: 'inproc', goldPath: GOLD_PATH });
    expect(report.defects).toEqual([]);
    expect(report.answerInTop3Rate).toBeGreaterThanOrEqual(0.8);
    expect(report.answerInTop3Rate).toBeGreaterThan(BASELINE.answerInTop3Rate);
    expect(report.nonAbstained).toEqual([]);
    expect(report.abstained).toBe(report.noAnswer);
  }, 120_000);
});

describe('memory recall stale gold set (V5-17)', () => {
  it('every stale case passes: superseded/forgotten never returned, current record on top', async () => {
    const { runStale } = await import('../../scripts/bench/memory-gold.mjs');
    const stale = await runStale(GOLD_PATH);
    expect(stale.cases).toBeGreaterThanOrEqual(8);
    expect(stale.failing).toEqual([]);
  }, 120_000);
});
