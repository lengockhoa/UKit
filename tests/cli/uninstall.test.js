import { describe, it, expect, vi, beforeEach } from 'vitest';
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
