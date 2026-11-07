import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';

vi.mock('../../src/core/update.js', () => ({
  updateUkit: vi.fn(),
  runAdvisorRefreshAfterUpdate: vi.fn(() => ({ ran: true, reason: null })),
  runInstallAfterUpdate: vi.fn(() => ({ ran: true, reason: null })),
  readInstalledGlobalVersion: vi.fn(() => '3.4.28'),
  UKIT_PACKAGE_NAME: '@ngockhoale/ukit',
}));

import { updateUkit, runInstallAfterUpdate } from '../../src/core/update.js';
import { runUpdate } from '../../src/cli/commands/update.js';
import { preflightUpdate, createUpdateSnapshot, restoreUpdateSnapshot } from '../../src/core/updateSafety.js';

let proj;
let logs;
const okNpm = () => ({ status: 0, stdout: '10.0.0' });

async function seedProject() {
  proj = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-upd-'));
  await fs.mkdir(path.join(proj, '.claude', 'ukit', '.ukit'), { recursive: true });
  await fs.mkdir(path.join(proj, '.ukit', 'storage'), { recursive: true });
  await fs.writeFile(path.join(proj, '.claude', 'settings.json'), '{"model":"opus"}\n');
  await fs.writeFile(path.join(proj, '.ukit', 'storage', 'config.json'), '{"custom":true}\n');
  await fs.writeFile(
    path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'),
    JSON.stringify({ tool: 'ukit', version: '3.4.27', files: [{ p: '.claude/settings.json', t: 'config' }] }),
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  process.exitCode = undefined;
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
  await seedProject();
});
afterEach(async () => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  await fs.rm(proj, { recursive: true, force: true });
});

describe('updateSafety primitives', () => {
  it('preflight passes on a healthy project and fails on corrupt install metadata', async () => {
    expect((await preflightUpdate({ projectRoot: proj, spawnSync: okNpm })).ok).toBe(true);
    await fs.writeFile(path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'), '{ nope');
    const r = await preflightUpdate({ projectRoot: proj, spawnSync: okNpm });
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ')).toMatch(/metadata/);
  });

  it('preflight fails when npm is not runnable', async () => {
    const r = await preflightUpdate({ projectRoot: proj, spawnSync: () => ({ error: new Error('ENOENT') }) });
    expect(r.ok).toBe(false);
  });

  it('snapshot + restore returns files to the exact bytes, removes files the failed refresh created', async () => {
    const snap = await createUpdateSnapshot({ projectRoot: proj, previousGlobalVersion: '3.4.27' });
    await fs.writeFile(path.join(proj, '.claude', 'settings.json'), '{"model":"RESET"}\n');
    await fs.writeFile(path.join(proj, '.ukit', 'storage', 'config.json'), 'garbage');
    await fs.writeFile(path.join(proj, 'AGENTS.md'), 'created by failed install');
    const r = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: snap.dir });
    expect(r.ok).toBe(true);
    expect(await fs.readFile(path.join(proj, '.claude', 'settings.json'), 'utf8')).toBe('{"model":"opus"}\n');
    expect(await fs.readFile(path.join(proj, '.ukit', 'storage', 'config.json'), 'utf8')).toBe('{"custom":true}\n');
    await expect(fs.access(path.join(proj, 'AGENTS.md'))).rejects.toThrow();
  });

  it('restore reports (does not hide) a hash mismatch when the snapshot was tampered with', async () => {
    const snap = await createUpdateSnapshot({ projectRoot: proj });
    const m = JSON.parse(await fs.readFile(path.join(snap.dir, 'manifest.json'), 'utf8'));
    m.files.find((f) => f.rel === '.claude/settings.json').sha256 = 'deadbeef';
    await fs.writeFile(path.join(snap.dir, 'manifest.json'), JSON.stringify(m));
    const r = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: snap.dir });
    expect(r.ok).toBe(false);
    expect(r.mismatches).toContain('.claude/settings.json');
  });

  it('keeps only the newest snapshots', async () => {
    for (let i = 1; i <= 5; i += 1) await createUpdateSnapshot({ projectRoot: proj, now: i });
    const left = await fs.readdir(path.join(proj, '.claude', 'ukit', '.ukit', 'update-snapshots'));
    expect(left.sort()).toEqual(['3', '4', '5']);
  });
});

describe('runUpdate recovery path', () => {
  const safety = { preflightUpdate: (a) => preflightUpdate({ ...a, spawnSync: okNpm }), createUpdateSnapshot, restoreUpdateSnapshot };

  it('preflight failure aborts before npm runs', async () => {
    await fs.writeFile(path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'), '{ nope');
    await runUpdate({ packageVersion: '3.4.27', argv: [], cwd: proj, safety });
    expect(updateUkit).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(logs.join('\n')).toMatch(/NOT started/);
  });

  it('npm failure leaves the project untouched and says so', async () => {
    updateUkit.mockImplementation(() => { throw new Error('boom'); });
    await runUpdate({ packageVersion: '3.4.27', argv: [], cwd: proj, safety });
    expect(runInstallAfterUpdate).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(logs.join('\n')).toMatch(/project was not touched/);
  });

  it('failed refresh restores project files and does NOT claim a global rollback', async () => {
    runInstallAfterUpdate.mockImplementation(() => {
      // simulate a half-applied install that corrupted user files
      fsSync.writeFileSync(path.join(proj, '.claude', 'settings.json'), 'CORRUPT');
      return { ran: false, reason: 'install-exited-1' };
    });
    await runUpdate({ packageVersion: '3.4.27', argv: [], cwd: proj, safety });
    expect(await fs.readFile(path.join(proj, '.claude', 'settings.json'), 'utf8')).toBe('{"model":"opus"}\n');
    const out = logs.join('\n');
    expect(out).toMatch(/PROJECT files restored/);
    expect(out).toMatch(/GLOBAL package was NOT rolled back/);
    expect(out).toMatch(/npm install -g @ngockhoale\/ukit@3\.4\.27/);
    expect(out).not.toMatch(/rolled back successfully|rollback complete/i);
    expect(process.exitCode).toBe(1);
  });

  it('successful refresh keeps the snapshot and exits clean', async () => {
    await runUpdate({ packageVersion: '3.4.27', argv: [], cwd: proj, safety });
    expect(process.exitCode).toBeUndefined();
    expect(logs.join('\n')).toMatch(/Update complete/);
  });
});
