// Cap23 requirement ledger (docs/release/v5-trace/CAP23.json): 800 rows, closed status vocabulary, and every claim backed
// by evidence that resolves mechanically. Read-only: no runtime, no engine.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAP23_STATUSES, textSha, verifyCap23, main } from '../../scripts/release/trace-master.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledger = JSON.parse(fs.readFileSync(path.join(root, 'docs/release/v5-trace/CAP23.json'), 'utf8'));
const spec = fs.readFileSync(path.join(root, 'docs/design/code-mode/requirements.txt'), 'utf8')
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const [id, section, ...t] = l.split('|'); return { id, section, text: t.join('|') }; });
const refOf = (q) => (q.evidence ?? []).map((k) => ledger.refs[k]);

describe('Cap23 traceability ledger', () => {
  it('covers all 800 requirement ids in order, each once', () => {
    expect(spec).toHaveLength(800);
    expect(ledger.requirements.map((q) => q.id)).toEqual(spec.map((q) => q.id));
    expect(new Set(ledger.requirements.map((q) => q.id)).size).toBe(800);
    expect(spec.map((q) => Number(q.id))).toEqual(Array.from({ length: 800 }, (_, i) => i + 1));
  });

  it('binds every row to the current requirement text and section', () => {
    for (const [i, q] of ledger.requirements.entries()) {
      expect(q.textSha, q.id).toBe(textSha(spec[i].text));
      expect(q.section, q.id).toBe(spec[i].section);
    }
  });

  it('every status is one of the allowed values', () => {
    for (const q of ledger.requirements) expect(CAP23_STATUSES, q.id).toContain(q.status);
  });

  it('every PASS row cites evidence that resolves', () => {
    const passes = ledger.requirements.filter((q) => q.status === 'PASS');
    expect(passes.length).toBeGreaterThan(0);
    for (const q of passes) expect(refOf(q).length, q.id).toBeGreaterThan(0);
    expect(verifyCap23(ledger, root).errors).toEqual([]);
  });

  it('cited test files exist and the cited titles appear in them', () => {
    const tests = Object.values(ledger.refs).filter((r) => r.startsWith('test:'));
    expect(tests.length).toBeGreaterThan(0);
    for (const r of tests) {
      const [file, ...name] = r.slice(5).split('#');
      const abs = path.join(root, file);
      expect(fs.existsSync(abs), r).toBe(true);
      const src = fs.readFileSync(abs, 'utf8');
      const title = name.join('#');
      expect(src.includes(title) || src.includes(title.replace(/'/g, "\\'")), r).toBe(true);
    }
  });

  it('FAIL, BLOCKED, NOT_APPLICABLE and VERIFICATION_PENDING rows carry a reason', () => {
    for (const q of ledger.requirements.filter((x) => x.status !== 'PASS')) expect(String(q.gap).trim().length, `${q.id} ${q.status}`).toBeGreaterThan(20);
    for (const q of ledger.requirements.filter((x) => x.status === 'NOT_APPLICABLE')) expect(q.gap, q.id).toMatch(/[a-z]{4}/);
  });

  it('a VERIFICATION_PENDING row names the run it waits for', () => {
    for (const q of ledger.requirements.filter((x) => x.status === 'VERIFICATION_PENDING')) {
      expect(q.gap, q.id).toMatch(/suite|soak|review|CI|report|run|ship|bench|cargo audit|3-OS|install/i);
    }
  });

  it('the checker refuses a PASS without a strong reference and a non-PASS without a reason', () => {
    const base = { row: 'X', refs: { r1: 'doc:docs/design/code-mode/README.md' }, requirements: [] };
    const sha = textSha('x');
    const bad = verifyCap23({ ...base, requirements: [
      { id: '001', textSha: sha, status: 'PASS', evidence: ['r1'], gap: '' },
      { id: '002', textSha: sha, status: 'FAIL', evidence: [], gap: '' },
      { id: '003', textSha: sha, status: 'MAYBE', evidence: [], gap: 'x' },
    ] }, root);
    expect(bad.errors.join('\n')).toMatch(/001: PASS without a resolvable/);
    expect(bad.errors.join('\n')).toMatch(/002: FAIL without a reason/);
    expect(bad.errors.join('\n')).toMatch(/003: bad status MAYBE/);
  });

  it('trace-master verify accepts the committed ledger', () => {
    expect(main(['verify'], root)).toBe(0);
  });
});
