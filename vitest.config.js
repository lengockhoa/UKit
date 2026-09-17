import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // C19 flake mitigation (2026-09-17): 100+ suites × spawn-heavy integration tests
    // saturate I/O on external volumes, starving hook spawns past their timeouts
    // (observed: oversize-refusal 20s hang, omp bridge ENOENT-class failures).
    // Cap workers to half the cores; the suite is I/O-bound, not CPU-bound.
    minWorkers: 2,
    maxWorkers: 5,
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/.cache/**',
      '**/.claude/worktrees/**',
      '**/.worktrees/**',
      '**/tests/handoff/**',
      // Fixture acceptance suites are `node:test` files that require SOLUTION_ROOT and are
      // spawned by the benchmark scorer tests (spawnSync `node --test`); Vitest must not
      // auto-collect them or the suite fails at import time.
      '**/tests/fixtures/**/acceptance/**',
    ],
  },
});
