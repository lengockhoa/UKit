import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planBatches, foldPending, recordPending, readTiming, hashFiles, sha256File } from '../../scripts/release/core-plan.mjs';
import { partition } from '../../scripts/release/run-core-batch.mjs';

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const tmp = () => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-core-plan-')); roots.push(r); return r; };
const files = Array.from({ length: 23 }, (_, i) => `tests/x/f${i}.test.js`);

describe('core batch planner', () => {
  it('union of batches equals the full file list, no duplicates, for any count', () => {
    for (const n of [1, 2, 4, 7, 30]) {
      const { batches } = planBatches(files, n, { timing: { files: { [files[3]]: { ms: 9000 } } } });
      expect(batches).toHaveLength(n);
      expect(batches.flat().sort()).toEqual([...files].sort());
    }
  });
  it('balances by recorded duration (LPT) and is deterministic', () => {
    const timing = { files: Object.fromEntries(files.map((f, i) => [f, { ms: (i % 5 === 0 ? 100_000 : 1000) }])) };
    const a = planBatches(files, 4, { timing });
    expect(planBatches([...files].reverse(), 4, { timing }).batches).toEqual(a.batches);
    const spread = Math.max(...a.loads) - Math.min(...a.loads);
    expect(spread).toBeLessThanOrEqual(100_000);
  });
  it('failed-last-run and changed files run first inside their batch', () => {
    const timing = { files: { [files[5]]: { ms: 10, failed: true }, [files[6]]: { ms: 20 }, [files[0]]: { ms: 99_999 } } };
    const { batches } = planBatches(files, 1, { timing, changed: new Set([files[6]]) });
    expect(batches[0].slice(0, 2)).toEqual([files[5], files[6]]);
  });
  it('hash drift from the recorded hash counts as changed', () => {
    const timing = { files: { [files[9]]: { ms: 1, hash: 'old' } } };
    const { batches } = planBatches(files, 1, { timing, hashes: { [files[9]]: 'new' } });
    expect(batches[0][0]).toBe(files[9]);
  });
  it('folds pending timing into history and removes pending files', () => {
    const root = tmp();
    recordPending(root, '1of4', { a: { ms: 5, failed: false } });
    const t = foldPending(root);
    expect(t.files.a.ms).toBe(5);
    expect(readTiming(root).files.a.ms).toBe(5);
    expect(fs.readdirSync(path.join(root, '.cache', 'release-core')).filter((n) => n.startsWith('pending-'))).toEqual([]);
  });
  it('hashing falls back to the same JS digests when no native binary is present', async () => {
    const root = tmp();
    fs.writeFileSync(path.join(root, 'a.txt'), 'hello');
    const r = await hashFiles(root, ['a.txt', 'missing.txt']);
    expect(r.backend).toBe('js');
    expect(r.hashes['a.txt']).toBe(sha256File(root, 'a.txt'));
    expect(r.hashes['missing.txt']).toBeNull();
  });
  it('partition() covers the list on a cold cache', async () => {
    const root = tmp();
    const b = await partition(files, 4, root);
    expect(b.flat().sort()).toEqual([...files].sort());
  });
});
