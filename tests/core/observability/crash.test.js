import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import { readCrashReports } from '../../../src/core/observability/emit/crash.js';

const tmpRoots = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-crash-'));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

describe('readCrashReports coverage', () => {
  it('readCrashReports: 2 valid + 1 corrupt → crashes=2, corrupt=1', () => {
    const root = tmp();
    const dir = path.join(root, 'crashes');
    fs.mkdirSync(dir, { recursive: true });
    for (const seq of [1, 2]) {
      fs.writeFileSync(path.join(dir, `crash-boot-test-${seq}.json`), JSON.stringify({ semantic_name: 'telemetry.crashed' }) + '\n');
    }
    fs.writeFileSync(path.join(dir, 'crash-boot-test-9.json'), '{not json');
    // A foreign file must not be counted at all.
    fs.writeFileSync(path.join(dir, 'unrelated.json'), '{}');

    const res = readCrashReports(root);
    expect(res.ok).toBe(true);
    expect(res.crashes.length).toBe(2);
    expect(res.crashes.every((r) => r.semantic_name === 'telemetry.crashed')).toBe(true);
    expect(res.coverage).toEqual({ files: 3, parsed: 2, corrupt: 1, expired: 0 });
  });

  it('readCrashReports on missing crashes/ dir → empty coverage', () => {
    const root = tmp();
    const res = readCrashReports(root);
    expect(res).toEqual({
      ok: true,
      crashes: [],
      coverage: { files: 0, parsed: 0, corrupt: 0, expired: 0 },
    });
  });
});

describe('readCrashReports ordering', () => {
  it('newest-first by mtime with numeric seq tiebreak (10 sorts after 9)', () => {
    const root = tmp();
    const dir = path.join(root, 'crashes');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date(Date.now() - 24 * 60 * 60 * 1000); // inside CRASH_EXPIRY_MS regardless of today's date
    for (const seq of [9, 10, 2]) {
      const f = path.join(dir, `crash-b-${seq}.json`);
      fs.writeFileSync(f, JSON.stringify({ semantic_name: 'telemetry.crashed', seq }) + '\n');
      fs.utimesSync(f, stamp, stamp);
    }
    const res = readCrashReports(root);
    expect(res.ok).toBe(true);
    // Same mtime → numeric seq desc: 10, 9, 2 (lexical order would give 10, 2, 9).
    expect(res.crashes.map((r) => r.seq)).toEqual([10, 9, 2]);
  });
});
