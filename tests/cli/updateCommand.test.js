import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runUpdate } from '../../src/cli/commands/update.js';

vi.mock('../../src/core/update.js', () => ({
  updateUkit: vi.fn(),
  UKIT_PACKAGE_NAME: '@ngockhoale/ukit',
}));

import { updateUkit } from '../../src/core/update.js';

const base = { packageVersion: '1.6.2' };

beforeEach(() => vi.clearAllMocks());

describe('runUpdate — flag handling', () => {
  it('P0: --help does not call updateUkit', async () => {
    await runUpdate({ ...base, argv: ['--help'] });
    expect(updateUkit).not.toHaveBeenCalled();
  });

  it('P0: -h does not call updateUkit', async () => {
    await runUpdate({ ...base, argv: ['-h'] });
    expect(updateUkit).not.toHaveBeenCalled();
  });

  it('P1: unknown flag throws before calling updateUkit', async () => {
    await expect(runUpdate({ ...base, argv: ['--force'] })).rejects.toThrow('Unknown option');
    expect(updateUkit).not.toHaveBeenCalled();
  });

  it('no flags calls updateUkit normally', async () => {
    await runUpdate({ ...base, argv: [] });
    expect(updateUkit).toHaveBeenCalledOnce();
  });
});
