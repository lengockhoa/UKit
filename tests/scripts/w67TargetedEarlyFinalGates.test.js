// @test-size small
import { describe, it, expect } from 'vitest';
import { buildInventory, planBatches, verifyPlan, priorityTiers } from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { releaseSteps, CORE_BATCHES } from '../../scripts/release/release-steps.mjs';

const names = ['tests/a/1.test.js', 'tests/b/1.test.js', 'tests/c/1.test.js', 'tests/d/1.test.js', 'tests/e/1.test.js'];
const inv = () => buildInventory({ files: names, tests: names.map((f) => ({ id: `${f}::t`, file: f })) });

describe('targeted tests run early, final gates run at integration (V5-15)', () => {
  // V5-15 #183
  it('a focused (targeted) test file is planned in the first batch even though it sorts last', () => {
    const batches = planBatches(inv(), { batchFiles: 1, focus: ['tests/e'] });
    expect(batches[0].files).toEqual(['tests/e/1.test.js']);
  });
  // V5-15 #183
  it('a test matching a changed source file is moved ahead of unrelated tests, and every file still runs once', () => {
    const i = inv();
    const batches = planBatches(i, { batchFiles: 1, devChanged: new Set(['src/widgetpanel.js', 'tests/d/1.test.js']) });
    expect(batches[0].files).toEqual(['tests/d/1.test.js']);
    expect(verifyPlan(i, batches)).toEqual({ missing: [], duplicated: [], extra: [] });
  });
  // V5-15 #183
  it('priority order is last-failed, new, focus, then changed: cheapest signals come first', () => {
    const t = priorityTiers(names, { history: { files: { 'tests/a/1.test.js': { failed: true } } }, newFiles: new Set(['tests/b/1.test.js']), focus: ['tests/c'], devChanged: new Set(['tests/d/1.test.js']) });
    expect([...names].map((f) => t.get(f))).toEqual([0, 1, 2, 3, 5]);
  });
  // V5-15 #183
  it('the release gate runs the cheap targeted audits and docs checks before the full core lanes, and the package dry-run last', () => {
    const labels = releaseSteps.map((s) => s.label);
    const firstCore = labels.findIndex((l) => /^Core test suite/.test(l));
    expect(labels.findIndex((l) => /Test design audit/.test(l))).toBeLessThan(firstCore);
    expect(labels.findIndex((l) => /Consistency suite/.test(l))).toBeLessThan(firstCore);
    expect(labels.filter((l) => /^Core test suite/.test(l))).toHaveLength(CORE_BATCHES);
    expect(labels[labels.length - 1]).toBe('Local package dry-run');
    expect(firstCore).toBeLessThan(labels.length - 1);
  });
});
