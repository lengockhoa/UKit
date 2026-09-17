Command: handoff-fullstack
Goal: C19 full run (TASK-013..032) + TASK-033 + archive plan/proposal cuối run. C18 DONE: pushed a9a4092.
Base: main
Phase: R4.5 (round 2 reviews)
Cursor: Group B fix round 1 DONE (018,023,025,026,027,029 land on main). Round-2 reviews started: TASK-018 approved_minor, TASK-023 reviewing. All C19 code on main (~20 commits unpushed to origin/main=a9a4092).
REVIEW QUEUE (independent code-reviewer/bao-opus ≠ executor bao-sonnet; follow R2-R4 of .claude/commands/ukit/handoff-fullstack.md): done 018; pending 013,014,015,016,019,020,021,023,024,025,026,027,028,029,030,032,033. Already-final: 017(done),022(approved_minor),031(approved_minor),034(approved_minor),035(done).
Known gaps to fix during reconcile: TASK-030 lost its Reviewer Verdict section (clobber) — round-2 review must regenerate it. Some task-file `Status:` fields need flipping to final (approved*->done at R5).
R5: after all verdicts appended, set INDEX rows to done/blocked, commit, `git push origin main` (single push; approved in settings), archive C19 PLAN + proposals into docs/AI_HANDOFF/archive/, set this RUN.md Phase: done.
Cleanup asserts before finishing: `git worktree list` shows ONLY main; no handoff/* branches except possibly handoff/fix-task-018 (preserve for user).
