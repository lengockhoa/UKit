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

## Performance & Quality KPIs

### Latency & Context
- **Smart Routing Fast Path:** Simple edits (score 0-2) should start execution within 1 turn (no planning/orchestration overhead).
- **Core Context Size:** Base install context < 30k tokens.
- **Skill Activation:** Optional skills (PDF, Office) only load when requested or stack-detected.

### Acceptance Gates
1. **Regression Suite:** `yarn test` must pass (80+ tests).
2. **Install Idempotency:** Re-running install creates 0 updates.
3. **Clean Core:** Default core install contains NO heavy media/office skills.
