// @test-size small
// "Run the tests and report the result" / "chạy test và báo kết quả" is a named check: the verification playbook.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const builtinDir = fileURLToPath(new URL('../../template_user/playbooks', import.meta.url));
let home;
beforeAll(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-run-check-')); });
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

const playbook = async (promptText, executionMode = 'local-fix') => (await resolvePlaybookId({
  promptText, executionMode, projectRoot: home, homeDir: home, builtinDir,
})).playbookId;

describe('running a named check is a verification ask', () => {
  it.each([
    'Run the tests and report the result',
    'Run yarn test and tell me what fails',
    'Chạy test và báo kết quả',
    'Chạy lint rồi báo lỗi cho mình',
    'chạy lại test đi',
    'Kiểm tra xem test có pass không',
    'Kiểm tra test trước khi phát hành',
  ])('%s', async (prompt) => {
    expect(await playbook(prompt)).toBe('verification');
  });
});

describe('a change ordered with the run keeps its own route', () => {
  it.each([
    ['Run the tests and fix what fails', 'bug-fix'],
    ['Chạy test rồi sửa các lỗi', 'bug-fix'],
    ['Write unit tests for the cart reducer', 'small-feature'],
    ['Implement pagination then run the tests', 'small-feature'],
    ['vì sao test này lỗi? chạy lại xem', 'bug-fix'],
  ])('%s -> %s', async (prompt, expected) => {
    expect(await playbook(prompt)).toBe(expected);
  });
});
