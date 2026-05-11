# Project Status — @ngockhoale/ukit

> Living project state for AI sessions.
> Compact orientation only; source code, tests, and index artifacts remain ground truth.

## Freshness

- Last meaningful update: 2026-05-11 19:07
- Updated by: Codex
- Status confidence: high
- Stale after: 72h

If this file is stale, AI must treat it as orientation only and verify against source/index before recommending or editing.

## Snapshot

- Current focus: published patch `1.4.4` for install hygiene so a fresh `ukit install` no longer floods `git status` with `.claude/` / `.codex/` files from the shipped `.gitignore` template.
- Health: green after full local release verification, npm publish, `npm view` confirmation, and fresh registry smoke for `1.4.4`; shared docs like `docs/PROJECT.md`, `docs/MEMORY.md`, and `docs/WORKLOG.md` still remain intentionally visible to git.
- Branch/state: local `main` now includes the published `1.4.4` release work; repository push/tag finalization is the only remaining maintainer follow-through.
- Release/version: `@ngockhoale/ukit@1.4.4` is now published on npm and `latest` points to `1.4.4`.

## Active Work

- Published `1.4.4` install hygiene patch: removed source-repo-only negated patterns (`!.claude/`, `!.codex/`, and child exceptions) from `templates/.gitignore`, added install-pipeline regression coverage, bumped package/runtime/template version surfaces to `1.4.4`, and passed registry smoke from the public package.
- Pending only repository push/tag finalization; no active blocker found in release verification or registry validation.

## v1.4.2 Micro-step UX Fix Scope

- Root cause 1: route prose leaked internal context-only helper hints (`pull-indexed-context`, `resolve-context`, `mode=LITE/FULL`) into the main output, nudging models toward stop-and-wait behavior instead of quietly continuing internal orchestration.
- Root cause 2: implementation prompts could be misclassified as `code-review` when target paths contained `Review*` tokens, even when the user clearly asked to update/change/apply code.
- Root cause 3: installed agent instructions did not explicitly forbid claiming “done/applied/fixed” after read-only inspection steps.
- Root cause 4: repeated returns to the same unfinished milestone were not escalated structurally, so the route state could stay “continuation required” without clearly switching into a rescue lane.
- Fix: kept `nextActionType`, `helperHint`, and `contextMode` structured-only while suppressing user/model-facing helper leakage in source routing, installed `route-task`, and the Claude skill-router hook.
- Fix: strengthened implementation intent detection (`update|change|modify|inject|apply`), evaluated review language from raw prompt text, and added an explicit negative priority/suppression path so `code-review` does not win on implementation requests without real review wording.
- Fix: updated installed Claude/Codex guidance so implement/apply/fix requests must continue until a real edit or blocker exists, and completion language requires concrete Edit/Write evidence.
- Fix: added structured continuation rescue fields (`repeatCount`, `stuckRisk`, `rescueMode`) across source routing, installed route mirrors, Claude hook state, and reinject summaries so “same unfinished task again” escalates instead of quietly repeating.
- Fix: added compact `route-audit.json` entries for installed route-task + Claude hook routing so maintainers can inspect lane selection/rescue behavior without leaking raw prompt text.
- Fix: biased reinjected guidance toward “execute when one safe path is clear, ask only for real choices or genuine risk confirmation,” plus explicit minimal-explanation execution wording for write-debt lanes.
- Fix: refreshed package-artifact size budgets to match the intentional runtime/router growth of the execute-first + route-audit patch while keeping the one-command install artifact bounded.
- Fix: repaired the installed `route-task.mjs` continuation handoff bug (`previous` → `previousState`) and aligned the package-artifact budget assertions with the intentional routing/runtime growth of the v1.4.2 orchestration contract.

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

- `yarn test tests/index/taskRouting.test.js tests/integration/installPipeline.test.js` — passed: 2 files / 170 tests, including new coverage that `PDF-only parameter` debug prompts do **not** auto-route `pdf`, while real PDF extraction/parser prompts still do.
- `git push origin main && git push origin v1.4.2` — passed: GitHub now has commit `866c1f7` on `main` and tag `v1.4.2`.
- `npm publish` — passed: published `@ngockhoale/ukit@1.4.2`.
- `npm view @ngockhoale/ukit@1.4.2 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.2`, `latest` is `1.4.2`.
- fresh registry smoke:
  - `npm install @ngockhoale/ukit@1.4.2` in `/private/tmp/ukit-registry-smoke` — passed
  - `./node_modules/.bin/ukit install --tools=codex` — passed
  - `node .codex/ukit/index/route-task.mjs "fix route-task stopping too early after read-only step" --adapter codex` — passed: installed route helper returned a valid route summary
- `yarn test` — passed: 43 files / 696 tests.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 690 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.2`.
- Package dry-run metadata: size **1,600,218 bytes**, unpacked size **5,032,944 bytes**, file count **363**.
- `yarn test tests/index/taskRouting.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` — passed: 4 files / 221 tests.
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests.
- `yarn test` — passed: 43 files / 700 tests.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 694 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.3`.
- Package dry-run metadata: size **1,606,155 bytes**, unpacked size **5,060,283 bytes**, file count **363**.
- `npm publish` — passed: published `@ngockhoale/ukit@1.4.3`.
- `npm view @ngockhoale/ukit@1.4.3 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.3`, `latest` is `1.4.3`.
- `git push origin main && git push origin v1.4.3` — passed: GitHub now has commit `abc4c37` on `main` and tag `v1.4.3`.
- fresh registry smoke:
  - `npm install @ngockhoale/ukit@1.4.3` in `/private/tmp/ukit-registry-smoke-143` — passed
  - `../node_modules/.bin/ukit install --tools=codex` — passed
  - `node .codex/ukit/index/route-task.mjs "fix route-task stopping too early after read-only step" --adapter codex` — passed: installed route helper returned a valid route summary
- `git diff --check` — passed.
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests.
- `git diff --check` — passed.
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
- `yarn test tests/core/runtimeConfig.test.js tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 5 files / 202 tests.
- `git diff --check` — passed.
- `yarn test` — passed: 43 files / 685 tests.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 679 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.2`.
- Package dry-run metadata: size **1,590,844 bytes**, unpacked size **4,971,605 bytes**, file count **363**.

- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` — passed: 4 files / 216 tests.
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests.
- `git diff --check` — passed.
- `yarn test` — passed: 43 files / 695 tests.
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 689 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.2`.
- Package dry-run metadata: size **1,598,393 bytes**, unpacked size **5,017,750 bytes**, file count **363**.

- `yarn test tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` — passed: 2 files / 143 tests.
- `git diff --check` — passed.

- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` — passed: 4 files / 217 tests.
- `git diff --check` — passed.

## Current Debug Threads

- Resolved locally: fresh installs that copied `templates/.gitignore` into repos without an existing `.gitignore` also copied `!.claude/` / `!.codex/` exceptions meant only for the UKit source repo, which unignored large parts of the installed runtime/templates and produced massive git noise.
- Root cause/fix: remove those negated exceptions from the shipped template and lock behavior with an integration test that initializes git, runs `runInstallPipeline`, and asserts `git status --short --untracked-files=all` no longer shows `.claude/`, `.codex/`, `AGENTS.md`, `CLAUDE.md`, `docs/STATUS.md`, or `docs/TASKS.md`.

## Decisions Pending

None.

## Next Candidates

1. Decide whether additional installed docs should stay tracked or become optional
   - Why: the major `.claude/` / `.codex/` noise is fixed, but fresh empty repos still surface shared docs like `docs/PROJECT.md`, `docs/MEMORY.md`, and `docs/WORKLOG.md` by design.
2. Keep a quick fresh-repo git-status smoke in release verification for future template changes
   - Why: this failure mode came from shipped template content, so package/install smoke is the best guardrail.
3. Finalize repository release history for `1.4.4`
   - Why: npm is published and smoke-validated; remaining work is just pushing `main` and tagging `v1.4.4`.

## Recently Completed

- 2026-05-11 — Published `@ngockhoale/ukit@1.4.4`, confirmed `latest` via `npm view`, and passed fresh registry smoke in `/private/tmp/ukit-registry-smoke-144`.
- 2026-05-11 — Re-passed full local release verification for `1.4.4`: artifact smoke 6 tests, core suite 42 files / 697 tests, plus local `npm pack --dry-run --json`.
- 2026-05-11 — Bumped local package/runtime/template version surfaces from `1.4.3` to `1.4.4` for the fresh-install git-noise fix.
- 2026-05-11 — Fixed fresh-install git noise by removing shipped `.gitignore` negations that unignored `.claude/` / `.codex/` files, and added an install-pipeline regression test that initializes git and checks fresh-repo status output.
- 2026-05-11 — Narrowed the `pdf` route prompt matcher so `PDF-only parameter` debug/error text no longer auto-activates `pdf`; verified with targeted source-routing and install-pipeline tests while preserving real PDF extraction/parser routing.
- 2026-05-10 — Published `@ngockhoale/ukit@1.4.2`, pushed commit/tag to GitHub, and passed fresh registry smoke in a temp project.
- 2026-05-10 — Re-ran full `yarn test` and `yarn release:verify` after the stuck-lane rescue patch; both passed, and the local `npm pack --dry-run --json` footprint settled at 1,600,218 bytes compressed / 5,032,944 unpacked.
- 2026-05-10 — Added golden ladder coverage, compact route audit trails, and execute-first / ask-only-when-needed reinject guidance so UKit is less likely to stop and explain when a single safe implementation path is already clear.
- 2026-05-10 — Bumped the local package/runtime surfaces to `1.4.3`, refreshed package-artifact budgets, and re-passed full `yarn test` + `yarn release:verify`.
- 2026-05-10 — Published `@ngockhoale/ukit@1.4.3`, confirmed `latest` dist-tag, and passed fresh registry smoke in a temp project.
- 2026-05-10 — Added stuck-lane rescue escalation (`repeatCount`, `stuckRisk`, `rescueMode`) plus the installed route-task handoff fix so repeated unfinished prompts escalate toward finishing instead of looping.
- 2026-05-10 — Added structured `continuationState` to route summaries and shared hook state so UKit can explicitly remember when the model must keep going past helper/read-only steps.
- 2026-05-10 — Hardened anti-stop-early model guidance so `pull-indexed-context` and unresolved completion debt are treated as continuation work, not stopping points.
- 2026-05-10 — Wired the `approach-selector` sidecar ladder through source routing, installed mirrors, Claude hook state, and reinject continuity so lane + completion debt persist across turns.
- 2026-05-10 — Implemented and locally release-verified v1.4.2 to stop helper leakage, Review* misrouting, and read-only completion claims that caused repeated micro-prompts.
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
