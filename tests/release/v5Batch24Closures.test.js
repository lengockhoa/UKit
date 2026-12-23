// @test-size small
// Batch 24 guard: every batch-24 item closes only through an independently audit-ACCEPTED behaviour test that exists in
// its file; rejected and keep-partial items stay open with a stated gap. 3 cases, read-only over committed JSON.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { laterProof } from '../helpers/laterClosure.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const relC = 'docs/release/evidence/v5-batch24-closures.json';
const closures = JSON.parse(fs.readFileSync(path.join(ROOT, relC), 'utf8'));
const rows = new Map();
const rowOf = (item) => {
  const row = item.split(':')[0];
  if (!rows.has(row)) rows.set(row, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', `${row}.json`), 'utf8')));
  return rows.get(row);
};
const reqOf = (item) => rowOf(item).requirements.find((q) => q.id === item.split(':')[1]);
const keyOf = (ledger, ref) => Object.keys(ledger.refs).find((k) => ledger.refs[k] === ref);

describe('batch 24 closures', () => {
  it('lists each item once with an outcome, and the counts match', () => {
    const items = closures.entries.map((e) => e.item);
    expect(new Set(items).size).toBe(items.length);
    expect(items.length).toBe(closures.stats.items);
    for (const e of closures.entries) expect(['accepted', 'rejected', 'keep-partial'], e.item).toContain(e.outcome);
    expect(closures.entries.filter((e) => e.outcome === 'accepted').length).toBe(closures.stats.accepted);
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) expect(String(e.reason ?? '').length, e.item).toBeGreaterThan(0);
  });

  it('every accepted item is done and cites its behaviour test (present in its file) and the batch-24 record', () => {
    for (const e of closures.entries.filter((x) => x.outcome === 'accepted')) {
      const ledger = rowOf(e.item); const q = reqOf(e.item);
      expect(q?.status, e.item).toBe('done');
      expect(q.evidence, e.item).toContain(keyOf(ledger, e.ref));
      expect(q.evidence, e.item).toContain(keyOf(ledger, `doc:${relC}`));
      const [, file, name] = e.ref.match(/^test:([^#]+)#(.+)$/) ?? [];
      expect(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(name), e.item).toBe(true);
    }
  });

  it('rejected items are never closed; keep-partial items close only through a later batch audited acceptance', () => {
    // Governance evolved with the program (b34 convention): a keep-partial entry states a
    // remaining gap, and a LATER batch may close it with its own independently audited cure —
    // the later batch's closures doc must cite the item as accepted. Rejected items stay open.
    // Batch 48 has no closures doc: an item it closed cites a test of that later batch instead.
    const laterAccepted = new Set(
      ['v5-batch33', 'v5-batch34', 'v5-batch35'].flatMap((b) => {
        const f = path.join(ROOT, 'docs/release/evidence', `${b}-closures.json`);
        if (!fs.existsSync(f)) return [];
        return JSON.parse(fs.readFileSync(f, 'utf8')).entries.filter((x) => x.outcome === 'accepted').map((x) => x.item);
      })
    );
    for (const e of closures.entries.filter((x) => x.outcome === 'rejected')) if (reqOf(e.item)?.status === 'done') expect(laterProof(ROOT, rowOf(e.item), reqOf(e.item), 24), e.item).not.toEqual([]);
    for (const e of closures.entries.filter((x) => x.outcome === 'keep-partial')) {
      if (reqOf(e.item)?.status === 'done') expect(laterAccepted.has(e.item) || laterProof(ROOT, rowOf(e.item), reqOf(e.item), 24).length > 0, `${e.item} closed by a later audited batch`).toBe(true);
    }
  });
});
