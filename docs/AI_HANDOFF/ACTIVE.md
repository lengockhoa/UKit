# ACTIVE

Cycle: C13   Date: 2026-09-12   Base: main (dfc8fef, release 2.3.17)
Goal: Fix-only bug sweep on the least-soaked C12 code — two serious wrong-result bugs: the shipped task-budget validator false-fires `missing-field` on every template-conformant task file (real heading `## Test Cases (REQUIRED — TDD)` vs exact-match lookup) and miscounts indented Target Files bullets; the milestone guard reads only the first `## Progress` section and false-fires `stale-milestone` on the real append pattern. No enhancements.
Tasks: 3 total
Status: done — C13 shipped (3/3 tasks; 017 approved_minor, 018 + 019 approved; 1 fix round — which
root-caused the gitignore writer re-adding the C12 trap, fixed + re-certified; release 2.3.18)

Origin: user directive (verbatim): "tiếp tục debug và fix bug — CHỈ fix bug rõ ràng, nghiêm trọng
(crash, hang, data-loss, sai kết quả). Không sáng tạo, không thay đổi hay nâng cấp gì khác."
Audit evidence in PLAN §3; observed-but-NOT-fixed advisory-grade items in PLAN §2/§3.

Waves (inferred from Dependencies): 1 = TASK-017 + TASK-018 (both `none`; file-disjoint — ownership
table in INDEX.md Cycle 13; `handoff.maxParallelAgents=2` → exact width) · 2 = TASK-019 (release
record 2.3.18, depends on both fixes).

<!-- Snapshot only. Rules in RULES.md. Tasks in tasks/. Plan in PLAN.md. Wave structure is inferred from each task's Dependencies field, not stored here. -->
