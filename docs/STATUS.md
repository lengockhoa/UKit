# Project Status — @ngockhoale/ukit

> Living project state for AI sessions.
> Compact orientation only; source code, tests, and index artifacts remain ground truth.

## Freshness

- Last meaningful update: 2026-05-05 22:48
- Updated by: Codex
- Status confidence: high
- Stale after: 72h

If this file is stale, AI must treat it as orientation only and verify against source/index before recommending or editing.

## Snapshot

- Current focus: v1.2.2 ready for release.
- Health: green after targeted regressions and full `yarn release:verify`.
- Branch/state: local v1.2.2 implementation complete; commit/tag/publish still pending.
- Release/version: package/runtime/template surfaces point at `1.2.2`.

## Active Work

None active after v1.2.2 release verification; only maintainer release actions remain.

## v1.2.2 Completed Scope

- Runtime config is now config-file only: `.ukit/storage/config.json` is the single source for model/compact tuning.
- Removed the shipped `.claude/ukit/.env.example` runtime config surface and stopped reading `.claude/ukit/.env` overrides from `src/core/runtimeConfig.js`.
- Added full Vietnamese `_help` guidance inside `templates/ukit/storage/config.json` so Vietnamese end users can safely tune behavior without memorizing env vars.
- Set Codex Desktop compact budget default to `100000` tokens, with soft handoff target `150` lines, recommended `120-150`, hard max `170` lines.
- Kept `subagents.smallTaskModel = "unic-lite"` and `ukit-small-task-maintainer` as an internal sidecar/parallel/non-blocking decision lane.
- Preserved existing compact behavior for Claude PreCompact/reinject and OpenCode native auto/prune compaction; Codex remains soft-handoff based because the desktop app cannot be forcibly compacted by UKit without an exposed app API/hook.
- Updated Codex/Claude/AGENTS/README/CHANGELOG/test/package surfaces for config-only runtime tuning and v1.2.2.

## Verification

- `yarn test tests/integration/installPipeline.test.js -t "core agent set|task-routing helper" && yarn test tests/integration/packageArtifact.test.js` — passed: install focused 2 tests, package artifact 6 tests.
- `yarn test tests/core/runtimeConfig.test.js tests/core/ensureGitignore.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/cli/installCommand.test.js tests/cli/doctorCommand.test.js tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js` — passed: 10 files / 238 tests.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 41 files / 623 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.2.2`.
- Package dry-run metadata: size **1,571,576 bytes**, unpacked size **4,901,417 bytes**, file count **352**.

## Current Debug Threads

None active.

## Decisions Pending

1. Whether to commit/tag/push/publish `@ngockhoale/ukit@1.2.2` now.

## Next Candidates

1. Commit/tag/publish v1.2.2
   - Why now: release gate is green and version surfaces are already `1.2.2`.
   - Expected files: current v1.2.2 config-only runtime patch set only.
   - Verification: already passed `yarn release:verify`; rerun only if new edits happen.
   - Risk: package publish is irreversible for the version.
2. Add deeper automation around small-task model later
   - Why later: current release installs the small-task maintainer contract/config/routing; deeper runtime dispatch can be expanded separately.
   - Expected files: router/subagent orchestration modules and tests.
   - Verification: route/subagent tests plus release gate.
   - Risk: accidental over-delegation or using lite model for risky decisions.

## Recently Completed

- 2026-05-05 — v1.2.2 config.json-only runtime tuning + Vietnamese help reached release verification: targeted tests and full `yarn release:verify` passed.
- 2026-05-05 — v1.2.1 local AI task queue + internal small-task maintainer decision lane + optional `subagents.smallTaskModel=unic-lite` orchestration was published before this patch.
- 2026-05-05 — v1.1.8 living status workflow was shipped before this patch.

## Notes for Next AI Session

- Read first: `docs/STATUS.md`, then `docs/CODE_MAP.md` only if navigation is needed.
- Avoid: treating `docs/STATUS.md` or `docs/TASKS.md` as source truth.
- Known traps: update both source route modules and installed template mirrors when changing route behavior; preserve `docs/UKIT_CODEV_PRINCIPLES.md` priority order (quality > speed/token savings) when expanding AI decision lanes.
- `templates/docs/TASKS.md` is intentionally ignored by `templates/.gitignore`; use force-add when committing that template source.
