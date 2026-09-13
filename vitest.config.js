import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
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
