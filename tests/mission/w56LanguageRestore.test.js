// V5-20 wave 5: the language path survives reconnect, a new session and compaction (derived from disk, never re-translated).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { bindDelivery, languageState, putNormalized, renderLanguageLine, reserveNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

const VI_MASTER = [
  '## 01. Phạm vi',
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất.',
  '004. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án.',
].join('\n');
const EN_MASTER = [
  '## 01. Scope',
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table.',
  '003. If the file is too large then split it per month before export.',
  '004. Report the final result in Vietnamese with clear sections for the owner.',
].join('\n');

async function viMission(config) {
  const c = await setup();
  bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config });
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: VI_MASTER });
  return { ...c, prompt: r.prompt };
}
const state = (c, config) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId), config });

describe('language state derived from disk', () => {
  // V5-20 #61 #263 #488
  it('english input takes the direct path with zero normalization calls and the exact original retained', async () => {
    const c = await setup();
    const text = 'Add a CSV export button to the reports page and keep `src/reports/export.js` unchanged.';
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const st = state(c);
    expect(st.prompts).toEqual([expect.objectContaining({ promptId: r.prompt.promptId, lang: 'en', path: 'direct', calls: 0 })]);
    expect(st.calls).toBe(0);
    expect(fs.existsSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized'))).toBe(false);
    expect(listPrompts(c.projectRoot, c.missionId)[0].text).toBe(text);
  });
  // V5-20 #384
  it('a vietnamese master without a stored representation is required, a reserved one is pending', async () => {
    const c = await viMission();
    expect(state(c).prompts[0].path).toBe('required');
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.prompt.textSha256 }).status).toBe('reserved');
    const st = state(c);
    expect(st.prompts[0].path).toBe('pending');
    expect(st.pending).toEqual([c.prompt.promptId]);
    expect(renderLanguageLine(st)).toContain(`ukit mission normalize --prompt ${c.prompt.promptId} --reserve`);
  });
  // V5-20 #383
  it('verifies exact source and representation bindings by digest', async () => {
    const c = await viMission();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.prompt.textSha256, english: EN_MASTER, source: VI_MASTER, model: 'm1' });
    const row = state(c).prompts[0];
    expect(row).toMatchObject({ path: 'normalized', calls: 1, sha: c.prompt.textSha256, ref: path.join('normalized', `${c.prompt.textSha256}.json`), model: 'm1' });
    // a record for another digest does not bind to this prompt
    const other = await setup();
    await recordPrompt({ projectRoot: other.projectRoot, missionId: other.missionId, sessionKey: 's1', text: VI_MASTER });
    putNormalized({ projectRoot: other.projectRoot, missionId: other.missionId, sha: 'e'.repeat(64), english: EN_MASTER });
    expect(state(other).prompts[0].path).toBe('required');
  });
  // V5-20 #47 #266
  it('keeps the language selection derivable after a same-task reconnect even when config changed', async () => {
    const c = await viMission({ language: { operating: 'en', delivery: 'vi' } });
    const before = state(c);
    const after = state(c, { language: { operating: 'fr', delivery: 'en' } }); // reconnect with a changed config
    expect(after.binding).toEqual({ operating: 'en', delivery: 'vi', bound: true });
    expect(after).toEqual(before);
  });
});

describe('restore after compaction or a new session', () => {
  // V5-20 #382 #385 #67 #223
  it('a compacted and reconnected normalized task keeps the same call count before and after restore', async () => {
    const c = await viMission();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.prompt.textSha256, english: EN_MASTER, source: VI_MASTER });
    const before = state(c).calls;
    const text1 = (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey })).text;
    const text2 = (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'new-session-after-compact' })).text;
    expect(before).toBe(1);
    expect(state(c).calls).toBe(1);
    for (const t of [text1, text2]) expect(t).toContain(`LANGUAGE: operating en / delivery vi (bound); normalization calls 1; ${c.prompt.promptId} vi normalized (1 call, normalized/${c.prompt.textSha256}.json)`);
    const files = fs.readdirSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized')).filter((f) => f.endsWith('.json'));
    expect(files).toEqual([`${c.prompt.textSha256}.json`]);
  });
  // V5-20 #183 #65
  it('restores the working reference compactly instead of re-inlining the master', async () => {
    const c = await viMission();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.prompt.textSha256, english: EN_MASTER, source: VI_MASTER });
    const t = (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'resume' })).text;
    const line = t.split('\n').find((l) => l.startsWith('LANGUAGE:'));
    expect(line).toContain(`normalized/${c.prompt.textSha256}.json`);
    expect(line).not.toContain('Must add a CSV export button');
    expect(line.length).toBeLessThanOrEqual(400);
  });
  // V5-20 #275
  it('the english fast path is still direct with zero calls after a resume', async () => {
    const c = await setup();
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Add a CSV export button to the reports page.' });
    const t = (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'resumed' })).text;
    expect(t).toMatch(/LANGUAGE: operating en \/ delivery vi; normalization calls 0; P-\d+ en direct/);
    expect(t).not.toContain('--reserve');
  });
  // V5-20 #384
  it('a pending reservation is surfaced on restore so the resumed worker reuses it instead of translating again', async () => {
    const c = await viMission();
    reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.prompt.textSha256, owner: 'w1' });
    const t = (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'resumed' })).text;
    expect(t).toContain(`${c.prompt.promptId} vi pending`);
    expect(t).toContain(`reuse or reserve before translating: ukit mission normalize --prompt ${c.prompt.promptId} --reserve`);
    // the reservation still blocks a second producer after restore
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.prompt.textSha256, owner: 'w2' }).status).toBe('pending');
  });
  // V5-20 #186
  it('system prompts are never counted as owner language input', async () => {
    const c = await setup();
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: VI_MASTER, origin: 'system' });
    const st = state(c);
    expect(st.prompts).toEqual([]);
    expect(renderLanguageLine(st)).toBe('');
  });
});
