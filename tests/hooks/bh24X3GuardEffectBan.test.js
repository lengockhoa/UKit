import { describe, expect, it } from 'vitest';
import { commandEffects } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';

// What "do not publish / do not tag" is held against. A failure lists every command that was read wrongly.
const wrong = (commands, want) => commands.filter((c) => commandEffects(c).join() !== want).map((c) => `${c} -> ${commandEffects(c).join()}`);

describe('commandEffects: publishers other than npm, and git tag as a listing', () => {
  it('sees a publish by bun, cargo and the like', () => {
    expect(wrong(['bun publish', 'cd a && bun publish --access public', 'bun --cwd a publish', 'CI=1 bun publish', 'sudo -E bun publish', 'bun.exe publish',
      'bash -c "bun publish"', 'if bun publish; then echo ok; fi', 'cargo publish', 'cargo publish -p x', 'cargo +stable publish', 'npx lerna publish',
      'poetry publish --build', 'uv publish'], 'publish')).toEqual([]);
    expect(wrong(['bun pm version patch'], 'commit,tag')).toEqual([]);
  });
  it('sees a publish of every yarn workspace', () => {
    expect(wrong(['yarn workspaces foreach -A npm publish', 'yarn workspaces foreach npm publish', 'yarn workspaces foreach -A --include x npm publish --access public'], 'publish')).toEqual([]);
  });
  it('a rehearsal, a build or the bare words are no publish', () => {
    expect(wrong(['bun publish --dry-run', 'cargo publish -n', 'cargo publish --dry-run', 'bun run publish', 'bun run build', 'bun add publish', 'bun pm ls',
      'bun pm version patch --no-git-tag-version', 'cargo build', 'cargo test publish', 'mkdir bun publish', 'yarn workspaces foreach -A run build',
      'yarn workspaces foreach -An npm publish', 'yarn workspaces list'], '')).toEqual([]);
  });
  it('a help page, a file list or --dry-run=true changes nothing', () => {
    expect(wrong(['cargo publish --list', 'cargo publish -h', 'cargo publish -p x -h', 'bun publish -h', 'npm publish -h', 'git commit -h', 'git tag -h',
      'npm publish --dry-run=true', 'npm publish --access public --dry-run=true'], '')).toEqual([]);
  });
  it('the same words as a value, or taken back, stop nothing', () => {
    expect(wrong(['git commit -m -h', 'git commit -m --dry-run=true'], 'commit')).toEqual([]);
    expect(wrong(['bun publish --tag -h', 'npm publish --dry-run=true --no-dry-run', 'npm publish --dry-run=false', 'npm publish -- --dry-run=true',
      'npm publish --tag --dry-run=true', 'yarn publish --dry-run=true', ['~', '.cargo/bin/uv publish -n'].join('/'), 'git commit -h; npm publish'], 'publish')).toEqual([]);
  });
  it('a tool behind such a word is still read', () => {
    expect(wrong(['docker exec bun git push'], 'push')).toEqual([]);
    expect(wrong(['docker run cargo npm publish'], 'publish')).toEqual([]);
  });
  it('listing tags writes none', () => {
    expect(wrong(['git tag', 'git tag --merged main', 'git tag --merged=main', 'git tag --no-merged', 'git tag --no-contains HEAD', 'git tag --column',
      'git tag --format="%(refname)"', 'git tag -il "V*"', 'git tag 2>/dev/null', 'git tag --column > tags.txt', 'git tag --contains HEAD', 'git tag -n5'], '')).toEqual([]);
  });
  it('writing or deleting a tag is still seen, whatever its message says', () => {
    expect(wrong(['git tag v1', 'git tag v1 2>/dev/null', 'git tag -a v1 -m "x"', 'git tag -s v1', 'git tag -f v1', 'git tag -d v1', 'git tag $V', 'git tag "$(cat V)"',
      'git tag --format=x v1', 'git tag -a v1 -m --merged', 'git tag -am --list v1', 'git tag -ml v1'], 'tag')).toEqual([]);
  });
});
