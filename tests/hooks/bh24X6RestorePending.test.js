// @test-size medium
// bh24 x6-text fix 4: a restore fitted to little room keeps whole lines only, the open-task list first (a line cut in the
// middle, "- pending, worded as t…", says nothing), and with almost no room a standing owner STOP is what is left. Cases: 2
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TPL = path.resolve('template_project');
const RUNTIME = path.join(TPL, '.claude/ukit/runtime');
const { captureStep } = await import(pathToFileURL(path.join(RUNTIME, 'mission/hooks.mjs')).href);
const SID = 'sess-pending';

let project;
beforeEach(() => { project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'bh24-x6-pending-')); });
afterEach(() => { fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 }); });

const say = (prompt) => captureStep({ projectRoot: project, payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt } });
const reinject = (used) => spawnSync(process.execPath, [path.join(RUNTIME, 'reinject-context.mjs')], {
  cwd: project, encoding: 'utf8', timeout: 30_000,
  input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: SID, cwd: project }),
  env: { ...process.env, HOME: project, USERPROFILE: project, CLAUDE_PROJECT_DIR: project, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_CONTEXT_USED: String(used) },
});
async function longMission() {
  for (let i = 0; i < 14; i += 1) await say(`Fix the total in src/m${i}.js so number ${i} is rounded after the tax. Do not change src/keep${i}.js because team ${i} owns it. Add a test for number ${i}.`);
}
const openTaskLines = (text) => text.split('\n').filter((l) => l.startsWith('PENDING (') || l.startsWith('- pending, worded as'));

describe('a restore fitted to little room', () => {
  it('shows the open-task lines whole or not at all', async () => {
    await longMission();
    const full = reinject(0).stdout.split('\n');
    expect(openTaskLines(full.join('\n'))).toHaveLength(2);
    for (const used of [7000, 7400, 7800, 8500, 9000]) {
      const lines = openTaskLines(reinject(used).stdout);
      for (const line of lines) expect(full, `${used}: ${line}`).toContain(line);
    }
    expect(openTaskLines(reinject(7400).stdout)).toHaveLength(2);
  }, 120_000);

  it('with almost no room a standing owner STOP comes first and whole', async () => {
    await longMission();
    await say('STOP. Do nothing more.');
    for (const used of [9000, 9900]) {
      const { stdout } = reinject(used);
      expect(stdout.length + used, String(used)).toBeLessThanOrEqual(10_000);
      expect(stdout, String(used)).toMatch(/owner STOP in P-\d+: wait for a new owner prompt/);
    }
    expect(reinject(9900).stdout.startsWith('- owner STOP in P-15: wait for a new owner prompt')).toBe(true);
  }, 60_000);
});
