import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runUpdate } from '../../src/cli/commands/update.js';

// The default safety object uses runReaSyncAfterUpdate; mock it so no real spawn is attempted.
vi.mock('../../src/core/reaSyncAfterUpdate.js', () => ({ runReaSyncAfterUpdate: vi.fn(() => ({ ran: true })) }));
vi.mock('../../src/core/update.js', () => ({
  updateUkit: vi.fn(),
  runAdvisorRefreshAfterUpdate: vi.fn(() => ({ ran: true, reason: null })),
  runInstallAfterUpdate: vi.fn(() => ({ ran: true, reason: null })),
  readInstalledGlobalVersion: vi.fn(() => '9.9.9'),
  UKIT_PACKAGE_NAME: '@ngockhoale/ukit',
}));

import { runReaSyncAfterUpdate } from '../../src/core/reaSyncAfterUpdate.js';
import { updateUkit, runInstallAfterUpdate, runAdvisorRefreshAfterUpdate, readInstalledGlobalVersion } from '../../src/core/update.js';

const base = { packageVersion: '1.6.2' };

beforeEach(() => {
  vi.clearAllMocks();
  runReaSyncAfterUpdate.mockReturnValue({ ran: true });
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

  it('syncs REA after the CLI upgrade and before the project install', async () => {
    const order = [];
    updateUkit.mockImplementation(() => order.push('update'));
    runReaSyncAfterUpdate.mockImplementation(() => { order.push('sync'); return { ran: true }; });
    runInstallAfterUpdate.mockImplementation(() => { order.push('install'); return { ran: true, reason: null }; });
    await runUpdate({ ...base, argv: [] });
    expect(order).toEqual(['update', 'sync', 'install']);
  });

  it('--no-install still refreshes the user-level Codex advisor with the new CLI', async () => {
    await runUpdate({ ...base, argv: ['--no-install'] });
    expect(runAdvisorRefreshAfterUpdate).toHaveBeenCalledTimes(1);
  });

  it('a project refresh does not double-refresh the advisor (install already does it)', async () => {
    await runUpdate({ ...base, argv: [], cwd: process.cwd() });
    expect(runInstallAfterUpdate).toHaveBeenCalledOnce();
    expect(runAdvisorRefreshAfterUpdate).not.toHaveBeenCalled();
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

describe('runUpdate — displays the NEW version after updating', () => {
  const capture = async (argv) => {
    const logs = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
    await runUpdate({ ...base, argv });
    spy.mockRestore();
    return logs.join('\n');
  };

  it('shows old -> new and the new version in the final line, not the stale running version', async () => {
    readInstalledGlobalVersion.mockReturnValue('9.9.9');
    const out = await capture([]);
    expect(out).toMatch(/Updated: 1\.6\.2 -> 9\.9\.9/);
    expect(out).toMatch(/UKit 9\.9\.9 installed and project refreshed/);
    expect(out).not.toMatch(/Current version/);
  });

  it('says already latest when the version did not change', async () => {
    readInstalledGlobalVersion.mockReturnValue('1.6.2');
    expect(await capture([])).toMatch(/Installed version: 1\.6\.2 \(already the latest\)/);
  });

  it('--no-install still reports the new version', async () => {
    readInstalledGlobalVersion.mockReturnValue('9.9.9');
    expect(await capture(['--no-install'])).toMatch(/UKit 9\.9\.9\. Skipped project refresh/);
  });

  it('falls back to a pointer when the new version cannot be read', async () => {
    readInstalledGlobalVersion.mockReturnValue(null);
    expect(await capture([])).toMatch(/ukit --version/);
  });
});
