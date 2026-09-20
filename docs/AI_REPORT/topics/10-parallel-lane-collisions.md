# Topic: Parallel handoff lanes — shared-file collisions

Category: process — nhiều handoff session chạy đồng thời trên cùng repo
Status: ĐÃ GẶP — 1 copy-back collision repaired; chưa có cơ chế ngăn.

## Bối cảnh

Cycle C33 chạy 2 lanes song song (lane-A freeze audit, lane-B perf) + C34 +
C35 chồng lên nhau. Mỗi lane có plan/tasks riêng nhưng SHARE: INDEX.md,
RUN.md, `.claude/` installed mirrors, docs/WORKLOG.md, git HEAD.

## Collision đã xảy ra

1. **RUN.md bị overwrite** — lane khác ghi cursor của nó → resume notice
   inject vào session sai (C35 notice vào lane-B session).
2. **Installed mirrors drift** — lane-A edit templates, lane-B sync installed
   → parity tests fail ngẫu nhiên tùy timing.
3. **`git add -A` quét luôn uncommitted work của lane khác** — wave commit
   chứa files của lane khác (prescribed command nhưng dirty).
4. **INDEX.md shared writes** — cả 2 lanes update cùng file; may là append
   rows nên không mất data, nhưng status transitions có thể đè nhau.

## Vấn đề còn mở

1. **Không có lane ownership trên shared files** — INDEX/RUN là single-writer
   giả định. Cần: per-lane RUN file (`RUN.laneB.md`?) hoặc lock, hoặc rule
   "1 active run per repo".
2. **Worktree isolation không cover main tree** — executors chạy trong
   `.worktrees/task-xxx` nhưng INDEX/RUN/installed mirrors vẫn main tree.
3. **Test suite không hermetic giữa lanes** — lane-A consistency tests fail
   trong lane-B's suite run vì lane-A đang mid-edit → khó phân biệt "fail của
   mình" vs "fail của lane khác".

## Files liên quan

- `docs/AI_HANDOFF/RUN.md`, `INDEX.md` — shared cursor/state
- `.claude/` installed mirrors — shared runtime
- `docs/AI_HANDOFF/RULES.md` — protocol hiện tại (chưa có multi-lane rules)

## Evidence

Session 2026-09-20: C35 resume notice inject vào lane-B session;
installed settings.json drift 2 lần; commit `2537f3bf` swept lane-A files.
