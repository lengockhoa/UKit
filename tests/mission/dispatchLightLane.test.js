// Light tasks (bounded reads/reports, run-and-report, mechanical single-spot edits) dispatched without `model` run on lite;
// implementation, fixes and anything with a write/logic/judgment word stay on the router lane; the high-risk floor wins.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, cleanRoots } from './_wp3-helpers.js';
import { dispatchStep, lightTaskLane } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

let home; let oldHome;
beforeEach(() => { oldHome = process.env.HOME; home = fs.mkdtempSync(path.join(os.tmpdir(), 'lgt-home-')); process.env.HOME = home; });
afterEach(() => {
  if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  fs.rmSync(home, { recursive: true, force: true }); cleanRoots();
});

async function tierOf(prompt) {
  const c = await setup();
  const payload = { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'l1', session_id: c.sessionKey, permission_mode: 'default', tool_input: { description: 'task', prompt, subagent_type: 'general-purpose' } };
  const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload });
  const d = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'l1').data;
  return { tier: d.tier, model: r.verdict?.updatedInput?.model };
}

describe('light task lane', () => {
  it.each([
    'Summarize the README and docs/STATUS.md in 5 bullets',
    'Search the repo for TODO comments and report file:line',
    'Read the logs and report errors',
    'List all test files under tests/mission',
    'Run yarn lint and report the output',
    'Fix the typo \'recieve\' to \'receive\' in README.md',
    'Change the button label \'Submit\' to \'Save\' in src/ui/Form.vue',
    'Set the version to 1.2.4',
    'Add a CHANGELOG entry for the new --json flag',
    'Run prettier on src/utils/date.js',
  ])('runs on haiku: %s', async (prompt) => {
    expect(await tierOf(prompt)).toEqual({ tier: 'lite', model: 'haiku' });
  });

  it.each([
    'Implement a --json flag for the status command in src/commands/status.js and add tests',
    'Search for the bug and fix it',
    'List the failing tests and make them pass',
    'Rename the function parseConfig to loadConfig across the codebase',
    'Fix the typo and refactor the parser',
    'Run lint then fix the errors',
    'Read the logs, find the cause and fix it',
    'Fix the label\'s display condition',
    'Update package.json dependencies to latest',
    'đọc log và báo lỗi',
    'chạy lint rồi sửa lỗi',
  ])('stays on sonnet: %s', async (prompt) => {
    expect(await tierOf(prompt)).toEqual({ tier: 'code', model: 'sonnet' });
  });

  it('the high-risk floor and judgment briefs keep precedence over the light lane', async () => {
    expect((await tierOf('Change the auth timeout in src/auth.js')).tier).toBe('smart');
    expect((await tierOf('Summarize the diff and give a review verdict')).tier).toBe('smart');
  });

  it('lightTaskLane is conservative: multi-file, multi-line and write words fall through', () => {
    expect(lightTaskLane('d\nFix the typo in a.md and b.md')).toBe('');
    expect(lightTaskLane('d\nSummarize the README\nthen rewrite it')).toBe('');
    expect(lightTaskLane('d\nSummarize the README')).toBe('informational');
    expect(lightTaskLane('d\nBump the version to 2.0.0 and update the lockfile')).toBe('');
  });
});
