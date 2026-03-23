import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pruneDeselectedAdapters } from '../../src/cli/commands/install.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-prune-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

async function writeInstallMetadata(files = []) {
  const meta = {
    tool: 'ukit',
    version: '0.0.0-test',
    installedAt: new Date().toISOString(),
    files,
  };
  const installMetaPath = path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json');
  await fs.mkdir(path.dirname(installMetaPath), { recursive: true });
  await fs.writeFile(installMetaPath, JSON.stringify(meta));
}

function createLineMock(answer = 'y') {
  return {
    question: vi.fn().mockResolvedValue(answer),
    close: vi.fn(),
  };
}

function yesIO() {
  return {
    input: { isTTY: true },
    output: { isTTY: true },
  };
}

describe('pruneDeselectedAdapters — removal safety', () => {
  it('removes deselected adapter symlinks and updates metadata', async () => {
    const target = path.join(tmpDir, '.antigravity', 'skills-target');
    const linkPath = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(target, { recursive: true });
    await fs.mkdir(path.dirname(linkPath), { recursive: true });

    await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    await writeInstallMetadata([{ p: '.antigravity/skills', t: 'link' }]);

    const line = createLineMock();

    await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    await expect(fs.lstat(linkPath)).rejects.toThrow();

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).not.toContainEqual({ p: '.antigravity/skills', t: 'link' });
    expect(line.question).toHaveBeenCalled();
  });

  it('skips removal when the managed path is a real directory', async () => {
    const realDir = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(realDir, { recursive: true });
    await fs.writeFile(path.join(realDir, 'user.md'), 'content');
    await writeInstallMetadata([{ p: '.antigravity/skills', t: 'link' }]);

    const line = createLineMock();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    expect(await fs.lstat(realDir)).toBeDefined();
    expect(logSpy).toHaveBeenCalledWith(
      '[UKit] Skipping removal of .antigravity/skills because it is not a symlink. Remove it manually if intended.',
    );

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).toContainEqual({ p: '.antigravity/skills', t: 'link' });
  });
});
