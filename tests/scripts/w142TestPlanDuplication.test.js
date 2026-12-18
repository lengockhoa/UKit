// @test-size small
// V5-16 batch 5: test performance engineering - the batch planner must run every case exactly once.
import { describe, expect, it } from 'vitest';
import { buildInventory, planBatches, verifyPlan } from '../../template_project/.claude/ukit/index/test-batches.mjs';

function synthetic(files) {
  const tests = [];
  for (let i = 0; i < files; i += 1) {
    const file = `tests/unit/t${String(i).padStart(3, '0')}.test.js`;
    for (let c = 0; c < (i % 5) + 1; c += 1) tests.push({ id: `${file}::case ${c}`, file });
  }
  return { files: [...new Set(tests.map((t) => t.file))], tests };
}

describe('V5-16 test performance engineering: planned work equals required work', () => {
  const inv = buildInventory(synthetic(60));
  const plan = planBatches(inv, { batchFiles: 8 });

  // V5-16 #409
  it('intended case count (inventory) equals the planned case count and every file is planned exactly once', () => {
    const intended = inv.ids.length;
    expect(intended).toBe(Array.from({ length: 60 }, (_, i) => (i % 5) + 1).reduce((a, b) => a + b, 0));
    expect(plan.reduce((n, b) => n + b.cases, 0)).toBe(intended);
    const planned = plan.flatMap((b) => b.files);
    expect(planned).toHaveLength(inv.files.length);
    expect(new Set(planned).size).toBe(planned.length);
    expect(verifyPlan(inv, plan)).toEqual({ missing: [], duplicated: [], extra: [] });
  });

  // V5-16 #408
  it('a partially implemented plan is caught: a dropped file, a duplicated file and a foreign file each fail verifyPlan', () => {
    const dropped = plan.map((b, i) => (i === 0 ? { ...b, files: b.files.slice(1) } : b));
    const droppedFile = plan[0].files[0];
    expect(verifyPlan(inv, dropped).missing).toEqual([droppedFile]);
    const dup = plan.map((b, i) => (i === 1 ? { ...b, files: [...b.files, droppedFile] } : b));
    expect(verifyPlan(inv, dup).duplicated).toEqual([droppedFile]);
    const foreign = plan.map((b, i) => (i === 0 ? { ...b, files: [...b.files, 'tests/unit/ghost.test.js'] } : b));
    expect(verifyPlan(inv, foreign).extra).toEqual(['tests/unit/ghost.test.js']);
    expect(verifyPlan(inv, plan)).toEqual({ missing: [], duplicated: [], extra: [] });
  });
});
