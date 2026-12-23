// Static and runtime impact as candidate features of a trained order (scripts/bench/uve-runtime-rank-study.mjs): what each
// feature measures, that a fault in a file is never learned from when that file is asked about, and what the recorded run says.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURES, compare, functionOfLine, plant, runtimeImpact, staticImpact } from '../../../scripts/bench/uve-runtime-rank-study.mjs';
import { decide } from '../../../scripts/bench/uve-rank-study.mjs';
import { REPO } from '../b27/_uve-fixture.js';

const tests = Array.from({ length: 8 }, (_, i) => `tests/t${i}.test.js`);
/** Every test imports every source file directly; only the test that executes most of a file finds a fault in it. */
const world = () => {
  const files = ['src/a.js', 'src/b.js', 'src/c.js', 'src/d.js', 'src/e.js']; const hot = (i) => tests[(i * 3 + 2) % 8];
  return { tests, sizes: Object.fromEntries(tests.map((t, i) => [t, 100 + i])), faults: files.map((file, i) => ({ file, failing: [hot(i)] })),
    statics: Object.fromEntries(files.map((f) => [f, Object.fromEntries(tests.map((t) => [t, 0.5]))])),
    runtimes: Object.fromEntries(files.map((f, i) => [f, Object.fromEntries(tests.map((t) => [t, t === hot(i) ? 1 : 0.1]))])) };
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('static and runtime impact as candidate features', () => {
  it('UVE:209 static impact falls with import distance; runtime impact is the part of the executed functions a test executes', () => {
    const imports = { items: [{ from: 'tests/t0.test.js', to: 'src/a.js' }, { from: 'tests/t1.test.js', to: 'src/b.js' }, { from: 'src/b.js', to: 'src/a.js' }] };
    const s = staticImpact(imports, 'src/a.js', tests.slice(0, 3));
    expect(s[tests[0]]).toBeGreaterThan(s[tests[1]]); expect(s[tests[1]]).toBeGreaterThan(0); expect(s[tests[2]]).toBe(0);
    const executed = { [tests[0]]: { 'src/a.js': ['f@1'] }, [tests[1]]: { 'src/a.js': ['f@1', 'g@9'] }, [tests[2]]: { 'src/b.js': ['h@1'] } };
    expect(runtimeImpact(executed, 'src/a.js')).toEqual({ [tests[0]]: 0.5, [tests[1]]: 1, [tests[2]]: 0 }); expect(runtimeImpact(executed, 'src/none.js')[tests[0]]).toBe(0);
  });

  it('UVE:209 both strengths are inputs of the trained arm, and it uses the one that carries information', () => {
    expect(FEATURES.both).toEqual(expect.arrayContaining(['staticImpact', 'runtimeImpact']));
    const out = compare(world()); const arm = (n) => mean(out.map((r) => r.apfd[n]));
    expect(arm('learned')).toBeCloseTo(1 - 1 / 8 + 1 / 16, 10); expect(arm('learnedStatic')).toBeLessThan(arm('learned') - 0.1); expect(decide(out).apfd.runtimeImpact).toBe(arm('learned'));
  });

  it('UVE:209 the order for a file is learned from faults in other files only', () => {
    const w = world(); const base = compare(w); const other = structuredClone(w); other.faults[0].failing = [tests[7]]; const after = compare(other);
    expect(after[0].weights).toEqual(base[0].weights); expect(after[1].weights).not.toEqual(base[1].weights);
  });

  it('UVE:209 a planted fault changes one line inside a function that ran', () => {
    const text = 'const top = 1 + 1;\nfunction ran(a) {\n  return a === 1;\n}\nfunction idle(a) {\n  return a !== 1;\n}\n';
    expect(functionOfLine(text).slice(0, 6)).toEqual(['', 'ran', 'ran', 'ran', 'idle', 'idle']);
    const m = plant(text, () => 0.5, new Set(['ran'])); expect(m).toMatchObject({ line: 3, from: '===', to: '!==' });
    expect(m.text.split('\n').filter((l, i) => l !== text.split('\n')[i])).toEqual(['  return a !== 1;']); expect(plant(text, () => 0, new Set())).toBeNull();
  });

  it('UVE:209 the recorded run holds real failures and its orders follow from its input', () => {
    const doc = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l2-runtime-rank.json'), 'utf8'));
    expect(doc.head).toMatch(/^[0-9a-f]{40}$/); expect(doc.features).toEqual(FEATURES); expect(doc.input.faults.length).toBeGreaterThanOrEqual(20); expect(new Set(doc.input.faults.map((q) => q.file)).size).toBeGreaterThanOrEqual(10);
    for (const q of doc.input.faults) { expect(q.failing.length).toBeGreaterThan(0); expect(doc.input.tests).toEqual(expect.arrayContaining(q.failing)); }
    expect(doc.tried.filter((t) => t.verdict === 'used')).toHaveLength(doc.input.faults.length);
    const again = compare(doc.input); expect(again.map((r) => r.apfd)).toEqual(doc.results.map((r) => r.apfd)); expect(doc.decision).toEqual(JSON.parse(JSON.stringify(decide(again))));
  });
});
