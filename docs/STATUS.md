# Project Status — @ngockhoale/ukit

> Living project state for AI sessions.
> Compact orientation only; source code, tests, and index artifacts remain ground truth.

## Freshness

- Last meaningful update: 2026-05-05 18:15
- Updated by: Codex
- Status confidence: high
- Stale after: 72h

If this file is stale, AI must treat it as orientation only and verify against source/index before recommending or editing.

## Snapshot

- Current focus: v1.1.8 living status workflow (`docs/STATUS.md`, `next-step`, `update-status`).
- Health: green after pre-release hardening, targeted regressions, and fresh `yarn release:verify`.
- Branch/state: local implementation in progress.
- Release/version: `1.1.8` pre-release gate passed locally.

## Active Work

### v1.1.8 living status workflow

- Status: done
- Goal: Add a compact project status layer that improves session continuity without adding user-facing commands.
- Done:
  - Added `templates/docs/STATUS.md` baseline.
  - Added `next-step` and `update-status` skills.
  - Registered status doc/skills in `manifests/platform.full.yaml` with skip semantics for the living doc.
  - Added routing intent precedence so concrete debug/implementation/review prompts beat global next-step prompts.
  - Added route/install regression tests for open-ended status, handoff updates, concrete debug edge cases, docs-specific edits, incidental docs targets, and missing `docs/STATUS.md` install warnings.
  - Fixed pre-release drift where `ukit install` reported `docs/STATUS.md` as baseline but did not include it in missing-doc checks.
  - Hardened routing so explicit `STATUS.md` state updates are not hijacked by incidental docs targets, while concrete `STATUS.md` template/wording edits stay on `docs-quality`.
- Remaining:
  - Commit/tag/push/publish if requested.
- Files involved:
  - `src/index/taskRouting.js`
  - `src/index/routeCatalog.js`
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/ukit/index/route-catalog.mjs`
  - `templates/docs/STATUS.md`
  - `templates/.claude/skills/next-step/SKILL.md`
  - `templates/.claude/skills/update-status/SKILL.md`
  - `manifests/platform.full.yaml`
- Verification:
  - `yarn test tests/index/taskRouting.test.js` — passed.
  - `yarn test tests/index/routeCatalog.test.js tests/manifest/validateManifest.test.js` — passed.
  - targeted install/routing subset — passed.
  - CLI/status/doctor/memory/uninstall targeted suite — passed.
  - targeted pre-release regression lane — passed: 11 tests.
  - `yarn release:verify` — passed: artifact smoke 6 tests, core suite 40 files / 617 tests, local npm pack dry-run passed for `@ngockhoale/ukit@1.1.8`.
  - Package dry-run: 1,560,856 bytes, unpacked 4,856,856 bytes, 350 files.
- Next action: commit/tag/push/publish only if the maintainer wants to release now.

## Current Debug Threads

None active.

## Decisions Pending

None currently blocking.

## Next Candidates

1. Complete v1.1.8 release readiness
   - Why now: source/template/routing/status surfaces are changed and version bumped.
   - Expected files: release docs, package metadata, runtime config, tests.
   - Verification: targeted CLI/install tests, `yarn release:verify`.
   - Risk: template/source route-task drift or status workflow over-routing concrete prompts.

## Recently Completed

- 2026-05-05 — v1.1.8 status workflow reached pre-release verification: targeted regressions passed and fresh `yarn release:verify` passed.

## Notes for Next AI Session

- Read first: `docs/STATUS.md`, then `docs/CODE_MAP.md` only if navigation is needed.
- Avoid: treating `docs/STATUS.md` as source truth or using `next-step` as primary for concrete debug/implementation/review tasks.
- Known traps: update both source route modules and installed template mirrors when changing route behavior.

## Future Candidate: Task Context Files

v1.2 candidate: task-scoped `docs/context/<slug>.md` files for granular bug/feature context. Keep this out of v1.1.8 scope unless a project already uses that folder.
