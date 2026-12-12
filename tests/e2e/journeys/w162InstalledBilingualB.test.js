// @test-size medium
// V5-20 wave 16: installed bilingual intake, review and closure. One real `ukit install`, hooks run verbatim from the
// installed settings, the omp bridge, and `bin/ukit mission` (Codex path). English and Vietnamese masters have the same shape.
import { describe, it, expect } from 'vitest';
import { useInstalledConsumer, consumer, MISSION_REL, sha, ROOT, TIMEOUT, fs, path, pathToFileURL } from './w81ConsumerHarness.js';

useInstalledConsumer();

const VI = '001. Giữ nguyên cột `total_vnd` trong bảng báo cáo.\n002. Phải giữ nguyên nhãn "Xuất CSV" trên `src/reports/export.js`.\n003. Nếu tệp lớn hơn 5 MB thì chia thành nhiều phần.';
const EN = '001. Keep the column `total_vnd` unchanged in the report table.\n002. Must keep the label "Export CSV" on `src/reports/export.js`.\n003. If the file is larger than 5 MB then split it into several parts.';
const EN_OF_VI = '001. Keep the column `total_vnd` unchanged in the report table.\n002. Must keep the label "Xuất CSV" on `src/reports/export.js`.\n003. If the file is larger than 5 MB then split it into several parts.';
const LANGLINE = (t) => (t.match(/LANGUAGE: [^\n]*/) || [''])[0];
const reqCount = (t) => Number((t.match(/ACTIVE REQUIREMENTS \((\d+)\)/) || [])[1]);
const store = (c, english, extra = []) => { const f = path.join(c.root, 'en.md'); fs.writeFileSync(f, english); return c.cli('normalize', '--prompt', 'P-1', '--file', f, '--model', 'gpt-x', ...extra); };
const ctxOf = (out) => out.split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l).hookSpecificOutput?.additionalContext || ''; } catch { return ''; } }).join('\n');

describe('V5-20 installed matched english and vietnamese intake, review and closure part B', { timeout: TIMEOUT }, () => {
  // V5-20 #340
  it('the installed vietnamese worker brief is told to brief in english and to read the original when no note is stored', () => {
    const c = consumer();
    c.prompt(VI);
    const ctx = ctxOf(c.agent('w1', 'Hãy làm nhiệm vụ này và giữ nguyên tệp xuất báo cáo cho khách hàng nhé').out);
    expect(ctx).toContain('This subagent brief is Vietnamese; write assignment briefs in English');
    expect(ctx).toContain('No English note is stored for P-1: read the original Vietnamese requirement directly');
  });

  // V5-20 #140
  it('the installed sol review packet is in english, carries the stored english view and the owner words verbatim', async () => {
    const c = consumer();
    c.prompt(VI);
    store(c, EN_OF_VI);
    const adv = await import(pathToFileURL(path.join(c.root, '.claude/ukit/runtime/sol-advisor.mjs')).href);
    const { text } = await adv.buildAdvisorContext({ projectRoot: c.root, sessionId: 's1', stage: 'review', question: 'Is the plan right?', engine: 'claude' });
    expect(text).toContain('Working language: English (coordinate, review and answer in English');
    expect(text).toMatch(/## P-1 English \(normalized [0-9a-f]{12}, model gpt-x\)/);
    expect(text.split('# USER PROMPTS')[1].split('\n# ')[0]).toContain(VI);
  });

  // V5-20 #423
  it('a late vietnamese requirement and a compaction keep the stored record and add no normalization call', () => {
    const c = consumer();
    c.prompt(VI);
    store(c, EN_OF_VI);
    c.prompt('Thêm một ràng buộc nữa: tên tệp xuất phải có ngày tháng.');
    c.hook('PreCompact', undefined, { trigger: 'auto' });
    const restore = c.hook('SessionStart', undefined, { source: 'compact' }).out;
    expect(ctxOf(restore) || restore).toContain('normalization calls 1; P-1 vi normalized');
    expect(ctxOf(restore) || restore).toMatch(/P-2 vi short/);
    expect(c.cli('restore').out).toMatch(/ACTIVE REQUIREMENTS \(4\)/);
  });

  // V5-20 #483
  it('the installed owner report check ties a vietnamese report to the real ledger', () => {
    const c = consumer();
    c.prompt(EN);
    const f = path.join(c.root, 'r.md');
    fs.writeFileSync(f, 'Đã làm: giữ nguyên cột.\nĐã kiểm chứng: chạy kiểm thử.\nCần làm thêm: không có.');
    const bad = c.cli('reply-check', '--owner-report', '--file', f);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('open-items-hidden: ledger is unverified; 3 item(s)');
    fs.writeFileSync(f, 'Đã làm: giữ nguyên cột.\nĐã kiểm chứng: chạy kiểm thử.\nCần làm thêm: kiểm chứng 3 yêu cầu còn lại.');
    expect(c.cli('reply-check', '--owner-report', '--file', f).code).toBe(0);
  });

});
