# TASK-235 — project-important.sh fast path (kill the 1.5s p95 tail)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §3 (FR-003)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`project-important.sh` shows p95=1539ms on SessionStart. Add an exact-invalidation
cache (keyed on PROJECT_IMPORTANT.md mtime+size, or content hash if mtime proves
unreliable) so repeat invocations skip the expensive path; first-run behavior and
injected output identical.

## Target Files

- `templates/.claude/hooks/project-important.sh` (or wherever the script lives — locate via settings.json command path) — add fast-path guard
- Its `.claude/` installed mirror — byte-synced via the same mechanism other hooks use
- Cache file under `.ukit/storage/cache/` (runtime-generated, not shipped)

## Progress
- 2026-09-20T15:01:00+0700 · milestone: red-confirmed-and-fast-path-implemented · last-green: projectImportantFastPath 3/3 pass with the fast path in place and 3/3 fail against the pristine hook at 4b843f8d · files: templates/.claude/hooks/project-important.sh, tests/hooks/projectImportantFastPath.test.js · drift: tests/hooks/projectImportantFastPath.test.js is this task's §Test Files entry, not a Target Files entry
- 2026-09-20T15:05:00+0700 · milestone: scoped-verification-green · last-green: projectImportantHook + hookInputBounds + projectImportantRuntimeParity = 56 passed / 2 skipped; hookWatchdogCoverage 36 passed; held-stdin hook lifetime 2088ms -> 14ms with the envelope delivered · files: templates/.claude/hooks/project-important.sh · drift: none
## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | second invocation uses cache | output byte-identical to first run; elapsed <200ms | fixture PROJECT_IMPORTANT.md |
| 2 | edge | file mtime/content changes | full re-run; cache refreshed | touch/modify fixture |
| 3 | edge | cache file missing/corrupt | full re-run, no error | deleted/garbage cache |
| 4 | regression | first-run output unchanged | identical stdout vs pre-change script | recorded baseline |

## Test Files

- `tests/hooks/projectImportantFastPath.test.js` — NEW

## Verification Commands

```bash
yarn test tests/hooks/projectImportantFastPath.test.js
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Repeat run <200ms with byte-identical output.
- [ ] Invalidation exact: any content change → full re-run.
- [ ] No behavior change on first run; fail-open posture preserved.
- [ ] Tests green; reviewer APPROVED.

## Dependencies

- TASK-233

## Interfaces

- Consumes: findings from `docs/AI_REPORT/perf-findings.json` (what the 1.5s is spent on).
- Produces: before/after timing recorded in this task's own Executor Report (TASK-236 re-measures for the report).
---

## Discussion

(chưa có comment)

---

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: claude-code (omp / Orca-wrapped harness)
EXECUTOR_MODEL: unic/unic-code
EXECUTOR_SUBAGENT: ExecTask235 (feature-implementer)
SUMMARY: Added an exact-invalidation render cache to templates/.claude/hooks/project-important.sh
  (fingerprint = stat metadata + cksum, single file at .ukit/storage/cache/project-important.cache).
  A valid cache hit prints the cached envelope and exits BEFORE stdin staging, so a producer that
  holds the SessionStart pipe open no longer parks the hook.
TEST_PLAN_FOLLOWED: task §Test Cases 1-4, implemented in tests/hooks/projectImportantFastPath.test.js (3 cases).
  Case 4 (first-run unchanged) is asserted inside case 1 (byte-compare against a direct renderer run);
  case 1 also carries the §Acceptance "<200ms repeat" bound via a held-stdin producer.
FILES_CHANGED:
  - templates/.claude/hooks/project-important.sh: fast-path guard, fingerprint helper, atomic cache write
  - tests/hooks/projectImportantFastPath.test.js: NEW (untracked in base) — 3 TDD cases
TESTS_ADDED:
  - tests/hooks/projectImportantFastPath.test.js: "keeps first-run output byte-identical and makes a
    held-input repeat fast", "reruns and refreshes the cache when PROJECT_IMPORTANT.md changes",
    "treats a missing or corrupt cache as a cold run without an error"
VERIFICATION:
  command: node_modules/.bin/vitest run tests/hooks/projectImportantFastPath.test.js
  result: 3 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/hooks/projectImportantFastPath.test.js (3 tests) 501ms
    Test Files  1 passed (1)
         Tests  3 passed (3)
  command: node_modules/.bin/vitest run tests/hooks/projectImportantHook.test.js tests/hooks/hookInputBounds.test.js tests/consistency/projectImportantRuntimeParity.test.js
  result: 56 pass / 2 skipped, 0 fail (exit 0) — the 2 skips are the .claude/ live-mirror parity
    cases, which self-skip because .claude/ is gitignored and absent in a fresh worktree
  output_excerpt: |
    ✓ tests/consistency/projectImportantRuntimeParity.test.js (27 tests | 2 skipped) 57ms
    ✓ tests/hooks/projectImportantHook.test.js (10 tests) 2152ms
    ✓ tests/hooks/hookInputBounds.test.js (21 tests) 9190ms
    Test Files  3 passed (3)
         Tests  56 passed | 2 skipped (58)
  command: node_modules/.bin/vitest run tests/consistency/hookWatchdogCoverage.test.js tests/hooks/projectImportantHook.test.js tests/hooks/hookInputBounds.test.js
  result: 36 pass / 0 fail (exit 0)
RED_OUTPUT: |
  Re-confirmed against the FINAL test file by stashing the implementation (git stash push --
  templates/.claude/hooks/project-important.sh), so the RED evidence matches the committed test:

   FAIL  tests/hooks/projectImportantFastPath.test.js > project-important.sh exact-invalidation fast path > reruns and refreshes the cache when PROJECT_IMPORTANT.md changes
  Error: ENOENT: no such file or directory, open '/var/.../ukit-project-important-cache-cgWGzX/.ukit/storage/cache/project-important.cache'
   ❯ tests/hooks/projectImportantFastPath.test.js:117:27
   FAIL  tests/hooks/projectImportantFastPath.test.js > project-important.sh exact-invalidation fast path > treats a missing or corrupt cache as a cold run without an error
  Error: ENOENT: no such file or directory, lstat '/var/.../ukit-project-important-cache-pGaewm/.ukit/storage/cache/project-important.cache'
   ❯ tests/hooks/projectImportantFastPath.test.js:134:8
   Test Files  1 failed (1)
        Tests  3 failed (3)
     Duration  353ms

  Case 1's first assertion (first-run stdout byte-identical to a direct renderer run) already
  PASSES against the pristine hook — the pre-change first-run contract — and only its cache/held-stdin
  assertions fail. Failures are the missing cache (1) and its two dependent ENOENTs (2, 3).
ISSUES: |
  1. ROOT CAUSE OF THE 1.5s p95 — it is NOT renderer work, and it is NOT present in real sessions.
     Telemetry separation over .ukit/storage/cache/hook-latency (analysis saved at
     .ukit/storage/cache/pi-analysis.txt):
       ALL            n=247 p50=44 p90=1534 p95=1551 max=2068 over1s=69
       unknown/probe  n=205 p50=46 p90=1539 p95=1573 max=2068 over1s=69
       real session   n=42  p50=38 p90=58   p95=61   max=62   over1s=0
     ZERO of the 69 >=1s rows come from a real session: all sit in unknown.jsonl + probe-sess.jsonl
     (hookEvent: null — harness/probe rows). Every real-session row is 32-62ms. The reported
     p95=1539 figure is dominated by producers that hold stdin open, not by renderer cost.
     Mechanism: ukit_stage_hook_input does `wait "$reader"` on `head -c`, which returns only at
     producer EOF or the UKIT_HOOK_STAGE_MS bound. Reproduced directly: hook vs a producer holding
     the pipe for 0/1/3s -> 82 / 1096 / 2100ms; with `UKIT_HOOK_STAGE_MS=2000` the held runs sit at
     2080-2098ms, matching the reported 1539/1552 tail. Renderer alone (30 runs) is min 33 / p50 34 /
     p90 36 / max 47ms, so no cache could ever have removed that tail on its own.
     Consequence: the fix had to ALSO leave the caching path's stdin wait unbounded-free. Hence the
     valid-hit path exits before staging.
  2. BEFORE/AFTER (hook child lifetime; the producer's deliberate hold is not a hook cost — same
     convention as tests/hooks/hookInputBounds.test.js:311). Fixture: 20/20 runs, output byte-verified
     stable across every run, scratch harness under .ukit/scratch/ (gitignored, deleted below).
       held stdin, producer hold 6s, UKIT_HOOK_STAGE_MS=2000
         BEFORE (pristine hook, 4b843f8d): 2098 / 2080 / 2092 ms, envelope 164 B (the degrade line —
           the PROJECT_IMPORTANT body was NOT delivered on these runs)
         AFTER :                             16 /   13 /   15 ms, envelope 320 B (body delivered)
       cold vs hit, normal EOF stdin (20 runs each)
         cold (cache deleted before every run): min 64.6 p50 69.7 p90 78.9 max 81.0 ms
         hit  (cache valid)                   : min  8.7 p50  9.0 p90  9.6 max 10.3 ms
     Acceptance "<200ms repeat" is met with ~14x margin on the p50 and the held-stdin case is ~150x
     faster than before.
  3. SUBSTITUTED VERIFICATION COMMAND. The task's `yarn test <file>` cannot run in a fresh worktree:
     `.worktrees/task-235/node_modules` does not exist, so yarn exits 127 with
     "/bin/sh: vitest: command not found". Every command above therefore invokes the root binary
     `<repo>/node_modules/.bin/vitest run <files>` with cwd=.worktrees/task-235 (vitest v2.1.9).
     This is a worktree-provisioning artifact, not a contract change; the same files run unmodified
     from the main tree once provisioned.
  4. `yarn test tests/hooks/` reports 8 failures, ALL of them `.claude/` live-mirror byte-parity tests
     (contextHardcapGate 499, contextWindowGuard 439, handoffResumeHook 209, ompHookBridge 2082,
     sensitiveDataGuard 495, sessionEpisode 118/134, skillRouterHook 1697). Every one fails with
     ENOENT on a gitignored `.claude/` path that is simply not checked out into a worktree:
     "ENOENT: ... open '.worktrees/task-235/.claude/hooks/<name>.sh'". Proven baseline-environmental:
     with the PRISTINE hook restored (git stash push), the same 7 files report the identical
     "Test Files 7 failed (7) / Tests 8 failed | 294 passed". Unrelated to this change, and outside
     the task's own verification commands.
  5. INSTALLED MIRROR NOT SYNCED. `.claude/hooks/project-important.sh` in the MAIN tree is currently
     byte-identical to the pristine template (verified with cmp), so it is now stale by one revision.
     It is gitignored install output and does not exist in this worktree at all, so it cannot be
     synced from here. The wave that lands this change into the main tree must re-run the hook
     install/sync step — the parity test (`projectImportantHook.test.js` "live dev mirrors match the
     templates byte-for-byte") will enforce it there. Flagged rather than silenced.
  6. Cache location/format: `.ukit/storage/cache/project-important.cache`, a plain single file
     (first line = fingerprint, remainder = the renderer's exact stdout bytes), written atomically
     via a `.tmp.$$` + `mv -f`. It follows the existing plain-file convention in that directory
     (compact-pressure.json, completion-hook-crash.streak, hook-latency/*.jsonl) and is NOT shipped:
     `/.ukit/` is in .gitignore and nothing under templates/ references it. A missing, empty,
     key-only, or key-mismatched cache is a re-render, never a wrong answer. Fingerprint uses
     `/usr/bin/stat -c` then `-f` (GNU first: BSD stat ACCEPTS a GNU format string and silently
     prints a filesystem summary instead of failing, so BSD-first would have produced a constant
     bogus key) plus `cksum` to catch same-size/same-mtime in-place edits. Rejected shasum/openssl
     (~22ms) and sha1: they cost more than the 9ms hit they are meant to protect.
  7. Hardcoded `/usr/bin/stat` is deliberate — the hook must not depend on PATH order for a
     correctness-critical read.
HANDOFF_TO_REVIEWER: yes — handoff-mode task, TDD contract, and a perf claim that TASK-236 re-measures.
NEXT: reviewer (must differ from unic/unic-code); then TASK-236 re-measures before/after using the
  same fixture shape (held stdin, hook-child lifetime) and must NOT quote p95=1539 as a real-session
  number — the real-session p95 is 61ms with zero rows >=1s.
```


## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: unic/unic-smart (matches handoff.reviewer.model=unic-smart)
EXECUTOR_MODEL: unic/unic-code
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/projectImportantFastPath.test.js
  result: 3 pass / 0 fail
  scoped regression: settingsTimeoutBudget 6/6 ; hookWatchdogCoverage 36/36 ; cmp .claude/hooks/project-important.sh templates/.claude/hooks/project-important.sh → IN SYNC (executor issue 5 resolved post-landing)
TEST_PLAN_COVERAGE: partial — cases 1/3/4 fully implemented (case 4 folded into case 1 as byte-compare vs a direct renderer run: acceptable equivalence); case 2 covers content-change but not its "touch" (mtime-bump-only) half
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - tests/hooks/projectImportantFastPath.test.js:104-118 — case 2 mutates content only; add a same-bytes `touch` assertion to pin the metadata half of the fingerprint (key includes mtime, so touch-only must invalidate by construction).
    - templates/.claude/hooks/project-important.sh:135 — `printf '%s\n%s' key OUTPUT` drops trailing newlines of OUTPUT; byte-parity holds for current single-\n-terminated envelopes (test 1 + bench prove it) but would silently diverge if the renderer ever emits trailing blank lines — cache with `printf '%s' "$key"$'\n'"$OUTPUT"` or document the invariant.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Invalidation is exact — fingerprint = stat metadata (mtime:size:inode) + cksum; GNU→BSD stat order claim verified live on this Mac (GNU -c fails, BSD -f parses); missing/empty/key-only/mismatched cache all fall through to a cold render; cache write recomputes the key after rendering so a racing edit cannot publish stale bytes. Held-stdin root cause (producer holds pipe, not renderer cost) is well-evidenced and the pre-staging exit genuinely removes that stall.
