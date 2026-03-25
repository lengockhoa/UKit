# UKit

UKit is an AI workspace platform that installs a complete `.claude/` setup into any project — with automatic adapter configuration for **Claude Code**, **Antigravity**, and **OpenAI Codex**.

## Goal
Run one command in any software project root:

- `ukit`

UKit then installs and configures a complete project AI workspace (skills, agents, templates, and supporting config) optimized for implementation-focused engineering work. The same skills work across all supported AI coding tools — no duplication needed.

## Current Status
UKit is in pre-release.

- Platform mode: **Full**
- Distribution target: **Global package**
- Install strategy: **Template rendering** (project-aware output)
- Conflict strategy: **Backup then overwrite**
- Behavior profile: **Balanced, execution-first**
- Primary stack focus: **Frontend + Backend API + PostgreSQL**
- Stack pack selection: **Auto-detect by project**
- Tool support: **Claude Code + Antigravity + OpenAI Codex**
- Provider compatibility visibility: **Claude + OpenAI + Gemini**
- Documentation governance: **Docs-first + worklog discipline**

## User Flow
1. Install UKit CLI globally.
2. Open a target project in terminal.
3. Run:
   - `ukit`
4. UKit detects project context and renders templates.
5. UKit creates/updates `.claude/` with backup protection for existing files.

## Installed Structure

**Core (Claude Code)**:
- `.claude/skills/` - Specialized knowledge and patterns (canonical source)
- `.claude/agents/` - Task-specific agents
- `.claude/hooks/` - Pre/post tool execution hooks
- `CLAUDE.md` - Claude Code project instructions
- `AGENTS.md` - Cross-tool instructions (Antigravity + AGENTS-compatible tools)

**Antigravity Adapter** (auto-generated, share skills via symlink):
- `.antigravity/skills/` → symlink to `.claude/skills/` (Antigravity)
- `.antigravity/rules/` - Antigravity rules
- `.antigravity/README.md` - Antigravity workspace guide

**Metadata & Support**:
- `ukit/.ukit/` - UKit metadata, version, manifests, backups
- `docs/` - AI documentation (PROJECT.md, MEMORY.md, WORKLOG.md)

## Installer Behavior
- Idempotent install (safe to rerun)
- Timestamped backups before overwrite
- Manifest dependency ordering with validation for missing/cyclic requirements
- Template variable rendering (project name, stack, providers)
- Path safety checks for template and target path traversal
- Support for merge strategies: `overwrite_with_backup`, `skip`, `append`, `prepend`
- Directory symlinks for cross-tool skill sharing (symlinks on macOS/Linux, junctions on Windows)
- Post-install validation report
- Provider readiness reporting in install/diff/doctor output

## Project Documentation Rules
Use graduated reading by complexity:

- Trivial: no docs
- Simple: `docs/MEMORY.md` only
- Non-trivial: `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`
- `docs/WORKLOG.md`: recent relevant entries only when continuing/debugging

For bug fixing, use index-first triage before deep reading:
- `node .claude/ukit/index/build-index.mjs`
- `node .claude/ukit/index/triage.mjs "<error signature>"`
- Open top 1-3 suspect files first

After significant work, update `docs/MEMORY.md` with:

- Decisions made
- Tasks completed
- New learnings

Also record significant execution steps in:

- `docs/WORKLOG.md`

## Commands
- `ukit` or `ukit install`: install/update UKit assets
- `ukit diff`: preview install changes without writing files
- `ukit doctor`: show stack, provider, and docs baseline health checks
- `ukit uninstall`: remove UKit-managed assets
- `ukit index build|refresh|query|triage`: run codebase index tools from UKit CLI
- `ukit index hooks install|remove`: auto-refresh cache via git hooks (post-commit/merge/checkout)
- `ukit build index`: alias for `ukit index build`

## Completed Verification Coverage
- Empty project install flow
- Existing `.claude` conflict install with backup creation
- Reinstall idempotency checks (`diff` unchanged after install)
- Uninstall correctness with empty-directory cleanup
- Invalid manifest protections (path safety + dependency validation)
- Multi-tool adapter creation (symlinks, configs, rules)
- Symlink resolution and idempotency
- Backup skip for link entries (symlinks can't be file-copied)

## Test Suite
Run `yarn test` to execute the full test suite (Vitest).

### Bugfix Index Commands (repo-level)
- `yarn index:build` — build `.cache/index` artifacts (files/symbols/imports/tests/hotspots)
- `yarn index:refresh` — refresh index (supports `--changed=` hint)
- `yarn index:query -- "<error|symbol|path>"` — rank likely source files
- `yarn bug:triage -- "<error signature>"` — suggest lane + suspect files + targeted test

### Bugfix Index Commands (installed into target project by UKit)
- `node .claude/ukit/index/build-index.mjs`
- `node .claude/ukit/index/refresh-index.mjs --changed="src/a.js,src/b.js"`
- `node .claude/ukit/index/query-index.mjs "writeFileAtomic EACCES"`
- `node .claude/ukit/index/triage.mjs "writeFileAtomic EACCES"`

- **209 tests** across 16 test files
- Unit tests: manifest validation, path safety, dependency ordering, provider detection, template rendering, diff plan logic, directory link operations
- Integration tests: full install pipeline, multi-tool adapters, uninstall with cleanup

## Tool Support

UKit generates adapter configuration so the same project works with supported AI coding tools:

| Tool | Instructions | Skills | Config |
|------|-------------|--------|--------|
| Claude Code | `CLAUDE.md` | `.claude/skills/` (canonical) | `.claude/settings.json` |
| Antigravity | `AGENTS.md` | `.antigravity/skills/` (symlink) | `.antigravity/rules/`, `.antigravity/README.md` |
| OpenAI Codex | `AGENTS.md` | `.claude/skills/` (via AGENTS.md) | `.codex/settings.json`, `.codex/settings.local.json`, `.codex/README.md` |

All tools share the same SKILL.md format. Skills are authored once in `.claude/skills/` and symlinked or referenced from other tool adapters.

## Next Milestones
- Add optional language-specialist agent packs (Node/Python/Go/frontend-design) as opt-in
- Tune prompts based on acceptance rate data
