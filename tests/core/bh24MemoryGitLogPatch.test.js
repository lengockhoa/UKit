import { describe, expect, it } from 'vitest';
import { isVerbatimOutputCommand } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

describe('git log forms that print patches', () => {
  it.each([
    'git log -L 1,20:src/a.js',
    'git log -L:total:src/a.js',
    'git log -u -3',
    'git log -U5',
    'git log --unified=1',
    'git log --patch-with-stat',
    'git -C repo log --cc',
  ])('passes %s through', (command) => {
    expect(isVerbatimOutputCommand(command)).toBe(true);
  });

  it.each(['git log --oneline -50', 'git -c core.pager=cat log --stat', 'git log --until=yesterday'])(
    'still summarises %s',
    (command) => {
      expect(isVerbatimOutputCommand(command)).toBe(false);
    },
  );
});
