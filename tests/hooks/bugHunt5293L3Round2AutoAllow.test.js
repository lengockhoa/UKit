import { describe, expect, it } from 'vitest';
import { ruleForCommand } from '../../template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs';

describe('auto-allow: another spelling of a denied program is still denied', () => {
  it.each([
    'powershell.exe -Command x', 'cmd.exe /c x', '/c/Windows/System32/cmd.exe /c x', 'python.exe a.py',
    'python3.12 -c x', 'BASH -c x', 'mkfs.ext4 disk.img',
  ])('mints no rule for %j', (command) => {
    expect(ruleForCommand(command)).toBe('');
  });

  it.each(['node-gyp', 'python-config', 'pytest', 'rg.exe', 'tsc.cmd'])('still mints for %j', (bin) => {
    expect(ruleForCommand(`${bin} --help`)).toBe(`Bash(${bin}:*)`);
  });
});
