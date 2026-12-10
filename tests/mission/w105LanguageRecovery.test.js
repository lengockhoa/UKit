// @test-size medium
// V5-20 wave 10: failure and uncertainty of normalization, durable reuse across sessions, delivery binding,
// the short-prompt lane, ordering retained in the mapping, and closure-backed report checks. Temp dirs only.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { recordPrompt, listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  bindDelivery, buildMapping, checkOwnerReport, detectLanguage, getNormalized, isShortPrompt, languageInstruction,
  languageState, putNormalized, renderLanguageLine, requestNormalized, reserveNormalized, resolveLanguagePolicy,
} from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

const BLOCKS_VI = ['001. Không được đổi `src/a.js`.', '002. Phải thêm nút xuất CSV.', '003. Nếu tệp lớn thì chia nhỏ theo tháng.'].join('\n');
const BLOCKS_EN = ['001. Must not rename `src/a.js`.', '002. Must add a CSV export button.', '003. If the file is large then split it per month.'].join('\n');
const LONG_VI = `${BLOCKS_VI}\n${'Phải giữ nguyên hành vi cũ của hệ thống báo cáo. '.repeat(14)}`;
const mk = async (text) => {
  const c = await setup();
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  return { ...c, p: r.prompt };
};
const lang = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });

describe('V5-20 failure, uncertainty and safe continuation', () => {
  // V5-20 #161 #174
  it('a producer that throws leaves no stored record and no stuck reservation so the next request can still produce', async () => {
    const c = await mk(LONG_VI);
    await expect(requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, source: LONG_VI, produce: async () => { throw new Error('provider down'); } })).rejects.toThrow('provider down');
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256)).toBeNull();
    expect(lang(c).prompts[0].path).toBe('required');
    const ok = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, source: LONG_VI, produce: async () => BLOCKS_EN });
    expect(ok).toMatchObject({ status: 'accepted', produced: true });
  });

  // V5-20 #161 #171
  it('an empty translation is refused and nothing is stored', async () => {
    const c = await mk(LONG_VI);
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: '   ', source: LONG_VI })).toEqual({ ok: false, reason: 'empty' });
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: 'xyz', english: BLOCKS_EN }).reason).toBe('bad-sha');
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256)).toBeNull();
  });

  // V5-20 #161
  it('a stale reservation is taken over so a crashed producer does not block the mission forever', async () => {
    const c = await mk(LONG_VI);
    const sha = c.p.textSha256;
    expect(reserveNormalized({ ...c, sha, owner: 'dead-worker' })).toEqual({ status: 'reserved' });
    expect(reserveNormalized({ ...c, sha, owner: 'w2' }).status).toBe('pending');
    expect(reserveNormalized({ ...c, sha, owner: 'w2', staleMs: -1 })).toEqual({ status: 'reserved' });
  });

  // V5-20 #161
  it('a corrupt stored record is never served and is replaced by a fresh one', async () => {
    const c = await mk(LONG_VI);
    const f = path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${c.p.textSha256}.json`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, '{not json');
    expect(getNormalized(c.projectRoot, c.missionId, c.p.textSha256)).toBeNull();
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: BLOCKS_EN, source: LONG_VI }).ok).toBe(true);
  });

  // V5-20 #193 #390
  it('the language state is rebuilt from disk alone so a new session after compaction sees the same reuse', async () => {
    const c = await mk(LONG_VI);
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: BLOCKS_EN, source: LONG_VI });
    const again = lang(c);
    expect(again.prompts[0]).toMatchObject({ path: 'normalized', calls: 1 });
    expect(again.calls).toBe(1);
    expect(renderLanguageLine(again)).toContain(`${c.p.promptId} vi normalized (1 call, normalized/${c.p.textSha256}.json)`);
  });

  // V5-20 #193
  it('a replayed prompt with the same digest is counted once so reuse never inflates the call total', async () => {
    const c = await mk(LONG_VI);
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: BLOCKS_EN, source: LONG_VI });
    const ps = listPrompts(c.projectRoot, c.missionId);
    const st = languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: [ps[0], { ...ps[0], promptId: 'replay' }] });
    expect(st.calls).toBe(1);
    expect(st.prompts.map((r) => r.calls)).toEqual([1, 0]);
  });
});

describe('V5-20 delivery binding, short lane and mapping order', () => {
  // V5-20 #212 #84
  it('the delivery language is bound once per mission and a later config change does not rewrite it', async () => {
    const c = await setup();
    const a = bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { delivery: 'vi' } } });
    const b = bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { delivery: 'en' } } });
    expect(a.delivery).toBe('vi');
    expect(b.delivery).toBe('vi');
    expect(resolveLanguagePolicy({ language: { delivery: 'EN', operating: 'zz9' } })).toEqual({ operating: 'en', delivery: 'en' });
  });

  // V5-20 #71
  it('a short Vietnamese prompt is read directly with no normalization budget spent while a long master requires it', async () => {
    const short = 'Sửa lỗi nút xuất CSV không chạy.';
    expect(isShortPrompt(short)).toBe(true);
    expect(isShortPrompt(LONG_VI)).toBe(false);
    const c = await mk(short);
    expect(lang(c).prompts[0]).toMatchObject({ lang: 'vi', path: 'short', calls: 0 });
    expect(languageInstruction({ lang: 'vi', cached: false, promptId: 'P', short: true, delivery: 'en' })).toMatch(/short Vietnamese task: read it directly/);
  });

  // V5-20 #71
  it('English prompts take the direct path with zero calls and no instruction beyond the report format', async () => {
    const c = await mk('Add a CSV export button to the reports page.');
    expect(lang(c).prompts[0]).toMatchObject({ lang: 'en', path: 'direct', calls: 0 });
    expect(languageInstruction({ lang: 'en', cached: false, promptId: 'P', delivery: 'en' })).toBe('');
  });

  // V5-20 #55 #49
  it('detects Vietnamese with and without diacritics and keeps English prose English', () => {
    expect(detectLanguage('Phải thêm nút xuất CSV vào trang báo cáo').lang).toBe('vi');
    expect(detectLanguage('khong duoc doi ten cot nay trong bang').lang).toBe('vi');
    expect(detectLanguage('Add a CSV export button to the reports page').lang).toBe('en');
    expect(detectLanguage('').lang).toBe('en');
  });

  // V5-20 #490 #113
  it('the mapping keeps the source order and reports full coverage with no lost literal or force', () => {
    const m = buildMapping(BLOCKS_VI, BLOCKS_EN);
    expect(m.mapping.map((x) => x.label)).toEqual(['001', '002', '003']);
    expect(m.mapping.map((x) => x.en[0])).toEqual([1, 2, 3]);
    expect(m.coverage).toMatchObject({ sourceBlocks: 3, mapped: 3, unmapped: 0, missingLiterals: 0, forceLost: 0 });
  });

  // V5-20 #490 #113
  it('a dropped requirement block shows as unmapped coverage instead of a silent pass', () => {
    const m = buildMapping(BLOCKS_VI, BLOCKS_EN.split('\n').slice(0, 2).join('\n'));
    expect(m.coverage.unmapped).toBe(1);
    expect(m.mapping[2].en).toBeNull();
  });
});

describe('V5-20 owner report against the closure ledger', () => {
  const OK = 'Đã làm: thêm nút xuất CSV. Đã kiểm chứng: kiểm thử đạt. Cần làm thêm: chờ chủ dự án quyết định kênh phát hành.';
  const closure = (over = {}) => ({ requirements: { satisfied: 3, total: 5 }, verdict: 'open', status: 'open', items: [{}, {}], ...over });

  // V5-20 #460 #483
  it('a report whose requirement count differs from the ledger is flagged with both numbers', () => {
    const r = checkOwnerReport({ reply: `${OK} Đã đạt 5/5 yêu cầu.`, closure: closure() });
    expect(r.findings).toContainEqual({ code: 'count-mismatch', detail: 'report 5/5, ledger 3/5' });
  });

  // V5-20 #460
  it('a matching count with real open items passes', () => {
    expect(checkOwnerReport({ reply: `${OK} Đã đạt 3/5 yêu cầu.`, closure: closure() })).toEqual({ ok: true, findings: [] });
  });

  // V5-20 #459 #319
  it('a report that says nothing remains while the ledger is open is flagged as hiding open items', () => {
    const r = checkOwnerReport({ reply: 'Đã làm: xong. Đã kiểm chứng: đạt. Cần làm thêm: không có việc gì cần làm thêm.', closure: closure() });
    expect(r.findings.map((f) => f.code)).toContain('open-items-hidden');
  });

  // V5-20 #485
  it('a closable ledger lets the report state that nothing remains', () => {
    const r = checkOwnerReport({ reply: 'Đã làm: xong. Đã kiểm chứng: đạt. Cần làm thêm: không có.', closure: closure({ verdict: 'closable', status: 'closed', requirements: { satisfied: 5, total: 5 } }) });
    expect(r.ok).toBe(true);
  });

  // V5-20 #484
  it('the forbidden Còn dở label and an empty report are always flagged', () => {
    expect(checkOwnerReport({ reply: `${OK} Còn dở: gì đó` }).findings.map((f) => f.code)).toContain('forbidden-label');
    expect(checkOwnerReport({ reply: '`only code`' })).toMatchObject({ ok: false, findings: [{ code: 'empty-report' }] });
  });

  // V5-20 #494
  it('an English delivery binding does not demand the Vietnamese sections', () => {
    expect(checkOwnerReport({ reply: 'Done: added the CSV export button. Verified: tests pass.', delivery: 'en' }).ok).toBe(true);
  });
});
