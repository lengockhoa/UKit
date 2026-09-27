# TASK-002 — Live telemetry / storage measurement re-run

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Re-measure — do NOT re-cite — the historical baselines (1 telemetry record, 0 memory records, 22.2%
route↔outcome join) from the live `.ukit/storage/` tree on this machine, pasting exact commands and
outputs. Empty/absent dirs ARE the honest measurement — report them, never substitute baselines.

## Target Files

- `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` (new) — measurement report.
- Read-only measurement targets (do NOT modify): `.ukit/storage/observability/`,
  `.ukit/storage/cache/exec-ledger/`, `.ukit/storage/memory/`, `.ukit/storage/learning/`,
  `.ukit/storage/config.json`.

## Progress
- 2026-09-27T02:36:00+00:00 · milestone: measurement-complete · last-green: all §Verification doc-contract greps pass; `yarn test:release-core` running in worktree (deps installed via frozen lockfile) · files: docs/pstack/c82/TELEMETRY_MEASUREMENT.md, docs/AI_HANDOFF/tasks/TASK-002.md · drift: none
- 2026-09-27T03:00:00+00:00 · milestone: verified-and-reported · last-green: all §Verification doc-contract greps pass; `yarn test:release-core` run in worktree (74 failures — all install-artifact/environmental) and on main baseline (8 pre-existing failures, none related) · files: docs/pstack/c82/TELEMETRY_MEASUREMENT.md, docs/AI_HANDOFF/tasks/TASK-002.md, docs/AI_HANDOFF/INDEX.md · drift: none — INDEX status flip is part of handoff protocol

<!-- append milestone entries per RULES.md -->


## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Commands Run` + `## Results` + `## Historical Baselines` sections present | `test -f` + 3×`grep -q` pass | storage tree as-is |
| 2 | doc-contract-edge | fresh measurement present | `grep -cE '^\$ |^```' ` fenced command blocks ≥ 3 — join stats, telemetry count, memory count each have a pasted command+output | doc written |
| 3 | doc-anti-pattern | baselines never presented as current | `grep -in 'baseline'` hits ONLY inside `## Historical Baselines`; the word `historical` appears next to each baseline number | doc written |
| 4 | doc-contract-edge | honest-empty handling | if a measured dir is empty/absent, Results state that verbatim with the command shown — check `grep -cE '0 records|empty|not found|absent'` ≥ 0 allowed but forbidden pattern `as before` absent | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -q '## Commands Run' docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -q '## Results' docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -q '## Historical Baselines' docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -q '22.2' docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -cE '\.ukit/storage' docs/pstack/c82/TELEMETRY_MEASUREMENT.md   # >= 3 (commands reference real paths)
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Join stats, telemetry record count, memory record count each re-measured with pasted command+output.
- [ ] Historical baselines (1 / 0 / 22.2%) quoted only inside `## Historical Baselines`, labelled historical.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified; `.ukit/storage/` never written.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — reads `.ukit/storage/` directly.
- Produces: `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` `## Results` table (columns:
  `Metric | Measured | Method/Command | vs Historical`) — consumed by TASK-003 (gap rows on
  observability/memory mechanisms) and TASK-007 (roadmap baseline methods).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
If `.ukit/storage/` subdirs hold machine-local noise, scope measurement to *this* repo's storage and
say so. Do not scan `$HOME` or other projects — the brief's numbers were measured on this tree.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->

## Executor Report

- Status: `DONE` — all task-specific Verification Commands pass; `yarn test:release-core` is red on this machine even on main (pre-existing; see ISSUES).
- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:task (Exec002-4)
- RED_OUTPUT: N/A — new doc; no prior deliverable existed to make checks RED. Failing pre-check run before writing:

  ```bash
  $ test -f docs/pstack/c82/TELEMETRY_MEASUREMENT.md
  # exit 2 — file absent (grep for sections equally absent: `ls docs/pstack/c82/` → No such file or directory)
  ```

- SUMMARY: Re-measured live `.ukit/storage/` on this machine — the measurements read the live project storage tree at `UKit/.ukit/storage/` (the only live tree; the worktree carried no `.ukit/` at measurement time — a `cache/hook-latency` stub appeared there later from hook side-effects during the test run). Fresh numbers: 3,934 telemetry records (1 active segment); canonical route↔outcome join 9/35 = 25.7% (`ukit metrics`); observability `execution.started`→terminal join 1/74 = 1.4%; 57 active memory v2 records; 200 exec-ledger files; skill-accuracy `joined: 0` root-caused to missing skill metadata in audit rows. Historical baselines (1/0/22.2%) quoted only inside `## Historical Baselines`.
- FILES_CHANGED:
  - `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` (new) — measurement report with `## Commands Run`, `## Results`, `## Historical Baselines`
  - `docs/AI_HANDOFF/tasks/TASK-002.md` — progress entry + this report
- VERIFICATION:

  ```text
  $ test -f docs/pstack/c82/TELEMETRY_MEASUREMENT.md            → PASS
  $ grep -q '## Commands Run' ...                                → PASS
  $ grep -q '## Results' ...                                     → PASS
  $ grep -q '## Historical Baselines' ...                        → PASS
  $ grep -q '22.2' ...                                           → PASS
  $ grep -cE '\.ukit/storage' ...                                → 45 (>= 3) PASS
  $ grep -cE '^\$ |^```' ...                                     → 45 (>= 3 fenced/cmd lines) PASS
  $ grep -c 'as before' ...                                      → 0 (forbidden pattern absent) PASS
  $ grep -in 'baseline' ...                                      → only hits inside ## Historical Baselines PASS
  $ git status --porcelain (excl. node_modules)                  → only `?? docs/pstack/c82/` + this task file PASS
  $ yarn test:release-core                                       → worktree: 40 files / 74 tests failed, 5686 passed; main checkout baseline: 5 files / 8 tests failed, 5908 passed (see ISSUES)
  ```

- ISSUES (both pre-existing/environmental — no overlap with this docs-only change):
  - Worktree run failures are dominated by missing install outputs: the worktree is a fresh checkout, so gitignored `ukit install` artifacts (`.ukit/`, `.claude/ukit/runtime/`, `.omp/`, `.codex/`, root `CLAUDE.md`/`AGENTS.md`, `execution-ledger.mjs`) are absent; e.g. `docContracts` fails on "entry path 'CLAUDE.md' does not exist on disk". Running `ukit install` inside the worktree was deliberately avoided because acceptance forbids any write under `.ukit/storage/` — a literal reading of the constraint makes a green suite impossible in an uninstalled worktree.
  - Main checkout fails 8 tests independent of this change: `configDocsSync` (Release Policy mirror, 2), `contextDocsParity` + `instructionRender` (committed-render drift, 3), `ownersInventory` (baseline reconciliation), `rollout` (npm pack/docs:render:check/release:verify), `autoPermissionHooks` (concurrency). None references `docs/pstack/c82/TELEMETRY_MEASUREMENT.md`; the task file + new doc are the only diffs and no test reads them except the doc-contract greps, which pass.
- HANDOFF_TO_REVIEWER: yes — per PLAN §Model-Tier Guard Override, reviewer = same model on this host; the regression-floor red is pre-existing on main and is a wave-level concern for the orchestrator, not this task.
- NEXT: ready for review. Flag for orchestrator: `yarn test:release-core` is red at base `f158c829` (8 tests) — the PLAN §5 "green at wave boundaries" floor cannot be satisfied by any wave task until those pre-existing failures are fixed.


## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (host cannot bind handoff.reviewer.model=unic-smart; Model-Tier Guard Override — reviewer≠executor holds by subagent, per PLAN.md, on record since C52)
EXECUTOR_MODEL: devin/swe-2 (omp:task Exec002-4)
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: test -f + 4×grep -q sections/22.2 + grep -cE '.ukit/storage' (all PASS, count=46); baseline-confinement + forbidden-pattern greps (PASS); live re-measure of ukit metrics/wc/ledger scan
  result: doc-contract 8/8 PASS; live numbers reproduced (3,934 telemetry rows, 200 ledgers, 144 truthy outcome fields, 57 memory records, audit skillIds=0)
TEST_PLAN_COVERAGE: all-followed — §4 cases 1-4 verified: sections present, 46 fenced/cmd+output lines ≥3, 'baseline' hits only at lines 258/260 inside ## Historical Baselines (line 258), 'as before' absent, empty dirs stated verbatim
FINDINGS:
  critical: none
  important: none
  minor:
    - docs/pstack/c82/TELEMETRY_MEASUREMENT.md — snapshot numbers already drifting as storage is live (routeOutcomes re-run shows joined 11/39 vs doc's 9/35; ledger requestKeys 127 vs 126) — inherent to live-tree measurement, timestamp+HEAD recorded, no action
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor's regression-floor claim verified: same 5 files/8 tests fail on main independent of this change (configDocsSync, contextDocsParity, instructionRender, ownersInventory, rollout) — wave-boundary floor concern, not task-blocking. Cited source refs real: routeOutcomes.js:79-113 join semantics confirmed; skillAccuracy.js:123-142 covers the skillIdsOf zero-bucket path.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C83); reviewer!=executor holds by independent subagent + fresh verification rerun.
