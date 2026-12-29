// A name that only starts like a stop word is work; a sentence that opens with "stop" or "dừng" is the owner's stop, even
// when it names a file, a line or a moment.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detectUserInterruption } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

let dir;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-things-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
async function kindOf(text) {
  const file = path.join(dir, 't.jsonl');
  fs.writeFileSync(file, `${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`);
  return (await detectUserInterruption(file)).kind;
}

describe('transcript interrupt scan', () => {
  it.each([
    'STOP_WORDS is undefined', 'stop-loss logic is wrong',
  ])('work, not a stop: %s', async (text) => expect(await kindOf(text)).toBeNull());

  it.each([
    'stop the run', 'stop the release', 'stop all agents', 'dừng release lại', 'dừng việc đang làm lại', 'stop editing src/a.js',
    'stop because src/a.js is wrong', 'dừng lại vì src/a.js sai rồi', 'stop the task, src/a.js is wrong', 'stop - enough', 'stop. when I am back we talk',
    'dừng sửa src/a.js', 'stop refactoring src/a.js', 'stop when done', 'stop deleting src/a.js', 'stop rewriting src/a.js', 'stop using src/a.js',
    'stop all changes to src/a.js', 'stop committing to main.js', 'stop deploying from ci.yml', 'stop at line 40', 'dừng khi xong', 'dừng chạy test ở src/a.test.js',
  ])('still a stop: %s', async (text) => expect(await kindOf(text)).toBe('pause'));
});
