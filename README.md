# UKit

UKit is a reusable Claude Code platform for software development projects that installs a full `.claude/` setup into any project.

## Goal
Run one command in any software project root:

- `install_ukit`

UKit then installs and configures a complete project AI workspace (skills, commands, agents, templates, and supporting config) optimized for implementation-focused engineering work.

## Current Status
UKit is in active design/build stage.

- Platform mode: **Full**
- Distribution target: **Global package**
- Install strategy: **Template rendering** (project-aware output)
- Conflict strategy: **Backup then overwrite**
- Behavior profile: **Balanced, execution-first**
- Primary stack focus: **Frontend + Backend API + PostgreSQL**
- Stack pack selection: **Auto-detect by project**
- Provider compatibility visibility: **Claude + OpenAI + Gemini**
- Documentation governance: **Docs-first + worklog discipline**

## User Flow
1. Install UKit CLI globally.
2. Open a target project in terminal.
3. Run:
   - `install_ukit`
4. UKit detects project context and renders templates.
5. UKit creates/updates `.claude/` with backup protection for existing files.

## Installed Structure
UKit manages these project-level areas:

- `.claude/commands/`
- `.claude/skills/`
- `.claude/agents/`
- `.claude/hooks/` (if enabled)
- `.claude/ukit/` (metadata, version, manifests, backups index)

## Installer Behavior
- Idempotent install (safe to rerun)
- Timestamped backups before overwrite
- Manifest dependency ordering with validation for missing/cyclic requirements
- Template variable rendering (project name, stack, providers)
- Path safety checks for template and target path traversal
- Support for merge strategies: `overwrite_with_backup`, `skip`, `append`
- Post-install validation report
- Provider readiness reporting for Claude/OpenAI/Gemini in install/diff/doctor output

## Project Documentation Rules
At session start, always read:

- `docs/MEMORY.md`
- `docs/PROJECT.md`

After significant work, update `docs/MEMORY.md` with:

- Decisions made
- Tasks completed
- New learnings

Also record significant execution steps in:

- `docs/WORKLOG.md`

## Commands
- `install_ukit` or `install_ukit install`: install/update UKit assets
- `install_ukit diff`: preview install changes without writing files
- `install_ukit doctor`: show stack, provider, and docs baseline health checks
- `install_ukit restore [backupId]`: restore latest or specified UKit backup snapshot
- `install_ukit uninstall`: remove UKit-managed assets

## Completed Verification Coverage
- Empty project install flow
- Existing `.claude` conflict install with backup creation
- Reinstall idempotency checks (`diff` unchanged after install)
- Restore flow (latest + explicit invalid backup id handling)
- Uninstall correctness with empty-directory cleanup
- Invalid manifest protections (path safety + dependency validation)

## Test Suite
Run `yarn test` to execute the full test suite (Vitest).

- **83 tests** across 7 test files
- Unit tests: manifest validation, path safety, dependency ordering, provider detection, template rendering, diff plan logic
- Integration tests: full install pipeline, backup/restore, uninstall with cleanup

## Next Milestones
- Add optional language-specialist agent packs (Node/Python/Go/frontend-design) as opt-in
