# TASK-003 — Baseline harness + report (tests, pack, latency, race, corruption)

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, §6 Integration/Performance, §8, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build `scripts/bench/memory-baseline.mjs` — a Node ESM harness that runs the fixed
baseline checklist (memory-scoped vitest set, `npm pack --dry-run --json`, CLI
search/recall latency, route-task + reinject-context mirror probes, multi-process write
burst, corrupt-store probe) against temp copies of the TASK-002 fixtures, and emits
`baseline-report.json` + `baseline-report.md` per the SPEC §5 FR-003 schema.

## Target Files

- `scripts/bench/memory-baseline.mjs` (new) — the harness.
- `tests/bench/memoryBaseline.test.js` (new) — smoke + report-schema tests.

Generated artifacts (harness output, not edited targets): `docs/AI_HANDOFF/inventory/baseline-report.json` + `baseline-report.md`.

## Progress

- 2026-09-24T21:24:00+07:00 · milestone: harness-green · last-green: `yarn test tests/bench/memoryBaseline.test.js` 5/5 pass + full harness run exit 0 · files: scripts/bench/memory-baseline.mjs, tests/bench/memoryBaseline.test.js, docs/AI_HANDOFF/inventory/baseline-report.json, docs/AI_HANDOFF/inventory/baseline-report.md · drift: baseline-report.{json,md} are declared generated artifacts in Target Files

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `--help` exits 0; smoke run writes schema-valid report | `node scripts/bench/memory-baseline.mjs --help` → exit 0; `--fixture-root tests/fixtures/memory-baseline --out <tmp>.json --runs 1 --skip pack,write-burst` → exit 0 and output JSON has keys meta/commands/latency/writeBurst/corruptStore/pack with meta.sha/version/node/os/arch/date present | corpus from TASK-002 |
| 2 | edge (concurrency) | `write-burst verdict recorded` | Report `writeBurst` = `{processes:4, writesPerProcess:10, expectedWrites:40, persistedWrites:<int>, lostUpdates:<int>, verdict ∈ {reproduced, not-reproduced, error}}` — measured, never asserted | temp copy of fixture store |
| 3 | edge (fault) | `corrupt-store probe leaves bytes unchanged` | After a read probe against a temp copy of the `corrupt-json` fixture, `corruptStore.fileBytesUnchanged === true` (sha256 before === after) and `wroteEmpty` is recorded | corrupt-json fixture |
| 4 | edge (privacy) | `report contains no prompt/body text` | Serialized report JSON contains no fixture payload strings and no record `content`/`summary` field values — only ids/counts/latency/exit codes | generated report |

## Test Files

- `tests/bench/memoryBaseline.test.js` — all four cases above (smoke run uses `--runs 1 --skip pack,write-burst` to stay fast; full run is a Verification Command).

## Verification Commands

```bash
yarn test tests/bench/memoryBaseline.test.js
node scripts/bench/memory-baseline.mjs --fixture-root tests/fixtures/memory-baseline --out docs/AI_HANDOFF/inventory/baseline-report.json
# Lint/typecheck: N/A — package.json defines no lint/typecheck script.
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Full harness run exits 0 and writes both `baseline-report.json` and `baseline-report.md`.
- [ ] Report `commands[]` covers the SPEC §5 FR-003 checklist (memory-scoped vitest set, `npm pack --dry-run --json`, CLI search+recall probes, route-task probe, reinject-context probe, write burst, corrupt store).
- [ ] `meta.fs` recorded as `local`; SMB noted absent (SPEC §14).
- [ ] Harness never touches the repo's own `.ukit/` store — all probes run against temp copies / fixture dirs.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (inventory — checklist cross-references the inventoried entry points)
- TASK-002 (fixture corpus — `--fixture-root` input and corrupt-json fixture)

## Interfaces

- Consumes: `tests/fixtures/memory-baseline/manifest.json` (TASK-002) — entries
  `{id, category, path, labels, sha256}`; inventory table paths (TASK-001) for the
  probe checklist. Entry points invoked: `node bin/ukit memory search|recall|add`,
  `node template_project/.claude/ukit/index/route-task.mjs "<probe>" --root <dir>`,
  `node template_project/.claude/ukit/runtime/reinject-context.mjs` (env
  `CLAUDE_PROJECT_DIR=<dir>`, stdin `{"session_id":"bench"}`).
- Produces: `docs/AI_HANDOFF/inventory/baseline-report.json` — schema per SPEC §5
  FR-003; metric ids consumed by TASK-004 `evidence` pointers and by W1+ gates.

---

## Discussion

### 2026-09-24 · planner · @slow (devin/swe-2)
Verdicts are data, not assertions: `reproduced` for the write burst is a valid GREEN
outcome (it proves the race exists — that IS the baseline finding). Harness exit codes:
0 = ran to completion, 1 = usage/fixture error, 2 = harness crash. Per-probe timeout
30s default → verdict `error`. Keep probe text out of the report: reference fixture
ids only (SPEC §7 privacy rule).

### 2026-09-24 · executor · @default (devin/swe-2)
Spec-vs-code deviation: SPEC §5 FR-003 checklist item 5 says `node bin/ukit memory
add`, but the CLI has no project-level `add` subcommand (only `memory --user add`
and `memory v2 list|show|promote|stale|migrate`). The write burst therefore uses
`node bin/ukit memory --user add` with `HOME` redirected to a temp dir seeded
with the fixture's `.ukit` state — same v2 `records.json` document, same
`mutateRecordStore`/`withFileLock` write path, still a temp copy of a fixture
store. Recorded here per spec-is-contract rule; flag for reviewer.

Environment note: the fresh worktree lacks the live `.claude/` mirror
(gitignored install artifact). `tests/hooks/sessionEpisode.test.js` requires
`.claude/settings.json` + `.claude/hooks/session-episode.sh`; I copied them from
the main checkout (SessionEnd block verified identical to template). Also
symlinked `node_modules -> ../../node_modules` so `yarn test`/`vitest` resolve.
Both are untracked/gitignored — the working-tree diff is unaffected.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec003 (feature-implementer)
SUMMARY: Built scripts/bench/memory-baseline.mjs — Node ESM harness running the
  full SPEC §5 FR-003 checklist (memory-scoped vitest set, npm pack --dry-run
  --json, cli-search/cli-recall latency probes, route-task + reinject-context
  mirror probes, 4×10 write burst, corrupt-store probe) against temp copies of
  the TASK-002 fixtures, emitting baseline-report.json + baseline-report.md.
  Added tests/bench/memoryBaseline.test.js covering all 4 task test cases.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented as written
  (smoke uses --runs 1 --skip pack,write-burst; write-burst uses --only).
FILES_CHANGED:
  - scripts/bench/memory-baseline.mjs: new harness (probes, redaction, report writers)
  - tests/bench/memoryBaseline.test.js: new — 5 tests covering the 4 required cases
  - docs/AI_HANDOFF/inventory/baseline-report.json: generated artifact (full run)
  - docs/AI_HANDOFF/inventory/baseline-report.md: generated artifact (full run)
  - docs/AI_HANDOFF/tasks/TASK-003.md: status/progress/discussion/this report
TESTS_ADDED:
  - tests/bench/memoryBaseline.test.js: --help exits 0; smoke run writes
    schema-valid report; corrupt-store probe leaves bytes unchanged; report
    contains no prompt/body text; write-burst verdict is measured and recorded
RED_OUTPUT: |
  FAIL tests/bench/memoryBaseline.test.js — beforeAll: expect(result.status).toBe(0)
  received 1 (harness file did not exist). 5 skipped / 1 failed.
VERIFICATION:
  command: yarn test tests/bench/memoryBaseline.test.js
  result: 5 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/bench/memoryBaseline.test.js (5 tests) 3768ms
    Test Files  1 passed (1)
    Tests  5 passed (5)
  command: node scripts/bench/memory-baseline.mjs --fixture-root tests/fixtures/memory-baseline --out docs/AI_HANDOFF/inventory/baseline-report.json
  result: exit 0 — both report files written
  output_excerpt: |
    commands=40 skipped=[] writeBurst=not-reproduced corruptStore=read-degrades-safely
    vitest-memory-set:pass:0 | pack:pass:0 | all 36 latency runs measured:0
    latency p50: cli-search 55ms, cli-recall 57ms, route-task 58ms, reinject-context 29ms
    writeBurst: 40/40 persisted, lostUpdates=0, verdict not-reproduced
    corruptStore: readOk=true fileBytesUnchanged=true wroteEmpty=false
    pack: fileCount=595 totalBytes=8016879
  command: yarn test tests/fixtures/memory-baseline.test.js tests/docs/memoryInventory.test.js
  result: 8 pass / 0 fail — no regression in related suites
ISSUES: |
  - Deviation (see Discussion): write burst uses `memory --user add` + redirected
    HOME because no project-level `memory add` subcommand exists. Same v2 store
    shape + same locked write path; spec text should be corrected in W1.
  - Baseline finding: write-burst verdict `not-reproduced` on local APFS —
    withFileLock fail-closed held at 4×10; SMB deferred per SPEC §14.
  - Worktree env fixes (gitignored, not in diff): copied live .claude mirror
    files + node_modules symlink so vitest/yarn resolve.
HANDOFF_TO_REVIEWER: yes — STATUS DONE, all verification fresh this turn
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/bench/memoryBaseline.test.js
  result: 5 pass / 0 fail / exit 0 (fresh, this review)
  command: node scripts/bench/memory-baseline.mjs --fixture-root tests/fixtures/memory-baseline --out docs/AI_HANDOFF/inventory/baseline-report.json
  result: exit 0 — 40 commands, skipped=[], writeBurst=not-reproduced, corruptStore=read-degrades-safely; both .json + .md rewritten
TEST_PLAN_COVERAGE: all-followed — 4 required cases implemented (5 tests); RED_OUTPUT shows real failing beforeAll output (status 1, harness absent)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: scripts/bench/memory-baseline.mjs:387 — `entry.timedOut` is a dead read: runCommand's resolved entry (line 160) never sets `timedOut` (only the spawn-failure path at line 141 does). Harmless because timed-out probes get exitCode -1, but misleading — either include `timedOut` in the entry or drop the check.
    - file: scripts/bench/memory-baseline.mjs:247-276 — probePack runs `npm pack --dry-run --json` twice (once via runCommand, once capturing stdout). Correct but wasteful; a single captured spawn could serve both the commands[] entry and the stats.
    - file: scripts/bench/memory-baseline.mjs:336-337 — `lostUpdates = expectedWrites - persistedWrites` counts spawn-failed writes as lost updates, so `reproduced` can be triggered by CLI failures rather than a lock race. Spec-conformant (SPEC defines lostUpdates as expected-vs-persisted) and `spawnFailures` is reported for disambiguation — noted for W1+ gate interpretation, not a defect.
    - file: scripts/bench/memory-baseline.mjs:76-97 — `--timeout` value and `--only`/`--skip` ids are unvalidated (NaN timeout → immediate SIGKILL on every probe; unknown probe ids silently ignored). Robustness nit only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor model == reviewer model (devin/swe-2) — same-model refusal waived under the standing human-approved Model-Tier Guard Override (PLAN.md §Model-Tier Guard Override); review proceeded with independent re-verification. Spec deviation (`memory --user add` + redirected HOME vs spec's nonexistent `memory add`) is justified: same v2 records.json document through mutateRecordStore/withFileLock (verified src/core/memory/recordStore.js:92-101, src/core/userPaths.js:4-5 honors HOME env); SPEC text should be corrected in W1. Harness never touches repo .ukit/ — all probes run on mkdtemp copies; privacy redaction verified (probe args recorded as `<probe>`, payload test asserts no fixture strings in report).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host (devin/swe-2) — reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C55 precedent). Reviewer independently re-ran Verification Commands.
