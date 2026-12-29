import { describe, it, expect } from 'vitest';
import { evaluateFileGuard } from '../../template_project/.claude/hooks/protect-files.mjs';

// commands are only text handed to the classifier; nothing is executed
const rule = (command) => evaluateFileGuard(
  { tool_name: 'Bash', tool_input: { command }, cwd: '/tmp/p' },
  { projectRoot: '/tmp/p' },
)?.ruleId ?? null;

describe('file guard: perl and ruby switches near Git internals', () => {
  it.each([
    "perl -MFile::Find -e 'find(sub { print }, q(.))' .git",
    "perl -Mstrict -ne 'print' .git/config",
    "perl -Ilib -ne 'print' .git/config",
    "ruby -rdigest -ne 'print' .git/config",
  ])('reads with %s', (command) => {
    expect(rule(command)).toBe(null);
  });

  it.each([
    "perl -pi -e 's/a/b/' .git/config",
    'perl -0pi -e 1 .git/config',
    'perl -0777 -i -pe 1 .git/config',
    'perl -Mstrict -pi -e 1 .git/config',
    'perl -lni -e 1 .git/config',
    'perl -dpi -e 1 .git/config',
    'perl -Vpi -e 1 .git/config',
    'ruby -Kupi -e 1 .git/config',
    'perl -CSDpi -e 1 .git/config',
    'perl -0x1FFpi -e 1 .git/config',
    'ruby -i -pe 1 .git/config',
    'ruby -W0i -pe 1 .git/config',
  ])('still refuses the write %s', (command) => {
    expect(rule(command)).toBe('FG-GIT-INTERNAL');
  });
});
