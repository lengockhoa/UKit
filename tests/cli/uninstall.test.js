import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runUninstall } from '../../src/cli/commands/uninstall.js';

vi.mock('../../src/core/uninstall.js', () => ({
  uninstallUkit: vi.fn().mockImplementation(({ dryRun } = {}) =>
    Promise.resolve(
      dryRun
        ? { wasInstalled: true, removed: 0, attempted: 1, wouldRemove: [] }
        : { wasInstalled: true, removed: 1, attempted: 1 },
    ),
  ),
}));

import { uninstallUkit } from '../../src/core/uninstall.js';

const base = { projectRoot: '/proj' };

beforeEach(() => vi.clearAllMocks());

describe('runUninstall — flag handling', () => {
  it('P0: --help does not call uninstallUkit', async () => {
    await runUninstall({ ...base, argv: ['--help'] });
    expect(uninstallUkit).not.toHaveBeenCalled();
  });

  it('P0: -h does not call uninstallUkit', async () => {
    await runUninstall({ ...base, argv: ['-h'] });
    expect(uninstallUkit).not.toHaveBeenCalled();
  });

  it('P1: unknown flag --dryrun throws before calling uninstallUkit', async () => {
    await expect(runUninstall({ ...base, argv: ['--dryrun'] })).rejects.toThrow('Unknown option');
    expect(uninstallUkit).not.toHaveBeenCalled();
  });

  it('P1: unknown flag --force throws before calling uninstallUkit', async () => {
    await expect(runUninstall({ ...base, argv: ['--force'] })).rejects.toThrow('Unknown option');
    expect(uninstallUkit).not.toHaveBeenCalled();
  });

  it('known flag --dry-run is accepted', async () => {
    await runUninstall({ ...base, argv: ['--dry-run'] });
    expect(uninstallUkit).toHaveBeenCalledWith(
      expect.objectContaining({ dryRun: true }),
    );
  });

  it('no flags calls uninstallUkit normally', async () => {
    await runUninstall({ ...base, argv: [] });
    expect(uninstallUkit).toHaveBeenCalledOnce();
  });

  it('P1: positional arg throws before calling uninstallUkit', async () => {
    await expect(runUninstall({ ...base, argv: ['please'] })).rejects.toThrow('Unexpected argument');
    expect(uninstallUkit).not.toHaveBeenCalled();
  });

  it('P1: multiple positional args are all reported in the error', async () => {
    await expect(runUninstall({ ...base, argv: ['please', 'do', 'it'] })).rejects.toThrow('please');
    expect(uninstallUkit).not.toHaveBeenCalled();
  });
});

// TASK-045 — PROJECT_IMPORTANT.md preservation/backup output lines (spec §15.3).
describe('runUninstall — PROJECT_IMPORTANT.md reporting (TASK-045)', () => {
  let logSpy;

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  const lines = () => logSpy.mock.calls.map((c) => c.join(' '));

  it('prints "Preserved PROJECT_IMPORTANT.md." and "Backup:" lines on a real run', async () => {
    uninstallUkit.mockResolvedValueOnce({
      wasInstalled: true,
      removed: 5,
      attempted: 5,
      wouldBackup: true,
      backupPaths: ['/proj/PROJECT_IMPORTANT.md.ukit-backup'],
      preservedPaths: ['/proj/PROJECT_IMPORTANT.md'],
      backupWarnings: [],
      skippedSymlinkParents: [],
    });

    await runUninstall({ ...base, argv: [] });

    const output = lines();
    expect(output).toContain('[UKit] Preserved PROJECT_IMPORTANT.md.');
    expect(output).toContain('[UKit] Backup: PROJECT_IMPORTANT.md.ukit-backup');
  });

  it('prints the collision-resolved backup name (.N)', async () => {
    uninstallUkit.mockResolvedValueOnce({
      wasInstalled: true,
      removed: 5,
      attempted: 5,
      wouldBackup: true,
      backupPaths: ['/proj/PROJECT_IMPORTANT.md.ukit-backup.1'],
      preservedPaths: ['/proj/PROJECT_IMPORTANT.md'],
      backupWarnings: [],
      skippedSymlinkParents: [],
    });

    await runUninstall({ ...base, argv: [] });

    expect(lines()).toContain('[UKit] Backup: PROJECT_IMPORTANT.md.ukit-backup.1');
  });

  it('reports preserved path and would-backup candidate on --dry-run', async () => {
    uninstallUkit.mockResolvedValueOnce({
      wasInstalled: true,
      removed: 0,
      attempted: 3,
      wouldRemove: ['/proj/CLAUDE.md'],
      wouldBackup: true,
      backupPaths: ['/proj/PROJECT_IMPORTANT.md.ukit-backup'],
      preservedPaths: ['/proj/PROJECT_IMPORTANT.md'],
      backupWarnings: [],
      skippedSymlinkParents: [],
    });

    await runUninstall({ ...base, argv: ['--dry-run'] });

    const output = lines();
    expect(output).toContain('[UKit] Preserved PROJECT_IMPORTANT.md.');
    expect(output).toContain('[UKit] Would back up to PROJECT_IMPORTANT.md.ukit-backup.');
  });

  it('prints backup warnings (e.g. symlinked source refusal)', async () => {
    uninstallUkit.mockResolvedValueOnce({
      wasInstalled: true,
      removed: 5,
      attempted: 5,
      wouldBackup: false,
      backupPaths: [],
      preservedPaths: ['/proj/PROJECT_IMPORTANT.md'],
      backupWarnings: [
        '[UKit] PROJECT_IMPORTANT.md is not a regular file; preserved in place without a backup. Run `ukit doctor`.',
      ],
      skippedSymlinkParents: [],
    });

    await runUninstall({ ...base, argv: [] });

    const output = lines();
    expect(output).toContain('[UKit] Preserved PROJECT_IMPORTANT.md.');
    expect(output.some((l) => l.includes('not a regular file'))).toBe(true);
  });
});

// TASK-002 (M06-02) — real uninstallUkit against a fixture install: user
// memory data under .ukit/storage/memory/ is never a tracked managed path, so
// it must survive uninstall byte-identical alongside owner files.
describe('uninstall preserves user memory data (TASK-002)', () => {
  it('keeps .ukit/storage/memory records and PROJECT_IMPORTANT.md', async () => {
    const { uninstallUkit: realUninstall } = await vi.importActual(
      '../../src/core/uninstall.js',
    );
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');

    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-uninstall-mem-'));
    try {
      // Minimal new-format install metadata: one tracked managed file.
      const metaDir = path.join(root, '.claude', 'ukit', '.ukit');
      await fs.mkdir(metaDir, { recursive: true });
      await fs.writeFile(
        path.join(metaDir, 'install.json'),
        JSON.stringify({ tool: 'ukit', files: ['.claude/commands/ukit.md'] }),
      );
      const managedFile = path.join(root, '.claude', 'commands', 'ukit.md');
      await fs.mkdir(path.dirname(managedFile), { recursive: true });
      await fs.writeFile(managedFile, '# ukit\n');

      // User memory data — untracked, must be preserved.
      const recordsPath = path.join(
        root, '.ukit', 'storage', 'memory', 'v2', 'records.json',
      );
      await fs.mkdir(path.dirname(recordsPath), { recursive: true });
      const doc = { schemaVersion: 2, generation: 3, tombstones: [], records: [{ keep: true }] };
      await fs.writeFile(recordsPath, JSON.stringify(doc));

      const ownerBytes = Buffer.from('# Owner rules — never delete.\n', 'utf8');
      await fs.writeFile(path.join(root, 'PROJECT_IMPORTANT.md'), ownerBytes);

      const result = await realUninstall({ projectRoot: root });
      expect(result.wasInstalled).toBe(true);

      // Managed file removed; user memory + owner file preserved.
      await expect(fs.access(managedFile)).rejects.toThrow();
      expect(JSON.parse(await fs.readFile(recordsPath, 'utf8'))).toEqual(doc);
      expect((await fs.readFile(path.join(root, 'PROJECT_IMPORTANT.md'))).equals(ownerBytes)).toBe(true);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
// TASK-C91-024 (W2-C5) — CLI-level guard check: legacy metadata (no `files`
// list) routes file-shaped fallback paths through non-recursive removal, so a
// user directory at a file-shaped path is never rm -rf'd.
describe('runUninstall — legacy fallback never rm -rf file-shaped paths (W2-C5)', () => {
  it('keeps a real directory planted at a file-shaped fallback path', async () => {
    const { uninstallUkit: realUninstall } = await vi.importActual(
      '../../src/core/uninstall.js',
    );
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');

    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-uninstall-w2c5-'));
    try {
      // Legacy-format metadata: valid tool marker, no files manifest.
      const metaDir = path.join(root, '.claude', 'ukit', '.ukit');
      await fs.mkdir(metaDir, { recursive: true });
      await fs.writeFile(
        path.join(metaDir, 'install.json'),
        JSON.stringify({ tool: 'ukit', version: '0.0.0' }),
      );
      // A real user directory planted at the file-shaped 'CLAUDE.md' entry.
      await fs.mkdir(path.join(root, 'CLAUDE.md'));
      await fs.writeFile(path.join(root, 'CLAUDE.md', 'mine.md'), 'user content');
      // A real file at another file-shaped entry — still removed.
      await fs.writeFile(path.join(root, 'AGENTS.md'), 'managed');

      const result = await realUninstall({ projectRoot: root });

      expect(result.wasInstalled).toBe(true);
      await expect(fs.readFile(path.join(root, 'CLAUDE.md', 'mine.md'), 'utf8'))
        .resolves.toBe('user content');
      await expect(fs.access(path.join(root, 'AGENTS.md'))).rejects.toThrow();
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
