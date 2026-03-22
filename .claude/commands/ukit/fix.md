---
description: "Debug và sửa lỗi — tìm root cause trước khi patch. Triggers: fix, bug, error, crash, broken, not working, failing, exception, lỗi, sửa, sửa lỗi, sửa bug, debug, crash, không chạy, chạy sai, hỏng, bị lỗi, báo lỗi, sai kết quả, unexpected behavior"
---

## Quick Check

**Is the fix obvious (typo, wrong value, missing import)?** → Fix directly. < 30 seconds. No agent.

**Not obvious?** → Continue with bug-debugger workflow:

## Workflow

1. **Reproduce** — Run the failing command/action, capture exact error
2. **Trace root cause** — Scan `docs/WORKLOG.md` for similar past bugs first (same module/error pattern). Follow data flow from input to failure point. If MCP available, use `gpt_reason(question, context, mode="debug")`
3. **Fix** — Apply smallest reliable fix at the root cause (not symptoms)
4. **Verify** — Re-run failing command + run related tests
5. **Document** — For non-trivial bugs:
   - Append to `docs/WORKLOG.md`: root cause found, fix applied, files changed, verification result
   - Update `docs/MEMORY.md` if the bug reveals a systemic pattern, constraint, or risk to remember

## Multi-file bug?

If the bug spans multiple files or has unclear root cause → use orchestrator:

- Route to `.claude/agents/orchestrator.md` with the error details
- Orchestrator will assign `bug-debugger` with proper context

## Rules

- Don't patch blindly — confirm root cause with evidence
- Keep fix scope minimal. Run tests after. No unrelated changes.
- For non-trivial bugs, read `docs/MEMORY.md` and `docs/PROJECT.md` first.
- If root cause unclear after 5 minutes → ask user for more context

Bug to fix: $ARGUMENTS
