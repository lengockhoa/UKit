// @test-size small
// Bare `set`, `declare` and `typeset` print every shell variable, the exported tokens included, so the secret guard
// treats them like bare `env`. Option forms (`set -e`, `declare -f`) still run.
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

const proj = process.platform === 'win32' ? 'C:/proj' : '/tmp/bh5312-set-proj';
async function blocked(command) {
  const r = await runHook({ payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: proj, tool_input: { command } }, projectRoot: proj, env: { CLAUDE_PROJECT_DIR: proj }, deadlineMs: 5000 });
  return r.code === 2 || /"permissionDecision":"(deny|ask)"/.test(r.stdout || '');
}

describe('variable dumps', () => {
  it.each(['set', 'declare', 'typeset', 'set | grep TOKEN', '( set -o posix ; set )', 'echo start; set'])('blocks %s', async (command) => {
    expect(await blocked(command)).toBe(true);
  });

  it.each(['set -euo pipefail', 'set -x', 'set -- a b', 'declare -f', 'declare -i n=1', 'set | grep -c TOKEN', 'yarn set version stable'])(
    'allows %s',
    async (command) => {
      expect(await blocked(command)).toBe(false);
    },
  );
});
