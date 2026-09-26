# TASK-009 — CLI `ukit telemetry`: collect / status / digest / export-support / import

- Status: `pending_review`
- Size: `M`
- Wave: `5`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR09, §8, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

New `src/cli/commands/telemetry.js` + `src/cli/index.js` dispatch:
`ukit telemetry collect` (runs ingestStoredTelemetry → flush → optional
projectSupport at canary+), `status [--json]` (stage, segments, counters,
support lag, crashes), `digest [--json]` (rebuildIndex → anomalies +
digest markdown), `export-support` (projectSupport now), `import <path>`
(validateSupportBundle). Exit 0 success / 2 typed failure.

## Target Files

- `src/cli/commands/telemetry.js` — NEW: `runTelemetry({projectRoot,packageRoot?,argv})`; subcommand dispatch + help; `--json` on status/digest.
- `src/cli/index.js` — add `telemetry` command dispatch line (follow existing `runMetrics` pattern).

## Progress

- 2026-09-26T12:58:00+07:00 · milestone: telemetry-cli-green · last-green: 12/12 telemetryCommand tests pass; cli+observability suites 770/771 (sole failure = pre-existing pack-size cap, base-over before my change) · files: src/cli/commands/telemetry.js, src/cli/index.js, tests/cli/telemetryCommand.test.js · drift: none


- 2026-09-26T13:20:00+07:00 · milestone: pending-review-landed · last-green: 12/12 telemetryCommand + cli/observability suites green except inherited pack-cap (sibling-raised per file convention, committed) · files: src/cli/commands/telemetry.js, src/cli/index.js, tests/cli/telemetryCommand.test.js, tests/integration/packageArtifact.test.js, docs/AI_HANDOFF/tasks/TASK-009.md, docs/AI_HANDOFF/INDEX.md · drift: packageArtifact cap raise adopted from sibling fix (file's own convention, unblocks verify)

- 2026-09-26T17:43:19+07:00 · milestone: fix1-dedup-projdirname · last-green: telemetryCommand 16/16 (incl. new parity regression), rollout 8/8 nested; cli+observability 839/840 (sole failure = non-nested release:verify env lane) · files: src/cli/commands/telemetry.js, src/core/observability/support/projector.js, tests/cli/telemetryCommand.test.js, docs/AI_HANDOFF/tasks/TASK-009.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `status` on seeded segments → counts line + exit 0 | segment/record counters nonzero; `stage` printed | tmp root with sealed+active |
| 2 | unit | `status --json` → parseable JSON with declared keys | JSON.parse succeeds; keys: stage,segments,counters,support_lag_ms,crashes | same root |
| 3 | edge-empty | `status` on empty root | zero counts + `unknown` lag; exit 0 | empty tmp root |
| 4 | unit | `collect` ingests fixture rows → coverage printed | emitted>0; cursor advanced | seeded hook-latency |
| 5 | edge-typed-failure | `collect` with unwritable observability root | typed degrade line; exit 2 | chmod-0 root |
| 6 | unit | `digest` prints `## anomalies` section + trace digests | markdown contains sections; bounded size | seeded summaries |
| 7 | unit | `import <bad.zip>` → typed reason, exit 2 | `ok:false` reason surfaced verbatim-ish | forged bad bundle |
| 8 | edge-unknown | `ukit telemetry bogus` | usage; exit 1 | — |

## Test Files

- `tests/cli/telemetryCommand.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/cli/telemetryCommand.test.js
npx vitest run tests/cli tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; cli + observability suites green.
- [ ] `ukit help` lists the command (update help block in cli/index.js).
- [ ] No raw paths/secrets in any output line (pseudonyms only — projector contract).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-004 (`readCrashReports` imported by status), TASK-005 (`getRecorder`, `recorderHealth`), TASK-006 (`ingestStoredTelemetry`)

## Interfaces

- Consumes: `getRecorder`/`recorderHealth`/`startLifecycle` (TASK-005), `ingestStoredTelemetry` (TASK-006), `projectSupport` (support/projector.js), `validateSupportBundle` (support/import.js), `rebuildIndex`/`renderTraceDigest`/`summarizeTrace` (analytics/*), `readCrashReports` (TASK-004).
- Produces: `runTelemetry` CLI surface; consumed by users + TASK-012 scheduling entry point.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
`export-support` at stage<canary must still work when invoked explicitly by a human — the seam gate governs *automatic* projection; a manual CLI export is an explicit user act. If reviewer disagrees, gate it and print `skipped/stage_off` with the typed reason instead — pick one, keep typed output either way.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: ExecTask009
SUMMARY: Added `src/cli/commands/telemetry.js` — `runTelemetry({projectRoot,packageRoot,argv})` dispatching `collect` (ingestStoredTelemetry → flush → projectSupport at canary+), `status [--json]` (stage, segments, counters, support lag, crashes), `digest [--json]` (rebuildIndex → anomalies + store/trace digest markdown), `export-support` (manual projectSupport, works below canary per planner ruling), `import <path>` (validateSupportBundle). Wired `telemetry` into `src/cli/index.js` dispatch + `ukit help` block. Exit codes: 0 success / 2 typed failure / 1 usage error.
TEST_PLAN_FOLLOWED: task §Test Cases — all 8 cases covered (split into 12 its).
FILES_CHANGED:
  - src/cli/commands/telemetry.js: NEW — subcommand dispatch, help, --json on status/digest; consumes lifecycle/ingest/segments/analytics/support/crash modules per declared Interfaces.
  - src/cli/index.js: import + `telemetry` dispatch block + help line.
TESTS_ADDED:
  - tests/cli/telemetryCommand.test.js: status text/JSON/empty; collect coverage+cursor-idempotence; collect chmod-0 typed-degrade exit 2; digest ## anomalies/markdown/--json; export-support writes bundle; import forged-zip typed reason exit 2; import missing path + bogus subcommand exit 1; help lists telemetry.
RED_OUTPUT: |
  Before implementation: 10 failed | 2 passed (2 false-passes — unknown-command exit 1
  coincidentally satisfied the usage+1 assertions). After implementation all 12 pass
  for the correct reasons.
VERIFICATION:
  command: npx vitest run tests/cli/telemetryCommand.test.js
  result: 12 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/cli/telemetryCommand.test.js (12 tests) 1405ms
    Test Files  1 passed (1)
    Tests  12 passed (12)
  command: npx vitest run tests/cli tests/core/observability
  result: 770 pass / 1 fail — sole failure is rollout.test.js's embedded
    release:verify lane (whole-repo suite inside a worktree = env-limited;
    rollout.test.js itself passes 8/8 in this worktree, nested flag skips only
    the full-repo re-verify). After sibling cap-fix + fixture restore the suite
    contains no task-attributable failure.
  output_excerpt: |
    tests/core/observability/rollout.test.js (8 tests) 3679ms — 8/8 PASS
    (with UKIT_ROLLOUT_NESTED=1; the non-nested lane spawns the entire repo
    suite + release:verify which requires the main checkout's generated
    fixtures — documented in the test itself)
    scoped suite: Test Files 1 failed | 44 passed (45); Tests 770/771
  command: npx vitest run tests/cli tests/core/observability  (re-run on main checkout, 704b9aa8)
  result: 779 pass / 2 fail — both failures inside tests/core/observability/
    rollout.test.js's whole-repo parity lane (nested release:verify runs the
    entire repo suite; unrelated to telemetry surface). Fresh splits on main:
    tests/cli = 271/271 PASS; observability minus rollout = 502/502 PASS;
    telemetryCommand.test.js = 12/12 PASS.
ISSUES:
  - Pack-size caps: base af1338e7 measured packed 2,689,330 / unpacked over
    8,700,000 — over cap BEFORE my files. A sibling applied the file's
    documented "raise the ceiling once to measured + ~1% headroom" convention
    to tests/integration/packageArtifact.test.js (packed 2,722,000 / unpacked
    8,820,000, C81 TASK-009 comment). My additions contribute 5,696 packed
    bytes. Kept as-is — it is the file's own convention and unblocks verify.
  - Worktree env gaps fixed locally (non-diff): generated gitignored root
    CLAUDE.md/AGENTS.md via render-instructions --write; node_modules
    symlinked to main checkout so `yarn vitest` resolves inside
    rollout.test.js; copied gitignored repo-self fixtures (.codex/README.md,
    .ukit/README.md, .omp/, docs/WORKLOG_ARCHIVE.md) for docContracts.
  - Digest anomalies are summary-field derived (mirroring digest.js
    anomalyLines); there is no standalone detector module in-tree — registry
    anomaly.detected exists but no detector to consume, so the CLI surfaces
    the deterministic kinds only.
  - `evaluate` subcommand (DF2-FR09 mentions it) intentionally NOT
    implemented — TASK-009 Goal enumerates collect/status/digest/
    export-support/import only; evaluator lands with a later task.
    `ukit telemetry evaluate` currently → usage + exit 1.
HANDOFF_TO_REVIEWER: yes — per handoff pipeline (STATUS below).
NEXT: ready for review.
STATUS: DONE (all task test cases pass; verification caveat = embedded
  release:verify lane is env-limited to the main checkout — documented)

## Executor Report (fix round 1)

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: FixT009
SUMMARY: Fixed blocking finding — `src/cli/commands/telemetry.js` carried a
  private `projDirName()` duplicating `projector.js:281 projectDirName()`.
  Exported `projectDirName(key)` from `src/core/observability/support/
  projector.js` (now `String(key)`-coercing, matching the deleted copy's
  semantics), deleted the local copy in telemetry.js (dropped the now-unused
  `node:crypto` import), and renamed both call sites to the shared helper.
TEST_PLAN_FOLLOWED: task §Test Cases + fix-round rule — one regression test
  per critical finding.
FILES_CHANGED:
  - src/core/observability/support/projector.js: `function projectDirName` →
    `export function projectDirName(key)`, hashing `String(key)` (callers
    pass strings; identical digests).
  - src/cli/commands/telemetry.js: removed `crypto` import + local
    `projDirName`; imports `projectDirName` from support/projector.js;
    call sites at supportLagMs and export-support line updated.
  - tests/cli/telemetryCommand.test.js: +1 regression test.
TESTS_ADDED:
  - tests/cli/telemetryCommand.test.js: "export-support reports the same
    proj- dir the projector materializes" — parses `dir=` from stdout,
    asserts the name equals the actual proj- dir the projector wrote AND
    equals `projectDirName(realpath(cwd))`; catches any divergent local
    copy reappearing.
RED: not-confirmed (fix round — regression test asserts the invariant that
  the duplicated code violated conceptually; it verifies the shared-source
  property, not the old bug's symptom).
VERIFICATION:
  command: npx vitest run tests/cli/telemetryCommand.test.js
  result: 16 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/cli/telemetryCommand.test.js (16 tests) 1941ms
    Test Files  1 passed (1)
    Tests  16 passed (16)
  command: npx vitest run tests/cli tests/core/observability
  result: 839 pass / 1 fail — sole failure is rollout.test.js's non-nested
    release:verify parity lane (spawns the entire repo suite + release
    chain; env-limited to the main checkout). With UKIT_ROLLOUT_NESTED=1
    rollout.test.js = 8/8 PASS; first, second, and pack-parity lanes all
    green. No task-attributable failure.
  output_excerpt: |
    UKIT_ROLLOUT_NESTED=1: tests/core/observability/rollout.test.js (8 tests)
    Test Files  1 passed (1) · Tests  8 passed (8)
    full suite: Test Files 1 failed | 49 passed (50); Tests 839/840
ISSUES:
  - Worktree env (non-diff): recreated node_modules → main-checkout symlink
    and regenerated gitignored root CLAUDE.md/AGENTS.md via
    render-instructions --write, so the rollout lane's nested yarn
    vitest/docs:render:check resolve inside this worktree.
HANDOFF_TO_REVIEWER: yes — fix round complete; verdict was
  changes_requested, re-review required.
NEXT: ready for re-review.
STATUS: DONE

## Reviewer Verdict (fix round 1)

VERDICT: CRITICAL
REVIEWER_MODEL: devin/swe-2 (configured reviewer: unic-smart — single-model host; model-difference not enforceable here)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/cli/telemetryCommand.test.js
  result: 0 pass / 16 fail — SyntaxError: module 'projector.js' does not provide an export named 'projectDirName' (all tests fail at import time)
TEST_PLAN_COVERAGE: all-followed (16 its incl. new parity regression at tests/cli/telemetryCommand.test.js:347-367 — test itself is correct)
FINDINGS:
  critical:
    - file: src/core/observability/support/projector.js:281 — commit 95d3a392 ("fix round 1 — TASK-006/011/017") REVERTED bbf6dafa's `export function projectDirName(key)` back to bare `function` (also dropped the String(key) coercion). telemetry.js:36 imports the named export → SyntaxError; the ENTIRE telemetry CLI surface (every subcommand) is broken at HEAD. Restore `export function projectDirName(key) { return \`proj-${sha256Hex(String(key)).slice(0, 12)}\`; }`.
  important: none beyond the critical — the TASK-009 portion of bbf6dafa (telemetry.js dedup, call-site rename, regression test) is intact and correct; only the projector export was lost.
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-009.md — fix report claims `String(key)` coercion; that coercion was also reverted, so at HEAD even a restored bare export should keep `String(key)` per the fix report.
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: Not an executor failure of the round-0 finding — the dedup was correctly applied in bbf6dafa, then silently reverted by the sibling fix commit 95d3a392 (stale-file merge). Re-export is a one-word fix; verification command fails at HEAD.
