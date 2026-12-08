import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TEST_HOME_ROOT_ENV } from '../helpers/testHomeIsolation.mjs';

// One throwaway parent per vitest run. Every per-file HOME (tests/setup/isolated-home.mjs) is created
// inside it, and the whole tree is removed once the run finishes — after every worker has exited, so
// detached children spawned by a test file have had the full run to finish. Before this, each test file
// leaked its own `ukit-test-home-*` dir into os.tmpdir() (300k+ dirs filled the disk: ENOSPC).
export default function setup() {
  const inherited = process.env[TEST_HOME_ROOT_ENV];
  if (inherited && fs.existsSync(inherited)) return undefined; // nested run reuses the owner's root
  const originalTmp = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-run-'));
  // Layout: <runDir>/tmp is the redirected os.tmpdir(); homes live in <runDir>/tmp/homes (inside tmpdir but
  // not equal to it, which the isolation guard requires). Removing runDir removes everything.
  const tmp = path.join(runDir, 'tmp');
  const root = path.join(tmp, 'homes');
  fs.mkdirSync(root, { recursive: true });
  process.env[TEST_HOME_ROOT_ENV] = root;
  // Redirect os.tmpdir() (TMPDIR on posix, TMP/TEMP on win32) into the run root before any worker or
  // child process starts: every mkdtemp a test (or a process it spawns) makes under os.tmpdir() is then
  // removed with the root, even when the test has no teardown or fails before reaching it. Hundreds of
  // fixtures used to leak into the real tmpdir (226k entries: `ls` took 33 s and hook deadlines were missed).
  // Persistent caches that must outlive the run (the provisioned test Python venv) resolve from the real
  // tmpdir, recorded here before the redirect (UKIT_REAL_TMPDIR, read by venvDirFor in tests/helpers/testPythonSite.mjs).
  const ownsRealTmp = !process.env.UKIT_REAL_TMPDIR;
  if (ownsRealTmp) process.env.UKIT_REAL_TMPDIR = os.tmpdir();
  for (const key of ['TMPDIR', 'TMP', 'TEMP']) process.env[key] = tmp;
  return () => {
    delete process.env[TEST_HOME_ROOT_ENV];
    if (ownsRealTmp) delete process.env.UKIT_REAL_TMPDIR;
    for (const [key, value] of Object.entries(originalTmp)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(runDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
}
