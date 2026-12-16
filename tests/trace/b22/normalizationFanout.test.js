// @test-size small
// b22 lane 6: one Vietnamese source is normalized by at most one invocation across a concurrent fan-out and a resume.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { recordPrompt, listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { languageState, requestNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';

afterEach(cleanRoots);
const VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất, trừ khi chủ dự án yêu cầu khác.',
].join('\n');
const EN = [
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
  '003. If the file is too large then split it per month before export, unless the owner asks otherwise.',
].join('\n');
const counter = (value, delay) => { const f = async () => { f.calls += 1; await new Promise((r) => setTimeout(r, delay)); return value; }; f.calls = 0; return f; };
const rec = async (c, text) => (await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text })).prompt;
const state = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });

describe('Vietnamese source normalization budget', () => {
  // V5-01 324
  it('six concurrent workers and a later resumed session invoke the translation for one vietnamese source exactly once', async () => {
    const c = await setup();
    const p = await rec(c, VI);
    const produce = counter(EN, 80);
    const fan = await Promise.all(Array.from({ length: 6 }, (_, i) => requestNormalized({ ...c, sha: p.textSha256, produce, source: VI, owner: `w${i}`, waitMs: 5000, pollMs: 10 })));
    expect(fan.map((r) => r.status)).toEqual(Array(6).fill('accepted'));
    expect(fan.filter((r) => r.produced)).toHaveLength(1);
    expect(produce.calls).toBe(1);
    // resume: a new session after compaction re-requests the same source and gets the stored record, no new invocation
    const resumed = await requestNormalized({ ...c, sessionKey: 's2', sha: p.textSha256, produce, source: VI, owner: 's2-resume', waitMs: 1000, pollMs: 10 });
    expect(resumed).toMatchObject({ status: 'accepted', reused: true });
    expect(produce.calls).toBe(1);
    expect(state(c).calls).toBe(1);
    expect(state(c).prompts[0]).toMatchObject({ path: 'normalized', calls: 1 });
    const { text } = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's2' });
    expect(text).toMatch(/normalization calls 1;/);
  });

  // V5-01 324
  it('a different vietnamese source is counted separately, so the single call above is a real per-source measure', async () => {
    const c = await setup();
    const a = await rec(c, VI);
    const b = await rec(c, `${VI}\n004. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án.`);
    const produce = counter(EN, 10);
    await Promise.all([a, a, b, b].map((p, i) => requestNormalized({ ...c, sha: p.textSha256, produce, source: p === a ? VI : 'x', owner: `w${i}`, waitMs: 5000, pollMs: 10 })));
    expect(produce.calls).toBe(2);
    expect(state(c).calls).toBe(2);
  });
});
