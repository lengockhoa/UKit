// `ukit update` when nothing gets upgraded: what it says, and what it leaves in update-snapshots.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

vi.mock('../../src/core/update.js', () => ({
  updateUkit: vi.fn(),
  runAdvisorRefreshAfterUpdate: vi.fn(),
  runInstallAfterUpdate: vi.fn(),
  readInstalledGlobalVersion: vi.fn(),
  UKIT_PACKAGE_NAME: '@ngockhoale/ukit',
}));

import { updateUkit, runInstallAfterUpdate, readInstalledGlobalVersion } from '../../src/core/update.js';
import { runUpdate } from '../../src/cli/commands/update.js';
import { createUpdateSnapshot, pruneUpdateSnapshots, restoreUpdateSnapshot } from '../../src/core/updateSafety.js';

let proj;
let logs;
let prevExit;
const safety = { preflightUpdate: async () => ({ ok: true, problems: [] }), createUpdateSnapshot, pruneUpdateSnapshots, restoreUpdateSnapshot };
const update = () => runUpdate({ packageVersion: '5.0.0', argv: [], cwd: proj, safety });
const snapshots = () => fs.readdirSync(path.join(proj, '.claude', 'ukit', '.ukit', 'update-snapshots'));

beforeEach(() => {
  vi.resetAllMocks();
  prevExit = process.exitCode;
  logs = [];
  proj = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24upd-'));
  fs.mkdirSync(path.join(proj, '.claude', 'ukit', '.ukit', 'update-snapshots', '1'), { recursive: true });
  vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = prevExit;
  fs.rmSync(proj, { recursive: true, force: true });
});

describe('ukit update: retries that change nothing', () => {
  it('keeps an earlier snapshot through repeated npm failures', async () => {
    updateUkit.mockImplementation(() => { throw new Error('offline'); });
    for (let i = 0; i < 4; i += 1) await update();
    expect(snapshots()).toEqual(['1']);
  });

  it('takes no old snapshot when every slot is full, until npm succeeds', async () => {
    const dir = path.join(proj, '.claude', 'ukit', '.ukit', 'update-snapshots');
    for (const name of ['2', '3']) fs.mkdirSync(path.join(dir, name));
    updateUkit.mockImplementationOnce(() => { throw new Error('offline'); });
    await update();
    expect(snapshots().sort()).toEqual(['1', '2', '3']);
    runInstallAfterUpdate.mockReturnValue({ ran: true, reason: null });
    await update();
    expect(snapshots()).toHaveLength(3);
    expect(snapshots()).not.toContain('1');
  });

  it('keeps the snapshot of this update when older ones carry a later time', async () => {
    const dir = path.join(proj, '.claude', 'ukit', '.ukit', 'update-snapshots');
    const later = [1, 2, 3].map((n) => String(Date.now() + n * 86_400_000));
    for (const name of later) fs.mkdirSync(path.join(dir, name));
    runInstallAfterUpdate.mockReturnValue({ ran: true, reason: null });
    await update();
    expect(snapshots()).toHaveLength(3);
    expect(snapshots()).not.toContain(later[0]);
    expect(snapshots().some((name) => name !== '1' && !later.includes(name))).toBe(true);
  });

  it('does not suggest returning to the version that is already installed', async () => {
    readInstalledGlobalVersion.mockReturnValue('5.0.0');
    runInstallAfterUpdate.mockReturnValue({ ran: false, reason: 'install-exited-1' });
    await update();
    const out = logs.join('\n');
    expect(out).toContain('The CLI version did not change (5.0.0)');
    expect(out).not.toMatch(/old CLI|NOT rolled back/);
  });

  // Root reads a mode-000 file, and Windows has no such mode.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a snapshot that cannot be written takes no slot', async () => {
    fs.writeFileSync(path.join(proj, 'CLAUDE.md'), 'x\n', { mode: 0o000 });
    await update();
    expect(logs.join('\n')).toMatch(/could not snapshot/);
    expect(snapshots()).toEqual(['1']);
  });
});
