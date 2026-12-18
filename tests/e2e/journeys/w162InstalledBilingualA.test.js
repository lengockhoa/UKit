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

describe('V5-20 installed matched english and vietnamese intake, review and closure part A', { timeout: TIMEOUT }, () => {
  // V5-20 #221
  it('the installed hook gives the vietnamese master a direct english working instruction and the english master none', () => {
    const v = consumer(); const e = consumer();
    const cv = ctxOf(v.prompt(VI).out); const ce = ctxOf(e.prompt(EN).out);
    expect(cv).toContain('Owner prompt P-1 is Vietnamese: read the original directly');
    expect(cv).toContain('brief workers in English');
    expect(ce).not.toContain('is Vietnamese');
    expect(LANGLINE(v.cli('restore').out)).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 vi short');
    expect(LANGLINE(e.cli('restore').out)).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 en direct');
  });

  // V5-20 #224
  it('both masters produce the same requirement ledger shape in the installed cli', () => {
    const v = consumer(); const e = consumer();
    v.prompt(VI); e.prompt(EN);
    const rv = v.cli('restore').out; const re = e.cli('restore').out;
    expect(reqCount(rv)).toBe(3);
    expect(reqCount(re)).toBe(3);
    const cv = v.cli('close-check'); const ce = e.cli('close-check');
    expect([cv.code, ce.code]).toEqual([1, 1]);
    expect(cv.out).toContain('not-closable (0/');
    expect(cv.out.match(/not-closable \(\d+\/\d+/)[0]).toBe(ce.out.match(/not-closable \(\d+\/\d+/)[0]);
  });

  // V5-20 #436
  it('the installed cli spends zero calls on english and at most one on vietnamese', () => {
    const v = consumer(); const e = consumer();
    v.prompt(VI); e.prompt(EN);
    expect(e.cli('normalize', '--prompt', 'P-1', '--reserve').out).toContain('P-1 is English; no normalization is needed (0 calls)');
    expect(v.cli('normalize', '--prompt', 'P-1', '--reserve').out).toContain('reserved normalization of P-1');
    expect(store(v, EN_OF_VI).out).toContain('English representation stored for P-1.');
    const again = store(v, EN_OF_VI);
    expect(again.code).toBe(1);
    expect(again.out).toContain('already stored (budget 1); reuse it.');
    expect(LANGLINE(v.cli('restore').out)).toMatch(/normalization calls 1; P-1 vi normalized \(1 call, normalized\//);
    expect(LANGLINE(e.cli('restore').out)).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 en direct');
  });

  // V5-20 #322
  it('the installed worker packet carries the english view of the bound requirement and warns about a lost literal', () => {
    const c = consumer();
    c.prompt(VI);
    expect(store(c, EN).out).toContain('1 literal(s) missing');
    const ctx = ctxOf(c.hook('PreToolUse', 'Agent', { tool_use_id: 'w1', tool_input: { description: 'w1', prompt: 'Implement the bound task.', task_id: 'T-2' } }).out);
    expect(ctx).toContain('[language] T-2 English working representation');
    expect(ctx).toContain('- R-2 (P-1 English): 002. Must keep the label "Export CSV"');
    expect(ctx).toContain('R-2 English view lost literal(s) Xuất CSV — the original excerpt above wins');
  });

});
