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
