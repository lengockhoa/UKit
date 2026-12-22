// @test-size heavy
// CAPTURE: v5-b48-l3-baseline.json, the same workload 5 times on the published 5.2.63 and 5 times on the packed candidate. DRIVE: the installed router of this checkout. Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILES, SKILL } from './_l3-baseline-drive.js';
import { installed } from './_l3-installed.js';

const C = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../docs/release/evidence/v5-b48-l3-baseline.json'), 'utf8'));
const side = (k) => C.samples.filter((s) => s.k === k); const total = (s, steps) => steps.reduce((a, l) => a + s.steps.find((x) => x.label === l).ms, 0); const mid = (l) => [...l].sort((a, b) => a - b)[2];

describe('repeated samples of one workload on two versions', { timeout: 120000 }, () => {
  it('V5-02:222 the predecessor and candidate dispatch paths ran the same steps for the same requirements, five samples each in mixed order', () => {
    expect([side('predecessor').length, side('candidate').length]).toEqual([5, 5]); expect(C.samples.map((s) => s.k)).not.toEqual([...C.samples.map((s) => s.k)].sort()); expect(C.samples.map((s) => s.k)).not.toEqual([...C.samples.map((s) => s.k)].sort().reverse());
    // the obligations are compared by the hash the installed `mission metrics` computed from them, the work by its ordered steps and dispatch ids
    const work = (s) => ({ obligations: s.metrics.workload, steps: s.steps.map((x) => x.label), workers: s.dispatches.map((d) => [d.id, d.session, d.lane, d.tier]), jobs: s.ends }); for (const s of C.samples) expect(work(s)).toEqual(work(C.samples[0])); expect(C.samples[0].metrics.workload.requirements).toBe(6);
    const c = C.comparison.find((x) => x.subject === 'director record at dispatch'); for (const k of ['predecessor', 'candidate']) { const t = side(k).map((s) => total(s, c.steps)); expect(c[k].medianMs).toBe(mid(t)); expect(new Set(t).size).toBeGreaterThan(1); }
  });
  it('V5-06:260 the routed catalog request is timed on both versions; the higher candidate median is reported and no gain is claimed', () => {
    const c = C.comparison.find((x) => x.subject === 'skill catalog route'); expect(c.steps).toEqual(['router']); for (const k of ['predecessor', 'candidate']) expect(c[k].medianMs).toBe(mid(side(k).map((s) => total(s, ['router']))));
    expect(c.medianHigher).toBe(c.candidate.medianMs > c.predecessor.medianMs ? 'candidate' : 'predecessor'); expect(c.medianHigher).toBe('candidate'); expect(c.claim).toMatch(/^no improvement/); expect(c.candidate.minMs).toBeLessThan(c.predecessor.maxMs);
    // the timed request does the catalog work it is timed for: it selects the owner's Skill next to the managed catalog
    const I = installed(FILES, 'l3-rt-'); expect(I.ukit('install').exit).toBe(0); const ask = () => I.run(process.execPath, ['.claude/ukit/index/route-task.mjs', 'Apply the ledger marker rule in src/calc.js']).out; expect(ask()).not.toContain('ledger-marker'); I.put('.claude/skills/ledger-marker/SKILL.md', SKILL); expect(ask()).toContain('ledger-marker'); I.clean();
  });
});
