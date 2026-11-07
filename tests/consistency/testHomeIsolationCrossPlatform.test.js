import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  TEST_HOME_ENV,
  TEST_HOME_REAL_ENV,
  assertIsolatedTestHome,
  buildIsolatedEnv,
  ensureIsolatedTestHome,
} from '../helpers/testHomeIsolation.mjs';
import { buildUserPaths } from '../../src/core/userPaths.js';
import { resolveSupportDir } from '../../src/core/observability/support/paths.js';

// Cross-platform P0 home isolation.
//
// Evidence levels in this file — do not conflate them:
//   [NATIVE]    runs against the real OS this suite executes on (os.homedir(),
//               real child processes, real filesystem). Only counts as
//               verification for process.platform.
//   [SIMULATED] injects a fake platform + env into the pure helpers. Proves the
//               variable-selection / fail-closed LOGIC for that OS, NOT that the
//               OS behaves that way. Windows and Linux stay STATIC_REVIEW_ONLY
//               until the same suite passes natively in CI on those runners.

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HELPER_URL = pathToFileURL(path.join(PACKAGE_ROOT, 'tests/helpers/testHomeIsolation.mjs')).href;

const realHome = () => process.env[TEST_HOME_REAL_ENV];

function tmpHome(prefix = 'ukit-test-home-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// Env that a correct run would hold for `platform`, backed by a real temp dir.
// Path-valued vars are re-joined with the HOST path module: a simulated win32
// env on a posix host must still point at directories the host can inspect.
function isolatedEnvFor(platform, home = tmpHome()) {
  const vars = buildIsolatedEnv(home, platform);
  if (platform === 'win32' && process.platform !== 'win32') {
    vars.APPDATA = path.join(home, 'AppData', 'Roaming');
    vars.LOCALAPPDATA = path.join(home, 'AppData', 'Local');
    vars.CODEX_HOME = path.join(home, '.codex');
    delete vars.HOMEDRIVE;
    delete vars.HOMEPATH;
  }
  return { ...vars, [TEST_HOME_REAL_ENV]: '/real/home/of/developer' };
}

function treeDigest(root) {
  const hash = crypto.createHash('sha256');
  let files = 0;
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        hash.update(path.relative(root, full)).update(fs.readFileSync(full));
        files += 1;
      }
    }
  };
  walk(root);
  return `${files}:${hash.digest('hex')}`;
}

describe('[SIMULATED] buildIsolatedEnv selects the right variables per OS', () => {
  it('win32 redirects USERPROFILE, HOMEDRIVE/HOMEPATH, APPDATA and LOCALAPPDATA — not just HOME', () => {
    const home = 'C:\\Users\\runner\\AppData\\Local\\Temp\\ukit-test-home-abc';
    const vars = buildIsolatedEnv(home, 'win32');
    expect(vars.HOME).toBe(home);
    expect(vars.USERPROFILE).toBe(home);
    expect(vars.HOMEDRIVE).toBe('C:');
    expect(vars.HOMEPATH).toBe('\\Users\\runner\\AppData\\Local\\Temp\\ukit-test-home-abc');
    expect(vars.APPDATA).toBe(`${home}\\AppData\\Roaming`);
    expect(vars.LOCALAPPDATA).toBe(`${home}\\AppData\\Local`);
    expect(vars.XDG_CONFIG_HOME).toBeUndefined();
  });

  it('win32 with a UNC temp root leaves HOMEDRIVE/HOMEPATH alone instead of writing wrong values', () => {
    const vars = buildIsolatedEnv('\\\\server\\share\\tmp\\ukit-test-home-abc', 'win32');
    expect(vars.USERPROFILE).toBeTruthy();
    expect(vars.HOMEDRIVE).toBeUndefined();
    expect(vars.HOMEPATH).toBeUndefined();
  });

  it('linux redirects the XDG base dirs and XDG_DOCUMENTS_DIR under the throwaway home', () => {
    const vars = buildIsolatedEnv('/tmp/ukit-test-home-abc', 'linux');
    expect(vars).toMatchObject({
      HOME: '/tmp/ukit-test-home-abc',
      XDG_CONFIG_HOME: '/tmp/ukit-test-home-abc/.config',
      XDG_DATA_HOME: '/tmp/ukit-test-home-abc/.local/share',
      XDG_CACHE_HOME: '/tmp/ukit-test-home-abc/.cache',
      XDG_STATE_HOME: '/tmp/ukit-test-home-abc/.local/state',
      XDG_DOCUMENTS_DIR: '/tmp/ukit-test-home-abc/Documents',
    });
    expect(vars.USERPROFILE).toBeUndefined();
  });

  it('darwin only needs HOME (+ CODEX_HOME, which Codex reads instead of ~/.codex)', () => {
    expect(buildIsolatedEnv('/var/folders/x/T/ukit-test-home-abc', 'darwin')).toEqual({
      HOME: '/var/folders/x/T/ukit-test-home-abc',
      CODEX_HOME: '/var/folders/x/T/ukit-test-home-abc/.codex',
    });
  });
});

describe('[SIMULATED] assertIsolatedTestHome fails closed per OS', () => {
  it('accepts a fully isolated env on every simulated platform', () => {
    for (const platform of ['win32', 'darwin', 'linux']) {
      const env = isolatedEnvFor(platform);
      expect(() => assertIsolatedTestHome({ env, platform }), platform).not.toThrow();
    }
  });

  it('REGRESSION: win32 with only HOME isolated but USERPROFILE real is rejected (the HOME-only bug)', () => {
    const env = isolatedEnvFor('win32');
    env.USERPROFILE = 'C:\\Users\\developer';
    expect(() => assertIsolatedTestHome({ env, platform: 'win32' })).toThrow(/USERPROFILE/);
  });

  it('REGRESSION: win32 HOME-only env (no USERPROFILE at all) is rejected', () => {
    const env = { HOME: tmpHome(), [TEST_HOME_REAL_ENV]: '/real' };
    expect(() => assertIsolatedTestHome({ env, platform: 'win32' })).toThrow(/USERPROFILE is unset/);
  });

  it.each(['APPDATA', 'LOCALAPPDATA'])('win32 rejects a real %s', (key) => {
    const env = isolatedEnvFor('win32');
    env[key] = 'C:\\Users\\developer\\AppData\\Roaming';
    expect(() => assertIsolatedTestHome({ env, platform: 'win32' })).toThrow(new RegExp(key));
  });

  it('win32 rejects HOMEDRIVE+HOMEPATH that point outside the temp dir', () => {
    const env = isolatedEnvFor('win32');
    env.HOMEDRIVE = '';
    env.HOMEPATH = path.join(path.parse(os.tmpdir()).root, 'developer-home');
    expect(() => assertIsolatedTestHome({ env, platform: 'win32' })).toThrow(/HOMEDRIVE\+HOMEPATH/);
  });

  it.each(['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_DOCUMENTS_DIR'])(
    'linux rejects a real %s',
    (key) => {
      const env = isolatedEnvFor('linux');
      env[key] = '/home/developer/.config';
      expect(() => assertIsolatedTestHome({ env, platform: 'linux' })).toThrow(new RegExp(key));
    },
  );

  it('rejects HOME equal to the recorded real home on every platform', () => {
    for (const platform of ['win32', 'darwin', 'linux']) {
      const home = tmpHome();
      const env = { ...buildIsolatedEnv(home, platform), [TEST_HOME_REAL_ENV]: home };
      expect(() => assertIsolatedTestHome({ env, platform }), platform).toThrow(/real user home/);
    }
  });

  it('rejects when the resolved os.homedir() disagrees with the env marker', () => {
    const env = isolatedEnvFor('win32');
    expect(() =>
      assertIsolatedTestHome({ env, platform: 'win32', homedir: () => '/Users/developer' }),
    ).toThrow(/os\.homedir\(\)/);
    expect(() =>
      assertIsolatedTestHome({ env, platform: 'win32', homedir: () => '/real/home/of/developer' }),
    ).toThrow(/real user home/);
  });

  it('rejects a user layer that would overlap the real ~/.ukit', () => {
    const env = isolatedEnvFor('linux');
    // resolved home is a temp dir but the recorded real home is its parent-ish: layer overlaps.
    const realLike = path.dirname(env.HOME);
    env[TEST_HOME_REAL_ENV] = realLike;
    expect(() => assertIsolatedTestHome({ env, platform: 'linux', homedir: () => realLike })).toThrow();
  });

  it('rejects a HOME that is the temp root itself (not a throwaway child)', () => {
    const env = { HOME: os.tmpdir(), [TEST_HOME_REAL_ENV]: '/real' };
    expect(() => assertIsolatedTestHome({ env, platform: 'darwin' })).toThrow(/not a temp dir/);
  });
});

describe('[NATIVE] this OS resolves home, user layer and support dir inside the sandbox', () => {
  it('os.homedir() — the value production code actually uses — is the isolated home', () => {
    const home = assertIsolatedTestHome();
    expect(fs.realpathSync(os.homedir())).toBe(fs.realpathSync(home));
    expect(os.homedir()).not.toBe(realHome());
  });

  it('every variable buildIsolatedEnv() prescribes for this OS is set in the worker', () => {
    const expected = buildIsolatedEnv(process.env[TEST_HOME_ENV], process.platform);
    for (const [key, value] of Object.entries(expected)) {
      expect(process.env[key], key).toBe(value);
    }
  });

  it('the user layer (buildUserPaths) lands inside the isolated home and not the real one', () => {
    const paths = buildUserPaths();
    const home = fs.realpathSync(assertIsolatedTestHome());
    expect(paths.userRoot.startsWith(home + path.sep) || paths.userRoot.startsWith(os.homedir() + path.sep)).toBe(
      true,
    );
    expect(paths.userRoot.startsWith(path.join(realHome(), '.ukit'))).toBe(false);
    expect(paths.configPath.startsWith(realHome() + path.sep)).toBe(false);
  });

  it('the UKit Support dir resolver never resolves to the real Documents folder', async () => {
    const result = await resolveSupportDir();
    // The throwaway home has no Documents dir, so an honest "not found" is
    // expected; what must never happen is ok:true pointing at the real home.
    if (result.ok) {
      expect(result.dir.startsWith(path.join(realHome(), 'Documents'))).toBe(false);
      expect(fs.realpathSync(path.dirname(result.dir)).startsWith(fs.realpathSync(os.tmpdir()))).toBe(true);
    } else {
      expect(result.reason).toBe('documents_not_found');
    }
  });

  it('[SIMULATED linux] support resolution follows XDG_DOCUMENTS_DIR, not the real home', async () => {
    const documents = tmpHome('ukit-test-xdgdocs-');
    const result = await resolveSupportDir({
      platform: 'linux',
      env: { XDG_DOCUMENTS_DIR: documents },
      homeDir: '/must/not/be/used',
    });
    expect(result.ok).toBe(true);
    expect(result.dir).toBe(path.posix.join(documents, 'UKit Support'));
  });

  // Windows support-dir resolution needs a real win32 path module + filesystem.
  // Skipped (not faked) off-Windows: it only counts once it runs on windows-latest.
  it.skipIf(process.platform !== 'win32')('[NATIVE win32] support resolution follows USERPROFILE, not HOME', async () => {
    const profile = tmpHome('ukit-test-winprofile-');
    await fsp.mkdir(path.join(profile, 'Documents'));
    const result = await resolveSupportDir({ env: { USERPROFILE: profile, HOME: 'C:\\nope' }, homeDir: 'C:\\nope' });
    expect(result.ok).toBe(true);
    expect(result.dir.startsWith(profile)).toBe(true);
  });
});

describe('[NATIVE] child processes inherit the full isolation set', () => {
  it('a spawned node reports the same os.homedir() and per-OS variables as the worker', async () => {
    const keys = Object.keys(buildIsolatedEnv(process.env[TEST_HOME_ENV], process.platform));
    const { stdout } = await execFileAsync(process.execPath, [
      '-e',
      `const o=require('os');const k=${JSON.stringify(keys)};` +
        `process.stdout.write(JSON.stringify({home:o.homedir(),env:Object.fromEntries(k.map(x=>[x,process.env[x]]))}))`,
    ]);
    const child = JSON.parse(stdout);
    expect(fs.realpathSync(child.home)).toBe(fs.realpathSync(assertIsolatedTestHome()));
    for (const key of keys) expect(child.env[key], key).toBe(process.env[key]);
  });

  it('a child that re-asserts isolation in a fresh process passes with the inherited env', async () => {
    const { stdout } = await execFileAsync(process.execPath, [
      '--input-type=module',
      '-e',
      `import {assertIsolatedTestHome} from ${JSON.stringify(HELPER_URL)}; process.stdout.write(assertIsolatedTestHome())`,
    ]);
    expect(stdout).toBe(assertIsolatedTestHome());
  });
});

describe('[NATIVE] concurrent workers get independent throwaway homes', () => {
  it('four parallel fresh processes each create a distinct isolated home with the full variable set', async () => {
    const run = () =>
      execFileAsync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import * as h from ${JSON.stringify(HELPER_URL)}; const r=h.ensureIsolatedTestHome(); h.assertIsolatedTestHome(); process.stdout.write(r.home)`,
        ],
        { env: { ...process.env, [TEST_HOME_ENV]: '', [TEST_HOME_REAL_ENV]: '' } },
      );
    const homes = (await Promise.all([run(), run(), run(), run()])).map((r) => r.stdout);
    expect(new Set(homes).size).toBe(4);
    for (const home of homes) {
      expect(fs.realpathSync(home).startsWith(fs.realpathSync(os.tmpdir()) + path.sep)).toBe(true);
      expect(home).not.toBe(realHome());
    }
  });
});

describe('[NATIVE] fail-closed when isolation cannot be proven', () => {
  it('ensureIsolatedTestHome refuses a created home outside the temp dir', () => {
    expect(() =>
      ensureIsolatedTestHome({
        env: {},
        createDir: () => realHome(),
      }),
    ).toThrow(/refusing to run tests without isolation/);
  });

  it('ensureIsolatedTestHome ignores a stale UKIT_TEST_HOME that is not a real temp dir and makes a fresh one', () => {
    const env = { [TEST_HOME_ENV]: path.join(os.tmpdir(), 'ukit-does-not-exist-xyz') };
    const result = ensureIsolatedTestHome({ env });
    expect(result.created).toBe(true);
    expect(result.home).not.toBe(env[TEST_HOME_ENV] === undefined ? '' : path.join(os.tmpdir(), 'ukit-does-not-exist-xyz'));
  });
});

describe('[NATIVE] worktree / cwd protection', () => {
  it('neither the cwd nor the package root sits inside the real user layer', () => {
    const realLayer = path.join(realHome(), '.ukit');
    expect(process.cwd().startsWith(realLayer + path.sep)).toBe(false);
    expect(PACKAGE_ROOT.startsWith(realLayer + path.sep)).toBe(false);
  });

  it('the isolated home is not inside the repo or worktree (nothing leaks into git-tracked space)', () => {
    const home = fs.realpathSync(assertIsolatedTestHome());
    expect(home.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
  });
});

describe('[NATIVE] the real User Layer is untouched by isolation setup', () => {
  it('~/.ukit digest is identical before and after fresh-process isolation + a user-layer path build', async () => {
    const realLayer = path.join(realHome(), '.ukit');
    const before = treeDigest(realLayer);
    await execFileAsync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import * as h from ${JSON.stringify(HELPER_URL)}; h.ensureIsolatedTestHome(); h.assertIsolatedTestHome();` +
          `import('${pathToFileURL(path.join(PACKAGE_ROOT, 'src/core/userPaths.js')).href}').then(m=>m.buildUserPaths())`,
      ],
      { env: { ...process.env, [TEST_HOME_ENV]: '', [TEST_HOME_REAL_ENV]: '' } },
    );
    expect(treeDigest(realLayer)).toBe(before);
  });
});
