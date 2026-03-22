---
description: "Debug và sửa lỗi — tìm root cause trước khi patch. Triggers: fix, bug, error, crash, broken, not working, failing, exception, lỗi, sửa, sửa lỗi, sửa bug, debug, crash, không chạy, chạy sai, hỏng, bị lỗi, báo lỗi, sai kết quả, unexpected behavior"
---

## Quick Check

**Is the fix obvious (typo, wrong value, missing import)?** → Fix directly. < 30 seconds. No agent.

**Not obvious?** → Continue:

## Workflow

1. **Reproduce** — Run the failing command/action. Capture exact error and stack trace.

2. **Orient** (Tier 1 — Docs):
   - Read `docs/MEMORY.md` → known bugs, constraints, past root causes
   - Scan recent `docs/WORKLOG.md` for similar bugs in the same module
   - Read `docs/PROJECT.md` → dangerous areas, business rules that may explain the behavior
   - Read `docs/CODE_MAP.md` if it exists → find relevant module quickly

3. **Scan** (Tier 2 — Structure):
   - Glob the relevant module directory to see what files exist
   - Grep for the failing function/class signatures and its callers
   - Do NOT open full files yet — just understand the shape

4. **Verify docs vs source** — If source contradicts docs, update docs first before continuing.

5. **Trace root cause** — Read only the specific files identified in Tier 2. Follow data flow from input to failure point. If MCP available: `gpt_reason(question, context, mode="debug")`.

6. **Fix** — Apply smallest reliable fix at root cause (not symptoms). Confirm root cause with evidence before patching.

7. **Verify** — Re-run failing command + run related tests.

8. **Document** — For non-trivial bugs:
   - **MEMORY.md** ⭐ — always: root cause + pattern to watch in Known Bugs. Also check: new constraint discovered? Fragile area identified? Write it. This is the most critical file.
   - **WORKLOG**: root cause found, fix applied, files changed, verification result
   - **CODE_MAP.md**: if bug reveals a new dangerous area
   - **PROJECT.md**: if business rule or constraint was discovered

## Multi-file bug?

If bug spans multiple files or root cause is unclear → use orchestrator:
- Route to `.claude/agents/orchestrator.md` with the error details

## Rules

- Don't patch blindly — confirm root cause with evidence
- Keep fix scope minimal. Run tests after. No unrelated changes.
- If root cause unclear after investigation → ask user for more context

Bug to fix: $ARGUMENTS
