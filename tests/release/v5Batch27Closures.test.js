// @test-size small
// Batch 27 guard: every batch-27 item closes only through an independently audit-ACCEPTED behaviour test that exists in
// its file; rejected and keep-partial items stay open with a stated gap. 3 cases, read-only over committed JSON.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { laterProof } from '../helpers/laterClosure.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const relC = 'docs/release/evidence/v5-batch27-closures.json';
const closures = JSON.parse(fs.readFileSync(path.join(ROOT, relC), 'utf8'));
// Later batches retried batch-27 keep-partial/retry items; items they accepted are legitimately done.
const closedLater = new Set();
for (const f of ['docs/release/evidence/v5-batch28-closures.json', 'docs/release/evidence/v5-batch29-closures.json', 'docs/release/evidence/v5-batch30-closures.json']) {
  for (const e of JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')).entries.filter((x) => x.outcome === 'accepted')) closedLater.add(e.item);
}
// Reproved in batch 48 by tests outside tests/trace: the gate stays closed while an inventory does not add up; an older
// installation gets the packaged engine from an ordinary update and verifies through it.
const REPROVED = {
  'UVE:748': 'test:tests/index/uve/uveGateEvaluate.test.js#untrusted inventory (accounting mismatch)',
  'UVE:449': 'test:tests/release/uveMigration.test.js#UVE:449 a changed file is verified through the engine by the runner and by the advice after an edit',
};
const rows = new Map();
const rowOf = (item) => {
  const row = item.split(':')[0];
  if (!rows.has(row)) rows.set(row, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', `${row}.json`), 'utf8')));
  return rows.get(row);
};
const reqOf = (item) => rowOf(item).requirements.find((q) => q.id === item.split(':')[1]);
const keyOf = (ledger, ref) => Object.keys(ledger.refs).find((k) => ledger.refs[k] === ref);

describe('batch 27 closures', () => {
  it('lists each item once with an outcome, and the counts match', () => {
    const items = closures.entries.map((e) => e.item);
    expect(new Set(items).size).toBe(items.length);
    expect(items.length).toBe(closures.stats.items);
    for (const e of closures.entries) expect(['accepted', 'rejected', 'keep-partial'], e.item).toContain(e.outcome);
    expect(closures.entries.filter((e) => e.outcome === 'accepted').length).toBe(closures.stats.accepted);
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) expect(String(e.reason ?? '').length, e.item).toBeGreaterThan(0);
  });

  it('every accepted item is done and cites its behaviour test (present in its file) and the batch-27 record', () => {
    for (const e of closures.entries.filter((x) => x.outcome === 'accepted')) {
      const ledger = rowOf(e.item); const q = reqOf(e.item);
      expect(q?.status, e.item).toBe('done');
      expect(q.evidence, e.item).toContain(keyOf(ledger, e.ref));
      expect(q.evidence, e.item).toContain(keyOf(ledger, `doc:${relC}`));
      const [, file, name] = e.ref.match(/^test:([^#]+)#(.+)$/) ?? [];
      expect(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(name), e.item).toBe(true);
    }
  });

  it('no rejected or keep-partial item is closed, except items a later batch (28/29) retried and accepted', () => {
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) {
      if (closedLater.has(e.item)) expect(reqOf(e.item)?.status, e.item).toBe('done');
      else if (REPROVED[e.item]) expect(reqOf(e.item).evidence.map((k) => rowOf(e.item).refs[k]), e.item).toContain(REPROVED[e.item]);
      else if (reqOf(e.item)?.status === 'done') expect(laterProof(ROOT, rowOf(e.item), reqOf(e.item), 27), e.item).not.toEqual([]);
    }
  });
});
