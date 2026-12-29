// A sentence about what the code must stop doing is work, not an order to stop the run: it must not release the Stop gate.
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
    'stop the timer in src/a.js when the modal closes', 'stop the timer when the modal closes', 'stop it from crashing',
    'dừng ở dòng 10 bị lỗi', 'dừng đọc file khi gặp EOF', 'STOP_WORDS is undefined', 'stop-loss logic is wrong',
  ])('work, not a stop: %s', async (text) => expect(await kindOf(text)).toBeNull());

  it.each([
    'stop the run', 'stop the release', 'stop all agents', 'dừng release lại', 'dừng việc đang làm lại', 'stop editing src/a.js',
    'stop because src/a.js is wrong', 'dừng lại vì src/a.js sai rồi', 'stop the task, src/a.js is wrong', 'stop - enough', 'stop. when I am back we talk',
  ])('still a stop: %s', async (text) => expect(await kindOf(text)).toBe('pause'));
});
