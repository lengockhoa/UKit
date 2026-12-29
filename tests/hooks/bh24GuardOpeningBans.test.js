// @test-serial compares real wall times: the release suite runs it alone
import { describe, it, expect } from 'vitest';
import { publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('a publish ban opening a clause', () => {
  it.each([
    ['dừng publish', true],
    ['dừng publish nhé, test hỏng', true],
    ['dừng publish nhé\npublish đi', true],
    ['x. dừng publish nhé, ', true],
    ['dừng publish được không?', false],
    ['nếu test hỏng, dừng phát hành', false],
  ])('%j bans publishing: %s', (prompt, prohibited) => {
    expect(publicationScope(prompt).prohibited).toBe(prohibited);
  });

  it('is read quickly on a 200 KB line full of them', () => {
    const started = Date.now();
    expect(publicationScope('dừng publish nhé, '.repeat(11_000)).prohibited).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
  }, 30_000);
});
