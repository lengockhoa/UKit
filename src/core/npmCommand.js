import { spawnSync as defaultSpawnSync } from 'node:child_process';

// On Windows npm is `npm.cmd` (+ `npm.ps1`), not an executable. `spawnSync('npm', …)` therefore
// fails with ENOENT (CreateProcess does not apply PATHEXT to a bare name), and since the
// CVE-2024-27980 hardening (Node 18.20 / 20.12 / 21.7 / 22+, so Node 24 too) spawning a
// `.cmd`/`.bat` file directly fails with EINVAL. The supported route is cmd.exe: it resolves
// `npm` through PATH + PATHEXT (custom locations, directories with spaces) exactly like the
// user's shell. POSIX is untouched: `npm` is spawned directly, no shell.
//
// No shell string is ever built from free-form input: every npm argument must match a strict
// allowlist (package names, versions, flags), so nothing cmd.exe treats specially can pass.
const SAFE_NPM_ARG = /^[A-Za-z0-9@._/:=+~^-]+$/;

export function npmInvocation(args, { platform = process.platform, env = process.env } = {}) {
  for (const arg of args) {
    if (typeof arg !== 'string' || !SAFE_NPM_ARG.test(arg)) {
      throw new Error(`Refusing unsafe npm argument: ${JSON.stringify(arg)}`);
    }
  }
  if (platform !== 'win32') return { command: 'npm', args: [...args], options: {} };
  return {
    command: env.ComSpec || env.COMSPEC || 'cmd.exe',
    args: ['/d', '/s', '/c', ['npm', ...args].join(' ').replace(/\^/g, '^^')],
    options: { windowsVerbatimArguments: true, windowsHide: true },
  };
}

export function spawnNpm(args, options = {}, { spawnSync = defaultSpawnSync, platform = process.platform, env = process.env } = {}) {
  const inv = npmInvocation(args, { platform, env });
  return spawnSync(inv.command, inv.args, { ...options, ...inv.options });
}
