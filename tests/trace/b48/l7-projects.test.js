// UVE:709 "Benchmark simultaneous verification across multiple repositories on small and large developer machines."
// The saved runs of scripts/bench/uve-schedule-bench.mjs --real with three foreign repositories, on two machines.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = path.resolve(import.meta.dirname, '../../..');
const ev = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l7-projects.json'), 'utf8'));
const doc = fs.readFileSync(path.join(REPO, 'docs/release/uve-coordinator.md'), 'utf8').split('### Three different repositories at once')[1];
const median = (l) => [...l].sort((a, b) => a - b)[(l.length - 1) / 2];
const span = (r) => [r.startedAt, r.startedAt + r.timing.wallMs];

describe('several repositories verified at the same time', () => {
  it('UVE:709 three different repositories, a large and a small machine, three rounds of every way, every run complete and green', () => {
    expect(new Set(ev.projects.map((p) => p.repo)).size).toBe(3); for (const p of ev.projects) expect(p.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(ev.runs.map((r) => [r.machine.cores, r.machine.memGB])).toEqual([[10, 24], [4, 16]]);
    for (const run of ev.runs) {
      expect(run.schedule.map((s) => `${s.arm}${s.rep}`).sort()).toEqual(['fixed', 'scheduler', 'sequential'].flatMap((a) => [1, 2, 3].map((n) => a + n)));
      for (const s of run.schedule) expect([s.status, ...s.runs.map((r) => `${r.verdict} ${r.passed}`)]).toEqual([0, 'PASS 487', 'PASS 1363', 'PASS 23']);
    }
  });
  it('UVE:709 the repositories really ran at the same time in the two simultaneous ways and never in the other one', () => {
    for (const s of ev.runs.flatMap((r) => r.schedule)) {
      const all = s.runs.map(span); const latestStart = Math.max(...all.map(([a]) => a)); const firstEnd = Math.min(...all.map(([, b]) => b));
      if (s.arm === 'sequential') for (let i = 1; i < 3; i++) expect(all[i][0]).toBeGreaterThanOrEqual(all[i - 1][1]);
      else expect(firstEnd - latestStart).toBeGreaterThan(1000);
    }
  });
  it('UVE:709 the document gives the medians of both machines, and says where the sharing rule does not win', () => {
    for (const run of ev.runs) {
      const m = {};
      for (const arm of ['sequential', 'fixed', 'scheduler']) {
        const of = (k) => median(run.schedule.filter((s) => s.arm === arm).map((s) => s[k])); m[arm] = { wall: of('wallMs'), mem: of('treeRssPeakMB') };
        expect(doc).toContain(`| ${(of('wallMs') / 1000).toFixed(1)} | ${of('cpuS').toFixed(1)} | ${of('treeRssPeakMB')} | ${of('processesPeak')} |`);
      }
      expect(m.fixed.wall).toBeLessThan(m.scheduler.wall); expect(m.scheduler.wall).toBeLessThan(m.sequential.wall); expect(m.scheduler.mem / m.fixed.mem).toBeLessThan(0.5);
    }
    expect(doc).toContain('it does not win on time'); expect(doc).toContain('eight workers each is the fastest way on both machines');
    expect(Math.min(...ev.runs[0].schedule.map((s) => s.lowestAvailableMb))).toBeGreaterThan(11_000); expect(Math.min(...ev.runs[1].schedule.map((s) => s.lowestAvailableMb))).toBeGreaterThan(13_000);
  });
});
