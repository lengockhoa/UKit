// @test-serial @test-size small
// A large paste must not push the prompt hooks past their deadline.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const CLAUDE_DIR = fileURLToPath(new URL('../../template_project/.claude', import.meta.url));
const roots = [];
afterEach(async () => { while (roots.length) await fs.rm(roots.pop(), { recursive: true, force: true }); });

describe.skipIf(process.platform === 'win32')('prompt hooks on a large paste', () => {
  it.each([
    ['skill-router.sh', 'many newlines', `fix${'\n'.repeat(20000)}`],
    ['skill-router.sh', 'newlines followed by text', `fix bug ${'\n'.repeat(40000)} end`],
    ['skill-router.sh', 'a long command list', `fix bug ${'push and '.repeat(12000)}`],
    ['vision-router.sh', 'one long word', `fix bug ${'a'.repeat(300000)}`],
    ['vision-router.sh', 'repeated schemes', `fix ${'http://'.repeat(30000)}`],
    ['vision-router.sh', 'a long punctuation run', `fix /x.png${','.repeat(100000)})`],
  ])('%s finishes on %s', async (hook, _shape, prompt) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-paste-'));
    roots.push(root);
    await fs.cp(CLAUDE_DIR, path.join(root, '.claude'), { recursive: true });
    const run = spawnSync('bash', [path.join(root, '.claude', 'hooks', hook)], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20000,
      input: JSON.stringify({ cwd: root, session_id: 'A', hook_event_name: 'UserPromptSubmit', prompt }),
      env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root, CODEX_HOME: root, XDG_CONFIG_HOME: root, TMPDIR: root, CLAUDE_PROJECT_DIR: root,
        // vision-router only scans the prompt in gateway mode; it sends nothing.
        ...(hook.startsWith('vision') && { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' }) },
    });
    expect(run.error).toBeUndefined();
    expect(run.status).toBe(0);
  });
});
