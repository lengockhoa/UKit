import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  resolveCliLocator,
  selfImproveDue,
  triggerSelfImprove,
} from '../../template_project/.claude/ukit/runtime/self-improve-trigger.mjs';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-si-trigger-'));
});

afterEach(async () => {
  await fsp.rm(tmpDir, { recursive: true, force: true });
});

// Build a fake installed CLI: <pkg>/bin/ukit + <pkg>/package.json named
// @ngockhoale/ukit, then write the locator pointing at it.
async function seedCliLocator(overrides = {}) {
  const pkgDir = path.join(tmpDir, 'fake-ukit-pkg');
  await fsp.mkdir(path.join(pkgDir, 'bin'), { recursive: true });
  await fsp.writeFile(path.join(pkgDir, 'package.json'),
    JSON.stringify({ name: '@ngockhoale/ukit' }));
  const bin = path.join(pkgDir, 'bin', 'ukit');
  await fsp.writeFile(bin, '#!/usr/bin/env node\n');
  const locator = {
    node: process.execPath,
    bin,
    version: '0.0.0',
    writtenAt: new Date().toISOString(),
    ...overrides,
  };
  await fsp.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
  await fsp.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'cli.json'),
    JSON.stringify(locator),
  );
  return locator;
}

describe('resolveCliLocator', () => {
  it('returns node+bin for a valid locator', async () => {
    const locator = await seedCliLocator();
    const resolved = resolveCliLocator(tmpDir);
    expect(resolved).toEqual({ node: locator.node, bin: locator.bin });
  });

  it('rejects missing/corrupt locators', () => {
    expect(resolveCliLocator(tmpDir)).toBeNull();
  });

  it('rejects a locator whose bin is not a ukit bin in a @ngockhoale/ukit package', async () => {
    // bin exists but the package name is forged.
    const pkgDir = path.join(tmpDir, 'evil-pkg');
    await fsp.mkdir(path.join(pkgDir, 'bin'), { recursive: true });
    await fsp.writeFile(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'evil' }));
    const bin = path.join(pkgDir, 'bin', 'ukit');
    await fsp.writeFile(bin, 'x');
    await fsp.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fsp.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cli.json'),
      JSON.stringify({ node: process.execPath, bin }));
    expect(resolveCliLocator(tmpDir)).toBeNull();
  });

  it('rejects a non-node executable and a non-ukit bin name', async () => {
    const locator = await seedCliLocator({ node: '/bin/sh' });
    expect(resolveCliLocator(tmpDir)).toBeNull();
    await seedCliLocator({ node: locator.node, bin: path.join(tmpDir, 'fake-ukit-pkg', 'bin', 'not-ukit') });
    expect(resolveCliLocator(tmpDir)).toBeNull();
  });
});

describe('selfImproveDue', () => {
  it('is due with no stamp, not due inside the interval, due after it', async () => {
    expect(selfImproveDue(tmpDir, 1000)).toBe(true);
    await fsp.mkdir(path.join(tmpDir, '.ukit', 'storage', 'learning'), { recursive: true });
    await fsp.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'learning', 'self-improve.json'),
      JSON.stringify({ lastRunAt: new Date(500).toISOString() }),
    );
    expect(selfImproveDue(tmpDir, 500 + 60_000)).toBe(false);
    expect(selfImproveDue(tmpDir, 500 + 11 * 60 * 1000)).toBe(true);
  });

  it('learning.selfImprove.enabled:false disables the pass', async () => {
    await fsp.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fsp.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ learning: { selfImprove: { enabled: false } } }),
    );
    expect(selfImproveDue(tmpDir)).toBe(false);
  });
});

describe('triggerSelfImprove', () => {
  it('spawns the located CLI detached with --if-due --quiet', async () => {
    await seedCliLocator();
    const calls = [];
    const spawned = triggerSelfImprove({
      projectRoot: tmpDir,
      spawnImpl: (...args) => {
        calls.push(args);
        return { on() {}, unref() {} };
      },
    });
    expect(spawned).toBe(true);
    expect(calls).toHaveLength(1);
    const [cmd, argv, opts] = calls[0];
    expect(argv[1]).toBe('self-improve');
    expect(argv).toContain('--if-due');
    expect(argv).toContain('--quiet');
    expect(opts.detached).toBe(true);
    expect(opts.stdio).toBe('ignore');
    expect(opts.cwd).toBe(tmpDir);
    expect(typeof cmd).toBe('string');
  });

  it('no-ops without a locator and never throws', () => {
    const spawned = triggerSelfImprove({
      projectRoot: tmpDir,
      spawnImpl: () => { throw new Error('nope'); },
    });
    expect(spawned).toBe(false);
    expect(triggerSelfImprove({ projectRoot: '' })).toBe(false);
    expect(triggerSelfImprove({ projectRoot: null })).toBe(false);
  });
});
