import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// TASK-067 — BUG-C22-21: parallel-agents.mjs resolved a level only when
// `settled === n`, so one wedged `shell:true` child hung the whole benchmark
// mid-level. The fix arms a per-level deadline that SIGKILLs unsettled
// children (process-group tree-kill) and resolves the level marked-failed.

const SCRIPT = path.resolve('scripts/bench/parallel-agents.mjs');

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
