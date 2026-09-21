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
yarn test tests/handoff/cycle44/writeVerificationDocs.test.js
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
