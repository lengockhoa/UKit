import { ensureIsolatedTestHome, assertIsolatedTestHome } from '../helpers/testHomeIsolation.mjs';

// Runs before every vitest test file. Throws (fail-closed) if a throwaway
// HOME cannot be established, so no test can silently reach the real
// user layer. Homes live under the per-run root created by globalSetup
// (tests/setup/test-home-root.mjs), which removes it after the whole run, so
// detached children may outlive their worker without leaking dirs.
ensureIsolatedTestHome();
assertIsolatedTestHome();

// release:verify marks its phases through the environment. A UKit run that a test starts must not take itself for a phase of the
// release (it would run everything and refuse a dirty tree), so the marks end here. One worker may run several files.
const progressFile = (globalThis.__ukitVerifyProgressFile ??= process.env.UKIT_VERIFY_PROGRESS_FILE ?? '');
delete process.env.UKIT_VERIFY_PROGRESS_FILE;
delete process.env.UKIT_RELEASE_VERIFY;

// Release diagnostics are opt-in, one small snapshot per file/worker (no watcher).
if (progressFile) {
  const { writeFileSync } = await import('node:fs');
  const { afterAll, expect } = await import('vitest');
  const startedAt = Date.now();
  const { createHash } = await import('node:crypto');
  const { renameSync } = await import('node:fs');
  const file = expect.getState().testPath;
  const fileKey = createHash('sha256').update(file).digest('hex').slice(0, 16);
  const output = `${progressFile}.worker-${process.env.VITEST_POOL_ID || process.pid}-${fileKey}.json`;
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

// A suite started from a Claude Code shell inherits that session id; the mission CLI records it as the actor.
// Tests that need a host session set their own.
delete process.env.CLAUDE_CODE_SESSION_ID;
