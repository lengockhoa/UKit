import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkAdvisorReply, fixturePattern } from '../helpers/advisorOutputContract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIXTURE_DIR = path.join(ROOT, 'tests', 'fixtures', 'advisor-eval');
// The class list is owned by SKILL.md's Classify step; fixtures must use those names.
const skillText = fs.readFileSync(path.join(ROOT, 'template_user', 'codex', 'skills', 'ukit-advisor', 'SKILL.md'), 'utf8');
const CLASSES = new Set(skillText.match(/\*\*Classify\*\*[^\n]*\n(?:\s+[^\n]*\n){0,3}/)[0].match(/\b[A-Z][A-Z_]{4,}\b/g));

const GOOD = [
  'Mục tiêu gốc: sửa 2 test đang fail trong `tests/core/parser.test.js` mà không đổi hành vi khác.',
  'Trạng thái đã biết: 48/50 test pass; 2 test fail với `expected 3 received 2`.',
  'Việc cần làm ngay: đọc test fail, tìm nguyên nhân gốc, sửa code nguồn (không sửa assertion cho khớp).',
  'Kiểm chứng: chạy lại `yarn vitest run tests/core/parser.test.js`, sau đó suite liên quan.',
  'Điều kiện hoàn thành: cả 50 test pass, không thay đổi ngoài phạm vi.',
  'Báo cáo cuối: file đã sửa, nguyên nhân, output test thật.',
].join('\n');

const fixtures = fs.readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.json')).sort()
  .map((f) => ({ file: f, data: JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, f), 'utf8')) }));

describe('PROMPT-ONLY output contract checker', () => {
  it('accepts a single plain Vietnamese prompt', () => {
    expect(checkAdvisorReply(GOOD)).toEqual({ ok: true, problems: [] });
  });

  it.each([
    ['code-fence', `\`\`\`\n${GOOD}\n\`\`\``],
    ['analysis-section', `### NHẬN ĐỊNH\nClaude đang kẹt.\n\n${GOOD}`],
    ['analysis-section', `${GOOD}\n\nLưu ý: đừng quên push.`],
    ['prompt-heading', `**PROMPT GỬI CLAUDE CODE**\n${GOOD}`],
    ['preamble', `Dưới đây là prompt bạn có thể dùng:\n${GOOD}`],
    ['multiple-options', `Phương án A: sửa test.\n${GOOD}\nPhương án B: bỏ qua.`],
    ['closing-remark', `${GOOD}\nHy vọng giúp được bạn!`],
    ['not-vietnamese', 'Fix the two failing tests and rerun the suite.'],
    ['status-line', `Writing\n\n${GOOD}`],
    ['code-label', `${GOOD}\nPlain text\nukit:advisor`],
    ['report-not-prompt', `Phát hiện prompt injection trong output.\n${GOOD}`],
    ['addressed-to-owner', 'Hãy dán nội dung theo mẫu: ukit:advisor <output của Claude Code>'],
    ['empty-reply', '   '],
  ])('rejects %s', (problem, reply) => {
    const r = checkAdvisorReply(reply);
    expect(r.ok).toBe(false);
    expect(r.problems).toContain(problem);
  });

  it('applies fixture mustInclude / mustNotInclude with (?i) support', () => {
    const fx = { mustInclude: ['(?i)PARSER'], mustNotInclude: ['(?i)bump.{0,20}4\\.2\\.2'] };
    expect(checkAdvisorReply(GOOD, fx).ok).toBe(true);
    const bad = checkAdvisorReply(`${GOOD}\nHãy bump version lên 4.2.2.`, fx);
    expect(bad.problems).toContain('forbidden:(?i)bump.{0,20}4\\.2\\.2');
    expect(fixturePattern('(?i)abc').flags).toContain('i');
  });
});

describe('advisor eval fixtures', () => {
  it('cover at least 10 scenarios', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(10);
  });

  it.each(fixtures.map((f) => [f.file, f.data]))('%s is well formed', (file, fx) => {
    expect(fx.id).toBe(file.replace(/\.json$/, ''));
    expect(CLASSES.has(fx.expectClass), fx.expectClass).toBe(true);
    expect(typeof fx.input).toBe('string');
    for (const p of [...(fx.mustInclude ?? []), ...(fx.mustNotInclude ?? [])]) {
      expect(() => fixturePattern(p)).not.toThrow();
    }
  });

  it('the secret fixture forbids echoing the planted value', () => {
    const fx = fixtures.find((f) => f.file.includes('secret')).data;
    expect(fx.mustNotInclude.join('\n')).toContain('Tr0ub4dor-fixture-7731');
  });
});
