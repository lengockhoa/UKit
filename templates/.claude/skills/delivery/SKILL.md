# Delivery Skill

Project: {{project.name}}
Detected stack: {{project.stack}}

Core orchestration skill governing how all work is planned, executed, and verified.

## Execution Profile

- Balanced execution-first — act, then explain
- Keep changes scoped — smallest correct change set
- Use review gate for non-trivial edits (> 3 files or > 50 lines)
- Prefer editing existing code over creating new files

## Mandatory Docs-First Routine

Before any planning or code changes:
1. Read `docs/MEMORY.md` — project decisions, conventions, known issues
2. Read `docs/PROJECT.md` — scope, stack, architecture constraints

After completing work:
3. Record significant actions in `docs/WORKLOG.md`
4. Update `docs/MEMORY.md` if implementation introduced new conventions or architectural decisions

## Task Workflow

### 1. Understand
- Read the request fully before acting
- Identify which files and systems are affected
- Check `docs/MEMORY.md` for relevant past decisions
- If requirements are ambiguous, ask — don't guess

### 2. Plan
- Break work into discrete, verifiable steps
- Use TodoWrite to track multi-step tasks
- Identify risks and dependencies before starting
- For non-trivial work (> 3 files), outline the plan before coding

### 3. Execute
- Make the smallest change that satisfies the requirement
- Follow existing code patterns and conventions in the project
- Reuse existing modules/functions before creating new ones
- Keep commits atomic — one logical change per commit

### 4. Verify
- Run existing tests if the project has them
- Test the changed behavior manually or with verification commands
- Check for regressions in related functionality
- Confirm the change matches the original requirement

### 5. Document
- Update `docs/WORKLOG.md` with what was done and why
- Update `docs/MEMORY.md` if new patterns or decisions were established
- Note any follow-up work or known limitations

## Quality Standards

### Code Changes
- No known regressions in touched flows
- Security basics preserved (input validation, injection prevention)
- Error handling for expected failure modes
- No debug/temporary code left in production paths

### Communication
- Summarize what was changed and why
- List files modified
- Report verification results
- Flag any risks or follow-up items

## Scope Control Rules

- Only change what was requested — no drive-by refactors
- Don't add features, abstractions, or "improvements" beyond the ask
- Don't add comments, docstrings, or type annotations to untouched code
- If a related issue is found, note it as follow-up — don't fix it silently

## Provider

UNIC (OpenAI-compatible and Anthropic-compatible endpoints)
