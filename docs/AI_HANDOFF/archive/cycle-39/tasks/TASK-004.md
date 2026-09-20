# TASK-004 — `ukit doctor` hook-chain health check (failure-taxonomy observability)

- Status: `approved_minor`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `M`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `claude (code-reviewer)`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-005
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Give the chain-runner failure taxonomy a production-facing watch (report §7
residual risk): `ukit doctor` scans recent
`.ukit/storage/cache/hook-latency/*.jsonl` rows for `hook-chain-runner`
entries and reports non-`ok` outcomes by failureKind — `timeout` /
`budget-exhausted` / `output-overflow` on fail-closed gates surfaces as a
warning; clean or absent telemetry is a pass/info, never a failure.

## Target Files

- `src/core/hookChainDoctor.js` — new module exporting a check function
  (signature in Interfaces) that reads the hook-latency dir and returns a
  structured result `{ label, passed, severity, detail, remedy, counts }`.
- `src/cli/commands/doctor.js` — wire the check into `runDoctor` output
  (same `[UKit]   ✓/✗` line style as existing checks; advisory severity —
  a warning must NOT flip doctor's overall exit behavior).
- `tests/cli/hookChainDoctor.test.js` — new test file (cases below).

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | check passes and reports counts when recent telemetry has only `outcome:"ok"` chain rows | `passed:true`, `severity:"info"` (or none), counts include total rows scanned | temp dir with 1 jsonl file of `{"hook":"hook-chain-runner","outcome":"ok",...}` rows |
| 2 | edge | check passes (not warn) when telemetry dir does not exist or is empty | `passed:true`, detail notes "no telemetry" — missing data is unknown, not failure | empty temp dir / nonexistent path |
| 3 | edge (different kind) | check warns when rows show `timeout`/`budget-exhausted`/`output-overflow` outcomes | `passed:false` or `severity:"warning"` (executor picks the doctor convention used by `permissionDoctor`/`unattendedDoctor`), detail names failureKinds + counts, remedy points at `.ukit/storage/cache/hook-latency/` | fixture rows with `outcome:"timeout"` and `outcome:"budget-exhausted"` |
| 4 | regression | malformed jsonl lines are skipped, not fatal — a corrupt line never crashes the check | check still returns a result; corrupt lines ignored | fixture file mixing valid rows with `not-json{{{` lines |
| 5 | integration | `runDoctor` output includes the hook-chain health line | doctor stdout contains the check label | run `runDoctor` (or the check wiring) against a temp project root with telemetry fixture |

## Test Files

- `tests/cli/hookChainDoctor.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn test tests/cli/hookChainDoctor.test.js
yarn test tests/cli/doctorCommand.test.js   # stays green
node bin/ukit doctor                        # chain-health line visible
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan (`tests/cli/`).
- [ ] `node bin/ukit doctor` prints the hook-chain health line on this repo
      (telemetry exists — expect a real counts summary).
- [ ] Advisory posture: warnings never make doctor exit non-zero.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) <!-- hoặc TASK-xxx phải done trước -->

## Interfaces

- Consumes: telemetry row schema v1 from
  `templates/.claude/ukit/runtime/hook-telemetry.mjs` —
  `{v,ts,hook:"hook-chain-runner",outcome,budgetExhausted,scripts:[{scriptName,code,killed,failureKind,elapsedMs}],...}`;
  rows live in `.ukit/storage/cache/hook-latency/<session>.jsonl`
  (`buildRuntimePaths` / `buildPathConfig` resolve the project root —
  follow the pattern `unattendedDoctor.js`/`permissionDoctor.js` use).
- Produces: `inspectHookChainHealth({ projectRoot, ... }) →
  Promise<{ label: string, passed: boolean, severity?: 'warning'|'info',
  detail?: string, remedy?: string, counts: Record<string, number> }>`
  — doctor.js renders it in the existing check-list style.

---

## Discussion

### 2026-09-20 · planner · claude-opus-4-6 (unic-smart)
Keep the scan bounded: only the newest N session files or rows within a
recent window (e.g. last 24h / last ~5k rows) — the dir is 9MB/60+ files
and doctor must stay fast. Prefer reading file mtimes to select candidates
rather than parsing everything. Severity convention: mirror what
`permissionDoctor.js` does for warnings so rendering stays uniform.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT:
  ```
  FAIL tests/cli/hookChainDoctor.test.js
  Error: Failed to load url ../../src/core/hookChainDoctor.js (resolved id: ../../src/core/hookChainDoctor.js) in tests/cli/hookChainDoctor.test.js. Does the file exist?
   Test Files  1 failed (1)
        Tests  no tests
  ```
  (suite-level RED — module under test did not exist yet)
- Verification Output:
  ```
  $ yarn test tests/cli/hookChainDoctor.test.js
   ✓ tests/cli/hookChainDoctor.test.js (5 tests) 44ms
   Test Files  1 passed (1)
        Tests  5 passed (5)

  $ yarn test tests/cli/doctorCommand.test.js   # stays green
   ✓ tests/cli/doctorCommand.test.js (38 tests) 582ms
   Test Files  1 passed (1)
        Tests  38 passed (38)

  $ node bin/ukit doctor
  [UKit] Hook-chain checks:
  [UKit]   ✓  hook-chain health (info)
  [UKit]      detail: no telemetry — no hook-chain-runner rows in .ukit/storage/cache/hook-latency/ (unknown, not failure)
  ```
  Live warning path verified by seeding a `outcome:"timeout"` row:
  ```
  [UKit]   ✗  hook-chain health (warning)
  [UKit]      detail: 2 chain row(s) scanned — fail-closed outcomes: timeout=1
  [UKit]      remedy: Inspect recent rows in .ukit/storage/cache/hook-latency/ ...
  ```
  `node bin/ukit doctor` exit code remained 0 under the warning (advisory confirmed).
- Status: done — awaiting review
- Note:
  - New `src/core/hookChainDoctor.js` exports `inspectHookChainHealth({ projectRoot })`
    returning `{ label, passed, severity, detail, remedy, counts }` per Interfaces.
  - Bounded scan per planner discussion: only `.jsonl` files with mtime inside
    the last 24h, newest 32 files, ≤512KB tail-read per file, ≤5000 chain rows
    total. Malformed lines skipped, never fatal; non-chain hooks filtered out.
  - Convention: mirrors permissionDoctor — `severity:'warning'` +
    `remediationClass:'advisory'` so doctor prints ✗ + (warning) + remedy but
    the check never enters the blocking set (exit code untouched).
  - `doctor.js` renders a dedicated `[UKit] Hook-chain checks:` section after
    the permission report.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: reviewer reran `yarn test tests/cli/hookChainDoctor.test.js` (5/5 pass) + live `node bin/ukit doctor` on this repo → `✓ hook-chain health (info)` with real counts (3423 rows / 32 files). Seeded a temp `review-seed.jsonl` with `outcome:"timeout"` + `outcome:"budget-exhausted"` rows → doctor printed `✗ hook-chain health (warning)` + remedy, exit code stayed **0**, "All checks passed." — advisory posture verified end-to-end; seed file removed.
- FINDINGS:
  - Taxonomy is REAL in `templates/.claude/ukit/runtime/hook-chain-runner.mjs`: `chainFailureKind` maps overflow→`output-overflow`, timeout→`timeout`, signal→`signal`, spawn→`error`, non-zero→`exit-code`; row `outcome` = `budget-exhausted` | firstFailure.failureKind | `ok` — exactly what the check keys on. FAILURE_OUTCOMES additionally covers `signal`/`error` (present in the taxonomy, correct to flag).
  - Bounds enforced as claimed: 24h mtime window → newest 32 files → ≤512KB tail-read/file (first partial line dropped) → ≤5000 chain rows parsed; malformed lines skipped, unreadable files skipped, missing dir → pass. No path flips exit code: `hookChainHealth` never enters `allFailedChecks`/`blockingFailures` (doctor.js:487-489).
  - MINOR (non-blocking): (a) `exit-code` outcome is NOT flagged — a non-zero natural exit (incl. a deliberate deny) renders as "all outcome:ok"-adjacent pass since detail says `all outcome:ok` only when failureKinds is empty; with exit-code rows the detail still claims all-ok, which is mildly misleading (counts do record it). Spec's named taxonomy excludes exit-code, so defensible — but a gate exiting 2 as a deny shows up as a clean pass. (b) `fs.readdir`+`stat` runs over ALL `.jsonl` entries before the 32-file cap — a pathological 10k-file dir pays O(n) stats; can't hang (bounded), but the mtime filter could run on `stat` lazily. (c) No test exercises the bounds themselves (24h window, 32-file cap, 512KB tail, 5k rows) — bounds are verified by reading the code, not by tests; task didn't require it. (d) Detail text "fail-closed outcomes" overstates — the outcome taxonomy doesn't distinguish fail-closed from advisory scripts; an advisory script's timeout also warns (safe direction, but the wording isn't literally true).
- NEXT_STATUS_FOR_INDEX: `approved_minor`
