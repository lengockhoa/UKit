// V5-01 wave-6 (121-127, 281-284): requirement mapping fidelity on a matched VI/EN master, against an independently written inventory.
import { describe, expect, it } from 'vitest';
import { buildMapping, forceOf, literalsOf } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

// Expected inventory written by hand BEFORE running the mapper: label -> [source line, literals, forces].
const VI = [
  '## 01. Phạm vi',
  '001. Phải giữ `src/a.js` ở phiên bản 2.3.18 và tối đa 40 ca.',
  '002. Không được xóa tệp nhật ký.',
  '## 02. Ngoại lệ',
  '003. Ngoại lệ: nếu cờ --force có mặt thì cho phép ghi đè.',
  '## Phụ lục cuối',
  '004. Ví dụ: có thể thêm `docs/final.md`.',
].join('\n');
const EN = [
  '## 01. Scope',
  '001. Must keep `src/a.js` at version 2.3.18 and at most 40 cases.',
  '002. Must not delete the log file.',
  '## 02. Exception',
  '003. Exception: if the --force flag is present then allow overwriting.',
  '## Final appendix',
  '004. For example, optionally add `docs/final.md`.',
].join('\n');
const INVENTORY = [
  { label: '001', line: 2, lits: ['`src/a.js`', '2.3.18', '40'], force: ['mandatory'] },
  { label: '002', line: 3, lits: [], force: ['negation'] },
  { label: '003', line: 5, lits: ['--force'], force: ['condition'] },
  { label: '004', line: 7, lits: ['`docs/final.md`'], force: ['optional'] },
];

describe('independent inventory vs mapper', () => {
  // V5-01 #281 #282
  it('every inventory item maps to its source line, in order, including the final appendix', () => {
    const { mapping, coverage } = buildMapping(VI, EN);
    const items = mapping.filter((m) => m.label && /^\d{3}$/.test(m.label));
    expect(items.map((m) => [m.label, m.src[0]])).toEqual(INVENTORY.map((i) => [i.label, i.line]));
    expect(items.map((m) => m.en[0])).toEqual(INVENTORY.map((i) => i.line));
    expect(coverage.unmapped).toBe(0);
    expect(mapping.at(-1).src[1]).toBe(VI.split('\n').length);
  });
  // V5-01 #125 #284
  it('literals, limits, negation and a condition split across sections are all preserved', () => {
    const { mapping } = buildMapping(VI, EN);
    for (const inv of INVENTORY) {
      const m = mapping.find((x) => x.label === inv.label);
      expect(literalsOf(VI.split('\n')[inv.line - 1].replace(/^\d{3}\. /, '')).sort()).toEqual([...inv.lits].sort());
      expect(m.missing).toEqual([]);
      expect(m.forceLost).toEqual([]);
      expect(forceOf(VI.split('\n')[inv.line - 1])).toEqual(expect.arrayContaining(inv.force));
    }
  });
  // V5-01 #125 #284
  it('dropping the trigger of a conditional rule, a negation or a limit is reported on that block only', () => {
    const lost = EN.replace('if the --force flag is present then allow overwriting', 'allow overwriting')
      .replace('Must not delete', 'Delete').replace('at most 40 cases', 'at most forty cases');
    const { mapping } = buildMapping(VI, lost);
    const by = (l) => mapping.find((x) => x.label === l);
    expect(by('003')).toMatchObject({ missing: ['--force'], forceLost: ['condition'] });
    expect(by('002').forceLost).toEqual(['negation']);
    expect(by('001').missing).toEqual(['40']);
    expect(by('004')).toMatchObject({ missing: [], forceLost: [] });
  });
  // V5-01 #125
  it('swapped ordering of two labelled rules keeps each rule paired by label, not by position', () => {
    const swapped = EN.replace('001. Must keep `src/a.js` at version 2.3.18 and at most 40 cases.', 'X').replace('002. Must not delete the log file.', '001. Must keep `src/a.js` at version 2.3.18 and at most 40 cases.').replace('X', '002. Must not delete the log file.');
    const { mapping } = buildMapping(VI, swapped);
    expect(mapping.find((m) => m.label === '001').en[0]).toBe(3);
    expect(mapping.find((m) => m.label === '002').en[0]).toBe(2);
    expect(mapping.find((m) => m.label === '001').missing).toEqual([]);
  });
  // V5-01 #281
  it('the span of the final appendix block is a char range that slices back to the exact source text', () => {
    const { mapping } = buildMapping(VI, EN);
    const last = mapping.at(-1);
    expect(VI.slice(last.srcSpan.start, last.srcSpan.end)).toBe('004. Ví dụ: có thể thêm `docs/final.md`.');
  });
});
