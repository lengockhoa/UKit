// @test-size small
// Batch 28 guard: every batch-28 item closes only through an independently audit-ACCEPTED behaviour test that exists in
// its file; rejected and keep-partial items stay open with a stated gap. 3 cases, read-only over committed JSON.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const relC = 'docs/release/evidence/v5-batch28-closures.json';
const closures = JSON.parse(fs.readFileSync(path.join(ROOT, relC), 'utf8'));
const rows = new Map();
const rowOf = (item) => {
  const row = item.split(':')[0];
  if (!rows.has(row)) rows.set(row, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', `${row}.json`), 'utf8')));
  return rows.get(row);
};
const reqOf = (item) => rowOf(item).requirements.find((q) => q.id === item.split(':')[1]);
const keyOf = (ledger, ref) => Object.keys(ledger.refs).find((k) => ledger.refs[k] === ref);
// Batch 29 retried batch-28 keep-partial/retry items; items it accepted are legitimately done.
const closed29 = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-batch29-closures.json'), 'utf8'))
  .entries.filter((e) => e.outcome === 'accepted').map((e) => e.item));

describe('batch 28 closures', () => {
  it('lists each item once with an outcome, and the counts match', () => {
    const items = closures.entries.map((e) => e.item);
    expect(new Set(items).size).toBe(items.length);
    expect(items.length).toBe(closures.stats.items);
    for (const e of closures.entries) expect(['accepted', 'rejected', 'keep-partial'], e.item).toContain(e.outcome);
    expect(closures.entries.filter((e) => e.outcome === 'accepted').length).toBe(closures.stats.accepted);
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) expect(String(e.reason ?? '').length, e.item).toBeGreaterThan(0);
    for (const e of closures.entries) expect((closures.audits ?? []).every((a) => a.fixVerdict === 'APPROVED'), e.item).toBe(true);
  });

  it('every accepted item is done and cites its behaviour test (present in its file) and the batch-28 record', () => {
    for (const e of closures.entries.filter((x) => x.outcome === 'accepted')) {
      const ledger = rowOf(e.item); const q = reqOf(e.item);
      expect(q?.status, e.item).toBe('done');
      expect(q.evidence, e.item).toContain(keyOf(ledger, e.ref));
      expect(q.evidence, e.item).toContain(keyOf(ledger, `doc:${relC}`));
      const [, file, name] = e.ref.match(/^test:([^#]+)#(.+)$/) ?? [];
      expect(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(name), e.item).toBe(true);
    }
  });

  it('no rejected or keep-partial item is closed, except items a later batch (29) retried and accepted', () => {
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) {
      if (closed29.has(e.item)) expect(reqOf(e.item)?.status, e.item).toBe('done');
      else expect(reqOf(e.item)?.status, e.item).not.toBe('done');
    }
  });
});
