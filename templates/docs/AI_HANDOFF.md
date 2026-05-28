# AI Handoff — {{project.name}}

Dùng file này làm active handoff duy nhất cho project.
Source code và test vẫn là sự thật cuối cùng.

---

## 1. Current Cycle Snapshot

- Handoff status: `draft | ready_for_planning | ready_for_breakdown | ready_for_implementation | blocked | ready_for_next_cycle | done`
- Current phase: `planning | breakdown | implementation | verification | wrap_up | cleared`
- Updated at:
- Updated by AI:
- Human decision needed: `yes | no`
- Human decision summary:

---

## 2. Handoff Rules

### How human should submit ideas
- Có thể nói tự nhiên: `ukit:handoff`, `đưa vào handoff`, `gom các ý tưởng này thành task`, `chia việc cho AI làm tiếp`.
- Nếu request đã là task cụ thể, rõ file/logic/đầu ra hoặc đủ nhỏ để làm ngay, bypass handoff và thực hiện trực tiếp.
- Nếu request là ý tưởng rộng, nhiều tính năng, cải tiến mơ hồ, brainstorming, nhiều plan/task, hoặc cần chia cho AI kế tiếp, dùng handoff.

### Default handoff flow
1. Capture ideas/request.
2. Write a concrete plan.
3. Split the plan into ordered tasks.
4. Add target files, verification, dependencies, acceptance criteria, and stop conditions.
5. Resolve `ready` tasks in order.
6. Update this file with results.
7. Clear active handoff by keeping summary + carry-forward backlog only.

### Fast-AI task gate
Một task chỉ được là `ready` khi có:
- target file/folder rõ;
- action cụ thể;
- dependency/blocker rõ;
- verification rõ;
- acceptance criteria rõ;
- stop condition rõ;
- không cần đoán product decision.

Nếu thiếu, để `needs_breakdown`, `blocked`, hoặc `needs_human`.

### Clear rule
- `clear handoff` không bao giờ là wipe mù.
- Trước khi clear, AI phải resolve hoặc triage task còn lại.
- Completed work thành summary ngắn.
- Unfinished work thành carry-forward backlog ngắn.
- Sau clear, file phải ngắn, sẵn sàng cho cycle tiếp theo.

### Docs sync rule
- Handoff không thay thế docs.
- Sau khi xong cycle, update các file docs trực tiếp bị ảnh hưởng như `docs/WORKLOG.md`, `docs/PROJECT.md`, `docs/CODE_MAP.md`, `CHANGELOG.md` nếu có liên quan.
- Không cần update toàn bộ `docs/` nếu không bị ảnh hưởng.

---

## 3. Completed Cycle Summary

### Cycle summary
- completed:
- verification:
- important decisions:
- carry-forward needed:

---

## 4. Carry-Forward Backlog

### TASK-001
- Title:
- Priority: `P0-now | P1-next | P2-later | blocked | needs_human`
- Size: `S | M | L`
- AI capability: `fast_ai_ok | needs_smart_ai | needs_human`
- Goal:
- Target files:
- Dependencies:
- Must do:
- Must not do:
- Acceptance criteria:
- Verification:
- Stop condition:
- Status: `ready | blocked | in_progress | done | needs_breakdown | needs_human`
- Owner AI:

### TASK-002
- Title:
- Priority: `P0-now | P1-next | P2-later | blocked | needs_human`
- Size: `S | M | L`
- AI capability: `fast_ai_ok | needs_smart_ai | needs_human`
- Goal:
- Target files:
- Dependencies:
- Must do:
- Must not do:
- Acceptance criteria:
- Verification:
- Stop condition:
- Status: `ready | blocked | in_progress | done | needs_breakdown | needs_human`
- Owner AI:

---

## 5. Decisions Made By Human

- 
- 

---

## 6. Do Not Lose This Context

- 
- 
- 
