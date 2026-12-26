// "Repair ..." and "Khắc phục ..." are the same order as "Fix ..." and "Sửa ...": same playbook, same task semantics.
import { describe, expect, it } from 'vitest';
import { deriveTaskRoute } from '../../../src/index/taskRouting.js';
import { repairAsFix } from '../../../template_project/.claude/ukit/index/lane-signals.mjs';
import { classifyTaskSemantics } from '../../../template_project/.claude/ukit/index/publication-intent.mjs';
import { languageInstruction } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const playbook = async (promptText) => {
  const route = await deriveTaskRoute({ rootDir: process.cwd(), promptText });
  return (route.routeSummary ?? route).playbookId ?? null;
};

describe('repair orders route like fix orders', () => {
  it('sends a repair order in English and Vietnamese to the bug-fix playbook', async () => {
    for (const p of ['Repair src/a.js.', 'bin/import.js stops with "Error: invalid row". Repair what is broken.',
      'Khắc phục giúp tôi: src/a.js trả sai tổng', 'Sửa giúp tôi: src/a.js trả sai tổng']) {
      expect(await playbook(p), p).toBe('bug-fix');
    }
  }, 120_000);

  it('leaves the noun, a how-to document and a repair feature on their own playbook', async () => {
    expect(await playbook('add a repair function to src/a.js')).toBe('small-feature');
    expect(await playbook('Add a page for repair orders to src/shop.js')).toBe('small-feature');
    expect(await playbook('Explain how the repair command works')).toBe('investigation');
    expect(await playbook('Viết tài liệu hướng dẫn khắc phục sự cố')).not.toBe('bug-fix');
  }, 120_000);

  it('rewrites only the verb', () => {
    expect(repairAsFix('Repair src/a.js.')).toBe('fix src/a.js.');
    expect(repairAsFix('Repair shop page is slow')).toBe('Repair shop page is slow');
    expect(repairAsFix('add a repair function')).toBe('add a repair function');
  });

  it('reads the same task semantics for both words', () => {
    for (const t of ['X src/a.js.', 'Do not X anything yet, just tell me why bin/a.js crashes.', 'Do not publish. X src/a.js.',
      'X the crash in src/a.js, do not touch src/b.js.', 'Review src/a.js, then X what is wrong.']) {
      const read = (v) => JSON.stringify(classifyTaskSemantics({ promptText: t.replace('X', v) })).replaceAll(v, 'V');
      expect(read('repair'), t).toBe(read('fix'));
    }
  });
});

it('tells the agent that code comments and test names stay English for a Vietnamese prompt, unless asked otherwise', () => {
  const vi = languageInstruction({ lang: 'vi', promptId: 'P-1' });
  expect(vi).toContain('code comments and test names are English too, unless the owner asks for another language or the file already uses one');
  expect(languageInstruction({ lang: 'en', promptId: 'P-1', delivery: 'en' })).not.toContain('code comments');
});

it('takes "turn" and "extract" as a change only when they say what becomes of it', () => {
  const kind = (promptText) => classifyTaskSemantics({ promptText }).taskKind;
  for (const p of ['Turn off the cache flag in src/a.js', 'Turn the list in src/a.js into a table', 'Extract the tax rule into src/tax.js']) expect(kind(p), p).toBe('CODE_IMPLEMENTATION');
  expect(kind('Extract the tables from the report')).toBe('READ_ONLY');
});
