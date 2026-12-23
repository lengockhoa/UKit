// What the kernel requests of a run cost, process start included: the record, the figures in the decision document, and the script behind them.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIZES, median } from './l1-kernel-ops.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..'); const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const record = JSON.parse(read('docs/release/evidence/v5-b48-l1-kernel-ops.json')); const doc = read('docs/design/UVE-KERNEL-DECISIONS.md');
const section = doc.split('\n## ').find((s) => s.startsWith('Cost of the decisions of a run'));
const COLUMNS = ['planNative', 'planEverything', 'scheduleNative', 'scheduleJs', 'judgeNative', 'judgeJs'];

describe('cost of the kernel decisions', () => {
  it('UVE:261 UVE:716 V5-16:018 every size has raw samples taken on the native path, and the medians follow from them', () => {
    expect([record.kind, record.sizes.map((s) => s.tests)]).toEqual(['live', SIZES]);
    for (const s of record.sizes) {
      expect(s.samples.length).toBeGreaterThanOrEqual(7);
      for (const x of s.samples) expect([x.selector, x.planner, x.judge, x.load > 0]).toEqual(['native', 'native', 'native', true]);
      for (const k of COLUMNS) expect(s.medians[k], `${s.tests} ${k}`).toBe(median(s.samples.map((x) => x[k])));
    }
  });

  it('UVE:261 UVE:716 V5-16:018 the document shows these figures and says that scheduling and judging in the kernel cost time instead of saving it', () => {
    const rows = section.split('\n').filter((l) => /^\| \d/.test(l)).map((l) => l.split('|').slice(1, -1).map(Number));
    expect(rows).toEqual(record.sizes.map((s) => [s.tests, s.cases, ...COLUMNS.map((k) => s.medians[k])]));
    for (const s of record.sizes) { expect(s.medians.scheduleNative).toBeGreaterThan(s.medians.scheduleJs); expect(s.medians.judgeNative).toBeGreaterThan(s.medians.judgeJs); }
    expect(section).toMatch(/no speed is gained/); expect(section).toContain(`load of ${Math.min(...record.sizes.flatMap((s) => s.samples.map((x) => x.load)))} to ${Math.max(...record.sizes.flatMap((s) => s.samples.map((x) => x.load)))}`);
  });
});
