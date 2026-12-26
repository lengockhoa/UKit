// @test-size small
// An ask that ends with a report but also names a change stays a change (the other half: reportOnlyIntent.test.js).
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics, declaredReadOnly } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const CHANGE = [
  'run the tests and tell me what you changed to make them pass',
  'can you run the tests and fix what fails, then tell me?',
  'run the tests and tell me what you did to get them green',
  'run the tests and tell me which ones you repaired',
  'run the tests and tell me what you disabled',
  'run the tests and tell me what you deleted',
  'run the tests and tell me what got resolved',
  'run the tests and tell me what you have fixed',
  'run the tests and tell me what you’ve just changed',
  'run the tests and tell me what you had to change',
  'run the tests and tell me what you managed to repair',
  'run the tests and tell me what you managed to get passing',
  'run the tests and tell me what you have finally fixed',
  'run the tests and tell me what you needed to change',
  'chạy test rồi cho tôi biết đã sửa gì',
  'chạy test rồi báo lại những lỗi đã sửa',
  'chạy test rồi báo lại những gì em đã sửa',
  'chạy test nhưng sửa luôn lỗi rồi báo lại',
  'chạy test rồi báo lại nhưng sửa lỗi nhé',
  'chạy test rồi báo lại cho anh đã sửa những gì',
  'chạy test rồi báo lại em vừa sửa gì',
  'chạy test rồi báo lại đã sửa những gì',
  'run the tests and tell me how you got them green',
  'chạy test và cho biết em đã làm gì để pass',
  'run the unit and integration tests, tell me what fails and get them green',
  'run the tests and tell me what fails, ok go ahead and repair it',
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
  'run the tests and report which failures you resolved',
  'run the tests before we merge, patch what fails and report',
  'run lint and report and format the code',
  'run the tests and report the result in docs/REPORT.md',
  'chạy test và báo cáo, nâng version lên 2.0',
];

describe('an ask that ends with a report', () => {
  it.each(NOT_DECLARED)('is not declared read-only when it names more work: %s', (p) => { expect(declaredReadOnly(p)).toBe(false); });
  it.each(CHANGE)('still orders the change it names: %s', (p) => {
    expect(classifyTaskSemantics({ promptText: p }).taskKind).not.toBe('READ_ONLY'); expect(declaredReadOnly(p)).toBe(false);
  });
});
