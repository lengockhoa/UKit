// @test-size medium
// V5-20 wave 10: exact original preserved, zero/one normalization budget, literal locale data vs generated instructions,
// status of work that cannot be observed, producer attribution, identity-bound reuse, force markers.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { recordPrompt, listPrompts, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  buildMapping, checkOwnerReport, forceOf, getNormalized, languageInstruction, languageState, literalsOf,
  putNormalized, releaseNormalizedIntent, renderLanguageLine, requestNormalized, reserveNormalized,
} from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

const VI = [
  '001. Không được đổi tên cột "Tổng tiền" trong bảng báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Phải thêm nút xuất CSV vào trang báo cáo của khách hàng.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất, trừ khi chủ dự án yêu cầu khác.',
  '004. Báo cáo kết quả cuối cùng bằng tiếng Việt cho chủ dự án trong các mục rõ ràng.',
].join('\n');
const EN = [
  '001. Must not rename the column "Tổng tiền" in the report table and keep `src/reports/export.js`.',
  '002. Must add a CSV export button to the customer report page.',
  '003. If the file is too large then split it per month before export, unless the owner asks otherwise.',
  '004. Report the final result in Vietnamese to the owner in clear sections.',
].join('\n');
const EN_PROMPT = 'Add a CSV export button to the reports page and keep src/reports/export.js unchanged.';

async function prompt(text, extra = {}) {
  const c = await setup();
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text, ...extra });
  return { ...c, p: r.prompt };
}
const counter = (v = EN) => { const f = async () => { f.calls += 1; return v; }; f.calls = 0; return f; };
const state = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });

describe('V5-20 original, budget and Vietnamese report', () => {
  // V5-20 #2
  it('keeps the exact original, spends zero calls for English and one for Vietnamese, and flags a non-Vietnamese owner report', async () => {
    const en = await prompt(EN_PROMPT);
    const vi = await prompt(VI);
    const produce = counter();
    await requestNormalized({ projectRoot: vi.projectRoot, missionId: vi.missionId, sha: vi.p.textSha256, produce, source: VI });
    await requestNormalized({ projectRoot: vi.projectRoot, missionId: vi.missionId, sha: vi.p.textSha256, produce, source: VI });
    expect(readPromptText(vi.projectRoot, vi.missionId, vi.p).text).toBe(VI);
    expect(readPromptText(en.projectRoot, en.missionId, en.p).text).toBe(EN_PROMPT);
    expect(produce.calls).toBe(1);
    expect(state(en).calls).toBe(0);
    expect(state(vi).calls).toBe(1);
    const bad = checkOwnerReport({ reply: 'Done: implemented the export button and verified the tests pass.', delivery: 'vi' });
    expect(bad.findings.map((f) => f.code)).toContain('wrong-language');
  });

  // V5-20 #125
  it('keeps the exact original text as evidence after the English representation is stored', async () => {
    const c = await prompt(VI);
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: EN, source: VI });
    expect(readPromptText(c.projectRoot, c.missionId, c.p).text).toBe(VI);
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256).english).toBe(EN);
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256).english).not.toBe(VI);
  });

  // V5-20 #44
  it('treats a quoted locale label as literal data while the generated instruction is plain English', async () => {
    expect(literalsOf(VI)).toContain('Tổng tiền');
    const map = buildMapping(VI, EN.replace('"Tổng tiền"', 'total amount'));
    expect(map.mapping[0].missing).toContain('Tổng tiền');
    expect(buildMapping(VI, EN).mapping[0].missing).toEqual([]);
    const ins = languageInstruction({ lang: 'vi', cached: false, promptId: 'P-1', delivery: 'vi' });
    expect(ins).toMatch(/Owner prompt P-1 is Vietnamese: produce its English working representation once/);
    const DIA = /[ạảãàáâăấầẩẫậắằẳẵặèéẹẻẽêếềểễệìíịỉĩòóọỏõôốồổỗộơớờởỡợùúụủũưứừửữựỳýỵỷỹđ]/i;
    expect(languageInstruction({ lang: 'vi', cached: false, promptId: 'P-1', delivery: 'en' })).not.toMatch(DIA);
    expect(ins.replace(/Đã làm|Đã kiểm chứng|Cần làm thêm|Còn dở/g, '')).not.toMatch(DIA);
  });

  // V5-20 #49
  it('admits system-origin prompts as evidence only and never as normalization work', async () => {
    const c = await setup();
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: VI, origin: 'system' });
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: VI });
    const prompts = listPrompts(c.projectRoot, c.missionId);
    expect(prompts.map((p) => p.origin)).toEqual(['system', 'user']);
    const st = state(c);
    expect(st.prompts).toHaveLength(1);
    expect(st.prompts[0].promptId).toBe(prompts[1].promptId);
  });
});

describe('V5-20 binding, attribution, status and recovery', () => {
  // V5-20 #84 #93
  it('serves a stored English record only for the admitted original and mission', async () => {
    const a = await prompt(VI);
    const b = await prompt(VI);
    putNormalized({ projectRoot: a.projectRoot, missionId: a.missionId, sha: a.p.textSha256, english: EN, source: VI });
    expect(getNormalized(a.projectRoot, a.missionId, a.p.textSha256).missionId).toBe(a.missionId);
    const other = 'f'.repeat(64);
    expect(getNormalized(a.projectRoot, a.missionId, other)).toBeNull();
    // a record copied under another mission id or another digest is never served
    const dir = path.join(missionDir(a.projectRoot, a.missionId), 'normalized');
    const rec = JSON.parse(fs.readFileSync(path.join(dir, a.p.textSha256 + '.json'), 'utf8'));
    fs.writeFileSync(path.join(dir, other + '.json'), JSON.stringify(rec));
    expect(getNormalized(a.projectRoot, a.missionId, other)).toBeNull();
    const bdir = path.join(missionDir(b.projectRoot, b.missionId), 'normalized'); fs.mkdirSync(bdir, { recursive: true });
    fs.writeFileSync(path.join(bdir, a.p.textSha256 + '.json'), JSON.stringify(rec));
    expect(getNormalized(b.projectRoot, b.missionId, a.p.textSha256)).toBeNull();
  });

  // V5-20 #212 #100
  it('records the producing controller on the stored result so the work stays attributable', async () => {
    const c = await prompt(VI);
    const r = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce: counter(), source: VI, owner: 'sess-a-4242', model: 'gpt-x' });
    expect(r.record.producer).toBe('sess-a-4242');
    expect(r.record.model).toBe('gpt-x');
    expect(r.record.sourceSha256).toBe(c.p.textSha256);
  });

  // V5-20 #95 #459
  it('reports an unstored Vietnamese long master as required with the exact next command, then pending once reserved', async () => {
    const c = await prompt(VI + '\n' + 'x'.repeat(600));
    let st = state(c);
    expect(st.prompts[0].path).toBe('required');
    expect(st.pending).toEqual([c.p.promptId]);
    expect(renderLanguageLine(st)).toContain('ukit mission normalize --prompt ' + c.p.promptId + ' --reserve');
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, owner: 'w1' }).status).toBe('reserved');
    st = state(c);
    expect(st.prompts[0].path).toBe('pending');
    expect(st.calls).toBe(0);
  });

  // V5-20 #240
  it('hands the election back on release so a failed translation can be retried exactly once more', async () => {
    const c = await prompt(VI);
    const args = { projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256 };
    expect(reserveNormalized({ ...args, owner: 'a-1' }).status).toBe('reserved');
    expect(reserveNormalized({ ...args, owner: 'b-2' }).status).toBe('pending');
    expect(releaseNormalizedIntent({ ...args, ownerPrefix: 'b-' }).released).toBe(false);
    expect(releaseNormalizedIntent({ ...args, ownerPrefix: 'a-' }).released).toBe(true);
    expect(reserveNormalized({ ...args, owner: 'b-2' }).status).toBe('reserved');
  });

  // V5-20 #490
  it('flags a lost mandatory, negation, condition or optional force in the English representation', () => {
    expect(forceOf('Không được xóa; phải giữ; nếu lỗi thì dừng; có thể thêm')).toEqual(['negation', 'mandatory', 'condition', 'optional']);
    const m = buildMapping('001. Không được xóa tệp.', '001. Delete the file.');
    expect(m.mapping[0].forceLost).toEqual(['negation']);
    expect(m.coverage.forceLost).toBe(1);
    expect(buildMapping('001. Không được xóa tệp.', '001. Never delete the file.').coverage.forceLost).toBe(0);
  });

  // V5-20 #487 #491
  it('keeps required literals exact in the Vietnamese report and flags an altered one', () => {
    const ok = 'Đã làm: sửa. Đã kiểm chứng: chạy `yarn test`. Cần làm thêm: không có việc cần quyết định.';
    expect(checkOwnerReport({ reply: ok, requiredLiterals: ['yarn test'] }).ok).toBe(true);
    const bad = checkOwnerReport({ reply: ok.replace('yarn test', 'npm test'), requiredLiterals: ['yarn test'] });
    expect(bad.findings).toEqual([{ code: 'literal-altered', detail: 'yarn test' }]);
  });

  // V5-20 #496
  it('refuses an npm release claim without a verified release record and accepts it with one', () => {
    const rep = 'Đã làm: phát hành. Đã kiểm chứng: đã publish lên npm. Cần làm thêm: không.';
    expect(checkOwnerReport({ reply: rep, releases: [] }).findings.map((f) => f.code)).toContain('unobserved-release-claim');
    expect(checkOwnerReport({ reply: rep, releases: [{ verifiedRef: 'npm@1.0.0' }] }).findings.map((f) => f.code)).not.toContain('unobserved-release-claim');
  });
});
