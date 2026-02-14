---
description: "Implement a feature or task — focused, production-safe code changes"
---

Read `docs/MEMORY.md` and `docs/PROJECT.md` first.

## Implementation Rules
1. Start from requirements and existing code patterns.
2. Prefer the smallest correct change set.
3. Reuse existing modules/components before adding new ones.
4. Add or update tests when the project has test coverage for touched behavior.
5. Never change unrelated parts of the codebase.

## Quality Bar
- No known regressions in touched flows.
- Inputs/outputs match acceptance criteria.
- Security basics preserved (validation, injection-safe).

## Output
- Summary of what was implemented
- Files changed and why
- Verification commands and results

Log significant steps in `docs/WORKLOG.md`.

Task: $ARGUMENTS
