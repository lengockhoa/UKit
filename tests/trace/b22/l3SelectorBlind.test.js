// b22 lane 3: the UVE selector is run without ever seeing the known failures (labels / seeded faults).
// Plan: unit, 2 cases. Reads the real benchmark manifest and the real script/selector sources; no fixtures, no teardown.
// (uve-shadow.mjs runs on import, so its selection call is checked from source.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MANIFEST, projectChange } from '../../../scripts/bench/uve-benchmark.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));

describe('UVE selection is blind to the failures it is measured against', () => {
  // UVE-P2 L166
  it('the selection view and the selection call carry no known failing tests, and the selector never imports the fault lists', () => {
    // 1. Benchmark: the only case view selection gets drops every labelled failing test.
    let positives = 0;
    for (const c of manifest.cases) {
      const blob = JSON.stringify(projectChange(c));
      for (const f of c.labels.positives) { positives += 1; expect(blob).not.toContain(f); }
      // counterfactual: the raw case does expose them, so the projection is what hides them
      if (c.labels.positives.length) expect(JSON.stringify(c)).toContain(c.labels.positives[0]);
    }
    expect(positives).toBeGreaterThan(0);
    const bench = read('scripts/bench/uve-benchmark.mjs');
    const select = bench.slice(bench.indexOf('async function cmdSelect'), bench.indexOf('// ---- score'));
    expect(select).toContain('json.cases.map(projectChange)');
    expect(select).not.toMatch(/labels|positives|negatives/);
    // 2. Shadow: planWithUve is called before the suite runs, with only the changed paths (never failing/outside lists).
    const shadow = read('scripts/bench/uve-shadow.mjs');
    const loop = shadow.slice(shadow.indexOf('for (const m of MUTATIONS)'));
    const call = loop.split('\n').find((l) => l.includes('runBlindSelection('));
    expect(call).toMatch(/changed/);
    expect(call).not.toMatch(/failing|outside|falseNeg|baselineFailed|MUTATIONS/);
    expect(loop.indexOf('runBlindSelection(')).toBeLessThan(loop.indexOf('runVitest(DIRS'));
    // 3. The shipped selector cannot reach the fault/label sources at all.
    const uve = read('template_project/.claude/ukit/index/uve.mjs');
    const specs = [...uve.matchAll(/(?:from\s+|import\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(specs.length).toBeGreaterThan(0);
    for (const s of specs) expect(s).not.toMatch(/bench|uve-shadow|uve-benchmark|real-cases|fixtures/);
    expect(uve).not.toMatch(/\bMUTATIONS\b|labels\.positives/);
    for (const c of manifest.cases) expect(uve).not.toContain(c.id);
  });
});
