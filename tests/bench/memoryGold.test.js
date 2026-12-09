import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GOLD_PATH, loadGold, runGold } from '../../scripts/bench/memory-gold.mjs';

const BASELINE = JSON.parse(fs.readFileSync(
  new URL('../../scripts/bench/baselines/memory-gold.baseline.json', import.meta.url),
  'utf8',
));

// Recall writes the store it reads (bm25 index, v1->v2 migration marker), so the gate runs against a temp copy of the
// gold corpus, never the checkout: a write into the repo .ukit/ broke memoryBench case 2 (5.2.25 release:verify run e).
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function corpusCopy() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-gold-'));
  for (const rel of [...loadGold(GOLD_PATH).sources, 'package.json']) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.copyFileSync(path.join(REPO, rel), path.join(root, rel));
  }
  return root;
}

// Release 3.5.1 gate: recall over docs/MEMORY.md must answer paraphrased
// questions in the top 3 and abstain on questions the corpus cannot answer.
describe('memory recall gold gate (in-process)', () => {
  it('beats the committed baseline and abstains on every no-answer question', async () => {
    const root = corpusCopy();
    const ukitBefore = fs.existsSync(path.join(REPO, '.ukit', 'storage', 'memory', 'bm25-index.json'));
    let report;
    try { report = await runGold({ root, mode: 'inproc', goldPath: GOLD_PATH }); } finally { fs.rmSync(root, { recursive: true, force: true }); }
    expect(fs.existsSync(path.join(REPO, '.ukit', 'storage', 'memory', 'bm25-index.json'))).toBe(ukitBefore);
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
