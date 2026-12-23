// The same measurement on existing projects with their own tests, and what each part of a UVE run costs. Both records come from
// scripts/bench/uve-scale-run.mjs on a machine that was also doing other work, so the times are not a quiet measurement.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const EVIDENCE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/release/evidence');
const record = (n) => JSON.parse(fs.readFileSync(path.join(EVIDENCE, `v5-b48-l1-${n}.json`), 'utf8'));
const real = record('real-run'); const parts = record('parts-run'); const generated = record('scale-run');
const VERIFY = ['cold-cache', 'warm-unchanged', 'small-change', 'shared-core-change'];
const PARTS = ['collectionMs', 'analysisMs', 'cachingMs', 'rankingMs', 'schedulingMs', 'executionMs'];

describe('existing projects next to generated ones', () => {
  it('UVE:388 two published projects with their own tests, one for vitest and one for jest, went through the same steps as the generated sizes', () => {
    expect(real.results.map((r) => r.runner).sort()).toEqual(['jest', 'vitest']); expect(real.kind).toBe('uve-real-run'); expect(real.machine).toEqual(generated.machine);
    for (const r of real.results) {
      expect(r.commit).toMatch(/^[0-9a-f]{40}$/); expect(Object.keys(r.steps)).toEqual(['plain', ...VERIFY, 'plain-again']);
      for (const g of generated.results) for (const n of VERIFY) expect(g.steps[n].verdict, `${g.cases} ${n}`).toBe('PASS');
      const files = Object.values(r.steps['cold-cache'].files).reduce((a, b) => a + b); expect(files).toBeGreaterThan(10); expect(r.steps['cold-cache'].files.executed).toBe(files); expect(r.steps['cold-cache'].casesRun).toBeGreaterThan(files * 3);
      for (const n of VERIFY) { const s = r.steps[n]; expect([s.verdict, s.error, s.run.status], `${r.name} ${n}`).toEqual(['PASS', null, 0]); expect(s.files.executed + s.files.cached + s.files.unaffected, `${r.name} ${n}`).toBe(files); }
      for (const n of ['plain', 'plain-again']) expect(r.steps[n].run.status).toBe(0);
    }
  });

  it('UVE:388 the record shows where UVE was slower than the runner alone: every step after a change, on both projects', () => {
    for (const r of real.results) { const plain = Math.max(r.steps.plain.run.wallMs, r.steps['plain-again'].run.wallMs); for (const n of ['cold-cache', 'small-change', 'shared-core-change']) expect(r.steps[n].feedbackMs, `${r.name} ${n}`).toBeGreaterThan(plain); }
  });
});

describe('what each part costs', () => {
  it('UVE:486 every step at two sizes has its memory, processor seconds and the time for discovery, analysis, caching, ranking and scheduling', () => {
    expect(parts.results.map((r) => r.cases)).toEqual([1000, 5000]);
    for (const r of parts.results) {
      const steps = Object.entries(r.steps).filter(([n]) => !n.startsWith('plain')); expect(steps).toHaveLength(8);
      for (const [n, s] of steps) {
        const at = `${r.cases} ${n}`; expect([s.verdict, s.run.status], at).toEqual(['PASS', 0]);
        for (const side of [s.index, s.run]) { expect(side.treeRssPeakMB, at).toBeGreaterThan(0); expect(side.cpuS, at).toBeGreaterThan(0); }
        for (const k of PARTS) expect(s.timing[k], `${at} ${k}`).toBeGreaterThan(0);
        const sum = Object.entries(s.timing).filter(([k]) => k !== 'wallMs').reduce((a, [, v]) => a + v, 0); expect(Math.abs(sum - s.timing.wallMs), at).toBeLessThan(5); // the parts account for the whole run
        expect(s.timing.wallMs, at).toBeLessThanOrEqual(s.run.wallMs);
      }
    }
  });

  it('UVE:486 choosing the order and the workers is a small part: ranking and scheduling together stay below a tenth of a percent of a cold run, discovery does not', () => {
    for (const r of parts.results) { const t = r.steps['cold-cache'].timing; expect((t.rankingMs + t.schedulingMs) / t.wallMs).toBeLessThan(0.001); expect(t.collectionMs / t.wallMs).toBeGreaterThan(0.05); }
  });
});
