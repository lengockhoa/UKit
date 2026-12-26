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
  'run the unit and integration tests and tell me what fails',
  'run unit, integration and e2e tests and report the result',
  'run the tests and tell me what fails, ok?',
  'run the tests and tell me what you got',
  'run the tests and tell me what you have found',
  'run the tests and tell me what needs fixing',
  'run the tests and tell me what you have skipped',
  'chạy test rồi báo lại ai đã sửa gì',
  'chạy test rồi báo lại những gì hỏng',
  'chạy test rồi cho tôi biết những test nào bị lỗi',
  'chay test roi bao lai nhung gi hong',
  'chạy test rồi báo lại những gì tôi vừa sửa',
  'chạy test rồi báo lại commit trước đã sửa gì',
  'chạy test rồi báo lại tôi đã sửa gì sai',
  'chạy test rồi báo lại, được không?',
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

describe('an ask that ends with a report', () => {
  it.each(RUN)('orders no change, and the run it names is part of the work: %s', (p) => {
    expect(classifyTaskSemantics({ promptText: p })).toMatchObject({ taskKind: 'READ_ONLY', statusReport: true }); expect(declaredReadOnly(p)).toBe(true);
  });
  it.each(STUDY)('orders no change: %s', (p) => {
    expect(classifyTaskSemantics({ promptText: p }).taskKind).toBe('READ_ONLY'); expect(declaredReadOnly(p)).toBe(true);
  });
});
