# TASK-003 — Handoff procedure: read-back verification for state-file writes

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008; §4 user journeys; §12 acceptance
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add a state-file write-verification rule to the handoff procedure docs so a
lost write (transient EAGAIN on the Write tool's own `open()` — harness-level,
unpatchable here) can never ship stale bytes silently: every Write/Edit to a
docs/AI_HANDOFF state file must be read back and marker-verified, retried
once on mismatch, and loudly stop the pipeline on persistent failure.

## Target Files

- `templates/.claude/commands/ukit/handoff-fullstack.md` — add the
  verification rule where state files are written: P3 step 6-7 (INDEX.md /
  ACTIVE.md writes ~:240-244), I4 INDEX update (~:464-468), Phase F finalize
  INDEX/ACTIVE reset (~:641-650), and the RUN.md cursor writes. Best form:
  one named rule block (e.g. "State-file write verification") defined once
  near the top conventions and referenced at each write step — do not inline
  the same paragraph five times.
- `templates/.claude/commands/ukit/handoff-clear.md` — same rule applied to
  the archive/reset writes (INDEX.md header reset, ACTIVE.md template
  restore).

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp, e.g. 2026-09-12T10:30+07:00> · milestone: <name> · last-green: <what passed, e.g. tests/core/x.test.js 6/6> · files: <comma-separated paths> · drift: none|<one line why>
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | verification rule present in handoff-fullstack.md | grep finds the rule block + ≥2 reference sites (P3 write step, Phase F) | file content |
| 2 | unit (happy) | verification rule present in handoff-clear.md | grep finds the rule applied to INDEX/ACTIVE reset | file content |
| 3 | edge (content) | rule specifies all three behaviors | text contains read-back + one retry + stop-on-persistent-failure semantics | rule block text |
| 4 | edge (coverage) | rule names the state files | INDEX.md, ACTIVE.md, RUN.md, SPEC.md, PLAN.md, tasks/TASK-*.md all covered (explicitly or by glob) | rule block text |

## Test Files

- `tests/handoff/cycle44/writeVerificationDocs.test.js` — new file asserting
  cases 1–4 against the two command files (read file text, assert patterns;
  follow tests/handoff/cycle42/*.test.js conventions).

## Verification Commands

```bash
node --test tests/handoff/cycle44/writeVerificationDocs.test.js
grep -n "read-back\|read back\|verify" templates/.claude/commands/ukit/handoff-fullstack.md templates/.claude/commands/ukit/handoff-clear.md
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan (`yarn test` green).
- [ ] Rule defined once, referenced at each state-file write step — no
      copy-pasted paragraphs.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `(none)` — procedure-doc change only; no code interface.

---

## Discussion

### 2026-09-22 · planner · devin/swe-2

This is the only writable surface for the harness-level half of bug 1/3:
the omp Write tool's own `open()` can EAGAIN (live-reproduced twice during
this planning session — SPEC.md and PLAN.md each failed once, succeeded on
retry) and UKit cannot patch the harness binary. The procedure rule turns a
silent lost write into a verified one. Executor: keep the rule terse —
"after writing a state file, read it back and confirm the marker you just
wrote (Updated:/Cycle:/Status:); on mismatch or read failure retry the
write once; on second failure STOP and report — never continue on
unverified state." Reference it by name at each write site.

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

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: feature-implementer (Exec003-2)
RED_OUTPUT: |
  4/4 fail pre-fix — writeVerificationDocs.test.js cases 1-4:
  "rule block missing" — handoff-fullstack.md and handoff-clear.md contained
  no read-back verification rule before the change (node --test, exit 1).
Verification Output: |
  node --test tests/handoff/cycle44/writeVerificationDocs.test.js → 4 pass / 0 fail, exit 0
  grep -n "read-back\|read back\|verify" templates/.claude/commands/ukit/handoff-{fullstack,clear}.md → rule block + 6 reference sites
  (yarn test N/A — vitest excludes tests/handoff/**, cycle-42 precedent; correct runner is node --test)
Status: PASS
Note: Edit tool itself hit EAGAIN on first write — live repro of the documented bug; retry succeeded, read-back verified. Milestone commit 742fdc22 on handoff/task-003. This report was lost to the same EAGAIN/stale-write bug and re-appended by the orchestrator from the executor's returned summary.

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (per orchestrator; same-model override human-approved — but see finding 1: report absent from task file)
VERIFICATION_RERUN:
  command: yarn test tests/handoff/cycle44/writeVerificationDocs.test.js → FAIL (exit 1, "No test files found" — vitest excludes tests/handoff/**)
  command: node --test tests/handoff/cycle44/writeVerificationDocs.test.js → 4 pass / 0 fail
  command: grep -n "read-back\|read back\|verify" templates/.claude/commands/ukit/handoff-{fullstack,clear}.md → rule block + 6 reference sites found
TEST_PLAN_COVERAGE: all-followed — 4/4 cases implemented with real assertions (node:test, repo convention for tests/handoff/**)
FINDINGS:
  critical:
    - (none — implementation is correct; tests genuinely pass under the correct runner)
  important:
    - file: docs/AI_HANDOFF/tasks/TASK-003.md — no `## Executor Report` appended; file unchanged since plan commit 3d060aae (status still `ready`, INDEX says `pending_review`). The executor's task-file write was lost — the exact EAGAIN/stale-write bug this cycle fixes. Re-append the report with EXECUTOR_TOOL/EXECUTOR_MODEL/EXECUTOR_SUBAGENT/RED_OUTPUT per FR-013.
    - file: docs/AI_HANDOFF/tasks/TASK-003.md §Verification Commands — `yarn test tests/handoff/cycle44/writeVerificationDocs.test.js` exits 1 ("No test files found"): vitest.config.js:20 excludes `**/tests/handoff/**`. Correct command is `node --test tests/handoff/cycle44/writeVerificationDocs.test.js` (passes 4/4). Fix the task file so the gate command actually runs the tests.
  minor:
    - file: templates/.claude/commands/ukit/handoff-clear.md:45-48,62-66 — rule semantics restated twice (archive write + reset step) instead of one local block + one reference; acceptable for a standalone command file but slightly heavier than the "define once, reference" pattern used in handoff-fullstack.md.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Implementation diff is clean — rule defined once at handoff-fullstack.md:78-93, referenced at 6 write sites (P2 INDEX/ACTIVE, I3 cursor, I4 INDEX, Phase F reset + final cursor), handoff-clear.md applies it to archive+reset, .claude mirror synced. Only the task-file bookkeeping (missing report, wrong verification command) needs fixing — no code/doc changes required.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (configured: unic-smart — host cannot bind; same-model override human-approved in round 1)
EXECUTOR_MODEL: devin/swe-2 (per restored Executor Report)
VERIFICATION_RERUN:
  command: node --test tests/handoff/cycle44/writeVerificationDocs.test.js → 4 pass / 0 fail, exit 0
  command: grep -n "read-back\|read back\|verify" templates/.claude/commands/ukit/handoff-{fullstack,clear}.md → rule block at handoff-fullstack.md:78-93 + 6 reference sites; handoff-clear.md:45-48,62-66
  RED reproduced independently: test file run against a 3d060aae worktree → 4/4 fail ("rule block missing"), exit 1
TEST_PLAN_COVERAGE: all-followed — 4/4 cases implemented with real node:test assertions
FINDINGS:
  critical:
    - (none)
  important:
    - (none — both round-1 findings fixed: Executor Report restored with all 4 FR-013 fields; §Verification Commands now uses node --test, which passes)
  minor:
    - file: templates/.claude/commands/ukit/handoff-clear.md:45-48,62-66 — rule semantics restated twice (carried from round 1; acceptable for a standalone command file).
    - file: docs/AI_HANDOFF/tasks/TASK-003.md Executor Report — RED_OUTPUT is an orchestrator-reconstructed summary (original lost to EAGAIN), not raw output; mitigated by the independent RED reproduction above.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Bookkeeping fix verified — no code/doc changes since round 1 beyond the task file itself; implementation diff remains clean and .claude ↔ templates mirrors are in sync.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human (interactive ask, 2026-09-21 — carried from C43;
same gateway condition persists; see PLAN.md §Model-Tier Guard Override)
SCOPE: cycle C44 — EXECUTOR_MODEL and REVIEWER_MODEL tier checks for this task.
REASON: this omp gateway resolves every modelRoles tier (smol/default/slow)
to devin/swe-2; no opus/unic-smart model is reachable. The human approved
proceeding on the available tier in C43; the condition is unchanged.
