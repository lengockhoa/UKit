// Bug hunt 5.2.93, lane 4: worktree paths holding spaces are read as one shell word.
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { worktreeAddPath } from '../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';

const base = path.resolve('/base/repo');

describe('worktreeAddPath', () => {
  test.each([
    ['git worktree add "../my tree" -b x', '../my tree'],
    ["git worktree add -b x '../John Smith/wt' main", '../John Smith/wt'],
    ['git worktree add ../my\\ tree', '../my tree'],
    ['git worktree add --reason "keep me" --lock ../locked', '../locked'],
    ['git -C "../a repo" worktree add ../wt && ls', '../a repo/../wt'],
    ['git worktree add ../plain; echo done', '../plain'],
  ])('%s', (command, expected) => {
    expect(worktreeAddPath(command, base)).toBe(path.resolve(base, expected));
  });
});
