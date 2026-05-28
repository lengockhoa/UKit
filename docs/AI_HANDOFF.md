# AI Handoff — @ngockhoale/ukit

Dùng file này để bàn giao giữa nhiều AI trong cùng một project.

Mục tiêu:
- 1 AI lập plan tổng thể
- 1 AI phân tích plan đó, chỉ ra rủi ro/lỗ hổng, rồi tách thành task cụ thể
- 1 AI khác implement từng task đã được chốt

Nguyên tắc:
- Source code là sự thật, không phải file handoff.
- Mọi AI nhận handoff phải verify lại trên source trước khi code.
- Không ghi suy đoán mơ hồ. Nếu chưa chắc, ghi rõ `NEEDS_VERIFICATION`.
- Một task chỉ nên có một owner AI tại một thời điểm.
- Khi task đổi owner, cập nhật lại phần handoff tương ứng thay vì chồng thêm ghi chú trùng lặp.

---

## 1. Current Cycle Snapshot

- Handoff status: `ready_for_next_cycle`
- Current phase: `cleared`
- Updated at: `2026-05-28`
- Updated by AI: Claude
- Human decision needed: `no`
- Human decision summary: Completed Safe Patch unblock for handoff authoring. Active handoff was compacted into summary + carry-forward backlog so the next cycle can start cleanly.

---

## 2. Handoff Rules

### How human should submit ideas
- Nói tự nhiên là đủ: `ukit:handoff` hoặc `gom các ý tưởng này thành task` hoặc `đưa vào handoff`.
- Các câu như “tôi muốn thêm vài tính năng”, “giúp tôi cải tiến”, “tối ưu lại”, “làm thêm flow này” cũng nên mặc định đi qua handoff nếu scope chưa thật nhỏ/rõ.
- Sau đó gửi một hoặc nhiều tin nhắn ý tưởng liên tiếp.
- AI phải tự capture, gom nhóm, đưa ra plan, phản biện plan, rồi tự biến plan thành các công việc cụ thể cho AI kế tiếp hiểu và thực hiện.
- Human không cần tự chia task; AI phải chia đủ rõ để fast AI có thể làm an toàn.

### Direct-task bypass rule
- Nếu human request đã là một task công việc cụ thể, rõ file/đầu ra/logic hoặc đủ nhỏ để làm ngay, không cần đi qua handoff.
- AI phải thực hiện luôn theo workflow bình thường: inspect tối thiểu → edit/test/verify → báo kết quả.
- Không dùng handoff để trì hoãn những việc đã rõ như fix typo, sửa một test cụ thể, thêm một field rõ ràng, chạy verify, hoặc update một file được chỉ định.
- Chỉ dùng handoff khi request là ý tưởng rộng, nhiều tính năng, cải tiến mơ hồ, brainstorming, nhiều plan/task, hoặc cần chia việc cho AI kế tiếp.

### Default feature/improvement flow
1. If the request is already a concrete task, bypass handoff and execute directly.
2. If the request is broad/ambiguous/multi-step, capture request/ideas into handoff.
3. Write a concrete plan first.
4. Split the plan into ordered tasks.
5. Add target files, acceptance criteria, verification, dependencies, and stop conditions.
6. Mark tasks as `ready`, `blocked`, `needs_breakdown`, or `needs_human`.
7. Only then should an AI pick one `ready` task to implement.

### Lifecycle
- Capture ideas → plan → split plan to tasks → resolve tasks → update handoff → clear/archive active cycle.
- Clear handoff không phải wipe file: phải resolve/triage task còn thiếu, giữ summary, carry forward backlog ngắn, rồi reset active cycle.

---

## 3. Completed Cycle Summary

### Cycle: Handoff standardization + Safe Patch unblock

Completed:
- Designed handoff as team-like workflow: capture ideas → plan → split plan to tasks → resolve tasks → update handoff → clear/archive.
- Clarified that human can submit ideas naturally; AI should split them into concrete safe tasks automatically.
- Investigated and fixed Safe Patch blocking large `docs/AI_HANDOFF.md` authoring edits.
- Added regression coverage so handoff authoring is advisory/non-blocking while runtime shared-risk broad rewrites still block.
- Implemented explicit handoff route detection in `src/index/taskRouting.js`.
- `ukit:handoff` / brainstorm-to-task prompts now get `intentMode: handoff` and route summary `handoffFile: docs/AI_HANDOFF.md`.
- Handoff prompts no longer route to generic `update-status` when they should work with the handoff file.

Verification passed:
- `yarn test tests/hooks/safePatchProtocol.test.js -t "large AI handoff|broad rewrites"` — passed, 2 tests.
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed, 12 tests.
- `yarn test tests/index/taskRouting.test.js -t "explicit handoff"` — passed.
- `yarn test tests/index/taskRouting.test.js` — passed, 48 tests.

### Previous cycle content cleared — see summary above and backlog below.

---

## 4. Carry-Forward Backlog

### TASK-032 — Clear-handoff workflow as explicit UKit feature
- Priority: `P0-now` | Status: `ready`
### TASK-035 — Bump version surfaces + release verify for 1.5.2
- Priority: `P1-next` | Status: `ready`

---

## 5. Decisions Made By Human

- Handoff = team workflow even with one AI. Brainstorming auto-captured into handoff and converted to tasks.
- `clear handoff` resolves/triages remaining work first, then compacts active content.
- After handoff cycle completes, update only directly affected docs (WORKLOG, CHANGELOG, CODE_MAP, PROJECT if changed).
- Main patch goal: standardize handoff workflow and ship patch `1.5.2`.

---

## 6. Do Not Lose This Context

- `docs/AI_HANDOFF.md` is the single active handoff file; COMPACT IT MANUALLY after each cycle. UKit compact only compacts session context (~100k token), not individual files.
- Keep this file SHORT. If it exceeds ~80 lines, clear/compact it immediately to preserve AI output quality.
- Safe Patch has been adjusted so normal handoff authoring should not block.
- Before claiming handoff work done, verify source/template/local hook mirrors when relevant.
- **Handoff folder rule**: this file is the active coordination surface. If it exceeds ~80 lines, clear/compact it. If a historical cycle is worth keeping, archive it to `docs/handoff/cycle-NNN.md` instead of bloating this file.
