Command: handoff-fullstack
Goal: C18 closeout (010/011/012) + C19 full run (TASK-013..032 — "triển khai implement toàn bộ") + archive plan/proposal đã finish cuối run
Base: main
Phase: R4.5 re-review (C18) — C19 ready to start waves
Cursor: fix round 1 TASK-010 đã commit (deadlines 8000, per-block coverage, 3 arm skill-router.sh; live đã mirror; coverage 2/2 + probe 18/18). Sự cố copy-back clobber docs đã restore từ HEAD + commit "handoff: fix round 1".
Next: re-review 010 + review 012 đang chạy → xong hết thì R5 push C18 → C19 waves: 013 → {014,020} → {015,017,021} → {016,028} → {022,030} → … Copy-back từ nay dùng diff theo base worktree, không dùng diff main
