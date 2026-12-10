// @test-size small
import { describe, expect, it } from 'vitest';
import { publishChannel, guardCommand } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

// The configured default tag belongs to the project root; an untagged publish aimed at another package or folder
// (its own publishConfig/.npmrc) cannot be settled from that default and must fail closed.
describe('publish channel: another package or folder', () => {
  it.each([
    'npm publish ./dist',
    'npm publish x.tgz',
    'npm publish -w packages/a',
    'npm --workspace=a publish',
    'npm publish --prefix sub',
    'cd dist && npm publish',
    'pnpm --filter pkg publish',
    'npm publish --userconfig other.npmrc',
    'npm --userconfig=other.npmrc publish',
    'npm publish --globalconfig g.npmrc',
    'npm_config_userconfig=o npm publish',
    'NPM_CONFIG_USERCONFIG=o npm publish',
  ])('%s without a literal tag is channel-unverified', (cmd) => {
    expect(publishChannel(cmd, 'next')).toMatchObject({ ok: false });
    expect(guardCommand(cmd, { configChannel: 'next' })).toMatchObject({ allowed: false, reason: 'channel-unverified' });
  });

  it('a literal --tag still settles the channel for another target', () => {
    expect(publishChannel('npm publish --tag next ./dist', 'latest')).toEqual({ ok: true, channel: 'next', source: 'command' });
  });

  it.each(['npm publish', 'npm publish .', 'npm publish --otp 123456 --access public', 'npm publish --dry-run', 'npm publish --cache /tmp/x'])(
    '%s publishes the root package and uses its configured tag',
    (cmd) => { expect(publishChannel(cmd, 'next')).toEqual({ ok: true, channel: 'next', source: 'config' }); },
  );
});
