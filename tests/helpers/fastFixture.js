// Fast-test fixtures: build an expensive tree once (beforeAll), then give every test a cheap copy-on-write clone.
// APFS `cp -c` / Linux reflink when the volume supports it, plain recursive copy otherwise.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

export function cloneTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const flags = process.platform === 'darwin' ? ['-c'] : process.platform === 'linux' ? ['--reflink=auto'] : [];
  if (flags.length) {
    const r = spawnSync('cp', ['-R', ...flags, `${src}/.`, `${dest}/`], { stdio: 'ignore' });
    if (r.status === 0) return dest;
  }
  fs.cpSync(src, dest, { recursive: true });
  return dest;
}
