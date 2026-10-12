import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { npmInvocation, spawnNpm } from '../../src/core/npmCommand.js';
import { updateUkit, readInstalledGlobalVersion, UKIT_PACKAGE_NAME } from '../../src/core/update.js';
import { preflightUpdate } from '../../src/core/updateSafety.js';

// Windows `npm` is npm.cmd: a bare spawnSync('npm') fails ENOENT, and since CVE-2024-27980
// (Node >= 18.20/20.12/22, incl. 24) spawning a .cmd directly fails EINVAL. UKit now goes through
// cmd.exe (/d /s /c). VALIDATION STATUS: no real Windows host is available in this environment.
// The invocation shape is asserted exactly; the "fake cmd.exe" tests execute that contract through
// real child processes on POSIX (a stand-in that REQUIRES `/d /s /c "<line>"`), so they prove the
// spawn/exit-code/timeout/PATH plumbing — NOT real Windows behaviour.

describe('npmInvocation', () => {
  it('Windows + Node 24: goes through cmd.exe /d /s /c with npm resolved by PATH/PATHEXT', () => {
    const inv = npmInvocation(['install', '-g', '@ngockhoale/ukit'], { platform: 'win32', env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' } });
    expect(inv.command).toBe('C:\\Windows\\System32\\cmd.exe');
    expect(inv.args).toEqual(['/d', '/s', '/c', 'npm install -g @ngockhoale/ukit']);
    expect(inv.options).toMatchObject({ windowsVerbatimArguments: true, windowsHide: true });
  });
  it('PowerShell and CMD both export ComSpec; a missing ComSpec falls back to cmd.exe', () => {
    expect(npmInvocation(['--version'], { platform: 'win32', env: { COMSPEC: 'D:\\cmd.exe' } }).command).toBe('D:\\cmd.exe');
    expect(npmInvocation(['--version'], { platform: 'win32', env: {} }).command).toBe('cmd.exe');
  });
  it.each(['darwin', 'linux'])('%s: direct npm spawn, no shell, no options (unchanged)', (platform) => {
    expect(npmInvocation(['root', '-g'], { platform })).toEqual({ command: 'npm', args: ['root', '-g'], options: {} });
  });
  it.each(['a b', 'x&calc', 'x|y', 'x;y', '$(id)', '`id`', 'x"y', '%PATH%', 'x\ny', '', 'a>b'])('rejects unsafe argument %j before any shell string is built', (bad) => {
    expect(() => npmInvocation(['install', bad], { platform: 'win32' })).toThrow(/unsafe npm argument/);
  });
  it('spawnNpm forwards the platform-specific command, preserves caller options', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: 0 });
    spawnNpm(['--version'], { timeout: 5, encoding: 'utf8' }, { spawnSync, platform: 'win32', env: { ComSpec: 'cmd.exe' } });
    expect(spawnSync).toHaveBeenCalledWith('cmd.exe', ['/d', '/s', '/c', 'npm --version'],
      { timeout: 5, encoding: 'utf8', windowsVerbatimArguments: true, windowsHide: true });
  });
});

describe('Windows invocation path executed through a fake cmd.exe (simulation, not real Windows)', () => {
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  const saved = { ...process.env };
  let root; let binDir; let fakeCmd; let globalRoot;

  const writeNpm = (body) => {
    fs.writeFileSync(path.join(binDir, 'npm'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit npm win-'));
    binDir = path.join(root, 'Program Files', 'nodejs custom');
    fs.mkdirSync(binDir, { recursive: true });
    globalRoot = path.join(root, 'global root with space', 'node_modules');
    fs.mkdirSync(path.join(globalRoot, '@ngockhoale', 'ukit', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(globalRoot, '@ngockhoale', 'ukit', 'bin', 'ukit'), '');
    fs.writeFileSync(path.join(globalRoot, '@ngockhoale', 'ukit', 'package.json'), JSON.stringify({ version: '9.9.9' }));
    // Stand-in for cmd.exe: only accepts the exact `/d /s /c "<command line>"` contract.
    fakeCmd = path.join(root, 'fake-cmd');
    fs.writeFileSync(fakeCmd, '#!/bin/sh\n[ "$1" = "/d" ] && [ "$2" = "/s" ] && [ "$3" = "/c" ] && [ "$#" = 4 ] || { echo "bad cmd contract: $*" >&2; exit 99; }\nexec /bin/sh -c "$4"\n', { mode: 0o755 });
    Object.defineProperty(process, 'platform', { value: 'win32' });
    process.env.ComSpec = fakeCmd;
    process.env.PATH = `${binDir}${path.delimiter}${saved.PATH}`; // custom PATH location, path contains spaces
    process.env.FAKE_GLOBAL_ROOT = globalRoot;
  });
  afterEach(() => {
    Object.defineProperty(process, 'platform', realPlatform);
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('preflight finds npm on a custom PATH containing spaces', async () => {
    writeNpm('echo 10.9.2');
    const meta = path.join(root, 'proj', '.claude', 'ukit', '.ukit');
    fs.mkdirSync(meta, { recursive: true });
    fs.writeFileSync(path.join(meta, 'install.json'), JSON.stringify({ version: 1, files: {} }));
    const r = await preflightUpdate({ projectRoot: path.join(root, 'proj') });
    expect(r.problems.filter((p) => /npm/.test(p))).toEqual([]);
  });

  it('preflight reports missing npm precisely instead of a bare ENOENT', async () => {
    process.env.PATH = '/nonexistent-only';
    const r = await preflightUpdate({ projectRoot: root });
    expect(r.ok).toBe(false);
    expect(r.problems.join('\n')).toMatch(/npm is not runnable \(exit 127/);
  });

  it('preflight surfaces a nonzero npm exit with its first stderr line', async () => {
    writeNpm('echo "npm ERR! broken install" >&2; exit 3');
    const r = await preflightUpdate({ projectRoot: root });
    expect(r.problems.join('\n')).toMatch(/npm is not runnable \(exit 3: npm ERR! broken install\)/);
  });

  it('preflight reports an npm timeout (killed, not hung)', async () => {
    writeNpm('sleep 30');
    const { spawnSync } = await import('node:child_process');
    const r = await preflightUpdate({ projectRoot: root, spawnSync: (c, a, o) => spawnSync(c, a, { ...o, timeout: 300 }) });
    expect(r.problems.join('\n')).toMatch(/npm is not runnable \(.*ETIMEDOUT/);
  });

  it('updateUkit runs the real install command line through the cmd contract (after a green preflight)', () => {
    writeNpm('echo "$@" > "$FAKE_GLOBAL_ROOT/../install-args.txt"');
    const result = updateUkit();
    expect(result.status).toBe(0);
    expect(fs.readFileSync(path.join(globalRoot, '..', 'install-args.txt'), 'utf8').trim()).toBe(`install -g ${UKIT_PACKAGE_NAME}`);
  });

  it('updateUkit surfaces a nonzero npm exit', () => {
    writeNpm('exit 7');
    expect(() => updateUkit()).toThrow(/exited with code 7/);
  });

  it('post-update version verification reads the version of the package npm just installed', () => {
    writeNpm('echo "$FAKE_GLOBAL_ROOT"');
    expect(readInstalledGlobalVersion()).toBe('9.9.9');
  });
});

describe('POSIX behaviour is unchanged', () => {
  it('on this host spawnNpm calls npm directly with no shell options', () => {
    if (process.platform === 'win32') return;
    const spawnSync = vi.fn().mockReturnValue({ status: 0 });
    spawnNpm(['root', '-g'], { timeout: 1 }, { spawnSync });
    expect(spawnSync).toHaveBeenCalledWith('npm', ['root', '-g'], { timeout: 1 });
  });
});
