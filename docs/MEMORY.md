# Project Memory

## Protocol

- **Source code is ground truth.** If this file contradicts source → source wins, update this file.
- Update after: architecture decisions made, bug root causes found, new constraints discovered.
- Keep entries concise and actionable — future sessions must be able to act on this immediately.
- Do NOT record temporary session notes here. Only durable knowledge.

## Architecture Decisions

- [2026-03-22] Manifest is the single source of truth for what gets installed. Items have `enabledByDefault` + `packs` guards — never install outside these. Reason: prevents accidental installs across different project types.
- [2026-03-22] `mergeStrategy: skip` for user-owned files (CODE_MAP, .env.example) — never overwrite user content. `overwrite_with_backup` for UKit-owned templates.
- [2026-03-22] Skills/commands are shared across Claude Code, Antigravity, and Codex via symlinks — always edit templates, never the symlinked copies.

## Active Constraints

- Never bypass `requires` dependency order in the manifest — install pipeline depends on it.
- Template variables that are missing render as empty string silently — always check variable list in manifest item before adding new `{{var}}` to a template.
- `src/core/paths.js` `buildPathConfig` is the single source of path definitions — add new paths here only, never hardcode elsewhere.

## Known Bugs & Root Causes

- [2026-03-22] Bug: `doctor` always reported `ukitStateDirExists: false`. Root cause: `buildPathConfig` was missing `ukitRoot` field; `pathConfig.ukitRoot` was `undefined`. Fix: added `ukitRoot` field to `buildPathConfig`. Watch for: any new `pathConfig.X` reference in doctor/install must be defined in `paths.js` first.

## Open Risks

- `CODE_MAP.md` is new (2026-03-22) — projects need at least one session to fill it in meaningfully. AI should proactively fill it from source on first encounter.

## Session Handoff

- Last worked on: 3-tier docs strategy + CODE_MAP, smart compact concern pending
- Next step: address docs noise / smart compact when docs grow long

## Completed Milestones

- [2026-03-22] v0.3.1 released: ukitRoot bug fix, MCP auto-registration, skill over-triggering optimization
- [2026-03-22] Docs discipline enforced: build/fix/test/brainstorm all have Document steps
- [2026-03-22] 3-tier reading strategy: PROJECT.md/MEMORY.md restructured, CODE_MAP.md added, delivery/SKILL.md updated, all 3 tools (Claude Code, Antigravity, Codex) updated
