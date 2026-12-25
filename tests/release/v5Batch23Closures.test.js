// @test-size small
// Batch 23 guard: (1) the 60 items rejected in batches 21-22 close only through an independently audit-ACCEPTED rewritten
// test, otherwise stay partial with a reason; (2) owner-class n/a decisions cover the frozen snapshot exactly, only the three
// n/a categories become `na`, and every artifact/product verdict stays open. 7 cases, read-only over committed JSON.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const relC = 'docs/release/evidence/v5-batch23-closures.json';
const relN = 'docs/release/evidence/v5-batch23-na-decisions.json';
const closures = JSON.parse(fs.readFileSync(path.join(ROOT, relC), 'utf8'));
const review = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-na-review-2026-12-23.json'), 'utf8'));
const decisions = JSON.parse(fs.readFileSync(path.join(ROOT, relN), 'utf8'));
const rows = new Map();
const rowOf = (item) => {
  const row = item.split(':')[0];
  if (!rows.has(row)) rows.set(row, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', `${row}.json`), 'utf8')));
  return rows.get(row);
};
const reqOf = (item) => rowOf(item).requirements.find((q) => q.id === item.split(':')[1]);
const keyOf = (ledger, ref) => Object.keys(ledger.refs).find((k) => ledger.refs[k] === ref);
const NA = new Set(['na:heading', 'na:build-process', 'na:superseded']);

describe('batch 23 rewrites of the audit-rejected items', () => {
  it('covers the 60 rejected items exactly once, each with an outcome and counts that match', () => {
    const items = closures.entries.map((e) => e.item);
    expect(items.length).toBe(60);
    expect(new Set(items).size).toBe(60);
    for (const e of closures.entries) expect(['accepted', 'rejected', 'keep-partial'], e.item).toContain(e.outcome);
    expect(closures.entries.filter((e) => e.outcome === 'accepted').length).toBe(closures.stats.accepted);
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) expect(String(e.reason ?? '').length, e.item).toBeGreaterThan(0);
  });

  it('every accepted item is done and cites its behaviour test (present in its file) and the batch-23 record', () => {
    for (const e of closures.entries.filter((x) => x.outcome === 'accepted')) {
      const ledger = rowOf(e.item); const q = reqOf(e.item);
      expect(q?.status, e.item).toBe('done');
      expect(q.evidence, e.item).toContain(keyOf(ledger, e.ref));
      expect(q.evidence, e.item).toContain(keyOf(ledger, `doc:${relC}`));
      const [, file, name] = e.ref.match(/^test:([^#]+)#(.+)$/) ?? [];
      expect(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(name), e.item).toBe(true);
    }
  });

  // Later proof may close such an item, but only a test written after this batch whose title names the row itself.
  it('a rejected or keep-partial item is closed only by a later test that names the row', () => {
    for (const e of closures.entries.filter((x) => x.outcome !== 'accepted')) {
      const q = reqOf(e.item);
      if (q?.status !== 'done') continue;
      const later = q.evidence.map((k) => rowOf(e.item).refs[k]).filter((r) => {
        const [, batch, title] = r.match(/^test:tests\/trace\/b(\d+)\/[^#]+#(.*)$/s) ?? [];
        return Number(batch) > 23 && title.includes(e.item);
      });
      expect(later, e.item).not.toEqual([]);
    }
  });
});

describe('batch 23 owner-class decisions', () => {
  it('records one decision per frozen snapshot key with stats that match', () => {
    const keys = decisions.decisions.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBe(Object.values(decisions.stats).reduce((a, b) => a + b, 0));
    for (const d of decisions.decisions) expect([...NA, 'artifact', 'product'], d.key).toContain(d.verdict);
  });

  it('every n/a decision is na in the ledger with an owner-delegated gap and a reason, superseded ones cite a directive', () => {
    for (const d of decisions.decisions.filter((x) => NA.has(x.verdict))) {
      const q = reqOf(d.key); const ledger = rowOf(d.key);
      // later proof may close such a row, but only a test written after this batch, and then the n/a decision is no longer cited
      if (q?.status === 'done') {
        const refs = q.evidence.map((k) => ledger.refs[k]);
        expect(refs.some((r) => Number(r.match(/^test:tests\/trace\/b(\d+)\//)?.[1]) > 23), d.key).toBe(true); expect(refs, d.key).not.toContain(`doc:${relN}`); expect(q.gap, d.key).toBe('');
        continue;
      }
      expect(q?.status, d.key).toBe('na');
      expect(q.gap, d.key).toMatch(/^N\/A \(Sol\+Opus, owner-delegated 2026-12-16\): na:/);
      expect(q.evidence, d.key).toContain(keyOf(ledger, `doc:${relN}`));
      expect(String(d.reason).length, d.key).toBeGreaterThan(10);
      expect(String(d.independentCheck ?? '').length, d.key).toBeGreaterThan(0);
      if (d.verdict === 'na:superseded') expect(String(d.directive ?? ''), d.key).toMatch(/§4\.4|PROJECT_IMPORTANT/);
    }
  });

  it('an artifact or product decision is marked na only where the later review with the advisor accepted it', () => {
    const ruled = Object.values(review.accepted).flat();
    expect(ruled.filter((x) => review.refused.items.includes(x))).toEqual([]);
    for (const x of review.refused.items) expect(reqOf(x)?.status, x).not.toBe('na');
    for (const d of decisions.decisions.filter((x) => !NA.has(x.verdict))) {
      if (reqOf(d.key)?.status === 'na') {
        expect(ruled, d.key).toContain(d.key);
        expect(reqOf(d.key).gap, d.key).toMatch(/reviewed 2026-12-23\): na:(condition-unmet|heading) /);
      }
      expect(String(d.need ?? d.reason).length, d.key).toBeGreaterThan(0);
    }
  });

  it('identical sentences never get an n/a and a non-n/a verdict', () => {
    const byText = new Map();
    for (const d of decisions.decisions) { const t = d.text.replace(/^\[[^\]]*\]\s*/, '').trim().toLowerCase(); (byText.get(t) ?? byText.set(t, []).get(t)).push(d); }
    for (const [t, list] of byText) expect(new Set(list.map((d) => NA.has(d.verdict))).size, t).toBe(1);
  });
});
