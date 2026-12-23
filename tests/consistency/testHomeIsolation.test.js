import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  TEST_HOME_ENV,
  TEST_HOME_REAL_ENV,
  TEST_HOME_ROOT_ENV,
  assertIsolatedTestHome,
  buildIsolatedEnv,
  ensureIsolatedTestHome,
  reuseRustToolchains,
  looksIsolated,
} from '../helpers/testHomeIsolation.mjs';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { buildPathConfig } from '../../src/core/paths.js';

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-home-iso-'));
});

afterEach(async () => {
  // maxRetries absorbs transient EBUSY/ENOTEMPTY on Windows while a just-exited
  // child process still holds a handle on its cwd.
  await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const realHome = () => process.env[TEST_HOME_REAL_ENV];

async function sha256OrNothing(filePath) {
  try {
    const { stdout } = await execFileAsync('shasum', ['-a', '256', filePath]);
    return stdout.trim();
  } catch {
    return null;
  }
}

describe('P0 test-home isolation', () => {
  it('runs every vitest worker with an isolated temp HOME (guard active)', () => {
    const home = assertIsolatedTestHome();
    expect(looksIsolated(home)).toBe(true);
    expect(looksIsolated(os.homedir())).toBe(true);
    expect(home).not.toBe(realHome());
    expect(process.env[TEST_HOME_ENV]).toBe(home);
  });

  it('creates the per-file HOME inside the per-run root that globalSetup removes (no tmpdir leak)', () => {
    const root = process.env[TEST_HOME_ROOT_ENV];
    expect(root && looksIsolated(root)).toBe(true);
    expect(path.dirname(assertIsolatedTestHome())).toBe(root);
  });

  it('spawns child processes that inherit the isolated HOME', async () => {
    const { stdout } = await execFileAsync(process.execPath, [
      '-e',
      `process.stdout.write(process.env.HOME + '|' + (process.env.${TEST_HOME_ENV} ?? ''))`,
    ]);
    const [childHome, childMarker] = stdout.split('|');
    expect(childHome).toBe(assertIsolatedTestHome());
    expect(childMarker).toBe(assertIsolatedTestHome());
  });

  it('children reuse the worker HOME; fresh processes create fresh HOMEs', async () => {
    const again = ensureIsolatedTestHome();
    expect(again.home).toBe(assertIsolatedTestHome());
    expect(again.created).toBe(false);

    const inherited = await execFileAsync(process.execPath, [
      '-e',
      'process.stdout.write(process.env.HOME)',
    ]);
    expect(inherited.stdout).toBe(assertIsolatedTestHome());

    const helperUrl = pathToFileURL(
      path.join(PACKAGE_ROOT, 'tests/helpers/testHomeIsolation.mjs'),
    ).href;
    const freshHomes = new Set();
    for (let i = 0; i < 2; i++) {
      const { stdout } = await execFileAsync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import {ensureIsolatedTestHome} from ${JSON.stringify(helperUrl)}; process.stdout.write(ensureIsolatedTestHome().home)`,
        ],
        { env: { ...process.env, [TEST_HOME_ENV]: '', [TEST_HOME_REAL_ENV]: '' } },
      );
      freshHomes.add(stdout);
    }
    expect(freshHomes.size).toBe(2);
  });

  it('fails closed when HOME is missing, real, or outside tmp', async () => {
    expect(() => assertIsolatedTestHome({ env: {} })).toThrow(/HOME is unset/);
    expect(() =>
      assertIsolatedTestHome({ env: { HOME: realHome(), [TEST_HOME_REAL_ENV]: realHome() } }),
    ).toThrow(/real user home/);
    expect(() => assertIsolatedTestHome({ env: { HOME: '/Users/someone' } })).toThrow(/not a temp dir/);
    const sample = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-test-home-'));
    // Full per-platform var set: win32 also requires USERPROFILE/APPDATA/LOCALAPPDATA.
    expect(() => assertIsolatedTestHome({ env: buildIsolatedEnv(sample) })).not.toThrow();
  });

  it('the real installer seeds install.json + registry in the isolated HOME and never in the real one', async () => {
    const projectDir = path.join(tmpDir, 'project');
    await fs.mkdir(projectDir, { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ name: 'home-iso-app', version: '0.0.0' }),
    );

    const realInstallJson = path.join(realHome(), '.ukit', 'install.json');
    const before = await sha256OrNothing(realInstallJson);

    await execFileAsync(process.execPath, [path.join(PACKAGE_ROOT, 'bin', 'ukit'), 'install'], {
      cwd: projectDir,
      timeout: 180_000,
    });

    const home = assertIsolatedTestHome();
    const installJson = JSON.parse(await fs.readFile(path.join(home, '.ukit', 'install.json'), 'utf8'));
    expect(installJson.tool).toBe('ukit');
    expect(installJson.seededAt).toBeTruthy();
    await expect(
      fs.access(path.join(home, '.ukit', 'storage', 'projects', 'registry.json')),
    ).resolves.toBeUndefined();

    expect(await sha256OrNothing(realInstallJson)).toBe(before);
    // The installer child gets 180s; the test budget must cover it (the 15s default
    // timed out on the slower Windows runner and left the child holding the cwd).
  }, 200_000);

  it('a pipeline call without homeDir (the P0 root-cause pattern) writes the user layer into the isolated HOME only', async () => {
    const projectDir = path.join(tmpDir, 'installed');
    await fs.mkdir(projectDir, { recursive: true });
    const realInstallJson = path.join(realHome(), '.ukit', 'install.json');
    const before = await sha256OrNothing(realInstallJson);

    await runInstallPipeline({
      packageVersion: '0.0.0-test',
      pathConfig: buildPathConfig({ packageRoot: PACKAGE_ROOT, projectRoot: projectDir }),
      dryRun: false,
    });

    const installJson = JSON.parse(
      await fs.readFile(path.join(assertIsolatedTestHome(), '.ukit', 'install.json'), 'utf8'),
    );
    expect(installJson.version).toBe('0.0.0-test');
    expect(await sha256OrNothing(realInstallJson)).toBe(before);
  });

  it('reuses the installed Rust toolchains instead of letting rustup download one per test home', async () => {
    const realHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rustup-'));
    const without = {};
    reuseRustToolchains(without, realHome);
    expect(without).toEqual({});

    await fs.mkdir(path.join(realHome, '.rustup', 'toolchains'), { recursive: true });
    const env = {};
    reuseRustToolchains(env, realHome);
    expect(env).toEqual({ RUSTUP_HOME: path.join(realHome, '.rustup') });

    const owned = { RUSTUP_HOME: '/custom/rustup' };
    reuseRustToolchains(owned, realHome);
    expect(owned.RUSTUP_HOME).toBe('/custom/rustup');
    await fs.rm(realHome, { recursive: true, force: true });
  });
});
