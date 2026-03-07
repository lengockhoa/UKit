# Project Memory

## Quick Memory Protocol
- Capture only durable project knowledge (not temporary chat notes).
- Update after major milestones, architecture changes, and bug root-cause discoveries.
- Keep entries concise, specific, and actionable for the next session.
- When behavior changes ship, include what changed and how it was verified.

## Session Handoff Essentials
- Current known state of critical modules
- Open risks or unresolved questions
- Immediate next implementation step

## Decisions
- **Adapter scope simplified**: UKit install now supports only Claude Code (canonical `.claude/`) and Antigravity (`.antigravity/`) adapter artifacts.
- **AGENT.md renamed to AGENTS.md**: Cross-tool standard file read by Antigravity and AGENTS-compatible tools. Old `AGENT.md` is auto-cleaned via `migrateLegacy.js`.
- **`link` manifest item type**: Distinct from file-based items. `sourceTemplate` = symlink target (relative to projectRoot), `targetPath` = link path. `mergeStrategy` not required for links.
- **Backup skips link entries**: `copyFileSafe` cannot copy directories/symlinks. Link entries with `action='update'` are excluded from backup.
- **Command namespacing via subdirectories**: Colon-named files (`ukit:fix.md`) replaced with subdirectory format (`ukit/fix.md`) for Windows compatibility.

## Tasks Completed
- Removed Codex/Kilo adapter definitions from install flow, manifest filtering, and uninstall path management.
- Removed Codex/Kilo templates and references from docs and quick-start materials.
- Updated AGENTS/README/project docs to reflect Claude Code + Antigravity only.
- Updated integration/unit tests to validate only Antigravity optional adapter behavior.
- Verified all tests pass after adapter-scope simplification.

## Learnings
- Keeping one canonical skill source (`.claude/skills/`) plus a single Antigravity symlink keeps install output cleaner while preserving reuse.
- Link items must be excluded from backup-copy logic to avoid filesystem copy failures.
- Directory-link behavior differs by OS (relative symlink on Unix, junction on Windows), so tests should validate target resolution.

## Next Steps
- Monitor real-project installs to confirm reduced root clutter matches expectations.
- Keep docs aligned when adding/removing adapter artifacts.
- Continue MCP delegation monitoring separately from adapter scope.

## Documentation Discipline
- Every significant AI-assisted action should be recorded in `docs/WORKLOG.md`.
- After major milestones, summarize state changes in this memory file.
