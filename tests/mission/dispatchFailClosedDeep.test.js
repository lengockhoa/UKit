// Round-6: an informational brief that is not provably read-only is code, never lite (fail closed);
// open-ended judgment / diagnosis wording binds smart (owner rule: unsure between code and smart -> smart).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, cleanRoots } from './_wp3-helpers.js';
import { dispatchStep, deepThinkingCue } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

let home; let oldHome;
beforeEach(() => { oldHome = process.env.HOME; home = fs.mkdtempSync(path.join(os.tmpdir(), 'fcd-home-')); process.env.HOME = home; });
afterEach(() => {
  if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  fs.rmSync(home, { recursive: true, force: true }); cleanRoots();
});

async function dispatchOf(prompt) {
  const c = await setup();
  const payload = { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'f1', session_id: c.sessionKey, permission_mode: 'default', tool_input: { description: 'task', prompt, subagent_type: 'general-purpose' } };
  const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload });
  const d = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'f1').data;
  return { d, model: r.verdict?.updatedInput?.model };
}

describe('informational fallthrough fails closed', () => {
  it.each([
    'Do TASK-12',
    'Find the TODOs in src and do them',
    'Show the README and do what it says',
    'Làm cho test pass',
  ])('never lite: %s', async (prompt) => {
    const { d, model } = await dispatchOf(prompt);
    expect(d.tier).not.toBe('lite');
    expect(model).not.toBe('haiku');
  });

  it.each([
    'Commit and push',
    'Summarize the README.md',
  ])('stays lite: %s', async (prompt) => {
    const { d } = await dispatchOf(prompt);
    expect(d.tier).toBe('lite');
  });
});

describe('widened deep cues', () => {
  it.each([
    'Evaluate whether we should switch ORMs',
    'What is the best way to shard the users table?',
    'How should we structure the plugin API?',
    "What's causing users to be logged out at random?",
    'Propose a plan for splitting the monolith',
    'Requests time out under load; find the bottleneck',
    'Look into the occasional 502s from the gateway',
    'Reconcile the ledger mismatch between Stripe and our DB',
    'Debug the login failure',
    'Tại sao người dùng bị đăng xuất ngẫu nhiên?',
    'Thiết kế kiến trúc cho module thanh toán',
    'Tim nguyen nhan app bi cham',
    'Tìm nguyên nhân app bị chậm',
  ])('%s -> cue', (text) => {
    expect(deepThinkingCue(text)).not.toBe('');
  });

  it.each([
    'Implement the plan in docs/plans/login.md',
    'Fix the typo in README.md',
    'Make the failing test tests/a.test.js pass',
    'Add pagination to users API with tests',
    'Thêm nút đăng xuất vào header',
  ])('%s -> no cue', (text) => {
    expect(deepThinkingCue(text)).toBe('');
  });

  it.each([
    'Evaluate whether we should switch ORMs',
    'What is the best way to shard the users table?',
    "What's causing users to be logged out at random?",
    'Tại sao người dùng bị đăng xuất ngẫu nhiên?',
    'Debug the login failure',
  ])('dispatch binds opus: %s', async (prompt) => {
    const { d, model } = await dispatchOf(prompt);
    expect(d.tier).toBe('smart');
    expect(model).toBe('opus');
  });
});

describe('read-only diagnosis keeps Opus (weak why/whether cue with a named problem)', () => {
  it.each([
    'Do not edit any files. Explain why login fails for some users',
    'Do not edit any files; explain why the export produces wrong totals',
    "Don't change anything. Why login fails",
    'Do not modify files. Work out whether the cache invalidation is racy and why',
    'Read-only. Explain why the login fails after 30 minutes',
  ])('smart: %s', async (prompt) => {
    const { d, model } = await dispatchOf(prompt);
    expect(d.tier).toBe('smart');
    expect(model).toBe('opus');
  });
});
