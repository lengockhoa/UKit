import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('lean intelligence benchmark', () => {
  it('runs on fixtures, exit 0, lean recall is complete and projection is capped', () => {
    const r = spawnSync(process.execPath, [path.join(process.cwd(), 'scripts/bench/tech-intel-tools.mjs'), '--json'], { encoding: 'utf8', timeout: 180000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.rows.length).toBeGreaterThanOrEqual(2);
    for (const row of out.rows) {
      expect(row.leanRecall, row.fixture).toBe(1);
      expect(row.leanBytes, row.fixture).toBeLessThanOrEqual(6144 + 512);
    }
  }, 190000);
});
