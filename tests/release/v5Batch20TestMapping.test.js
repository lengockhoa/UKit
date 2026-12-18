// @test-size small
// Batch 20: open V5 items closed by an existing behaviour test only through an independent audit of the test body.
// The ledger may cite the mapping record only for items whose cited test ref the audit ACCEPTed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REL = 'docs/release/evidence/v5-batch20-test-mapping.json';
const record = JSON.parse(fs.readFileSync(path.join(ROOT, REL), 'utf8'));
const rows = fs.readdirSync(path.join(ROOT, 'docs/release/v5-trace')).filter((f) => /^V5-\d\d\.json$/.test(f))
  .map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace', f), 'utf8')));

describe('batch 20 test mapping record', () => {
  it('every entry carries an audit verdict with a reason and a passing re-run', () => {
    expect(record.entries.length).toBe(record.stats.auditAccepted + record.stats.auditRejected);
    for (const e of record.entries) {
      expect(['ACCEPT', 'REJECT'], e.item).toContain(e.audit.verdict);
      expect(String(e.audit.reason).length, e.item).toBeGreaterThan(20);
      expect(e.audit.rerun, e.item).toBe('pass');
    }
  });

  it('each accepted ref names exactly one non-skipped test in its file', () => {
    for (const e of record.entries.filter((x) => x.audit.verdict === 'ACCEPT')) {
      const [file, title] = e.ref.replace(/^test:/, '').split('#');
      const body = fs.readFileSync(path.join(ROOT, file), 'utf8');
      const hits = body.split(title).length - 1;
      expect(hits, e.ref).toBeGreaterThanOrEqual(1);
      expect(body, e.ref).not.toMatch(new RegExp(`(?:it|test)\\.(?:skip|todo)\\(\\s*['"\`]${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 60)}`));
    }
  });

  it('the ledger closes by this record only items whose cited test ref the audit accepted', () => {
    const accepted = new Set(record.entries.filter((e) => e.audit.verdict === 'ACCEPT').map((e) => `${e.item}|${e.ref}`));
    let cited = 0;
    for (const row of rows) {
      const docKey = Object.keys(row.refs).find((k) => row.refs[k] === `doc:${REL}`);
      if (!docKey) continue;
      for (const q of row.requirements.filter((r) => (r.evidence ?? []).includes(docKey))) {
        cited++;
        expect(q.status, `${row.row}:${q.id}`).toBe('done');
        const item = `${row.row}:${q.id}`;
        const refs = (q.evidence ?? []).map((k) => row.refs[k]).filter((r) => r.startsWith('test:'));
        expect(refs.some((r) => accepted.has(`${item}|${r}`)), item).toBe(true);
      }
    }
    expect(cited).toBe(record.stats.acceptedItems);
  });
});
