// Lane 2: what the kept dependency graph brought, measured against the last version that read the whole lists and against itself without it.
// The records are made by scripts/bench/uve-kept-graph.mjs; the numbers in docs/release/uve.md have to be the numbers of the records.
import { describe, expect, it } from 'vitest';
import versions from '../../../docs/release/evidence/v5-b48-l2-kept-graph.json';
import rule from '../../../docs/release/evidence/v5-b48-l2-kept-rule.json';
import doc from '../../../docs/release/uve.md?raw';
import { KEPT_RULE } from '../../../template_project/.claude/ukit/index/uve.mjs';

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]; const LEAF = 'one small region'; const CORE = 'shared core'; const group = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const gain = (s) => s.edits[LEAF].median.before / s.edits[LEAF].median.after;

describe('the kept graph, measured', () => {
  it('UVE:586 UVE:587 both sides gave the same plan from the native program, at every size and in every round', () => {
    expect(versions.sizes.map((s) => s.cases)).toEqual([1000, 10_000, 50_000]); expect(versions.before).toBe('328b03709'); expect(versions.after).toBe(rule.after);
    expect(rule.sizes.map((s) => s.cases)).toEqual([1000, 2500, 5000, 10_000, 50_000]); expect(rule.before).toBe(rule.after); expect(rule.keptFrom).toEqual({ before: 'Infinity', after: '0' });
    for (const [r, rounds] of [[versions, 7], [rule, 9]]) for (const s of r.sizes) for (const e of [s.edits[LEAF], s.edits[CORE]]) {
      expect(e.sameAnswer && e.native, `${s.cases}`).toBe(true); expect(e.beforeMs).toHaveLength(rounds); expect(e.afterMs).toHaveLength(rounds);
      expect(e.median).toEqual({ before: median(e.beforeMs), after: median(e.afterMs) });
    }
  });

  it('UVE:587 a small change is planned in less time where there are many tests, and the gain grows with their number', () => {
    for (const r of [versions, rule]) {
      const [ten, fifty] = r.sizes.slice(-2); expect(gain(ten)).toBeGreaterThan(1.5); expect(gain(fifty)).toBeGreaterThan(gain(ten));
      expect(Math.max(...fifty.edits[LEAF].afterMs)).toBeLessThan(Math.min(...fifty.edits[LEAF].beforeMs));
    }
  });

  it('UVE:586 the shipped size rule lies between the largest size without a gain and the smallest with one', () => {
    const pays = rule.sizes.filter((s) => gain(s) > 1.2); const not = rule.sizes.filter((s) => gain(s) <= 1.2); expect(not.length).toBeGreaterThan(0);
    expect(KEPT_RULE.minImports).toBeGreaterThan(Math.max(...not.map((s) => s.imports))); expect(KEPT_RULE.minImports).toBeLessThan(Math.min(...pays.map((s) => s.imports)));
    expect(doc).toContain(`Projects with fewer than ${group(KEPT_RULE.minImports)} imports keep nothing`);
  });

  it('UVE:586 UVE:587 the document gives the measured medians of every size, for the change that gains nothing as well', () => {
    const times = (s) => [LEAF, CORE].map((k) => `${s.edits[k].median.before} → ${s.edits[k].median.after}`).join(' | ');
    for (const s of versions.sizes) expect(doc).toContain(`| ${group(s.cases)} | ${times(s)} |`);
    for (const s of rule.sizes) expect(doc).toContain(`| ${group(s.cases)} | ${group(s.imports)} | ${times(s)} |`);
    expect(doc).toContain('a change to a shared core reaches most of the graph, so its plan takes as long as before');
  });
});
