import { describe, expect, it } from 'vitest';
import { commandEffects } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';

// What "do not commit / push / publish" is held against. A failure lists every command that was read wrongly.
const wrong = (commands, want) => commands.filter((c) => commandEffects(c).sort().join() !== want).map((c) => `${c} -> ${commandEffects(c).join()}`);

describe('commandEffects: other ways to commit, push and publish', () => {
  it('a file or a draft made public on a GitHub release is a publish', () => {
    expect(wrong(['gh release upload v1 a.tgz', 'gh -R o/r release upload v1 a.tgz --clobber', 'gh release edit v1 --draft=false', 'gh release edit v1 --notes x --draft=false'], 'publish')).toEqual([]);
    expect(wrong(['gh release edit v1 --notes x', 'gh release edit v1 --draft', 'gh release edit v1 --notes "--draft=false"', 'gh release view v1', 'gh release upload -h', 'gh release upload --help'], '')).toEqual([]);
  });
  it('git send-pack pushes', () => {
    expect(wrong(['git send-pack origin main', 'git send-pack --all origin'], 'push')).toEqual([]);
    expect(wrong(['git send-pack --dry-run origin main'], '')).toEqual([]);
  });
  it('merge, cherry-pick, revert and am commit by themselves', () => {
    expect(wrong(['git merge feature', 'git merge --no-ff feature -m "x"', 'git merge -m --no-commit feature', 'git merge --no-commit --commit feature', 'git merge --continue',
      'git cherry-pick -x abc123', 'git cherry-pick --continue', 'git revert HEAD', 'git am x.patch'], 'commit')).toEqual([]);
  });
  it('unless they stop before the commit, only move forward or give up', () => {
    expect(wrong(['git merge --no-commit feature', 'git merge --squash feature', 'git merge --ff-only origin/main', 'git merge --abort', 'git merge --quit', 'git merge -h', 'git merge-base a b',
      'git mergetool', 'git cherry-pick -n abc123', 'git cherry-pick --no-commit abc123', 'git cherry-pick --abort', 'git cherry -v main', 'git revert -n HEAD', 'git am --abort'], '')).toEqual([]);
  });
  it('twine and gem publish, also when another tool runs them', () => {
    expect(wrong(['twine upload dist/*', 'python -m twine upload dist/*', 'python3 -m twine upload --repository pypi dist/*', 'uvx twine upload dist/*', 'uv run twine upload dist/*',
      'gem push x-1.0.gem', 'bundle exec gem push x-1.0.gem'], 'publish')).toEqual([]);
    expect(wrong(['twine check dist/*', 'twine upload -h', 'pip install twine', 'gem install push', 'gem build x.gemspec', 'gem push -h', 'mkdir gem push'], '')).toEqual([]);
  });
  it('the lerna of the package', () => {
    expect(wrong(['yarn lerna publish', 'yarn run lerna publish', 'pnpm exec lerna publish from-package', 'npm exec -- lerna publish', 'yarn dlx lerna publish'], 'publish')).toEqual([]);
    expect(wrong(['yarn lerna version patch', 'npx lerna version patch'], 'commit,push,tag')).toEqual([]);
    expect(wrong(['npx lerna version --no-push'], 'commit,tag')).toEqual([]);
    expect(wrong(['yarn lerna run build', 'yarn add lerna publish', 'yarn lerna publish --help', 'npx lerna version --no-git-tag-version'], '')).toEqual([]);
  });
});
