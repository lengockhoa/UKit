// Removes the temp trees of test runs whose owner died. Kept out of tests/ on purpose: a test-side file that lists a directory
// is taken to depend on every change, and the global setup is loaded for every test, so each change would select all of them.
import fs from 'node:fs';
import path from 'node:path';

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
