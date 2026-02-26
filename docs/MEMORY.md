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
- Record architectural and workflow decisions.

## Tasks Completed
- Log significant completed implementation tasks.

## Learnings
- Capture technical learnings and constraints discovered.

## Next Steps
- Keep immediate next actions current and actionable.

## Documentation Discipline
- Every significant AI-assisted action should be recorded in `docs/WORKLOG.md`.
- After major milestones, summarize state changes in this memory file.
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
- **Multi-tool adapter architecture**: Skills authored once in `.claude/skills/`, shared to Codex/Kilo/Antigravity via directory symlinks (not file duplication). Cross-platform: relative symlinks on macOS/Linux, junctions on Windows.
- **AGENT.md renamed to AGENTS.md**: Cross-tool standard file read by Codex, Kilo Code, and Antigravity. Old `AGENT.md` auto-cleaned via `migrateLegacy.js`.
- **`link` manifest item type**: New type distinct from file-based items. `sourceTemplate` = symlink target (relative to projectRoot), `targetPath` = link path. mergeStrategy not required for links.
- **Backup skips link entries**: `copyFileSafe` can't copy directories/symlinks. Link entries with `action='update'` are excluded from backup (symlinks don't have meaningful content to preserve).
- **`.codex/` gitignored**: Per-machine config, not committed. `.agents/`, `.kilocode/`, `.antigravity/` are committable for team sharing.
- **Kilo `mcp.json` uses Unix path**: JSON lacks comments/conditionals, file uses `mergeStrategy: skip` (created once, user customizes).
- **Command namespacing via subdirectories**: Colon-named files (`ukit:fix.md`) replaced with subdirectory format (`ukit/fix.md`) for Windows compatibility. Claude Code resolves `.claude/commands/ukit/fix.md` as `/ukit:fix`. Old colon-named files auto-cleaned via `migrateLegacy.js`.

## Tasks Completed
- Multi-tool adapter layer: `link` type in manifest, `createDirectoryLink`/`isSymlinkTo`/`removeLinkOrDir` in fileOps, buildPlan/diffPlan/applyPlan link handling.
- Template files: `AGENTS.md`, `.codex/config.toml`, `.kilocode/` rules+mcp, `.antigravity/` rules+README.
- Uninstall coverage for all multi-tool artifacts with empty-dir cleanup.
- 102 tests passing (8 test files).
- Bug fix: `buildPlan.js` excludedSourceDirs was resolving link items against `templatesRoot` instead of skipping them.
- Bug fix: `backup.js` crash when link entries had `action='update'`.
- DRY refactor: `diffPlan.js` now imports `isSymlinkTo` from `fileOps.js` instead of reimplementing.
- Command files migrated from colon filenames to subdirectory namespacing for cross-platform git compatibility.

## Learnings
- `fs.copyFile` fails on directories and symlinks-to-directories — must filter link entries from backup.
- Link items have `sourceTemplate` relative to `projectRoot`, not `templatesRoot` — the `excludedSourceDirs` loop must skip them.
- `fs.symlink` with relative paths is more portable than absolute paths on Unix.
- Windows does not allow colons in filenames. Claude Code supports subdirectory-based command namespacing (`ukit/fix.md` = `/ukit:fix`), making colons in filenames unnecessary.

## Next Steps
- Monitor multi-tool adapter behavior in real projects.
- Consider Windows testing for junction support.
- MCP token savings monitoring in production.

## Documentation Discipline
- Every significant AI-assisted action should be recorded in `docs/WORKLOG.md`.
- After major milestones, summarize state changes in this memory file.
