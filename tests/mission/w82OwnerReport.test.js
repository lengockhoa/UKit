// Wave 8 (N=2) V5-20 Vietnamese outcome and evidence: delivery binding, intake instruction on the capture path
// (Claude Code / omp hook and Codex `ukit mission capture` share captureStep), short-prompt lane and the owner report check.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import {
  bindDelivery, checkOwnerReport, detectLanguage, isShortPrompt, languageInstruction, languageState, putNormalized,
  renderLanguageLine, reserveNormalized, resolveLanguagePolicy, SHORT_PROMPT_MAX_CHARS,
} from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const LONG_VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
  '003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất dữ liệu cho khách hàng.',
  '004. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án của chúng tôi.',
].join('\n').repeat(3);
const SHORT_VI = 'Hãy sửa lỗi nút xuất báo cáo trên trang của khách hàng.';
const EN = 'Add a CSV export button to the reports page and keep the existing column names unchanged for the customer.';
const GOOD = [
  'Đã làm: thêm nút xuất CSV trong `src/reports/export.js`.',
  'Đã kiểm chứng: chạy `yarn test tests/reports` đạt 12/12 ca; 1/1 yêu cầu đã có bằng chứng.',
  'Cần làm thêm: không.',
].join('\n');
const OPEN = { verdict: 'not-closable', status: 'open', requirements: { total: 3, satisfied: 1 }, items: [{ id: 'R-2' }, { id: 'R-3' }] };
const CLOSED = { verdict: 'closable', status: 'closable', requirements: { total: 1, satisfied: 1 }, items: [] };
const codes = (r) => r.findings.map((f) => f.code);
const send = (c, prompt, harness = 'codex', config) => captureStep({ projectRoot: c.projectRoot, config, payload: { prompt, session_id: c.sessionKey, ukit_harness: harness } });
const state = (c, config) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId), config });
const cli = async (c, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, ...args], log: (m) => out.push(m) }); const code = process.exitCode || 0; process.exitCode = 0; return { out: out.join('\n'), code }; };
const FINAL_MARK = 'Final report to owner: Vietnamese, sections Đã làm / Đã kiểm chứng / Cần làm thêm';

describe('delivery language is bound per mission', () => {
  // V5-20 #215 #207
  it('the first binding is kept for the mission and a later config change applies only to a new mission', async () => {
    const c = await setup();
    expect(bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { delivery: 'vi' } } })).toMatchObject({ operating: 'en', delivery: 'vi' });
    expect(bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { delivery: 'en' } } })).toMatchObject({ delivery: 'vi' });
    expect(state(c, { language: { delivery: 'en' } }).binding).toEqual({ operating: 'en', delivery: 'vi', bound: true });
    const d = await setup('s2');
    expect(bindDelivery({ projectRoot: d.projectRoot, missionId: d.missionId, config: { language: { delivery: 'en' } } })).toMatchObject({ delivery: 'en' });
  });

  // V5-20 #208 #209
  it('a corrupt stored binding is left untouched and the call falls back to the current config policy', async () => {
    const c = await setup();
    const f = path.join(missionDir(c.projectRoot, c.missionId), 'language.json');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, '{not json');
    expect(bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { delivery: 'en' } } })).toEqual({ operating: 'en', delivery: 'en' });
    expect(fs.readFileSync(f, 'utf8')).toBe('{not json');
    expect(state(c).binding).toEqual({ operating: 'en', delivery: 'vi', bound: false });
  });

  // V5-20 #210 #413
  it('only two-letter language codes are accepted and anything else keeps the documented defaults', () => {
    expect(resolveLanguagePolicy(null)).toEqual({ operating: 'en', delivery: 'vi' });
    expect(resolveLanguagePolicy({ language: { operating: ' FR ', delivery: 'EN' } })).toEqual({ operating: 'fr', delivery: 'en' });
    expect(resolveLanguagePolicy({ language: { operating: 'english', delivery: 3 } })).toEqual({ operating: 'en', delivery: 'vi' });
  });
});

describe('intake instruction on the capture path', () => {
  // V5-20 #214 #401
  it('both an English and a Vietnamese intake get the Vietnamese final report instruction', async () => {
    const e = await setup();
    const enOut = await send(e, EN);
    expect(enOut).toContain(FINAL_MARK);
    expect(enOut).not.toContain('English working representation');
    const v = await setup('s2');
    const viOut = await send(v, LONG_VI);
    expect(viOut).toContain(FINAL_MARK);
    expect(viOut).toContain('produce its English working representation once, store it with `ukit mission normalize --prompt P-1 --file <english.md>`');
  });

  // V5-20 #231
  it('the codex, claude and omp capture paths emit the same language instruction for the same Vietnamese prompt', async () => {
    const outs = [];
    for (const h of ['codex', 'claude', 'omp']) {
      const c = await setup(`s-${h}`);
      const out = await send(c, LONG_VI, h);
      outs.push(out.split('\n').find((l) => l.startsWith('Owner prompt')));
    }
    expect(outs[0]).toMatch(/^Owner prompt P-1 is Vietnamese: produce its English working representation once/);
    expect(new Set(outs).size).toBe(1);
  });

  // V5-20 #419 #420
  it('a mission bound to English delivery drops the Vietnamese report instruction', async () => {
    const c = await setup();
    const out = await send(c, LONG_VI, 'codex', { language: { delivery: 'en' } });
    expect(out).toContain('Owner prompt P-1 is Vietnamese');
    expect(out).not.toContain('Final report to owner');
    expect(languageInstruction({ lang: 'en', cached: false, promptId: 'P-1', delivery: 'en' })).toBe('');
  });

  // V5-20 #280
  it('an English prompt takes the direct path with zero normalization calls and no normalized store', async () => {
    const c = await setup();
    await send(c, EN);
    const st = state(c);
    expect(st.prompts).toEqual([{ promptId: 'P-1', lang: 'en', sha: listPrompts(c.projectRoot, c.missionId)[0].textSha256, path: 'direct', calls: 0 }]);
    expect(st.calls).toBe(0);
    expect(st.pending).toEqual([]);
    expect(fs.existsSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized'))).toBe(false);
  });

  // V5-20 #270 #271
  it('a short Vietnamese prompt is read directly and is not counted as pending normalization', async () => {
    const c = await setup();
    const out = await send(c, SHORT_VI);
    expect(out).toContain('Owner prompt P-1 is a short Vietnamese task: read it directly (no normalization needed)');
    const st = state(c);
    expect(st.prompts[0]).toMatchObject({ lang: 'vi', path: 'short', calls: 0 });
    expect(st.pending).toEqual([]);
  });

  // V5-20 #413
  it('the short lane boundary is 500 characters and three non-empty lines', () => {
    expect(SHORT_PROMPT_MAX_CHARS).toBe(500);
    expect(isShortPrompt('a'.repeat(500))).toBe(true);
    expect(isShortPrompt('a'.repeat(501))).toBe(false);
    expect(isShortPrompt('một\n\nhai\nba')).toBe(true);
    expect(isShortPrompt('một\nhai\nba\nbốn')).toBe(false);
    expect(isShortPrompt('   ')).toBe(false);
  });

  // V5-20 #214 #408
  it('unaccented Vietnamese is detected as Vietnamese while English using the same short words stays English', () => {
    expect(detectLanguage('sua loi nay roi chay lai test cho khong duoc').lang).toBe('vi');
    expect(detectLanguage('You can do it for me and then we can ship the fix').lang).toBe('en');
  });
});

describe('language state for continuation', () => {
  // V5-20 #453 #274 #320
  it('one mission keeps direct, short, required, pending and normalized prompts distinct and independent', async () => {
    const c = await setup();
    await send(c, EN);
    await send(c, SHORT_VI);
    await send(c, LONG_VI);
    await send(c, `${LONG_VI}\n005. Thêm một dòng tổng kết cuối báo cáo cho khách hàng.`);
    await send(c, `${LONG_VI}\n006. Giữ định dạng ngày theo chuẩn của khách hàng khi xuất.`);
    const ps = listPrompts(c.projectRoot, c.missionId);
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: ps[3].textSha256, english: 'Normalized English.', source: ps[3].text });
    reserveNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: ps[4].textSha256, owner: 'pid-1' });
    const st = state(c);
    expect(st.prompts.map((r) => r.path)).toEqual(['direct', 'short', 'required', 'normalized', 'pending']);
    expect(st.calls).toBe(1);
    expect(st.pending).toEqual(['P-3', 'P-5']);
  });

  // V5-20 #230 #237
  it('the restore line names the exact reserve command for the latest pending prompt', async () => {
    const c = await setup();
    await send(c, LONG_VI);
    await send(c, `${LONG_VI}\n005. Thêm một dòng tổng kết cuối báo cáo cho khách hàng.`);
    const line = renderLanguageLine(state(c));
    expect(line).toMatch(/^LANGUAGE: operating en \/ delivery vi \(bound\); normalization calls 0; P-1 vi required; P-2 vi required/);
    expect(line.endsWith('reuse or reserve before translating: ukit mission normalize --prompt P-2 --reserve')).toBe(true);
  });

  // V5-20 #237
  it('the restore line keeps the six newest rows, counts the earlier ones and clips to the budget', () => {
    const prompts = Array.from({ length: 8 }, (_, i) => ({ promptId: `P-${i + 1}`, lang: 'en', path: 'direct', calls: 0 }));
    const st = { binding: { operating: 'en', delivery: 'vi', bound: true }, prompts, calls: 0, pending: [] };
    const line = renderLanguageLine(st);
    expect(line).toContain('P-3 en direct');
    expect(line).not.toContain('P-2 en direct');
    expect(line.endsWith('; +2 earlier')).toBe(true);
    const clipped = renderLanguageLine(st, 40);
    expect(clipped).toHaveLength(40);
    expect(clipped.endsWith('…')).toBe(true);
    expect(renderLanguageLine({ prompts: [] })).toBe('');
  });
});

describe('final owner report from current proof', () => {
  // V5-20 #210
  it('a report that is only code or whitespace is reported as empty', () => {
    expect(checkOwnerReport({ reply: '```\nyarn test\n```' })).toEqual({ ok: false, findings: [{ code: 'empty-report', detail: 'no report text' }] });
    expect(checkOwnerReport({ reply: '   ' }).findings[0].code).toBe('empty-report');
  });

  // V5-20 #408 #415
  it('English inside code spans does not turn a Vietnamese report into a wrong-language report', () => {
    const withCode = `${GOOD}\n\`\`\`\nAll tests passed. The export button works and the build is green for every target platform.\n\`\`\``;
    expect(checkOwnerReport({ reply: withCode, closure: CLOSED }).ok).toBe(true);
    const englishProse = 'Đã làm: added the CSV export button to the reports page for the customer and kept every existing column name unchanged across the export flow. Đã kiểm chứng: all report tests passed on every platform we support and the build stayed green through the whole pipeline run today. Cần làm thêm: nothing else is left; the release notes list every change for the customer and the migration guide was refreshed.';
    expect(codes(checkOwnerReport({ reply: englishProse, closure: CLOSED }))).toEqual(['wrong-language']);
  });

  // V5-20 #210
  it('a decomposed unicode report is normalized before the section check', () => {
    const nfd = GOOD.normalize('NFD');
    expect(nfd).not.toBe(GOOD);
    expect(checkOwnerReport({ reply: nfd, closure: CLOSED })).toEqual({ ok: true, findings: [] });
  });

  // V5-20 #220
  it('a required literal kept inside backticks counts as retained and a reworded one is flagged', () => {
    expect(checkOwnerReport({ reply: GOOD, requiredLiterals: ['src/reports/export.js', 'yarn test tests/reports'] }).ok).toBe(true);
    expect(checkOwnerReport({ reply: GOOD.replace('`src/reports/export.js`', 'tệp export'), requiredLiterals: ['src/reports/export.js'] }).findings)
      .toEqual([{ code: 'literal-altered', detail: 'src/reports/export.js' }]);
  });

  // V5-20 #409
  it('every count mention that differs from the ledger is reported once and matching mentions are not', () => {
    const r = checkOwnerReport({ reply: `${GOOD.replace('1/1 yêu cầu', '3/3 yêu cầu').replace('Cần làm thêm: không.', 'Cần làm thêm: R-2, R-3.')}\nTổng 2/3 yêu cầu; còn lại 1/3 yêu cầu.`, closure: OPEN });
    expect(r.findings).toEqual([
      { code: 'count-mismatch', detail: 'report 3/3, ledger 1/3' },
      { code: 'count-mismatch', detail: 'report 2/3, ledger 1/3' },
    ]);
  });

  // V5-20 #430
  it('an open ledger with Cần làm thêm saying none is flagged with the open item count', () => {
    for (const tail of ['không có', 'none', 'n/a']) {
      const r = checkOwnerReport({ reply: GOOD.replace('1/1 yêu cầu', '1/3 yêu cầu').replace('Cần làm thêm: không.', `Cần làm thêm: ${tail}`), closure: OPEN });
      expect(r.findings).toEqual([{ code: 'open-items-hidden', detail: 'ledger is open; 2 item(s) must stay under Cần làm thêm' }]);
    }
    expect(checkOwnerReport({ reply: GOOD, closure: CLOSED }).ok).toBe(true);
  });

  // V5-20 #206
  it('a release claim with no release ledger entry at all is not certified while a negated claim stays clean', () => {
    const claim = `${GOOD}\nĐã publish lên npm @ngockhoale/ukit@5.3.0.`;
    expect(codes(checkOwnerReport({ reply: claim, releases: [] }))).toEqual(['unobserved-release-claim']);
    expect(codes(checkOwnerReport({ reply: `${GOOD}\nGói chưa được publish lên npm.`, releases: [] }))).toEqual([]);
  });

  // V5-20 #218 #201
  it('the codex CLI owner-report check follows the bound delivery language, including the English remaining heading', async () => {
    const c = await setup();
    bindDelivery({ projectRoot: c.projectRoot, missionId: c.missionId, config: { language: { delivery: 'en' } } });
    const EN_REPORT = 'Done: added the CSV export button and the report tests pass for every case we run.';
    const en = await cli(c, 'reply-check', '--owner-report', `${EN_REPORT} Remaining: R-1 waits for test evidence.`);
    expect(en.out).toContain('owner report consistent with delivery language, ledger and release records');
    expect(en.code).toBe(0);
    const hidden = await cli(c, 'reply-check', '--owner-report', `${EN_REPORT} Remaining: none`);
    expect(hidden.code).toBe(1);
    expect(hidden.out).toContain('owner report open-items-hidden: ledger is unverified; 1 item(s) must stay under Remaining');
    const d = await setup('s2');
    const vi = await cli(d, 'reply-check', '--owner-report', `${EN_REPORT} Remaining: R-1 waits for test evidence.`);
    expect(vi.code).toBe(1);
    expect(vi.out).toContain('owner report wrong-language: report is en, delivery is vi');
  });
});
