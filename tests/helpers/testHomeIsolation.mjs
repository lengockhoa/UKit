import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// P0 test isolation: vitest workers get a per-process throwaway HOME so any
// test (or unisolated child process) that reaches the user layer writes into
// a temp dir instead of the developer's real ~/.ukit. Production code paths
// are untouched — this module is only imported by vitest setup and tests.
export const TEST_HOME_ENV = 'UKIT_TEST_HOME';
export const TEST_HOME_REAL_ENV = 'UKIT_TEST_REAL_HOME';

export function looksIsolated(candidate) {
  if (!candidate) return false;
  let resolved;
  try {
    resolved = fs.realpathSync(candidate);
  } catch {
    return false;
  }
  const tmpRoot = fs.realpathSync(os.tmpdir());
  return resolved.startsWith(tmpRoot + path.sep);
}

export function ensureIsolatedTestHome({ env = process.env, createDir, homedir = os.homedir } = {}) {
  const realHome = env[TEST_HOME_REAL_ENV] || homedir();
  const existing = env[TEST_HOME_ENV];
  if (existing && looksIsolated(existing)) {
    env.HOME = existing;
    return { home: existing, realHome, created: false };
  }
  const mkdtemp = createDir ?? ((prefix) => fs.mkdtempSync(prefix));
  const home = mkdtemp(path.join(os.tmpdir(), 'ukit-test-home-'));
  if (!looksIsolated(home)) {
    throw new Error(
      `[ukit:test-home] created HOME (${home}) is not under ${os.tmpdir()} — refusing to run tests without isolation`,
    );
  }
  env[TEST_HOME_REAL_ENV] = realHome;
  env[TEST_HOME_ENV] = home;
  env.HOME = home;
  return { home, realHome, created: true };
}

export function assertIsolatedTestHome({ env = process.env } = {}) {
  const home = env.HOME;
  if (!home) {
    throw new Error('[ukit:test-home] HOME is unset — test isolation failed');
  }
  if (env[TEST_HOME_REAL_ENV] && home === env[TEST_HOME_REAL_ENV]) {
    throw new Error('[ukit:test-home] HOME points at the real user home — test isolation failed');
  }
  if (!looksIsolated(home)) {
    throw new Error(`[ukit:test-home] HOME (${home}) is not a temp dir — test isolation failed`);
  }
  return home;
}
