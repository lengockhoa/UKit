// @test-size small
// A force push is caught wherever its switch stands: inside a flag cluster right after `push` (`-uf`, `-vf`) and as a
// `+refspec` that is the first word or quoted. Ordinary pushes and dry runs still run.
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/block-dangerous.mjs';

const proj = process.platform === 'win32' ? 'C:/proj' : '/tmp/bh5312-push-proj';
async function blocked(command) {
  const r = await runHook({ payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: proj, tool_input: { command } }, projectRoot: proj, env: { CLAUDE_PROJECT_DIR: proj }, deadlineMs: 5000 });
  return /"permissionDecision":"(deny|ask)"/.test(r.stdout || '');
}

describe('force push', () => {
  it.each(['git push -uf origin main', 'git push -vf origin main', 'git push origin "+main"', "git push '+main'", 'git push +main'])(
    'blocks %s',
    async (command) => {
      expect(await blocked(command)).toBe(true);
    },
  );

  it.each([
    'git push',
    'git push -u origin feature/x',
    'git push --follow-tags',
    'git push -v origin main',
    'git push -nf origin main',
    'git push origin feat/c++-fix',
    'git push -o ci.skip origin main',
  ])('allows %s', async (command) => {
    expect(await blocked(command)).toBe(false);
  });
});
