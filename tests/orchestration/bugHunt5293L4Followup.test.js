// Bug hunt 5.2.93, lane 4: a question word or a stop word speaks for its own clause only.
import { afterAll, beforeAll, expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isRunAllRequest } from '../../template_project/.claude/ukit/runtime/handoff-intent.mjs';
import { detectUserInterruption } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

let dir;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l4f-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const kindOf = async (text) => {
  const file = path.join(dir, 't.jsonl'); fs.writeFileSync(file, `${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`);
  return (await detectUserInterruption(file)).kind;
};
const forms = (list) => list.flatMap((t) => [t, t.normalize('NFD')]);

test('an order to run everything next to a question is an order', () => {
  for (const t of forms(['why did it stop? run all remaining tasks', 'what are you waiting for, run all tasks',
    'vì sao dừng? chạy hết các task còn lại đi'])) expect(isRunAllRequest(t), t).toBe(true);
});
test('a question or a listing is not', () => {
  for (const t of forms(['why did all tasks fail?', 'how to run all tasks?', 'tại sao chạy hết các task lại lỗi?', 'liệt kê tất cả task', 'hiển thị tất cả task'])) expect(isRunAllRequest(t), t).toBe(false);
});
test('a very long question is judged quickly', () => {
  const started = Date.now();
  expect(isRunAllRequest('why run all tasks '.repeat(6000))).toBe(false);
  expect(isRunAllRequest('why run all tasks? '.repeat(6000))).toBe(false);
  expect(Date.now() - started).toBeLessThan(2000);
});
test('work that opens with a stop word is not an interruption', async () => {
  for (const t of forms(['dừng rồi sửa lỗi này', 'cancel button is broken', 'huy hiệu bị lỗi', 'ngừng dùng thư viện x và chuyển sang y'])) expect(await kindOf(t), t).toBeNull();
});
test('a stop word standing alone is a stop, whatever is said after it', async () => {
  for (const t of forms(['stop, run tests are too slow', 'stop, use less tokens', 'stop, change of plan, wait for me', 'stop. finish for today', 'stop now, update me on status', 'dừng, làm vậy sai rồi',
    'dừng, đổi ý rồi', 'dừng tay, làm vậy sai rồi', 'dừng một chút, đổi ý rồi', 'dừng lại giúp tôi, đổi ý rồi', 'dừng ngay lại cho tôi, thay đổi kế hoạch',
    'stop\nrun tests are too slow', 'stop right now, run tests are too slow', 'stop for a moment, update me on status', 'stop working, use less tokens', 'hold on a sec, change of plan', 'hold on one second, update me on status',
    'dừng, thay đổi kế hoạch, chờ tôi', 'dừng đi, chạy lâu quá', 'dừng lại, thay vì sửa thì giải thích cho tôi', 'dừng, build lỗi rồi', 'tạm dừng: tạo nhiều file rác quá'])) expect(await kindOf(t), t).toBe('pause');
  for (const t of ['stop using moment, then fix the parser', 'stop the server and run the tests', 'dừng dùng moment, chuyển sang dayjs']) expect(await kindOf(t), t).toBeNull();
});
test('every way to say stop still is', async () => {
  for (const t of forms(['stop', 'hold on', 'stop for now', 'tạm ngưng', 'dừng lại', 'dừng, để tôi xem đã', 'tạm dừng để tôi kiểm tra', 'tam dung',
    'stop, make sure nothing is running', 'stop and make sure you do not publish', 'dừng lại và làm ơn đừng chạy tiếp', 'dừng, chạy sai rồi', 'stop, build is red'])) expect(await kindOf(t), t).toBe('pause');
  for (const t of forms(['cancel that', 'huỷ bỏ', 'hủy đi', 'huy'])) expect(await kindOf(t), t).toBe('cancel');
});
