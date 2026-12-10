import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  UKIT_PACKAGE_NAME, NPM_INSTALL_TIMEOUT_MS, NPM_QUERY_TIMEOUT_MS, updateUkit, rollbackGlobalPackage, isPublishedVersion,
  resolveGlobalUkitBin, runInstallAfterUpdate, runAdvisorRefreshAfterUpdate, verifyInstalledPackage,
} from '../../src/core/update.js';
import { preflightUpdate, createUpdateSnapshot, restoreUpdateSnapshot, SNAPSHOT_KEEP } from '../../src/core/updateSafety.js';
import { journalPathFor } from '../../src/core/installJournal.js';
import { npmInvocation } from '../../src/core/npmCommand.js';

// Upgrade graph seams of `ukit update`: the real package and updater calls, the state locations,
// stored data the updater depends on, the intended binary, recovery to one runtime and honest
// verification status.
let tmp; let proj; let globalRoot;
const META = '.claude/ukit/.ukit/install.json';
const SNAPS = '.claude/ukit/.ukit/update-snapshots';
const put = (rel, c) => { const a = path.join(proj, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); return a; };
const read = (rel) => fs.readFileSync(path.join(proj, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(proj, rel));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w44-upd-'));
  proj = path.join(tmp, 'proj');
  globalRoot = path.join(tmp, 'global', 'node_modules');
  fs.mkdirSync(proj, { recursive: true });
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function npm({ root = () => ({ status: 0, stdout: `${globalRoot}\n` }), view = () => ({ status: 1, stdout: '' }), other = () => ({ status: 0, stdout: '' }) } = {}) {
  const calls = [];
  const fn = vi.fn((cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    if (args[0] === 'root') return root();
    if (args[0] === 'view') return view(args);
    return other(cmd, args, opts);
  });
  fn.calls = calls;
  return fn;
}
function writeGlobal(version, name = UKIT_PACKAGE_NAME) {
  const dir = path.join(globalRoot, '@ngockhoale', 'ukit');
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bin', 'ukit'), '#!/usr/bin/env node\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
  return dir;
}

describe('real package names, updater calls and platform support', () => {
  // V5-11 #43
  it('update installs the unpinned package so npm resolves the latest dist-tag, rollback pins the exact previous version, both bounded by a hard kill timeout', () => {
    const n = npm();
    updateUkit({ spawnSync: n });
    rollbackGlobalPackage('4.2.0', { spawnSync: n });
    expect(n.calls.map((c) => c.args)).toEqual([
      ['install', '-g', '@ngockhoale/ukit'],
      ['install', '-g', '@ngockhoale/ukit@4.2.0'],
    ]);
    for (const c of n.calls) expect(c.opts).toMatchObject({ timeout: NPM_INSTALL_TIMEOUT_MS, killSignal: 'SIGKILL' });
    expect(UKIT_PACKAGE_NAME).toBe('@ngockhoale/ukit');
  });

  // V5-11 #43
  it('a failed npm install is raised with the package name and exit code and a failed rollback is reported, never claimed', () => {
    const n = npm({ other: () => ({ status: 7 }) });
    expect(() => updateUkit({ spawnSync: n })).toThrow('npm install -g @ngockhoale/ukit exited with code 7');
    expect(rollbackGlobalPackage('4.2.0', { spawnSync: n })).toEqual({ ok: false, reason: 'npm exited with code 7' });
  });

  // V5-11 #43
  it('a version is treated as published only when the registry npm uses echoes that exact semver back', () => {
    const n = npm({ view: (args) => ({ status: 0, stdout: `${args[1].split('@').pop()}\n` }) });
    expect(isPublishedVersion('4.2.0', { spawnSync: n })).toBe(true);
    expect(n.calls[0].args).toEqual(['view', '@ngockhoale/ukit@4.2.0', 'version']);
    expect(isPublishedVersion('latest', { spawnSync: n })).toBe(false);
    expect(isPublishedVersion('4.2.0;rm', { spawnSync: n })).toBe(false);
    expect(n.calls.length).toBe(1);
    expect(isPublishedVersion('4.2.0', { spawnSync: npm({ view: () => ({ status: 0, stdout: '4.2.1\n' }) }) })).toBe(false);
  });

  // V5-11 #133
  it('npm is spawned directly on POSIX and through cmd.exe on Windows, and unsafe arguments are refused on both', () => {
    expect(npmInvocation(['install', '-g', '@ngockhoale/ukit'], { platform: 'linux' })).toEqual({ command: 'npm', args: ['install', '-g', '@ngockhoale/ukit'], options: {} });
    const win = npmInvocation(['install', '-g', '@ngockhoale/ukit@^4'], { platform: 'win32', env: { ComSpec: 'C:' + '\\Windows\\cmd.exe' } });
    expect(win.command).toBe('C:' + '\\Windows\\cmd.exe');
    expect(win.args).toEqual(['/d', '/s', '/c', 'npm install -g @ngockhoale/ukit@^^4']);
    expect(win.options).toEqual({ windowsVerbatimArguments: true, windowsHide: true });
    for (const platform of ['linux', 'win32']) expect(() => npmInvocation(['view', 'x&calc'], { platform })).toThrow(/unsafe npm argument/);
  });
});

describe('state locations and stored data the updater depends on', () => {
  // V5-11 #44
  it('snapshots live under the install metadata directory, the journal sits next to install.json, and only the newest snapshots are kept', async () => {
    put(META, JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
    expect(journalPathFor(path.join(proj, META))).toBe(path.join(proj, '.claude/ukit/.ukit/install.journal.json'));
    for (const now of [1000, 2000, 3000, 4000, 5000]) {
      const { dir } = await createUpdateSnapshot({ projectRoot: proj, now });
      expect(dir).toBe(path.join(proj, SNAPS, String(now)));
    }
    const kept = fs.readdirSync(path.join(proj, SNAPS)).sort();
    expect(kept.length).toBe(SNAPSHOT_KEEP);
    expect(kept).toEqual(['3000', '4000', '5000']);
  });

  // V5-11 #56
  // V5-11 #117
  it('owner settings and both legacy string and current object ledger entries are captured, absent ones recorded as not existing', async () => {
    put(META, JSON.stringify({ tool: 'ukit', version: '3.9.0', files: ['.claude/ukit/legacy.mjs', { p: '.claude/ukit/current.mjs', t: 'runtime' }] }));
    put('.claude/settings.json', '{"model":"opus"}');
    put('.ukit/storage/config.json', '{"autonomy":{"level":"vibecode"}}');
    put('.claude/ukit/legacy.mjs', 'legacy');
    put('.claude/ukit/current.mjs', 'current');
    const { manifest } = await createUpdateSnapshot({ projectRoot: proj, now: 1 });
    const byRel = Object.fromEntries(manifest.files.map((f) => [f.rel, f]));
    for (const rel of ['.claude/settings.json', '.ukit/storage/config.json', '.claude/ukit/legacy.mjs', '.claude/ukit/current.mjs', '.claude/ukit/.ukit/install.json']) {
      expect(byRel[rel]).toMatchObject({ existed: true });
      expect(byRel[rel].sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(byRel['.omp/config.yml']).toEqual({ rel: '.omp/config.yml', existed: false });
    expect(fs.readFileSync(path.join(proj, SNAPS, '1', 'files', '.claude/ukit/legacy.mjs'), 'utf8')).toBe('legacy');
  });

  // V5-11 #54
  it('the snapshot manifest carries the previous global version, time, hashes and modes so another session can restore from disk alone', async () => {
    put(META, JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [{ p: 'bin/tool.sh' }] }));
    const tool = put('bin/tool.sh', '#!/bin/sh\necho hi\n');
    fs.chmodSync(tool, 0o755);
    await createUpdateSnapshot({ projectRoot: proj, previousGlobalVersion: '4.0.0', now: Date.UTC(2026, 0, 2) });
    const dir = path.join(proj, SNAPS, String(Date.UTC(2026, 0, 2)));
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest).toMatchObject({ version: 1, createdAt: '2026-01-02T00:00:00.000Z', previousGlobalVersion: '4.0.0' });
    expect(manifest.files.find((f) => f.rel === 'bin/tool.sh').mode).toBe(0o755);
    fs.writeFileSync(tool, 'broken');
    fs.chmodSync(tool, 0o644);
    const out = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: dir });
    expect(out).toMatchObject({ ok: true, previousGlobalVersion: '4.0.0', mismatches: [], failures: [] });
    expect(read('bin/tool.sh')).toBe('#!/bin/sh\necho hi\n');
    expect(fs.statSync(tool).mode & 0o777).toBe(0o755);
  });

  // V5-11 #484
  it('a ledger entry escaping the project, directly or through a symlinked directory, is never copied, overwritten or deleted', async () => {
    const outside = path.join(tmp, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'owner data');
    fs.symlinkSync(outside, path.join(proj, 'linked'));
    put(META, JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [{ p: '../outside/secret.txt' }, { p: 'linked/secret.txt' }] }));
    const { dir, manifest } = await createUpdateSnapshot({ projectRoot: proj, now: 9 });
    expect(manifest.files.map((f) => f.rel)).not.toContain('linked/secret.txt');
    expect(manifest.files.map((f) => f.rel)).not.toContain('../outside/secret.txt');
    put(META, JSON.stringify({ tool: 'ukit', version: '4.0.1', files: [{ p: 'linked/secret.txt' }, { p: '../outside/secret.txt' }] }));
    await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: dir });
    expect(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8')).toBe('owner data');
  });
});

describe('ready condition, capability changes and the intended binary', () => {
  // V5-11 #55
  it('the update is ready only when npm runs, install metadata parses and the project is writable, each gap named', async () => {
    put(META, JSON.stringify({ tool: 'ukit', version: '4.0.0', files: [] }));
    const ok = npm({ other: () => ({ status: 0, stdout: '10.0.0' }) });
    expect(await preflightUpdate({ projectRoot: proj, spawnSync: ok })).toEqual({ ok: true, problems: [] });
    put(META, '{ nope');
    const bad = npm({ other: () => ({ status: 127, stderr: 'npm: command not found\n' }) });
    const out = await preflightUpdate({ projectRoot: proj, spawnSync: bad });
    expect(out.ok).toBe(false);
    expect(out.problems[0]).toBe('npm is not runnable (exit 127: npm: command not found)');
    expect(out.problems[1]).toMatch(/^install metadata unreadable: Install metadata is corrupt/);
  });

  // V5-11 #50
  it('npm or the installed package disappearing after preflight stops the refresh with a distinct reason and no child spawn', () => {
    put('.ukit/storage/config.json', '{}');
    const timedOut = npm({ root: () => ({ status: null, error: Object.assign(new Error('spawnSync npm ETIMEDOUT'), { code: 'ETIMEDOUT' }) }) });
    expect(runInstallAfterUpdate({ projectRoot: proj, spawnSync: timedOut })).toEqual({ ran: false, reason: 'global-root-query-timeout' });
    const missing = npm();
    expect(runInstallAfterUpdate({ projectRoot: proj, spawnSync: missing })).toEqual({ ran: false, reason: 'global-bin-not-found' });
    for (const n of [timedOut, missing]) expect(n.calls.every((c) => c.args[0] === 'root')).toBe(true);
  });

  // V5-11 #123
  // V5-11 #323
  // V5-11 #48
  // V5-11 #140
  it('the refresh runs the freshly installed global bin in a new Node child in the project, and the advisor refresh only upgrades', () => {
    writeGlobal('5.0.0');
    put('.claude/ukit/marker', '');
    const bin = path.join(globalRoot, '@ngockhoale', 'ukit', 'bin', 'ukit');
    const n = npm({ other: () => ({ status: 0 }) });
    expect(resolveGlobalUkitBin({ spawnSync: n })).toBe(bin);
    expect(runInstallAfterUpdate({ projectRoot: proj, spawnSync: n, execPath: '/node' })).toEqual({ ran: true, reason: null });
    expect(runAdvisorRefreshAfterUpdate({ spawnSync: n, execPath: '/node' })).toEqual({ ran: true, reason: null });
    const children = n.calls.filter((c) => c.cmd === '/node');
    expect(children.map((c) => c.args)).toEqual([[bin, 'install'], [bin, 'advisor', 'install', '--refresh-only']]);
    expect(children[0].opts).toMatchObject({ cwd: proj, timeout: NPM_INSTALL_TIMEOUT_MS });
    expect(children[1].opts).toMatchObject({ timeout: NPM_QUERY_TIMEOUT_MS });
  });
});

describe('recovery leaves one runtime and verification status stays honest', () => {
  // V5-11 #87
  it('after restoring a failed refresh only the predecessor ledger and its files remain active; files the failed run added are gone', async () => {
    put(META, JSON.stringify({ tool: 'ukit', version: '4.0.0', files: ['.claude/ukit/runtime/a.mjs'] }));
    put('.claude/ukit/runtime/a.mjs', 'v4');
    const { dir } = await createUpdateSnapshot({ projectRoot: proj, now: 5 });
    put('.claude/ukit/runtime/a.mjs', 'v5-partial');
    put('.claude/ukit/runtime/b.mjs', 'v5-only');
    put('.claude/ukit/runtime/c.mjs', 'v5-only');
    put(META, JSON.stringify({ tool: 'ukit', version: '5.0.0', files: ['.claude/ukit/runtime/a.mjs', '.claude/ukit/runtime/b.mjs', { p: '.claude/ukit/runtime/c.mjs' }] }));
    const out = await restoreUpdateSnapshot({ projectRoot: proj, snapshotDir: dir });
    expect(out.ok).toBe(true);
    expect(read('.claude/ukit/runtime/a.mjs')).toBe('v4');
    expect(exists('.claude/ukit/runtime/b.mjs')).toBe(false);
    expect(exists('.claude/ukit/runtime/c.mjs')).toBe(false);
    expect(JSON.parse(read(META)).version).toBe('4.0.0');
  });

  // V5-11 #156
  it('offline registry or missing local integrity is reported as unverifiable with the reason, never as ok', () => {
    writeGlobal('5.0.0');
    const offline = verifyInstalledPackage({ spawnSync: npm() });
    expect(offline.status).toBe('unverifiable');
    expect(offline.notes[0]).toMatch(/registry metadata for @ngockhoale\/ukit@5\.0\.0 unavailable/);
    const noLock = verifyInstalledPackage({ spawnSync: npm({ view: () => ({ status: 0, stdout: JSON.stringify({ 'dist.integrity': 'sha512-R' }) }) }) });
    expect(noLock).toEqual({ status: 'unverifiable', problems: [], notes: ['no local tarball integrity recorded by npm — only name/version were verified'] });
  });

  // V5-11 #138
  it('a wrong installed package name or a tarball integrity differing from the registry is a mismatch to reconcile', () => {
    writeGlobal('5.0.0');
    fs.writeFileSync(path.join(globalRoot, '.package-lock.json'), JSON.stringify({ packages: { 'node_modules/@ngockhoale/ukit': { integrity: 'sha512-LOCAL' } } }));
    const view = () => ({ status: 0, stdout: JSON.stringify({ 'dist.integrity': 'sha512-REG' }) });
    expect(verifyInstalledPackage({ spawnSync: npm({ view }) }).problems).toEqual(['tarball integrity mismatch: installed sha512-LOCAL, registry sha512-REG']);
    expect(verifyInstalledPackage({ spawnSync: npm({ view: () => ({ status: 0, stdout: JSON.stringify({ 'dist.integrity': 'sha512-LOCAL' }) }) }) }).status).toBe('ok');
    writeGlobal('5.0.0', 'ukit-impostor');
    const wrong = verifyInstalledPackage({ spawnSync: npm({ view }) });
    expect(wrong.status).toBe('mismatch');
    expect(wrong.problems[0]).toBe('installed package name is "ukit-impostor", expected "@ngockhoale/ukit"');
  });
});
