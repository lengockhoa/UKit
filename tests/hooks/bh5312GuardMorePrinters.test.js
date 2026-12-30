// @test-size small
// `batcat` (bat on Debian/Ubuntu), `pr`, `fmt`, `expand`, `unexpand` and `iconv` print a file's content like `cat`,
// so the secret guard refuses them on secret files and lets them run on ordinary ones.
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

const proj = process.platform === 'win32' ? 'C:/proj' : '/tmp/bh5312-printers-proj';
async function blocked(command) {
  const r = await runHook({ payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: proj, tool_input: { command } }, projectRoot: proj, env: { CLAUDE_PROJECT_DIR: proj }, deadlineMs: 5000 });
  return r.code === 2 || /"permissionDecision":"(deny|ask)"/.test(r.stdout || '');
}

describe('content printers', () => {
  it.each([
    'batcat .env',
    'batcat --paging=never config/.env.production',
    'pr -t ~/.aws/credentials',
    'fmt .env',
    'expand .env',
    'unexpand .env',
    'iconv -f utf8 -t utf8 .env.local',
    'gpr .env',
  ])('blocks %s', async (command) => {
    expect(await blocked(command)).toBe(true);
  });

  it.each(['batcat src/index.ts', 'pr -t README.md', 'fmt -w 80 docs/guide.md', 'expand -t 2 src/a.py', 'iconv -f latin1 -t utf8 data.csv', 'gh pr list', 'batcat .env.example'])(
    'allows %s',
    async (command) => {
      expect(await blocked(command)).toBe(false);
    },
  );
});
