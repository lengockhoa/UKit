import { describe, expect, it } from 'vitest';
import { commandEffects } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';

const wrong = (commands, want) => commands.filter((command) => commandEffects(command).sort().join() !== want);

describe('what a launcher runs is read for a do-not-push/publish order', () => {
  it('reads the command string of -c and --call', () => {
    expect(wrong([
      'npm exec --call="npm publish"', 'npm x --call="npm publish"', 'npx -c "npm publish"', 'npx --call="npm publish"', 'npm exec -p npm --call="npm publish"',
    ], 'publish')).toEqual([]);
    expect(wrong(["npm exec --call='git push'", 'npx --call "git push origin main"'], 'push')).toEqual([]);
  });

  it('skips the package named with -p or --package', () => {
    expect(wrong([
      'npx -p lerna lerna publish', 'npx --package lerna lerna publish', 'npm exec -p lerna -- lerna publish', 'npm exec --package lerna lerna publish',
      'yarn dlx -p lerna lerna publish', 'npx -y -p @lerna/cli lerna publish', 'npx -p lerna@8 lerna publish from-git',
    ], 'publish')).toEqual([]);
  });

  it('leaves tests, listings and rehearsals alone', () => {
    expect(wrong([
      'npm exec --call="npm test"', 'npm exec --call="npm publish --dry-run"', 'npx -p lerna lerna list', 'npx -p typescript tsc', 'npx -p lerna lerna publish --dry-run',
    ], '')).toEqual([]);
  });
});
