// V5-20 wave 5: semantic fidelity and literal checks of the one stored English representation (deterministic, no LLM).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { buildMapping, forceOf, getNormalized, literalsOf, putNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

afterEach(cleanRoots);
const SHA = 'd'.repeat(64);

// Matched masters: same requirements, one negative condition, one conditional exception, exact literals.
const VI = [
  '## 01. Phạm vi',
  '',
  '001. Phải ghi kết quả vào `src/reports/export.js` với tỉ lệ 0.75 và bản v5.2.36.',
  '002. Không được đổi tên README.md hay gọi https://api.example.com/v2/reports.',
  '003. Nếu kiểm tra thất bại sau lần thử lại thứ 2 thì dừng lại, trừ khi chủ dự án cho phép.',
  '004. Có thể thêm ví dụ, chẳng hạn nút "Xuất CSV".',
  '005. Bước 1 chạy `yarn test`, bước 2 chạy `yarn build` theo đúng thứ tự.',
].join('\n');
const EN = [
  '## 01. Scope',
  '',
  '001. Must write the result to `src/reports/export.js` with ratio 0.75 and version v5.2.36.',
  '002. Do not rename README.md and do not call https://api.example.com/v2/reports.',
  '003. If the check fails after retry 2 then stop, unless the owner allows it.',
  '004. You may add examples, for example a "Xuất CSV" button.',
  '005. Step 1 runs `yarn test`, step 2 runs `yarn build` in this exact order.',
].join('\n');
const byLabel = (m, l) => m.mapping.find((x) => x.label === l);

describe('literal checks', () => {
  // V5-20 #303
  it('includes decimal, version, path, quote and casing-sensitive literals', () => {
    const lits = literalsOf(VI);
    expect(lits).toEqual(expect.arrayContaining(['`src/reports/export.js`', '0.75', 'v5.2.36', 'README.md', 'https://api.example.com/v2/reports', 'Xuất CSV', '`yarn test`']));
    const casing = buildMapping('001. Không đổi README.md.', '001. Do not rename readme.md.');
    expect(casing.mapping[0].missing).toEqual(['README.md']);
  });
  // V5-20 #104
  it('preserves exact command and code literals regardless of language', () => {
    const lost = buildMapping('005. Chạy `yarn test` rồi `yarn build`.', '005. Run `yarn tests` then `yarn build`.');
    expect(lost.mapping[0].missing).toEqual(['`yarn test`']);
    const kept = buildMapping('005. Run `yarn test` then `yarn build`.', '005. Run `yarn test` then `yarn build`.');
    expect(kept.mapping[0].missing).toEqual([]);
  });
  // V5-20 #106
  it('uses deterministic checks for schemes, ids, limits and retained text', () => {
    const src = '001. Gọi https://api.example.com/v2 cho V5-20, giới hạn 40 ca, giữ "Đã lưu".';
    const en = '001. Call http://api.example.com/v2 for V5-21, limit 30 cases, keep "Saved".';
    const r = buildMapping(src, en).mapping[0];
    expect(r.missing).toEqual(expect.arrayContaining(['https://api.example.com/v2', 'V5-20', '40', 'Đã lưu']));
    expect(buildMapping(src, en)).toEqual(buildMapping(src, en));
  });
  // V5-20 #63 #264
  it('preserves required localized product output inside the English working view', () => {
    const ok = buildMapping('004. Nút ghi "Xuất CSV".', '004. The button reads "Xuất CSV".');
    expect(ok.mapping[0].missing).toEqual([]);
    const translated = buildMapping('004. Nút ghi "Xuất CSV".', '004. The button reads "Export CSV".');
    expect(translated.mapping[0].missing).toEqual(['Xuất CSV']);
  });
});

describe('force and ordering', () => {
  // V5-20 #102
  it('preserves negation, applicability conditions and side-effect constraints', () => {
    const good = buildMapping(VI, EN);
    expect(byLabel(good, '002').forceLost).toEqual([]);
    expect(byLabel(good, '003').forceLost).toEqual([]);
    const bad = buildMapping(VI, EN.replace('002. Do not rename README.md and do not call', '002. Rename README.md and call').replace('003. If the check fails after retry 2 then stop, unless the owner allows it.', '003. Stop after retry 2.'));
    expect(byLabel(bad, '002').forceLost).toEqual(['negation']);
    expect(byLabel(bad, '003').forceLost).toContain('condition');
    expect(bad.coverage.forceLost).toBeGreaterThanOrEqual(2);
  });
  // V5-20 #103
  it('preserves optional wording and examples under their original force', () => {
    expect(forceOf('Có thể thêm ví dụ, chẳng hạn nút.')).toContain('optional');
    const hardened = buildMapping('004. Có thể thêm ví dụ.', '004. Add an example.');
    expect(hardened.mapping[0].forceLost).toEqual(['optional']);
    const dropped = buildMapping('001. Phải ghi log.', '001. Write a log.');
    expect(dropped.mapping[0].forceLost).toEqual(['mandatory']);
  });
  // V5-20 #304
  it('includes one negative condition and one conditional exception', () => {
    expect(forceOf('Không được đổi tên README.md.')).toContain('negation');
    expect(forceOf('Nếu kiểm tra thất bại thì dừng, trừ khi chủ dự án cho phép.')).toEqual(expect.arrayContaining(['condition']));
    expect(forceOf('If it fails, stop unless the owner allows it.')).toEqual(expect.arrayContaining(['condition']));
    expect(forceOf('Run `do not` here')).toEqual([]); // a code literal carries no prose force
  });
  // V5-20 #301 #308
  it('proves force, conditions, exact values and ordering are retained on the matched masters', () => {
    const r = buildMapping(VI, EN);
    expect(r.coverage).toMatchObject({ sourceBlocks: 6, mapped: 6, unmapped: 0, missingLiterals: 0, forceLost: 0 });
    expect(r.mapping.map((m) => m.label)).toEqual(['##01', '001', '002', '003', '004', '005']);
    expect(r.mapping.map((m) => m.en[0])).toEqual([1, 3, 4, 5, 6, 7]);
  });
  // V5-20 #279 #431
  it('a discriminating condition fails when only part of the master was represented', () => {
    const partial = EN.split('\n').slice(0, 5).join('\n');
    const r = buildMapping(VI, partial);
    expect(r.coverage.unmapped).toBe(2);
    expect(byLabel(r, '004').en).toBeNull();
    expect(byLabel(r, '005').missing).toEqual(expect.arrayContaining(['`yarn test`', '`yarn build`']));
  });
  // V5-20 #302
  it('compares independently enumerated matched requirements across languages', () => {
    const r = buildMapping(VI, EN);
    const viIds = VI.match(/^\d{3}\./gm); const enIds = EN.match(/^\d{3}\./gm);
    expect(viIds).toEqual(enIds);
    expect(r.mapping.filter((m) => m.label && !m.label.startsWith('#')).map((m) => m.label)).toEqual(viIds.map((x) => x.slice(0, 3)));
  });
});

describe('stored representation keeps the source reachable', () => {
  // V5-20 #105 #125 #186
  it('every part of the original master stays reachable through the char spans of the stored mapping', async () => {
    const c = await setup();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: SHA, english: EN, source: VI });
    const rec = getNormalized(c.projectRoot, c.missionId, SHA);
    const rebuilt = rec.mapping.map((m) => VI.slice(m.srcSpan.start, m.srcSpan.end)).join('\n\n');
    expect(rebuilt.replace(/\n\n/g, '\n')).toBe(VI.replace(/\n\n/g, '\n'));
    expect(rec.coverage.forceLost).toBe(0);
  });
  // V5-20 #107 #87
  it('an uncertain representation is flagged per block so the original is consulted before approving affected work', async () => {
    const c = await setup();
    const weak = EN.replace('Do not rename', 'Rename').replace(' and do not call', ' and call').replace('ratio 0.75', 'ratio 0.7');
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: SHA, english: weak, source: VI });
    const rec = getNormalized(c.projectRoot, c.missionId, SHA);
    const flagged = rec.mapping.filter((m) => m.missing.length || m.forceLost.length).map((m) => m.label);
    expect(flagged).toEqual(['001', '002']);
    expect(rec.english).toBe(weak); // stored as given; the flags, not a silent rewrite, carry the uncertainty
  });
});
