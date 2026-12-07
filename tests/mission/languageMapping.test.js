// V5-20: deterministic source -> English mapping stored with the one normalization (no LLM call).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { buildMapping, getNormalized, literalsOf, putNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

afterEach(cleanRoots);
const SHA = 'b'.repeat(64);

const VI_MASTER = [
  '## 01. Mục tiêu',
  '',
  '001. Thêm nút xuất CSV vào `src/reports/page.vue`.',
  '002. Không được đổi API `/api/v2/reports`.',
  '',
  'Ghi chú chung không có số thứ tự.',
  '',
  '003. Phát hành bản 5.0.9 sau khi test xanh.',
].join('\n');

const EN_GOOD = [
  '## 01. Goal',
  '',
  '001. Add a CSV export button to `src/reports/page.vue`.',
  '002. Do not change the `/api/v2/reports` API.',
  '',
  'General note without a number.',
  '',
  '003. Release 5.0.9 after the tests are green.',
].join('\n');

describe('buildMapping', () => {
  it('pairs labelled blocks by label and unlabelled blocks by order, with exact line ranges', () => {
    const { mapping, coverage } = buildMapping(VI_MASTER, EN_GOOD);
    expect(coverage).toMatchObject({ sourceBlocks: 5, mapped: 5, unmapped: 0, missingLiterals: 0 });
    expect(mapping.map((m) => m.label)).toEqual(['##01', '001', '002', null, '003']);
    expect(mapping.find((m) => m.label === '002')).toMatchObject({ src: [4, 4], en: [4, 4] });
    expect(mapping.find((m) => m.label === null)).toMatchObject({ src: [6, 6], en: [6, 6] });
  });

  it('labels survive reordering in the English text', () => {
    const en = ['003. Release 5.0.9 after green tests.', '', '001. Add CSV to `src/reports/page.vue`.', '', '002. Keep `/api/v2/reports`.'].join('\n');
    const src = ['001. Thêm CSV vào `src/reports/page.vue`.', '', '002. Giữ `/api/v2/reports`.', '', '003. Phát hành 5.0.9.'].join('\n');
    const { mapping } = buildMapping(src, en);
    expect(mapping.map((m) => [m.label, m.en?.[0]])).toEqual([['001', 3], ['002', 5], ['003', 1]]);
  });

  it('reports literals the English representation lost and source blocks with no counterpart', () => {
    const en = ['001. Add a CSV export button to the reports page.', '', '002. Do not change the reports API.'].join('\n');
    const { mapping, coverage } = buildMapping(VI_MASTER, en);
    expect(mapping.find((m) => m.label === '001').missing).toContain('`src/reports/page.vue`');
    expect(mapping.find((m) => m.label === '002').missing).toContain('`/api/v2/reports`');
    const r3 = mapping.find((m) => m.label === '003');
    expect(r3.en).toBeNull();
    expect(r3.missing).toContain('5.0.9');
    expect(coverage.unmapped).toBeGreaterThan(0);
    expect(coverage.missingLiterals).toBeGreaterThanOrEqual(3);
  });

  it('keeps a fenced code block (with blank lines inside) as one source block', () => {
    const src = ['001. Chạy lệnh:', '```', 'yarn test', '', 'yarn build', '```'].join('\n');
    const { mapping } = buildMapping(src, ['001. Run:', '```', 'yarn test', '', 'yarn build', '```'].join('\n'));
    expect(mapping).toHaveLength(1);
    expect(mapping[0]).toMatchObject({ src: [1, 6], en: [1, 6], missing: [] });
  });

  it('literalsOf picks paths, versions, ids and flags, not prose', () => {
    expect(literalsOf('Ship v5.0.9 for V5-20 via `ukit update` and --tools=all in src/a.js; xin chào')).toEqual(
      expect.arrayContaining(['v5.0.9', 'V5-20', '`ukit update`', '--tools', 'src/a.js']),
    );
    expect(literalsOf('xin chào các bạn')).toEqual([]);
  });

  it('lists that restart under each heading pair inside their section even when English adds an item', () => {
    const src = ['## A', '', '1. a one', '', '2. a two', '', '## B', '', '1. b one', '', '2. b two', '', '3. b three'].join('\n');
    const en = ['## A', '', '1. A one', '', '2. A two', '', '3. EXTRA', '', '## B', '', '1. B one', '', '2. B two', '', '3. B three'].join('\n');
    const { mapping, coverage } = buildMapping(src, en);
    expect(coverage.mapped).toBe(7);
    expect(mapping.map((m) => m.en[0])).toEqual([1, 3, 5, 9, 11, 13, 15]);
  });

  it.each([
    ['adds a title heading', ['# English version', '']],
    ['adds a translator note heading', ['## Translator note', '', 'Translated by the agent.', '']],
  ])('English that %s keeps every section aligned', (_n, pre) => {
    const body = ['## A', '', '1. a one `src/a.js`', '', '2. a two', '', '## B', '', '1. b one `src/b.js`', '', '2. b two', '', '3. b three'];
    const src = body.join('\n');
    const en = [...pre, ...body].join('\n');
    const { mapping, coverage } = buildMapping(src, en);
    expect(coverage).toMatchObject({ mapped: 7, missingLiterals: 0 });
    expect(mapping.map((m) => m.en[0] - pre.length)).toEqual([1, 3, 5, 7, 9, 11, 13]);
  });

  it('English that drops a heading still pairs the remaining sections', () => {
    const src = ['## A', '', '1. a one', '', '2. a two', '', '## B', '', '1. b one', '', '2. b two', '', '3. b three'].join('\n');
    const en = ['1. A one', '', '2. A two', '', '## B', '', '1. B one', '', '2. B two', '', '3. B three'].join('\n');
    const { mapping } = buildMapping(src, en);
    const byLine = Object.fromEntries(mapping.map((m) => [m.src[0], m.en?.[0] ?? null]));
    expect(byLine).toMatchObject({ 7: 5, 9: 7, 11: 9, 13: 11 });
    expect(mapping.filter((m) => m.en).length).toBeGreaterThanOrEqual(6);
  });

  it('a path ending a sentence is not reported missing when the English moves it mid-sentence', () => {
    expect(literalsOf('Sửa src/a.js. Rồi chạy v5.0.9.')).toEqual(['src/a.js', 'v5.0.9']);
    expect(buildMapping('Sửa src/a.js. Rồi chạy', 'Edit src/a.js and run').mapping[0].missing).toEqual([]);
    expect(buildMapping('Sửa src/b.js.', 'Edit src/b.js now').mapping[0].missing).toEqual([]);
  });

  it('look-alike sections are told apart by shared literals', () => {
    const src = ['## A', '', '1. sửa `p/a`', '', '## B', '', '1. sửa `p/b`', '', '## C', '', '1. sửa `p/c`'].join('\n');
    const en = ['## A', '', '1. fix `p/a`', '', '## C', '', '1. fix `p/c`'].join('\n');
    const { mapping } = buildMapping(src, en);
    const at = (l) => mapping.find((m) => m.src[0] === l);
    expect(at(9).en[0]).toBe(5);
    expect(at(11)).toMatchObject({ en: [7, 7], missing: [] });
  });

  it('a path longer than the literal cap is not reported as missing', () => {
    const long = `src/${'d/'.repeat(150)}file.js`;
    const { mapping } = buildMapping(`001. Sửa ${long}`, `001. Fix ${long}`);
    expect(mapping[0].missing).toEqual([]);
  });

  it('a literal that moved to another block is flagged; a version prefix is not a match', () => {
    const src = ['001. Dùng `ukit update`.', '', '002. Bản 5.0 thôi.'].join('\n');
    const en = ['001. Use the updater.', '', '002. Only 5.0.9, run `ukit update`.'].join('\n');
    const { mapping } = buildMapping(src, en);
    expect(mapping[0].missing).toEqual(['`ukit update`']);
    expect(mapping[1].missing).toEqual(['5.0']);
  });

  it('prose lines starting with a version or an id are not block labels', () => {
    const src = ['001. Ghi chú', '5.0.9 phát hành sau', 'V5-20 xong'].join('\n');
    expect(buildMapping(src, src).mapping).toHaveLength(1);
  });

  it('stays fast on a 200 KB master with long tokens without spaces', () => {
    const blob = 'Ab9_'.repeat(50000);
    const minified = Array.from({ length: 4000 }, (_, i) => `a${i}.b${i}-c${i}`).join('');
    const t0 = Date.now();
    literalsOf(blob); literalsOf(minified);
    const big = Array.from({ length: 3000 }, (_, i) => `${i + 1}. Mục ${i} trong src/m${i}.js bản 5.0.${i}`).join('\n\n');
    buildMapping(big, big.replace(/Mục/g, 'Item'));
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it('empty inputs are safe', () => {
    expect(buildMapping('', '').coverage).toMatchObject({ sourceBlocks: 0, mapped: 0 });
    expect(buildMapping(null, undefined).mapping).toEqual([]);
  });
});

describe('putNormalized stores the mapping', () => {
  it('fills mapping[] and coverage from the source when no mapping is passed; still budget 1', async () => {
    const c = await setup('sA');
    const r = putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: SHA, english: EN_GOOD, source: VI_MASTER });
    expect(r.ok).toBe(true);
    const rec = getNormalized(c.projectRoot, c.missionId, SHA);
    expect(rec.mapping).toHaveLength(5);
    expect(rec.coverage.mapped).toBe(5);
    expect(rec.mappingMethod).toBe('deterministic-blocks-v1');
    expect(rec.calls).toBe(1);
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: SHA, english: 'x', source: VI_MASTER }).reason).toBe('budget-exhausted');
  });

  it('an explicit mapping wins; no source keeps the legacy empty mapping', async () => {
    const c = await setup('sA');
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: SHA, english: EN_GOOD, mapping: [{ src: [1, 1], en: [1, 1] }], source: VI_MASTER });
    expect(getNormalized(c.projectRoot, c.missionId, SHA).mapping).toEqual([{ src: [1, 1], en: [1, 1] }]);
    const sha2 = 'c'.repeat(64);
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: sha2, english: EN_GOOD });
    const legacy = getNormalized(c.projectRoot, c.missionId, sha2);
    expect(legacy.mapping).toEqual([]);
    expect(legacy.coverage).toBeUndefined();
  });
});

describe('buildMapping source spans', () => {
  it('each mapped obligation carries the char span of its source block', async () => {
    const { buildMapping } = await import('../../template_project/.claude/ukit/runtime/mission/language.mjs');
    const source = '1. Thêm nút xuất.\n2. Hỗ trợ CSV.\r\n\r\n3. Không đổi `a.js`.';
    const { mapping } = buildMapping(source, '1. Add export button.\n2. Support CSV.\n\n3. Do not change `a.js`.');
    expect(mapping).toHaveLength(3);
    expect(mapping.map((m) => source.slice(m.srcSpan.start, m.srcSpan.end))).toEqual(['1. Thêm nút xuất.', '2. Hỗ trợ CSV.', '3. Không đổi `a.js`.']);
    expect(mapping.every((m) => m.en)).toBe(true);
  });
});
