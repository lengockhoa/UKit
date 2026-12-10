// V5-20 wave 5: at most one normalization call per admitted Vietnamese master, safe failure and reuse across consumers.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { getNormalized, languageState, putNormalized, requestNormalized, reserveNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts, readPromptText, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

const VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất, trừ khi chủ dự án yêu cầu khác.',
  '004. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án.',
].join('\n');
const EN = [
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
  '003. If the file is too large then split it per month before export, unless the owner asks otherwise.',
  '004. Report the final result in Vietnamese with clear sections for the owner.',
].join('\n');

async function viMaster(text = VI) {
  const c = await setup();
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  return { ...c, p: r.prompt };
}
const counter = (value = EN) => { const f = async () => { f.calls += 1; return typeof value === 'function' ? value() : value; }; f.calls = 0; return f; };

describe('one call per admitted master', () => {
  // V5-20 #92 #282 #489
  it('a vietnamese master costs exactly one provider invocation however often it is requested', async () => {
    const c = await viMaster();
    const produce = counter();
    const a = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce, source: VI });
    const b = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce, source: VI });
    expect(produce.calls).toBe(1);
    expect(a).toMatchObject({ status: 'accepted', produced: true });
    expect(b).toMatchObject({ status: 'accepted', reused: true });
    expect(b.record.english).toBe(a.record.english);
    expect(languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) }).calls).toBe(1);
  });
  // V5-20 #326 #86
  it('no per-role translation repeats the normalization: concurrent roles share one call', async () => {
    const c = await viMaster();
    const produce = counter(() => new Promise((r) => setTimeout(() => r(EN), 40)));
    const roles = ['director', 'worker', 'reviewer', 'sol'];
    const res = await Promise.all(roles.map((role) => requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce, source: VI, owner: role, waitMs: 3000, pollMs: 10 })));
    expect(produce.calls).toBe(1);
    expect(res.every((r) => r.status === 'accepted' && r.record.english === EN)).toBe(true);
  });
  // V5-20 #365 #83
  it('a live reservation is never inferred safe for a second chargeable call', async () => {
    const c = await viMaster();
    expect(reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, owner: 'w1' }).status).toBe('reserved');
    const produce = counter();
    const r = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce, source: VI, owner: 'w2', waitMs: 0 });
    expect(r).toMatchObject({ status: 'pending', owner: 'w1' });
    expect(produce.calls).toBe(0);
  });
  // V5-20 #85
  it('the result is committed and verified on disk before dependent dispatch reads it', async () => {
    const c = await viMaster();
    await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce: counter(), source: VI });
    const f = path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${c.p.textSha256}.json`);
    expect(JSON.parse(fs.readFileSync(f, 'utf8'))).toMatchObject({ sourceSha256: c.p.textSha256, calls: 1, coverage: { unmapped: 0, missingLiterals: 0, forceLost: 0 } });
    expect(fs.existsSync(f.replace(/\.json$/, '.intent.json'))).toBe(false);
    const d = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name: 'Agent', tool_use_id: 'w1', tool_input: { description: 'work', prompt: 'Hãy thêm nút xuất báo cáo CSV vào trang báo cáo của khách hàng.', subagent_type: 'general' } } });
    expect(d.verdict.additionalContext).toContain(f);
  });
});

describe('failure keeps the original and the budget', () => {
  // V5-20 #162 #362 #363
  it('an empty or failed provider result stores nothing, keeps the original and leaves the master visibly required', async () => {
    const c = await viMaster();
    const empty = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce: counter('   '), source: VI });
    expect(empty).toEqual({ status: 'refused', reason: 'empty' });
    await expect(requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce: async () => { throw new Error('provider 502'); }, source: VI })).rejects.toThrow('provider 502');
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256)).toBeNull();
    expect(readPromptText(c.projectRoot, c.missionId, c.p).text).toBe(VI);
    const st = languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
    expect(st.prompts[0]).toMatchObject({ path: 'required', calls: 0 });
    expect(st.pending).toEqual([c.p.promptId]);
  });
  // V5-20 #367 #166
  it('after a failed attempt the reservation is released so exactly one retry can produce', async () => {
    const c = await viMaster();
    await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce: counter(''), source: VI }).catch(() => null);
    const retry = counter();
    const r = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, produce: retry, source: VI });
    expect(r).toMatchObject({ status: 'accepted', produced: true });
    expect(retry.calls).toBe(1);
  });
  // V5-20 #185
  it('rejects a stale, foreign or corrupt normalized representation for the current task', async () => {
    const c = await viMaster();
    const dir = path.join(missionDir(c.projectRoot, c.missionId), 'normalized');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${c.p.textSha256}.json`);
    fs.writeFileSync(f, JSON.stringify({ sourceSha256: c.p.textSha256, english: 'foreign', missionId: 'M-other' }));
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256)).toBeNull();
    fs.writeFileSync(f, JSON.stringify({ sourceSha256: 'f'.repeat(64), english: 'stale' }));
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256)).toBeNull();
    const put = putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: EN, source: VI });
    expect(put.ok).toBe(true); // the unusable slot is replaced, not treated as the spent budget
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256).english).toBe(EN);
  });
});

describe('new steering', () => {
  // V5-20 #144 #145 #492
  it('new vietnamese steering is normalized once under the same policy while the original representation is reused unchanged', async () => {
    const c = await viMaster();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: EN, source: VI });
    const before = fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${c.p.textSha256}.json`), 'utf8');
    const steer = (await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Đổi yêu cầu 003: chia nhỏ theo từng tuần thay vì từng tháng trước khi xuất báo cáo CSV cho khách hàng.' })).prompt;
    expect(steer.textSha256).not.toBe(c.p.textSha256);
    const produce = counter('Change requirement 003: split per week instead of per month before the CSV export.');
    await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: steer.textSha256, produce });
    await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: steer.textSha256, produce });
    expect(produce.calls).toBe(1);
    expect(fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${c.p.textSha256}.json`), 'utf8')).toBe(before);
    const st = languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
    expect(st.prompts.map((r) => [r.promptId, r.path])).toEqual([[c.p.promptId, 'normalized'], [steer.promptId, 'normalized']]);
    expect(st.calls).toBe(2);
  });
});
