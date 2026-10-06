import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  updateUkit,
  hasUkitInstalled,
  resolveGlobalUkitBin,
  readInstalledGlobalVersion,
  runInstallAfterUpdate,
  UKIT_PACKAGE_NAME,
} from '../../src/core/update.js';

describe('updateUkit', () => {
  it('runs npm install -g @ngockhoale/ukit', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: 0, error: null });

    updateUkit({ spawnSync });

    expect(spawnSync).toHaveBeenCalledWith(
      'npm',
      ['install', '-g', UKIT_PACKAGE_NAME],
      expect.objectContaining({ stdio: 'inherit' }),
    );
  });

  it('throws when the child process fails to spawn', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: null, error: new Error('ENOENT') });

    expect(() => updateUkit({ spawnSync })).toThrow('Failed to run npm install -g');
  });

  it('throws when npm exits with a non-zero status', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: 1, error: null });

    expect(() => updateUkit({ spawnSync })).toThrow('exited with code 1');
  });

  // BUG-C21-12: a wedged npm must never block `ukit update` forever — every
  // spawnSync call site carries an explicit, documented timeout.
  it('passes an explicit timeout to npm install -g', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: 0, error: null });

    updateUkit({ spawnSync });

    const options = spawnSync.mock.calls[0][2];
    expect(typeof options.timeout).toBe('number');
    expect(options.timeout).toBeGreaterThan(0);
  });

  it('surfaces a wedged npm as an actionable error instead of hanging', () => {
    const timeoutError = Object.assign(new Error('spawnSync npm ETIMEDOUT'), { code: 'ETIMEDOUT' });
    const spawnSync = vi.fn().mockReturnValue({ status: null, error: timeoutError });

    expect(() => updateUkit({ spawnSync })).toThrow(/Failed to run npm install -g.*ETIMEDOUT/);
  });
});

describe('auto-install after update', () => {
  let sandbox;
  let globalRoot;

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-update-'));
    globalRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-globalroot-'));
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
    fs.rmSync(globalRoot, { recursive: true, force: true });
  });

  /** Lay down a fake globally installed package so resolveGlobalUkitBin finds a real file. */
  function createGlobalBin() {
    const binDir = path.join(globalRoot, ...UKIT_PACKAGE_NAME.split('/'), 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const binPath = path.join(binDir, 'ukit');
    fs.writeFileSync(binPath, '#!/usr/bin/env node\n');
    return binPath;
  }

  function npmRootSpawn() {
    return vi.fn().mockReturnValue({ status: 0, error: null, stdout: `${globalRoot}\n` });
  }

  describe('hasUkitInstalled', () => {
    it('is false for a directory with no UKit files', () => {
      expect(hasUkitInstalled(sandbox)).toBe(false);
    });

    // FR-015 (W2-C1): only UKit-specific state marks a project as installed.
    // A plain Claude Code repo (.claude/ + CLAUDE.md) or a Codex setup must
    // never be mistaken for a UKit install — `ukit update` would otherwise
    // scaffold into a directory UKit never touched.
    it.each(['.ukit', '.claude/ukit'])('is true when %s exists', (marker) => {
      fs.mkdirSync(path.join(sandbox, marker), { recursive: true });
      expect(hasUkitInstalled(sandbox)).toBe(true);
    });

    it.each(['.claude', '.codex'])('is false when only %s/ exists', (marker) => {
      fs.mkdirSync(path.join(sandbox, marker));
      expect(hasUkitInstalled(sandbox)).toBe(false);
    });

    it.each(['CLAUDE.md', 'AGENTS.md'])('is false when only %s exists', (marker) => {
      fs.writeFileSync(path.join(sandbox, marker), '');
      expect(hasUkitInstalled(sandbox)).toBe(false);
    });

    it('is true when install.json exists (metadata without storage root)', () => {
      fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', '.ukit'), { recursive: true });
      fs.writeFileSync(path.join(sandbox, '.claude', 'ukit', '.ukit', 'install.json'), '{}');
      expect(hasUkitInstalled(sandbox)).toBe(true);
    });
  });

  describe('resolveGlobalUkitBin', () => {
    it('resolves bin/ukit under `npm root -g`', () => {
      const expected = createGlobalBin();
      expect(resolveGlobalUkitBin({ spawnSync: npmRootSpawn() })).toBe(expected);
    });

    it('returns null when the resolved bin does not exist', () => {
      expect(resolveGlobalUkitBin({ spawnSync: npmRootSpawn() })).toBeNull();
    });

    it('returns null when `npm root -g` fails', () => {
      const spawnSync = vi.fn().mockReturnValue({ status: 1, error: null, stdout: '' });
      expect(resolveGlobalUkitBin({ spawnSync })).toBeNull();
    });

    it('passes an explicit timeout to `npm root -g` (BUG-C21-12)', () => {
      createGlobalBin();
      const spawnSync = npmRootSpawn();

      resolveGlobalUkitBin({ spawnSync });

      const options = spawnSync.mock.calls[0][2];
      expect(typeof options.timeout).toBe('number');
      expect(options.timeout).toBeGreaterThan(0);
    });
  });

  describe('runInstallAfterUpdate', () => {
    it('refuses to scaffold a directory that is not a UKit project', () => {
      const spawnSync = vi.fn();
      const result = runInstallAfterUpdate({ projectRoot: sandbox, spawnSync });

      expect(result).toEqual({ ran: false, reason: 'not-a-ukit-project' });
      expect(spawnSync).not.toHaveBeenCalled();
    });

    it('spawns the NEWLY installed global bin as a child process', () => {
      // Critical: after `npm install -g` this process still holds the OLD code, so an
      // in-process install would redeploy the OLD templates and defeat the update.
      fs.mkdirSync(path.join(sandbox, '.ukit'));
      const binPath = createGlobalBin();
      const spawnSync = vi.fn()
        .mockReturnValueOnce({ status: 0, error: null, stdout: `${globalRoot}\n` })
        .mockReturnValueOnce({ status: 0, error: null });

      const result = runInstallAfterUpdate({
        projectRoot: sandbox,
        spawnSync,
        execPath: '/usr/bin/node',
      });

      expect(result).toEqual({ ran: true, reason: null });
      expect(spawnSync).toHaveBeenLastCalledWith(
        '/usr/bin/node',
        [binPath, 'install'],
        expect.objectContaining({ cwd: sandbox, stdio: 'inherit' }),
      );
    });

    it('passes an explicit timeout to the reinstall child (BUG-C21-12)', () => {
      fs.mkdirSync(path.join(sandbox, '.ukit'));
      createGlobalBin();
      const spawnSync = vi.fn()
        .mockReturnValueOnce({ status: 0, error: null, stdout: `${globalRoot}\n` })
        .mockReturnValueOnce({ status: 0, error: null });

      runInstallAfterUpdate({ projectRoot: sandbox, spawnSync, execPath: '/usr/bin/node' });

      const options = spawnSync.mock.calls[1][2];
      expect(typeof options.timeout).toBe('number');
      expect(options.timeout).toBeGreaterThan(0);
    });

    it('reports a non-zero install exit instead of claiming success', () => {
      fs.mkdirSync(path.join(sandbox, '.ukit'));
      createGlobalBin();
      const spawnSync = vi.fn()
        .mockReturnValueOnce({ status: 0, error: null, stdout: `${globalRoot}\n` })
        .mockReturnValueOnce({ status: 1, error: null });

      expect(runInstallAfterUpdate({ projectRoot: sandbox, spawnSync }))
        .toEqual({ ran: false, reason: 'install-exited-1' });
    });

    it('reports a spawn failure instead of claiming success', () => {
      fs.mkdirSync(path.join(sandbox, '.ukit'));
      createGlobalBin();
      const spawnSync = vi.fn()
        .mockReturnValueOnce({ status: 0, error: null, stdout: `${globalRoot}\n` })
        .mockReturnValueOnce({ status: null, error: new Error('ENOENT') });

      const result = runInstallAfterUpdate({ projectRoot: sandbox, spawnSync });
      expect(result.ran).toBe(false);
      expect(result.reason).toMatch(/install-failed: ENOENT/);
    });

    it('reports when the global bin cannot be located', () => {
      fs.mkdirSync(path.join(sandbox, '.ukit'));
      const spawnSync = vi.fn().mockReturnValue({ status: 0, error: null, stdout: `${globalRoot}\n` });

      expect(runInstallAfterUpdate({ projectRoot: sandbox, spawnSync }))
        .toEqual({ ran: false, reason: 'global-bin-not-found' });
    });
  });
});

describe('readInstalledGlobalVersion', () => {
  it('reads the version from the freshly installed global package.json', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-gv-'));
    const pkgDir = path.join(root, ...UKIT_PACKAGE_NAME.split('/'));
    fs.mkdirSync(path.join(pkgDir, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'bin', 'ukit'), '');
    fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ version: '7.8.9' }));
    const spawnSync = vi.fn().mockReturnValue({ status: 0, stdout: `${root}\n` });
    expect(readInstalledGlobalVersion({ spawnSync })).toBe('7.8.9');
  });

  it('returns null (never throws) when npm root fails', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: 1, stdout: '' });
    expect(readInstalledGlobalVersion({ spawnSync })).toBeNull();
  });
});
