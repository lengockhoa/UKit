// @test-serial compares real wall times: the release suite runs it alone
import { describe, expect, it } from 'vitest';
import { isReadOnlyBrief, declaredFiles } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { extractRequirements } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

const timed = (run) => { const start = Date.now(); run(); return Date.now() - start; };

describe('a brief made of one long unbroken run is read quickly', () => {
  for (const unit of ['.', '\n', '. ']) {
    it(`repeated ${JSON.stringify(unit)}`, () => {
      const text = unit.repeat(Math.ceil(200000 / unit.length));
      expect(timed(() => { isReadOnlyBrief(text); declaredFiles({}, text); })).toBeLessThan(3000);
    });
  }

  it('still reads an order after punctuation and the files a prompt names', () => {
    expect(isReadOnlyBrief('Do not edit any files. ... - then fix src/a.js')).toBe(false);
    expect(declaredFiles({}, 'Edit only src/a.js. Read src/b.js.')).toContain('src/a.js');
    expect(extractRequirements('fix the crash in src/app/main.js and docs/a.md').requirements.flatMap((s) => s.files)).toEqual(expect.arrayContaining(['src/app/main.js', 'docs/a.md']));
  });
});
