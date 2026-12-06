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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-run-'));
  process.env[TEST_HOME_ROOT_ENV] = root;
  return () => {
    delete process.env[TEST_HOME_ROOT_ENV];
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
}
