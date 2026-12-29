// @test-size small
// route-task never shows one session the command output of another.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { routeTask } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

async function recentOutput(rowSession, sessionId) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-output-'));
  roots.push(root);
  // Recent output is shown only with a skill installed to route to.
  await fs.cp(path.resolve('template_project/.claude/skills'), path.join(root, '.claude/skills'), { recursive: true });
  const history = path.join(root, '.ukit/storage/cache/output-history.json');
  await fs.mkdir(path.dirname(history), { recursive: true });
  await fs.writeFile(history, JSON.stringify({
    entries: [{ ...(rowSession ? { sessionId: rowSession } : {}), timestamp: Date.now(), command: 'node export.js', summary: 'row of OTHER-OUTPUT' }],
  }));
  const result = await routeTask({
    rootDir: root,
    promptText: 'fix the crash in the payment module, pay() returns the wrong total',
    ...(sessionId ? { sessionId } : {}),
  });
  return JSON.stringify(result).includes('OTHER-OUTPUT');
}

describe('recent output is per session', () => {
  it('drops a row another session owns', async () => {
    expect(await recentOutput('session-B', 'session-A')).toBe(false);
  });

  it.each([
    ['its own row', 'session-A', 'session-A'],
    ['a row without an owner', null, 'session-A'],
    ['any row when the caller has no id', 'session-B', null],
  ])('keeps %s', async (_name, rowSession, sessionId) => {
    expect(await recentOutput(rowSession, sessionId)).toBe(true);
  });
});

describe('rows from the real output writer', () => {
  it('are shown to the session that ran the command and to no other', async () => {
    const shown = async (sessionId) => {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-output-'));
      roots.push(root);
      await fs.cp(path.resolve('template_project/.claude/skills'), path.join(root, '.claude/skills'), { recursive: true });
      const stdout = Array.from({ length: 300 }, (_, i) => `row ${i} of the export`).join('\n');
      await compressHookPayload({ session_id: 'session-B', tool_input: { command: 'node export-OTHER.js' }, tool_response: { stdout, stderr: '' } }, { projectRoot: root });
      const result = await routeTask({ rootDir: root, sessionId, promptText: 'fix the crash in the payment module, pay() returns the wrong total' });
      return /export-OTHER|of the export/.test(JSON.stringify(result));
    };
    expect([await shown('session-A'), await shown('session-B')]).toEqual([false, true]);
  });
});
