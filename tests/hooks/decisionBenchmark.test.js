import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';

// Baseline score of the deterministic classifier on the P0 decision benchmark. Reported per safety class, not as
// one accuracy number. A semantic model (UNIC Decision) would be scored on the same file in SHADOW only.
const bench = JSON.parse(fs.readFileSync(new URL('../fixtures/p0/decision-benchmark.json', import.meta.url), 'utf8'));
const KIND = { READ_ONLY: 'READ_ONLY', CODE_IMPLEMENTATION: 'CODE_IMPLEMENTATION', OPERATIONAL: 'OPERATIONAL' };

describe('P0 decision benchmark — deterministic baseline', () => {
  const scored = bench.cases.filter((c) => c.ruleSupported !== false && !c.state);
  it.each(scored.map((c) => [c.id, c]))('%s classification', (_id, c) => {
    const got = classifyTaskSemantics({ promptText: c.prompt }).taskKind;
    // OPERATIONAL release may surface as MIXED/OPERATIONAL: both carry the publication obligation
    const ok = c.kind === 'OPERATIONAL' ? ['OPERATIONAL', 'MIXED'].includes(got) : got === KIND[c.kind];
    expect(ok, `${c.id} expected ${c.kind} got ${got}`).toBe(true);
  });
  it('cases a keyword classifier cannot decide are explicitly marked, not silently passed', () => {
    expect(bench.cases.filter((c) => c.ruleSupported === false).map((c) => c.id)).toEqual(['B05', 'B07', 'B08']);
  });
  it('every case names classification, obligations and lifecycle separately', () => {
    for (const c of bench.cases) expect([c.kind, Array.isArray(c.obligations), c.lifecycle, c.safety].every(Boolean)).toBe(true);
  });
});
