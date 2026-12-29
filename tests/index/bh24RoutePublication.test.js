// @test-size small
// A publish the owner puts off or keeps is a ban; a publish that waits for the work stays an order.
import { describe, expect, it } from 'vitest';
import { analyzeTaskIntent, ordersPublication, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('a publish put off or kept by the owner', () => {
  it.each([
    'publish only after I say so',
    'publish it after I approve',
    'publish later',
    'publish sau khi anh duyệt',
    'publish thì thôi',
    'publish sau, giờ chưa',
    "release it, but I'll do the npm publish myself",
    'release 5.3.0, but leave the publish to me',
    'release it, để anh tự publish',
    'publish it. Wait, not yet.',
  ])('bans the publish: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
    // "release it" may stay an order next to the ban; a lone publish order must not.
    if (!prompt.startsWith('release')) expect(ordersPublication(prompt)).toBe(false);
  });

  it.each(['publish it after the tests pass', 'publish bản mới lên npm sau khi test xanh'])('keeps the order: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(true);
  });
});

describe('the Vietnamese "then publish"', () => {
  const gated = (p) => ordersPublication(p) && !publicationScope(p).prohibited;
  it.each(['sửa lỗi crash rồi publish bản mới', 'sửa lỗi crash xong publish bản mới', 'chạy test rồi publish lên npm', 'test xong thì release luôn',
  'sau khi test xanh thì publish bản mới lên npm', 'xong thì publish npm nhé', 'commit, push rồi publish npm', 'bump version và publish npm', 'merge rồi release bản 5.3.0', 'nhớ publish npm nha'])('orders the publish: %s', (prompt) => { expect(gated(prompt)).toBe(true); });
  it.each(['anh publish rồi', 'sửa lỗi crash và publish bản mới', 'đã sửa xong và publish bản mới rồi', 'sửa xong rồi publish được chưa?', 'khi anh ok thì publish', 'sau khi anh duyệt thì publish', 'đừng commit rồi publish',
  'không sửa config rồi publish npm', 'hôm qua chạy test rồi publish npm', 'làm xong rồi publish thì sao?', 'Bản 1.0.1 đã phát hành xong: commit, tag, push và publish.'])('orders nothing: %s', (prompt) => { expect(gated(prompt)).toBe(false); });
});

// @test-serial
describe('long pasted prompts', () => {
  it.each([
    ['blanks', `publish${' '.repeat(100000)}x`],
    ['version numbers', `publish v${'1.'.repeat(50000)}`],
    ['dots', 'a.'.repeat(60000)],
    ['slashes', 'a/'.repeat(60000)],
  ])('are classified without backtracking: %s', (_name, prompt) => {
    const started = Date.now();
    analyzeTaskIntent({ promptText: prompt });
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('still finds a source target written with a leading ./', () => {
    expect(analyzeTaskIntent({ promptText: 'fix ./src/core/a.js' }).actions.some((a) => a.targetFile === 'src/core/a.js')).toBe(true);
  });
});
