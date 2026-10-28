import { ensureIsolatedTestHome, assertIsolatedTestHome } from '../helpers/testHomeIsolation.mjs';

// Runs before every vitest test file. Throws (fail-closed) if a throwaway
// HOME cannot be established, so no test can silently reach the real
// user layer. Directories are left for OS tmp cleanup on purpose — detached
// child processes may outlive the worker that created them.
ensureIsolatedTestHome();
assertIsolatedTestHome();

// Release diagnostics are opt-in, one small snapshot per file/worker (no watcher).
if (process.env.UKIT_VERIFY_PROGRESS_FILE) {
  const { writeFileSync } = await import('node:fs');
  const { afterAll, expect } = await import('vitest');
  const startedAt = Date.now();
  const { createHash } = await import('node:crypto');
  const { renameSync } = await import('node:fs');
  const file = expect.getState().testPath;
  const fileKey = createHash('sha256').update(file).digest('hex').slice(0, 16);
  const output = `${process.env.UKIT_VERIFY_PROGRESS_FILE}.worker-${process.env.VITEST_POOL_ID || process.pid}-${fileKey}.json`;
  const persist = (state) => {
    writeFileSync(`${output}.tmp`, `${JSON.stringify({
      file, state, pid: process.pid, worker: process.env.VITEST_WORKER_ID ?? null,
      startedAt, elapsedMs: Date.now() - startedAt,
    })}\n`);
    renameSync(`${output}.tmp`, output);
  };
  persist('started');
  // Suite teardown remains separately distinguishable from the reporter's file result.
  afterAll(() => persist('afterAll'));
}
