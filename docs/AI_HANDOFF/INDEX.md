# Handoff Task Index

Cycle: C97 — core hook reliability; module 1 reviewed, module 2 executing, modules 3–6 queued

| ID | Title | Status | Dependencies | Owner |
|---|---|---|---|---|
| TASK-C97-001 | Scope stale-spec paths without crashing chain | done | none | c97-code-review-001 |
| TASK-C97-002 | Surface chain failure provenance | done | none | c97-code-review-002 |
| TASK-C97-003 | Render-vars current-checkout scope wave repair | done | none | c97-code-review-002 |
| TASK-C97-004 | Exact latest intent and explicit implementation reacquisition | done | none | c97-code-review-002 |
| TASK-C97-005 | Conservative incomplete newest transcript intent | done | TASK-C97-004 | c97-executor-005 |
| TASK-C97-006 | Planning cursor ownership in Stop and resume | done | TASK-C97-004 | c97-executor-006 |
| TASK-C97-007 | Shell create-scope verdict correctness; final review critical after two fixes | cancelled_superseded | TASK-C97-004 | c97-executor-007 |
| TASK-C97-008 | Equivalent protection for backslash path spellings | done | none | c97-code-review-001 |
| TASK-C97-011 | Counted patch-hunk target classification | cancelled_superseded | TASK-C97-007 | c97-executor-007 |
| TASK-C97-009 | Complete scoped worktree landing | done | none | c97-executor-009 |
| TASK-C97-010 | Receipt-gated recoverable task cleanup | done | TASK-C97-009 | c97-code-review-006 |
| TASK-C97-012 | Idempotent unread image pending | done | none | c97-executor-012 |
| TASK-C97-013 | Concurrent decision header race; final review CHANGES-REQUESTED (stale-claim recovery TOCTOU), repairs exhausted | cancelled_superseded | TASK-C97-012 | c97-code-review-004 |
| TASK-C97-014 | Isolate child raw-output compact pressure | done | none | c97-code-review-007 |
| TASK-C97-018 | Bound docContracts live-repo walk (worktree prune + symlink cycle) | done | none | c97-code-review-007 |
| TASK-C97-016 | Installed runtime and all-engine integration evidence | done | TASK-C97-004–014 | - |
| TASK-C97-017 | Version, docs sync and mandatory ship chain | done | TASK-C97-016 | - |
| MODULE-C97-04 | Complete base-relative copy-back and safe cleanup | cancelled_superseded | none | - |
| MODULE-C97-05 | Context/vision/router measured noise audit | cancelled_superseded | none | - |
| MODULE-C97-06 | Consolidated engines/install integration and mandatory shipping | cancelled_superseded | none | - |
| SO-008 | Adaptive budgets/model routing; C89 evidence floor unmet | cancelled_superseded | none | - |
| SO-009 | Prompt-cache/fork experiments; same evidence gate | cancelled_superseded | none | - |
| GO-MEASURE | Live roadmap criteria; measurement prerequisites absent | cancelled_superseded | none | - |
| PLANNER-PARITY | omp/Claude planner markdown §7 parity gap | cancelled_superseded | none | - |

## Queue disposition (C97 close-out, 2026-10-08)
Shipped 3.4.23. 007 (shell scope) and 013 (decision-log lock) failed final review after both repair rounds; reverted to base, tests parked in blocked-tests/, 011 depends on 007: all carried as future work, NOT shipped. Module/legacy placeholder rows cancelled_superseded (never executable tasks); evidence-gated rows stay deferred.

## Previous note
Module rows are planning placeholders, NOT executable tasks. Expand next module into grounded SPEC/PLAN/tasks after reviewed module 1; no overall completion claim while actionable modules remain. Legacy evidence-gated rows stay deferred explicitly; final close-out must mechanically resolve queue state per RULES, never relax ExitPredicate. Windows protect-files candidate is carried by module 3. C91–C96 archived done references remain in HISTORY/archive; no old task was overwritten.

Updated: 2026-10-07
