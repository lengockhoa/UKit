import { describe, it, expect } from 'vitest';
import os from 'node:os';
import { evaluateFileGuard } from '../../template_project/.claude/hooks/protect-files.mjs';

const judge = async (command) => evaluateFileGuard({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }, { projectRoot: os.tmpdir() });

describe('protect-files: in-place editors under another name', () => {
  it.each([
    "xargs perl -pi -e 's/a/b/' .git/config",
    "ls | xargs -n 1 perl -pi -e s/a/b/ .git/config",
    "gsed -i 's/a/b/' .git/config",
    "perl5.34 -pi -e 's/a/b/' .git/config",
    "xargs -0 -I {} sed -i s/a/b/ .git/config",
    "ruby3.2 -pi -e 'x' .git/config",
  ])('blocks %s', async (command) => {
    expect((await judge(command))?.ruleId).toBe('FG-GIT-INTERNAL');
  });

  it.each([
    "xargs grep perl -i .git/config",
    "gsed -n 1p .git/config",
    "perl5.34 -ne print .git/config",
    "find . -name '*.js' | xargs sed -i 's/a/b/'",
    "gsed -i 's/a/b/' src/a.js",
    "xargs cat .git/config",
  ])('allows %s', async (command) => {
    expect(await judge(command)).toBeFalsy();
  });
});
