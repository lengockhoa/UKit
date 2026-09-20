# PERFORMANCE — nhóm lỗi tốc độ

Nguồn: `docs/AI_HANDOFF/archive/cycle-39/2026-09-20-AI_REVIEW_BUGS_REPORT.md` + `scripts/perf/perf-findings.json`
(31 findings: 24 confirmed / 5 deferred / 2 not-a-bug).
Telemetry: `.ukit/storage/cache/hook-latency/*.jsonl` (live dataset — số rows
đổi theo thời gian: 30,065 → 34,629 → 37,994 trong cùng ngày 2026-09-20).

---

## P1. Mỗi tool call spawn 6–10 process chỉ để chạy hooks — ĐÃ FIX

Mỗi hook row trong `settings.json` = 1 `bash <script>` spawn, script lại boot
`node` cho runtime `.mjs` → N hooks = N×(bash+node), floor ~36ms/spawn.
Đo: Read ≈127ms, Bash ≈486ms, Edit ≈550ms overhead mỗi call.

Fix (TASK-234): mỗi matcher group gọi `hook-chain-runner.mjs --emit-verdict -`
MỘT lần với `"<path>.sh":<timeout>` args. Edit chain 420ms→135ms (-68%),
spawns 6→1/group. Verdict parity byte-identical trên dangerous payload.

Residual: SessionEnd chain vẫn 3 spawns (wrapper bash + node + child) —
tần suất thấp, deferred.

## P2. project-important.sh tail p95=1539ms — ĐÃ FIX (root cause khác dự kiến)

Telemetry n=199: p50=46ms, p95=1539ms, max=1552ms. Audit TASK-235 chứng minh
0/69 rows ≥1s là real sessions — tail đến từ producers giữ stdin mở, không
phải renderer cost. Real p95=61ms.

Fix: held-stdin hook lifetime 2090ms→14ms; envelope 320B vs degraded 164B.

## P3. record-execution.sh fire ×3 mỗi PostToolUse(Edit), ×2 mỗi PostToolUse(Bash) — MỞ

Hook fire 1 lần per matcher group; mỗi group là event riêng. ~80–120ms/call
wasted (n=3564 telemetry rows). Dedupe = đổi semantics — cần quyết định:
gộp matcher groups (mất granularity) hay chấp nhận.

## P4. block-dangerous.sh ~89ms/call — hook đơn nặng nhất — MỞ

n=3845, total=356s, p50=89 p95=194. Scanner chạy qua child node process;
đưa `sensitive-value-scanner.mjs` in-proc vào runner có thể cắt phần lớn
(F6, partially fixable).

## P5. Hook proliferation — C29–C32 thêm lanes vào hot path — MỞ

record-execution ×3, feedback/learning, retriever, session-episode: mỗi cái
rẻ (~25–90ms) nhưng cộng lại +N spawns mỗi call. Không có budget/cap cho
số hook per event; không phân biệt hot path (PreToolUse Edit/Bash, hàng trăm
lần/session) vs cold path (SessionEnd, 1 lần). Advisory hooks (record-execution,
feedback, learning) về nguyên tắc gộp được thành 1 telemetry sink.

## P6. Timeout/budget layering — ĐÃ FIX 2 important

3 lớp: settings.json outer timeout > runner inner budget ≥ Σ per-child `:N`.
- PostToolUse Edit|Write: inner 36s (3×12s fallback) > outer 34s → host kill
  runner giữa chain. Fix: all-declared → inner = Σdeclared (24s).
- 52s ceiling cắt 63s declared sum (PreToolUse Edit|Write) → starve
  context-hardcap-gate → legal edit bị block. Fix: ceiling floor =
  max(env, base, EXPLICIT declared sum); fallback budgets không raise ceiling.

Mở: outer timeout trong settings.json là số cứng (Σ+10s, ghi tay) — thêm/bớt
hook phải nhớ update; env knobs `UKIT_HOOK_*_MS` override không tự co giãn
outer → có thể vi phạm invariant.

## Constraints bắt buộc khi cải tiến tiếp

- Mọi hook vẫn chạy, đúng thứ tự, đúng verdict, đúng timeout, đúng telemetry.
- Fail-closed gates không được fail-open (xem CORRECTNESS file).
- Per-script `:N` suffix phải honor (skill-router cần 20s).
