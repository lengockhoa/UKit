import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { selectPrunable, isOwnedFixture, parseOrphans, runTmpPreflight, TMP_MIN_AGE_MS } from '../../scripts/release/tmp-preflight.mjs';

const now = 1_000_000_000_000;
const old = now - TMP_MIN_AGE_MS - 1;
const fresh = now - 60_000;

describe('tmp preflight selection', () => {
  it('selects only old, UKit-owned fixtures', () => {
    const entries = [
      { name: 'ukit-claim-abc', mtimeMs: old }, { name: 'doccontracts1', mtimeMs: old }, { name: 'chain-mjs-x', mtimeMs: old },
      { name: 'ukit-claim-new', mtimeMs: fresh }, { name: 'unrelated-dir', mtimeMs: old },
    ];
    expect(selectPrunable(entries, { now })).toEqual(['ukit-claim-abc', 'doccontracts1', 'chain-mjs-x']);
  });
  it('never selects protected prefixes even when old', () => {
    const names = ['ukit-release-run-1', 'ukit-release-verify-ab.lock', 'ukit-test-venv-1', 'ukit-npm-cache', 'ukit-uve-shadow-wt', 'ukit-stall-captures', 'claude-501'];
    expect(selectPrunable(names.map((name) => ({ name, mtimeMs: old })), { now })).toEqual([]);
    expect(names.some(isOwnedFixture)).toBe(false);
  });
  it('age boundary is inclusive at 2h and ignores bad mtimes', () => {
    const entries = [{ name: 'ukit-a', mtimeMs: now - TMP_MIN_AGE_MS }, { name: 'ukit-b', mtimeMs: now - TMP_MIN_AGE_MS + 1 }, { name: 'ukit-c', mtimeMs: NaN }];
    expect(selectPrunable(entries, { now })).toEqual(['ukit-a']);
  });
});

describe('tmp preflight orphans + run', () => {
  it('parses only ppid 1 / state U UKit processes', () => {
    const ps = ' 11 1 U node /x/.claude/ukit/index/route.mjs\n 12 1 S node ukit\n 13 500 U node ukit\n 14 1 Us vitest run';
    expect(parseOrphans(ps).map((o) => o.pid)).toEqual([11, 14]);
  });
  it('prunes only above threshold and keeps fresh/protected entries', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-preflight-test-'));
    try {
      const mk = (n, mtime) => { const p = path.join(dir, n); fs.mkdirSync(p); fs.utimesSync(p, mtime / 1000, mtime / 1000); };
      const realNow = Date.now();
      mk('ukit-old', realNow - TMP_MIN_AGE_MS - 5000); mk('ukit-fresh', realNow); mk('ukit-release-run-old', realNow - TMP_MIN_AGE_MS - 5000);
      const quiet = { log() {}, warn() {}, ps: () => '' };
      expect(runTmpPreflight({ dir, threshold: 10, ...quiet }).removed).toBe(0);
      expect(fs.readdirSync(dir)).toHaveLength(3);
      const r = runTmpPreflight({ dir, threshold: 2, now: realNow, ...quiet });
      expect(r.removed).toBe(1);
      expect(fs.readdirSync(dir).sort()).toEqual(['ukit-fresh', 'ukit-release-run-old']);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
