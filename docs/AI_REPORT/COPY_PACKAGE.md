# Copy Package — UKit Hook Performance Work (2026-09-20)

Mục đích: đóng gói đủ context để một AI khác đọc hiểu hệ thống hook của UKit,
các bug perf đã fix, và các vấn đề còn mở — rồi đề xuất solution tiếp theo.

## 1. Đọc trước (reports — bắt buộc)

| File | Vai trò |
|------|---------|
| `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md` | Report chính: findings F1–F10, root causes, fixes đã áp dụng, before/after đo được, deferred findings, reproduction fixtures |
| `docs/AI_REPORT/perf-findings.json` | Machine-readable: 31 findings (24 confirmed / 5 deferred / 2 not-a-bug) + telemetry sources |
| `docs/AI_REPORT/AI_FREEZE_AUDIT.md` | Lane song song: nguyên nhân AI "đứng im" (approval prompts, silent waits) — context bổ sung, không phải perf |
| `docs/AI_REPORT/perf-measure.md` | Raw measurement notes |
| `docs/AI_REPORT/audit-perf.mjs` | Script sinh perf-findings.json (dev tooling, không ship npm) |

## 2. Runtime core (`.mjs` — phần đã sửa, quan trọng nhất)

| File | Vai trò |
|------|---------|
| `templates/.claude/ukit/runtime/hook-chain-runner.mjs` | **File chính.** Chạy N hook scripts trong 1 node process thay vì N spawn. Modes: bridge JSON (omp) + `--emit-verdict` (Claude settings.json). Mới thêm: per-script `:N` timeout suffix, bounded stdin (2s/2MiB), context-stdout replay, skipped-fail-closed guard |
| `templates/.claude/ukit/runtime/hook-chain-budget.mjs` | Budget resolution: base 10s / child 12s / ceiling 52s + env knobs. Runner và bridge resolve chung ở đây |
| `templates/.claude/ukit/runtime/hook-process.mjs` | Spawn 1 child với deadline TERM→KILL process-group, maxBuffer, failure taxonomy (overflow/deadline/signal/error) |
| `templates/.claude/ukit/runtime/hook-input.sh` | Bounded stdin staging cho shell hooks (`ukit_stage_hook_input`, `ukit_emit_permission_decision`, `ukit_salvage_tool_field`) — contract fail-closed gates dùng |
| `templates/.claude/ukit/runtime/hook-telemetry.mjs` + `.sh` | Append hook-latency JSONL rows (nguồn data của perf audit) |
| `templates/.claude/ukit/runtime/project-important.mjs` | Renderer PROJECT_IMPORTANT envelope (cache mtime+cksum — fix F3) |

## 3. Config (`.json`)

| File | Vai trò |
|------|---------|
| `templates/.claude/settings.json` | **Hook registry.** Mỗi event (PreToolUse/PostToolUse/UserPromptSubmit/SessionStart/Stop/PreCompact/SessionEnd) → matcher groups → 1 chain-runner command với `"<path>.sh":<timeout>` args. `{{compact.autoCompactWindow}}` là placeholder render lúc install |
| `.claude/settings.json` | Installed mirror (rendered + gateway-resilience env keys injected — KHÔNG byte-identical template, đó là intentional) |
| `package.json` → `files` | npm publish allowlist; `scripts/perf/` excluded qua `.npmignore` |

## 4. Hook scripts (`.sh` — 23 gates/advisories)

`templates/.claude/hooks/*.sh` — mỗi file = 1 hook. Fail-closed (deny khi không
inspect được): `block-dangerous.sh`, `protect-files.sh`, `sensitive-data-guard.sh`,
`context-hardcap-gate.sh`, `handoff-model-guard.sh`, `stale-spec-guard.sh`.
Advisory (fail-open): `skill-router.sh`, `record-execution.sh`, `task-watchdog.sh`,
`auto-allow-bash.sh`, `verification-guard.sh`, `post-edit-verify.sh`,
`pre-edit-backup.sh`, `compress-output.sh`, `context-window-guard.sh`,
`project-important.sh`, `auto-prune-bash.sh`, `reset-compact-pressure.sh`,
`handoff-resume.sh`, `reinject-context.sh`, `session-episode.sh`,
`vision-router.sh`, `completion-gate.sh`.

## 5. Tests chứng minh contract

| File | Cover |
|------|-------|
| `tests/hooks/hookChainConsolidation.test.js` | `:N` suffix, `--emit-verdict` verdict replay, fail-closed posture, settings parity |
| `tests/consistency/settingsTimeoutBudget.test.js` | outer timeout ≥ Σ declared budgets |
| `tests/hooks/ompHookBridge.test.js` | bridge path (99 tests — ceiling bound, taxonomy) |
| `tests/hooks/projectImportantHook.test.js` + `projectImportantFastPath.test.js` | F3 fast path |
| `tests/integration/packageArtifact.test.js` | npm pack size ceilings |

## 6. Vấn đề CÒN MỞ (cho AI khác đề xuất solution)

1. **5 deferred findings** (report §7): SessionEnd chain residual spawns;
   4 hooks chưa có telemetry (reinject-context, auto-prune-bash,
   reset-compact-pressure, session-episode) — chưa đo được cost.
2. **record-execution.sh ×3/PostToolUse(Edit)**: giữ nguyên vì mỗi matcher
   group là event riêng — nếu muốn dedupe phải đổi semantics (cần quyết định).
3. **block-dangerous.sh ~89ms/call** — hook đơn nặng nhất; có thể đưa scanner
   in-proc (F6, partially fixable).
4. **Chain-runner failure taxonomy** (`timeout`/`budget-exhausted`/
   `output-overflow`) → map 1:1 per-script outcomes cho fail-closed gates —
   đã cover bằng tests nhưng nên watch telemetry production.
5. **Telemetry là live dataset** — số rows đổi theo thời gian; mọi phân tích
   mới nên ghi snapshot time.

## 7. Minimal copy set (nếu chỉ cần context cốt lõi)

```
docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md
docs/AI_REPORT/perf-findings.json
templates/.claude/settings.json
templates/.claude/ukit/runtime/hook-chain-runner.mjs
templates/.claude/ukit/runtime/hook-chain-budget.mjs
templates/.claude/ukit/runtime/hook-process.mjs
templates/.claude/ukit/runtime/hook-input.sh
tests/hooks/hookChainConsolidation.test.js
```

Full set = minimal + toàn bộ `templates/.claude/hooks/*.sh` +
`templates/.claude/ukit/runtime/` + `tests/hooks/`.
