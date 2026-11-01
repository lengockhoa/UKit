import { describe, it, expect } from 'vitest';
import { analyzeTaskIntent } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const semanticOf = (promptText) => analyzeTaskIntent({ promptText }).semantic;

describe('READ_ONLY verification scope follows the owner request', () => {
  it.each([
    'Không chạy thêm test. Xác nhận kết quả cuối: các checks bắt buộc và native outcome.',
    'Do not run any tests. Confirm the final required checks and native outcome.',
    "Don't run more tests; confirm the final native outcome.",
    'Do not run tests. Confirm the final checks of the release notes.',
  ])('an owner prohibition on running tests owes no verification run: %s', (prompt) => {
    const semantic = semanticOf(prompt);
    expect(semantic.taskKind).toBe('READ_ONLY');
    expect(semantic.verificationOnly).not.toBe(true);
  });

  it.each([
    'Confirm the final required checks and native outcome.',
    'Verify the candidate with yarn test.',
    'Do not run the full suite; verify with the targeted test.',
    'Do not run any other tests; confirm yarn test:unit passes.',
    'Do not run tests on staging. Confirm the final checks.',
  ])('a real verification request keeps its obligation: %s', (prompt) => {
    const semantic = semanticOf(prompt);
    expect(semantic.taskKind).toBe('READ_ONLY');
    expect(semantic.verificationOnly).toBe(true);
  });

  it.each([
    "Read-only investigation. Don't run tests on prod; verify the staging build passes.",
    'Read-only audit. Do not run any tests. Verify the release is published.',
    'Read-only audit. Do not run tests. Wait for the CI job.',
    'Do not run the old tests, but run the integration tests and confirm they pass.',
  ])('a ban on running tests does not drop a verification of a different object: %s', (prompt) => {
    const semantic = semanticOf(prompt);
    expect(semantic.taskKind).toBe('READ_ONLY');
    expect(semantic.verificationOnly).toBe(true);
  });

  it('confirming already-gathered checks under a test-run ban owes no new run', () => {
    expect(semanticOf('Không chạy thêm test. Confirm the final checks.').verificationOnly).not.toBe(true);
  });

  it('an implementation request is never downgraded by a test-run prohibition elsewhere', () => {
    expect(semanticOf('Fix src/a.js so it returns 2 and verify with yarn test.').taskKind).toBe('CODE_IMPLEMENTATION');
    expect(semanticOf('Fix src/a.js so it returns 2. Do not run any tests.').taskKind).not.toBe('READ_ONLY');
  });
});
