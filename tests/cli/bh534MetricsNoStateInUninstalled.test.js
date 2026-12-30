import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const binPath = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), 'bin', 'ukit');

// Report commands must not turn a plain folder into a `.ukit/` project (it also hid the "run ukit install" hint).
describe('read-only reports in a folder UKit is not installed in', () => {
  for (const args of [['metrics'], ['feedback', '--list']]) {
    it(`ukit ${args.join(' ')} leaves no .ukit behind`, async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh534-'));
      try {
        await run('node', [binPath, ...args], { cwd: dir });
        expect(await fs.readdir(dir)).toEqual([]);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    });
  }

  it('an installed project still gets its report artifacts', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh534-'));
    try {
      await fs.mkdir(path.join(dir, '.ukit', 'storage'), { recursive: true });
      await run('node', [binPath, 'metrics'], { cwd: dir });
      await fs.access(path.join(dir, '.ukit', 'storage', 'learning', 'skill-accuracy.json'));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
