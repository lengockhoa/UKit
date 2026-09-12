# ACTIVE

Cycle: C14   Date: 2026-09-12   Base: main
Goal: Fix the exact silent-stop defect in the Claude Code completion gate — the `stop_hook_active` valve (`execution-ledger.mjs:948-957`) releases an unfinished recovery stop with no `decision` so the session idles until the user types "tiếp"; the gate must block again with the reason (bounded by the continuation cap and the verification-loop blocker) and record release 2.3.19.
Tasks: 2 total
Status: done — C14 shipped (2/2 tasks approved round 1, 0 fix rounds; release 2.3.19)

Origin: user bug report (EPortal/BE_EPORTAL Claude Code session, unic-sonnet) — "Hook mà stop thì
phải lên hỏi hoặc báo user là vấn đề gì đó, nếu hook thiếu evidence thì phải nhờ AI làm evidence
luôn và chạy tiếp mới đúng. Không được đứng im kiểu này." + "phải tìm cho ra bug. CHÍNH XÁC bug,
chứ không phải là đoán bậy bạ và đề xuất chỉnh lung tung." Defect proof + refuted candidates in
PLAN §2/§3; permission-prompt screenshots explicitly OUT of scope.

Waves (inferred from Dependencies): 1 = TASK-020 (`none`) · 2 = TASK-021 (release record 2.3.19,
depends on TASK-020).

<!-- Snapshot only. Rules in RULES.md. Tasks in tasks/. Plan in PLAN.md. Wave structure is inferred from each task's Dependencies field, not stored here. -->
