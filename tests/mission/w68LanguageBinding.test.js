// V5-20 wave-6: normalization record binding, identity guard, invalidation on changed steering, English generated instructions.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { bindDelivery, buildMapping, detectLanguage, getNormalized, languageInstruction, languageState, putNormalized, renderLanguageLine, resolveLanguagePolicy } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts, readPromptText, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const VI = '001. Phải giữ nguyên `src/a.js` và không được đổi tên cột.\n002. Nếu tệp lớn thì chia nhỏ theo tháng.';
const EN = '001. Must keep `src/a.js` and must not rename the column.\n002. If the file is large then split it per month.';
const admit = async (c, text) => (await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text })).prompt;
const st = (c, config) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId), config });

describe('normalization record binding', () => {
  // V5-20 #84 #213 #130
  it('the stored record binds the admitted digest, mission, one call, model and ts', async () => {
    const c = await setup(); const p = await admit(c, VI);
    const r = putNormalized({ ...c, sha: p.textSha256, english: EN, source: VI, model: 'gpt-x' });
    expect(r.ok).toBe(true);
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256)).toMatchObject({ sourceSha256: p.textSha256, missionId: c.missionId, calls: 1, model: 'gpt-x', english: EN, mappingMethod: 'deterministic-blocks-v1' });
    expect(typeof getNormalized(c.projectRoot, c.missionId, p.textSha256).ts).toBe('number');
  });
  // V5-20 #77 #138 #199
  it('a record carrying another mission id or another digest is never served', async () => {
    const c = await setup(); const p = await admit(c, VI);
    putNormalized({ ...c, sha: p.textSha256, english: EN });
    const f = path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${p.textSha256}.json`);
    const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
    fs.writeFileSync(f, JSON.stringify({ ...rec, missionId: 'M-other' }));
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256)).toBeNull();
    fs.writeFileSync(f, JSON.stringify({ ...rec, sourceSha256: 'f'.repeat(64) }));
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256)).toBeNull();
  });
  // V5-20 #184
  it('changed accepted steering has a new digest so the old representation is not reused for it', async () => {
    const c = await setup(); const p1 = await admit(c, VI);
    putNormalized({ ...c, sha: p1.textSha256, english: EN });
    const p2 = await admit(c, `${VI}\n003. Không được xóa tệp nhật ký.`);
    expect(p2.textSha256).not.toBe(p1.textSha256);
    expect(getNormalized(c.projectRoot, c.missionId, p2.textSha256)).toBeNull();
    const rows = st(c).prompts;
    expect(rows.find((r) => r.promptId === p1.promptId).path).toBe('normalized');
    expect(rows.find((r) => r.promptId === p2.promptId)).toMatchObject({ path: 'short', calls: 0 });
    expect(st(c).calls).toBe(1);
  });
  // V5-20 #187
  it('a long original is recovered whole from the journal, never rebuilt from the inline summary', async () => {
    const c = await setup();
    const long = `${VI}\n${'Bối cảnh dài. '.repeat(4000)}\nPHỤ LỤC CUỐI: phải giữ \`docs/final.md\`.`;
    const p = await admit(c, long);
    expect(p.truncated).toBe(true);
    expect(p.text).not.toContain('PHỤ LỤC CUỐI');
    expect(readPromptText(c.projectRoot, c.missionId, p.promptId)).toEqual({ text: long, complete: true });
  });
});

describe('English generated operating instructions and locale literals', () => {
  // V5-20 #122 #124 #44
  it('generated instructions are ASCII English while the Vietnamese delivery label is the quoted literal', () => {
    for (const cached of [false, true]) {
      const t = languageInstruction({ lang: 'vi', cached, promptId: 'P-3', delivery: 'vi' });
      const generated = t.replace(/"[^"]*"|Đã làm \/ Đã kiểm chứng \/ Cần làm thêm|"Còn dở"/g, '');
      expect(detectLanguage(generated).lang).toBe('en');
      expect(t).toContain('P-3');
    }
  });
  // V5-20 #127
  it('the delivery locale the user configured is what the instruction demands, otherwise no final-report locale is imposed', () => {
    expect(resolveLanguagePolicy({ language: { delivery: 'fr' } }).delivery).toBe('fr');
    expect(languageInstruction({ lang: 'en', promptId: 'P-1', delivery: 'fr' })).toBe('');
    expect(languageInstruction({ lang: 'en', promptId: 'P-1', delivery: 'vi' })).toContain('Vietnamese');
  });
  // V5-20 #44
  it('a literal locale string stays verbatim in the mapping while operating text is English', () => {
    const src = '001. Hiển thị nhãn "Xuất báo cáo" trên nút.';
    const ok = buildMapping(src, '001. Show the label "Xuất báo cáo" on the button.');
    const bad = buildMapping(src, '001. Show the label "Export report" on the button.');
    expect(ok.mapping[0].missing).toEqual([]);
    expect(bad.mapping[0].missing).toEqual(['Xuất báo cáo']);
  });
  // V5-20 #126
  it('the restore line is English operational text', async () => {
    const c = await setup(); bindDelivery({ ...c });
    const p = await admit(c, VI);
    putNormalized({ ...c, sha: p.textSha256, english: EN });
    const line = renderLanguageLine(st(c));
    expect(line).toContain('LANGUAGE: operating en / delivery vi');
    expect(detectLanguage(line).lang).toBe('en');
  });
});
