# Queued handoff — UKit Data Foundation & Flight Recorder

- Status: `queued` — bộ hồ sơ kiến trúc và task blueprint; **không phải** cycle active, không có task `ready` để executor chạy.
- Created: 2026-09-24; baseline khảo sát: UKit `3.0.3` + C53 đang chạy; rebase theo source/npm sau C53.
- Files: `SPEC.md` (15 sections), `PLAN.md` (§1–§6 + backlog), `INDEX.md` (planning IDs), `tasks/DF-*.md` (task blueprints). Proposal advisor do user cung cấp là input, không phải kết quả benchmark.
- Goal: biến log/feedback rời rạc thành bằng chứng local-first, an toàn để hỗ trợ và tối ưu chất lượng đầu ra, latency-to-success, tokens-to-success hàng ngày.

## Activation boundary

Không sửa `docs/AI_HANDOFF/{ACTIVE,RUN,INDEX,SPEC,PLAN}.md` hoặc `tasks/TASK-*.md` khi C53 còn sống. C53 là source audit/release, gồm TASK-005 codeintel/output, TASK-006 memory, TASK-008 decision, TASK-009 diagnostics, TASK-011/012 hooks/templates; sau `RUN.md Phase: done` và archive, kiểm tra diff của C53. Handoff memory đang queued: dùng W0/G0 của nó làm nguồn baseline chung, không tạo DB/identity/retrieval policy thứ hai. `docs/pstack/STATUS.md` ghi M01–M07 đã implemented nhưng nhiều stage vẫn off/shadow; không tự nâng stage.

Khi được kích hoạt: planner chạy Phase 0 sweep theo `RULES.md`, đối chiếu SHA/version, `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md`, `docs/pstack/V3_RESHAPE.md`, source/tests và trạng thái các roadmap khác; quyết định một cycle có scope an toàn (ưu tiên DF-00→DF-04), đưa SPEC/PLAN sang canonical, chia blueprint thành `TASK-xxx` theo file-owner/wave mới. Chỉ đánh `ready` khi exact target files, chữ ký interface thật, test map, ≥1 happy + ≥2 edge độc lập, lệnh verification và gate đáp ứng `RULES.md`. Các tên `DF-*` ở đây **chưa** phải task state machine; các API trong spec là *đề xuất*, phải recheck trước khi code. Không kích hoạt tự động bằng cách thay state C53.

## Delivery rule

Chạy test RED→GREEN theo task; `yarn test` tại mỗi wave/cycle boundary; kiểm tra package artifact và source/installed parity. Bật từ off→shadow→canary→default từng seam, có rollback; không lấy dữ liệu người dùng thật làm fixture. Nếu triển khai một release: `npm publish --dry-run` rồi publish thật, xác nhận npm/git/package cùng latest trong chính cycle theo policy repo. Planning-only hiện tại không bump version/không publish.

## Discussion

### 2026-09-24 · planner · Claude
→ @future-planner: ưu tiên đo được *outcome* cùng chi phí, không dùng proxy `writeOk` như correctness; host có thể không cung cấp token/model/tool đầy đủ, đánh `unknown`, không suy ra 0. Support folder phải qua privacy gate hai lần, không cam kết tuyệt đối “safe” nếu redactor chưa chứng minh; chưa tạo tự động vào Documents ở giai đoạn viết plan. Đọc `PLAN.md` phần phụ thuộc và gate trước khi chia wave.

## Consumed

2026-09-24: This blueprint was activated and fully executed as cycle C54 (DF-00..13, 15/15 tasks done, archived to archive/cycle-54/, npm 3.0.8 published). Queue item closed.
