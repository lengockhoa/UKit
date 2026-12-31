import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listLedgerFiles } from '../../../src/diagnostics/ledgerFiles.js';

// Flaky V5-15:091: ledgers written in one clock tick share an mtime; the cap then kept whichever
// file readdir listed first. Equal mtimes now tie-break on name descending.
describe('listLedgerFiles equal-mtime tie-break', () => {
  it('keeps the same files whatever the write order when every mtime is equal', async () => {
    for (const order of [['a', 'b', 'c'], ['c', 'b', 'a'], ['b', 'a', 'c']]) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ledger-tie-'));
      const t = new Date(Date.UTC(2026, 11, 31));
      for (const k of order) { const f = path.join(dir, `L-${k}.json`); fs.writeFileSync(f, '{}'); fs.utimesSync(f, t, t); }
      expect(await listLedgerFiles(dir, 2)).toEqual(['L-c.json', 'L-b.json']);
    }
  });
  it('still prefers the newer mtime over the name', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ledger-tie-'));
    for (const [k, sec] of [['z', 0], ['a', 5]]) { const f = path.join(dir, `L-${k}.json`); fs.writeFileSync(f, '{}'); const t = new Date(Date.UTC(2026, 11, 31, 0, 0, sec)); fs.utimesSync(f, t, t); }
    expect(await listLedgerFiles(dir, 1)).toEqual(['L-a.json']);
  });
});
