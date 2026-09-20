# Topic: Fail-closed verdict semantics (deny vs ask)

Category: security/correctness — verdict nào thực sự chặn được
Status: ĐÃ FIX lane-A (TASK-003) + lane-B (truncated stdin) — document contract
để advisor không phá.

## Bối cảnh

Claude Code permission decisions: `allow` / `deny` / `ask` trong
`hookSpecificOutput`. Exit-code contract khác nhau giữa 2 host:

- **Direct Claude**: non-zero exit → stdout bị DISCARD → decision JSON phải
  đi kèm exit 0.
- **omp bridge** (`UKIT_HOOK_CHAIN_RUNNER=1`): bridge chỉ parse decision khi
  child exit 2.

## Quy tắc đã chốt (bắt buộc)

1. **`ask` auto-approves dưới `bypassPermissions`** — probe 2026-09-20: trên
   direct host với bypassPermissions, `ask` = silently skipped gate. Mọi
   refusal path phải emit `deny`, KHÔNG BAO GIỜ `ask`.
2. **Uninspected payload ≠ clean scan** — truncated/stalled stdin → deny
   (fail-closed gates) hoặc degrade notice (advisory). Salvage được field
   hoàn chỉnh (ukit_salvage_tool_field) thì vẫn verdict bình thường.
3. **Fail-closed set** (không được fail-open): block-dangerous, protect-files,
   sensitive-data-guard, context-hardcap-gate, handoff-model-guard,
   stale-spec-guard.
4. **Marker suppression** — `--emit-verdict` mode KHÔNG export
   UKIT_HOOK_CHAIN_RUNNER để children emit direct contract (deny+exit0).

## Vấn đề còn mở

- Deny reason strings hiện hardcode tiếng Anh trong runner + từng hook —
  chưa có shared message catalog.
- `ask` vẫn tồn tại trong một số path legacy (non-bypass mode vẫn hợp lệ) —
  chưa audit hết call sites nào còn emit `ask`.

## Files liên quan

- `templates/.claude/ukit/runtime/hook-input.sh` — ukit_emit_permission_decision,
  ukit_salvage_tool_field
- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — FAIL_CLOSED_SCRIPTS,
  truncated-stdin deny
- `templates/.claude/hooks/{block-dangerous,protect-files,sensitive-data-guard,context-hardcap-gate}.sh`

## Evidence

`docs/AI_HANDOFF/tasks/TASK-003.md` (salvage + deny-not-ask),
`docs/AI_REPORT/AI_FREEZE_AUDIT.md`, reviewer verdict TASK-234.
