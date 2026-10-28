import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The block circuit breaker (repeated-identical-block advisory) is stateful per project dir;
    // suites that replay the same deny many times must see raw verdicts. blockBreaker.test.js opts back in.
    env: { UKIT_BLOCK_BREAKER: '0' },
    // P0 test isolation: every worker gets a throwaway HOME (tests/helpers/testHomeIsolation.mjs)
    // so installer/pipeline tests can never seed the developer's real ~/.ukit.
    // The setup throws (fail-closed) if isolation cannot be established; the production CLI is untouched.
    setupFiles: ['tests/setup/isolated-home.mjs'],
    // C19 flake mitigation (2026-09-17): 100+ suites × spawn-heavy integration tests
    // saturate I/O on external volumes, starving hook spawns past their timeouts
    // (observed: oversize-refusal 20s hang, omp bridge ENOENT-class failures, and —
    // after W7 — a rotating single timing-test failure per full-suite run: liveness
    // process-tree reap, async-lock budget, artifact size). Cap workers hard; the
    // suite is I/O-bound, not CPU-bound, so fewer workers is strictly more stable.
    minWorkers: 1,
    maxWorkers: 3,
    // Release-only diagnostics; ordinary test invocations retain their existing cost/output.
    ...(process.env.UKIT_VERIFY_PROGRESS_FILE ? {
      reporters: ['default', './scripts/release/progress-reporter.mjs'],
    } : {}),
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/.cache/**',
      '**/.claude/worktrees/**',
      '**/.worktrees/**',
      '**/tests/handoff/**',
      // Fixture suites are `node:test` files spawned by the benchmark scorer tests
      // (spawnSync `node --test`); some require SOLUTION_ROOT and none are Vitest
      // suites, so Vitest must not auto-collect any of them. The glob covers every
      // *.test.mjs under a fixture tree — acceptance/, repo/test/, references/*/test/
      // — not just the acceptance lane that the narrower pattern used to reach.
      '**/tests/fixtures/**/*.test.mjs',
    ],
  },
});
