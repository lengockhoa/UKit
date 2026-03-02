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
- Before: Read `docs/MEMORY.md` + `docs/PROJECT.md`
- After: Log in `docs/WORKLOG.md`. Update `docs/MEMORY.md` if new conventions.

## Workflow
1. **Understand** — read request, check MEMORY for past decisions
2. **Plan** — break into steps, use TodoWrite for multi-step tasks
3. **Execute** — smallest change, follow existing patterns
4. **Verify** — run tests, check regressions
5. **Document** — update WORKLOG

## Quality
- No regressions. Security basics. No debug code in production.
- Only change what was requested.

Provider: UNIC
