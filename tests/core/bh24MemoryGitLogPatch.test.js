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
    'git log -pU1',
    'git log -up',
    'git log --remerge-diff',
    'git log --binary',
    'git log -s -p',
    'git stash list -p',
    'git reflog -p',
    'git whatchanged -p',
    'git format-patch --stdout -3',
    'git log "-p"',
    "git log '--patch' -3",
  ])('passes %s through', (command) => {
    expect(isVerbatimOutputCommand(command)).toBe(true);
  });

  it.each([
    'git log --oneline -50',
    'git -c core.pager=cat log --stat',
    'git log --until=yesterday',
    'git log -u --no-patch -200',
    'git log --cc --stat',
    'git log -L 1,40:package.json -s',
    'git log --grep -u -300',
    'git log --grep "fix -p" -300',
    'git log -- -c -L',
    'git stash list',
    'git format-patch -3',
    'git log -p --name-only',
    'git log --grep "-p" -300',
    'git log --name-status -p -3',
  ])(
    'still summarises %s',
    (command) => {
      expect(isVerbatimOutputCommand(command)).toBe(false);
    },
  );
});
