import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// P0 test isolation: vitest workers get a per-process throwaway HOME so any
// test (or unisolated child process) that reaches the user layer writes into
// a temp dir instead of the developer's real ~/.ukit. Production code paths
// are untouched — this module is only imported by vitest setup and tests.
//
// "Home" is resolved differently per OS, so HOME alone is NOT isolation:
//   - posix:  os.homedir() reads $HOME
//   - win32:  os.homedir() reads %USERPROFILE% (HOME is ignored), the UKit
//             Support dir resolves from %USERPROFILE%\Documents, and tools
//             also consult HOMEDRIVE/HOMEPATH, APPDATA and LOCALAPPDATA
//   - linux:  XDG_{CONFIG,DATA,CACHE,STATE}_HOME and XDG_DOCUMENTS_DIR
//             redirect config/support lookups away from $HOME
// buildIsolatedEnv() therefore sets the full per-platform variable set and
// assertIsolatedTestHome() verifies the RESOLVED paths (os.homedir(), user
// layer, support candidates), not just the env markers.
export const TEST_HOME_ENV = 'UKIT_TEST_HOME';
export const TEST_HOME_REAL_ENV = 'UKIT_TEST_REAL_HOME';
// Per-run parent dir owned (and removed) by vitest globalSetup (tests/setup/test-home-root.mjs).
export const TEST_HOME_ROOT_ENV = 'UKIT_TEST_HOME_ROOT';

const XDG_VARS = ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME'];

// Path semantics always follow the HOST (the filesystem actually being checked);
// the `platform` option only selects which env variables apply, so a simulated
// platform never fakes a path check it cannot really perform.
// Derived dirs (.config, AppData\\Roaming, …) may not exist yet: resolve the
// nearest existing ancestor (following symlinks) and re-attach the remainder,
// so a symlinked parent cannot smuggle a path outside the temp root.
function canonical(p) {
  let existing = path.resolve(p);
  const rest = [];
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) throw new Error(`no existing ancestor for ${p}`);
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  const real = path.join(fs.realpathSync.native(existing), ...rest);
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

function isInside(child, parent) {
  return child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
}

// `derived` paths (AppData\\Roaming, .config, …) are created lazily and may not
// exist yet; the home itself must be a real, existing directory.
export function looksIsolated(candidate, { derived = false } = {}) {
  if (!candidate) return false;
  if (!derived && !fs.existsSync(candidate)) return false;
  let resolved;
  let tmpRoot;
  try {
    resolved = canonical(candidate);
    tmpRoot = canonical(os.tmpdir());
  } catch {
    return false;
  }
  return resolved !== tmpRoot && isInside(resolved, tmpRoot);
}

// Env vars that must point into the throwaway home for `platform`.
export function buildIsolatedEnv(home, platform = process.platform) {
  const vars = { HOME: home };
  // Codex reads its config/global AGENTS.md from $CODEX_HOME; an inherited value would
  // let the Codex advisor installer reach the developer's real Codex home.
  vars.CODEX_HOME = (platform === 'win32' ? path.win32 : path.posix).join(home, '.codex');
  if (platform === 'win32') {
    const w = path.win32;
    const { root } = w.parse(home);
    vars.USERPROFILE = home;
    // Drive-letter homes split into HOMEDRIVE=C: + HOMEPATH=\rest; UNC temp
    // roots have no drive, so those two stay untouched rather than wrong.
    if (/^[A-Za-z]:\\$/.test(root)) {
      vars.HOMEDRIVE = root.slice(0, 2);
      vars.HOMEPATH = home.slice(2);
    }
    vars.APPDATA = w.join(home, 'AppData', 'Roaming');
    vars.LOCALAPPDATA = w.join(home, 'AppData', 'Local');
  } else if (platform !== 'darwin') {
    vars.XDG_CONFIG_HOME = path.posix.join(home, '.config');
    vars.XDG_DATA_HOME = path.posix.join(home, '.local', 'share');
    vars.XDG_CACHE_HOME = path.posix.join(home, '.cache');
    vars.XDG_STATE_HOME = path.posix.join(home, '.local', 'state');
    vars.XDG_DOCUMENTS_DIR = path.posix.join(home, 'Documents');
  }
  return vars;
}

// The rustup `cargo`/`rustc` proxies resolve toolchains from $HOME/.rustup and, when it is missing, download a
// whole toolchain (~1.3 GB) into it. Point them at the toolchains already installed; cargo's own config,
// credentials and registry ($CARGO_HOME) stay isolated.
export function reuseRustToolchains(env, realHome) {
  if (env.RUSTUP_HOME || !realHome) return;
  const rustupHome = path.join(realHome, '.rustup');
  if (fs.existsSync(path.join(rustupHome, 'toolchains'))) env.RUSTUP_HOME = rustupHome;
}

function applyIsolatedEnv(env, home, platform) {
  const vars = buildIsolatedEnv(home, platform);
  for (const [key, value] of Object.entries(vars)) env[key] = value;
  if (platform === 'win32' && process.platform === 'win32') {
    // Pre-create the dirs tools expect so nothing falls back to a real one.
    for (const key of ['APPDATA', 'LOCALAPPDATA']) fs.mkdirSync(vars[key], { recursive: true });
  }
  return vars;
}

export function ensureIsolatedTestHome({
  env = process.env,
  createDir,
  homedir = os.homedir,
  platform = process.platform,
} = {}) {
  const realHome = env[TEST_HOME_REAL_ENV] || homedir();
  reuseRustToolchains(env, realHome);
  const existing = env[TEST_HOME_ENV];
  if (existing && looksIsolated(existing)) {
    applyIsolatedEnv(env, existing, platform);
    return { home: existing, realHome, created: false };
  }
  const mkdtemp = createDir ?? ((prefix) => fs.mkdtempSync(prefix));
  const runRoot = env[TEST_HOME_ROOT_ENV];
  const parent = runRoot && looksIsolated(runRoot) ? runRoot : os.tmpdir();
  const home = mkdtemp(path.join(parent, 'ukit-test-home-'));
  if (!looksIsolated(home)) {
    throw new Error(
      `[ukit:test-home] created HOME (${home}) is not under ${os.tmpdir()} — refusing to run tests without isolation`,
    );
  }
  env[TEST_HOME_REAL_ENV] = realHome;
  env[TEST_HOME_ENV] = home;
  applyIsolatedEnv(env, home, platform);
  return { home, realHome, created: true };
}

// `homedir` defaults to the real os.homedir() only when checking the live
// process env; an injected env (unit tests) has no live resolver to ask.
export function assertIsolatedTestHome({
  env = process.env,
  platform = process.platform,
  homedir = env === process.env ? os.homedir : null,
} = {}) {
  const fail = (msg) => {
    throw new Error(`[ukit:test-home] ${msg}`);
  };
  const realHome = env[TEST_HOME_REAL_ENV];
  const home = env.HOME;
  if (!home) fail('HOME is unset — test isolation failed');
  if (realHome && home === realHome) fail('HOME points at the real user home — test isolation failed');
  if (!looksIsolated(home)) fail(`HOME (${home}) is not a temp dir — test isolation failed`);

  const mustBeIsolated = (label, value, { required, derived = false }) => {
    if (!value) {
      if (required) fail(`${label} is unset — test isolation failed`);
      return;
    }
    if (realHome && value === realHome) fail(`${label} points at the real user home — test isolation failed`);
    if (!looksIsolated(value, { derived })) fail(`${label} (${value}) is not a temp dir — test isolation failed`);
  };

  mustBeIsolated('CODEX_HOME', env.CODEX_HOME, { required: false, derived: true });

  if (platform === 'win32') {
    mustBeIsolated('USERPROFILE', env.USERPROFILE, { required: true });
    mustBeIsolated('APPDATA', env.APPDATA, { required: true, derived: true });
    mustBeIsolated('LOCALAPPDATA', env.LOCALAPPDATA, { required: true, derived: true });
    if (env.HOMEDRIVE || env.HOMEPATH) {
      mustBeIsolated('HOMEDRIVE+HOMEPATH', `${env.HOMEDRIVE ?? ''}${env.HOMEPATH ?? ''}`, { required: true, derived: true });
    }
  } else if (platform !== 'darwin') {
    for (const key of [...XDG_VARS, 'XDG_DOCUMENTS_DIR']) mustBeIsolated(key, env[key], { required: false, derived: true });
  }

  // Ground truth: what Node itself resolves, and where the user layer lands.
  if (homedir) {
    const resolved = homedir();
    if (realHome && resolved === realHome) fail('os.homedir() resolves to the real user home — test isolation failed');
    if (!looksIsolated(resolved)) {
      fail(`os.homedir() (${resolved}) is not a temp dir — test isolation failed`);
    }
    // User layer = <os.homedir()>/.ukit (src/core/userPaths.js); it may not exist
    // yet, so prove it by path relation to the isolated home, not by realpath.
    const userRoot = path.join(resolved, '.ukit');
    if (realHome) {
      const realUserRoot = path.join(realHome, '.ukit');
      const canon = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
      if (isInside(canon(userRoot), canon(realUserRoot))) {
        fail('resolved user layer overlaps the real ~/.ukit — test isolation failed');
      }
    }
  }
  return home;
}
