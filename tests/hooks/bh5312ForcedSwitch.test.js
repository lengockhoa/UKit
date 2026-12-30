// @test-size small
// `git checkout -f` and `git switch -f|--force|--discard-changes` throw away every uncommitted change, like
// `git reset --hard`, so the dangerous-command guard defers them. Plain switches and named-file checkouts still run.
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/block-dangerous.mjs';

const proj = process.platform === 'win32' ? 'C:/proj' : '/tmp/bh5312-switch-proj';
async function blocked(command) {
  const r = await runHook({ payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: proj, tool_input: { command } }, projectRoot: proj, env: { CLAUDE_PROJECT_DIR: proj }, deadlineMs: 5000 });
  return /"permissionDecision":"(deny|ask)"/.test(r.stdout || '');
}

describe('forced branch switch', () => {
  it.each([
    'git checkout -f',
    'git checkout --force main',
    'git checkout -qf main',
    'git switch -f main',
    'git switch --discard-changes main',
    'git -C app checkout -f',
    'cd app && git checkout -f main && npm ci',
  ])('blocks %s', async (command) => {
    expect(await blocked(command)).toBe(true);
  });

  it.each([
    'git checkout -f -- src/a.js',
    'git checkout main',
    'git checkout -b fix/f',
    'git checkout -t origin/fff',
    'git switch -c feat/ff',
    'git checkout main; rm -f out.log',
    'git commit -m "git checkout -f is dangerous"',
  ])('allows %s', async (command) => {
    expect(await blocked(command)).toBe(false);
  });
});
