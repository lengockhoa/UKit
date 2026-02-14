# Project Context

## Quick Start (Read First)
- UKit is a CLI for managed `.claude/` and documentation asset installation.
- Primary development workflow: Claude Code.
- Secondary workflow: Codex-compatible agents.
- Before implementing, read `docs/PROJECT.md` and `docs/MEMORY.md`.
- Keep changes scoped to the requested behavior and avoid unrelated edits.
- Log significant work in `docs/WORKLOG.md`.

## Current Development Focus
- Keep install/uninstall behavior predictable and backup-safe.
- Keep generated guidance files (`CLAUDE.md`, `AGENT.md`) aligned with templates.
- Preserve minimal, production-safe changes with verification evidence.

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
