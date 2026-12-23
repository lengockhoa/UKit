// b21 lane 4 — V5-06 ordinary `ukit update` flow: identity reconciliation before using the
// upgraded package, hand-off to the real install owner, and decision→execution races in the
// install plan. Only npm side effects (global install / npm queries) are stubbed; the CLI
// dispatcher, runUpdate, verifyInstalledPackage, runInstallAfterUpdate, diffInstallPlan and
// applyDiffResults are the real product code.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PKG = '@ngockhoale/ukit';
let tmp; let globalRoot; let proj;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b21-l4-flow-'));
  globalRoot = path.join(tmp, 'global', 'node_modules');
  fs.mkdirSync(path.join(globalRoot, '@ngockhoale', 'ukit', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(globalRoot, '@ngockhoale', 'ukit', 'bin', 'ukit'), '#!/usr/bin/env node\n');
  fs.writeFileSync(path.join(globalRoot, '.package-lock.json'), JSON.stringify({ packages: { [`node_modules/${PKG}`]: { integrity: 'sha512-AAA' } } }));
  proj = path.join(tmp, 'proj');
  fs.mkdirSync(path.join(proj, '.claude', 'ukit', '.ukit'), { recursive: true });
  fs.mkdirSync(path.join(proj, '.ukit'), { recursive: true });
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  vi.doUnmock('../../../src/core/update.js');
  vi.restoreAllMocks();
  vi.resetModules();
  process.exitCode = 0;
});

const writeInstalledPkg = (name) => fs.writeFileSync(path.join(globalRoot, '@ngockhoale', 'ukit', 'package.json'), JSON.stringify({ name, version: '5.0.1' }));
// npm stub: `npm root -g` → our fake global root; `npm view` → registry metadata matching sha512-AAA
const npmStub = () => (cmd, args) => {
  if (args[0] === 'root') return { status: 0, stdout: `${globalRoot}\n` };
  if (args[0] === 'view') return { status: 0, stdout: JSON.stringify({ 'dist.integrity': 'sha512-AAA', 'dist.shasum': 'x' }) };
  return { status: 0, stdout: '' };
};

async function loadUpdate({ installResult = { ran: true, reason: null } } = {}) {
  vi.resetModules();
  const actual = await vi.importActual('../../../src/core/update.js');
  const runInstall = vi.fn(() => installResult);
  vi.doMock('../../../src/core/update.js', () => ({
    ...actual,
    updateUkit: vi.fn(), // the only global side effect: npm install -g
    readInstalledGlobalVersion: () => '5.0.1',
    runInstallAfterUpdate: runInstall,
    runAdvisorRefreshAfterUpdate: vi.fn(),
    // registry/global-root queries answered by the npm stub (never the host's real npm)
    verifyInstalledPackage: () => actual.verifyInstalledPackage({ spawnSync: npmStub() }),
  }));
  const { runUpdate } = await import('../../../src/cli/commands/update.js');
  const logs = [];
  vi.spyOn(console, 'log').mockImplementation((m) => logs.push(String(m)));
  const safety = {
    preflightUpdate: async () => ({ ok: true, problems: [] }),
    createUpdateSnapshot: async () => ({ dir: path.join(proj, '.ukit', 'snap') }),
    restoreUpdateSnapshot: async () => ({ ok: true, restored: 0, failures: [], mismatches: [] }),
    refreshAdvisor: vi.fn(),
    verifyInstalledPackage: () => actual.verifyInstalledPackage({ spawnSync: npmStub() }),
    isGlobalUkitLinked: () => false,
    isPublishedVersion: () => true,
    rollbackGlobalPackage: vi.fn(() => ({ ok: true, reason: null })),
    recordGlobalRollback: vi.fn(async () => true),
  };
  return { runUpdate, runInstall, logs, safety, actual };
}

describe('V5-06 owner-managed policy and ordinary ukit update', () => {
  it('[V5-06:168] a mismatched source identity of the upgraded package (wrong package name) is reconciled before use: the project refresh is not run and the problem is named; a matching identity proceeds', async () => {
    writeInstalledPkg('evil-ukit-fork');
    const bad = await loadUpdate();
    await bad.runUpdate({ packageVersion: '5.0.0', argv: [], cwd: proj, safety: bad.safety });
    expect(bad.runInstall).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(bad.logs.join('\n')).toContain('installed package name is "evil-ukit-fork"');
    expect(bad.logs.join('\n')).toContain('project refresh was NOT run');

    process.exitCode = 0;
    writeInstalledPkg(PKG);
    const good = await loadUpdate();
    await good.runUpdate({ packageVersion: '5.0.0', argv: [], cwd: proj, safety: good.safety });
    expect(good.runInstall).toHaveBeenCalledWith({ projectRoot: proj, operationId: expect.stringMatching(/^update-/) });
    expect(process.exitCode).toBe(0);
  });

  it('[V5-06:169] update hands a verified result to the next caller (project install in this root, then "Update complete") or, when the refresh cannot run, names the precise outstanding prerequisite without claiming a refresh', async () => {
    writeInstalledPkg(PKG);
    const ok = await loadUpdate();
    await ok.runUpdate({ packageVersion: '5.0.0', argv: [], cwd: proj, safety: ok.safety });
    expect(ok.runInstall).toHaveBeenCalledTimes(1);
    expect(ok.runInstall).toHaveBeenCalledWith({ projectRoot: proj, operationId: expect.stringMatching(/^update-/) });
    expect(ok.logs.some((l) => l.includes('Update complete — UKit 5.0.1 installed and project refreshed.'))).toBe(true);

    const missing = await loadUpdate({ installResult: { ran: false, reason: 'global-bin-not-found' } });
    await missing.runUpdate({ packageVersion: '5.0.0', argv: [], cwd: proj, safety: missing.safety });
    const out = missing.logs.join('\n');
    expect(out).toContain('the upgraded CLI could not be located');
    expect(out).toContain('Run `ukit install` to refresh this project.');
    expect(out).not.toContain('project refreshed');
  });

  it('[V5-06:170] the update path is followed from the package entry point to the operation owner: bin/ukit → runCli("update") → runUpdate → runInstallAfterUpdate → a fresh child of the upgraded global bin/ukit running `install` in the project', async () => {
    // bin/ukit is the package entry point and hands argv to runCli
    const bin = fs.readFileSync(path.resolve(import.meta.dirname, '../../../bin/ukit'), 'utf8');
    expect(bin).toContain("import { runCli } from '../src/cli/index.js'");
    const pkgJson = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../package.json'), 'utf8'));
    expect(Object.values(pkgJson.bin)).toContain('bin/ukit');
    // runCli dispatches `update` to runUpdate, which calls the install hand-off with the project root
    writeInstalledPkg(PKG);
    const { runInstall, actual } = await loadUpdate();
    vi.doMock('../../../src/core/updateSafety.js', async () => ({
      ...(await vi.importActual('../../../src/core/updateSafety.js')),
      preflightUpdate: async () => ({ ok: true, problems: [] }),
    }));
    vi.resetModules();
    const { runCli } = await import('../../../src/cli/index.js');
    await runCli({ argv: ['update'], packageRoot: path.resolve(import.meta.dirname, '../../..'), projectRoot: proj, packageVersion: '5.0.0' });
    vi.doUnmock('../../../src/core/updateSafety.js');
    expect(runInstall).toHaveBeenCalledWith({ projectRoot: proj, operationId: expect.stringMatching(/^update-/) });
    // the real hand-off runs the UPGRADED global package in a child process, cwd = project
    const calls = [];
    const spawnSync = (cmd, args, opts) => {
      if (args?.[0] === 'root') return { status: 0, stdout: `${globalRoot}\n` };
      calls.push({ cmd, args, cwd: opts?.cwd });
      return { status: 0 };
    };
    const r = actual.runInstallAfterUpdate({ projectRoot: proj, spawnSync, execPath: '/usr/bin/node-x' });
    expect(r).toEqual({ ran: true, reason: null });
    expect(calls).toEqual([{ cmd: '/usr/bin/node-x', args: [path.join(globalRoot, '@ngockhoale', 'ukit', 'bin', 'ukit'), 'install'], cwd: proj }]);
  });
});

describe('V5-06 update decision vs execution', () => {
  it('[V5-06:172] when input changes between decision (diff) and execution (apply) — an owner file appears after the plan chose "create" for a seed-once target — the owner bytes win and no write is recorded; an overwrite target is still written', async () => {
    const { diffInstallPlan } = await import('../../../src/core/diffPlan.js');
    const { applyDiffResults } = await import('../../../src/core/applyPlan.js');
    const seed = path.join(proj, 'docs', 'PROJECT.md');
    const managed = path.join(proj, 'managed.txt');
    fs.mkdirSync(path.dirname(seed), { recursive: true });
    const diff = await diffInstallPlan({ entries: [
      { id: 'docs-project', type: 'config', targetPath: seed, mergeStrategy: 'skip', renderedContent: '# template seed\n' },
      { id: 'managed', type: 'config', targetPath: managed, mergeStrategy: 'overwrite_with_backup', renderedContent: 'managed v2\n' },
    ] });
    expect(diff.find((d) => d.id === 'docs-project').action).toBe('create');
    // the input changes after the decision: the owner writes the file
    fs.writeFileSync(seed, '# OWNER project doc\n');
    const res = await applyDiffResults(diff, { backupRoot: path.join(proj, 'bk'), projectRoot: proj });
    expect(fs.readFileSync(seed, 'utf8')).toBe('# OWNER project doc\n');
    expect(res.writes.map((w) => w.id)).not.toContain('docs-project');
    expect(fs.readFileSync(managed, 'utf8')).toBe('managed v2\n');
    expect(res.writes.map((w) => w.id)).toContain('managed');
  });
});

describe('V5-06 final package and update state verification', () => {
  const stubWith = (registryIntegrity) => (cmd, args) => {
    if (args[0] === 'root') return { status: 0, stdout: `${globalRoot}\n` };
    if (args[0] === 'view') return registryIntegrity ? { status: 0, stdout: JSON.stringify({ 'dist.integrity': registryIntegrity, 'dist.shasum': 'x' }) } : { status: 1, stdout: '' };
    return { status: 0, stdout: '' };
  };
  it('[V5-06:226] the final installed package is verified against the registry (integrity match → ok and the update completes; tampered tarball → mismatch, update aborted, no refresh; registry unreachable → unverifiable, warned, never reported as verified)', async () => {
    writeInstalledPkg(PKG);
    const { actual } = await loadUpdate();
    expect(actual.verifyInstalledPackage({ spawnSync: stubWith('sha512-AAA') })).toEqual({ status: 'ok', problems: [], notes: [] });
    const tampered = actual.verifyInstalledPackage({ spawnSync: stubWith('sha512-BBB') });
    expect(tampered.status).toBe('mismatch');
    expect(tampered.problems).toEqual(['tarball integrity mismatch: installed sha512-AAA, registry sha512-BBB']);
    const offline = actual.verifyInstalledPackage({ spawnSync: stubWith(null) });
    expect(offline.status).toBe('unverifiable');
    expect(offline.notes[0]).toContain('integrity not verified');

    // the update state follows the verdict: a tampered package stops before the project refresh
    const bad = await loadUpdate();
    await bad.runUpdate({ packageVersion: '5.0.0', argv: [], cwd: proj, safety: { ...bad.safety, verifyInstalledPackage: () => bad.actual.verifyInstalledPackage({ spawnSync: stubWith('sha512-BBB') }) } });
    expect(bad.runInstall).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(bad.logs.join('\n')).toContain('Update ABORTED');
    expect(bad.logs.join('\n')).not.toContain('Update complete');
    process.exitCode = 0;
    // offline: the refresh still runs but the unverified integrity is surfaced as a warning
    const off = await loadUpdate();
    await off.runUpdate({ packageVersion: '5.0.0', argv: [], cwd: proj, safety: { ...off.safety, verifyInstalledPackage: () => off.actual.verifyInstalledPackage({ spawnSync: stubWith(null) }) } });
    expect(off.runInstall).toHaveBeenCalledWith({ projectRoot: proj, operationId: expect.stringMatching(/^update-/) });
    expect(off.logs.some((l) => l.startsWith('[UKit] Warning:') && l.includes('integrity not verified'))).toBe(true);
  });
});
