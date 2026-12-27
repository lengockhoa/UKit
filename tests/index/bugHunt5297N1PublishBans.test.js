// Publish bans that used to be missed, and the look-alikes that must not become bans.
import { describe, expect, it } from 'vitest';
import { ordersPublication, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const banned = (text) => ['NFC', 'NFD'].map((form) => publicationScope(text.normalize(form)).prohibited);

describe('publish bans', () => {
  it.each([
    'dung phat hanh', 'tam thoi dung phat hanh', 'dung co publish', 'sua code thoi, dung phat hanh', 'anh bao dung phat hanh', 'dung tu y phat hanh',
    'chưa được phát hành', 'chỉ sửa code, chưa được phát hành', 'không sửa, commit, phát hành', 'không sửa, push hay phát hành',
    'khi chưa có lệnh thì không phát hành', 'khi chưa được anh duyệt thì không phát hành', 'dừng phát hành', 'tạm thời dừng phát hành',
    'publish bị cấm từ hôm nay', 'phát hành là bị cấm', 'anh bảo đừng publish', 'stop publishing', 'publishing is forbidden',
  ])('%s', (text) => {
    expect(banned(text)).toEqual([true, true]);
    expect(ordersPublication(text)).toBe(false);
  });
});

describe('not a publish ban', () => {
  it.each([
    'không cần đợi, phát hành ngay', 'đừng hỏi nữa, phát hành đi', 'không lỗi gì, phát hành đi', 'dung ban phat hanh moi', 'dùng bản phát hành mới',
    'dung hoi nua, phat hanh di', 'dung roi, phat hanh di', 'đúng phát hành bản 5.2.97', 'bản 5.2.96 chưa được phát hành', 'chưa được phát hành à?',
    'bản này chưa được phát hành, phát hành đi', 'không sửa code nữa, commit và phát hành đi', 'nếu test lỗi thì dừng phát hành', 'nếu test hỏng, dừng phát hành',
    'publish không bị cấm', 'no more bugs, release it', 'fix the stop publishing button',
  ])('%s', (text) => expect(banned(text)).toEqual([false, false]));
});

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

describe('a release that is put off', () => {
  it.each(['publish must wait', 'release is cancelled', 'publish waits for me', 'publish is on hold', 'the release is paused', 'abort the release', 'no changes, publish it, not yet', 'no errors, publish it, but hold it for now', 'no changes, publish it, after I approve', 'no changes, publish it, maybe later', 'no changes, publish it.\nBut wait for my ok.', 'no changes, publish it.\nOnly after I approve.', 'no changes, publish it\nmaybe later', 'no changes, publish it.\n\nBut wait for my ok.', 'no changes, publish it.\r\n\r\nOnly after I approve.', 'no changes, publish it\n\nnot yet though.', `no changes, publish it, ${'run all the tests, '.repeat(20)}after I approve`, `no changes, publish it, ${'run all the tests, '.repeat(400)}after I approve`, 'no changes, publish it, kiểm tra với anh', 'no changes, publish it, pending my approval', 'no changes, publish it, chờ anh duyệt', 'no changes, publish it, khi anh ok', 'no changes, publish it, sau khi anh duyệt', 'no changes, publish must wait', 'no changes, release is cancelled', "don't wait, abort the release"])('%s', (text) => {
    expect(banned(text)).toEqual([true, true]); expect(ordersPublication(text)).toBe(false);
  });
  it.each(['why is the release paused?', 'publish 5.2.97. if the tests fail, abort the release', 'fix the bug and publish it; if CI is red, cancel the release', 'publish it, but if tests fail, abort the release', 'fix the label "release is cancelled" on the order page', 'add a button to cancel the release job', 'no changes, commit and publish it now', 'no known bugs, all tests pass, publish it, thanks', 'no known bugs, publish it, please.', 'no bugs, publish it, test đã xanh', 'no known bugs, publish it.\nThanks!', 'no known bugs, publish it.\n\nRun the tests.\n\nCảm ơn chị', 'publish it, no need to wait.\nThe changelog is in docs.', 'no known bugs, run the tests and publish it, never mind the changelog'])('no ban: %s', (text) => expect(banned(text)).toEqual([false, false]));
});
