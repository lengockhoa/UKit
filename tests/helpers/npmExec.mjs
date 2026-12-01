// Cross-platform npm for tests. On Windows npm is `npm.cmd`, so `execFile('npm', …)` fails with
// ENOENT; reuse the product's invocation (cmd.exe /d /s /c with an argument allowlist).
// Absolute paths are passed with forward slashes so they satisfy that allowlist on win32.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { npmInvocation } from '../../src/core/npmCommand.js';

const execFileAsync = promisify(execFile);

export const npmPath = (p) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p);

export function npmExecSync(args, options = {}) {
  const inv = npmInvocation(args);
  return execFileSync(inv.command, inv.args, { ...options, ...inv.options });
}

export function npmExecAsync(args, options = {}) {
  const inv = npmInvocation(args);
  return execFileAsync(inv.command, inv.args, { ...options, ...inv.options });
}
