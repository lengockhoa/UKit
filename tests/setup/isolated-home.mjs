import { ensureIsolatedTestHome, assertIsolatedTestHome } from '../helpers/testHomeIsolation.mjs';

// Runs before every vitest test file. Throws (fail-closed) if a throwaway
// HOME cannot be established, so no test can silently reach the real
// user layer. Directories are left for OS tmp cleanup on purpose — detached
// child processes may outlive the worker that created them.
ensureIsolatedTestHome();
assertIsolatedTestHome();
