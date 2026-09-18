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
