# Topic: Stdin/stdout contract trong hook chain

Category: correctness — I/O contract giữa runner và hooks
Status: ĐÃ FIX 3 critical (TASK-234 auto-fix round 1) — topic này document
contract để tránh regression + các edge còn lại.

## Bối cảnh

Claude Code hook contract: hook đọc payload JSON từ stdin, verdict qua stdout
(`hookSpecificOutput` JSON cho deny/ask) + exit code. Khi consolidate N hooks
vào 1 runner, runner phải preserve contract này cho TỪNG child và cho chính
nó với host.

## 3 bug critical đã fix (đừng reintroduce)

1. **Context stdout bị drop** — `--emit-verdict` chỉ replay stdout của script
   cuối/decision-owner → SessionStart mandate (PROJECT_IMPORTANT) và
   UserPromptSubmit skill-router guidance mất hoàn toàn. Fix: concat mọi
   non-decision stdout theo thứ tự + decision JSON cuối.
2. **Advisory bị kill giữa chain → fail-closed gates bị skip fail-open** —
   break-on-killed kết thúc loop, gates sau không chạy, exit 0. Fix:
   `skippedFailClosed` → exit 2 + tên gate trên stderr.
3. **`fs.readFileSync(0)` unbounded** — producer giữ stdin mở → runner hang
   tới khi settings timeout SIGKILL → fail-open cho mọi gate. Fix:
   `readStdinBounded()` 2s/2MiB; truncated + fail-closed chain → deny verdict
   tại bound.

## Edge còn mở

- Truncated stdin hiện → deny cho chain có fail-closed gate. Chain THUẦN
  advisory (SessionStart, UserPromptSubmit) vẫn chạy với payload cụt — đúng
  contract hiện tại nhưng chưa có test pin.
- `UKIT_HOOK_STDIN_STAGE_MS` env override chưa document trong
  `docs/UKIT_INTERNALS.md`.

## Contract bắt buộc

- Direct Claude path: deny/ask JSON + exit 0 (non-zero exit = stdout bị discard).
- omp bridge path (`UKIT_HOOK_CHAIN_RUNNER=1`): decision JSON + exit 2.
- Runner KHÔNG export marker khi `--emit-verdict` (children phải emit direct
  contract).

## Files liên quan

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` (emit-verdict block,
  readStdinBounded, skippedFailClosed)
- `templates/.claude/ukit/runtime/hook-input.sh` (ukit_stage_hook_input,
  ukit_emit_permission_decision, ukit_salvage_tool_field)
- `templates/.claude/hooks/*.sh` — mọi gate source file này

## Evidence

Reviewer verdict round 1 trong `docs/AI_HANDOFF/tasks/TASK-234.md` (3 critical,
live-proven). Fix verification: stalled stdin → deny ≤3s; killed advisory →
exit 2; mandate stdout replayed.
