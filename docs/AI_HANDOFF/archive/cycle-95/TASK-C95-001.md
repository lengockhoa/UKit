# TASK-001 — Tee-cache sweep: rotating scan window (BUG-1)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-001 row), §3 (BUG-1/2), §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 (BUG-1 evidence), §5 FR-001, §8, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`sweepTeeCache` stats only `eligibleNames[0..maxEntries-1]`, so expired tee files past the first
128 readdir names are never age-pruned (measured: 374 of 502 files expired, lowest expired index
127) and the count cap evicts the oldest of that head slice — newer than the expired backlog.
Replace the head slice with a circular window starting at an injectable random offset, in the
runtime file and its `src` mirror, keeping every cap and the return shape.

## Target Files

- `template_project/.claude/ukit/runtime/output-compression.mjs` — `sweepTeeCache` (loop at :481-488) gains `random = Math.random` option and scans `eligibleNames[(start + i) % L]` for `i < min(maxEntries, L)`; `maybeSweepTeeCache` (:509) forwards its `random` into the sweep options.
- `src/core/output/index.js` — identical change to its `sweepTeeCache` (:383-414) / `maybeSweepTeeCache`.
- `tests/liveness/teeSweepScanWindow.test.js` (new) — tests below.

Copy-only, not a source edit (gitignored installed twin): `.claude/ukit/runtime/output-compression.mjs`.

## Progress

- 2026-10-06T23:07:00 · milestone: green-impl · last-green: 5 files / 80 tests pass · files: tests/liveness/teeSweepScanWindow.test.js, template_project/.claude/ukit/runtime/output-compression.mjs, src/core/output/index.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `removes expired files that sort after the first maxEntries names` (runtime + src, `it.each`) | `removed > 0` and **every** removed name is from the expired set; on pre-fix code `removed === 0` (RED) | 300 fresh files named `a0000..a0299` (mtime now) + 300 expired files `z0000..z0299` (mtime now−8 d via `fs.utimesSync`); `maxFiles: 1000`, `random: () => 0.75` |
| 2 | unit (happy) | `scans every file when L <= maxEntries` | `{ sampled: true, scanned: 10, removed: 3 }` | 7 fresh + 3 expired files, default options |
| 3 | edge (boundary, wrap) | `never removes in-window files under the cap even when the window wraps` | `removed === 0`, all 200 files still present | 200 fresh files, `maxEntries: 128`, `random: () => 0.99` |
| 4 | edge (malformed input) | `tolerates random() returning NaN, 1 and -0.5` | no throw; `scanned === 128` for L = 300 in each case | 300 fresh files |
| 5 | edge (count cap ordering) | `count-cap eviction removes the oldest file in the scanned window` | with L = 130, `maxFiles: 129`, `maxEntries: 130`: the single removed file is the one with the oldest mtime | 130 fresh files with staggered mtimes (all < 7 d) |
| 6 | unit | `maybeSweepTeeCache forwards random to the sweep` | with `probability: 1` and a `random` stub returning 0 then 0.75, the expired far-end file is removed | fixture of case 1 |
| 7 | edge (missing dir) | `missing dir returns { sampled: true, scanned: 0, removed: 0 }` | exact object | non-existent path |

## Test Files

- `tests/liveness/teeSweepScanWindow.test.js` (new) — follow `tests/liveness/c22SweepCountCap.test.js` style (vitest imports, `mkTmp` with `fs.mkdtempSync(os.tmpdir())`, `afterEach` cleanup with `fs.rmSync(..., {recursive:true, force:true})` on the tmp dirs it created). Import the runtime twin from `../../template_project/.claude/ukit/runtime/output-compression.mjs` and the mirror from `../../src/core/output/index.js`.

## Verification Commands

```bash
yarn vitest run tests/liveness/teeSweepScanWindow.test.js tests/liveness/c22SweepCountCap.test.js tests/liveness/laneBBounds.test.js tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
cp template_project/.claude/ukit/runtime/output-compression.mjs .claude/ukit/runtime/output-compression.mjs && cmp template_project/.claude/ukit/runtime/output-compression.mjs .claude/ukit/runtime/output-compression.mjs
```

No lint/typecheck script exists in `package.json` (stated, not omitted).

## Acceptance Criteria

- [ ] All Test Cases pass; case 1 RED output on pre-fix code captured in the Executor Report.
- [ ] Runtime and `src` mirror implement the same contract (case 1 runs against both).
- [ ] `TEE_MAX_FILES`, `TEE_MAX_AGE_MS`, `TEE_SWEEP_MAX_ENTRIES`, `TEE_SWEEP_MAX_REMOVALS`, sampling probability unchanged.
- [ ] Return shape `{ sampled, scanned, removed }` unchanged.
- [ ] Installed twin `cmp` exits 0.

## Dependencies

- none

## Interfaces

- Consumes: (none)
- Produces: `sweepTeeCache(dir, { now, maxAgeMs, maxFiles, maxEntries, maxRemovals, random = Math.random } = {}) → Promise<{ sampled: true, scanned: number, removed: number }>`; `maybeSweepTeeCache(dir, { probability, random = Math.random, ...options } = {})` — same exported names in both files. TASK-002 implements the same window contract independently in other files (no shared helper — avoids a cross-task file dependency).

---

## Discussion

### 2026-10-06 · planner · claude-opus-5-5
- Window start: `const start = L > maxEntries ? Math.min(L - 1, Math.max(0, Math.floor((Number.isFinite(r = random()) ? r : 0) * L))) : 0`. Keep the `eligibleNames` filtering exactly as today.
- Existing `c22SweepCountCap.test.js` seeds backlogs larger than `maxEntries` and asserts count-cap eviction; with the default `Math.random` those assertions should still hold (they assert counts, not names). `c22SweepCountCap.test.js` is **read-only** for this task (TASK-002 runs in the same wave and also verifies against it). It must stay green unmodified; if a tee assertion there depends on head-of-list order, the implementation is wrong for this contract — stop and record it here (`→ @planner`) instead of editing that file.
- Measured evidence: `.ukit/storage/cache/tee` 502 files / 3.0 MB, 374 expired, min expired index 127 (APFS returns names alphabetically; names are command-slug + random).


## Executor Report
EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5-5
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  yarn vitest run tests/liveness/teeSweepScanWindow.test.js  (pre-fix code)
  Tests  4 failed | 14 passed (18)
   x tee sweep rotating scan window (runtime) > removes expired files that sort after the first maxEntries names -> expected 0 to be greater than 0
   x tee sweep rotating scan window (runtime) > maybeSweepTeeCache forwards random to the sweep -> expected 0 to be greater than 0
   x tee sweep rotating scan window (src) > removes expired files that sort after the first maxEntries names -> expected 0 to be greater than 0
   x tee sweep rotating scan window (src) > maybeSweepTeeCache forwards random to the sweep -> expected 0 to be greater than 0
Verification Output: |
  $ yarn vitest run tests/liveness/teeSweepScanWindow.test.js tests/liveness/c22SweepCountCap.test.js tests/liveness/laneBBounds.test.js tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
   ✓ tests/core/outputCompression.test.js (27 tests)
   ✓ tests/liveness/laneBBounds.test.js (16 tests)
   ✓ tests/liveness/c22SweepCountCap.test.js (6 tests)  (unmodified)
   ✓ tests/hooks/outputCompressionHook.test.js (13 tests)
   ✓ tests/liveness/teeSweepScanWindow.test.js (18 tests)
   Test Files  5 passed (5) / Tests  80 passed (80)
  $ cp template_project/.claude/ukit/runtime/output-compression.mjs .claude/ukit/runtime/output-compression.mjs && cmp ...
   cp: .claude/ukit/runtime/output-compression.mjs: No such file or directory  (exit 1) -- the gitignored installed twin does not exist in the worktree; orchestrator copies it in the main checkout.
Status: PASS
Note: Only the installed-twin cp/cmp could not run in the worktree (directory absent, gitignored); orchestrator must copy template runtime file to .claude/ukit/runtime/ and cmp. No test needs the twin. Window start formula per Discussion; random() called once per sweep (also when L <= maxEntries).

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5-5 (config handoff.reviewer.model = unic-smart)
EXECUTOR_MODEL: claude-sonnet-5-5 (Claude Code / feature-implementer) — differs from reviewer, isolation OK
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN: PASS
  command: yarn vitest run tests/liveness/teeSweepScanWindow.test.js tests/liveness/c22SweepCountCap.test.js tests/liveness/laneBBounds.test.js tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js ; cmp template_project/.claude/ukit/runtime/output-compression.mjs .claude/ukit/runtime/output-compression.mjs
  result: 80 pass / 0 fail (5 files); cmp exit 0 (twin already synced; cp not re-run)
TEST_PLAN_COVERAGE: all-followed (cases 1-7, runtime + src via describe.each; c22SweepCountCap.test.js unmodified and green)
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/liveness/teeSweepScanWindow.test.js:43-55 — RED for case 1 depends on APFS returning readdir names alphabetically (a* before z*); on Linux ext4 (hash order) / tmpfs (reverse-creation order) the pre-fix head slice would already include z* files, so the test passes on pre-fix code there. Add an order-independent assertion, e.g. two identical fixtures swept with random 0 vs 0.5 must remove different name sets (pre-fix ignores random → identical). Post-fix assertions remain robust on all filesystems.
    - template_project/.claude/ukit/runtime/output-compression.mjs:445 — signature comment `sweepTeeCache(dir, {now, maxAgeMs, maxFiles, maxEntries, maxRemovals})` omits the new `random` option; add it.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Fix logic verified: start clamped to [0, L-1], non-finite random → 0, windowSize = min(maxEntries, L), no duplicate stats on wrap; runtime and src diffs are byte-identical; prod callers use defaults. Re-running case 1 against pre-fix code in a temp worktree was refused by the UKit dangerous-command hook, so RED was confirmed analytically (pre-fix loop stats a0000..a0127 only on APFS → removed 0) plus the executor's concrete RED_OUTPUT.
