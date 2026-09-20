# Topic: Process-spawn overhead trong hook chains

Category: performance — process spawn / chain consolidation
Status: ĐÃ FIX phần lớn (TASK-234, approved_minor) — còn residual items bên dưới.

## Bối cảnh

Mỗi tool call của AI (Read/Edit/Bash) kích hoạt hook chain trong
`settings.json`. Thiết kế cũ: mỗi hook row = 1 `bash <script>` spawn, script
lại boot `node` cho runtime `.mjs` → N hooks = N×(bash+node), floor ~36ms/spawn.

Đo được: Read ≈127ms, Bash ≈486ms, Edit ≈550ms overhead mỗi call.

## Đã làm

Consolidate: mỗi matcher group giờ gọi `hook-chain-runner.mjs --emit-verdict -`
MỘT lần với `"<path>.sh":<timeout>` args. Edit chain 420ms→135ms (-68%),
spawns 6→1/group. Verdict parity byte-identical.

## Vấn đề còn mở (cần solution)

1. **SessionEnd chain residual** — chain đã consolidate nhưng vẫn 3 spawns
   (wrapper bash + node + child). Tần suất thấp (1 lần/session) nên deferred;
   nếu muốn triệt để cần bỏ wrapper bash layer.
2. **record-execution.sh ×3 mỗi PostToolUse(Edit), ×2 mỗi PostToolUse(Bash)** —
   hook fire 1 lần per matcher group; mỗi group là event riêng nên dedupe =
   đổi semantics. Quyết định cần thiết: gộp matcher groups (mất granularity
   telemetry) hay chấp nhận ~80–120ms/call.
3. **block-dangerous.sh ~89ms/call** — hook đơn nặng nhất (n=3845, total 356s
   telemetry). Scanner chạy qua child node process; đưa
   `sensitive-value-scanner.mjs` in-proc vào runner có thể cắt phần lớn.

## Constraints (bắt buộc giữ)

- Mọi hook vẫn chạy, đúng thứ tự, đúng verdict, đúng timeout, đúng telemetry.
- Fail-closed gates (block-dangerous, protect-files, sensitive-data-guard,
  context-hardcap-gate, handoff-model-guard, stale-spec-guard): không inspect
  được payload → deny, KHÔNG BAO GIỜ fail-open.
- Per-script `:N` timeout suffix phải được honor (skill-router cần 20s).

## Files liên quan

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — runner chính
- `templates/.claude/ukit/runtime/hook-chain-budget.mjs` — budget resolution
- `templates/.claude/ukit/runtime/hook-process.mjs` — child spawn + kill
- `templates/.claude/settings.json` — hook registry
- `templates/.claude/hooks/record-execution.sh`, `block-dangerous.sh`
- `tests/hooks/hookChainConsolidation.test.js` — contract tests

## Evidence

`docs/AI_REPORT/perf-findings.json` — findings F1, F2, F4, F5, F6, F10.
Telemetry: `.ukit/storage/cache/hook-latency/*.jsonl` (live dataset).
