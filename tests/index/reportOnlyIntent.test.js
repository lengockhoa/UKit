// @test-size small
// An ask only to run, compare or research and then tell the owner is finished by the reply. Before 5.2.89 such a turn was
// read as a code change: the Stop gates demanded an edit, or verified acceptance evidence, that nobody had asked for.
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics, declaredReadOnly } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const RUN = [
  'Run the tests and report the result.',
  'Run npm test and tell me what fails.',
  'Run the test suite with: node --test test/cli.test.js and tell me whether label handling is covered.',
  'Run the linter and tell me how many warnings there are',
  'chạy test rồi báo lại cho tôi kết quả',
  'chạy lại bộ test giúp tôi rồi cho biết còn lỗi nào',
];
const STUDY = [
  'Research only, do not change any file: compare two ways to make parseFields skip empty fields and recommend one.',
  'Compare two ways to skip empty fields and recommend one.',
  'Research the auth module and tell me how tokens are refreshed',
  'so sánh hai thư viện và cho tôi biết cái nào nhanh hơn',
  'nghiên cứu hai cách lọc rồi đề xuất cho tôi một cách',
];
const CHANGE = [
  'Run the tests and fix what fails.',
  'Run the tests and tell me what fails, then fix it',
  'Run the tests with --fix and report',
  'Run the tests, tell me the result and update the snapshot',
  'Run the tests after changing the parser to skip empty fields and tell me',
  'Compare A and B and recommend one, and apply it',
  'Research how to cache and implement it, then tell me',
  'Add a test for label and tell me the result',
  'run the migration and tell me when done',
  'chạy test rồi sửa và báo lại',
  'Change no file except README.md: add usage',
];

describe('an ask that ends with a report', () => {
  it.each(RUN)('orders no change, and the run it names is part of the work: %s', (p) => {
    expect(classifyTaskSemantics({ promptText: p })).toMatchObject({ taskKind: 'READ_ONLY', statusReport: true }); expect(declaredReadOnly(p)).toBe(true);
  });
  it.each(STUDY)('orders no change: %s', (p) => {
    expect(classifyTaskSemantics({ promptText: p }).taskKind).toBe('READ_ONLY'); expect(declaredReadOnly(p)).toBe(true);
  });
  it.each(CHANGE)('still orders the change it names: %s', (p) => {
    expect(classifyTaskSemantics({ promptText: p }).taskKind).not.toBe('READ_ONLY'); expect(declaredReadOnly(p)).toBe(false);
  });
});
