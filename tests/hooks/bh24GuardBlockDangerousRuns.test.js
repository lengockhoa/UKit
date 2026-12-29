// @test-serial compares real wall times: the release suite runs it alone
import { describe, it, expect } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/block-dangerous.mjs';

const verdict = async (command) => {
  const payload = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: process.cwd() };
  return (await runHook({ payload, projectRoot: process.cwd(), env: { PATH: process.env.PATH } })).code;
};

describe('block-dangerous: a long run of separators does not reach the deadline', () => {
  it.each(['|', '&', ';', '||'])('answers 200 000 characters of %s in time', async (unit) => {
    const started = Date.now();
    expect(await verdict(unit.repeat(200_000 / unit.length))).toBe(0);
    expect(Date.now() - started).toBeLessThan(2800);
  });
});
