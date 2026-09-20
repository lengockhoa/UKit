# Topic: Hook proliferation — lanes mới thêm hooks vào hot path

Category: governance — mỗi cycle thêm hook = mỗi tool call chậm thêm
Status: MỞ — audit-complete (F9), chưa có policy.

## Bối cảnh

C29–C32 thêm lanes: record-execution (×3/Edit), feedback/learning, retriever,
session-episode. Mỗi cái riêng lẻ rẻ (~25–90ms) nhưng cộng lại = +N spawns
mỗi tool call. Sau consolidation cost giảm còn ~15–30ms/hook in-proc, nhưng
vẫn tuyến tính theo số hook.

## Vấn đề còn mở

1. **Không có budget cho số hook per event** — ai thêm hook vào PreToolUse
   Edit|Write cũng được; không có gate nào hỏi "hook này đáng 30ms mỗi Edit
   của user không?". Đề xuất: per-event hook count cap + justification field
   trong settings.json review.
2. **Không phân biệt hot path vs cold path** — PreToolUse Edit/Bash chạy
   hàng trăm lần/session; SessionEnd chạy 1 lần. Hook mới nên default vào
   cold events; vào hot path cần evidence.
3. **Advisory hooks có thể batch** — record-execution, feedback, learning
   đều là "ghi nhận event" — về nguyên tắc gộp được thành 1 telemetry sink
   duy nhất thay vì N scripts. Chưa ai thiết kế.
4. **Telemetry cost của chính telemetry** — mỗi hook append JSONL row;
   hook-telemetry.mjs cũng tốn I/O. Chưa đo overhead của observability layer.

## Files liên quan

- `templates/.claude/settings.json` — hook registry (đếm hooks per event)
- `templates/.claude/hooks/record-execution.sh`, `session-episode.sh`
- `docs/AI_REPORT/perf-findings.json` — F9

## Evidence

Report §3 F9 + §4 root cause 2 (growth). Telemetry n=3564 rows cho
record-execution trong ~3 ngày.
