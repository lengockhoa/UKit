// Method checks for scripts/codemode/bench.mjs: equality between arms, labelling, the unsuitable case, the not-activated gate.
// Small N. Arms that need the native engine are asserted only when a ukit-native with the codemode capability is present.
import './_env.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { WORKLOADS } from '../../scripts/codemode/baseline.mjs';
import { runBench, summarize } from '../../scripts/codemode/bench.mjs';

let report;
beforeAll(async () => { report = await runBench({ files: 12, runs: 2, warmups: 0, rttMs: 1000 }); }, 120_000);

describe('code mode benchmark method', () => {
  it('reports percentiles with the run count', () => {
    expect(summarize([5, 1, 3, 2, 4])).toEqual({ p50: 3, p95: 5, n: 5 });
  });

  it('covers every workload and simulates the traditional arm as one round trip per tool call plus the answer', () => {
    expect(report.workloads.map((w) => w.id)).toEqual(WORKLOADS.map((w) => w.id));
    for (const w of report.workloads) {
      expect(w.traditional.roundTrips).toBe(w.traditional.toolCalls + 1);
      expect(w.traditional.bytesToContext).toBeGreaterThan(0);
      expect(w.traditional.wallMs.n).toBe(2);
    }
  });

  it('labels model/provider latency as simulated and never claims token counts', () => {
    expect(report.label).toMatch(/simulated: not measured/);
    expect(report.method.modelLatency).toMatch(/simulated, not measured/);
    expect(report.method.tokens).toMatch(/not measured/);
    for (const w of report.workloads) expect(w.modeledEndToEndMs.label).toMatch(/simulated/);
  });

  it('code-mode and auto answers equal the traditional answer (when the native engine is present)', () => {
    for (const w of report.workloads) {
      expect(w.correct.auto).toBe(true);
      if (report.engine.available) {
        expect(w.correct.codeMode).toBe(true);
        expect(w.codeMode.roundTrips).toBe(1);
      } else expect(w.codeMode.status).toBe('unavailable');
    }
  });

  it('auto keeps the unsuitable single lookup on the traditional path and not-activated costs no engine', () => {
    const single = report.workloads.find((w) => w.id === 'single-lookup');
    expect(single.auto.chose).toBe('traditional');
    expect(single.auto.reasons).toContain('too-few-calls');
    expect(report.notActivated.engineSpawned).toBe(false);
    expect(report.notActivated.statuses).toEqual(['fallback']);
  });
});
