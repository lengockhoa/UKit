# Project Status — @ngockhoale/ukit

> Living project state for AI sessions.
> Compact orientation only; source code, tests, and index artifacts remain ground truth.

## Freshness

- Last meaningful update: 2026-05-09 00:00
- Updated by: Claude
- Status confidence: high
- Stale after: 72h

If this file is stale, AI must treat it as orientation only and verify against source/index before recommending or editing.

## Snapshot

- Current focus: TASKS.md cleanup queue is complete and v1.4.1 is locally release-verified.
- Health: green after Batch 8 targeted verification, `git diff --check`, full `yarn test`, and `yarn release:verify`.
- Branch/state: local working tree contains the completed cleanup and patch bump; not pushed/published in this session.
- Release/version: package/runtime/template surfaces point at `1.4.1`; npm registry status was not changed.

## Active Work

None active after completing the TASKS.md cleanup queue.

## v1.4.1 Cleanup Scope

- Completed remaining P3 cleanup/DRY tasks from `docs/TASKS.md`.
- Removed dead memory search scoring from `src/core/memory/store.js`; active memory retrieval remains in `src/core/memory/retrieval.js`.
- Shared test-file detection through `src/index/paths.js`, parent cleanup through `src/core/fileOps.js`, and output/compact line dedupe through `src/core/token/index.js`.
- Reused shared `escapeRegExp` in git hooks and made `frontend-design` implementation lanes explicitly delegatable with test coverage.
- Applied patch bump to `1.4.1` locally.

## v1.4.0 Adaptive Autonomy Scope

- Added runtime `autonomy.level` config with `conservative`, `balanced`, and `free-run` modes, plus verification/delegation toggles.
- Added LITE/FULL route metadata while preserving existing task types.
- Made verification policy autonomy-aware: balanced preserves current behavior, conservative avoids fallback auto-runs, and free-run can auto-run local/reversible fallback verification.
- Made delegation recommendations autonomy-aware while preserving safety rails for release, security, data-loss, architecture, and deep reasoning risks.
- Synced installed helper templates and hook policy with source routing/verification behavior.

## v1.3.1 Fix Scope

- Root cause: install planning treated manifest item `gitignore-root` as a mandatory packaged template and crashed before `ensureGitignore()` could recover when the global npm artifact lacked `templates/.gitignore`.
- Fix: `buildInstallPlan()` now uses a small built-in root `.gitignore` fallback only for the optional `gitignore-root` item when its source file is missing; all other missing manifest templates still fail loudly.
- Added a regression test that copies `templates/`, deletes `.gitignore`, runs `runInstallPipeline()`, and verifies install still writes core files plus a safe `.gitignore` with UKit entries.

## v1.3.0 Implemented Scope

- Added internal Safe Patch Protocol helpers: `text-profile.mjs`, `safe-patch-core.mjs`, `anchor-search.mjs`, `safe-patch.mjs`, `stale-spec-check.mjs`, and `pre-edit-backup.mjs`.
- Wired Claude `Edit|Write` hooks as `protect-files` → `stale-spec-guard` → `pre-edit-backup` → `skill-router`.
- Added stale/ambiguous `old_string` detection for risky shared edits and blocked whole-file `Write` to existing shared-risk runtime files.
- Added byte-first UTF-8/BOM/newline text profile handling and helper-mediated safe patching that preserves BOM/no-BOM, LF/CRLF, Vietnamese/CJK/emoji text.
- Extended shared-risk classification to installed runtime paths such as `.claude/hooks/**`, `.claude/ukit/**`, and `.codex/**`.
- Added internal `editGuard=anchor-required` route hint for shared-risk edit targets.
- Added post-edit delta verification for backed-up shared-risk edits, including after-hash manifest entries and broad rewrite blocking against configured hunk/changed-line budgets.
- Added Safe Patch backup retention and bounded delta fallback so old dated rollback folders are pruned safely and very large diffs avoid unbounded LCS memory use.
- Added `safePatch` runtime config defaults and Vietnamese `_help` in `.ukit/storage/config.json`.
- Updated README/Codex/Claude/AGENTS docs to keep Safe Patch internal and preserve the `ukit install` end-user workflow.

## Verification

- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 4 tests.
- `bash -n templates/.claude/hooks/*.sh && bash -n .claude/hooks/*.sh` — passed.
- `yarn test tests/hooks/safePatchProtocol.test.js tests/core/runtimeConfig.test.js tests/index/taskRouting.test.js tests/index/impactCatalog.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js` — passed: 6 files / 188 tests.
- `yarn test tests/core/runtimeConfig.test.js tests/core/ensureGitignore.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/index/impactCatalog.test.js tests/cli/installCommand.test.js tests/cli/doctorCommand.test.js tests/cli/statusCommand.test.js tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js tests/hooks/safePatchProtocol.test.js` — passed: 12 files / 219 tests.
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests.
- `yarn test tests/core/runtimeConfig.test.js tests/hooks/safePatchProtocol.test.js` — passed: 2 files / 12 tests.
- `yarn test tests/core/runtimeConfig.test.js tests/hooks/safePatchProtocol.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 5 files / 165 tests.
- `bash -n templates/.claude/hooks/*.sh && bash -n .claude/hooks/*.sh` — passed.
- `git diff --check` — passed.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 635 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.3.0`.
- Package dry-run metadata: size **1,585,161 bytes**, unpacked size **4,948,807 bytes**, file count **362**.
- `yarn test tests/integration/installPipeline.test.js -t "optional packaged .gitignore"` — passed: 1 regression test.
- `yarn test tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js tests/core/ensureGitignore.test.js tests/manifest/validateManifest.test.js tests/cli/statusCommand.test.js tests/cli/installCommand.test.js tests/cli/index.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js` — passed: 9 files / 205 tests.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 636 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.3.1`.
- Package dry-run metadata: size **1,585,527 bytes**, unpacked size **4,949,968 bytes**, file count **362**.
- `npm view @ngockhoale/ukit@1.3.1 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.3.1`, `latest` is `1.3.1`.
- Registry smoke: installed `@ngockhoale/ukit@1.3.1` into a temp global prefix and ran `ukit install --tools=codex` in a temp project — passed; installed artifact still has `templates/.npmignore` instead of `templates/.gitignore`, and the fallback created a safe target `.gitignore`.
- `yarn test tests/core/runtimeConfig.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` — passed: targeted Adaptive Autonomy tests, 53 tests.
- `yarn test tests/cli/index.test.js tests/cli/installCommand.test.js tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js tests/integration/installPipeline.test.js tests/index/indexing.test.js` — passed: CLI/install/index regression coverage, 221 tests.
- `git diff --check` — passed.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 647 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.0`.
- Package dry-run metadata: size **1,588,035 bytes**, unpacked size **4,958,155 bytes**, file count **362**.
- `npm view @ngockhoale/ukit@1.4.0 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.0`, `latest` is `1.4.0`.
- Registry smoke: installed `@ngockhoale/ukit@1.4.0` into a temp global prefix and ran `ukit install --tools=codex` in a temp project — passed; `ukit --version` returned `ukit 1.4.0`.
- `yarn test tests/core/memoryRetrieval.test.js tests/cli/memoryCommand.test.js tests/core/tokenPipeline.test.js tests/core/outputCompression.test.js tests/core/compactThreshold.test.js tests/cli/install-prune.test.js tests/cli/installCommand.test.js tests/integration/installPipeline.test.js tests/core/uninstall.test.js tests/cli/uninstall.test.js tests/core/router.test.js tests/index/taskRouting.test.js tests/index/indexing.test.js tests/index/impactContext.test.js tests/index/routeCatalog.test.js tests/core/runtimeConfig.test.js tests/core/ensureGitignore.test.js tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js` — passed: 19 files / 365 tests.
- `git diff --check` — passed.
- `yarn test` — passed: 43 files / 683 tests.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 677 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.1`.

## Current Debug Threads

None active.

## Decisions Pending

None.

## Next Candidates

1. Publish or tag v1.4.1 if desired
   - Why: local package and release verification are complete, but this session did not push or publish.
   - Verification: registry smoke after publish.
2. Monitor Adaptive Autonomy feedback
   - Why: free-run/conservative policy changes are intentionally bounded but affect workflow feel.
   - Verification: check real install/routing behavior before widening autonomy further.
3. Consider future Safe Patch hardening
   - Why later: current Safe Patch coverage is stable; avoid mixing deeper edit-guard changes into the autonomy release.

## Recently Completed

- 2026-05-09 — Completed TASKS.md cleanup queue and locally release-verified v1.4.1.
- 2026-05-09 — Implemented and release-verified UKit v1.4.0 Adaptive Autonomy locally.
- 2026-05-06 — Fixed global `ukit install` resilience for missing optional packaged `templates/.gitignore` and verified v1.3.1 locally.
- 2026-05-06 — Added Safe Patch backup retention and bounded diff fallback after release-review notes.
- 2026-05-06 — Continued v1.3.0 Safe Patch Protocol with post-edit delta hardening after the initial release-ready commit.
- 2026-05-06 — Implemented v1.3.0 Safe Patch Protocol and completed full release verification locally.
- 2026-05-06 — Imported Update Helper safe patch research into `docs/research/2026-05-06_update-helper-safe-patch-ideas.md` and promoted the scope from v1.2.3 idea to v1.3.0 upgrade.
- 2026-05-05 — v1.2.2 config.json-only runtime tuning + Vietnamese help reached release verification before the Safe Patch upgrade.

## Notes for Next AI Session

- Read first: `docs/STATUS.md`, then `docs/CODE_MAP.md` only if navigation is needed.
- Avoid: treating `docs/STATUS.md` or `docs/TASKS.md` as source truth.
- Known traps: update both source route modules and installed template mirrors when changing route behavior; preserve `docs/UKIT_CODEV_PRINCIPLES.md` priority order (quality > speed/token savings) when expanding AI decision lanes.
- `templates/docs/TASKS.md` is intentionally ignored by `templates/.gitignore`; use force-add when committing that template source.
