// @test-serial compares real wall times: the release suite runs it alone
import { describe, it, expect } from 'vitest';
import { ruleForCommand } from '../../template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs';

describe('auto-allow: launchers and privilege wrappers', () => {
  it.each(['pkexec ls', 'runuser -u x ls', 'flock /tmp/l ls', 'ionice -c3 ls', 'parallel echo ::: a',
    'taskset 1 ls', 'setpriv ls', 'chronic ls', 'unshare ls', 'systemd-run ls', 'busybox ls'])('mints no rule for %s', (command) => {
    expect(ruleForCommand(command)).toBe('');
  });
});

describe('auto-allow: a long run of newlines does not stall', () => {
  it('reads a command with many newlines in the middle quickly', () => {
    const command = `ls ${'\n'.repeat(200_000)} x`;
    const started = Date.now();
    expect(ruleForCommand(command)).toBe('Bash(ls:*)');
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
