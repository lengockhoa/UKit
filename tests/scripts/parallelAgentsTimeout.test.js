import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { computeRecommendation } from '../../scripts/bench/parallel-agents.mjs';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// TASK-067 — BUG-C22-21: parallel-agents.mjs resolved a level only when
// `settled === n`, so one wedged `shell:true` child hung the whole benchmark
// mid-level. The fix arms a per-level deadline that SIGKILLs unsettled
// children (process-group tree-kill) and resolves the level marked-failed.

const SCRIPT = path.join(REPO_ROOT_DIR, 'scripts/bench/parallel-agents.mjs');

const tmpDirs = [];
function mkOut() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c22-bench-'));
  tmpDirs.push(dir);
  return path.join(dir, 'out.json');
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('BUG-C22-21 parallel-agents.mjs level deadline', () => {
  it('one wedged child does not hang the level — resolves marked-failed in bounded time', () => {
    const out = mkOut();
    const started = Date.now();
    // n=3: two instant children + one `sleep 120` wedge. 500ms level deadline.
    const result = spawnSync(process.execPath, [
      SCRIPT, '--levels', '3', '--cmd', 'sleep 120', '--out', out,
    ], {
      env: { ...process.env, UKIT_BENCH_LEVEL_TIMEOUT_MS: '500' },
      encoding: 'utf8',
      timeout: 30_000, // test-side guard — fix must finish far sooner
    });
    const elapsed = Date.now() - started;

    expect(result.error).toBeUndefined();
    expect(elapsed).toBeLessThan(15_000);
    // Bench exits non-zero and announces the failure (failures > 0 → fail()).
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/deadline|failed/);
    // Result file still written, with the level marked timedOut.
    const json = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(json.levels[0].timedOut).toBe(true);
    expect(json.levels[0].failures).toBe(3);
  });

  it('a fast level is unaffected by the deadline', () => {
    const out = mkOut();
    const result = spawnSync(process.execPath, [
      SCRIPT, '--levels', '2', '--cmd', 'true', '--out', out,
    ], {
      env: { ...process.env, UKIT_BENCH_LEVEL_TIMEOUT_MS: '5000' },
      encoding: 'utf8',
      timeout: 30_000,
    });

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    const json = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(json.levels[0].timedOut).toBe(false);
    expect(json.levels[0].failures).toBe(0);
  });
});

// BUG-C27-24 — a sub-ms --cmd made wallClockMs 0 → every slowdownFactor NaN →
// `eligible` empty → `eligible.reduce(..., eligible[0])` dereffed undefined and
// threw a cryptic TypeError AFTER the whole benchmark had run. The fix treats
// wallClock 0 as unmeasurable, fails with a clear message when no level
// qualifies, and seeds the reduce with rows[0].
describe('BUG-C27-24 parallel-agents.mjs zero wall clock', () => {
  it('measurable levels exit 0 with table + recommendation + JSON report', () => {
    const out = mkOut();
    const result = spawnSync(process.execPath, [
      SCRIPT, '--levels', '1,2', '--cmd', 'sleep 0.05', '--out', out,
    ], {
      env: { ...process.env, UKIT_BENCH_LEVEL_TIMEOUT_MS: '10_000' },
      encoding: 'utf8',
      timeout: 30_000,
    });

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/slowdownFactor/);
    expect(result.stdout).toMatch(/recommended: \d+/);
    const json = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(json.recommended).toBeGreaterThanOrEqual(1);
    expect(json.levels[0].slowdownFactor).toBe(1);
  });

  it('base wall clock 0 marks every row unmeasurable and yields no recommendation', () => {
    const rows = [
      { n: 1, wallClockMs: 0, failures: 0, concurrencyHighWaterMark: 1, timedOut: false },
      { n: 4, wallClockMs: 0, failures: 0, concurrencyHighWaterMark: 4, timedOut: false },
    ];
    const { recommended } = computeRecommendation(rows);
    expect(recommended).toBeNull();
    expect(rows.every((r) => r.unmeasurable === true)).toBe(true);
    expect(rows.every((r) => Number.isNaN(r.slowdownFactor))).toBe(true);
  });

  it('a zero wall-clock level is excluded from eligible instead of NaN-crashing reduce', () => {
    const rows = [
      { n: 1, wallClockMs: 5, failures: 0, concurrencyHighWaterMark: 1, timedOut: false },
      { n: 2, wallClockMs: 0, failures: 0, concurrencyHighWaterMark: 2, timedOut: false },
    ];
    const { recommended } = computeRecommendation(rows);
    expect(rows[1].unmeasurable).toBe(true);
    expect(recommended).toBe(1);
  });

  it('regression: reduce never throws TypeError — empty eligible returns recommended null', () => {
    const rows = [
      { n: 1, wallClockMs: 0, failures: 0, concurrencyHighWaterMark: 1, timedOut: false },
    ];
    let res;
    expect(() => { res = computeRecommendation(rows); }).not.toThrow();
    // null signals main() to fail() with a clear message and skip the JSON report
    expect(res.recommended).toBeNull();
  });

  it('recommendation still picks the best perRunCost among eligible levels', () => {
    const rows = [
      { n: 1, wallClockMs: 100, failures: 0, concurrencyHighWaterMark: 1, timedOut: false },
      { n: 4, wallClockMs: 120, failures: 0, concurrencyHighWaterMark: 4, timedOut: false },
    ];
    const { recommended } = computeRecommendation(rows);
    expect(recommended).toBe(4); // 120/4=30 beats 100/1=100, factor 1.2 <= 2
  });
});
