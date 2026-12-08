import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TEST_HOME_ROOT_ENV } from '../helpers/testHomeIsolation.mjs';

// Guard for the tmpdir-leak fix: vitest globalSetup points os.tmpdir() at the per-run root, which it
// removes after the run, so fixtures without teardown cannot accumulate in the real tmpdir.
describe('test tmpdir redirect', () => {
  it('resolves os.tmpdir() inside the per-run root removed by globalSetup', () => {
    const root = fs.realpathSync(path.dirname(process.env[TEST_HOME_ROOT_ENV]));
    const tmp = fs.realpathSync(os.tmpdir());
    expect(tmp).toBe(root);
  });

  it('child processes inherit the redirected tmpdir', () => {
    const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(require("node:os").tmpdir())'], { encoding: 'utf8' });
    expect(fs.realpathSync(r.stdout)).toBe(fs.realpathSync(os.tmpdir()));
  });
});
