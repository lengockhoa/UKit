// A bare stop followed by a new, concrete order hands out work; followed by a complaint, a wait or a question it is a pause.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detectUserInterruption } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

let dir;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-n1-stop-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
async function check(text, want) {
  const file = path.join(dir, 't.jsonl');
  for (const content of [text, text.normalize('NFD')]) {
    fs.writeFileSync(file, `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
    expect((await detectUserInterruption(file)).kind, content).toBe(want);
  }
}

describe('a bare stop and what follows it', () => {
  it.each([
    'dừng lại, sửa sai trong file a.js', 'stop that, fix failed tests in a.js', 'stop, fix src/app.ts', 'stop. Then fix the parser', 'stop. Then fix the parser, then stop',
    'stop that, fix the parser instead', 'dừng lại, rồi sửa lỗi này', 'tạm dừng, chuyển sang sửa file b.py',
  ])('new order: %s', (text) => check(text, null));

  it.each([
    'hold on a sec, change of plan', 'dừng, sửa sai file a.js rồi', 'stop, fix in a.js is wrong', 'dừng lại, sửa a.js làm gì', 'stop, do not fix a.js',
    'stop. make no changes to src/a.js', 'stop. write no more code first', 'stop, please make no further edits', 'stop. run no commands, leave src/a.js', 'stop, never change a.js',
    'stop, fix a.js later', 'stop, fix a.js when I say so', 'stop, update a.js failed', 'dừng lại, để tôi sửa a.js', 'stop, wait for me, then fix a.js',
    'dừng lại, thay vì sửa thì giải thích cho tôi', 'stop, use less tokens',
    'Dừng lại, sửa a.js sẽ làm mất dữ liệu.', 'stop, change a.js would lose data', 'Stop. Then fix the parser. Actually, stop.', 'dừng lại, rồi sửa lỗi này. À thôi, dừng đi',
  ])('still a pause: %s', (text) => check(text, 'pause'));
});
