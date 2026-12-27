import { describe, expect, test } from 'vitest';
import { commandEffects } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';

// Commands are only read as text here; none of them is run.
const effectsOf = (command) => [...commandEffects(command)].sort();

describe('effect ban reads Windows spellings of the publishing tools', () => {
  test.each([
    ['git.exe push origin main', ['push']],
    ['/c/Program\\ Files/Git/bin/git.exe push', ['push']],
    ['"C:\\Windows\\my git\\cmd\\git.exe" push', ['push']],
    ['npm.cmd publish', ['publish']],
    ['gh.exe release create v1', ['publish', 'tag']],
    ['sh.exe -c "git push"', ['push']],
    ['yarn.cmd version --patch', ['commit', 'tag']],
  ])('blocks %j', (command, expected) => {
    expect(effectsOf(command)).toEqual(expected);
  });

  test.each(['git.exe status', 'npm.cmd publish --dry-run', 'echo "C:\\Windows\\git\\git.exe push"', 'git.example push'])(
    'leaves %j alone',
    (command) => {
      expect(effectsOf(command)).toEqual([]);
    },
  );
});
