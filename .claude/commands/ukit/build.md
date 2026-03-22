---
description: "Implement tính năng hoặc task — code changes an toàn, production-ready. Triggers: implement, feature, add, create, build, make, develop, thêm, tạo, làm, build, implement, thêm tính năng, làm tính năng, tạo tính năng, xây dựng, phát triển, viết code cho, cần làm, muốn có"
---

## Quick Check

**Is this a single-file change < 30 lines?** → Implement directly. No agent.

**Multi-file or complex?** → Continue:

## Workflow

1. **Understand** — Read the request. For non-trivial work, read `docs/MEMORY.md` and `docs/PROJECT.md`.
2. **Scan patterns** — Grep for similar existing code. Reuse existing patterns.
3. **Implement** — Smallest correct change set. If MCP available AND isolated code > 40 lines, use `gpt_code()` or `codex_code()`.
4. **Verify** — Run tests, check for regressions.
5. **Document** — For non-trivial work:
   - Append to `docs/WORKLOG.md`: what was built, files changed, verification result, outcome
   - Update `docs/MEMORY.md` if new architecture decision, convention, or pattern was introduced
   - Update `docs/PROJECT.md` if new feature area, structural change, or stack change
6. **Report** — Summary of changes, files changed, verification results.

## Multi-domain task?

If task touches 2+ domains (e.g., frontend + backend + database):

- Route to `.claude/agents/orchestrator.md` for decomposition
- Orchestrator will assign specialists with proper context for each domain

## Rules

- Smallest correct change set. Reuse existing code.
- Add/update tests only when touched behavior has coverage.
- No unrelated changes. No regressions. Security basics preserved.

## Quality

- Inputs/outputs match criteria. No debug code in production.
- Only change what was requested.

Task: $ARGUMENTS
