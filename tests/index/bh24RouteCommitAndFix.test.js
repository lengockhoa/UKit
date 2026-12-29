// @test-size small
// "<add something> rồi commit" orders a commit, and "why is it broken? fix it" is a bug fix.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const builtinDir = fileURLToPath(new URL('../../template_user/playbooks', import.meta.url));
let home;
beforeAll(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-commit-fix-')); });
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

const commits = (promptText) => (classifyTaskSemantics({ promptText }).operationGoal?.requiredTargets ?? []).includes('commit');
const playbook = async (promptText) => (await resolvePlaybookId({ promptText, projectRoot: home, homeDir: home, builtinDir })).playbookId;

describe('commit ordered after an added change', () => {
  it.each(['thêm nút xuất CSV rồi commit', 'update the header rồi commit', 'viết thêm test rồi commit, push'])('%s', (prompt) => {
    expect(commits(prompt)).toBe(true);
  });

  it.each(['thêm nút xuất CSV rồi commit chưa?', 'không thêm gì rồi commit', 'khi nào thêm xong rồi commit?', 'đừng thêm rồi commit'])('not from %s', (prompt) => {
    expect(commits(prompt)).toBe(false);
  });
});

describe('a fix ordered after a question', () => {
  it.each(['why is login broken? fix it', 'why does the export crash? please fix this', 'tại sao login bị lỗi? sửa đi'])('%s', async (prompt) => {
    expect(await playbook(prompt)).toBe('bug-fix');
  });

  it.each(['why is login broken?', 'why is login broken? can you fix it?', 'why did you fix it?'])('not from %s', async (prompt) => {
    expect(await playbook(prompt)).not.toBe('bug-fix');
  });
});
