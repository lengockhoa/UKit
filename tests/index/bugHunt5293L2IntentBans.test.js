import { describe, expect, it } from 'vitest';
import {
  ordersPublication, publicationScope,
} from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('5.2.93 lane 2: publication intent, bans', () => {
  it.each(['không publish được không?', 'release the fix without publishing to npm', 'publish without approval is not allowed'])('keeps a real ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
  });
  it.each(['không sửa config rồi phát hành 3.5 nhé', 'không sửa lại tag hoặc package 3.4.66 đã phát hành'])('a ban on something else is not a release ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(false);
  });
  // The negation belongs to waiting, asking or an error, not to the release that follows it.
  it.each(['không cần đợi, phát hành ngay', 'đừng hỏi nữa, phát hành đi', 'không lỗi gì, phát hành đi', 'không cần đợi, hãy phát hành lên npm',
    'test không fail nữa và phát hành npm', 'sửa lỗi không đăng nhập được và phát hành lên npm', 'fix xong không cần báo lại, phát hành lên npm',
    'không cần chờ phát hành, sửa tiếp đi', 'phát hành đi, không cần hỏi', 'không cần review nữa, commit rồi phát hành', 'đừng sửa file a.js, phát hành bản này',
    'phát hành bản sửa lỗi không tải được file', 'phát hành bản sửa lỗi không đăng nhập được', 'phát hành bản vá nút không bấm được', 'commit, push và phát hành bản sửa lỗi không lưu được',
    'không còn bug nào nên phát hành luôn', 'chưa phát hành thì phát hành đi', 'phát hành đi chứ không để lâu', 'phát hành bản sửa lỗi login không được', 'không thấy lỗi nên phát hành', 'không build, phát hành ngay'])('a negation of something else is not a release ban: %s', (prompt) => {
    for (const form of ['NFC', 'NFD']) expect(publicationScope(prompt.normalize(form)).prohibited).toBe(false);
  });
  it.each(['đừng phát hành', 'không được phát hành', 'chưa phát hành vội', 'chưa cho phát hành', 'không cho phép phát hành', 'đừng commit, push hay phát hành',
    'không commit, push và phát hành', 'không được tự ý commit, push và phát hành', 'không cần phát hành', 'phát hành thì không nhé', 'phát hành là không được', 'phát hành hôm nay không được đâu nhé', 'việc phát hành lúc này là không được',
    'chưa phát hành thì tuyệt đối đừng phát hành', 'tôi không nghĩ chúng ta nên phát hành', 'phát hành thì chưa được phép',
    'sửa lỗi nhưng đừng phát hành', 'đừng để agent phát hành', 'không tạo tag, phát hành', 'không được đổi version và phát hành', 'không build, đóng gói và phát hành', 'đừng update changelog và phát hành', 'bản này không nên phát hành', 'Không được:\n- commit\n- phát hành', 'tuyệt đối không xuất bản'])('keeps the Vietnamese ban: %s', (prompt) => {
    for (const form of ['NFC', 'NFD']) expect(publicationScope(prompt.normalize(form)).prohibited).toBe(true);
    expect(ordersPublication(prompt)).toBe(false);
  });
  // Unaccented "dung publish" after a dropped idiom or before a question stays a ban.
  it.each(['khong sao, dung publish', 'khong can hoi lai, nhung dung publish', 'ban dung publish duoc khong'])('keeps the unaccented ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
    expect(ordersPublication(prompt)).toBe(false);
  });
  it.each(['publish là cấm', 'npm publish bị cấm', 'publish dang bi cam', 'npm publish is banned', 'release is disallowed', 'publish tuyệt đối bị cấm'.normalize('NFD')])('reads a ban written after its subject: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
    expect(ordersPublication(prompt)).toBe(false);
  });
  it.each(['release the fix for banned users', 'publish bản sửa cho user bị cấm'])('a banned user is not a publication ban: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(true);
  });
  it.each(['publish the events to npm', 'release the messages to npm', 'release the topic to the registry'])('a package named like a runtime object is still published: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(true);
  });
  it.each(['publish failed, retry it', 'npm publish failed, try again', 'npm publish is failing, please fix it and release',
    'release failed yesterday so release it today'])('a failure report that asks for another try is an order: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(true);
  });
});
