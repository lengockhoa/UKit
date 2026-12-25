// @test-size small
// An ask only to run, compare or research and then tell the owner is finished by the reply. Before 5.2.89 such a turn was
// read as a code change: the Stop gates demanded an edit, or verified acceptance evidence, that nobody had asked for.
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics, declaredReadOnly } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const RUN = [
  'can you run the tests and tell me what fails?',
  'chạy test giúp mình xem có lỗi gì không rồi báo lại',
  'Run the tests and report the result.',
  'Run npm test and tell me what fails.',
  'Run the test suite with: node --test test/cli.test.js and tell me whether label handling is covered.',
  'Run the linter and tell me how many warnings there are',
  'chạy test rồi báo lại cho tôi kết quả',
  'chạy lại bộ test giúp tôi rồi cho biết còn lỗi nào',
  'chạy test và lint rồi báo lại',
  'run the tests and tell me what fails on Node 18 and 20',
  'run the tests and tell me what fails. Thanks',
  'run the tests and tell me what fails, thank you',
  'please run the tests and let me know, no changes',
  'run the tests and tell me what fails before I merge',
  'run the tests (unit only) and report pass/fail counts',
  'run the tests - report pass / fail counts',
  'chạy test rồi báo lại trước khi tôi merge nhé',
];
const STUDY = [
  'Research only, do not change any file: compare two ways to make parseFields skip empty fields and recommend one.',
  'Compare two ways to skip empty fields and recommend one.',
  'Research the auth module and tell me how tokens are refreshed',
  'so sánh hai thư viện và cho tôi biết cái nào nhanh hơn',
  'nghiên cứu hai cách lọc rồi đề xuất cho tôi một cách',
  'compare React and Vue and recommend one',
  'compare Redis and Memcached, then tell me which to pick',
  'so sánh Redis và Memcached rồi đề xuất',
  'compare React Query, SWR and Redux Toolkit and recommend one',
];
const CHANGE = [
  'run the tests and tell me what you changed to make them pass',
  'can you run the tests and fix what fails, then tell me?',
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
  'run the tests and tell me what fails and patch the bug',
  'run the tests and tell me what fails, then sort it out',
  'run the tests and if anything fails correct it and tell me',
  'run npm test and tell me; downgrade react to 17',
  'run the tests and tell me what fails so we can ship today, patch whatever is red',
  'research the cache bug and tell me the cause, then handle it',
  'research retry libraries, recommend one and wire it in',
  'chạy test và cho tôi biết lỗi nào rồi xử lý luôn',
  'chạy test báo lại xong xử lý luôn',
  'run the tests and tell me once they are green',
  'run tests and report and ship it',
  'run the tests and report / fix failures',
  'run the tests and report (fix any failures)',
  'run the tests and tell me if any fail - fix them',
  'chạy test, báo cáo lỗi kèm sửa',
  'compare the two caches and wire the faster one in, then tell me',
  'compare A and B, proceed and tell me',
  'run the tests and tell me the result, make any changes needed',
];
// The wider classifier files these as a status report, as it always has; the Stop gate needs both answers to be read-only, so the
// second one still holds the named change.
const NOT_DECLARED = [
  'run the tests before we merge, patch what fails and report',
  'run lint and report and format the code',
  'run the tests and report the result in docs/REPORT.md',
  'chạy test và báo cáo, nâng version lên 2.0',
];

describe('an ask that ends with a report', () => {
  it.each(NOT_DECLARED)('is not declared read-only when it names more work: %s', (p) => { expect(declaredReadOnly(p)).toBe(false); });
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
