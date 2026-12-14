// @test-size small
import { expect, it } from 'vitest';
import { fileResultsOf, reconcileReceipt } from '../../../template_project/.claude/ukit/index/uve.mjs';

const batch = (file, outcomes, exitCode) => ({
  files: [file], complete: true, exitCode, results: outcomes.map(outcome => ({ file, outcome })),
});

it.each([
  ['only skipped tests', ['skipped'], 0, 'no-passing-results'],
  ['nonzero batch exit', ['passed'], 1, 'invalid-batch-exit'],
  ['missing batch exit', ['passed'], undefined, 'invalid-batch-exit'],
])('rejects a nominal PASS with %s without losing the good file', (_, outcomes, exitCode, kind) => {
  const fileResults = fileResultsOf([batch('good', ['passed'], 0), batch('bad', outcomes, exitCode)]);
  const receipt = reconcileReceipt(['good', 'bad'], { fileResults, verdict: 'PASS' });
  expect(receipt).toMatchObject({ verdict: 'INCOMPLETE', exitCode: 2, passed: ['good'], problems: [{ file: 'bad', kind }] });
});

it('allows a complete file with both passing and skipped tests', () => {
  const fileResults = fileResultsOf([batch('mixed', ['skipped', 'passed'], 0)]);
  expect(reconcileReceipt(['mixed'], { fileResults, verdict: 'PASS' }))
    .toEqual({ verdict: 'PASS', exitCode: 0, passed: ['mixed'], problems: [] });
});

it('retains UNSAFE even when file evidence is incomplete', () => {
  const fileResults = fileResultsOf([batch('bad', ['passed'], 1)]);
  expect(reconcileReceipt(['bad'], { fileResults, verdict: 'UNSAFE' }))
    .toMatchObject({ verdict: 'UNSAFE', exitCode: 3, passed: [] });
});
