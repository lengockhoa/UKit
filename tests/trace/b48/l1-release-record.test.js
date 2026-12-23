// Lane 1: the recorded release verification of 2026-12-09, recomputed from its own phase times and held against the shipped schedule.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildEdges, runDag } from '../../../scripts/release/release-dag.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';

const rec = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/release-wall-vs-cpu-2026-12-09.json', import.meta.url), 'utf8'));
const span = (p) => [Date.parse(p.startedAt), Date.parse(p.finishedAt)];
const near = (a, b, share) => expect(Math.abs(a - b) / b).toBeLessThan(share);

describe('a recorded release verification', () => {
  it('UVE:339 the critical path is the elapsed time from the first start to the last end, a different figure from CPU time and from the phases added up', () => {
    const spans = rec.phases.map(span); const elapsed = Math.max(...spans.map((s) => s[1])) - Math.min(...spans.map((s) => s[0]));
    near(rec.criticalPathWallMs, elapsed, 0.01);
    expect(rec.cpuSeconds).toBeCloseTo(rec.cpuUserSeconds + rec.cpuSysSeconds, 0);
    expect(rec.phases.reduce((n, p) => n + p.elapsedMs, 0)).toBe(rec.sumOfPhaseWallMs);
    expect([rec.parallelism.cpuToWall, rec.parallelism.phaseOverlap]).toEqual([rec.cpuSeconds * 1000, rec.sumOfPhaseWallMs].map((v) => Number((v / rec.criticalPathWallMs).toFixed(2))));
    expect(rec.cpuSeconds * 1000).toBeGreaterThan(2 * rec.criticalPathWallMs); expect(rec.sumOfPhaseWallMs).toBeGreaterThan(2 * rec.criticalPathWallMs);
  });

  it('UVE:326 the package is prepared while a core test lane is still running, and only after the gates it depends on', async () => {
    const at = (label) => rec.phases.find((p) => p.label.startsWith(label)); const [from, to] = span(at('Local package dry-run'));
    expect(rec.phases.filter((p) => p.label.startsWith('Core test suite') && span(p)[0] < from && span(p)[1] > to)).toHaveLength(1);
    // The shipped schedule still allows it: a held test lane does not hold the package, a held gate does.
    const edges = buildEdges(releaseSteps); const pack = releaseSteps.findIndex((s) => s.label.startsWith('Local package dry-run')); const gate = releaseSteps.findIndex((s) => s.label.startsWith('Consistency suite'));
    for (const d of edges[pack]) expect(span(at(releaseSteps[d].label.split(' (')[0]))[1]).toBeLessThanOrEqual(from);
    const log = []; let open; const lane = new Promise((r) => { open = r; }); const core = releaseSteps.findIndex((s) => s.label.startsWith('Core test suite'));
    const r = await runDag({ steps: releaseSteps, cap: 4, heavyCap: 2, execute: async (i) => { log.push(['start', i]); if (i === core) await lane; if (i === gate) await new Promise((ok) => { setTimeout(ok, 30); }); if (i === pack) open(); log.push(['end', i]); return true; } });
    const pos = (kind, i) => log.findIndex((e) => e[0] === kind && e[1] === i);
    expect(r.failed).toBeNull(); expect(pos('end', gate)).toBeLessThan(pos('start', pack)); expect(pos('start', core)).toBeLessThan(pos('start', pack)); expect(pos('start', pack)).toBeLessThan(pos('end', core));
  }, 10_000);
});
