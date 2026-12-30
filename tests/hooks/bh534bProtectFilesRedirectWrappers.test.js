// @test-size small
// The file guard reads every literal write target: `>&file` (both streams to a file) is a redirect, not a descriptor
// duplication, and a command behind `timeout`, `doas`, `setsid`, `stdbuf`, `ionice` or `caffeinate` is still the command.
import { describe, expect, it } from 'vitest';
import { evaluateFileGuard } from '../../template_project/.claude/hooks/protect-files.mjs';

const root = process.platform === 'win32' ? 'C:/proj' : '/tmp/bh534b-proj';
const verdict = (command) => evaluateFileGuard({ tool_name: 'Bash', cwd: root, tool_input: { command } }, { projectRoot: root });

describe('>& with a file name', () => {
  it.each([
    'echo x >& .env',
    'echo x >&.env',
    'make 2>&1 >& .env.local',
    'echo x >& id_rsa',
  ])('refuses %s', (command) => {
    expect(verdict(command)?.ruleId).toMatch(/^FG-CRED/);
  });

  it.each([
    'make build >& build.log',
    'echo x >&2',
    'echo x >& 2 ; echo y',
    'cmd 2>&-',
    'make 2>&1 | tee out.txt',
  ])('allows %s', (command) => {
    expect(verdict(command)).toBeNull();
  });
});

describe('wrappers that run another command', () => {
  it.each([
    'timeout 5 rm .env',
    'timeout -s KILL 5 rm .env',
    'timeout --preserve-status 5s rm .env',
    'doas -u bob rm .env',
    'setsid rm .env',
    'stdbuf -oL tee .env',
    'ionice -c 3 rm .env',
    'caffeinate -t 5 rm .env',
  ])('sees through %s', (command) => {
    expect(verdict(command)?.ruleId).toBe('FG-CRED-ENV');
  });

  it('still allows an ordinary wrapped command', () => {
    expect(verdict('timeout 5 npm test')).toBeNull();
    expect(verdict('setsid node server.js')).toBeNull();
  });
});
