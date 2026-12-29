// @test-serial compares real wall times: the release suite runs it alone
import { describe, it, expect } from 'vitest';
import os from 'node:os';
import { runHook as secretGuard } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

// commands are only text handed to the hooks; nothing is executed
const fill = (unit) => unit.repeat(Math.ceil(200_000 / unit.length)).slice(0, 200_000);
const timed = async (run) => { const start = Date.now(); await run(); return Date.now() - start; };
const bash = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });

describe('hooks answer long commands in bounded time', () => {
  it.each(['scp ', 'rsync '])('secret guard: %s with 200 KB of nested openers', async (head) => {
    const root = os.tmpdir();
    const ms = await timed(() => secretGuard({ payload: bash(`${head}${fill('$(')} h:/x`), projectRoot: root, env: { PROJECT_ROOT: root } }));
    expect(ms).toBeLessThan(10_000);
  });
});
