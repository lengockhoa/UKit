import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyInstalledPackage, isGlobalUkitLinked, isPublishedVersion, rollbackGlobalPackage, UKIT_PACKAGE_NAME } from '../../src/core/update.js';
import { recordGlobalRollback, describeInterruption, readJournal } from '../../src/core/installJournal.js';

let tmp;
let root;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-'));
  root = path.join(tmp, 'global', 'node_modules');
  fs.mkdirSync(path.join(root, '@ngockhoale', 'ukit'), { recursive: true });
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); vi.restoreAllMocks(); });

const writePkg = (name = UKIT_PACKAGE_NAME, version = '4.0.1') =>
  fs.writeFileSync(path.join(root, '@ngockhoale', 'ukit', 'package.json'), JSON.stringify({ name, version }));
const writeLock = (integrity) =>
  fs.writeFileSync(path.join(root, '.package-lock.json'), JSON.stringify({ packages: { [`node_modules/${UKIT_PACKAGE_NAME}`]: { integrity } } }));
const npmStub = ({ view }) => vi.fn((cmd, args) => {
  if (args[0] === 'root') return { status: 0, stdout: `${root}\n` };
  if (args[0] === 'view') return view(args);
  return { status: 0, stdout: '' };
});
const viewOk = (integrity) => () => ({ status: 0, stdout: JSON.stringify({ 'dist.integrity': integrity, 'dist.shasum': 'abc' }) });

describe('verifyInstalledPackage', () => {
  it('ok when lockfile integrity matches the registry', () => {
    writePkg(); writeLock('sha512-AAA');
    expect(verifyInstalledPackage({ spawnSync: npmStub({ view: viewOk('sha512-AAA') }) }).status).toBe('ok');
  });
  it('mismatch names both integrities', () => {
    writePkg(); writeLock('sha512-AAA');
    const r = verifyInstalledPackage({ spawnSync: npmStub({ view: viewOk('sha512-BBB') }) });
    expect(r.status).toBe('mismatch');
    expect(r.problems.join(' ')).toContain('sha512-AAA');
    expect(r.problems.join(' ')).toContain('sha512-BBB');
  });
  it('mismatch on wrong package name', () => {
    writePkg('evil-pkg'); writeLock('sha512-AAA');
    expect(verifyInstalledPackage({ spawnSync: npmStub({ view: viewOk('sha512-AAA') }) }).status).toBe('mismatch');
  });
  it('unverifiable (not blocking) when registry is offline', () => {
    writePkg(); writeLock('sha512-AAA');
    const r = verifyInstalledPackage({ spawnSync: npmStub({ view: () => ({ status: 1, stdout: '' }) }) });
    expect(r.status).toBe('unverifiable');
    expect(r.problems).toEqual([]);
  });
  it('unverifiable when npm recorded no local integrity', () => {
    writePkg();
    expect(verifyInstalledPackage({ spawnSync: npmStub({ view: viewOk('sha512-AAA') }) }).status).toBe('unverifiable');
  });
  it('queries the exact installed version', () => {
    writePkg(); writeLock('x');
    const spawn = npmStub({ view: viewOk('x') });
    verifyInstalledPackage({ spawnSync: spawn });
    expect(spawn.mock.calls.some(([, a]) => a[0] === 'view' && a[1] === `${UKIT_PACKAGE_NAME}@4.0.1`)).toBe(true);
  });
});

describe('rollback helpers', () => {
  it('isGlobalUkitLinked detects a symlinked global dir', () => {
    fs.rmSync(path.join(root, '@ngockhoale', 'ukit'), { recursive: true });
    const target = path.join(tmp, 'dev'); fs.mkdirSync(target);
    fs.symlinkSync(target, path.join(root, '@ngockhoale', 'ukit'));
    expect(isGlobalUkitLinked({ spawnSync: npmStub({ view: viewOk('x') }) })).toBe(true);
  });
  it('isGlobalUkitLinked false for a real dir', () => {
    expect(isGlobalUkitLinked({ spawnSync: npmStub({ view: viewOk('x') }) })).toBe(false);
  });
  it('isPublishedVersion true/false from registry', () => {
    expect(isPublishedVersion('4.0.0', { spawnSync: () => ({ status: 0, stdout: '4.0.0\n' }) })).toBe(true);
    expect(isPublishedVersion('4.0.0', { spawnSync: () => ({ status: 1, stdout: '' }) })).toBe(false);
    expect(isPublishedVersion('not-a-version')).toBe(false);
  });
  it('rollbackGlobalPackage runs npm install -g pkg@prev', () => {
    const spawn = vi.fn(() => ({ status: 0 }));
    expect(rollbackGlobalPackage('4.0.0', { spawnSync: spawn }).ok).toBe(true);
    expect(spawn).toHaveBeenCalledWith('npm', ['install', '-g', `${UKIT_PACKAGE_NAME}@4.0.0`], expect.anything());
    expect(rollbackGlobalPackage('4.0.0', { spawnSync: () => ({ status: 2 }) }).ok).toBe(false);
  });
  it('recordGlobalRollback writes a non-interrupted journal entry', async () => {
    const meta = path.join(tmp, 'proj', '.claude', 'ukit', '.ukit', 'install.json');
    expect(await recordGlobalRollback(meta, { from: '4.0.1', to: '4.0.0', ok: true })).toBe(true);
    const j = await readJournal(meta);
    expect(j.globalRollback).toMatchObject({ from: '4.0.1', to: '4.0.0', ok: true });
    expect(describeInterruption(j)).toBeNull();
  });
});

describe('runUpdate wiring', () => {
  const mkSafety = (over = {}) => ({
    preflightUpdate: async () => ({ ok: true, problems: [] }),
    createUpdateSnapshot: async () => ({ dir: path.join(tmp, 'snap') }),
    restoreUpdateSnapshot: async () => ({ ok: true, restored: 1, failures: [], mismatches: [] }),
    refreshAdvisor: vi.fn(),
    verifyInstalledPackage: () => ({ status: 'ok', problems: [], notes: [] }),
    isGlobalUkitLinked: () => false,
    isPublishedVersion: () => true,
    rollbackGlobalPackage: vi.fn(() => ({ ok: true, reason: null })),
    recordGlobalRollback: vi.fn(async () => true),
    ...over,
  });
  const loadRun = async (installResult) => {
    vi.resetModules();
    const runInstall = vi.fn(() => installResult);
    vi.doMock('../../src/core/update.js', () => ({
      updateUkit: vi.fn(), readInstalledGlobalVersion: () => '4.0.1', UKIT_PACKAGE_NAME,
      runInstallAfterUpdate: runInstall, runAdvisorRefreshAfterUpdate: vi.fn(),
    }));
    const { runUpdate } = await import('../../src/cli/commands/update.js');
    const proj = path.join(tmp, 'proj');
    fs.mkdirSync(path.join(proj, '.ukit'), { recursive: true });
    return { runUpdate, runInstall, proj };
  };
  afterEach(() => { vi.doUnmock('../../src/core/update.js'); process.exitCode = 0; });

  it('rolls back global on install failure when previous is published and not linked', async () => {
    const { runUpdate, proj } = await loadRun({ ran: false, reason: 'install-exited-1' });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const safety = mkSafety();
    await runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety });
    expect(safety.rollbackGlobalPackage).toHaveBeenCalledWith('4.0.0');
    expect(safety.recordGlobalRollback).toHaveBeenCalled();
  });
  it('skips rollback for a linked/dev global', async () => {
    const { runUpdate, proj } = await loadRun({ ran: false, reason: 'install-exited-1' });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const safety = mkSafety({ isGlobalUkitLinked: () => true });
    await runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety });
    expect(safety.rollbackGlobalPackage).not.toHaveBeenCalled();
  });
  it('skips rollback when the previous version is not a published release', async () => {
    const { runUpdate, proj } = await loadRun({ ran: false, reason: 'install-exited-1' });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const safety = mkSafety({ isPublishedVersion: () => false });
    await runUpdate({ packageVersion: '4.0.0-dev', argv: [], cwd: proj, safety });
    expect(safety.rollbackGlobalPackage).not.toHaveBeenCalled();
  });
  it('aborts before project refresh on provenance mismatch', async () => {
    const { runUpdate, runInstall, proj } = await loadRun({ ran: true, reason: null });
    const logs = [];
    vi.spyOn(console, 'log').mockImplementation((m) => logs.push(m));
    const safety = mkSafety({ verifyInstalledPackage: () => ({ status: 'mismatch', problems: ['tarball integrity mismatch: X'], notes: [] }) });
    await runUpdate({ packageVersion: '4.0.0', argv: [], cwd: proj, safety });
    expect(runInstall).not.toHaveBeenCalled();
    expect(logs.join('\n')).toContain('tarball integrity mismatch: X');
    expect(process.exitCode).toBe(1);
  });
});
