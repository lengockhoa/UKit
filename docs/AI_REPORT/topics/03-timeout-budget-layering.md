# Topic: Timeout & budget layering

Category: correctness — budget arithmetic giữa host timeout và runner budget
Status: ĐÃ FIX 2 important (TASK-234 auto-fix round 1) — còn design question.

## Bối cảnh

3 lớp timeout chồng nhau:
1. `settings.json` group `timeout` (outer — host kill runner tại đây)
2. Runner total budget (inner — `resolveChainBudgetMs` + ceiling 52s)
3. Per-child budget (`:N` suffix hoặc fallback 12s)

Invariant: outer > inner ≥ Σ per-child budgets.

## Đã fix

- **PostToolUse Edit|Write: inner 36s > outer 34s** — count×fallback floor
  (3×12s) vượt outer. Fix: khi mọi script declare `:N`, inner = Σdeclared (24s).
- **52s ceiling cắt 63s declared sum** (PreToolUse Edit|Write) — starve
  context-hardcap-gate → legal edit bị block. Fix: ceiling floor =
  max(env, base, EXPLICIT declared sum). Fallback-filled budgets KHÔNG raise
  ceiling (bridge bare chains vẫn bound 52s — ompHookBridge TASK-018 pins).

## Vấn đề còn mở

1. **Outer timeout trong settings.json là số cứng** (Σdeclared + 10s margin,
   ghi tay). Thêm/bớt hook hoặc đổi `:N` → phải nhớ update outer. Chưa có
   generator/validator tự động — `settingsTimeoutBudget.test.js` check
   outer ≥ Σ nhưng không check margin đủ cho runner overhead (~1s).
2. **`:0` suffix** hiện rejected silently (fallback 12s). Nên warn hay hard-fail?
   Hiện chỉ documented.
3. **Env knobs** (`UKIT_HOOK_*_MS`) cho phép operator override — khi env set,
   outer settings.json timeout không tự co giãn theo → có thể vi phạm
   invariant outer > inner. Chưa có guard.

## Files liên quan

- `templates/.claude/ukit/runtime/hook-chain-budget.mjs` — specs + resolvers
- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — totalBudgetMs logic
- `templates/.claude/settings.json` — outer timeouts per group
- `tests/consistency/settingsTimeoutBudget.test.js` — outer ≥ Σ check

## Evidence

`docs/AI_HANDOFF/tasks/TASK-234.md` Reviewer Verdict — important findings 1-2.
Budget table: `node -e` script trong report §7 reproduction.
