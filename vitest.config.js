import { defineConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';
import { rankSpec, parsePriorityEnv } from './scripts/release/heavy-first.mjs';

// Vitest 2.1.x never loads its duration cache (ResultsCache gates on minor >= 30), so files are
// ordered by size alone and a small-but-slow suite can start last, leaving a long single-worker tail
// that pushes the release verifier's core phase past its fixed 600s deadline. Start the measured
// slowest suites first; this changes order only — every file still runs, no timeout is relaxed.
class HeavyFirstSequencer extends BaseSequencer {
  async sort(files) {
    const sorted = await super.sort(files);
    const priority = parsePriorityEnv(process.env.UKIT_TEST_PRIORITY_FILES);
    const rank = (spec) => rankSpec(spec.moduleId ?? spec[1], priority);
    return sorted.map((spec, order) => ({ spec, order, rank: rank(spec) }))
      .sort((a, b) => a.rank - b.rank || a.order - b.order)
      .map(({ spec }) => spec);
  }
}

export default defineConfig({
  test: {
    // The block circuit breaker (repeated-identical-block advisory) is stateful per project dir;
    // suites that replay the same deny many times must see raw verdicts. blockBreaker.test.js opts back in.
    env: {
      UKIT_BLOCK_BREAKER: '0',
      // Hook latency telemetry must never land in this repo's live .ukit/storage (tests that
      // spawn hooks against the real root, or inherit CLAUDE_PROJECT_DIR, would pollute it).
      // Only this exact root is denied; tests using temp project roots still write telemetry.
      UKIT_TELEMETRY_DENY_ROOT: import.meta.dirname,
      // route-task.mjs launches detached background workers (self-improve pass, episode start)
      // that keep writing under `<project>/.ukit/storage/learning` after route-task returns; a
      // test teardown removing its temp project then races them (ENOTEMPTY). Off for the suite;
      // tests of the trigger itself delete it from the child env they spawn.
      UKIT_SELF_IMPROVE: '0',
      // `ukit install` auto-installs the Codex plugin via the real `claude` CLI; keep every
      // install-driving test from spawning it (codexPlugin tests inject a fake spawn).
      UKIT_CODEX_PLUGIN: 'off',
      // Hook wall-clock watchdog (production default 3000 ms) for spawned hooks in tests: on an
      // overloaded host (full release run, load > cores) the router could be killed before it
      // publishes its route and a routing test would read the previous route. Tests assert routing
      // semantics, not latency; deadline tests pass their own explicit UKIT_HOOK_DEADLINE_MS.
      UKIT_HOOK_DEADLINE_MS: '20000',
    },
    // P0 test isolation: every worker gets a throwaway HOME (tests/helpers/testHomeIsolation.mjs)
    // so installer/pipeline tests can never seed the developer's real ~/.ukit.
    // The setup throws (fail-closed) if isolation cannot be established; the production CLI is untouched.
    globalSetup: ['tests/setup/test-home-root.mjs'],
    setupFiles: ['tests/setup/isolated-home.mjs'],
    // C19 flake mitigation (2026-09-17): 100+ suites × spawn-heavy integration tests
    // saturate I/O on external volumes, starving hook spawns past their timeouts
    // (observed: oversize-refusal 20s hang, omp bridge ENOENT-class failures, and —
    // after W7 — a rotating single timing-test failure per full-suite run: liveness
    // process-tree reap, async-lock budget, artifact size). Cap workers hard; the
    // suite is I/O-bound, not CPU-bound, so fewer workers is strictly more stable.
    minWorkers: 1,
    maxWorkers: 3,
    // Default per-test hang limit 15s (vitest default 5s). 3.4.82 release gate runs 9-12 each lost 2-4
    // DIFFERENT spawn-heavy tests to "timed out in 5000ms" at 5.1-7.6s while the host sat at load ~20 from
    // unrelated work; every one passed alone. This limit only detects hangs: no assertion, explicit per-test
    // timeout or latency threshold is changed.
    testTimeout: 15_000,
    sequence: { sequencer: HeavyFirstSequencer },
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
