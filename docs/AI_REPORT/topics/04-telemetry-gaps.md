# Topic: Telemetry & observability gaps

Category: observability — đo được mới cải tiến được
Status: MỞ — 5 deferred findings đều thuộc nhóm này.

## Bối cảnh

Perf audit dựa trên `.ukit/storage/cache/hook-latency/*.jsonl` — mỗi hook
append 1 row (elapsedMs, outcome, failureKind). Dataset LIVE: hooks ghi liên
tục nên số rows đổi theo thời gian (30,065 → 34,629 → 37,994 trong cùng ngày).

## Vấn đề còn mở

1. **4 hooks không có telemetry row nào** — `reinject-context.sh` (PreCompact),
   `auto-prune-bash.sh` (SessionStart), `reset-compact-pressure.sh`
   (SessionStart), `session-episode.sh` (SessionEnd). Cost hoàn toàn chưa đo —
   không chứng minh được chậm hay nhanh. Cần: wire `hook-telemetry.sh` vào 4
   script này (pattern đã có sẵn ở các hook khác) hoặc giải thích tại sao
   chúng không emit.
2. **Snapshot drift** — mọi con số trong report là snapshot tại 1 thời điểm.
   Phân tích mới nên ghi `generatedAt` + row count (perf-findings.json đã làm).
   Chưa có tool diff 2 snapshots.
3. **Chain-runner rows** — consolidated chain ghi 1 row `hook-chain-runner`
   với per-script breakdown trong `scripts[]`. Consumer cũ đọc per-hook rows
   có thể miss — cần audit ai đọc telemetry ngoài audit-perf.mjs.
4. **project-important.sh p95=1539ms là artifact** — 0/69 rows ≥1s là real
   sessions (producers giữ stdin). Telemetry đo wall-time của hook process,
   không phân biệt "hook chậm" vs "producer giữ pipe". Cần field tách
   stage-time vs run-time nếu muốn phân tích tail chính xác.

## Files liên quan

- `templates/.claude/ukit/runtime/hook-telemetry.mjs` + `.sh` — append API
- `templates/.claude/hooks/{reinject-context,auto-prune-bash,reset-compact-pressure,session-episode}.sh` — 4 hooks thiếu telemetry
- `docs/AI_REPORT/audit-perf.mjs` — consumer hiện tại
- `.ukit/storage/cache/hook-latency/` — data dir

## Evidence

`docs/AI_REPORT/perf-findings.json` — 5 deferred findings (chain-sessionend-all
+ 4 unmeasured hooks). Report §2 — snapshot counts.
