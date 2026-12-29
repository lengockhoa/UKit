import { describe, it, expect } from 'vitest';
import { ruleForCommand } from '../../template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs';

describe('auto-allow: launchers and privilege wrappers', () => {
  it.each(['pkexec ls', 'runuser -u x ls', 'sg grp ls', 'flock /tmp/l ls', 'ionice -c3 ls', 'parallel echo ::: a',
    'taskset 1 ls', 'setpriv ls', 'chronic ls', 'unshare ls', 'systemd-run ls', 'busybox ls'])('mints no rule for %s', (command) => {
    expect(ruleForCommand(command)).toBe('');
  });
});
