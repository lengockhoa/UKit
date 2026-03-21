---
description: "UKit Orchestrator — tự động route request đúng workflow. Dùng khi: build / implement / thêm tính năng / làm tính năng / tạo mới | fix / sửa / debug / lỗi / error / bug / crash / không chạy | review / kiểm tra code / đánh giá / xem lại / soát | test / kiểm thử / viết test | brainstorm / ý tưởng / thiết kế / plan / hướng đi"
---

## ⚡ SPEED RULE — Đọc Trước / Read First

**Trivial = LÀM NGAY / ACT IMMEDIATELY.** Zero overhead.

Trivial là / Trivial means: sửa text/label/màu, typo, đổi tên biến, swap import, adjust spacing, toggle boolean, cập nhật string, simple refactor, thêm console.log, comment/uncomment.

**Nếu trivial → edit file luôn. Không đọc doc. Không agent. Không plan. Không MCP. < 30 giây.**

---

## Routing theo Complexity

| Complexity   | Dấu hiệu / Signal                              | Action                                                  |
| ------------ | ---------------------------------------------- | ------------------------------------------------------- |
| **Simple**   | 1 file, scope rõ, < 30 dòng                    | Làm trực tiếp hoặc 1 specialist                         |
| **Standard** | 2-3 file, hướng xử lý rõ                       | Orchestrator → specialist(s) → reviewer                 |
| **Complex**  | Chưa rõ / unknowns, 4+ file, cross-domain      | Orchestrator → research → plan → specialist(s) → review |

### Simple — Làm Trực Tiếp

- Đọc file liên quan
- Thực hiện thay đổi
- Verify (chạy test nếu có)
- Xong. Không cần orchestrator.

### Standard / Complex — Dùng Orchestrator

Route sang `.claude/agents/orchestrator.md`, orchestrator sẽ:

1. **Thu thập context** từ `docs/MEMORY.md` + `docs/PROJECT.md`
2. **Phân rã** thành sub-tasks với brief đầy đủ, tự chứa
3. **Route** mỗi sub-task sang đúng specialist kèm đủ context
4. **Thu thập & verify** output của từng specialist
5. **Report** tổng kết có cấu trúc

---

## Routing Signal — Tiếng Anh & Tiếng Việt

| Signal (EN)                                | Signal (VI)                                              | Specialist            | Shortcut           |
| ------------------------------------------ | -------------------------------------------------------- | --------------------- | ------------------ |
| bug, error, fix, crash, broken, failing    | lỗi, bug, sửa, crash, hỏng, không chạy, sai kết quả    | `bug-debugger`        | `/ukit fix`        |
| feature, implement, add, create, build     | tính năng, thêm, tạo, làm, implement, xây dựng          | `feature-implementer` | `/ukit build`      |
| review, check, quality, audit              | review, kiểm tra, đánh giá, xem lại, soát code          | `quality-reviewer`    | `/ukit review`     |
| test, unit test, coverage, spec            | test, kiểm thử, viết test, độ phủ                       | `feature-implementer` | `/ukit test`       |
| SQL, database, migration, schema           | database, truy vấn, migration, schema, bảng dữ liệu     | `postgres-specialist` | —                  |
| docs, README, documentation                | tài liệu, ghi chú, document, README                     | `documenter`          | —                  |
| unknown library, which package             | thư viện nào, dùng package gì, so sánh lib               | `library-researcher`  | —                  |
| brainstorm, idea, design, plan, approach   | ý tưởng, brainstorm, thiết kế, plan, hướng tiếp cận     | brainstorm            | `/ukit brainstorm` |

---

## Multi-Domain Tasks (phần "smart")

Khi task vượt nhiều domain (ví dụ: "thêm user profile với database và frontend"):

1. Orchestrator phân rã theo domain
2. Mỗi specialist nhận **brief tự chứa** gồm:
   - Đúng cái cần build
   - File hiện có cần tham khảo để lấy pattern
   - Constraints từ MEMORY.md
   - Tiêu chí chấp nhận cụ thể
3. Specialist report lại theo chuẩn format
4. Orchestrator verify tất cả ăn khớp

Tránh vấn đề "mỗi agent tự nghĩ ra workflow riêng".

---

**QUAN TRỌNG: Task đơn giản = làm trực tiếp hoặc 1 specialist. Không planning, không review pass.**

User request: $ARGUMENTS
