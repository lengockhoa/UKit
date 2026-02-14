# UKit Project

## Objective
Build **UKit** as a reusable Claude Code toolkit that can be installed into any project with a terminal command:

- `install_ukit`

The command should install or update the project-level `.claude/` setup (skills, commands, agents, and supporting config) so each project gets a consistent AI workflow focused on:

- Implementing already-defined work
- Delivering MVP features
- Fixing bugs

## Session Start Rule
At the start of every session, read:

- `docs/MEMORY.md`
- `docs/PROJECT.md`

## Current Scope (Draft)
- Define UKit package structure (what ships in UKit)
- Define installer behavior for `install_ukit`
- Support safe install into existing projects
- Keep install idempotent (re-running should not break setup)
- Default behavior emphasizes execution of defined implementation tasks (MVP + bugfix), not open-ended product ideation
- Primary stack focus: Frontend development, Backend API development, and PostgreSQL (mostly)

## MVP Targets (Draft)
- Install command works from any project root
- Creates/updates `.claude/` content from UKit templates
- Handles existing `.claude` content with predictable behavior
- Provides basic version metadata for installed UKit

## Open Decisions
- CLI package name and command aliases
- Exact default policy balance between strict execution-only and lightweight proactive suggestions
- Update path (`install_ukit` rerun vs dedicated `update_ukit` command)
- Uninstall support needed in MVP or later

## Constraints
- Keep implementation simple (MVP first)
- Prefer reusable structure for skills/commands across projects
- Place all new documentation and informational/test files in `docs/`
- Testing is handled by the user — do not run tests automatically after code changes
