# Bugfix SOP (Index-First)

## Objective
Giảm thời gian fix bug bằng cách ưu tiên bằng chứng + index codebase trước khi đọc sâu docs/source.

## Required Commands
- `node .claude/ukit/index/build-index.mjs`
- `node .claude/ukit/index/query-index.mjs "<error|symbol|path>"`
- `node .claude/ukit/index/triage.mjs "<error signature>"`

## Decision Tree
1. **Có repro command rõ ràng?**
   - Không -> hoàn thiện bug intake trước.
   - Có -> đi tiếp.
2. **Chạy triage**: `node .claude/ukit/index/triage.mjs "<signature>"`
3. Nếu lane = **fast**:
   - mở tối đa 1-3 file suspect đầu tiên
   - 1 vòng 15 phút: hypothesis -> patch nhỏ -> test mục tiêu
   - fail 2 vòng liên tiếp -> chuyển deep
4. Nếu lane = **deep**:
   - thêm instrumentation/logging plan
   - trace root cause trước khi sửa

## Hard Rules
- Không sửa khi chưa có evidence (failing test, stack trace, log).
- Không refactor lớn trong bug ticket.
- Không mở rộng scope ngoài hành vi hỏng.
- Verify tối thiểu: test fail ban đầu + test liên quan.

## Fast Lane Timebox
- Reproduce: 5 phút
- Query index + chọn file: 3 phút
- Patch: 10 phút
- Verify: 5 phút

## Escalation Triggers
Chuyển sang deep ngay nếu có một trong các dấu hiệu:
- flaky/intermittent/race/timeout
- nhiều module liên quan I/O
- không có suspect rõ sau 2 vòng
