import { describe, it, expect } from 'vitest';

import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const workGroup = async (promptText) => (await resolvePlaybookId({ promptText, homeDir: null })).workGroup;

describe('playbook routing for realistic prompts', () => {
  it.each([
    // decomposed (NFD) Vietnamese input
    ['sửa lỗi không lưu được'.normalize('NFD'), 'bug-fix'],
    ['thêm nút xuất Excel'.normalize('NFD'), 'small-feature'],
    ['tại sao login bị lỗi như thế nào'.normalize('NFD'), 'investigation'],
    // Vietnamese typed without diacritics
    ['sua loi khong luu duoc', 'bug-fix'],
    ['sua loi dang nhap', 'bug-fix'],
    ['them nut xuat excel', 'small-feature'],
    // release/deploy naming the thing being edited
    ['add a deploy button to the dashboard', 'small-feature'],
    ['add a release notes page', 'small-feature'],
    ['fix the release script', 'bug-fix'],
    ['deploy the app', 'release'],
    // UI table work is not a data migration
    ['add pagination to the table', 'small-feature'],
    ['add a column to the users table', 'migration'],
    // "build" as a noun
    ['Fix the build. It crashes on CI.', 'bug-fix'],
    ['build a settings page', 'small-feature'],
  ])('%s', async (prompt, expected) => {
    expect(await workGroup(prompt)).toBe(expected);
  });

  it('does not send a table-header move to the migration playbook', async () => {
    expect(await workGroup('move the button in the table header to the right')).toBeNull();
  });

  it('reads English "them" as no create order', async () => {
    expect(await workGroup('send them a reminder')).toBeNull();
  });

  it.each(['run the release script', 'run the release workflow', 'start the release pipeline', 'trigger the deploy workflow',
    'execute the release script', 'continue the release workflow'])('running the release machinery is a release: %s', async (prompt) => {
    expect(await workGroup(prompt)).toBe('release');
  });

  it('a table that moves to a named database is a migration', async () => {
    expect(await workGroup('move the footer table to postgres')).toBe('migration');
  });
});
