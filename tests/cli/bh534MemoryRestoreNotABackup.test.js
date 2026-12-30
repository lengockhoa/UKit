// @test-size small
// `ukit memory restore <dir>` on a folder that is no backup fails instead of reporting an empty successful restore.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runMemory } from '../../src/cli/commands/memory.js';

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-restore-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-restore-home-'));
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'demo-project' }));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory'), { recursive: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('memory restore of a folder without a manifest', () => {
  it('rejects a missing folder and an empty folder, with and without --dry-run', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-restore-empty-'));
    try {
      for (const dir of [path.join(tmpDir, 'nope'), empty]) {
        for (const extra of [[], ['--dry-run']]) {
          await expect(runMemory({ projectRoot: tmpDir, homeDir, argv: ['restore', dir, ...extra] }))
            .rejects.toThrow(/not a memory backup folder/);
        }
      }
      expect(log.mock.calls.flat().join('\n')).not.toMatch(/Restored 0 record/);
    } finally {
      await fs.rm(empty, { recursive: true, force: true });
    }
  });
});
