import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const HOOK = path.resolve('template_project/.claude/ukit/runtime/reinject-context.mjs');

describe('post-compaction recent command output', () => {
  let root;
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  it('is restored only for the session that ran the command', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-reinject-'));
    const stdout = Array.from({ length: 300 }, (_, i) => `row ${i} of the export`).join('\n');
    await compressHookPayload({ session_id: 'session-B', tool_input: { command: 'node export.js' }, tool_response: { stdout, stderr: '' } }, { projectRoot: root });
    const reinject = (sessionId) => spawnSync(process.execPath, [HOOK], {
      cwd: root,
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: sessionId }),
      encoding: 'utf8',
      timeout: 30000,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: root, USERPROFILE: root },
    }).stdout;
    expect(reinject('session-A')).not.toContain('Recent command output');
    expect(reinject('session-B')).toContain('Recent command output');
  });

  it('keeps one history row per session for the same command and summary', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-reinject-'));
    const stdout = Array.from({ length: 300 }, (_, i) => `row ${i} of the export`).join('\n');
    for (const session of ['session-A', 'session-B', 'session-B']) {
      await compressHookPayload({ session_id: session, tool_input: { command: 'node export.js' }, tool_response: { stdout, stderr: '' } }, { projectRoot: root });
    }
    const history = JSON.parse(await fs.readFile(path.join(root, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'));
    expect(history.entries.map((entry) => entry.sessionId).sort()).toEqual(['session-A', 'session-B']);
  });
});
