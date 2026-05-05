# Project Status — @ngockhoale/ukit

> Living project state for AI sessions.
> Compact orientation only; source code, tests, and index artifacts remain ground truth.

## Freshness

- Last meaningful update: 2026-05-05 22:11
- Updated by: Codex
- Status confidence: high
- Stale after: 72h

If this file is stale, AI must treat it as orientation only and verify against source/index before recommending or editing.

## Snapshot

- Current focus: v1.2.1 AI-assisted UKit maintenance + small-task maintainer orchestration.
- Health: green after targeted regressions and full `yarn release:verify`.
- Branch/state: local implementation complete; not committed/tagged in this session.
- Release/version: package/runtime surfaces now point at `1.2.1`.

## Active Work

### v1.2.1 TASKS.md + small-task maintainer

- Status: prerelease-ready locally, awaiting maintainer commit/tag/push/publish decision.
- Goal: Add local-only AI task queue state plus an internal sidecar `ukit-small-task-maintainer` lane powered by optional `UKIT_SMALL_TASK_MODEL=unic-lite`, so UKit can make safe cleanup/compact/summarization/Codex context-budget decisions without changing or blocking the end-user workflow.
- Done:
  - Added `templates/docs/TASKS.md` as an AI Task Queue template with safe auto-cleanup rules.
  - Added `docs/STATUS.md` and `docs/TASKS.md` to generated gitignore handling so living local AI state stays out of normal project commits.
  - Registered `docs-tasks` in `manifests/platform.full.yaml` with `mergeStrategy: skip`; skip-strategy docs remain user-owned/uninstall-preserved.
  - Updated `next-step`, `update-status`, and `docs-quality` skills to read/clean `docs/TASKS.md` safely when relevant.
  - Routed queued-task selection to `next-step` and task cleanup/editing to `docs-quality` in source + installed helper mirrors.
  - Added `templates/.claude/ukit/.env.example` with optional `UKIT_SMALL_TASK_MODEL=unic-lite`.
  - Added `subagents.smallTaskModel` + `subagents.smallTaskAgent` + `decisionPolicy` runtime config defaults/use-cases for task cleanup, compact decisions, doc summarization, fast-vs-slow/safe-vs-risky lane hints, skill-routing/step-budget hints, Codex soft auto-compact handoffs (`UKIT_CODEX_COMPACT_TARGET=150`, preferred 120-150 lines, hard max 170), classification, small decisions, auto-triage, queue maintenance, and small reversible workspace cleanup; risky/security/release/data-loss/architecture/quality-risk work hands back to the main model. Internal `unic-lite` work is sidecar/parallel/non-blocking and must not replace or slow the user task. Claude PreCompact/reinject and OpenCode native auto/prune compaction remain enabled; Codex adds soft handoff targeting.
  - Added `templates/.npmignore` so target-project `.gitignore` rules do not accidentally strip ignored template docs from npm packages.
  - Updated install/doctor/uninstall/docs/README/package/runtime version surfaces for `1.2.1`.
- Files involved:
  - `manifests/platform.full.yaml`
  - `src/core/runtimeConfig.js`
  - `src/core/ensureGitignore.js`
  - `src/index/taskRouting.js`
  - `src/index/routeCatalog.js`
  - `templates/docs/TASKS.md`
  - `templates/.claude/agents/ukit-small-task-maintainer.md`
  - `templates/.claude/ukit/.env.example`
  - `templates/.npmignore`
  - `templates/.claude/skills/{next-step,update-status,docs-quality}/SKILL.md`
  - `templates/.claude/ukit/index/{route-task.mjs,route-catalog.mjs}`
- Verification:
  - `yarn test tests/core/runtimeConfig.test.js tests/core/ensureGitignore.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/cli/installCommand.test.js tests/cli/doctorCommand.test.js tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js` — passed: 9 files / 208 tests.
  - `yarn test tests/index/taskRouting.test.js -t "small-task maintainer"`, `yarn test tests/integration/installPipeline.test.js -t "core agent set|task-routing helper"`, and `yarn test tests/core/runtimeConfig.test.js tests/cli/doctorCommand.test.js` — passed after small-task maintainer + decision policy updates.
  - `yarn test tests/core/runtimeConfig.test.js tests/integration/installPipeline.test.js -t "runtime config|task-routing helper"` — passed after Codex compact target/env cap updates.
  - `yarn release:verify` — passed: artifact smoke 6 tests, core suite 41 files / 625 tests, local npm pack dry-run passed for `@ngockhoale/ukit@1.2.1`.
  - Package dry-run: 1,570,696 bytes, unpacked 4,896,095 bytes, 353 files.

## Current Debug Threads

None active.

## Decisions Pending

1. Whether to commit/tag/push/publish `@ngockhoale/ukit@1.2.1` now.

## Next Candidates

1. Commit/tag/publish v1.2.1
   - Why now: release gate is green and version surfaces are already `1.2.1`.
   - Expected files: current patch set only.
   - Verification: already passed `yarn release:verify`; rerun only if new edits happen.
   - Risk: package publish is irreversible for the version.
2. Add deeper automation around small-task model later
   - Why later: current release installs the small-task maintainer contract/config/routing; deeper runtime dispatch can be expanded separately.
   - Expected files: router/subagent orchestration modules and tests.
   - Verification: route/subagent tests plus release gate.
   - Risk: accidental over-delegation or using lite model for risky decisions.

## Recently Completed

- 2026-05-05 — v1.2.1 local AI task queue + internal small-task maintainer decision lane + optional `UKIT_SMALL_TASK_MODEL=unic-lite` orchestration reached release verification: targeted tests and full `yarn release:verify` passed.
- 2026-05-05 — v1.1.8 living status workflow was shipped before this patch.

## Notes for Next AI Session

- Read first: `docs/STATUS.md`, then `docs/CODE_MAP.md` only if navigation is needed.
- Avoid: treating `docs/STATUS.md` or `docs/TASKS.md` as source truth.
- Known traps: update both source route modules and installed template mirrors when changing route behavior; preserve `docs/UKIT_CODEV_PRINCIPLES.md` priority order (quality > speed/token savings) when expanding AI decision lanes.
- `templates/docs/TASKS.md` is intentionally ignored by `templates/.gitignore`; use force-add when committing that template source.
