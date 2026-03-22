# Session Start
- Project: {{ project.name }} | Stack: {{ project.stack }} | PM: {{ runtime.packageManager }}
- Trivial (typo, màu, label, rename) → làm ngay, không overhead.
- Simple → đọc `docs/MEMORY.md` (constraints + known bugs) là đủ.
- Non-trivial → đọc `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`; WORKLOG chỉ đọc phần gần đây khi cần.
- Routing by natural language: lỗi/bug/crash → fix flow | tính năng/thêm/tạo → build flow | review/kiểm tra → review flow | test/kiểm thử → test flow | ý tưởng/thiết kế → brainstorm flow.
- Nếu mơ hồ hoặc risk cao (security/migration/auth/data-loss/uninstall-core), escalate đọc sâu hơn hoặc hỏi 1 câu clarify ngắn.
- Docs là navigation aid, source code là ground truth. Nếu mâu thuẫn → source thắng, update docs trước khi tiếp tục.
