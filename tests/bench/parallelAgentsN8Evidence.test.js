import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// V5-12: the stored n=1/4/8 bench evidence stays complete, honest about failures, and free of host paths.
const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs/release/evidence/parallel-agents-n8-2026-12-10.json');
const raw = fs.readFileSync(FILE, 'utf8');
const ev = JSON.parse(raw);

describe('parallel-agents n=8 evidence file', () => {
  it('records levels 1, 4 and 8 with one duration per agent', () => {
    expect(ev.levels.map((l) => l.n)).toEqual([1, 4, 8]);
    for (const l of ev.levels) expect(l.agentDurationsMs).toHaveLength(l.n);
  });
  it('keeps failures and the n=8 deadline visible instead of claiming a green run', () => {
    const n8 = ev.levels.find((l) => l.n === 8);
    expect(n8.timedOut).toBe(true);
    expect(n8.failureClasses).toEqual({ timeout: 8 });
    expect(ev.note).toMatch(/not green/);
  });
  it('contains no host paths', () => {
    const userDir = ['', 'Users', ''].join('/');
    for (const p of [userDir, '/var/folders', '/private/']) expect(raw.includes(p)).toBe(false);
  });
});
