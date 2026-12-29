// @test-size small
// Words that look like the owner keeping the publish step, but report what was seen or name a feature of the product,
// leave the order standing; a re-run order or a follow-up question keeps its playbook.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publicationScope, squeezeRuns } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const builtinDir = fileURLToPath(new URL('../../template_user/playbooks', import.meta.url));
let home;
beforeAll(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-holds-')); });
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

const held = (prompt) => !!publicationScope(prompt).prohibited;

describe('publish holds', () => {
  it.each([
    'publish to npm, when I tested it locally it worked',
    'publish 5.4.1 to npm, when I check npm view it still says 5.4.0',
    'publish it, after I reviewed it I have no comments',
    'publish it once I approve? I approve now, publish it now',
    'let me publish this page as a draft',
    'build a draft system and let me publish manually',
    'add a review step, then let me publish the new version of the page',
    'thêm nút lưu rồi để anh publish sau',
    'publish 5.4.2, when I reviewed the diff I found nothing',
    'publish 5.4.2 to npm, after I tested it I saw no errors',
    'publish it, when I say npm I mean the public registry',
    'add an update button to the page, then let me publish',
  ])('does not hold: %s', (prompt) => {
    expect(held(prompt)).toBe(false);
  });

  it.each([
    "publish it once I've tested it",
    'publish it after I approve the diff',
    'publish it after I approve and then tag it',
    'ok let me publish this',
    'let me publish 5.4.1 to npm',
    'để anh publish sau',
    'publish it when I confirm the tests passed',
    'publish only after I confirm it passed',
    'publish it after I check that nothing broke',
    'publish it after I review what I found',
    'publish it once the owner says it worked',
    'publish it after I sign off that it was tested',
    'fix the button, let me publish',
    'sửa trang login đi, để anh publish',
  ])('holds: %s', (prompt) => {
    expect(held(prompt)).toBe(true);
  });
});

describe('a question followed by more words', () => {
  it.each([
    ['how does the pipeline work? run all tasks at once?', 'investigation'],
    ['tại sao dừng? làm tiếp thì sao?', 'investigation'],
    ['why does this test fail? run the rest of the file and explain', 'investigation'],
    ['vì sao test này lỗi? chạy lại xem', 'bug-fix'],
  ])('%s -> %s', async (promptText, expected) => {
    const found = await resolvePlaybookId({ promptText, projectRoot: home, homeDir: home, builtinDir });
    expect(found.playbookId).toBe(expected);
  });
});

describe('squeezing repeated units', () => {
  it('keeps forty copies of a long run and leaves other text alone', () => {
    expect(squeezeRuns(`a${'-'.repeat(500)}b`)).toBe(`a${'-'.repeat(40)}b`);
    expect(squeezeRuns('ab '.repeat(100))).toBe('ab '.repeat(40));
    expect(squeezeRuns('a'.repeat(40))).toBe('a'.repeat(40));
    expect(squeezeRuns('stop '.repeat(100))).toBe('stop '.repeat(100));
  });
});
