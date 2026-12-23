import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OWNER_FILE, RUN_PREFIX, reapAbandonedRuns } from '../../scripts/release/test-run-reaper.mjs';
import { TEST_HOME_ROOT_ENV } from '../helpers/testHomeIsolation.mjs';

// One throwaway parent per vitest run. Every per-file HOME (tests/setup/isolated-home.mjs) is created
// inside it, and the whole tree is removed once the run finishes — after every worker has exited, so
// detached children spawned by a test file have had the full run to finish. Before this, each test file
// leaked its own `ukit-test-home-*` dir into os.tmpdir() (300k+ dirs filled the disk: ENOSPC).
//
// Teardown never runs for a killed run (SIGKILL, timeout, closed terminal), and those trees filled the disk again
// (392 dirs, 92 GB). So each run records its owner pid and the next run removes trees whose owner is gone.
export default function setup() {
  const inherited = process.env[TEST_HOME_ROOT_ENV];
  if (inherited && fs.existsSync(inherited)) return undefined; // nested run reuses the owner's root
  const originalTmp = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
  reapAbandonedRuns(os.tmpdir());
  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), RUN_PREFIX));
  fs.writeFileSync(path.join(runDir, OWNER_FILE), JSON.stringify({ pid: process.pid, startedAt: Date.now() }));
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
  // tmpdir, recorded here before the redirect (UKIT_REAL_TMPDIR, read by venvDirFor of the test Python helper).
  const ownsRealTmp = !process.env.UKIT_REAL_TMPDIR;
  if (ownsRealTmp) process.env.UKIT_REAL_TMPDIR = os.tmpdir();
  for (const key of ['TMPDIR', 'TMP', 'TEMP']) process.env[key] = tmp;
  return () => {
    delete process.env[TEST_HOME_ROOT_ENV];
    if (ownsRealTmp) delete process.env.UKIT_REAL_TMPDIR;
    for (const [key, value] of Object.entries(originalTmp)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    try {
      fs.rmSync(runDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (error) { // a child that is still exiting writes there: not a test failure, the next run removes the tree
      // the removal may already have taken the owner file, without which the next run leaves the tree alone
      try { fs.writeFileSync(path.join(runDir, OWNER_FILE), JSON.stringify({ pid: process.pid, startedAt: Date.now() })); } catch { /* the tree is gone */ }
      console.warn(`[test-home-root] left for the next run: ${runDir} (${error.code})`);
    }
  };
}
