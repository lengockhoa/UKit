import { describe, expect, it } from 'vitest';
import {
  ordersPublication, publicationScope,
} from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('5.2.93 lane 2: publication intent, bans that must hold', () => {
  it.each(['đừng phát hành', 'không được phát hành', 'chưa phát hành vội', 'chưa cho phát hành', 'không cho phép phát hành', 'đừng commit, push hay phát hành',
    'không commit, push và phát hành', 'không được tự ý commit, push và phát hành', 'không cần phát hành', 'phát hành thì không nhé', 'phát hành là không được', 'phát hành hôm nay không được đâu nhé', 'việc phát hành lúc này là không được',
    'chưa phát hành thì tuyệt đối đừng phát hành', 'tôi không nghĩ chúng ta nên phát hành', 'phát hành thì chưa được phép',
    'sửa lỗi nhưng đừng phát hành', 'đừng để agent phát hành', 'không tạo tag, phát hành', 'không được đổi version và phát hành', 'không build, đóng gói và phát hành', 'đừng update changelog và phát hành', 'bản này không nên phát hành', 'Không được:\n- commit\n- phát hành', 'tuyệt đối không xuất bản'])('keeps the Vietnamese ban: %s', (prompt) => {
    for (const form of ['NFC', 'NFD']) expect(publicationScope(prompt.normalize(form)).prohibited).toBe(true);
    expect(ordersPublication(prompt)).toBe(false);
  });
  it.each(['không publish được không?', 'release the fix without publishing to npm', 'publish without approval is not allowed', 'phát hành bản sửa lỗi này không được nhé', 'phát hành bản đang lỗi build không được nhé'])('keeps a real ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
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
});
