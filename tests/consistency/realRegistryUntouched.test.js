import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { TEST_HOME_REAL_ENV, assertIsolatedTestHome } from '../helpers/testHomeIsolation.mjs';

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const stat = (p) => {
  try { const s = fs.statSync(p); return `${s.size}:${s.mtimeMs}`; } catch { return 'absent'; }
};

const registryOf = (home) => path.join(home, '.ukit', 'storage', 'projects', 'registry.json');

// Detection-logic proof (never touches the real ~/.ukit): a child that DOES resolve a
// different HOME (isolation bypassed) writes that HOME's registry, and the same stat
// snapshot used below sees the change. Guards against the guard silently going blind.
describe('registry guard detection logic (temp stand-in)', () => {
  it('flags a child install that bypasses isolation and writes a stand-in "real" registry', async () => {
    const standIn = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-reg-standin-'));
    const project = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-reg-standin-proj-'));
    try {
      const watched = registryOf(standIn);
      const before = stat(watched);
      expect(before).toBe('absent');
      await fsp.writeFile(path.join(project, 'package.json'), JSON.stringify({ name: 'standin', version: '0.0.0' }));
      await execFileAsync(process.execPath, [path.join(PACKAGE_ROOT, 'bin', 'ukit'), 'install'], {
        cwd: project,
        timeout: 180_000,
        env: { ...process.env, HOME: standIn, USERPROFILE: standIn, UKIT_TEST_HOME: standIn },
      });
      expect(stat(watched)).not.toBe(before);
    } finally {
      await fsp.rm(standIn, { recursive: true, force: true });
      await fsp.rm(project, { recursive: true, force: true });
    }
  }, 200_000);
});

// Registry pollution regression: a spawned `ukit install` (child process) must register the
// temp project in the isolated HOME's registry and never touch the real ~/.ukit registry.
describe('real project registry is never reached by test runs', () => {
  it('child-process install writes only the isolated registry', async () => {
    // Red-proof switch (maintainers only): UKIT_REG_GUARD_PROVE_RED=1 makes the test create its own
    // temp dir, run the child with that dir as HOME and watch it as the "real" home, i.e.
    // deliberately broken isolation. The test must then FAIL. The dir is removed in `finally`.
    const proveRed = process.env.UKIT_REG_GUARD_PROVE_RED
      ? await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-reg-red-'))
      : null;
    const realHome = proveRed || process.env[TEST_HOME_REAL_ENV];
    expect(realHome).toBeTruthy();
    const realRegistry = path.join(realHome, '.ukit', 'storage', 'projects', 'registry.json');
    const before = stat(realRegistry);

    const project = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-reg-guard-'));
    try {
      await fsp.writeFile(path.join(project, 'package.json'), JSON.stringify({ name: 'reg-guard', version: '0.0.0' }));
      await execFileAsync(process.execPath, [path.join(PACKAGE_ROOT, 'bin', 'ukit'), 'install'], {
        cwd: project, timeout: 180_000,
        ...(proveRed ? { env: { ...process.env, HOME: proveRed, USERPROFILE: proveRed, UKIT_TEST_HOME: proveRed } } : {}),
      });
      expect(stat(realRegistry)).toBe(before);
      const isolated = path.join(assertIsolatedTestHome(), '.ukit', 'storage', 'projects', 'registry.json');
      expect(fs.existsSync(isolated)).toBe(true);
      expect(isolated).not.toBe(realRegistry);
    } finally {
      await fsp.rm(project, { recursive: true, force: true });
      if (proveRed) await fsp.rm(proveRed, { recursive: true, force: true });
    }
  }, 200_000);
});
