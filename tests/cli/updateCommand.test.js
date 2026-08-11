import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runUpdate } from '../../src/cli/commands/update.js';

vi.mock('../../src/core/update.js', () => ({
  updateUkit: vi.fn(),
  runInstallAfterUpdate: vi.fn(() => ({ ran: true, reason: null })),
  UKIT_PACKAGE_NAME: '@ngockhoale/ukit',
}));

import { updateUkit, runInstallAfterUpdate } from '../../src/core/update.js';

const base = { packageVersion: '1.6.2' };

beforeEach(() => {
  vi.clearAllMocks();
  runInstallAfterUpdate.mockReturnValue({ ran: true, reason: null });
});

describe('runUpdate — flag handling', () => {
  it('P0: --help does not call updateUkit', async () => {
    await runUpdate({ ...base, argv: ['--help'] });
    expect(updateUkit).not.toHaveBeenCalled();
    expect(runInstallAfterUpdate).not.toHaveBeenCalled();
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

describe('runUpdate — auto-install after update', () => {
  it('refreshes the current project by default', async () => {
    await runUpdate({ ...base, argv: [], cwd: '/tmp/some-project' });
    expect(updateUkit).toHaveBeenCalledOnce();
    expect(runInstallAfterUpdate).toHaveBeenCalledWith({ projectRoot: '/tmp/some-project' });
  });

  it('installs only AFTER the CLI upgrade, never before', async () => {
    // Order matters: installing first would deploy the OLD templates.
    const order = [];
    updateUkit.mockImplementation(() => order.push('update'));
    runInstallAfterUpdate.mockImplementation(() => {
      order.push('install');
      return { ran: true, reason: null };
    });
    await runUpdate({ ...base, argv: [] });
    expect(order).toEqual(['update', 'install']);
  });

  it('--no-install upgrades the CLI but skips the project refresh', async () => {
    await runUpdate({ ...base, argv: ['--no-install'] });
    expect(updateUkit).toHaveBeenCalledOnce();
    expect(runInstallAfterUpdate).not.toHaveBeenCalled();
  });

  it('does not claim success when the install did not run', async () => {
    const logs = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
    runInstallAfterUpdate.mockReturnValue({ ran: false, reason: 'not-a-ukit-project' });
    await runUpdate({ ...base, argv: [] });
    spy.mockRestore();

    const combined = logs.join('\n');
    expect(combined).toMatch(/nothing was refreshed/);
    expect(combined).not.toMatch(/project refreshed/);
  });

  it('reports a failed install instead of swallowing it', async () => {
    const logs = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
    runInstallAfterUpdate.mockReturnValue({ ran: false, reason: 'install-exited-1' });
    await runUpdate({ ...base, argv: [] });
    spy.mockRestore();

    expect(logs.join('\n')).toMatch(/did not finish \(install-exited-1\)/);
  });
});
