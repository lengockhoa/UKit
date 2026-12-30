import { describe, it, expect } from 'vitest';

import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const workGroup = async (promptText, executionMode = null) => (await resolvePlaybookId({ promptText, executionMode, homeDir: null })).workGroup;

// A check verb under a negation names the defect ("doesn't validate email"), not a request to run a check.
describe('negated check verb is a symptom, not a verification order', () => {
  it.each([
    ["the signup form doesn't validate email, please fix it", 'bug-fix'],
    ['signup form does not validate the email field', null],
    ["the checkout doesn't check stock before charging", null],
  ])('%s', async (prompt, expected) => {
    expect(await workGroup(prompt)).toBe(expected);
  });

  it('a Vietnamese order on the local-fix lane is a bug-fix', async () => {
    expect(await workGroup('form đăng ký không validate email, sửa giúp', 'local-fix')).toBe('bug-fix');
  });

  it.each([
    'validate the email on the signup form',
    'please verify the email validation works',
    'kiểm tra xem form có validate email không',
    'check that the build passes and confirm',
  ])('a real check order stays verification: %s', async (prompt) => {
    expect(await workGroup(prompt)).toBe('verification');
  });
});
