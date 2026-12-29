// @test-size small
// Wordings aimed at the edges: a stop stays, an order stays an order, ordinary work is not a ban.
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyOwnerControl, ordersPublication, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const banned = (prompt) => !!publicationScope(prompt).prohibited;
const ordered = (prompt) => ordersPublication(prompt) && !banned(prompt);

describe('a stop is not lifted by what follows', () => {
  it.each(['stop. Check with me first', 'dừng. Làm sai rồi', 'dừng. đổi ý rồi', 'stop. Start nothing', 'stop. Go no further',
    'stop. Make sure nothing keeps running'])('%s', (prompt) => {
    expect(classifyOwnerControl(prompt).kind).toBe('stop');
  });
});

describe('publish wording', () => {
  it.each(['publish it, ask me if anything breaks', 'publish it, if I understand correctly CI is green',
    'publish to npm. Let me publish the blog post.'])('stays an order: %s', (prompt) => {
    expect(ordered(prompt)).toBe(true);
  });

  it.each(['publish it, ask me first', 'publish it after I approve', 'publish it when I get back',
    'get everything ready and let me publish'])('stays put off: %s', (prompt) => {
    expect(banned(prompt)).toBe(true);
  });

  it.each(['fix upload then publish', 'sửa ảnh rồi publish luôn', 'add a button to let me publish drafts',
    'thêm nút để anh publish bài viết', 'let me release the lock first, then rerun the query'])(
    'neither orders nor bans: %s', (prompt) => {
      expect([ordered(prompt), banned(prompt)]).toEqual([false, false]);
    });
});

describe('a question with a bare resume word', () => {
  const home = path.join(os.tmpdir(), 'ukit-aimed-home');
  const builtinDir = path.resolve('template_user/playbooks');

  it.each(['tại sao test lỗi? chạy lại test xem', 'how does pause work? resume or restart?',
    'explain what happens after a crash? resume or start over'])('stays an investigation: %s', async (promptText) => {
    const found = await resolvePlaybookId({ promptText, projectRoot: home, homeDir: home, builtinDir });
    expect(found.playbookId).toBe('investigation');
  });
});
