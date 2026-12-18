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

describe('V5-20 installed matched english and vietnamese intake, review and closure part C', { timeout: TIMEOUT }, () => {
  // V5-20 #445
  it('the installed language runtime is byte identical to the packaged one the cli loads', () => {
    for (const n of ['language.mjs', 'hooks.mjs', 'closure.mjs']) {
      const c = consumer();
      expect(sha(path.join(c.root, MISSION_REL, n))).toBe(sha(path.join(ROOT, 'template_project', MISSION_REL, n)));
    }
  });

  // V5-20 #224
  it('the omp bridge journals the vietnamese master with the same language path the claude hook records', async () => {
    const c = consumer();
    const o = await c.omp();
    await o.prompt(VI);
    const r = c.cli('restore').out;
    expect(LANGLINE(r)).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 vi short');
    expect(reqCount(r)).toBe(3);
  });

  // V5-20 #224
  it('the codex capture cli journals the vietnamese master with the same language path', () => {
    const c = consumer();
    expect(c.cli('capture', VI).code).toBe(0);
    const r = c.cli('restore').out;
    expect(LANGLINE(r)).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 vi short');
    expect(reqCount(r)).toBe(3);
  });
});
