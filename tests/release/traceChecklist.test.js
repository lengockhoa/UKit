import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseMaster, textSha, applySeeds, makeResolver, verifyRows, renderReport, readRows } from '../../scripts/release/trace-master.mjs';

// Goal 22 is a checklist ("- [ ] G22-001 · text", hook appendix "- [ ] G22-H001 · text"), not "001." lines.
const repo = path.resolve(import.meta.dirname, '..', '..');
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim().slice(0, 12);
const items = (n, prefix = '') => Array.from({ length: n }, (_, i) => `- [ ] G22-${prefix}${String(i + 1).padStart(3, '0')} · Item ${prefix}${i + 1}`);
const g22 = ['# UKit V5 • Mục tiêu 22 — Hoàn thành prompt', '', '### 1. Scenario', ...items(55), '', '## Hooks', ...items(3, 'H')].join('\n');

describe('trace-master Goal 22 checklist', () => {
  it('parses workbook and hook-appendix ids; H-ids order after the workbook ids', () => {
    const p = parseMaster(g22);
    expect(p.kind).toBe('checklist');
    expect(p.reqs).toHaveLength(58);
    expect(p.reqs[0]).toEqual({ id: '001', text: 'Item 1' });
    expect(p.reqs.at(-1)).toEqual({ id: 'H003', text: 'Item H3' });
    const seeds = [{ row: 'G22', from: 1, to: 55, status: 'done', refs: [`commit:${head}`] }, { row: 'G22', from: 1001, to: 1002, status: 'na', refs: [], gap: 'N/A: out of scope' }];
    const { requirements } = applySeeds('G22', p, seeds, makeResolver(repo));
    expect(requirements.filter((r) => r.status === 'done')).toHaveLength(55);
    expect(requirements.find((r) => r.id === 'H001')).toMatchObject({ status: 'na', gap: 'N/A: out of scope' });
    expect(requirements.find((r) => r.id === 'H003')).toMatchObject({ status: 'open' });
  });

  it('a small checklist-only extract (<50 items) still parses as checklist ids', () => {
    const p = parseMaster(['# UKit V5 • Mục tiêu 22', ...items(3), ...items(2, 'H')].join('\n'));
    expect(p.kind).toBe('checklist');
    expect(p.reqs.map((r) => r.id)).toEqual(['001', '002', '003', 'H001', 'H002']);
  });

  it('n/a needs a reason like partial/open', () => {
    const row = { row: 'G22', idScheme: 'checklist (G22-NNN, G22-HNNN)', refs: {}, requirements: [
      { id: '001', textSha: textSha('x'), status: 'na', evidence: [], gap: '' }] };
    expect(verifyRows([row], repo).errors.join('\n')).toMatch(/001: na without a gap note/);
  });

  it('report annotates checklist items with N/A label and reason; reworded items are unmatched', () => {
    const row = { row: 'G22', idScheme: 'checklist (G22-NNN, G22-HNNN)', refs: { r1: `commit:${head}` }, requirements: [
      { id: '001', textSha: textSha('Item 1'), status: 'done', evidence: ['r1'], gap: '' },
      { id: '002', textSha: textSha('Item 2'), status: 'na', evidence: [], gap: 'N/A: platform' },
      { id: 'H001', textSha: textSha('Other wording'), status: 'done', evidence: ['r1'], gap: '' }] };
    const master = ['# UKit V5 • Mục tiêu 22 — x', '- [ ] G22-001 · Item 1', '- [ ] G22-002 · Item 2', '- [ ] G22-H001 · Item H1'].join('\n');
    const { text, totals } = renderReport(master, [row], { now: 'T' });
    expect(totals).toMatchObject({ done: 1, na: 1, unmatched: 1 });
    expect(text).toMatch(/G22-002 · Item 2\n {5}↳ \[KHÔNG ÁP DỤNG\]\n {7}Lý do: N\/A: platform/);
    expect(text).toMatch(/G22-H001 · Item H1\n {5}↳ \[KHÔNG ĐỐI CHIẾU ĐƯỢC\]/);
    expect(text).toContain('| G22 | 3 | 1 | 0 | 0 | 1 | 1 |');
  });

  it('the committed ledger carries the G22 row with all 298 ids', () => {
    const rows = readRows(path.join(repo, 'docs/release/v5-trace'));
    const r = rows.find((x) => x.row === 'G22');
    expect(r.requirements).toHaveLength(298);
    expect(r.requirements.filter((q) => q.id.startsWith('H'))).toHaveLength(48);
  });
});
