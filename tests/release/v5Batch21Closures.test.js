// @test-size small
// Batch 21 closure guard: the ledger closes exactly the batch-21 items an independent read-only audit accepted,
// each through its own behaviour test ref; rejected or unaudited items are never closed by the batch-21 record.
// 4 cases, read-only over committed JSON.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rel = 'docs/release/evidence/v5-batch21-closures.json';
const record = JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const rows = new Map();
const rowOf = (item) => {
  const row = item.split(':')[0];
  if (!rows.has(row)) rows.set(row, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', `${row}.json`), 'utf8')));
  return rows.get(row);
};
const reqOf = (item) => rowOf(item).requirements.find((q) => q.id === item.split(':')[1]);
const keyOf = (ledger, ref) => Object.keys(ledger.refs).find((k) => ledger.refs[k] === ref);

describe('batch 21 closures follow the independent audit', () => {
  it('the record counts match its entries and every entry carries an audit verdict', () => {
    const accepted = record.entries.filter((e) => e.audit.verdict === 'accepted');
    expect(accepted.length).toBe(record.stats.accepted);
    expect(accepted.length).toBeGreaterThan(0);
    for (const e of record.entries) expect(['accepted', 'rejected', 'not-audited'], e.item).toContain(e.audit.verdict);
    for (const e of record.entries.filter((x) => x.audit.verdict === 'rejected')) expect(String(e.audit.reason ?? '').length, e.item).toBeGreaterThan(0);
  });

  it('every accepted item is done and cites both its behaviour test and the batch-21 record', () => {
    for (const e of record.entries.filter((x) => x.audit.verdict === 'accepted')) {
      const ledger = rowOf(e.item); const q = reqOf(e.item);
      expect(q?.status, e.item).toBe('done');
      expect(q.evidence, e.item).toContain(keyOf(ledger, e.ref));
      expect(q.evidence, e.item).toContain(keyOf(ledger, `doc:${rel}`));
    }
  });

  it('no item is closed by the batch-21 record alone unless the audit accepted it', () => {
    const accepted = new Set(record.entries.filter((e) => e.audit.verdict === 'accepted').map((e) => e.item));
    for (const e of record.entries.filter((x) => x.audit.verdict !== 'accepted')) {
      const ledger = rowOf(e.item); const q = reqOf(e.item);
      if (q.status !== 'done') continue;
      const docKey = keyOf(ledger, `doc:${rel}`);
      const other = q.evidence.filter((k) => k !== docKey && ledger.refs[k] !== e.ref);
      expect(accepted.has(e.item) || other.length > 0, e.item).toBe(true);
    }
  });

  it('every accepted test ref names a test that exists in its file', () => {
    for (const e of record.entries.filter((x) => x.audit.verdict === 'accepted')) {
      const [, file, name] = e.ref.match(/^test:([^#]+)#(.+)$/) ?? [];
      expect(file, e.item).toBeTruthy();
      expect(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(name), e.item).toBe(true);
    }
  });
});
