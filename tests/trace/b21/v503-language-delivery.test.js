// b21 lane 4 — owner-facing delivery language for either input language. Real capture hook
// (hooks.mjs captureStep → bindDelivery → languageInstruction) and the real final-report gate
// (`ukit mission reply-check --owner-report` → checkOwnerReport) on a disposable mission.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const EN_PROMPT = 'Add a CSV export button to the reports page and keep the existing column names.';
const VI_PROMPT = 'Hãy thêm nút xuất CSV vào trang báo cáo và giữ nguyên tên các cột hiện có nhé.';
const EN_REPORT = 'Done: added the CSV export button to the reports page.\nVerified: ran the report tests, all green.\nRemaining: nothing else is needed from you.';
const VI_REPORT = 'Đã làm: thêm nút xuất CSV vào trang báo cáo, giữ nguyên tên các cột.\nĐã kiểm chứng: chạy lại kiểm thử báo cáo, tất cả đều đạt.\nCần làm thêm: chủ dự án quyết định có cần thêm định dạng Excel hay không.';

const cli = async (c, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
const capture = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey } });
const FINAL_VI = 'Final report to owner: Vietnamese, sections Đã làm / Đã kiểm chứng / Cần làm thêm';

describe('V5-03/V5-05 owner-facing final result is Vietnamese for either input language', () => {
  for (const [lang, prompt] of [['en', EN_PROMPT], ['vi', VI_PROMPT]]) {
    it(`[V5-03:017][V5-05:017] ${lang} input: capture injects the Vietnamese final-report instruction and the final owner report is accepted only in Vietnamese with its sections`, async () => {
      const c = await setup();
      const ctx = await capture(c, prompt);
      expect(ctx).toContain(FINAL_VI);
      // the English report for the same mission is rejected as the wrong delivery language
      const en = await cli(c, 'reply-check', '--owner-report', EN_REPORT);
      expect(en.code).toBe(1);
      expect(en.out).toContain('owner report wrong-language: report is en, delivery is vi');
      expect(en.out).toContain('owner report missing-section');
      // the Vietnamese report with Đã làm / Đã kiểm chứng / Cần làm thêm is the accepted final result
      const vi = await cli(c, 'reply-check', '--owner-report', VI_REPORT);
      expect(vi.code).toBe(0);
      expect(vi.out).toContain('owner report consistent with delivery language');
      expect(vi.out).not.toContain('wrong-language');
      expect(vi.out).not.toContain('missing-section');
      // a Vietnamese report missing a section is still not a valid final result
      const partial = await cli(c, 'reply-check', '--owner-report', 'Đã làm: thêm nút xuất CSV vào trang báo cáo của khách hàng.');
      expect(partial.code).toBe(1);
      expect(partial.out).toContain('owner report missing-section: Đã kiểm chứng, Cần làm thêm');
    });
  }

  it('[V5-03:017][V5-05:017] counterfactual: the Vietnamese delivery comes from the bound mission policy, not the input language — a mission bound to English delivery gets no Vietnamese instruction', async () => {
    const c = await setup();
    const cfgDir = path.join(c.projectRoot, '.ukit', 'storage');
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.writeFileSync(path.join(cfgDir, 'config.json'), JSON.stringify({ language: { delivery: 'en' } }));
    const ctx = await capture(c, VI_PROMPT);
    expect(ctx).not.toContain(FINAL_VI);
    const en = await cli(c, 'reply-check', '--owner-report', EN_REPORT);
    expect(en.out).not.toContain('wrong-language');
  });
});
