// @test-size medium
import { describe, it, expect, afterEach } from 'vitest';
import os from 'node:os';
import { fixture, passing, verify, cleanup } from './w108VerifierHarness.js';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { runDag } from '../../scripts/release/release-dag.mjs';

afterEach(cleanup);
let cached;
function run() {
  if (cached) return cached;
  const { root, bin } = fixture({ commit: true });
  passing(bin);
  const out = verify(root, bin, { UKIT_VERIFY_STEP_TIMEOUT_MS: '45000' });
  expect(out.r.status, out.r.stderr).toBe(0);
  cached = { ...out, root };
  return cached;
}

describe('verifier result.json records the baseline environment and comparable timing', () => {
  // V5-12 #43
  it('records commit, host, OS, versions and active configuration', () => {
    const { run: rec, root } = run();
    expect(rec.invocation.gitHead).toMatch(/^[0-9a-f]{40}$/);
    expect(rec.invocation.node).toBe(process.version);
    expect(rec.invocation.platform).toBe(process.platform);
    expect(rec.invocation.osRelease).toBe(os.release());
    expect(rec.invocation.config).toMatchObject({ UKIT_VERIFY_CONCURRENCY: '4', UKIT_VERIFY_STEP_TIMEOUT_MS: '45000' });
    expect(typeof root).toBe('string');
  });

  // V5-12 #44
  it('records the actual CPU count and RAM of the machine', () => {
    const { run: rec } = run();
    expect(rec.invocation.cpus).toBe(os.cpus().length);
    expect(rec.invocation.totalMemMb).toBe(Math.round(os.totalmem() / 1048576));
  });

  // V5-12 #182
  it('records actual commands, candidate identity and executed fixture scope per phase', () => {
    const { run: rec } = run();
    expect(rec.phases.map((p) => [p.label, p.command, p.args])).toEqual(releaseSteps.map((s) => [s.label, s.command, s.args]));
    expect(rec.phases.every((p) => p.candidateBefore === rec.candidate && p.candidateAfter === rec.candidate)).toBe(true);
    expect(rec.expectedPhases).toBe(releaseSteps.length);
  });

  // V5-12 #183
  it('uses comparable timing boundaries and units: ISO instants and integer milliseconds inside the run window', () => {
    const { run: rec } = run();
    const t0 = Date.parse(rec.startedAt);
    const t1 = Date.parse(rec.finishedAt);
    expect(t1).toBeGreaterThanOrEqual(t0);
    for (const p of rec.phases) {
      expect(new Date(p.startedAt).toISOString()).toBe(p.startedAt);
      expect(Number.isInteger(p.elapsedMs) && p.elapsedMs >= 0).toBe(true);
      expect(Date.parse(p.startedAt)).toBeGreaterThanOrEqual(t0);
      expect(Date.parse(p.finishedAt)).toBeLessThanOrEqual(t1);
      expect(Date.parse(p.finishedAt)).toBeGreaterThanOrEqual(Date.parse(p.startedAt));
    }
  });

  // V5-12 #47
  it('phase timing starts at actual start and ends at the finished boundary, the run spans all of them', () => {
    const { run: rec } = run();
    const first = Math.min(...rec.phases.map((p) => Date.parse(p.startedAt)));
    const last = Math.max(...rec.phases.map((p) => Date.parse(p.finishedAt)));
    expect(Date.parse(rec.startedAt)).toBeLessThanOrEqual(first);
    expect(Date.parse(rec.finishedAt)).toBeGreaterThanOrEqual(last);
  });

  // V5-12 #65
  it('queue delay (run start to phase start) is separable from execution time (elapsedMs)', () => {
    const { run: rec } = run();
    const t0 = Date.parse(rec.startedAt);
    for (const p of rec.phases) {
      const queueMs = Date.parse(p.startedAt) - t0;
      expect(queueMs).toBeGreaterThanOrEqual(0);
      expect(p.elapsedMs).toBeLessThanOrEqual(Date.parse(p.finishedAt) - Date.parse(p.startedAt) + 5);
    }
  });

  // V5-12 #107
  it('verifier wall-clock scheduling is set by UKIT_VERIFY_CONCURRENCY, not by any model worker setting', async () => {
    const steps = [{ label: 'Core test suite 1' }, { label: 'Core test suite 2' }, { label: 'Core test suite 3' }];
    let live = 0; let peak = 0;
    const execute = async () => { live += 1; peak = Math.max(peak, live); await Promise.resolve(); live -= 1; return true; };
    await runDag({ steps, edges: [[], [], []], cap: 3, heavyCap: 1, execute, pollMs: 1 });
    expect(peak).toBe(1);
  });
});
