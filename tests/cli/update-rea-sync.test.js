import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runUpdate } from '../../src/cli/commands/update.js';
import { runReaSyncAfterUpdate } from '../../src/core/reaSyncAfterUpdate.js';

vi.mock('../../src/core/update.js', () => ({
  updateUkit: vi.fn(),
  runAdvisorRefreshAfterUpdate: vi.fn(() => ({ ran: true, reason: null })),
  runInstallAfterUpdate: vi.fn(() => ({ ran: true, reason: null })),
  readInstalledGlobalVersion: vi.fn(() => '9.9.9'),
  resolveGlobalUkitBin: vi.fn(() => '/g/bin/ukit'),
  UKIT_PACKAGE_NAME: '@ngockhoale/ukit',
}));
import { runInstallAfterUpdate } from '../../src/core/update.js';

const mkSafety = (syncRea) => ({ preflightUpdate: vi.fn(), createUpdateSnapshot: vi.fn(), restoreUpdateSnapshot: vi.fn(), refreshAdvisor: vi.fn(), syncRea });
let logs;
beforeEach(() => { vi.clearAllMocks(); logs = []; vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m))); });

describe('update -> rea sync', () => {
  it('calls sync after install of the CLI, before project refresh, even with no prior setup', async () => {
    const order = [];
    const syncRea = vi.fn(() => { order.push('sync'); return { ran: true }; });
    runInstallAfterUpdate.mockImplementation(() => { order.push('install'); return { ran: true, reason: null }; });
    await runUpdate({ packageVersion: '1.0.0', argv: [], cwd: '/tmp/x', safety: mkSafety(syncRea) });
    expect(order).toEqual(['sync', 'install']);
  });
  it('also runs with --no-install', async () => {
    const syncRea = vi.fn(() => ({ ran: true }));
    await runUpdate({ packageVersion: '1.0.0', argv: ['--no-install'], cwd: '/tmp/x', safety: mkSafety(syncRea) });
    expect(syncRea).toHaveBeenCalledOnce();
  });
  it('sync failure/throw is non-fatal and project refresh continues', async () => {
    await runUpdate({ packageVersion: '1.0.0', argv: [], cwd: '/tmp/x', safety: mkSafety(() => { throw new Error('boom'); }) });
    expect(logs.join('\n')).toMatch(/WARNING: REA sync skipped \(boom\).*ukit rea sync/);
    expect(runInstallAfterUpdate).toHaveBeenCalled();
    expect(process.exitCode).not.toBe(1);
  });
  it('ran:false reason is reported as one warning line', async () => {
    await runUpdate({ packageVersion: '1.0.0', argv: ['--no-install'], cwd: '/tmp/x', safety: mkSafety(() => ({ ran: false, reason: 'timeout' })) });
    expect(logs.filter((l) => l.includes('REA sync skipped (timeout)')).length).toBe(1);
  });
});

describe('runReaSyncAfterUpdate', () => {
  it('spawns the NEW binary with rea sync --after-update, shell:false, timeout, inherit', () => {
    const spawnSync = vi.fn(() => ({ status: 0 }));
    const r = runReaSyncAfterUpdate({ projectRoot: '/p', spawnSync, resolveBin: () => '/g/bin/ukit', execPath: '/node' });
    expect(r.ran).toBe(true);
    const [cmd, args, opts] = spawnSync.mock.calls[0];
    expect(cmd).toBe('/node'); expect(args).toEqual(['/g/bin/ukit', 'rea', 'sync', '--after-update']);
    expect(opts).toMatchObject({ shell: false, stdio: 'inherit', cwd: '/p' }); expect(opts.timeout).toBeGreaterThanOrEqual(600000);
  });
  it('falls back to ukit on PATH only when the global bin is unresolved', () => {
    const spawnSync = vi.fn(() => ({ status: 0 }));
    runReaSyncAfterUpdate({ spawnSync, resolveBin: () => null });
    expect(spawnSync.mock.calls[0][0]).toBe('ukit');
  });
  it('timeout / nonzero / throw map to ran:false', () => {
    expect(runReaSyncAfterUpdate({ spawnSync: () => ({ error: { code: 'ETIMEDOUT', message: 'x' } }), resolveBin: () => 'b' }).reason).toBe('timeout');
    expect(runReaSyncAfterUpdate({ spawnSync: () => ({ status: 2 }), resolveBin: () => 'b' }).reason).toBe('exit 2');
    expect(runReaSyncAfterUpdate({ spawnSync: () => { throw new Error('nope'); }, resolveBin: () => 'b' })).toEqual({ ran: false, reason: 'nope' });
  });
});
