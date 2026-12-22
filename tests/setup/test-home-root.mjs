import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TEST_HOME_ROOT_ENV } from '../helpers/testHomeIsolation.mjs';

// One throwaway parent per vitest run. Every per-file HOME (tests/setup/isolated-home.mjs) is created
// inside it, and the whole tree is removed once the run finishes — after every worker has exited, so
// detached children spawned by a test file have had the full run to finish. Before this, each test file
// leaked its own `ukit-test-home-*` dir into os.tmpdir() (300k+ dirs filled the disk: ENOSPC).
//
// Teardown never runs for a killed run (SIGKILL, timeout, closed terminal), and those trees filled the disk again
// (392 dirs, 92 GB). So each run records its owner pid and the next run removes trees whose owner is gone.
export const RUN_PREFIX = 'ukit-test-run-';
export const OWNER_FILE = 'owner.json';
const REAP_GRACE_MS = 10 * 60 * 1000; // detached children of a killed run get this long to finish

function ownerGone(pid) {
  try { process.kill(pid, 0); return false; } catch (error) { return error?.code === 'ESRCH'; }
}

/** Remove run trees in `dir` whose recorded owner is dead. A tree without a readable owner record is left alone. */
export function reapAbandonedRuns(dir, { now = Date.now(), graceMs = REAP_GRACE_MS } = {}) {
  const removed = [];
  let names = [];
  try { names = fs.readdirSync(dir).filter((name) => name.startsWith(RUN_PREFIX)); } catch { return removed; }
  for (const name of names) {
    const runDir = path.join(dir, name);
    try {
      if (!fs.lstatSync(runDir).isDirectory()) continue;
      const owner = JSON.parse(fs.readFileSync(path.join(runDir, OWNER_FILE), 'utf8'));
      if (!Number.isInteger(owner.pid) || owner.pid <= 0 || !Number.isFinite(owner.startedAt)) continue;
      if (now - owner.startedAt < graceMs || !ownerGone(owner.pid)) continue;
      fs.rmSync(runDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
      removed.push(name);
    } catch { /* unreadable owner or a concurrent reaper: never block the test run */ }
  }
  return removed;
}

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
    try {
      fs.rmSync(runDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (error) { // a child that is still exiting writes there: not a test failure, the next run removes the tree
      // the removal may already have taken the owner file, without which the next run leaves the tree alone
      try { fs.writeFileSync(path.join(runDir, OWNER_FILE), JSON.stringify({ pid: process.pid, startedAt: Date.now() })); } catch { /* the tree is gone */ }
      console.warn(`[test-home-root] left for the next run: ${runDir} (${error.code})`);
    }
  };
}
