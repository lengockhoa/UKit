// @test-size small
// A state file with wrong types must not fail the turns that follow.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const CLAUDE_DIR = fileURLToPath(new URL('../../template_project/.claude', import.meta.url));
const roots = [];
afterEach(async () => { while (roots.length) await fs.rm(roots.pop(), { recursive: true, force: true }); });

describe('damaged route state', () => {
  it.each([['routeSummary is a number', (state) => ({ ...state, routeSummary: 5 })], ['the document is an array', () => []]])(
    'is ignored when %s', async (_name, damaged) => {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-state-'));
      roots.push(root);
      await fs.cp(CLAUDE_DIR, path.join(root, '.claude'), { recursive: true });
      const stateFile = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
      const inputFile = path.join(root, 'input.json');
      const turn = async (prompt) => {
        await fs.writeFile(inputFile, JSON.stringify({ session_id: 'A', hook_event_name: 'UserPromptSubmit', prompt, cwd: root }));
        return spawnSync(process.execPath, [path.join(root, '.claude', 'ukit', 'runtime', 'skill-router-core.mjs')], {
          cwd: root,
          encoding: 'utf8',
          timeout: 30000,
          env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root, CODEX_HOME: root, XDG_CONFIG_HOME: root, TMPDIR: root,
            INPUT_FILE: inputFile, PROJECT_ROOT: root, STATE_FILE: stateFile, HOOK_DIR: path.join(root, '.claude', 'hooks') },
        });
      };
      await turn('fix the crash in the payment module, pay() returns the wrong total');
      const stored = JSON.parse(await fs.readFile(stateFile, 'utf8'));
      await fs.writeFile(stateFile, JSON.stringify(damaged(stored)));
      const run = await turn('tiếp tục');
      expect(run.status).toBe(0);
      expect(run.stderr).not.toContain('Cannot create property');
    });
});
