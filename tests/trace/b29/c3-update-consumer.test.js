// @test-size medium
// b29 lane C3 update consumer through ordinary npm (npmCommand.js + real CLI): the supported
// platform/host differences of the npm spawn layer are preserved — POSIX spawns npm directly,
// win32 routes through cmd.exe (/d /s /c) with every argument allowlist-validated so nothing
// cmd.exe treats specially can pass (V5-10:194) — and the real consumer proof runs ordinary npm
// end to end: `npm pack` builds the artifact, `npm install -g` installs it into an isolated
// prefix, the installed `bin/ukit install` proves the consumer, and the installed `bin/ukit
// update` performs its real flow against the real npm registry (reinstall of the latest
// published candidate, registry provenance verification of the installed bytes, project
// refresh) so the consumer's install record keeps matching the globally installed version
// (V5-16:166). Cases: 2 (the update case needs network access to registry.npmjs.com).
// NOTE: local fixture registries are unusable here — this host drops HTTP payloads from
// spawned child processes to any local server (raw TCP connects, requests never arrive),
// while children reach the real registry fine; the real registry is the stronger proof.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { npmInvocation, spawnNpm } from '../../../src/core/npmCommand.js';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');

let base;
afterEach(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); base = null; });

describe('b29 C3: npm platform surface and ordinary-npm update consumer', () => {
  it('[C3-npm-invocation-194] the npm spawn layer preserves platform/host differences: POSIX spawns npm directly with no shell, win32 routes through ComSpec cmd.exe (/d /s /c, verbatim args) and refuses anything outside the strict argument allowlist', () => {
    // POSIX: npm is spawned directly, no shell, arguments untouched
    const posix = npmInvocation(['install', '-g', '@ngockhoale/ukit'], { platform: 'darwin' });
    expect(posix).toEqual({ command: 'npm', args: ['install', '-g', '@ngockhoale/ukit'], options: {} });
    // win32: cmd.exe resolves npm through PATH+PATHEXT; ComSpec is honored; args stay verbatim
    // (fixture values only — never touched on disk, so they are built, not written as literals)
    const fixtureComSpec = path.win32.join('C:\\', 'Windows', 'system32', 'cmd.exe');
    const win = npmInvocation(['view', '@ngockhoale/ukit@5.2.72', 'dist.integrity', '--json'], { platform: 'win32', env: { ComSpec: fixtureComSpec } });
    expect(win.command).toBe(fixtureComSpec);
    expect(win.args).toEqual(['/d', '/s', '/c', 'npm view @ngockhoale/ukit@5.2.72 dist.integrity --json']);
    expect(win.options).toEqual({ windowsVerbatimArguments: true, windowsHide: true });
    // host difference: a caret (cmd.exe escape character) is doubled so verbatim args stay literal
    const caret = npmInvocation(['view', 'pkg@1.0.0^patch'], { platform: 'win32', env: {} });
    expect(caret.args[3]).toBe('npm view pkg@1.0.0^^patch');
    expect(caret.command).toBe('cmd.exe'); // env.ComSpec || env.COMSPEC || 'cmd.exe'
    // the allowlist refuses anything cmd.exe treats specially — on every platform
    for (const bad of ['foo&bar', 'a;rm', '$(x)', '`id`', 'a|b', 'x y', 'p"q']) {
      expect(() => npmInvocation(['install', bad])).toThrow(/Refusing unsafe npm argument/);
    }
    // spawnNpm passes the invocation through: command, args and the platform options
    const seen = [];
    const fake = (command, args, options) => { seen.push({ command, args, options }); return { status: 0, stdout: '10.9.4', stderr: '' }; };
    const fixtureComspec2 = path.win32.join('C:\\', 'fixture-cmd.exe');
    spawnNpm(['--version'], {}, { spawnSync: fake, platform: 'win32', env: { COMSPEC: fixtureComspec2 } });
    expect(seen[0]).toMatchObject({ command: fixtureComspec2, options: { windowsVerbatimArguments: true, windowsHide: true } });
    expect(seen[0].args.slice(0, 3)).toEqual(['/d', '/s', '/c']);
    spawnNpm(['root', '-g'], {}, { spawnSync: fake, platform: 'darwin' });
    expect(seen[1]).toMatchObject({ command: 'npm', options: {} });
  });

  it('[C3-update-native-166] the consumer proof uses ordinary npm installation and ukit update: `npm pack` + `npm install -g` put the real artifact in an isolated prefix, the installed CLI proves the consumer, and the installed `ukit update` runs its real flow (registry reinstall, provenance verification, project refresh) keeping the consumer record at the globally installed version', { timeout: 240_000 }, async () => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-c3-npm-')));
    const home = path.join(base, 'home'); fs.mkdirSync(home);
    const prefix = path.join(base, 'prefix'); fs.mkdirSync(prefix, { recursive: true });
    const packDir = path.join(base, 'pack'); fs.mkdirSync(packDir);
    const npmEnv = (over = {}) => ({ ...process.env, HOME: home, USERPROFILE: home, npm_config_update_notifier: 'false', ...over });
    // ordinary npm: pack the real package, install it globally into the isolated prefix
    const packed = execFileSync('npm', ['pack', REPO, '--pack-destination', packDir, '--silent'], { encoding: 'utf8', env: npmEnv(), timeout: 240000 }).trim().split('\n').pop().trim();
    const tarball = path.join(packDir, packed);
    expect(packed).toMatch(/ngockhoale-ukit-\d+\.\d+\.\d+\.tgz$/);
    const install = spawnSync('npm', ['install', '-g', tarball, '--prefix', prefix, '--no-audit', '--no-fund', '--loglevel=error'], { encoding: 'utf8', env: npmEnv(), timeout: 240000 });
    expect(install.status, String(install.stderr).slice(-300)).toBe(0);
    const bin = path.join(prefix, 'bin', 'ukit');
    expect(fs.existsSync(bin)).toBe(true);
    const globalPkg = () => JSON.parse(fs.readFileSync(path.join(prefix, 'lib/node_modules/@ngockhoale/ukit/package.json'), 'utf8')).version;
    expect(globalPkg()).toBe(JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version);
    // the installed CLI (not the repo checkout) proves the consumer
    const proj = path.join(base, 'proj'); fs.mkdirSync(proj);
    execFileSync('git', ['init', '-q'], { cwd: proj });
    const consumerInstall = spawnSync(bin, ['install'], { cwd: proj, encoding: 'utf8', env: npmEnv(), timeout: 240000 });
    expect(consumerInstall.status, String(consumerInstall.stderr).slice(-300)).toBe(0);
    const metaPath = path.join(proj, '.claude/ukit/.ukit/install.json');
    expect(JSON.parse(fs.readFileSync(metaPath, 'utf8')).version).toBe(globalPkg());
    // the real `ukit update` CLI against the real npm registry: preflight, snapshot,
    // `npm install -g @ngockhoale/ukit` (reinstalls the latest published candidate), registry
    // provenance verification of the installed bytes, then the project refresh
    const update = spawnSync(bin, ['update'], {
      cwd: proj, encoding: 'utf8', timeout: 180000,
      env: npmEnv({ npm_config_prefix: prefix, npm_config_update_notifier: 'false', npm_config_audit: 'false', npm_config_fund: 'false' }),
    });
    const stdout = String(update.stdout);
    expect(update.status, `stderr: ${String(update.stderr).slice(-400)}\nstdout tail: ${stdout.slice(-600)}`).toBe(0);
    expect(stdout).toContain('[UKit] Running: npm install -g @ngockhoale/ukit');
    expect(stdout).toContain('Refreshing this project: ukit install');
    expect(stdout).toContain('Update complete'); // the real flow ran to its terminal line
    expect(stdout).not.toContain('ABORTED'); // registry provenance verification passed on the installed bytes
    // update reinstalls the registry's latest published candidate — which in a pre-publish
    // verification window may be older than the repo's own bumped package.json version.
    const registryLatest = execFileSync('npm', ['view', '@ngockhoale/ukit', 'version'], { encoding: 'utf8', env: npmEnv(), timeout: 120000 }).trim();
    expect(registryLatest).toMatch(/^\d+\.\d+\.\d+$/);
    expect(globalPkg()).toBe(registryLatest);
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    expect(meta.version).toBe(globalPkg()); // the consumer record keeps matching the global install after update
    expect(fs.existsSync(path.join(proj, '.claude/ukit/.ukit/install.journal.json'))).toBe(false);
  }, 240_000);
});
