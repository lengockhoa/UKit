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
  it('does not prune pre-existing adapter files when the project has no UKit install metadata', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));

    const line = createLineMock();
    const result = await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    expect(JSON.parse(await fs.readFile(settingsPath, 'utf8'))).toEqual({ fastMode: true });
    expect(result.retainedManagedPaths).toEqual([]);
    expect(line.question).not.toHaveBeenCalled();
  });

  it('removes deselected adapter symlinks and updates metadata', async () => {
    const target = path.join(tmpDir, '.antigravity', 'skills-target');
    const linkPath = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(target, { recursive: true });
    await fs.mkdir(path.dirname(linkPath), { recursive: true });

    await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    await writeInstallMetadata([{ p: '.antigravity/skills', t: 'link' }]);

    const line = createLineMock();

    const result = await pruneDeselectedAdapters({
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
    expect(result.retainedManagedPaths).toEqual([]);
    expect(line.question).toHaveBeenCalled();
  });

  it('removes stale tracked descendants under a deselected adapter link path from metadata too', async () => {
    const target = path.join(tmpDir, '.antigravity', 'skills-target');
    const linkPath = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(target, { recursive: true });
    await fs.mkdir(path.dirname(linkPath), { recursive: true });

    await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    await writeInstallMetadata([
      { p: ' .antigravity/skills ', t: 'link' },
      { p: '.antigravity/skills/custom/SKILL.md', t: 'skill' },
    ]);

    const line = createLineMock();

    await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).not.toContainEqual({ p: ' .antigravity/skills ', t: 'link' });
    expect(metadata.files).not.toContainEqual({ p: '.antigravity/skills/custom/SKILL.md', t: 'skill' });
  });

  it('skips removal when the managed path is a real directory', async () => {
    const realDir = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(realDir, { recursive: true });
    await fs.writeFile(path.join(realDir, 'user.md'), 'content');
    await writeInstallMetadata([{ p: '.antigravity/skills', t: 'link' }]);

    const line = createLineMock();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const result = await pruneDeselectedAdapters({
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
    expect(metadata.files).not.toContainEqual({ p: '.antigravity/skills', t: 'link' });
    expect(result.retainedManagedPaths).toEqual([]);
  });

  it('removes deselected managed regular files and updates metadata', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));
    await writeInstallMetadata([{ p: '.codex/settings.json', t: 'config' }]);

    const line = createLineMock();

    const result = await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    await expect(fs.lstat(settingsPath)).rejects.toThrow();

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).not.toContainEqual({ p: '.codex/settings.json', t: 'config' });
    expect(result.retainedManagedPaths).toEqual([]);
  });

  it('returns retained managed paths and keeps metadata when adapter cleanup is skipped in non-interactive mode', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));
    await writeInstallMetadata([{ p: '.codex/settings.json', t: 'config' }]);

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const result = await pruneDeselectedAdapters({
        projectRoot: tmpDir,
        optionalToolKeys: [],
        io: { input: { isTTY: false }, output: { isTTY: false } },
      });

      expect(result.retainedManagedPaths).toEqual(['.codex/settings.json']);
      await expect(fs.lstat(settingsPath)).resolves.toBeDefined();

      const metadata = JSON.parse(
        await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
      );
      expect(metadata.files).toContainEqual({ p: '.codex/settings.json', t: 'config' });
    } finally {
      logSpy.mockRestore();
    }
  });

  it('returns retained managed paths and keeps metadata when the user declines removal', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));
    await writeInstallMetadata([{ p: '.codex/settings.json', t: 'config' }]);

    const line = createLineMock('n');

    const result = await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    expect(result.retainedManagedPaths).toEqual(['.codex/settings.json']);
    await expect(fs.lstat(settingsPath)).resolves.toBeDefined();

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).toContainEqual({ p: '.codex/settings.json', t: 'config' });
  });
});
