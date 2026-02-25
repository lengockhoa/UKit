# Project Context

## Quick Start (Read First)
- This project is set up for AI-assisted delivery with docs-first discipline.
- Before implementing anything, read `docs/PROJECT.md` and `docs/MEMORY.md`.
- Keep scope tight to the request and avoid unrelated refactors.
- Reuse existing modules/components before creating new ones.
- Log significant implementation actions in `docs/WORKLOG.md`.

## Delivery Profile
- Primary workflow: Claude Code
- Secondary workflow: Codex-compatible agents
- Change policy: smallest correct change with clear verification

## Purpose
Document the project scope, stack, architecture constraints, and delivery goals.

## Required Session Start Routine
Before making changes, read:
- `docs/MEMORY.md`
- `docs/PROJECT.md`

## Operating Rules
- Keep implementation aligned with defined work.
- Update docs for significant architecture or behavior changes.
- Keep docs and code in sync.
- Keep all project documentation artifacts in `docs/`.

## Provider
UNIC — supports OpenAI-compatible and Anthropic-compatible APIs.

When provider setup changes, update documentation and rerun doctor checks.
# Project Context

## Quick Start (Read First)
- This project is set up for AI-assisted delivery with docs-first discipline.
- Before implementing anything, read `docs/PROJECT.md` and `docs/MEMORY.md`.
- Keep scope tight to the request and avoid unrelated refactors.
- Reuse existing modules/components before creating new ones.
- Log significant implementation actions in `docs/WORKLOG.md`.

## Delivery Profile
- Primary workflow: Claude Code (canonical `.claude/` configuration)
- Multi-tool adapters: Codex (`.agents/`), Kilo Code (`.kilocode/`), Antigravity (`.antigravity/`)
- Skill sharing: all tools read from `.claude/skills/` via directory symlinks
- Change policy: smallest correct change with clear verification

## Purpose
Document the project scope, stack, architecture constraints, and delivery goals.

## Required Session Start Routine
Before making changes, read:
- `docs/MEMORY.md`
- `docs/PROJECT.md`

## Operating Rules
- Keep implementation aligned with defined work.
- Update docs for significant architecture or behavior changes.
- Keep docs and code in sync.
- Keep all project documentation artifacts in `docs/`.

## Provider
UNIC — supports OpenAI-compatible and Anthropic-compatible APIs.

When provider setup changes, update documentation and rerun doctor checks.
