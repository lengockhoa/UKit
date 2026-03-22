---
name: delivery
description: Project delivery workflow and quality gates for UKit templates.
---

# Delivery Skill

Project: {{project.name}} | Stack: {{project.stack}}

## Execution Rules
- Act first, explain after. Smallest correct change set.
- Review gate for non-trivial edits (>3 files or >50 lines).
- Reuse existing code. No drive-by refactors.

## Docs Routine (non-trivial work only)
- **Before**: Read `docs/MEMORY.md` + `docs/PROJECT.md`
- **After** (mandatory for any non-trivial change):
  - **WORKLOG** — append entry: date, what was done, files changed, verification run, outcome
  - **MEMORY.md** — update if: new architecture decision, new convention, new pattern, resolved open risk, or next step changed
  - **PROJECT.md** — update if: stack changed, new feature area added, or structural change to the codebase

## Workflow
1. **Understand** — read request, check MEMORY for past decisions
2. **Plan** — break into steps, use TodoWrite for multi-step tasks
3. **Execute** — smallest change, follow existing patterns
4. **Verify** — run tests, check regressions
5. **Document** — write WORKLOG entry; update MEMORY/PROJECT if applicable

## Quality
- No regressions. Security basics. No debug code in production.
- Only change what was requested.

Provider: UNIC
