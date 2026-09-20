# OBSERVABILITY — nhóm lỗi telemetry/đo lường

Nguồn: `perf-findings.json` — 5 deferred findings đều thuộc nhóm này.

---

## O1. 4 hooks không có telemetry row nào — MỞ

`reinject-context.sh` (PreCompact), `auto-prune-bash.sh` (SessionStart),
`reset-compact-pressure.sh` (SessionStart), `session-episode.sh` (SessionEnd).
Cost hoàn toàn chưa đo — không chứng minh được chậm hay nhanh. Cần wire
`hook-telemetry.sh` vào (pattern có sẵn ở các hook khác) hoặc giải thích
tại sao không emit.

## O2. Telemetry là live dataset — snapshot drift — MỞ

Hooks ghi liên tục: 30,065 rows (first agg ~13:40) → 34,629/55 files
(audit ~15:42) → 37,994/61 files (finalization ~16:40) cùng ngày.
Mọi con số là snapshot tại 1 thời điểm; phân tích mới phải ghi
`generatedAt` + row count. Chưa có tool diff 2 snapshots.

## O3. Wall-time không tách stage-time vs run-time — MỞ

Telemetry đo wall-time của hook process. project-important.sh p95=1539ms
là artifact: producers giữ stdin mở, không phải hook chậm (0/69 rows ≥1s
là real). Muốn phân tích tail chính xác cần field tách stdin-stage vs
execution.

## O4. Chain-runner rows đổi shape — MỞ

Consolidated chain ghi 1 row `hook-chain-runner` với per-script breakdown
trong `scripts[]`; outcome = firstFailure (script 1 timeout + script 3
exit-code → chỉ timeout được ghi). Consumer cũ đọc per-hook rows có thể
miss — cần audit ai đọc telemetry ngoài `scripts/perf/audit-perf.mjs`.

## O5. Telemetry tự nó tốn I/O — MỞ

Mỗi hook append JSONL row qua `hook-telemetry.mjs` — overhead của
observability layer chưa đo.

## O6. Không có production watch cho failure outcomes — MỞ

Nên alert nếu telemetry xuất hiện `budget-exhausted`/`timeout` trên chain
có fail-closed gate (dấu hiệu budget thực tế không đủ). Chưa có consumer
nào làm việc này.
