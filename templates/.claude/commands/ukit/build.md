---
description: "Implement tính năng hoặc task — code changes an toàn, production-ready. Triggers: implement, feature, add, create, build, make, develop, thêm, tạo, làm, build, implement, thêm tính năng, làm tính năng, tạo tính năng, xây dựng, phát triển, viết code cho, cần làm, muốn có"
---

## Quick Check

**Is this a single-file change < 30 lines?** → Implement directly. Skip to step 4.

**Multi-file or complex?** → Follow full workflow:

## Workflow

1. **Orient** (Tier 1 — Docs):
   - Read `docs/MEMORY.md` → active constraints, decisions, patterns to follow
   - Read `docs/PROJECT.md` → architecture, business rules, dangerous areas
   - Read `docs/CODE_MAP.md` if it exists → find relevant modules quickly
   - Read recent `docs/WORKLOG.md` if continuing prior work

2. **Scan** (Tier 2 — Structure):
   - Glob the relevant directories to see what exists
   - Grep for similar existing functions, components, or patterns
   - Identify reuse opportunities before writing new code
   - Do NOT open full files yet — understand shape first

3. **Verify docs vs source** — If source contradicts docs, update docs to match source before continuing. Fill in any empty sections you now understand from scanning.

4. **Implement** — Smallest correct change set. Reuse existing patterns found in Tier 2. If MCP available AND isolated code > 40 lines: `gpt_code()` or `codex_code()`.

5. **Verify** — Run tests, check for regressions.

6. **Document** — AI must update docs proactively, do not wait to be asked:
   - **MEMORY.md** ⭐ — always ask: "What did I learn about this system?" Write any new decision, constraint, pattern, or risk. This is the most critical file.
   - **WORKLOG**: what was built, files changed, verification result, outcome
   - **PROJECT.md**: new module added, business rule clarified, dangerous area identified
   - **CODE_MAP.md**: new module, integration, or structural change → update the map

7. **Report** — Summary of changes, files changed, verification results.

## Multi-domain task?

If task touches 2+ domains (e.g., frontend + backend + database):
- Route to `.claude/agents/orchestrator.md` for decomposition

## Rules

- Smallest correct change set. Reuse existing code.
- Add/update tests only when touched behavior has coverage.
- No unrelated changes. No regressions. Security basics preserved.
- Only change what was requested.

Task: $ARGUMENTS