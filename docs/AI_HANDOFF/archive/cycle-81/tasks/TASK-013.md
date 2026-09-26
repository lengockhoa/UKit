# TASK-013 — Outcome signals: `outcome.observed` from feedback + verification

- Status: `pending_review`
- Size: `S`
- Wave: `7`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR13, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`evaluation/outcomes.js` exposes `recordOutcome({recorder,ref,verdict,kind,
source})` → emits `outcome.observed` records. Wire `ukit feedback` (manual
wrong-route labels) and feedback-event ingestion so user acceptance signals
land as canonical records joinable to traces by `trace_ref`/`execution_ref`.

## Target Files

- `src/core/observability/evaluation/outcomes.js` — NEW: `recordOutcome(...) → EmitResult`; verdict enum `accepted|rejected|revised|unknown`; kind enum `user-correction|acceptance|verification|manual`; invalid → `{status:'dropped',reason:'invalid-verdict'}`.
- `src/cli/commands/feedback.js` — after `appendManualLine`, emit `outcome.observed` via `getRecorder` (best-effort, never blocks the command; stage off → silent skip).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | recordOutcome accepted user-correction → outcome.observed record | validates; payload verdict/kind/ref correct | recorder spy |
| 2 | edge-invalid | verdict `'maybe'` | `{status:'dropped',reason:'invalid-verdict'}` | — |
| 3 | edge-empty | missing ref (no trace/execution) | record emitted with `ref:{kind:'unresolved'}` + honest coverage flag — never fabricated | no-ref call |
| 4 | unit | `ukit feedback "wrong route"` → manual line + outcome record | both written; CLI exit 0 | tmp projectRoot, seeded recorder |
| 5 | edge-disabled | stage off during feedback | manual line still written; no outcome record; no error | off config |

## Test Files

- `tests/core/observability/outcomes.test.js` — NEW.
- `tests/cli/` — extend the existing feedback command test file (executor: locate via tests-map `src/cli/commands/feedback.js`; if none exists add cases into outcomes.test.js via runFeedback import).

## Verification Commands

```bash
npx vitest run tests/core/observability/outcomes.test.js
npx vitest run tests/cli tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suites green.
- [ ] `ukit feedback` UX unchanged (same output lines, same file).
- [ ] Ref resolution is honest — unknown links marked, never guessed.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`outcome.observed` name), TASK-005 (`getRecorder`)

## Interfaces

- Consumes: `getRecorder` (TASK-005), `SEMANTIC_REGISTRY['outcome.observed']` (TASK-001), `appendManualLine` internals (existing).
- Produces: `recordOutcome(...)` + live `outcome.observed` records — consumed by evaluator runner + scorecard pairing (TASK-014), analytics downstream.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
feedback.js is a thin CLI; the emit must not change its latency contract — build the record inline (≤10 fields) and emit; on any failure continue silently (outcome telemetry must never break the feedback UX).

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

## Progress

- 2026-09-26T15:30+07:00 · milestone: outcomes emit via recordOutcome + feedback wiring · last-green: npx vitest run tests/core/observability/outcomes.test.js (10/10), tests/cli/feedbackCommand.test.js (6/6) · files: src/core/observability/evaluation/outcomes.js, src/cli/commands/feedback.js, tests/core/observability/outcomes.test.js · drift: none

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: ExecTask013
SUMMARY: New `src/core/observability/evaluation/outcomes.js` exposes `recordOutcome({recorder,ref,verdict,kind,source,sessionId,evidenceRefs})` → EmitResult with verdict enum `accepted|rejected|revised|unknown` (invalid → `{status:'dropped',reason:'invalid-verdict'}`), kind enum `user-correction|acceptance|verification|manual` (invalid → `invalid-kind`), missing recorder → `recorder-missing`. Ref resolution is honest: `{trace_ref|execution_ref|{kind:'trace'|'execution',value}}` resolves; anything else emits `ref:{kind:'unresolved'}` and omits the typed ref fields — never fabricated. `ukit feedback` now emits one `outcome.observed` (kind `user-correction`, verdict `rejected`, source `ukit-feedback`) after `appendManualLine` succeeds, carrying `session_id` on the envelope and `session:<id>` in `evidence_refs` — never the feedback text (also denied by sanitizer). Best-effort: stage off → silent skip before recorder construction; emit/flush errors swallowed (`UKIT_DEBUG_OUTCOME=1` surfaces the error for debugging). One-shot CLI provisions the segments dir (appendRecord realpaths the parent — ENOENT on fresh projects) and flushes with a 1s deadline so the record reaches disk. `runFeedback` gained an optional `config` param (test seam; production loads via inspectRuntimeConfig, `{}` on failure).
TEST_PLAN_FOLLOWED: task §Test Cases — cases 1–5 covered (cases 4–5 via runFeedback import inside outcomes.test.js; feedbackCommand.test.js kept as-is for UX regression)
FILES_CHANGED:
  - src/core/observability/evaluation/outcomes.js: NEW — recordOutcome seam
  - src/cli/commands/feedback.js: emits outcome.observed after appendManualLine; optional config param; resolves stage, provisions segments dir, flushes ≤1s
  - tests/core/observability/outcomes.test.js: NEW — 10 tests (enum guards, ref honesty, persistence to active.jsonl, feedback wiring on/off/throwing-recorder)
TESTS_ADDED:
  - tests/core/observability/outcomes.test.js: recordOutcome (7 tests) + ukit feedback outcome emit (3 tests)
RED_OUTPUT: `npx vitest run tests/core/observability/outcomes.test.js` → failed suite, `Failed to load url ../../../src/core/observability/evaluation/outcomes.js. Does the file exist?` (module absent — expected RED)
VERIFICATION:
  command: npx vitest run tests/core/observability/outcomes.test.js
  result: 10 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/observability/outcomes.test.js (10 tests) 18ms
    Test Files  1 passed (1)
         Tests  10 passed (10)
  command: npx vitest run tests/cli tests/core/observability
  result: 811 pass / 2 fail (48 files) — both failures pre-existing in tests/core/observability/rollout.test.js, unrelated to this task: (1) nested exec 'vitest not found' (PATH/env in subprocess); (2) `npm run docs:render:check` exits 1 on CLAUDE.md/AGENTS.md render drift — reproduced by running `npm run docs:render:check` directly at base commit d89b040e; this diff touches no docs render inputs. All feedbackCommand (6/6) and observability suites pass.
  output_excerpt: |
    ✓ tests/cli/feedbackCommand.test.js (6 tests) 524ms
    ❯ tests/core/observability/rollout.test.js (8 tests | 2 failed) 1348ms
    Test Files  1 failed | 47 passed (48)
         Tests  2 failed | 811 passed (813)
ISSUES: none in scope; rollout.test.js 2 failures are environmental/pre-existing (docs render drift + nested vitest PATH), flagged for orchestrator.
HANDOFF_TO_REVIEWER: yes — per PLAN.md reviewer model equals executor (single-model host override); separation via independent subagent + fresh verification rerun. Task status set to pending_review in INDEX.md.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/outcomes.test.js
  result: 10 pass / 0 fail
  command: npx vitest run tests/cli tests/core/observability
  result: 838 pass / 1 fail — sole failure in tests/core/observability/rollout.test.js (docs:render:check subprocess), a file untouched by this diff and environmental per executor's base-commit repro; not a TASK-013 regression
TEST_PLAN_COVERAGE: all-followed — cases 1-5 present with real assertions (enum guards, ref honesty, persistence, feedback wiring on/off, throwing recorder)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/cli/commands/feedback.js:76 — evidenceRefs duplicates session_id envelope value (`session:<id>`); harmless redundancy, no action needed
NEXT_STATUS_FOR_INDEX: approved
NOTES: Single-model host — executor==reviewer model per standing human-approved override (PLAN.md §Model-Tier Guard). Ref resolution is honest (unresolved never fabricates trace_ref/execution_ref); emit is post-UX and best-effort; ingest.js:35 confirms no double-count of the manual file.
