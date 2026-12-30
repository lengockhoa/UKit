// Todo / task titles mirrored from TodoWrite and TaskCreate are persisted in the mission event log and
// graph snapshot. They are redacted like the prompt text the requirement came from.
import { afterEach, expect, test } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { loadGraph, mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { todoMirrorStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { cleanRoots, mkRoot } from './_wp3-helpers.js';

afterEach(cleanRoots);

const FAKE_PW = 'NotARealPw7x';
const SECRET_TEXT = `connect via postgres://deploy:${FAKE_PW}@db.internal/app with DEPLOY_TOKEN=fakeValue12345678`;

function filesUnder(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p)); else out.push(p);
  }
  return out;
}

async function setup() {
  const root = mkRoot();
  const { missionId } = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: 'fix the deploy script' });
  await mutateGraph({ projectRoot: root, missionId }, (g) => { g.addRequirement({ text: 'fix the deploy script' }); });
  return { root, missionId };
}

test('TodoWrite and TaskCreate titles reach mission state redacted', async () => {
  const { root, missionId } = await setup();
  await todoMirrorStep({ projectRoot: root, payload: { session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'TodoWrite',
    tool_input: { todos: [{ content: `retry ${SECRET_TEXT}`, status: 'pending', activeForm: 'x' }] } } });
  await todoMirrorStep({ projectRoot: root, payload: { session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'TaskCreate',
    tool_input: { subject: `check ${SECRET_TEXT}` }, tool_response: { task: { id: '7' } } } });
  const titles = Object.values((await loadGraph({ projectRoot: root, missionId })).state.tasks).map((t) => t.title);
  expect(titles.some((t) => t.startsWith('retry connect via postgres://deploy:[REDACTED'))).toBe(true);
  expect(titles.some((t) => t.startsWith('check connect via postgres://deploy:[REDACTED'))).toBe(true);
  const missionDir = path.join(root, '.ukit', 'storage', 'mission');
  for (const f of filesUnder(missionDir)) {
    const text = fs.readFileSync(f, 'utf8');
    expect(text.includes(FAKE_PW), f).toBe(false);
    expect(text.includes('fakeValue12345678'), f).toBe(false);
  }
});

test('a repeated todo with the same secret text binds to the same task, not a duplicate', async () => {
  const { root, missionId } = await setup();
  const todo = (id) => todoMirrorStep({ projectRoot: root, payload: { session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'TodoWrite',
    tool_input: { todos: [{ id, content: `retry ${SECRET_TEXT}`, status: 'pending', activeForm: 'x' }] } } });
  await todo('a');
  await todo('b');
  const tasks = Object.values((await loadGraph({ projectRoot: root, missionId })).state.tasks).filter((t) => t.title.startsWith('retry '));
  expect(tasks).toHaveLength(1);
});
