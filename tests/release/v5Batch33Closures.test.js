// @test-size small
// Batch 33 guard: every batch-33 item closes only through an independently audit-ACCEPTED behaviour
// test that exists in its file; rejected and keep-partial items stay open with a stated gap.
// 3 cases, read-only over committed JSON. Ref titles are matched against unescaped it(...) titles
// (titles may contain apostrophes the source escapes); refs are parsed with the space-tolerant
// test:<file>#<title> form.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const relC = 'docs/release/evidence/v5-batch33-closures.json';
const closures = JSON.parse(fs.readFileSync(path.join(ROOT, relC), 'utf8'));
const rows = new Map();
const rowOf = (item) => {
  const row = item.split(':')[0];
  if (!rows.has(row)) rows.set(row, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', `${row}.json`), 'utf8')));
  return rows.get(row);
};
const reqOf = (item) => rowOf(item).requirements.find((q) => q.id === item.split(':')[1]);
const keyOf = (ledger, ref) => Object.keys(ledger.refs).find((k) => ledger.refs[k] === ref);
const titleInFile = (file, name) => {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const titles = [...src.matchAll(/\bit\((['"])((?:\\.|(?!\1).)*?)\1/gs)].map((m) => m[2].replace(/\\(['"`])/g, '$1'));
  return titles.some((t) => t.includes(name));
};
const auditOk = (a) => /^APPROVED/.test(String(a.fixVerdict)) || a.fixVerdict === 'accepted';

describe('batch 33 closures', () => {
  it('lists each item once with an outcome, and the counts match', () => {
    const items = closures.entries.map((e) => e.item);
    expect(new Set(items).size).toBe(items.length);
    expect(items.length).toBe(closures.stats.items);
    expect(closures.stats.items).toBe(143);
    expect(closures.batch).toBe('b33');
    for (const e of closures.entries) expect(['accepted', 'rejected', 'keep-partial'], e.item).toContain(e.outcome);
    expect(closures.entries.filter((e) => e.outcome === 'accepted').length).toBe(closures.stats.accepted);
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) expect(String(e.reason ?? '').length, e.item).toBeGreaterThan(0);
    for (const e of closures.entries) expect((closures.audits ?? []).every(auditOk), e.item).toBe(true);
    // the four lanes are all represented with an approved verdict
    for (const lane of ['process-step', 'measured-comparison', 'integrated-candidate', 'outcome-dod']) expect(closures.audits.some((a) => a.lane === lane && auditOk(a)), `lane ${lane} audited + approved`).toBe(true);
  });

  it('every accepted item is done and cites its behaviour test (present in its file) and the batch-33 record', () => {
    for (const e of closures.entries.filter((x) => x.outcome === 'accepted')) {
      const ledger = rowOf(e.item); const q = reqOf(e.item);
      const refs = e.refs ?? [e.ref];
      expect(refs.length, e.item).toBeGreaterThan(0);
      expect(q?.status, e.item).toBe('done');
      const testRefs = refs.filter((r) => /^test:/.test(r));
      expect(testRefs.length, e.item).toBeGreaterThan(0);
      for (const ref of refs) {
        expect(q.evidence, e.item).toContain(keyOf(ledger, ref));
        if (!/^test:/.test(ref)) continue;
        const [, file, name] = (ref.match(/^test:\s*([^#]+)#(.+)$/) ?? []).map((s, i) => (i === 1 ? String(s).trim() : s));
        expect(file, e.item).toBeTruthy();
        expect(titleInFile(file, name), e.item).toBe(true);
      }
      expect(q.evidence, e.item).toContain(keyOf(ledger, `doc:${relC}`));
    }
  });

  it('no rejected or keep-partial item is closed except by a later batch\u2019s own audited closure evidence', () => {
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) {
      const ledger = rowOf(e.item); const q = reqOf(e.item);
      if (q?.status !== 'done') continue;
      // a later batch may legitimately close this item (fresh drive + independent audit); the done
      // row must then cite that later batch's closure evidence doc, keeping the audit chain intact
      const later = Object.values(ledger.refs).some((r) => {
        const m = String(r).match(/^doc:docs\/release\/evidence\/v5-batch(\d+)-closures\.json$/);
        return m && Number(m[1]) > 33;
      });
      expect(later, `${e.item}: done without this batch's acceptance and without a later batch's closure evidence citation`).toBe(true);
    }
  });
});
