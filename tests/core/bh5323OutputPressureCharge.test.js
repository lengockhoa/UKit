import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';
import { registerOutputPressure } from '../../template_project/.claude/ukit/runtime/compact-threshold.mjs';

// A compressed Bash output replaces the raw output on Claude Code and omp, so compact
// pressure must charge the summary, not the raw size (bh5323).
function bigTestOutput(run) {
  const lines = [];
  for (let i = 0; i < 2500; i += 1) lines.push(` ✓ tests/unit/m${run}_${i}.test.js > case ${i} passes with value ${i * 7 + run} (3ms)`);
  lines.push(' Test Files  2500 passed (2500)');
  return lines.join('\n');
}

describe('compact pressure charges what reached the context', () => {
  let dir;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh5323-op-'));
    await fs.mkdir(path.join(dir, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.copyFile(
      path.join(process.cwd(), 'template_project', 'ukit', 'storage', 'config.json'),
      path.join(dir, '.ukit', 'storage', 'config.json'),
    );
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('charges the summary of replaced Claude Code outputs', async () => {
    for (let run = 0; run < 4; run += 1) {
      await compressHookPayload({
        session_id: 's1',
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        tool_input: { command: `yarn vitest run tests/unit/r${run}` },
        tool_response: { stdout: bigTestOutput(run), stderr: '', interrupted: false, isImage: false },
      }, { projectRoot: dir });
    }
    const doc = JSON.parse(await fs.readFile(path.join(dir, '.ukit', 'storage', 'cache', 'compact-pressure.json'), 'utf8'));
    const record = doc.sessions.s1;
    // Four raw outputs are ~200k tokens; their summaries are a few thousand.
    expect(record.estimatedTotalTokens).toBeLessThan(40_000);
    expect(record.phase).toBe('monitor');
  });

  it('keeps charging the raw size when no contextTokens is given', async () => {
    const state = await registerOutputPressure(null, {
      command: 'make', summary: 'build ok', tokensBefore: 5000, tokensAfter: 50,
    });
    expect(state.sessionTokens).toBe(5000);
    const replaced = await registerOutputPressure(null, {
      command: 'make', summary: 'build ok', tokensBefore: 5000, tokensAfter: 50, contextTokens: 50,
    });
    expect(replaced.sessionTokens).toBe(50);
  });
});
