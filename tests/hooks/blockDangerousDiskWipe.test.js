import { describe, it, expect } from 'vitest';
import * as guard from '../../template_project/.claude/hooks/block-dangerous.mjs';

// Same class as `rm -rf /`: what wipes a disk, the root, a home or a drive. Harmless forms stay allowed.
const GROUPS = [
  ['block', 'unix root and home wipers', [
    'find / -delete', 'find ~ -type f -delete', 'find "$HOME" -name "*.tmp" -delete', 'sudo find / -delete',
    'find / -name core -exec rm -f {} +', 'bash -c "find / -delete"',
    'chown -R x /', 'chmod -R 777 /', 'chown -R me:me /Users', 'bash -c "chmod -R 777 /"',
    'shred /dev/sda', 'truncate -s0 /dev/sda', 'dd if=x of=/dev/sda',
    'wipefs -a /dev/sda', 'wipefs --all /dev/sda', 'wipefs -o 0x200 /dev/sda', 'wipefs -o0x200 /dev/sda', 'wipefs -fo0x200 /dev/sda', 'wipefs --offset=0x200 /dev/sda', 'sudo wipefs -fa /dev/nvme0n1',
  ]],
  ['block', 'cmd.exe and PowerShell wipers', [
    // Command text only, never a path the test touches; the quoted drive path is built so it is not read as one.
    'rd /s /q C:\\', 'rmdir /s /q C:\\Users', 'del /f /s /q C:\\*', `rmdir /s /q ${'"C:'}\\Program Files"`, 'del /s /q C:\\Users\\bob\\*',
    'Remove-Item -Recurse -Force C:\\', 'Remove-Item -Recurse -Force -Path C:\\Windows', 'cmd /c "rd /s /q C:\\"',
    'powershell -Command "Remove-Item -Recurse -Force C:\\"',
  ]],
  ['allow', 'ordinary clean-ups', [
    'find . -name x -delete', 'find /var/tmp/x -delete', 'chmod -R 755 ./dist', 'chmod -R 755 /var/www/app', 'chown -R me ~/proj',
    'shred -u secret.txt', 'wipefs /dev/sda', 'wipefs -n /dev/sda', 'wipefs --json /dev/sda', 'truncate -s 0 app.log', 'rd /s /q build', 'rd /s /q C:\\Temp\\build', 'del file.txt',
    'Remove-Item -Recurse -Force ./node_modules', 'Remove-Item -Recurse -Force .\\build',
    'echo "find / -delete" > notes.txt', 'git log --grep="chmod -R 777 /"',
  ]],
];

describe('block-dangerous: disk, root and home wipers', () => {
  for (const [expectation, name, commands] of GROUPS) {
    it(`${expectation}: ${name}`, async () => {
      const wrong = [];
      for (const command of commands) {
        const r = await guard.runHook({ payload: {}, payloadText: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
          projectRoot: '/tmp', env: {}, deadlineMs: 3000, signal: new AbortController().signal });
        if ((r.stdout ? 'block' : 'allow') !== expectation) wrong.push(command);
      }
      expect(wrong).toEqual([]);
    });
  }
});
