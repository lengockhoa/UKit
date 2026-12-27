// Publish bans that used to be missed, and the look-alikes that must not become bans.
import { describe, expect, it } from 'vitest';
import { ordersPublication, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const banned = (text) => ['NFC', 'NFD'].map((form) => publicationScope(text.normalize(form)).prohibited);

describe('an order not to wait', () => {
  it.each([
    'không cần chờ anh duyệt, publish đi', 'không cần đợi, phát hành lên npm ngay', 'publish đi, không cần chờ anh',
    "don't wait for me, publish it", 'no need to wait, publish now', 'do not wait for CI, release it',
  ])('%s', (text) => {
    expect(banned(text)).toEqual([false, false]);
    expect(ordersPublication(text)).toBe(true);
  });
  it.each(['không cần chờ test, đừng publish', 'không cần đợi nữa, đừng phát hành', "don't wait, do not publish", 'không cần cho agent publish', 'không cần phát hành'])('%s', (text) => {
    expect(banned(text)).toEqual([true, true]);
  });
});

describe('an order, a question or a condition near a ban', () => {
  it.each([
    'Đừng sửa code, hãy phát hành bản hiện tại.', 'Không sửa, hãy phát hành nhé', 'khong sua, hay phat hanh nhe',
    'Nếu QA chưa duyệt thì không phát hành.', 'Nếu khách hàng chưa xác nhận thì không phát hành',
    'Explain why publishing is prohibited.', 'Check whether publishing is forbidden.', 'the docs say publishing is not allowed on Fridays',
  ])('%s', (text) => expect(banned(text)).toEqual([false, false]));
  it.each(['Không được sửa hay phát hành', 'khong sua hay phat hanh', 'Khi chưa có lệnh của tôi thì không phát hành'])('%s', (text) => expect(banned(text)).toEqual([true, true]));
});

describe('an opening "no" or "do not wait" with a ban behind it', () => {
  it.each(["don't wait, publish nothing", 'no changes, publish nothing', "no issues, we won't publish", "no more bugs, hold the release", 'không cần chờ, không phát hành'])('%s', (text) => {
    expect(banned(text)[0] && !ordersPublication(text)).toBe(true);
  });
  it.each(['no known bugs, publish it', "don't wait, publish it now, no questions", 'dừng phát hành, sửa lỗi trước đã rồi phát hành đi'])('no ban: %s', (text) => expect(banned(text)).toEqual([false, false]));
  it('publishing after a fix stays banned when it is only put off', () => expect(banned('dừng phát hành, sửa lỗi trước rồi hẵng phát hành')[0]).toBe(true));
});

describe('repeated conditions and holds', () => {
  it('are read at once', () => {
    const started = performance.now();
    publicationScope(`${'if x, '.repeat(900)}${'hold the release, '.repeat(900)}`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
