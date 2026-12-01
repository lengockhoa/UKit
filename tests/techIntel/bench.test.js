import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('tech-intel benchmark layer 1', () => {
  it('runs green: 16 deterministic cases, exit 0', () => {
    const r = spawnSync(process.execPath, [path.join(process.cwd(), 'scripts/bench/tech-intel-tools.mjs'), '--json'], { encoding: 'utf8', timeout: 120000, env: { ...process.env, UKIT_REA_REAL_ROOT: '' } });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.total).toBe(16);
    expect(out.failed).toBe(0);
    expect(new Set(out.results.map((c) => c.group))).toEqual(new Set(['A', 'B', 'C', 'D', 'E']));
  });
});
