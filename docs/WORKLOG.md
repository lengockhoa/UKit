# Worklog

Track session-level execution details.

## 2026-05-28 — Restructured AI_HANDOFF to folder + token budget + bugfix for v1.5.3

**Action**: Restructured single-file handoff into folder-based architecture with per-task isolation and auto-compact guard.

**Why this mattered**:
- Single `docs/AI_HANDOFF.md` was growing to 1400+ lines, wasting tokens on every AI read.
- No isolation between tasks — AI had to read entire backlog to implement one task.
- No code-level guard against handoff bloat; relied on behavioral rules only.
- `$(pwd)` literal was creating spurious directory when shell expansion failed.

**Changes applied**:
- Restructured `docs/AI_HANDOFF.md` → `docs/AI_HANDOFF/` folder: ACTIVE.md, RULES.md, PLAN.md, INDEX.md, HISTORY.md, tasks/, archive/.
- Each task is an isolated file in `tasks/TASK-xxx.md` — AI reads only the task it implements.
- Added `checkHandoffBudget()` in `taskRouting.js` — auto-warns when handoff exceeds 200 lines total or 80 lines per file.
- Added token budget rules in RULES.md: read order, file limits, auto-compact trigger.
- Updated manifest `platform.full.yaml` to install folder instead of single file.
- Updated `install.js`, `doctor.js`, `uninstall.js`, `taskRouting.js` for new path.
- Updated Safe Patch `post-edit-verify.mjs` to match `docs/AI_HANDOFF/` prefix (both template + local mirror).
- Fixed `$(pwd)` → `$PWD` in `skill-router.sh` and `verification-guard.sh` (template + local + installed).
- Deleted spurious `$(pwd)/` directory.
- Updated all test references (43 test files, 707 tests).

**Verification**:
- `yarn test` — 707/707 pass, 43 test files.
- `yarn release:verify` — all release checks passed.

## 2026-05-28 — Implemented handoff standardization for UKit v1.5.2

**Action**: Designed and implemented the first-class handoff workflow plus Safe Patch unblock for handoff authoring.

**Why this mattered**:
- Human brainstorming / idea dumps should auto-capture into a structured handoff that fast/less-smart AI can execute safely.
- Safe Patch was blocking normal `docs/AI_HANDOFF.md` authoring because large multi-hunk handoff edits exceeded delta budget.
- `ukit:handoff` prompts needed their own routing intent so they don't fall into generic `update-status` / `next-step`.

**Changes applied**:
- Added `intentMode: handoff` and `handoffFile` field to source route summary in `src/index/taskRouting.js`.
- Added `hasHandoffSignal()` matcher for English + Vietnamese handoff prompt detection.
- Synced handoff routing to template/local mirror route-task helpers.
- Made Safe Patch advisory for large `docs/AI_HANDOFF.md` authoring deltas in `post-edit-verify.mjs`.
- Added failing routing tests for explicit handoff/brainstorm-to-task prompts.
- Updated installed `next-step` skill to read `docs/AI_HANDOFF.md` first for handoff prompts.
- Made `templates/docs/AI_HANDOFF.md` a concise generic lifecycle template.
- Added changelog entry for 1.5.2.

**Verification**:
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 12 tests.
- `yarn test tests/index/taskRouting.test.js -t "explicit handoff"` — passed.
- `yarn test tests/index/taskRouting.test.js` — passed: 48 tests.
- `node .claude/ukit/index/route-task.mjs "ukit:handoff" --adapter codex` — returned valid handoff route.
- `git diff --check` — passed.

**Outcome**:
- Patch `1.5.2` handoff cycle is implementable: `ukit:handoff` routes correctly, handoff authoring no longer blocked, template is generic, route mirrors and skills synced.
- Remaining: bump version surfaces, `yarn release:verify`, then tag/push/publish.

---
## 2026-05-11 — Bumped verified local patch candidate to 1.4.4

**Action**: Promoted the fresh-install git-noise fix into the next local patch candidate so the repo is ready for maintainer review/release work.

**Changes applied**:
- removed source-repo-only `.gitignore` negations from the shipped install template so fresh installs stop surfacing `.claude/` / `.codex/` changes
- added an install-pipeline regression test that initializes git and checks fresh-repo status output after `runInstallPipeline`
- bumped package/runtime/template version surfaces from `1.4.3` to `1.4.4`

**Verification**:
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 697 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.4`
- package dry-run metadata: size **1,606,534 bytes**, unpacked size **5,060,885 bytes**, file count **363**
- `git diff --check` — passed

**Outcome**:
- the repo now carries a verified local `1.4.4` patch candidate for the fresh-install git-noise fix

## 2026-05-11 — Published UKit v1.4.4 and passed registry smoke

**Action**: Published the fresh-install git-noise patch as `@ngockhoale/ukit@1.4.4` after local release verification, then validated the package from the public registry in a fresh temp project.

**Changes applied**:
- published `@ngockhoale/ukit@1.4.4` to npm
- verified the npm dist-tag moved `latest` to `1.4.4`
- ran fresh registry smoke in `/private/tmp/ukit-registry-smoke-144` using the published package, installed Codex tooling, and exercised the installed route helper on the git-noise fix prompt

**Verification**:
- `npm publish` — passed: `@ngockhoale/ukit@1.4.4`
- `npm view @ngockhoale/ukit@1.4.4 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.4`, `latest` = `1.4.4`
- `npm install @ngockhoale/ukit@1.4.4` in `/private/tmp/ukit-registry-smoke-144` — passed
- `./node_modules/.bin/ukit install --tools=codex` — passed
- `node .codex/ukit/index/route-task.mjs "fix fresh install git status noise after ukit install" --adapter codex` — passed

**Outcome**:
- `1.4.4` is now published and smoke-validated from the registry; only repository push/tag finalization remains

## 2026-05-10 — Bumped verified local patch candidate to 1.4.3

**Action**: Promoted the newly verified orchestration fixes from a working patch into a clean local patch-version bump so the repo is ready for the next maintainer release lane.

**Changes applied**:
- bumped package/runtime/template version surfaces from `1.4.2` to `1.4.3`
- refreshed package-artifact smoke budgets to fit the intentional route-audit / execute-first guidance growth without weakening the install-size guardrail
- re-ran artifact smoke, full suite, and release verification after the bump

**Verification**:
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests
- `yarn test` — passed: 43 files / 700 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 694 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.3`
- `git diff --check` — passed

**Outcome**:
- the repo now carries a verified local `1.4.3` patch candidate, while the published npm release remains `1.4.2` until maintainer publish/tag work is executed

## 2026-05-10 — Published UKit v1.4.3 and passed registry smoke

**Action**: Completed the publish lane for `1.4.3` after the execute-first routing and route-audit patch was fully verified locally.

**Changes applied**:
- published `@ngockhoale/ukit@1.4.3` to npm
- verified the npm dist-tag moved `latest` to `1.4.3`
- ran fresh registry smoke in `/private/tmp/ukit-registry-smoke-143` using the published package, installed Codex tooling, and exercised the installed route helper

**Verification**:
- `npm publish` — passed: `@ngockhoale/ukit@1.4.3`
- `npm view @ngockhoale/ukit@1.4.3 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.3`, `latest` = `1.4.3`
- `npm install @ngockhoale/ukit@1.4.3` in `/private/tmp/ukit-registry-smoke-143` — passed
- `../node_modules/.bin/ukit install --tools=codex` — passed
- `node .codex/ukit/index/route-task.mjs "fix route-task stopping too early after read-only step" --adapter codex` — passed

**Outcome**:
- `1.4.3` is now published and smoke-validated from the registry; only repository commit/tag/push finalization remains

## 2026-05-10 — Finalized GitHub release state for v1.4.3

**Action**: Matched the published npm patch with repository release history by committing the verified release content and pushing both `main` and tag `v1.4.3`.

**Verification**:
- `git push origin main` — passed
- `git push origin v1.4.3` — passed

**Outcome**:
- GitHub and npm now both reflect the same shipped `1.4.3` patch

## 2026-05-10 — Added execute-first orchestration guardrails and compact route audit coverage

**Action**: Continued the orchestration hardening pass so UKit now favors execute-first behavior when one safe path is clear, asks only when a real user decision is needed, and records compact route-audit evidence for routing/rescue decisions.

**Changes applied**:
- added golden execution-ladder coverage for the new rung-selection contract, including an execute-first imperative case and safer adjacent-rung bias expectations
- fixed routing edge cases that previously misread `login` as a debug signal, treated review prose containing “change” like an implementation command, or overcommitted targetless direct-edit prompts to `tiny-fix`
- added compact hook + installed route-task audit assertions so `.ukit/storage/cache/route-audit.json` captures execution mode / rescue state without storing raw prompt text
- strengthened reinjected guidance with execute-first wording and an explicit “ask only for real choices or risk confirmation” rule

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` — passed: 4 files / 221 tests

**Outcome**:
- UKit now has both routing-side and reinjected-guidance-side protection against the “explain first, stop early, ask again” failure mode, while still preserving user confirmation when there are multiple real options or genuine risk decisions to make.

## 2026-05-10 — Finished v1.4.2 stuck-lane rescue hardening

**Action**: Continued the anti-micro-step patch and finished the “same unfinished task comes back again” rescue lane so UKit escalates repeated partial routes instead of stalling in tiny increments.

**Changes applied**:
- added structured continuation rescue fields (`repeatCount`, `stuckRisk`, `rescueMode`) to source routing, installed `route-task`, Claude hook state, and reinject continuity output
- surfaced rescue guidance in reinjected context so repeated unfinished milestones explicitly push the model to finish the current bounded milestone before widening analysis
- fixed the installed `templates/.claude/ukit/index/route-task.mjs` handoff bug where `previous` was referenced instead of `previousState`
- updated package-artifact smoke thresholds narrowly to reflect the intentional orchestration/runtime growth introduced by the new rescue contract

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` — passed: 4 files / 217 tests
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests
- `git diff --check` — passed
- `yarn test` — passed: 43 files / 696 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 690 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.2`
- package dry-run metadata: size **1,600,218 bytes**, unpacked size **5,032,944 bytes**, file count **363**

**Outcome**:
- the current v1.4.2 patch no longer just remembers “continuation required”; it now detects repeated unfinished returns and escalates into an explicit rescue mode aimed at getting the model to actually finish the active milestone
- local release verification is green again after the rescue patch, so this lane is ready for maintainer publish/tag work if desired

## 2026-05-10 — Published UKit v1.4.2 and passed registry smoke

**Action**: Completed the maintainer release lane for v1.4.2 by tagging, pushing, publishing to npm, and validating the shipped package from the registry in a fresh temp project.

**Changes applied**:
- added a durable architecture-memory note for the execution-contract ladder decision before publish
- amended the local release commit, moved tag `v1.4.2` onto commit `866c1f7`, then pushed `main` and the tag to GitHub
- published `@ngockhoale/ukit@1.4.2` to npm
- performed a fresh registry smoke install in `/private/tmp/ukit-registry-smoke`, ran `ukit install --tools=codex`, and exercised the installed route helper

**Verification**:
- `git push origin main && git push origin v1.4.2` — passed
- `npm publish` — passed: `@ngockhoale/ukit@1.4.2`
- `npm view @ngockhoale/ukit@1.4.2 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.2`, `latest` = `1.4.2`
- `npm install @ngockhoale/ukit@1.4.2` in `/private/tmp/ukit-registry-smoke` — passed
- `./node_modules/.bin/ukit install --tools=codex` — passed
- `node .codex/ukit/index/route-task.mjs "fix route-task stopping too early after read-only step" --adapter codex` — passed

**Outcome**:
- v1.4.2 is no longer just locally verified; it is now pushed, tagged, published, and smoke-validated from the public registry

## 2026-05-10 — Implemented UKit v1.4.2 micro-step UX fix

**Action**: Patched the routed agent flow so a tiny implementation request no longer gets nudged into “read a little, stop, wait for another prompt” behavior.

**Changes applied**:
- removed user/model-facing leakage of context-only helper prose (`pull-indexed-context`, `resolve-context`, `mode=LITE/FULL`) while preserving structured internal route state
- fixed implementation-vs-review routing so `Review*` path tokens do not hijack implementation prompts into `code-review`
- added explicit installed Claude/Codex execution-contract rules forbidding “done/applied/fixed” claims after read-only inspection alone
- bumped package/runtime/template surfaces to `1.4.2`
- adjusted packed-artifact unpacked-size threshold to fit the small instruction growth without cutting quality guidance

**Verification**:
- `yarn test tests/core/runtimeConfig.test.js tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 5 files / 202 tests
- `git diff --check` — passed
- `yarn test` — passed: 43 files / 685 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 679 tests, local npm pack dry-run passed for `@ngockhoale/ukit@1.4.2`
- package dry-run metadata: size **1,590,844 bytes**, unpacked size **4,971,605 bytes**, file count **363**

**Outcome**:
- v1.4.2 is locally release-ready and directly targets the user pain where a trivial change could require 4 prompts instead of one uninterrupted implementation pass.

## 2026-05-09 — Completed TASKS.md Batch 6 P2 performance and resource cleanup

**Action**: Finished the Batch 6 P2 performance/resource/correctness edge tasks from `docs/TASKS.md`.

**Changes applied**:
- bounded forced-anchor output/compact lines with hard-cap truncation
- made raw output recovery filenames collision-resistant while preserving readable slugs
- verified recovery hints survive tight summaries after multiple line removals
- normalized metadata removal targets once and trimmed tracked paths before matching
- resolved package-style `tsconfig.json` extends from `node_modules` for alias indexing
- deduped impact callers by file/symbol and removed changed-file self-caller noise
- added bounded cache insertion for query, related-test, and alias-context caches

**Verification**:
- `yarn test tests/core/outputCompression.test.js tests/core/compactThreshold.test.js` — passed: 22 tests
- `yarn test tests/cli/install-prune.test.js tests/integration/installPipeline.test.js` — passed: 128 tests
- `yarn test tests/index/indexing.test.js` — passed: 66 tests
- `yarn test tests/index/impactContext.test.js tests/index/impactCatalog.test.js` — passed: 9 tests
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/cli/indexTools.test.js` — passed: 91 tests

**Outcome**:
- Batch 6 is complete and verified; Batch 7 cleanup/DRY remains next in `docs/TASKS.md`.

---

## 2026-05-09 — Completed TASKS.md Batch 5 P2 data-safety cleanup

**Action**: Finished the Batch 5 P2 error-handling and data-safety fixes from `docs/TASKS.md`.

**Changes applied**:
- made `readJsonIfExists()` only swallow missing files and adjusted invalid JSON callers/tests
- surfaced invalid runtime config diagnostics while falling back safely
- fixed exact `.gitignore` entry detection and memory hygiene config normalization
- hardened uninstall invalid metadata handling plus safe deepest-first parent cleanup
- repaired git hook partial managed blocks without breaking reinstall idempotency
- added degraded route handling for unreadable index artifacts without crashing task classification

**Verification**:
- `yarn test tests/core/runtimeConfig.test.js tests/core/memoryRetrieval.test.js tests/integration/installPipeline.test.js` — passed: 142 tests
- `yarn test tests/core/runtimeConfig.test.js tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js` — passed: 11 tests
- `yarn test tests/core/ensureGitignore.test.js` — passed: 16 tests
- `yarn test tests/core/uninstall.test.js tests/cli/uninstall.test.js` — passed: 40 tests
- `yarn test tests/index/gitHooks.test.js` — passed: 5 tests
- `yarn test tests/index/taskRouting.test.js` — passed: 34 tests

**Outcome**:
- Batch 5 is complete and verified; Batch 6 remains next in `docs/TASKS.md`.

## 2026-05-09 — Implemented UKit v1.4.0 Adaptive Autonomy

**Action**: Promoted the autonomy-rule synthesis into a full UKit v1.4.0 local release while keeping `ukit install` as the human-facing workflow.

**Changes applied**:
- added runtime `autonomy.level` config with `conservative`, `balanced`, and `free-run` levels plus verification/delegation toggles
- added LITE/FULL route metadata mapped from existing task complexity without replacing the task type system
- made verification and delegation policy autonomy-aware while preserving destructive/release/security/business-logic safety rails
- synced source routing/verification behavior into installed helper templates and Claude hook policy
- bumped package/runtime/template/test surfaces to `1.4.0`
- updated changelog, CLAUDE/Codex/runtime docs, package artifact budget, and targeted tests

**Verification**:
- `yarn test tests/core/runtimeConfig.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` — passed: targeted Adaptive Autonomy tests, 53 tests
- `yarn test tests/cli/index.test.js tests/cli/installCommand.test.js tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js tests/integration/installPipeline.test.js tests/index/indexing.test.js` — passed: CLI/install/index regression coverage, 221 tests
- `git diff --check` — passed
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 647 tests, local npm pack dry-run passed for `@ngockhoale/ukit@1.4.0`
- package dry-run metadata: size **1,588,035 bytes**, unpacked size **4,958,155 bytes**, file count **362**

**Outcome**:
- v1.4.0 Adaptive Autonomy was committed as `af19aa0`, pushed to `origin/main`, published to npm as `@ngockhoale/ukit@1.4.0`, and verified from the registry.
- `npm view @ngockhoale/ukit@1.4.0 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.0`, latest `1.4.0`
- registry smoke installed `@ngockhoale/ukit@1.4.0` into a temp global prefix, ran `ukit install --tools=codex` in a temp project, and confirmed `ukit --version` returned `ukit 1.4.0`.

## 2026-05-06 — Fixed global install .gitignore artifact resilience

**Action**: Investigated a reported `ukit install` failure after `npm install -g @ngockhoale/ukit@1.3.0` where the global package lacked `templates/.gitignore` and install crashed with `ENOENT`.

**Changes applied**:
- added a narrow built-in `.gitignore` fallback for the optional `gitignore-root` manifest item when its packaged source is missing
- kept all other missing manifest template sources as hard failures
- added an install-pipeline regression test that deletes `templates/.gitignore` from a copied template root and verifies install still completes
- bumped package/runtime/template/test surfaces to `1.3.1`

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "optional packaged .gitignore"` — passed: 1 regression test
- `yarn test tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js tests/core/ensureGitignore.test.js tests/manifest/validateManifest.test.js tests/cli/statusCommand.test.js tests/cli/installCommand.test.js tests/cli/index.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js` — passed: 9 files / 205 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 636 tests, local npm pack dry-run passed for `@ngockhoale/ukit@1.3.1`
- package dry-run metadata: size **1,585,527 bytes**, unpacked size **4,949,968 bytes**, file count **362**
- `npm view @ngockhoale/ukit@1.3.1 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.3.1`, latest `1.3.1`
- registry smoke installed `@ngockhoale/ukit@1.3.1` into a temp global prefix and ran `ukit install --tools=codex` in a temp project — passed; artifact still exposes the template as `templates/.npmignore`, and fallback wrote the target `.gitignore`

**Outcome**:
- v1.3.1 was committed, tagged, pushed, published to npm, and verified from the registry.

## 2026-05-06 — Added Safe Patch backup retention and bounded diff fallback

**Action**: Addressed release-review notes around backup growth, post-edit diff scalability, and intentional strict template handling.

**Changes applied**:
- added `safePatch.backupRetentionDays` default/validation/config help with a 30-day default
- pruned only dated `.ukit/storage/backups/YYYY-MM-DD` folders older than retention during risky pre-edit backup
- added `safePatch.deltaMaxDiffCells` default/validation/config help with a bounded fallback when LCS diff would allocate too much memory
- documented that `templates/**` strict shared-risk handling is intentional because templates become installed runtime behavior
- added tests for runtime config validation, backup pruning, and bounded diff fallback

**Verification**:
- `yarn test tests/core/runtimeConfig.test.js tests/hooks/safePatchProtocol.test.js` — passed: 2 files / 12 tests
- `bash -n templates/.claude/hooks/*.sh && bash -n .claude/hooks/*.sh` — passed
- `git diff --check` — passed
- `yarn test tests/core/runtimeConfig.test.js tests/hooks/safePatchProtocol.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 5 files / 165 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 635 tests, local npm pack dry-run passed
- package dry-run metadata: size **1,585,161 bytes**, unpacked size **4,948,807 bytes**, file count **362**

**Outcome**:
- v1.3.0 remains release-ready with safer backup storage hygiene and bounded post-edit diff memory behavior


## 2026-05-06 — Hardened Safe Patch verifier test invocation

**Action**: Removed the remaining test fragility around post-edit verifier execution by ensuring tests exercise the real shell hook path and never coerce non-numeric process errors into `NaN`.

**Changes applied**:
- normalized caught process exit status in Safe Patch test helpers so `EACCES`-style errors report status `1`, not `NaN`
- copied `post-edit-verify.sh` into the temp test runtime when Safe Patch helpers are installed
- added coverage that executes `post-edit-verify.sh`, proving the runtime path invokes the `.mjs` verifier through `node`

**Verification**:
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 7 tests
- `git diff --check` — passed
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 633 tests, local npm pack dry-run passed

**Outcome**:
- v1.3.0 remains release-ready, with stronger test coverage for the post-edit hook execution path


## 2026-05-06 — Continued UKit v1.3.0 Safe Patch Protocol post-edit delta hardening

**Action**: Added post-edit delta verification after the initial v1.3.0 release-ready commit so backed-up shared-risk edits now record after hashes and flag broad rewrites.

**Changes applied**:
- added `templates/.claude/ukit/index/post-edit-verify.mjs`
- added `templates/.claude/hooks/post-edit-verify.sh`
- wired Claude `PostToolUse` for `Edit|Write` to run the post-edit verifier
- registered the new hook/helper in `manifests/platform.full.yaml`
- expanded Safe Patch tests for one-hunk delta recording and broad-rewrite blocking
- updated install wiring coverage for the new PostToolUse hook

**Verification**:
- `yarn test tests/hooks/safePatchProtocol.test.js tests/integration/installPipeline.test.js -t "Safe Patch Protocol|post-edit verifier"` — passed: 3 focused tests
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 6 tests
- `yarn test tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 3 files / 153 tests
- `bash -n templates/.claude/hooks/*.sh && bash -n .claude/hooks/*.sh` — passed
- `git diff --check` — passed
- `yarn test tests/hooks/safePatchProtocol.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 4 files / 159 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 632 tests, local npm pack dry-run passed
- package dry-run metadata: size **1,583,917 bytes**, unpacked size **4,945,885 bytes**, file count **362**

**Outcome**:
- post-edit Safe Patch hardening is implemented and targeted/integration/package checks are green
- `yarn release:verify` passed after this continuation; remaining work is tag/push/publish



## 2026-05-06 — Implemented UKit v1.3.0 Safe Patch Protocol

**Action**: Promoted the Update Helper safe patch ideas into a UKit-native v1.3.0 Safe Patch Protocol implementation while keeping the end-user workflow centered on `ukit install`.

**Changes applied**:
- added text-profile, safe-patch-core, anchor-search, safe-patch, stale-spec-check, and pre-edit-backup installed helpers
- wired Claude `Edit|Write` hooks with stale-spec guard and pre-edit risky rollback bytes before skill-router
- added `safePatch` runtime config defaults and Vietnamese help
- extended shared-risk classification to installed runtime paths and added `editGuard=anchor-required` route summary hints
- updated README/Codex/Claude/AGENTS/CODE_MAP/CHANGELOG/test/package surfaces for v1.3.0

**Verification**:
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 4 tests
- `bash -n templates/.claude/hooks/*.sh && bash -n .claude/hooks/*.sh` — passed
- targeted affected suite — passed: 12 files / 219 tests
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 630 tests, local npm pack dry-run passed
- package dry-run metadata: size **1,581,173 bytes**, unpacked size **4,937,810 bytes**, file count **360**

**Outcome**:
- v1.3.0 Safe Patch Protocol is release-ready locally; tag/push/publish remain as maintainer release actions

## 2026-05-06 — Safe Patch Protocol research captured

**Action**: Imported the user-provided Update Helper safe patch research into the real UKit source repo as a v1.3.0 planning note.

**Changes applied**:
- added `docs/research/2026-05-06_update-helper-safe-patch-ideas.md`
- added a `docs/TASKS.md` Ready for AI item for the v1.3.0 Safe Patch Protocol
- updated `docs/STATUS.md` to note the docs-only research/task update while preserving v1.3.0 release state

**Verification**:
- source spot-check only: confirmed `package.json` version is `1.3.0` and `.claude/settings.json` `Edit|Write` hooks currently route through `protect-files.sh` + `skill-router.sh`
- no tests run because no source behavior changed

## 2026-05-05 — Prepared UKit v1.3.0 “config.json-only runtime help”

**Action**: Moved runtime tuning fully into `.ukit/storage/config.json`, removed the shipped env config surface, and added full Vietnamese help for end-user tuning.

**Why this mattered**:
- end users should not have to choose between `.env`, `.env.example`, docs, and config JSON
- Vietnamese teams need clear inline guidance for each runtime key
- Codex Desktop context pressure should default to a safer budget than 150k+ while preserving quality better than the old 60k default
- internal `unic-lite` decisions must remain sidecar/parallel/non-blocking and must not replace the main task model

**Changes applied**:
- bumped package/runtime surfaces to `1.3.0`
- removed `templates/.claude/ukit/.env.example` from the install manifest and package templates
- stopped `src/core/runtimeConfig.js` from parsing `.claude/ukit/.env` or `UKIT_*` env overrides
- pruned obsolete managed `.claude/ukit/.env.example` on reinstall and kept uninstall fallback cleanup for that legacy managed file
- made `templates/ukit/storage/config.json` the single source for small-task model and compact tuning
- added Vietnamese `_help` for config ownership, common edits, recommended values, safety notes, and per-section explanations
- set Codex context budget default to `100000` tokens, compact target to `150` lines, recommended `120-150`, hard max `170`
- updated Codex settings/README, Claude/AGENTS guidance, root README, CHANGELOG, manifest, and tests to use config fields instead of env names
- kept Claude PreCompact/reinject and OpenCode native auto/prune compaction intact; Codex remains a soft handoff lane

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "core agent set|task-routing helper" && yarn test tests/integration/packageArtifact.test.js` — passed: install focused 2 tests, package artifact 6 tests
- `yarn test tests/core/runtimeConfig.test.js tests/core/ensureGitignore.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/cli/installCommand.test.js tests/cli/doctorCommand.test.js tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js` — passed: 10 files / 238 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 41 files / 623 tests, local npm pack dry-run passed

**Outcome**:
- v1.3.0 is release-ready locally pending commit/tag/publish
- package dry-run metadata: size **1,571,576 bytes**, unpacked size **4,901,417 bytes**, file count **352**


## 2026-05-05 — Prepared UKit v1.2.1 “AI Task Queue + Small-Task Maintainer”

**Action**: Added a local AI task queue template plus an internal `ukit-small-task-maintainer` lane powered by optional `subagents.smallTaskModel=unic-lite` for safe UKit cleanup/compact/summarization/classification decisions plus fast-vs-slow/safe-vs-risky lane, skill-routing, step-budget, and Codex context-budget hints.

**Why this mattered**:
- `docs/STATUS.md` and `docs/TASKS.md` are living local AI state and should not pollute end-user commits
- users want one AI/agent to write queued tasks and another AI/agent to implement them later
- task queues can grow quickly, so AI needs safe default cleanup rules that do not delete unfinished human intent
- small task cleanup, compact decisions, doc summarization, fast-vs-slow/safe-vs-risky lane hints, skill-routing/step-budget hints, Codex compact handoff targeting (150 lines default, hard max 170), classification, auto-triage, and queue maintenance can use a lighter model (`unic-lite`) without changing the end-user workflow

**Changes applied**:
- added `templates/docs/TASKS.md` with Inbox / Ready for AI / In Progress / Blocked / Deferred / Done Recently sections
- added safe cleanup rules to `TASKS.md`, `next-step`, `update-status`, and `docs-quality`
- gitignored `docs/STATUS.md` and `docs/TASKS.md` in generated `.gitignore` and root/template gitignore surfaces
- registered `docs-tasks` as skip-merge in `manifests/platform.full.yaml`
- added `ukit-small-task-maintainer` agent plus `templates/ukit/storage/config.json` with `subagents.smallTaskModel=unic-lite`
- added `subagents.smallTaskModel` / `subagents.smallTaskAgent` / `decisionPolicy` plus `compact.codexContext` runtime config defaults/use-cases and validation
- updated route catalogs/helpers so queued-task selection routes to `next-step`, task cleanup/editing routes to `docs-quality`, and safe UKit decision prompts delegate to `ukit-small-task-maintainer`
- added `templates/.npmignore` so npm packaging still includes ignored template docs
- promoted package/runtime/docs/test version surfaces to `1.2.1`

**Verification**:
- targeted regression lane: `yarn test tests/core/runtimeConfig.test.js tests/core/ensureGitignore.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/cli/installCommand.test.js tests/cli/doctorCommand.test.js tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js` — 9 files / 208 tests passed
- focused small-task lanes: `yarn test tests/index/taskRouting.test.js -t "small-task maintainer"`, `yarn test tests/integration/installPipeline.test.js -t "core agent set|task-routing helper"`, `yarn test tests/core/runtimeConfig.test.js tests/cli/doctorCommand.test.js`, and `yarn test tests/core/runtimeConfig.test.js tests/integration/installPipeline.test.js -t "runtime config|task-routing helper"` passed
- fresh `yarn release:verify` — artifact smoke 6 tests passed; core suite 41 files / 625 tests passed; local `npm pack --dry-run --json` passed

**Outcome**:
- release gate passed locally for `@ngockhoale/ukit@1.2.1`
- Claude PreCompact/reinject and OpenCode native auto/prune compaction were preserved; Codex gained a soft handoff compact target of 150 lines with hard max 170
- package dry-run metadata: size **1,570,696 bytes**, unpacked size **4,896,095 bytes**, file count **353**
- pending only maintainer release actions: commit/tag/push/publish



## 2026-05-05 — Prepared UKit v1.1.8 “Living Project Status”

**Action**: Added a compact `docs/STATUS.md` workflow plus auto-routed `next-step` and `update-status` skills for continuity-safe AI sessions.

**Why this mattered**:
- open-ended “continue / what next?” prompts need fast current-state orientation without scanning the whole repo
- status can drift, so `next-step` must show freshness and treat stale data as orientation only
- concrete debug/implementation/review prompts must remain source/index-first and must not be hijacked by global roadmap suggestions
- the human workflow must remain one remembered command: `ukit install`

**Changes applied**:
- added living status assets:
  - `templates/docs/STATUS.md`
  - `templates/.claude/skills/next-step/SKILL.md`
  - `templates/.claude/skills/update-status/SKILL.md`
- registered `docs-status`, `next-step-skill`, and `update-status-skill` in `manifests/platform.full.yaml`
- extended routing with intent modes and concrete-task precedence in:
  - `src/index/taskRouting.js`
  - `src/index/routeCatalog.js`
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/ukit/index/route-catalog.mjs`
- aligned installer/doctor/uninstall messages and package/runtime version surfaces for `1.1.8`
- updated docs and current workspace guidance around `docs/STATUS.md` boundaries
- pre-release hardening after review:
  - included `docs/STATUS.md` in `ukit install` missing-doc checks
  - kept concrete `STATUS.md` template/wording edits on `docs-quality`
  - kept explicit `STATUS.md` state updates on `update-status` even when an incidental docs target is present
  - added installed-helper regression coverage for living-status routing

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/cli/installCommand.test.js` — 32 tests passed
- `yarn test tests/integration/installPipeline.test.js -t "living-status helper|creates all expected files|consolidated skills|skip-strategy docs"` — 4 tests passed
- targeted pre-release regression lane — 11 tests passed
- targeted CLI/install suite (`statusCommand`, `index`, `installCommand`, `memoryCommand`, `doctorCommand`, `installPipeline`) — 152 tests passed
- `yarn test tests/integration/packageArtifact.test.js` — 6 tests passed
- fresh `yarn release:verify` — artifact smoke 6 tests passed; core suite 40 files / 617 tests passed; local `npm pack --dry-run --json` passed

**Outcome**:
- release gate passed locally for `@ngockhoale/ukit@1.1.8`
- package dry-run metadata: size **1,560,856 bytes**, unpacked size **4,856,856 bytes**, file count **350**
- pending only maintainer release actions: commit/tag/push/publish

## 2026-04-25 — Prepared UKit v1.1.7 “Impact Confidence”

**Action**: Promoted Claude’s v1.1.7 impact-confidence implementation into release-ready metadata/docs/runtime surfaces and prepared the package verification/publish lane.

**Why this mattered**:
- the source commits added v1.1.7 behavior, but release metadata still identified the package/runtime as `1.1.6`
- shared index/helper/hook/template edits need stronger impact confidence than ordinary simple changes
- the teammate workflow must remain unchanged: install or refresh with `ukit install`, then let Claude/Codex/OpenCode route internally

**Changes applied**:
- promoted version-sensitive release/runtime surfaces to `1.1.7`:
  - `package.json`
  - `src/core/runtimeConfig.js`
  - `templates/ukit/storage/config.json`
  - template adapter guidance headings
  - version-sensitive CLI/install/status/memory/doctor tests
- documented the release in:
  - `CHANGELOG.md`
  - `README.md`
  - `docs/MEMORY.md`
  - `docs/WORKLOG.md`

**Verification**:
- `yarn test tests/cli/statusCommand.test.js tests/cli/index.test.js tests/cli/installCommand.test.js tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js tests/integration/installPipeline.test.js` — 6 files / 152 tests passed
- `yarn release:verify` — artifact smoke 1 file / 6 tests passed; core suite 40 files / 608 tests passed; local `npm pack --dry-run --json` passed

**Outcome**:
- local package tarball created at `dist/ngockhoale-ukit-1.1.7.tgz`
- package dry-run metadata: **`@ngockhoale/ukit@1.1.7`**, size **1,548,212 bytes**, unpacked size **4,827,130 bytes**, file count **347**
- pending git commit/tag/push and npm publish for `@ngockhoale/ukit@1.1.7`

## 2026-04-23 — Prepared UKit v1.1.6 “Hidden Runtime Root”

**Action**: Moved the shared runtime install target from visible root `ukit/` to hidden `.ukit/`, added safe reinstall migration for legacy repos, and aligned current docs/tests/release checks with that runtime layout.

**Why this mattered**:
- the user explicitly did not want a visible `ukit/` folder mixed into project root beside `.claude/ukit/`
- `.claude/ukit/` already has a clear role for helper/index/hook machinery, so reusing it as a mutable runtime cache root would create ownership confusion
- existing installed repos still needed a conservative migration path so rerunning `ukit install` does not force people to manually clean legacy runtime state

**Changes applied**:
- standardized current runtime/install code on hidden `.ukit/`:
  - `src/core/runtimePaths.js`
  - `src/core/ensureGitignore.js`
  - `src/core/uninstall.js`
  - `manifests/platform.full.yaml`
  - `templates/.claude/ukit/runtime/token-utils.mjs`
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
- added conservative reinstall migration from legacy `ukit/` into `.ukit/` when target paths are free:
  - `src/core/migrateLegacy.js`
  - `src/core/runInstallPipeline.js`
  - `tests/core/migrateLegacy.test.js`
  - `tests/integration/installPipeline.test.js`
- repaired repo/runtime ownership surfaces and updated current docs/versioned release surfaces:
  - `.gitignore`
  - `README.md`
  - `AGENTS.md`
  - `CLAUDE.md`
  - `docs/INSTALL.md`
  - `templates/AGENTS.md`
  - `templates/CLAUDE.md`
  - `templates/.codex/README.md`
  - `templates/docs/INSTALL.md`
  - `CHANGELOG.md`
  - `package.json`
  - `src/core/runtimeConfig.js`
  - `templates/ukit/README.md`
  - `templates/ukit/storage/config.json`
- refreshed version-sensitive and artifact/runtime regression coverage:
  - `tests/core/ensureGitignore.test.js`
  - `tests/core/outputCompression.test.js`
  - `tests/hooks/outputCompressionHook.test.js`
  - `tests/cli/installCommand.test.js`
  - `tests/cli/memoryCommand.test.js`
  - `tests/cli/doctorCommand.test.js`
  - `tests/cli/statusCommand.test.js`
  - `tests/cli/index.test.js`
  - `tests/integration/packageArtifact.test.js`

**Verification**:
- `yarn vitest run tests/core/ensureGitignore.test.js tests/core/migrateLegacy.test.js tests/core/uninstall.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js tests/cli/statusCommand.test.js tests/integration/installPipeline.test.js`
- `yarn release:verify`

**Outcome**:
- UKit now hides shared runtime state under `.ukit/` instead of showing a confusing `ukit/` folder at project root
- rerunning `ukit install` migrates legacy runtime state into `.ukit/` when it is safe, while preserving unknown user files under old `ukit/`
- current release gate passed locally for `1.1.6`:
  - artifact smoke: **1 test file / 6 tests passed**
  - core suite: **38 test files / 592 tests passed**
  - local `npm pack --dry-run --json`: **passed**
  - package id: **`@ngockhoale/ukit@1.1.6`**
  - packed size: **1,542,294 bytes**
  - unpacked size: **4,786,498 bytes**
  - packed file count: **344**
  - tarball: **`ngockhoale-ukit-1.1.6.tgz`**

## 2026-04-23 — Prepared UKit v1.1.5 for owned-scope npm publication

**Action**: Promoted a clean patch release that changes only the npm distribution identity from `@ukit/cli` to `@ngockhoale/ukit`, while keeping the same `ukit` binary and the same in-project workflow.

**Why this mattered**:
- `v1.1.4` was already implemented, tagged, and pushed on GitHub, so rewriting that release just to change package identity would create unnecessary history churn
- the actual publish blocker was npm ownership/scope, not runtime behavior
- the user explicitly preferred a practical package name that can ship now without adding product complexity

**Changes applied**:
- promoted the current package/version surfaces to `@ngockhoale/ukit` / `1.1.5`:
  - `package.json`
  - `src/core/runtimeConfig.js`
  - `templates/ukit/storage/config.json`
- updated current install/runtime documentation to the owned npm scope while keeping the end-user command unchanged:
  - `README.md`
  - `docs/INSTALL.md`
  - `templates/docs/INSTALL.md`
  - `templates/ukit/README.md`
  - `templates/.codex/README.md`
  - `docs/PROJECT.md`
  - `docs/CODE_MAP.md`
  - `docs/PRD_CODEBASE_INDEX_FAST_BUGFIX.md`
- added release-facing docs for the package-identity alignment patch:
  - `CHANGELOG.md`
  - `docs/RELEASE_1_1_5.md`
  - `docs/RELEASE_1_1_5_SIGNOFF.md`
- updated version-sensitive regression coverage:
  - `tests/cli/index.test.js`
  - `tests/cli/installCommand.test.js`
  - `tests/cli/statusCommand.test.js`
  - `tests/cli/memoryCommand.test.js`
  - `tests/cli/doctorCommand.test.js`
  - `tests/integration/packageArtifact.test.js`

**Verification**:
- `yarn release:verify`

**Outcome**:
- UKit is now prepared to publish as `@ngockhoale/ukit@1.1.5`
- the shipped tarball still exposes the same `ukit` binary and install-first workflow
- the maintainer release gate passed locally for `1.1.5`:
  - artifact smoke: **1 file / 6 tests**
  - core suite: **38 files / 588 tests**
  - local `npm pack --dry-run --json`: **passed**
- current observed package dry-run baseline:
  - packed size: **1,541,455 bytes**
  - unpacked size: **4,782,467 bytes**
  - file count: **344**
  - tarball: **`ngockhoale-ukit-1.1.5.tgz`**

## 2026-04-23 — Implemented UKit v1.1.4 “Recovery-Safe Output Compaction”

**Action**: Extended the existing output-compression lane so high-value raw tool output is preserved in the shared runtime, while summaries and history stay compact and route-friendly.

**Why this mattered**:
- the v1.1.4 research pass showed UKit already had command-aware compression, prompt-cache reuse, output-history metrics, and recent-output route bridging, so the missing value was recovery safety rather than a second optimization subsystem
- the user explicitly wanted implementation that avoids duplicated ideas and avoids “nhét tất cả vào”, so the change needed to extend existing runtime artifacts instead of inventing a new product surface
- failed or heavily compressed tool output should stay recoverable without forcing a rerun of the command or teaching end users new commands

**Changes applied**:
- extended shared runtime path handling to include preserved raw tool output under `ukit/storage/cache/tee/`:
  - `src/core/runtimePaths.js`
  - `templates/.claude/ukit/runtime/token-utils.mjs`
- extended source/runtime output compression to preserve raw output for high-value recovery cases and keep that metadata inside the existing `output-history` / prompt-cache lane:
  - `src/core/output/index.js`
  - `templates/.claude/ukit/runtime/output-compression.mjs`
- extended maintainer visibility so `ukit status` can report output recovery counts:
  - `src/core/status.js`
- promoted current runtime/version surfaces to `1.1.4` and updated current shared-runtime docs:
  - `package.json`
  - `src/core/runtimeConfig.js`
  - `templates/ukit/storage/config.json`
  - `templates/ukit/README.md`
  - `templates/.codex/README.md`
  - `templates/adapter-presets/antigravity/rules.md`
- updated version-sensitive regression coverage and added recovery-safe output tests:
  - `tests/core/outputCompression.test.js`
  - `tests/hooks/outputCompressionHook.test.js`
  - `tests/cli/statusCommand.test.js`
  - `tests/cli/index.test.js`
  - `tests/cli/installCommand.test.js`
  - `tests/cli/memoryCommand.test.js`
  - `tests/cli/doctorCommand.test.js`

**Verification**:
- `yarn test tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js tests/cli/statusCommand.test.js tests/cli/index.test.js tests/cli/installCommand.test.js tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js`
- `yarn release:verify`

**Outcome**:
- UKit now preserves raw high-value command output in the shared runtime without creating a second recent-output/history system
- compressed summaries can surface a compact `Full output:` hint when that still keeps net token savings honest
- repeated output-history entries still dedupe even when recovery metadata exists, so the feature stays lean instead of inflating runtime history
- the teammate workflow remains unchanged: normal users still only need `ukit install`
- the maintainer release gate passed locally for `1.1.4`:
  - artifact smoke: **1 file / 6 tests**
  - core suite: **38 files / 588 tests**
  - local `npm pack --dry-run --json`: **passed**
- current observed package dry-run baseline:
  - packed size: **1,541,056 bytes**
  - unpacked size: **4,781,286 bytes**
  - file count: **344**

## 2026-04-22 — Prepared UKit v1.1.3 for production release

**Action**: Promoted the latency/retrieval hardening work into a real `1.1.3` release candidate, updated the current runtime/version surfaces, and completed the maintainer release gate.

**Why this mattered**:
- the user explicitly wanted to move beyond brainstorming and ship the current speed work toward production
- local evidence showed the main pain was not raw index speed, but multilingual retrieval misses plus redundant startup/context/verification overhead
- a production push needed both honest package versioning/docs and a fresh release-verify result, not just green targeted tests

**Changes applied**:
- promoted the current version/runtime surfaces to `1.1.3`:
  - `package.json`
  - `src/core/runtimeConfig.js`
  - `templates/ukit/storage/config.json`
  - current runtime docs in `README.md`, `CLAUDE.md`, `AGENTS.md`, `.codex/README.md`, `templates/.codex/README.md`, `templates/ukit/README.md`
- finalized the v1.1.3 release-facing docs:
  - `CHANGELOG.md`
  - `docs/RELEASE_1_1_3.md`
  - `docs/RELEASE_1_1_3_SIGNOFF.md`
- updated release/supporting repo docs:
  - `docs/CODE_MAP.md`
  - `docs/MEMORY.md`
  - `docs/WORKLOG.md`
- updated version-sensitive regression coverage:
  - `tests/cli/installCommand.test.js`
  - `tests/cli/index.test.js`
  - `tests/cli/statusCommand.test.js`
  - `tests/cli/memoryCommand.test.js`
  - `tests/cli/doctorCommand.test.js`
- adjusted the package-artifact size budget to the new honest `1.1.3` baseline after confirming the growth came from real runtime/helper code, not accidental package bloat:
  - `tests/integration/packageArtifact.test.js`

**Verification**:
- `yarn vitest run tests/cli/installCommand.test.js tests/cli/index.test.js tests/cli/statusCommand.test.js tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js`
- `yarn test:artifact`
- `yarn release:verify`

**Outcome**:
- UKit `1.1.3` now has bumped release metadata, current runtime docs, public release notes, and maintainer sign-off
- the maintainer release gate passed locally:
  - artifact smoke: **1 file / 6 tests**
  - core suite: **38 files / 586 tests**
  - local `npm pack --dry-run --json`: **passed**
- current observed package dry-run baseline:
  - packed size: **1,537,443 bytes**
  - unpacked size: **4,764,991 bytes**
  - file count: **344**
- the one-command team promise remains intact: normal users still just rerun `ukit install`

## 2026-04-22 — Prepared UKit v1.1.2 for release packaging with threshold compact docs + local-first release verify

**Action**: Finalized the release-facing documentation and maintainer verification posture for the v1.1.2 compact/compress lane.

**Why this mattered**:
- v1.1.2 now has a real threshold-based compact-pressure lane, so release docs needed to explain the honest product shape: smarter runtime, still conservative
- the repo already had detailed 1.1.0 release notes/sign-off, but 1.1.2 still needed the same packaging-level documentation discipline
- the user explicitly asked to avoid npmjs access, so the default release verification path needed to stay local-first instead of hitting the registry during routine sign-off work

**Changes applied**:
- updated release tooling:
  - `scripts/release/verify-release.mjs`
- updated release-facing docs:
  - `CHANGELOG.md`
  - `README.md`
  - `docs/INSTALL.md`
  - `docs/RELEASE_CHECKLIST.md`
  - `docs/RELEASE_1_1_2_VS_1_1_0.md`
  - `docs/RELEASE_1_1_2.md`
  - `docs/RELEASE_1_1_2_SIGNOFF.md`
  - `templates/docs/INSTALL.md`
  - `templates/ukit/README.md`
- updated durable repo memory:
  - `docs/MEMORY.md`

**Verification**:
- `node ./scripts/release/verify-release.mjs`

**Outcome**:
- v1.1.2 now has explicit release notes and sign-off docs matching the live compact/compress runtime behavior
- the default release verify lane is local-first (`npm pack --dry-run --json`) and no longer depends on npmjs access for normal release readiness
- the one-command user promise remains intact: end users still only need `ukit install`

## 2026-04-21 — Added a product constitution for UKit CoDev

**Action**: Added a maintainer-facing product-principles document to keep UKit development aligned while pushing v1.1.0 toward production.

**Why this mattered**:
- the product now has enough moving parts that the team needs explicit guardrails, not just implicit intent
- the user explicitly wants UKit to stay centered on output quality, speed without recklessness, token efficiency without waste, and the one-command `ukit install` workflow
- a written constitution reduces the chance that future improvements drift away from the real end-user promise

**Changes applied**:
- added `docs/UKIT_CODEV_PRINCIPLES.md`
- linked the repo README to that document for maintainers working on UKit itself

**Outcome**:
- the repo now has a clear “non-negotiable principles” reference for future design and release decisions
- this does not change runtime behavior for end users and does not alter the production path for v1.1.0

## 2026-04-21 — Added a safe memory recall lane for non-trivial session starts

**Action**: Added a low-risk shared-memory recall surface and wired installed adapter guidance to use it before asking users to restate old decisions.

**Why this mattered**:
- UKit v1.1.0 now has real shared local memory under `ukit/storage/memory/`, but the runtime still needed a safe way to consume that memory without broad auto-wiring
- the user explicitly asked for production-safe changes only, so the next step had to stay deterministic, local-only, and easy to verify
- session starts are a high-leverage place to reduce repeated context without changing the teammate workflow (`ukit install` still remains the only command normal users need to remember)

**Changes applied**:
- added `ukit memory recall "<task>"`:
  - reads runtime config
  - respects `memory.enabled` + `memory.progressiveRetrieval`
  - prints a compact `## Previous Context` block using ranked shared memory retrieval
- tightened retrieval so empty recall results return cleanly instead of emitting a header-only block
- updated installed adapter/session-start templates to prefer `ukit memory recall "<current task>"` before widening docs/context for non-trivial work

**Files changed**:
- runtime / CLI:
  - `src/cli/commands/memory.js`
  - `src/core/memory/retrieval.js`
- installed guidance:
  - `templates/.claude/hooks/session-start.md`
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.codex/README.md`
  - `templates/docs/PROJECT.md`
- regression coverage:
  - `tests/cli/memoryCommand.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `npm test -- tests/cli/memoryCommand.test.js tests/integration/installPipeline.test.js`

**Outcome**:
- recall stays local, deterministic, and read-only
- installed adapters now have a production-safe way to reuse shared memory before asking the user to repeat known context
- no change to the team-facing rule: normal contributors still just rerun `ukit install` when they need a refresh

## 2026-04-21 — Pre-ship safety audit hardened memory recall before end-user release

**Action**: Ran a dedicated pre-ship audit for the new v1.1.0 memory/runtime lane and fixed the blockers found before treating it as end-user safe.

**Why this mattered**:
- a memory feature that recalls the wrong project context is worse than having no memory at all
- runtime corruption should fail closed, not silently continue with defaults
- the user explicitly asked to prioritize safety before shipping

**Blockers found and fixed**:
- `ukit memory recall` could surface memory from an unrelated project when another project matched the query more strongly
- `ukit memory recall` could still run when `ukit/storage/config.json` was corrupted because runtime defaults masked the failure

**Changes applied**:
- scoped recall to the detected current project
- made recall validate runtime config strictly and fail with a clear recovery hint when config is invalid
- expanded CLI regression coverage for:
  - cross-project memory isolation
  - corrupted runtime config fail-closed behavior

**Verification**:
- `npm test -- tests/cli/memoryCommand.test.js`
- `npm test -- tests/cli/memoryCommand.test.js tests/core/memoryRetrieval.test.js tests/integration/installPipeline.test.js`
- `yarn release:verify`
- clean temp-project smoke:
  - `ukit install`
  - `ukit doctor`
  - `ukit status`
  - `ukit memory list`
  - `ukit memory recall "<task>"`
  - corruption smoke for `ukit/storage/config.json`
  - reinstall smoke

**Outcome**:
- recall now stays inside the current project boundary
- corrupt runtime config now fails closed and is reported clearly by both `ukit doctor` and `ukit memory recall`
- release verification still passed after the safety fixes

## 2026-04-21 — Patch release bump to 1.0.1 for OpenCode support

**Action**: Promoted the OpenCode adapter work from a code change into the next ship target by bumping UKit from `1.0.0` to `1.0.1`.

**Why this mattered**:
- OpenCode is a real user-facing capability addition, even though the teammate workflow still stays `ukit install`
- the release artifact and publish metadata should reflect that new adapter surface explicitly
- patch releases should keep the existing production contract while making the added capability discoverable and traceable

**Changes applied**:
- bumped `package.json` from `1.0.0` → `1.0.1`
- added a top-level `CHANGELOG.md` entry for `1.0.1`
- recorded the release decision in `docs/MEMORY.md`

**Verification run**:
- `yarn release:verify`

**Outcome**:
- release artifact smoke passed
- core suite passed
- `npm publish --dry-run` passed for `@ukit/cli@1.0.1`

## 2026-04-17 — Closed the last two production blockers before the 1.0.0 release candidate

**Action**: Finished the final hardening pass that was still blocking a true production-ready 1.0.0 candidate.

**Why this mattered**:
- the team rule is still that everyone remembers only **`ukit install`**
- the source-code index is still the main speed/quality advantage and must not disappear on real code prompts
- first install must stay safe even if the repo already contains stray metadata from something else

**Changes applied**:
- restored index-first routing for prompt-only hybrid lanes:
  - if a standalone specialist route (for example `docker-packaging`) is selected together with any indexed code skill (for example `frontend`), UKit now keeps indexed context enabled
  - preserved the explicit no-index bypass for true standalone-only Docker config targets like `compose.yaml`, `Dockerfile`, and `.dockerignore`
- hardened fresh-install ownership handling:
  - obsolete managed-path pruning now ignores previous tracked files unless prior metadata proves `tool === 'ukit'`
  - install metadata carry-forward now also ignores foreign/stale `install.json` files instead of inheriting bogus ownership

**Files changed**:
- routing/runtime:
  - `src/index/taskRouting.js`
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
- install ownership:
  - `src/core/runInstallPipeline.js`
  - `src/core/metadata.js`
- regression coverage:
  - `tests/index/taskRouting.test.js`
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `CI=1 yarn vitest run tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js`
- `CI=1 yarn release:verify`

**Outcome**:
- prompt-only Docker+code routes stay index-first instead of collapsing to `read-skill-instructions`
- first `ukit install` no longer trusts foreign/stale ownership metadata
- full release gate passed afterward:
  - artifact smoke ✅
  - core suite ✅ (**27 files / 473 tests**)
  - `npm publish --dry-run` ✅

## 2026-04-16 — Removed one extra freshness reread from stale helper rebuilds

**Action**: Optimized the stale helper path so installed index helpers do not build the index and then reread `generatedAt` from disk again just to get the new freshness timestamp.

**Why this mattered**:
- this was not a correctness bug, but it was pure wasted IO on the stale path
- UKit’s product direction is still:
  - teammates remember only **`ukit install`**
  - source-code index stays first-class
  - speed/no-waste matters whenever the runtime can avoid redundant reads

**Changes applied**:
- `buildCodeIndex()` / shipped mirror now return `generatedAt` + `generatedAtMs` in their summary
- installed helpers now reuse `summary.generatedAtMs` after a rebuild instead of rereading `meta.json`
- also passed the already-read `lastRefreshMs` into stale checks in refresh paths so they avoid one more redundant freshness read

**Files changed**:
- `src/index/buildIndex.js`
- `src/cli/commands/indexTools.js`
- `templates/.claude/ukit/index/lib/index-core.mjs`
- `templates/.claude/ukit/index/query-index.mjs`
- `templates/.claude/ukit/index/resolve-context.mjs`
- `templates/.claude/ukit/index/verify-context.mjs`
- `templates/.claude/ukit/index/triage.mjs`
- `templates/.claude/ukit/index/route-task.mjs`
- `templates/.claude/ukit/index/refresh-index.mjs`
- `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "reuses build freshness output on stale resolve-context helper rebuilds instead of rereading generatedAt|reuses build freshness output on stale query-index and triage helper rebuilds instead of rereading generatedAt"`

**Outcome**:
- stale helper rebuilds keep the same behavior
- but they do less redundant IO
- which fits the “fast, smart, not wasteful” priority better

## 2026-04-16 — Cleaned remaining empty Vue placeholders from the shipped frontend-vue skill

**Action**: Replaced the last two `0B` Vue files in the hidden `frontend-vue` bundle with usable reference components:
- `components/ControlMobile/Dropdownlist.vue`
- `components/View/Form.vue`

**Why this mattered**:
- they were not blocking `ukit install`, but they weakened the production feel of the shipped hidden skill bundle
- if Claude/Codex loaded those files as references, they got no reusable implementation value
- the bundle should stay “quietly complete” because end users still only remember **`ukit install`**, not which hidden files are safe to ignore

**Changes applied**:
- added a mobile-friendly wrapper around `ControlDropdownlist`
- added a practical form-view wrapper around `PanelFormView`
- added an install regression test so these files cannot go back to `0B`

**Files changed**:
- `templates/.claude/skills/frontend-vue/components/ControlMobile/Dropdownlist.vue`
- `templates/.claude/skills/frontend-vue/components/View/Form.vue`
- `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "ships non-empty frontend-vue reference components in the installed hidden skill bundle"`

**Outcome**:
- the hidden `frontend-vue` bundle is cleaner and more production-credible
- `ukit install` still remains the only command teammates need to remember

## 2026-04-16 — Final index/runtime safety polish for the 1.0.0 release lane

**Action**: Closed the last index/runtime correctness gaps that still mattered for the production promise:
- teammates still only remember **`ukit install`**
- source-code index stays the first navigation engine
- hidden skills/hooks stay fast without becoming sloppy or stale

**Why this mattered**:
- age-only stale checks could miss fresh source edits right after an index build, which weakens the “index first, localize fast” promise
- symlinked source directories could duplicate files in the index or re-enter the same tree
- co-located test files such as `.test.mjs` / `.spec.cjs` were under-detected, so related-test evidence could go missing
- the auto-allow Bash hook could still whitelist interpreter entrypoints that are too broad for automatic trust
- normal symbol/path queries could over-surface test files unless the prompt explicitly asked for tests

**Changes applied**:
- source index runtime:
  - `src/index/paths.js`
  - `src/index/buildIndex.js`
  - `src/index/queryIndex.js`
- installed mirror/runtime:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - `templates/.claude/ukit/index/query-index.mjs`
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
  - `templates/.claude/ukit/index/triage.mjs`
  - `templates/.claude/ukit/index/route-task.mjs`
- safety hook:
  - `templates/.claude/hooks/auto-allow-bash.sh`
- regression coverage:
  - `tests/index/indexing.test.js`
  - `tests/hooks/autoPermissionHooks.test.js`
  - `tests/integration/installPipeline.test.js`

**Implementation details**:
- bumped the index schema so old caches rebuild once with the corrected behavior
- added a compact source fingerprint to `meta.json`, then made stale checks compare current indexed-source snapshot vs. last built snapshot
- deduplicated directory walking by visited realpaths and prioritized real directories ahead of symlink aliases
- expanded likely-test detection to:
  - `.test.mjs`
  - `.spec.mjs`
  - `.test.cjs`
  - `.spec.cjs`
- kept likely test files out of normal query top matches unless the query explicitly signals `test` / `spec`
- blocked interpreter binaries from auto-whitelist permission rules

**Verification**:
- `yarn test tests/index/indexing.test.js -t "detects co-located .test.mjs and .spec.cjs files as tests and keeps them out of query importer results|marks the index stale immediately when indexed source files change after a build|deduplicates symlinked source directories during discovery so a file is indexed once"`
- `yarn test tests/hooks/autoPermissionHooks.test.js -t "does not auto-allow interpreter entrypoints that can execute arbitrary scripts"`
- `yarn test tests/integration/installPipeline.test.js -t "ships immediate stale detection plus co-located .mjs/.cjs test handling in the installed index mirror|checks fresh index state with one generatedAt read plus one source-aware stale check in resolve-context helper|checks fresh index state with one generatedAt read plus one source-aware stale check in query-index and triage helpers"`

**Outcome**:
- UKit is safer against stale or duplicated index state
- installed helpers honor the same source-aware freshness contract after **`ukit install`**
- query/results stay more code-first by default
- hidden automation remains automatic, but less permissive in risky interpreter cases

## 2026-04-15 — Promote selective subagent policy into a real routing hint

**Action**: Moved the new subagent strategy from docs-only guidance into the routing runtime by teaching source routing, the installed `route-task` helper, and the Claude `skill-router` hook to emit a compact `delegate=<lane>` hint when delegation is actually worth it.

**Why this mattered**:
- The previous batch documented when subagents help, but runtime still had no compact signal to carry that decision forward
- UKit already has a strong source-code index, so delegation had to stay secondary to indexed context, not replace it
- A small routing hint is cheaper and safer than broad automatic orchestration because it:
  - keeps trivial/index-localized work direct
  - nudges larger/noisy lanes toward delegation
  - stays invisible to end users, who still just remember `ukit install`

**Changes applied**:
- Added compact delegation heuristics to:
  - `src/index/taskRouting.js`
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
- Current hinted lanes:
  - `subagent-driven-development` for explicit plan/batch execution
  - `bug-debugger` for noisy non-trivial debug loops
  - `feature-implementer` for broader non-trivial implementation lanes
- Kept `nextAction` index-first:
  - if indexed context still needs to be pulled, routing still says `next=pull-indexed-context`
  - delegation remains a hint (`delegate=...`), not a shortcut around source discovery
- Persisted the compact hint in shared route state so Claude/Codex can reuse it:
  - `routeSummary.delegateHint`
- Updated core runtime docs so AI adapters interpret the new hint correctly:
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.codex/README.md`

**Verification**:
- RED first:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js -t "subagent-driven-development|bug-debugger delegation"` → **failed as expected** before implementation because `delegateHint` did not exist yet
- GREEN:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **100 passed**

**Outcome**:
- UKit now emits a real runtime hint for selective internal delegation
- The source-code index still stays in front for code tasks
- Delegation remains narrow and cheap instead of becoming another thing the team must learn
- End-user flow is still unchanged:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Preserve delegation hints across compaction / reinjection

**Action**: Upgraded the Claude `reinject-context` hook so recent routed state no longer hides `delegate=<lane>` inside one compact summary line. The hook now surfaces an explicit “Recent delegation hint” line and preserves index-first ordering in that reminder.

**Why this mattered**:
- The previous batch taught runtime routing to emit `delegate=<lane>`
- But after compaction, that signal could be easy to miss because it only lived inside the generic “Recent routed lane” string
- UKit needs Claude/Codex to remember:
  - which internal lane was worth using
  - and whether indexed context still needs to happen first

**Changes applied**:
- Updated:
  - `templates/.claude/hooks/reinject-context.sh`
- New behavior:
  - reads `routeSummary.delegateHint` when present
  - falls back to parsing `delegate=...` from the compact route line
  - detects whether `next=pull-indexed-context` / `nextActionType=pull-indexed-context` is still pending
  - emits a dedicated hint such as:
    - `Recent delegation hint: after indexed context, prefer internal lane bug-debugger`
- Added regression coverage:
  - `tests/hooks/reinjectContextHook.test.js`

**Verification**:
- RED first:
  - `yarn test tests/hooks/reinjectContextHook.test.js -t "delegation hints"` → **failed as expected** before implementation because the hook did not surface a dedicated delegation hint line
- GREEN:
  - `yarn test tests/hooks/reinjectContextHook.test.js` → **6 passed**

**Outcome**:
- Delegation hints now survive compaction more clearly
- Index-first ordering remains explicit even after route memory is compressed
- End-user workflow is still unchanged:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Make delegation hints machine-usable for route consumers

**Action**: Finished the next step on the delegation-hint path by exposing the hint as a first-class consumer field instead of leaving downstream readers to parse it out of `summary: ...`.

**Why this mattered**:
- After adding `routeSummary.delegateHint` and reinject support, the remaining weak point was downstream consumption
- CLI / installed route-task output still only guaranteed:
  - `summary: ... delegate=...`
- That meant consumers still had to parse a compact human summary line instead of reading a dedicated delegation field
- UKit should prefer cheap deterministic fields over ad-hoc summary parsing whenever possible

**Changes applied**:
- Updated source CLI route output:
  - `src/cli/commands/indexTools.js`
  - now prints `delegate: <lane>` when `routeSummary.delegateHint` exists
- Updated installed Codex/Claude route-task helper output:
  - `templates/.claude/ukit/index/route-task.mjs`
  - now prints the same dedicated `delegate: <lane>` line
- Formalized the contract in shared Codex config:
  - `templates/.codex/settings.json`
  - added `skillRouter.delegationBridge` with:
    - `sharedStateField = routeSummary.delegateHint`
    - `summaryField = routeSummary.line`
    - `preferIndexFirstBeforeDelegating = true`
    - `treatHintAsInternalOnly = true`
- Added/updated regression coverage:
  - `tests/cli/indexTools.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- RED first:
  - `yarn test tests/cli/indexTools.test.js tests/integration/installPipeline.test.js -t "prints a task route|auto-routes installed executing-plans"` → **failed as expected** before implementation because neither consumer printed a dedicated `delegate:` line
  - `yarn test tests/integration/installPipeline.test.js -t "installs the task-routing helper"` → **failed as expected** before implementation because `.codex/settings.json` had no `delegationBridge`
- GREEN:
  - `yarn test tests/integration/installPipeline.test.js -t "installs the task-routing helper"` → **1 passed**
  - `yarn test tests/cli/indexTools.test.js tests/integration/installPipeline.test.js -t "prints a task route|auto-routes installed executing-plans"` → **2 passed**
  - `yarn test tests/cli/indexTools.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **77 passed**

**Outcome**:
- Delegation is now available in a compact canonical field and in a dedicated stdout line
- Downstream consumers no longer need to scrape the summary text just to discover the internal lane
- Index-first ordering is still explicitly preserved
- End-user workflow is still unchanged:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Give the Claude skill-router hook its own `Delegate:` output line

**Action**: Finished another consumer cleanup step by making the Claude `skill-router` hook print a dedicated `Delegate: <lane>` line alongside `Route: ...`.

**Why this mattered**:
- Even after CLI route output and installed `route-task` gained `delegate: ...`, the Claude hook logs still only exposed delegation inside the compact `Route:` string
- That meant:
  - humans had to visually parse the route line
  - any lightweight log scraper still had to search inside free-form compact text
- UKit should expose the compact delegation field consistently anywhere route summaries are emitted

**Changes applied**:
- Updated:
  - `templates/.claude/hooks/skill-router.sh`
- New behavior:
  - fresh-route path now prints:
    - `[ukit-skill-router] Delegate: <lane>`
  - cached-route revival path prints the same dedicated line
- Added regression coverage:
  - `tests/hooks/skillRouterHook.test.js`

**Verification**:
- RED first:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "auto-routes executing-plans"` → **failed as expected** before implementation because the hook only printed `Route: ...`
- GREEN:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "auto-routes executing-plans"` → **1 passed**
  - `yarn test tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **96 passed**

**Outcome**:
- Delegation hint output is now more consistent across:
  - source CLI route output
  - installed route-task output
  - Claude skill-router logs
  - reinject/compaction memory
- This reduces text scraping and keeps the compact internal orchestration state easier to consume
- End-user workflow is still unchanged:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Remove `summary.line` from route fingerprint identity

**Action**: Completed the next structured-state cleanup by taking route fingerprints off the free-form summary string and onto explicit route fields only.

**Why this mattered**:
- Route fingerprints were still partly text-driven:
  - they hashed `routeSummary.line`
  - and for context-only lanes could even fall back to the full helper command via `nextAction.command`
- That meant purely cosmetic route-line wording or helper-command formatting could churn the debounce/cache identity
- UKit wants compact orchestration state to be:
  - deterministic
  - machine-usable
  - resistant to formatting-only changes

**Changes applied**:
- Updated fingerprint generation in:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
- New fingerprint payload now uses structured fields only:
  - active skill ids
  - task type
  - policy mode
  - delegate hint
  - nextAction type / command
  - helper hint
  - primary/fallback/preferred command lists
- Important fix:
  - `nextActionCommand: null` is now treated as a real semantic value for context-helper lanes
  - route fingerprints no longer fall back to the full helper command string when the compact structured field intentionally says `null`
- Bumped route fingerprint version from:
  - `routefp-v2` → `routefp-v3`

**Verification**:
- RED first:
  - tightened shared-state assertions in:
    - `tests/hooks/skillRouterHook.test.js`
    - `tests/integration/installPipeline.test.js`
  - to require exact equality with a structured fingerprint payload instead of merely “does not contain raw text”
  - before the fix, installed route-task still produced `routefp-v2`, and the hook path still leaked full helper-command fallback into the fingerprint
- GREEN:
  - `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js -t "stores a resolve-context recommendation|runs the installed route-task helper to suggest a concrete Codex next step"` → **2 passed**

**Outcome**:
- Route identity is now less fragile and less text-driven
- Formatting changes in `summary.line` are no longer supposed to churn the route fingerprint
- Helper-command compaction is now reflected in the fingerprint path too, not just in persisted state
- End-user workflow is still unchanged:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Adopt selective auto-subagent guidance without breaking the one-command UX

**Action**: Researched official Anthropic/OpenAI guidance on subagents and applied the result to UKit in the narrowest useful way: subagents are now documented as an **internal automatic optimization**, not a new workflow the team has to learn.

**Why this mattered**:
- The product rule is still that teammates should only remember **`ukit install`**
- UKit also has a strong source-code index, so automatic delegation should never outrank fast indexed localization for normal code work
- Official guidance supports subagents for specialized/background/parallel work, but not as a universal default for every task

**Changes applied**:
- Updated internal agent descriptions so Claude-style delegation is more likely to happen proactively when a lane is clearly bounded:
  - `templates/.claude/agents/feature-implementer.md`
  - `templates/.claude/agents/bug-debugger.md`
- Added explicit **selective subagent heuristics** to the core workspace instructions:
  - `templates/AGENTS.md`
  - `templates/CLAUDE.md`
  - `templates/.codex/README.md`
- Reinforced the product docs so subagents stay invisible to end users and the team still learns only `ukit install`:
  - `README.md`
  - `docs/INSTALL.md`
  - `docs/UKIT_USAGE_GUIDE.md`
  - `templates/docs/UKIT_USAGE_GUIDE.md`
- Recorded the durable policy and saved the research note:
  - `docs/MEMORY.md`
  - `docs/research/2026-04-15_subagents-strategy.md`

**Verification**:
- Docs/instruction update only — no runtime/index code changed in this batch, so no new automated test lane was required.
- Research sources reviewed:
  - Anthropic Claude Code subagents docs
  - OpenAI Codex overview docs
  - OpenAI “Introducing Codex”

**Outcome**:
- UKit now treats subagents as **selective internal acceleration**, not as a burden on the user
- Small, index-localized work stays direct for speed/token efficiency
- Broader/noisy/separable work can delegate automatically when that actually helps
- End-user workflow remains unchanged:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Skip alias-config loading when the import graph is already purely relative

**Action**: Optimized index build/query hot paths again by teaching them to bypass alias-config loading completely when every import specifier is already relative or absolute. In this case, `tsconfig/jsconfig` cannot change resolution, so even cached alias-context work is wasted.

**Changes applied**:
- `src/index/importResolution.js`
  - Added a helper that detects whether the current import set can possibly need alias-context loading.
- `src/index/buildIndex.js`
  - Skips `loadImportAliasContext(...)` entirely when the current import graph is purely relative/absolute.
- `src/index/queryIndex.js`
  - Applies the same skip in the query/import-graph scoring path, so indexed search also avoids needless alias-config reads.
- `templates/.claude/ukit/index/lib/index-core.mjs`
  - Synced the installed mirror so `ukit install` projects get the same optimization for build/query helpers.
- `tests/index/indexing.test.js`
  - Added regression coverage proving index build and query avoid reading `tsconfig/jsconfig` when all imports are relative.
- `docs/MEMORY.md`
  - Recorded the new decision/constraint so future work keeps this optimization safe and intentional.
- `docs/WORKLOG.md`
  - Logged this round and fresh verification evidence.

**Verification**:
- RED: `yarn test tests/index/indexing.test.js` → **1 failed, 34 passed** (expected before implementation; build still read `tsconfig.json` even though all imports were relative)
- GREEN: `yarn test tests/index/indexing.test.js` → **35/35 passed**
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **44/44 passed**
- `yarn test` → **343/343 passed**

**Outcome**:
- Common projects using only relative imports now avoid unnecessary config IO on both index build and indexed query paths.
- Safety remains intact because alias loading is skipped only when config rules cannot affect the result.
- End-user workflow is still unchanged:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Make auto skill detection signal-first to avoid wasted filesystem checks

**Action**: Optimized the route/skill-detection hot path so Claude/Codex only check whether a skill file exists **after** the prompt/tool/file signals actually match that skill. Before this change, routing probed the whole skill catalog on every request, even when no signals matched.

**Changes applied**:
- `src/index/taskRouting.js`
  - Changed source-side route selection to score catalog entries first.
  - Filesystem existence checks now run only for candidate skills whose signals matched.
- `templates/.claude/ukit/index/route-task.mjs`
  - Synced the installed Codex/Claude route-task helper to the same signal-first behavior.
- `templates/.claude/hooks/skill-router.sh`
  - Updated the installed runtime hook so Claude routing also avoids probing every skill path when the event has no relevant matches.
- `tests/index/taskRouting.test.js`
  - Added regression coverage proving a no-signal route does not touch `.claude/skills/*` paths at all.
- `docs/MEMORY.md`
  - Recorded the new routing decision/constraint so future changes preserve cheap auto skill activation.
- `docs/WORKLOG.md`
  - Logged this round and fresh verification evidence.

**Verification**:
- RED: `yarn test tests/index/taskRouting.test.js` → **1 failed, 2 passed** (expected before implementation; no-signal routing still hit every skill path)
- GREEN: `yarn test tests/index/taskRouting.test.js` → **3/3 passed**
- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **55/55 passed**
- `yarn test` → **342/342 passed**

**Outcome**:
- Auto skill activation is now cheaper:
  - unmatched prompts stop paying useless skill-path IO
  - matched prompts only probe the minimal candidate set
- This keeps the product promise tighter:
  - AI still auto-detects and uses the right skill
  - teammates still only need **`ukit install`**
  - no extra commands or manual skill knowledge added

## 2026-04-15 — Cache alias-config resolution for faster index build/query hot paths

**Action**: Optimized source-code indexing again by caching resolved import-alias context (`tsconfig` / `jsconfig`) in-process and revalidating the config chain before reuse, so repeated index builds and indexed queries stop rereading unchanged alias config files. This round also fixed a correctness bug where local `extends: "./tsconfig.base"` was treated as if `.base` were the final extension, so the actual `./tsconfig.base.json` file could be skipped.

**Changes applied**:
- `src/index/importResolution.js`
  - Added in-process alias-context caching keyed by project root.
  - Added snapshot validation for the relevant config chain before reusing cached alias rules.
  - Tracked missing/present root config state so precedence changes still invalidate correctly.
  - Fixed local `tsconfig/jsconfig` extends resolution so dotted basenames like `./tsconfig.base` correctly resolve to `./tsconfig.base.json`.
- `templates/.claude/ukit/index/lib/index-core.mjs`
  - Synced the installed mirror so projects generated through `ukit install` get the same alias-config speedup and correctness fix.
- `tests/index/indexing.test.js`
  - Added regression coverage proving repeated unchanged index builds do not reread the same alias config files.
  - Added invalidation coverage proving changing the tsconfig chain refreshes alias resolution and updates indexed relations.
  - Strengthened alias coverage to use a non-default custom alias, so config-driven behavior is really exercised rather than being masked by fallback aliases.
- `docs/MEMORY.md`
  - Recorded the new decision/constraints around safe alias-config caching and dotted local extends resolution.
- `docs/WORKLOG.md`
  - Logged this optimization round and fresh verification evidence.

**Verification**:
- RED: `yarn test tests/index/indexing.test.js` → **2 failed, 32 passed** (expected before implementation; alias config was reread and config-chain changes did not invalidate indexed relations)
- GREEN: `yarn test tests/index/indexing.test.js` → **34/34 passed**
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **42/42 passed**
- `yarn test` → **341/341 passed**

**Outcome**:
- Repeated same-process index build/query flows waste less IO on unchanged alias configs.
- Source-code index correctness improved too:
  - custom alias relations stay accurate
  - dotted local tsconfig extends now resolve the right JSON file
- End-user workflow still does **not** change:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Speed up index rebuilds with bounded parallel parsing

**Action**: Optimized the most important hot path — source-code index refresh — by parsing changed code files in small parallel batches instead of one-by-one, while still writing deterministic artifacts in stable file order.

**Changes applied**:
- `src/index/buildIndex.js`
  - Added a bounded parse batch size for changed code files.
  - Switched changed-file parsing from sequential reads to small `Promise.all(...)` batches.
  - Kept symbol/import aggregation stable by appending batch results in input order after the parallel work completes.
- `templates/.claude/ukit/index/lib/index-core.mjs`
  - Synced the installed mirror so projects generated via `ukit install` get the same faster index-refresh behavior.
- `tests/index/indexing.test.js`
  - Added a regression test that proves multiple code files are read concurrently during an index build.
  - Also checks that indexed symbol artifacts still contain the expected files after the parallel parse path.
- `docs/MEMORY.md`
  - Recorded the new architectural decision/constraint so future optimization passes keep index refresh both fast and deterministic.
- `docs/WORKLOG.md`
  - Logged this round and fresh verification evidence.

**Verification**:
- RED: `yarn test tests/index/indexing.test.js` → **1 failed, 31 passed** (expected before implementation; changed code files were still parsed sequentially)
- GREEN: `yarn test tests/index/indexing.test.js` → **32/32 passed**
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **40/40 passed**
- `yarn test` → **339/339 passed**

**Outcome**:
- Index rebuilds are faster on changed-file workloads, which directly supports the highest-priority rule that AI must navigate source code from a fresh index as quickly as possible.
- Safety remains intact:
  - batching is bounded
  - artifact ordering stays deterministic
  - no teammate workflow changed
- End-user UX is still the same:
  - remember only **`ukit install`**
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Source-side verification-plan cache for repeated routed checks

**Action**: Optimized source-side verification planning so repeated identical `deriveVerificationPlan(...)` calls in the same Node process stop rereading/parsing project verification state when the indexed context and package/lock environment are unchanged.

**Changes applied**:
- `src/index/verificationPlan.js`
  - Added a project verification fingerprint from `package.json` + lockfiles.
  - Added a tiny in-process cache for project verification environment reuse (scripts + detected package manager).
  - Added a tiny in-process cache for full verification plans keyed by indexed context summary, effective task type, target file, risky skill set, and project verification fingerprint.
  - Kept invalidation conservative so package script changes or lockfile/package-manager changes force a fresh plan.
- `tests/index/verificationPlan.test.js`
  - Added regression coverage proving repeated identical inputs return the same plan object.
  - Added invalidation coverage proving package script changes miss the cache and update fallback commands.
- `docs/MEMORY.md`
  - Recorded the new cache decision/constraint so future optimization work stays index-first, `ukit install`-first, and stale-cache safe.
- `docs/WORKLOG.md`
  - Logged this optimization pass and fresh verification evidence.

**Verification**:
- RED: `yarn test tests/index/verificationPlan.test.js` → **1 failed, 5 passed** (expected before implementation; repeated identical inputs did not yet reuse the same object)
- GREEN: `yarn test tests/index/verificationPlan.test.js` → **6/6 passed**
- `yarn test tests/index/verificationPlan.test.js tests/index/taskRouting.test.js tests/index/indexing.test.js` → **39/39 passed**
- `yarn test` → **338/338 passed**

**Outcome**:
- Source-side routed verification planning is now faster and less wasteful in repeated same-process flows.
- Safety remains index-first: reuse only happens when the indexed context summary still matches and the verification environment fingerprint has not changed.
- No teammate-facing workflow changed: the team still only needs to remember **`ukit install`**, then open Claude/Codex and ask naturally.

## 2026-03-25 — Default gitignore hardening for AI workspace artifacts

**Action**: Updated UKit default gitignore block so `ukit install` automatically ignores local AI workspace artifacts and instruction files by default.

**Changes applied**:
- `src/core/ensureGitignore.js`
  - Added default UKit-managed ignore entries:
    - `.cache/`
    - `.antigravity/`
    - `.claude/`
    - `.codex/`
    - `AGENTS.md`
    - `CLAUDE.md`
    - existing UKit state/runtime entries
- `templates/.gitignore`
  - Synced template defaults with the same entries.
- `tests/core/ensureGitignore.test.js`
  - Updated expectations for new entries and inline-presence detection.

**Verification**:
- `yarn test tests/core/ensureGitignore.test.js tests/core/uninstall.test.js` → **43/43 passed**
- `yarn test tests/integration/installPipeline.test.js tests/cli/installCommand.test.js` → **27/27 passed**

**Outcome**:
- Fresh `ukit install` now auto-hardens `.gitignore` without manual edits.
- Ignored files remain readable by local tools (Claude/Codex/Antigravity); they are only excluded from git tracking.

## 2026-03-25 — Dynamic index discovery (no fixed folder assumption)

**Action**: Removed hard dependency on `src/tests/manifests`-only scanning so index works across unknown project structures (Nuxt/Next/custom folders).

**Changes applied**:
- `src/index/buildIndex.js`
  - Added dynamic scan-root fallback: if `src/tests/manifests` missing, scan project root.
  - Added excluded directory guardrail (`node_modules`, `.git`, `.cache`, `.next`, `.nuxt`, etc.).
  - Generalized test-file detection (tests folder, `__tests__`, `.test.*`, `.spec.*`).
  - Generalized hotspot path extraction (not only `src/...` paths).
- `src/index/queryIndex.js`
  - Relative import boost now resolves against actual indexed file set instead of `src/`/`tests/` prefix assumptions.
- Synced installed template index core:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - `.claude/ukit/index/lib/index-core.mjs`
- Added regression test for dynamic structures:
  - `tests/index/indexing.test.js` (pages/components/composables scenario without `src/tests/manifests`).

**Verification**:
- `yarn test tests/index/indexing.test.js tests/integration/installPipeline.test.js tests/manifest/adapterSync.test.js` → **31/31 passed**
- `yarn index:build` → built non-empty index (`files: 55`, `symbols: 71`, `imports: 192`)

**Outcome**:
- Indexer now works on projects even when folder layout is unknown ahead of time.

## 2026-03-25 — Codex adapter rollout: settings + index-first policy

**Action**: Expanded Codex adapter so `ukit install` now installs Codex rulebase files and uses `.cache/index` as first-class triage evidence.

**Changes applied**:
- Added new Codex templates:
  - `templates/.codex/settings.json`
  - `templates/.codex/settings.local.json`
- Updated manifest + adapter wiring:
  - `manifests/platform.full.yaml` (added `multi-codex-settings-json`, `multi-codex-settings-local`)
  - `src/cli/adapters.js`
  - `src/manifest/selectItems.js`
- Improved Codex guidance:
  - `templates/.codex/README.md` (index-first loop via `.codex/ukit/index/*`)
  - `README.md`
  - `templates/docs/INSTALL.md`
  - `docs/INSTALL.md`
- Added Doctor visibility for Codex installs:
  - `src/cli/commands/doctor.js` now validates `.codex/README.md`, `.codex/settings.json`, `.codex/settings.local.json` when Codex adapter is tracked.
- Added integration coverage:
  - `tests/integration/installPipeline.test.js` now asserts Codex settings files are installed.

**Verification**:
- `yarn test tests/integration/installPipeline.test.js tests/manifest/adapterSync.test.js tests/manifest/selectItems.test.js tests/cli/install-prune.test.js` → **47/47 passed**
- `node ./bin/ukit diff --tools=claude,codex` shows:
  - `create .codex/settings.json`
  - `create .codex/settings.local.json`

**Outcome**:
- `ukit install` can provision Codex and Claude side-by-side without removing Claude assets.
- Codex behavior now has explicit safe-auto + index-first policy out of the box.

## 2026-03-22 — Remove command pack; switch to natural-language intent routing

**Action**: Implemented full removal of `.claude/commands` command pack and command adapter links. Routing now relies on natural-language intent signals in AGENTS/CLAUDE/rules.

**Changes applied**:
- Removed command manifest items: `command-ukit`, `command-ukit-{fix,build,review,test,brainstorm}`
- Removed adapter command links: `multi-antigravity-commands-link`, `multi-codex-commands-link`
- Deleted command files from both source and templates:
  - `.claude/commands/ukit.md`, `.claude/commands/ukit/*.md`
  - `templates/.claude/commands/ukit.md`, `templates/.claude/commands/ukit/*.md`
- Updated routing guidance to natural language in:
  - `AGENTS.md`, `CLAUDE.md`, `.antigravity/rules/rules.md`
  - `templates/AGENTS.md`, `templates/CLAUDE.md`, `templates/.antigravity/rules/rules.md`
- Updated references/UX text:
  - `README.md` (removed slash-command mention)
  - `src/cli/commands/install.js` (next-step message now says natural-language request)
  - `templates/docs/INSTALL.md`, `templates/docs/UKIT_USAGE_GUIDE.md` (removed slash-command guidance)
- Updated cleanup/migration behavior:
  - `src/core/uninstall.js` removed command fallback/link paths
  - `src/core/migrateLegacy.js` no longer deletes legacy colon command files
- Synced adapter config:
  - `src/cli/adapters.js`, `src/manifest/selectItems.js`

**Tests updated**:
- `tests/integration/installPipeline.test.js`
- `tests/core/uninstall.test.js`
- `tests/core/migrateLegacy.test.js`
- `tests/manifest/selectItems.test.js`

**Verification**:
- `yarn test` → **232/232 passed** (16 test files)

**Outcome**:
- UKit no longer installs/links command pack artifacts.
- Workflow is now intent-routed by natural language with lower overhead and fewer moving parts.

**Follow-up (same day)**:
- Applied minimal-agent rollout from prior plan:
  - `agent-orchestrator`, `agent-quality-reviewer`, `agent-library-researcher`, `agent-documenter`, `agent-postgres-specialist` set to `enabledByDefault: false`
  - `agent-feature-implementer` and `agent-bug-debugger` no longer depend on orchestrator
- Updated AGENTS templates/rules to explicitly state minimal-agent policy.
- Synced integration tests to expect minimal default agent set (feature+bug only).

**Verification (follow-up)**:
- `yarn test` → **232/232 passed**.

## 2026-03-22 — Implement balanced speed/quality docs-reading strategy

**Action**: Implemented the “balanced docs strategy” across active instructions, templates, hooks, and core agents to reduce over-analysis while preserving quality.

**Changes applied**:
- Added explicit speed/quality contract and latency targets:
  - Trivial ≤ 10s, Simple ≤ 45s, Non-trivial ≤ 120s
- Added graduated doc budget policy:
  - Trivial: no docs
  - Simple: `docs/MEMORY.md` only
  - Non-trivial: `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`
  - `docs/WORKLOG.md`: recent relevant entries only
- Added escalation gates:
  - escalate only for low confidence, ambiguity, high-risk scope, or source/doc mismatch
- Updated intent + policy files:
  - `AGENTS.md`, `CLAUDE.md`, `.antigravity/rules/rules.md`, `.antigravity/README.md`, `README.md`
  - `templates/AGENTS.md`, `templates/CLAUDE.md`, `templates/.antigravity/rules/rules.md`, `templates/.antigravity/README.md`, `templates/.codex/README.md`
- Updated hook guidance:
  - `.claude/hooks/session-start.md`, `.claude/hooks/reinject-context.sh`
  - `templates/.claude/hooks/session-start.md`, `templates/.claude/hooks/reinject-context.sh`
- Updated minimal agents to follow new reading budget:
  - `.claude/agents/feature-implementer.md`, `.claude/agents/bug-debugger.md`
  - `templates/.claude/agents/feature-implementer.md`, `templates/.claude/agents/bug-debugger.md`

**Verification**:
- `yarn test` → **232/232 passed**.

**Outcome**:
- Docs-reading is now rule-first with explicit escalation triggers, reducing unnecessary analysis overhead while retaining quality controls for risky/ambiguous tasks.

**Refinement (same pass)**:
- Removed remaining high-overhead wording that forced docs updates after every task.
- Normalized docs-discipline text to “significant/non-trivial work” in:
  - `.antigravity/rules/rules.md`
  - `templates/.antigravity/rules/rules.md`
  - `templates/.codex/README.md`
  - `templates/AGENTS.md`

**Verification (refinement)**:
- `yarn test` → **232/232 passed**.

## 2026-03-22 — Agent slimming plan (phase 2 cleanup)

**Action**: Completed agent footprint reduction by removing non-core agent artifacts from manifest and templates, keeping only minimal core specialists.

**Changes applied**:
- Removed manifest items entirely:
  - `agent-orchestrator`
  - `agent-quality-reviewer`
  - `agent-library-researcher`
  - `agent-postgres-specialist`
  - `agent-documenter`
- Deleted corresponding local + template agent files:
  - `.claude/agents/{orchestrator,quality-reviewer,library-researcher,postgres-specialist,documenter}.md`
  - `templates/.claude/agents/{orchestrator,quality-reviewer,library-researcher,postgres-specialist,documenter}.md`

**Kept**:
- `feature-implementer`
- `bug-debugger`

**Verification**:
- `yarn test` → **232/232 passed**.

**Outcome**:
- Agent surface is now materially smaller with lower maintenance and less routing overhead while preserving core implementation/debug quality paths.

## 2026-03-22 — Remove MCP from UKit

**Action**: Removed all MCP multi-model delegation infrastructure from UKit. User's AI gateway handles routing natively — no OpenAI MCP integration needed.

**Removed**:
- All 43 MCP manifest items (mcp-skill, setup-mcp-script, docs-mcp-summary, mcp-server, mcp-config, mcp-requirements, mcp-core-*, mcp-tools-*, mcp-prompts-*, mcp-conventions-*, mcp-tests) from `manifests/platform.full.yaml`
- `templates/mcp/` directory (entire Python MCP server: server.py, core/, tools/, prompts/, conventions/, tests/)
- `templates/.claude/skills/mcp-delegation/` (SKILL.md)
- `templates/docs/MCP_IMPLEMENTATION_SUMMARY.md`
- `templates/scripts/setup-mcp.sh`
- "External Model Delegation" section from `templates/CLAUDE.md` and `templates/AGENTS.md`
- All MCP references from `templates/docs/INSTALL.md` and `templates/docs/UKIT_USAGE_GUIDE.md`

**Updated**:
- `manifests/platform.full.yaml` — MCP section comment and all 43 items removed
- `templates/CLAUDE.md` — removed MCP delegation section, updated Speed Rule
- `templates/AGENTS.md` — removed MCP delegation section
- `templates/docs/INSTALL.md` — rewritten without MCP setup/troubleshooting content
- `templates/docs/UKIT_USAGE_GUIDE.md` — rewritten without MCP tool references
- `src/core/uninstall.js` — added `.claude/ukit/mcp` and `setup-mcp.sh` paths for cleanup of any previously-installed MCP

**Note**: `templates/.claude/skills/mcp-delegation/` must be deleted manually (rm denied in session). Run:
```bash
rm -rf templates/.claude/skills/mcp-delegation
```

**Verification**: `yarn test` → 100/100 passed. No test changes needed (MCP was never test-covered).

**Outcome**: MCP fully removed from UKit. Source code lighter. `ukit uninstall` still cleans up any previously-installed MCP files.

---

## 2026-03-22 — MCP Removal Follow-up (Code Review Cleanup)

**Action**: Second-pass cleanup after code review found MCP references missed in initial removal.

**Fixes applied**:
1. Agent files — removed all MCP tool calls (`gpt_code`, `gpt_reason`, `draft_sql`, `write_doc`, `review_code`, `brainstorm`, `batch_code`), `MCP_USED` report fields, and MCP-specific rules from all 7 agents: `bug-debugger`, `library-researcher`, `postgres-specialist`, `quality-reviewer`, `documenter`, `feature-implementer`, `orchestrator`
2. Command files — removed MCP references from `ukit/review.md`, `ukit/fix.md`, `ukit/build.md`, `ukit.md`
3. `.gitignore` — removed 5-line MCP venv/python/pyc block
4. `env-example` manifest item — missed in first pass; removed from `manifests/platform.full.yaml`
5. `templates/ukit/.env.example` — deleted (entire file was MCP API key config)
6. `templates/docs/MCP_IMPLEMENTATION_SUMMARY.md` — deleted
7. `src/core/uninstall.js` — added `.claude/ukit/.env.example` to cleanup paths

**Files changed**:
- `templates/.claude/agents/` — 7 agent files cleaned
- `templates/.claude/commands/ukit.md`, `ukit/review.md`, `ukit/fix.md`, `ukit/build.md` — 4 files cleaned
- `templates/.gitignore` — MCP block removed
- `manifests/platform.full.yaml` — `env-example` item removed
- `src/core/uninstall.js` — +1 cleanup path
- `docs/WORKLOG.md` — updated prior note

**Note**: `templates/.claude/skills/mcp-delegation/` must be deleted manually (rm denied in session). Run:
```bash
rm -rf templates/.claude/skills/mcp-delegation
```

**Verification**: `yarn test` → 100/100 passed.

**Outcome**: MCP fully scrubbed from all template files. No MCP references remain in any installable template except the blocked `mcp-delegation` skill directory.

---

## 2026-03-22 — CTO Review Bug Fix (5 issues)

**Action**: Fixed all bugs found in CTO-level review after initial handoff prep.

**Fixes applied**:
1. `uninstall.js` — added missing Codex adapter paths (`.codex/skills`, `.codex/commands`, `.codex/ukit`, `.codex/README.md`) and Antigravity paths (`.antigravity/commands`, `.antigravity/ukit`). `ukit uninstall` now leaves no ghost files.
2. `hook-worklog-session-start` manifest → `overwrite_with_backup` (was `append`). Prevents content duplication on every reinstall when variables change.
3. `doctor.js` → `process.exitCode = 1` when any check fails. Health gate now works in CI.
4. `diff.js` now accepts `--tools` flag (same as `install`). Created shared `src/cli/adapters.js` module to avoid duplicating adapter config between commands.
5. `OPTIONAL_ADAPTER_ITEM_IDS` exported from `selectItems.js`. Added `tests/manifest/adapterSync.test.js` — 2 tests that enforce the two adapter lists always stay in sync. Future developers cannot add an adapter without the test catching the mismatch.

**Files changed**:
- `src/core/uninstall.js` — +6 Codex/Antigravity paths
- `manifests/platform.full.yaml` — `hook-worklog-session-start` mergeStrategy: append → overwrite_with_backup
- `src/cli/commands/doctor.js` — added exit code logic
- `src/cli/adapters.js` — NEW shared module (extracted from install.js)
- `src/cli/commands/install.js` — refactored to import from adapters.js
- `src/cli/commands/diff.js` — added --tools support via adapters.js
- `src/cli/index.js` — pass argv to diff command
- `src/manifest/selectItems.js` — export OPTIONAL_ADAPTER_ITEM_IDS
- `tests/manifest/adapterSync.test.js` — NEW sync enforcement test

**Verification**: `yarn test` → 100/100 passed (8 test files, +1 new file, +2 new tests).

**Outcome**: All 5 bugs fixed. Adapter config is now a single source of truth. Handoff-safe.

---

## 2026-03-22 — Comprehensive Bug Fix (6 issues)

**Action**: Fixed all critical bugs and gaps found in full project review.

**Fixes applied**:
1. `docs-memory`, `docs-project`, `docs-worklog` → `skip` (was `overwrite_with_backup` — would destroy AI knowledge on re-install)
2. `selectItems.js` OPTIONAL_ADAPTER_ITEM_IDS — added 5 missing IDs (`multi-antigravity-ukit-link`, all 4 codex items); `--tools=none` now actually suppresses all optional adapters
3. `gitignore-root` → `skip` (was conflicting with `ensureGitignore()`)
4. `claude-settings-json`, `claude-settings-local`, `root-claude-md`, `root-agents-md` → `skip` (user customizations preserved on re-install)
5. All 41 `mcp-*` and `setup-mcp-script` items → `enabledByDefault: false` (MCP is opt-in, not installed by default)
6. `docs/PROJECT.md` — updated stale "docs orient" text to match new docs-centric philosophy

**Files changed**:
- `manifests/platform.full.yaml` — 8 strategy changes + 41 enabledByDefault changes
- `src/manifest/selectItems.js` — OPTIONAL_ADAPTER_ITEM_IDS expanded
- `tests/integration/installPipeline.test.js` — 2 tests updated to reflect skip behavior
- `docs/PROJECT.md` — session start routine wording updated

**Verification**: `yarn test` → 98/98 passed.

**Outcome**: Project is safe for handoff. Re-install no longer destroys user/AI-filled content.

---

## 2026-03-22 — Pre-Release Production Readiness Fixes

**Action**: Full production-readiness audit (code review + debug) before pre-release. Fixed all blocking issues.

**Issues found and fixed**:
1. `src/cli/commands/install.js` — **Dead MCP code**: removed `runMcpSetup()` function (20 lines), the MCP script check block, and 3 unused imports (`spawn`, `chmod`, `existsSync`). This code would print "[UKit] Running MCP setup..." and exec a bash script if a user happened to still have the old setup-mcp.sh — unexpected behavior since MCP was removed.
2. `package.json` — Added `files` field (`bin/`, `src/`, `templates/`, `manifests/`). Without it, `npm publish` would bundle tests/, docs/, dev files, and anything not in `.npmignore`.
3. `package.json` — Added `keywords` for npm registry discoverability.
4. `README.md` — Updated "Current Status" from "active design/build stage" → "pre-release".

**Verified good (no issues)**:
- Path traversal protection in `validateManifest.js` ✅
- Atomic writes (`fileOps.js` temp+rename) ✅
- Exit codes (`bin/ukit` sets `exitCode = 1` on error, `doctor.js` on failed checks) ✅
- Non-interactive TTY detection before prompting ✅
- Windows symlink/junction support ✅
- Dependency cycle detection in `selectItems.js` ✅

**Files changed**:
- `src/cli/commands/install.js` — removed dead MCP code + 3 unused imports
- `package.json` — added `files` + `keywords`
- `README.md` — updated status

**Verification**: `yarn test` → 100/100 passed.

**Outcome**: Codebase is clean for pre-release publish. No dead code, no misleading output, npm publish will include only the correct files.

---

## 2026-03-23 — Doctor, hooks, and docs fixes

**Action**: Added CLI safeguards and preserved metadata for hooks, improved docs, and expanded permissions.

**Fixes applied**:
1. `src/cli/commands/doctor.js`/`src/cli/index.js` — Parse doctor args, show help via `--help/-h`, reject unknown flags, and guard the new help handler at the router level to prevent silent passes.
2. `src/core/buildPlan.js`/`src/core/applyPlan.js` — Thread template file modes through plan entries (including auto-discovered templates) and restore them after writing so hooks remain executable after install.
3. `manifests/platform.full.yaml` — Install the root-cause-tracing `find-polluter.sh` script alongside its SKILL and keep it in `install.json` metadata.
4. `templates/.claude/settings.local.json` — Allow `Bash(pnpm:*)` and `Bash(npm:*)` so the hook policy aligns with the detected package manager.
5. `README.md` — Update test suite counts (209 tests / 16 files) and log the change in `docs/WORKLOG.md`.
6. Tests: extended `tests/cli/index.test.js` to cover doctor help routing and `tests/core/applyPlan.test.js` to assert mode preservation.

**Verification**: `yarn test tests/cli/index.test.js tests/core/applyPlan.test.js`

## 2026-03-22 — PM Review Fixes (README + INSTALL)

**Action**: Fixed all issues found in PM-level review of UKit.

**Fixes applied**:
1. `README.md` — Removed entire "Multi-Model Delegation (Optional)" section (75 lines: GPT-5.2/Codex-mini/GLM references, setup instructions, file structure, tools)
2. `README.md` — Removed `ukit restore [backupId]` from Commands (command was deleted in prior session but README not updated)
3. `README.md` — Removed `ukit/mcp/` and `ukit/scripts/` from "Installed Structure"
4. `README.md` — Removed "Restore flow" from Completed Verification Coverage
5. `README.md` — Fixed test count: 102 → 100; removed "backup/restore" from integration test description
6. `README.md` — Removed "Monitor MCP token savings in production" from Next Milestones
7. `templates/docs/INSTALL.md` — Removed broken "Clean Reinstall" lines referencing `.env.example` (file was deleted)

**Files changed**:
- `README.md` — 6 edits
- `templates/docs/INSTALL.md` — 1 edit

**Verification**: Manual review. No test changes needed (template-only + README).

**Outcome**: README and INSTALL.md are now consistent with actual codebase. No references to removed features remain in user-facing docs.

---

## 2026-03-22 — CTO Full-Stack Review (6 bugs fixed)

**Action**: Comprehensive CTO-level audit — reviewed every source file, all templates, manifest, hooks, commands, agents, and tests for code bugs, process bugs, system conflicts, file conflicts, and logic conflicts.

**Bugs found and fixed**:

1. **`block-dangerous.sh` — false-positive regex (P0)**: Pattern `"rm -rf \."` in ERE matched `rm -rf ./dist`, `rm -rf ./node_modules`, etc. (any `rm -rf` on a dotted path) — blocking common, legitimate cleanup commands with a misleading "dangerous pattern" error message. Fixed to `"rm -rf \\.?\\.([[:space:]]|$)"` which only matches bare `rm -rf .` (current dir) and `rm -rf ..` (parent dir). Confirmed via 6-case bash test.

2. **`reinject-context.sh` — dead template file (P0)**: Template existed at `templates/.claude/hooks/reinject-context.sh` but was NOT in `manifests/platform.full.yaml` and `settings.json` had no `PreCompact` hook. The file would never be installed (`autoDiscoverTemplates: false`) and could never fire even if copied manually. Fixed: added `hook-reinject-context` to manifest with `overwrite_with_backup`, added `PreCompact` hook config to `settings.json` template, added cleanup path to `uninstall.js`.

3. **`quality-reviewer.md` — step numbering (P1)**: Workflow steps went 1 → 2 → 4 (Step 3 missing). Fixed: renamed "### 4. Verdict" to "### 3. Verdict".

4. **Root `.gitignore` — stale MCP block (P1)**: MCP entries (`.claude/ukit/mcp/.venv/`, `*.pyc`, `__pycache__/`, etc.) survived all prior MCP removal sessions. Template `.gitignore` was clean; only the installed project root copy had the stale block. Removed.

5. **`.npmignore` missing (P1)**: `package.json` `files` field includes `templates/` which contains `.DS_Store` files (macOS metadata). Without `.npmignore`, these get bundled into the npm package. Added `.npmignore` excluding `.DS_Store`, `Thumbs.db`, `tests/`, `docs/`, `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.antigravity/`, `.codex/`.

6. **Root `CLAUDE.md` — stale MCP content (P1)**: The project's own CLAUDE.md still had the entire "External Model Delegation (Optional)" section (MCP tools, hard rules, details link). This survived because CLAUDE.md uses `mergeStrategy: skip` and was never updated manually after MCP removal. Removed the section and cleaned the "no MCP" mention from the Speed Rule.

**Also audited (verified clean)**:
- All 7 agents: orchestrator (structure ✓, decision trees ✓), feature-implementer ✓, quality-reviewer (step 3 now fixed ✓), bug-debugger ✓, library-researcher ✓, postgres-specialist ✓, documenter ✓
- All 5 commands: ukit.md ✓, build.md ✓, fix.md ✓, review.md ✓, test.md ✓
- Full src/ review: no dead code, no unused imports, no logic errors
- Manifest: all IDs unique, all dependencies valid, adapter sync verified
- Tests: 100/100, all correct, no false positives

**Files changed**:
- `templates/.claude/hooks/block-dangerous.sh` — regex fix
- `templates/.claude/hooks/reinject-context.sh` — (pre-existing) now wired up
- `manifests/platform.full.yaml` — added `hook-reinject-context` item
- `templates/.claude/settings.json` — added `PreCompact` hook section
- `src/core/uninstall.js` — added `reinject-context.sh` cleanup path
- `templates/.claude/agents/quality-reviewer.md` — step 3 fix
- `.gitignore` — MCP block removed
- `.npmignore` — NEW (excludes .DS_Store and dev files from npm publish)
- `CLAUDE.md` — MCP section removed

**Verification**: `yarn test` → 100/100 passed.

**Outcome**: All 6 bugs fixed. Project is clean for pre-release publish.

---

## 2026-03-22 — Test Suite Expansion (Coverage Audit)

**Action**: Full coverage audit of all source files. Identified 5 untested modules and wrote comprehensive unit tests for each.

**Gaps found (0 direct tests before this session)**:
1. `src/stack/detectStack.js` — drives pack detection (core/frontend/backend-api/postgres). Many detection paths (nuxt, typescript, docker, monorepo, flutter) were untested.
2. `src/core/ensureGitignore.js` — complex marker-block logic (create, append, replace, idempotent, no-duplicate).
3. `src/core/uninstall.js` — destructive operation; managed/unmanaged path distinction, empty-parent cleanup, return counts.
4. `src/context/detectProjectContext.js` — package manager inference (yarn.lock, pnpm-lock.yaml, packageManager field, npm fallback), project name inference.
5. `src/core/fileOps.js` (partial) — `writeFileAtomic`, `readJsonIfExists`, `escapeRegExp`, `pathExists` were untested.

**Files created**:
- `tests/stack/detectStack.test.js` — 24 tests (pack signals, individual flags, nuxt/prisma/docker/git/monorepo/typescript)
- `tests/core/ensureGitignore.test.js` — 7 tests (create, append, idempotency, stale-block replacement, user content preservation)
- `tests/core/uninstall.test.js` — 11 tests (managed removal, unmanaged safety, counts, skill dirs, legacy paths, adapter paths, empty-parent cleanup)
- `tests/context/detectProjectContext.test.js` — 12 tests (name fallback, all PM inference paths, runtime info)

**Files updated**:
- `tests/core/directoryLink.test.js` — added 13 tests for `writeFileAtomic`, `readJsonIfExists`, `escapeRegExp`, `pathExists`

**Verification**: `yarn test` → 167/167 passed (12 test files, +4 new files, +67 new tests).

**Outcome**: All core source modules now have direct unit tests. Test suite is production-ready.

---

## 2026-03-22 — Docs-Centric Philosophy Upgrade

**Action**: Strengthened docs-as-center principle across all templates and tool adapters.

**Key changes**:
- `ALWAYS read docs first` — removed "non-trivial only" qualifier from CLAUDE.md, AGENTS.md
- `ALWAYS log work after` — mandatory for all tasks, not just significant ones
- Framing shift: "docs orient" → "docs ARE the center"
- "source is truth" rule made explicit and immediate: if source ≠ docs → update docs immediately
- Token cost explicitly acknowledged as acceptable tradeoff for accuracy

**Files changed**:
- `templates/CLAUDE.md` — Rules section rewritten
- `templates/AGENTS.md` — Header + operating rules strengthened
- `templates/.claude/skills/delivery/SKILL.md` — New Docs-Centric Principle section added
- `templates/.antigravity/rules/rules.md` — Reading strategy + docs discipline updated
- `templates/.codex/README.md` — Same updates as antigravity

**Verification**: Manual review of all 5 files. No tests required (template-only changes).

**Outcome**: All 3 tool adapters (Claude Code, Antigravity, Codex) now enforce docs-first reading and docs-last writing as hard rules.

---

## 2026-03-22 — Third-Party Audit + Self-Audit Bug Fixes (4 issues)

**Action**: Fixed all bugs confirmed by third-party audit, plus 1 additional found in self-audit.

**Bugs fixed**:

1. **P0 — Data loss in `migrateLegacy.js`**: `cleanupLegacyPaths()` unconditionally deleted the entire `ukit/` directory (`rm -rf`) on every install. Any project with a user-owned `ukit/` directory would silently lose all content. Fixed: removed unconditional `ukit/` deletion; added empty-check — only removes `ukit/` root if it has no remaining files after clearing known UKit sub-paths.

2. **P1 — uninstall leaves state dir (self-audit)**: `uninstall.js` did not include `.claude/ukit/.ukit/` in managed paths. After `ukit uninstall`, the state dir with `install.json` + backups remained. `ukit doctor` still showed ✓ for state dir. Fixed: added `.claude/ukit/.ukit` to managed paths.

3. **P2 — CLI: `ukit --tools=none` failed with "Unknown command"**: `argv[0]` starting with `--` was treated as a command name, falling to the error throw. Fixed: detect flag-first argv, route to default `install` with full `argv`.

4. **Risk — uninstall: adapter dirs deleted recursively**: `removeLinkOrDir` on `.antigravity/skills` etc. would `rm -rf` if the user had a real directory there. Fixed: added `removeLinkOnly()` to `fileOps.js`; split `uninstall.js` adapter link paths to use `removeLinkOnly` (skips real directories).

**Files changed**:
- `src/core/migrateLegacy.js` — empty-check before removing `ukit/` root; added `fs` import
- `src/core/fileOps.js` — added `removeLinkOnly()`
- `src/core/uninstall.js` — added `.claude/ukit/.ukit` to managed paths; adapter link paths split to use `removeLinkOnly`; import `removeLinkOnly`
- `src/cli/index.js` — flag-first argv routes to default install with full argv; removed `normalizeCommand` helper
- `tests/core/migrateLegacy.test.js` — NEW: 8 tests for P0 safety
- `tests/cli/index.test.js` — NEW: 9 tests for P2 + routing
- `tests/core/uninstall.test.js` — added state-dir test + symlink-safety test

**Verification**: `yarn test` → 186/186 passed (14 test files, +2 new files, +18 new tests).

---

## 2026-03-22 — Bug Fixes Round 2 (5 issues from verified audit)

**Action**: Fixed all bugs from second third-party audit report.

**Bugs fixed**:

1. **P0 — uninstall deletes files UKit never created**: `uninstallUkit()` had no guard — it would delete `CLAUDE.md`, `AGENTS.md`, etc. in any project regardless of whether `ukit install` was ever run. Fixed by checking for `install.json` at `.claude/ukit/.ukit/install.json` before proceeding. If absent, returns `{ wasInstalled: false }` and skips all deletion. The `runUninstall` CLI command prints "UKit does not appear to be installed" in this case.

2. **P1 — `ukit uninstall --dry-run` executes real deletion**: Uninstall command didn't parse `--dry-run`. Added: `runUninstall` accepts `argv`, parses `--dry-run`, passes `dryRun: true` to `uninstallUkit()`. In dry-run mode, `uninstallUkit` computes which paths exist and returns `wouldRemove[]` without deleting. CLI prints the list. Also: `index.js` now passes `commandArgv` to `runUninstall`, and help text documents `--dry-run`.

3. **P1 — `ensureGitignore()` false-negative when entry is in a comment**: `content.includes(entry)` matched commented lines (e.g., `# placeholder .claude/ukit/.ukit/`), causing the function to skip adding the UKit block. Fixed: filter content to active (non-comment, non-empty) lines before checking presence.

4. **P2 — `adapterHasManagedFiles()` misses broken symlinks**: Used `pathExists()` → `fs.access()` which follows symlinks and throws on broken links. A stale symlink would be invisible, skipping the prompt to prune it. Fixed: replaced with `fs.lstat()` which succeeds on the link itself regardless of target.

5. **P0 Bug 2 (migrateLegacy) — verified still in place**: Confirmed `cleanupLegacyPaths()` no longer blindly deletes `ukit/` — it only removes the root if empty after clearing known sub-paths.

**Files changed**:
- `src/core/uninstall.js` — install guard (`wasInstalled`) + dry-run support
- `src/cli/commands/uninstall.js` — parse `--dry-run`, handle `wasInstalled: false`
- `src/cli/index.js` — pass `commandArgv` to `runUninstall`; add `--dry-run` to help text
- `src/core/ensureGitignore.js` — filter to active lines before entry check
- `src/cli/commands/install.js` — `adapterHasManagedFiles` uses `fs.lstat`; added `fs` import
- `tests/core/uninstall.test.js` — rewrote with `markAsInstalled()` helper; added guard + dry-run tests
- `tests/core/ensureGitignore.test.js` — added comment false-negative test

**Verification**: `yarn test` → 189/189 passed (14 test files).

## 2026-03-23 — Draft PRD: Codebase Context Index + Fast Bugfix Workflow

**Action**: Authored a practical PRD and execution plan to reduce bug-fix latency via index-first debugging.

**Files changed**:
- `docs/PRD_CODEBASE_INDEX_FAST_BUGFIX.md` (new)

**Verification**:
- Documentation-only change (no code/runtime behavior changed).

**Outcome**:
- Defined target architecture for local code index (`.cache/index/*`), query commands (`index:build`, `index:query`, `bug:triage`), lane-based bugfix SOP, KPI metrics, rollout phases, and acceptance criteria.

## 2026-03-23 — Implement all PRD phases: index-first bugfix system

**Action**: Implemented full rollout from PRD: code index pipeline, query + triage commands, bugfix SOP docs, template/manifest integration, and tests.

**Changes applied**:
- New index/triage runtime modules:
  - `src/index/paths.js`
  - `src/index/buildIndex.js`
  - `src/index/queryIndex.js`
  - `src/bug/triageBug.js`
- New executable scripts:
  - `scripts/index/build-index.mjs`
  - `scripts/index/refresh-index.mjs`
  - `scripts/index/query-index.mjs`
  - `scripts/bug/triage.mjs`
- `package.json` updates:
  - Added scripts: `index:build`, `index:refresh`, `index:query`, `bug:triage`
  - Added `scripts/` to publish `files`
- Added bug-ops docs:
  - `docs/BUGFIX.md`, `docs/BUG_TEMPLATE.md`, `docs/BUG_INDEX.md`, `docs/BUG_METRICS.md`
- Added installable template docs equivalents:
  - `templates/docs/BUGFIX.md`, `templates/docs/BUG_TEMPLATE.md`, `templates/docs/BUG_INDEX.md`, `templates/docs/BUG_METRICS.md`
- Manifest + governance updates:
  - `manifests/platform.full.yaml` (new docs items: bugfix/template/index/metrics)
  - `AGENTS.md`, `CLAUDE.md`, `.antigravity/rules/rules.md` (index-first debug path)
  - `templates/AGENTS.md`, `templates/CLAUDE.md`, `templates/.antigravity/rules/rules.md` (same policy in templates)
- Documentation alignment:
  - `docs/CODE_MAP.md`, `docs/MEMORY.md`, `README.md`, `docs/PRD_CODEBASE_INDEX_FAST_BUGFIX.md`
- Added tests:
  - `tests/index/indexing.test.js` (build artifacts, query ranking, triage output)
- Git hygiene:
  - `.gitignore` now ignores `.cache/`

**Verification**:
- TDD RED step:
  - `yarn test tests/index/indexing.test.js` (failed initially: missing modules)
- GREEN step:
  - `yarn test tests/index/indexing.test.js` → 3/3 passed
- End-to-end tool checks:
  - `yarn index:build` (generated `.cache/index/*`)
  - `yarn index:query -- "writeFileAtomic EACCES"`
  - `yarn bug:triage -- "writeFileAtomic EACCES"`
- Full suite:
  - `yarn test` → **235/235 passed** (17 files)

**Outcome**:
- PRD phases are implemented in repo and templates.
- Bugfix flow now supports index-first triage with fast/deep lane decision and lightweight metrics scaffolding.

## 2026-03-23 — Shift index cache from UKit repo-only to UKit-installed target projects

**Action**: Implemented user-requested scope correction so cache/index tooling is shipped into generated projects by UKit, not just available in this repository.

**Changes applied**:
- Added target-project index tooling templates:
  - `templates/.claude/ukit/index/build-index.mjs`
  - `templates/.claude/ukit/index/refresh-index.mjs`
  - `templates/.claude/ukit/index/query-index.mjs`
  - `templates/.claude/ukit/index/triage.mjs`
  - `templates/.claude/ukit/index/lib/index-core.mjs`
- Added manifest items to install these scripts by default (core pack):
  - `ukit-index-core-lib`
  - `ukit-index-build-script`
  - `ukit-index-refresh-script`
  - `ukit-index-query-script`
  - `ukit-index-triage-script`
- Updated guidance/docs to use installed target-project commands:
  - `node .claude/ukit/index/build-index.mjs`
  - `node .claude/ukit/index/triage.mjs "<signature>"`
- Updated integration coverage:
  - `tests/integration/installPipeline.test.js` now checks scripts are installed and runnable in target project.

**Test reliability adjustment**:
- `tests/core/uninstall.test.js` helper `markAsInstalled()` now defaults to realistic tracked files list (modern install format) so uninstall tests validate current ownership-tracked behavior.

**Verification**:
- `yarn test tests/integration/installPipeline.test.js tests/index/indexing.test.js` → 28/28 passed.
- `yarn test` → **236/236 passed** (17 test files).

**Outcome**:
- UKit now installs runnable cache/index tooling into each target project at `.claude/ukit/index/*`.
- Fast index-based bug triage works where users actually debug code.

## 2026-03-23 — Add `ukit index` CLI command (and `ukit build index` alias)

**Action**: Implemented native UKit CLI routing for index tools so users no longer need to run `node .claude/ukit/index/*.mjs` manually.

**Changes applied**:
- Added `src/cli/commands/indexTools.js` with subcommands:
  - `ukit index build`
  - `ukit index refresh`
  - `ukit index query "..."`
  - `ukit index triage "..."`
- Added alias routing in `src/cli/index.js`:
  - `ukit build index` => `ukit index build`
- Updated help output and command docs (`README.md`).
- Added CLI routing tests in `tests/cli/index.test.js`.
- Fixed missing import in install pipeline:
  - `src/core/runInstallPipeline.js` now imports `readJsonIfExists`.

**Verification**:
- `yarn test tests/cli/index.test.js` → passed.
- `yarn test` → **238/238 passed**.

**Outcome**:
- Users can run index/cache flow via direct UKit command in project roots, with simpler UX and no manual node script call.

## 2026-03-23 — Auto-refresh cache via git hooks (`ukit index hooks install`)

**Action**: Added opt-in git-hook automation so index cache refreshes after commits/merges/checkouts without manual `ukit index refresh`.

**Changes applied**:
- New hook manager module:
  - `src/index/gitHooks.js`
  - installs/removes managed blocks in `.git/hooks/{post-commit,post-merge,post-checkout}`
  - hook block runs `node .claude/ukit/index/refresh-index.mjs`
- Extended CLI index command:
  - `ukit index hooks install`
  - `ukit index hooks remove`
  - help/usage updates in `src/cli/commands/indexTools.js` and `src/cli/index.js`
- Package-manager neutral triage recommendation:
  - `src/bug/triageBug.js`
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - now suggests test command based on detected PM (`pnpm/yarn/bun/npm`)
- Docs update:
  - `README.md` command list
- Added tests:
  - `tests/index/gitHooks.test.js`

**Verification**:
- `yarn test tests/index/gitHooks.test.js tests/cli/index.test.js` → passed.
- `yarn test` → **241/241 passed** (18 files).

**Outcome**:
- Users can enable automatic index refresh per project with one command, while keeping behavior opt-in and reversible.

## 2026-03-23 — `ukit install` now auto-builds cache and auto-enables refresh hooks

**Action**: Implemented mandatory behavior requested by user: running `ukit install` now immediately creates index cache and sets up auto-refresh hooks for the target project.

**Changes applied**:
- `src/cli/commands/install.js`
  - after install pipeline completes:
    - runs `buildCodeIndex({ rootDir: projectRoot })`
    - attempts `installIndexRefreshHooks({ projectRoot })`
  - hook install failure is non-fatal (install still succeeds, with clear message)
- Added tests:
  - `tests/cli/installCommand.test.js`
    - verifies index build + hook install are triggered by `runInstall`
    - verifies install remains successful when hook setup is unavailable

**Verification**:
- `yarn test tests/cli/installCommand.test.js tests/cli/index.test.js` → passed.
- `yarn test` → **243/243 passed** (19 files).

**Outcome**:
- Users no longer need to manually run cache initialization or hook setup after `ukit install`.
- Installed projects have cache ready immediately and auto-refresh wired by default in git repos.

## 2026-03-24 — Claude settings optimized for speed + safe autonomy

**Action**: Tuned Claude Code settings for faster response and lower permission friction while preserving safety gates.

**Changes applied**:
- Updated `.claude/settings.json`:
  - Enabled `fastMode: true`
  - Persisted fast mode across sessions (`fastModePerSessionOptIn: false`)
  - Disabled default long thinking (`alwaysThinkingEnabled: false`)
  - Set balanced reasoning budget (`effortLevel: "medium"`)
  - Added `permissions.defaultMode: "auto"`
  - Added guarded prompts for outward-impact operations (`git push`, `gh pr create/comment`, `gh issue comment`)
  - Added hard denies for destructive patterns (`git reset --hard`, force push, destructive `rm -rf` roots)
- `.claude/settings.local.json` left unchanged due project protection hook policy.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.
- `jq -e '.' .claude/settings.local.json` → valid JSON.

**Outcome**:
- Faster default interaction profile with explicit safety brakes on high-risk commands.
- Model pinning removed to respect user-level model selection.

## 2026-03-24 — Additional high-speed settings optimization pass

**Action**: Applied a second optimization pass for faster UX and lower prompt friction while keeping destructive safeguards.

**Changes applied**:
- Updated `.claude/settings.json`:
  - Lowered effort budget to `effortLevel: "low"`
  - Disabled extra UI/noise surfaces:
    - `includeGitInstructions: false`
    - `promptSuggestionEnabled: false`
    - `showThinkingSummaries: false`
    - `spinnerTipsEnabled: false`
    - `defaultView: "chat"`
  - Added focused allow-list for frequent low-risk operations:
    - core tools: `Read`, `Glob`, `Grep`, `Edit`, `Write`, `TodoWrite`, `TaskOutput`
    - common shell actions: `ls`, `node`, `yarn`, `corepack yarn`, `git status/diff/log`, `jq`
  - Kept outward-impact actions in `ask` and destructive commands in `deny`.
  - Added hook timeouts (`timeout: 8`) to PreToolUse/PreCompact commands to reduce tail latency from long-running hooks.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.

**Outcome**:
- Faster default interaction loop, fewer UX distractions, fewer permission prompts for routine work, with safety checks preserved for high-risk operations.

## 2026-03-24 — Max-speed permission mode enabled

**Action**: Switched project permission baseline to no-prompt mode for maximal execution speed.

**Changes applied**:
- Updated `.claude/settings.json`:
  - `permissions.defaultMode`: `"auto"` → `"dontAsk"`
  - Kept `ask` and `deny` high-risk guardrails unchanged.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.

**Outcome**:
- Lower permission interruption overhead in daily flow, while preserving hard blocks and explicit prompts for sensitive operations.

## 2026-03-24 — Quality-high tuning on top of fast profile

**Action**: Upgraded reasoning quality while preserving current fast execution profile and safety rules.

**Changes applied**:
- Updated `.claude/settings.json`:
  - `alwaysThinkingEnabled`: `false` → `true`
  - `effortLevel`: `"low"` → `"high"`
- Kept `fastMode: true` and existing `permissions` guardrails unchanged.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.

**Outcome**:
- Improved answer quality/depth with minimal workflow interruption, while retaining fast-mode responsiveness and current safety boundaries.

## 2026-03-24 — Synced optimized Claude settings into template defaults

**Action**: Propagated current project's optimized Claude settings profile into template settings for new UKit installs.

**Changes applied**:
- Updated `templates/.claude/settings.json` to match current optimized profile:
  - fast + quality settings (`fastMode`, `alwaysThinkingEnabled`, `effortLevel`)
  - reduced-noise UI settings
  - permission profile (`dontAsk` + allow/ask/deny)
  - hook timeout tuning (`timeout: 8`)

**Verification**:
- `jq -e '.' templates/.claude/settings.json` → valid JSON.

**Outcome**:
- New projects generated by UKit inherit the same high-speed + high-quality + safety-balanced Claude defaults.

## 2026-03-24 — Enabled auto-add allow rules on Bash permission requests

**Action**: Added automatic permission growth for Bash commands to reduce repeated manual allow-list updates.

**Changes applied**:
- Updated `.claude/settings.json`:
  - Added `hooks.PermissionRequest` for `matcher: "Bash"`
  - Hook parses requested Bash command and auto-appends `Bash(<binary>:*)` into `.claude/settings.local.json` `permissions.allow` when missing
  - Includes a danger filter: skips auto-allow for commands starting with `rm`, `sudo`, `dd`, `mkfs`, `shutdown`, `reboot`, `halt`, `poweroff`, `chown`, `killall`, `pkill`
- Synced same behavior to template defaults:
  - `templates/.claude/settings.json`

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.
- `jq -e '.' templates/.claude/settings.json` → valid JSON.

**Outcome**:
- Permission allow-list can expand automatically during usage, reducing repetitive manual updates while retaining basic destructive-command filtering.

## 2026-03-24 — Auto-add hook moved to reliable trigger path

**Action**: Switched auto-allow hook placement from `PermissionRequest` to `PreToolUse` on `Bash` so it always runs on Bash usage.

**Changes applied**:
- Updated `.claude/settings.json` and `templates/.claude/settings.json`:
  - Removed `hooks.PermissionRequest` auto-add block.
  - Added auto-add command as the first `hooks.PreToolUse` command under `matcher: "Bash"`.
  - Kept `block-dangerous.sh` as second Bash pre-hook.
  - Strengthened binary guard regex to only accept safe command token characters.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.
- `jq -e '.' templates/.claude/settings.json` → valid JSON.

**Outcome**:
- Auto-permission growth now triggers consistently on Bash tool usage in both current repo and future UKit-generated projects.

## 2026-03-24 — Implemented auto-prune lifecycle for Bash auto-allow rules

**Action**: Completed full auto-allow + auto-prune lifecycle so permissions can self-expand and self-clean over time.

**Changes applied**:
- New project hooks:
  - `.claude/hooks/auto-allow-bash.sh`
    - Runs on `PreToolUse` for `Bash`
    - Auto-adds `Bash(<binary>:*)` to `.claude/settings.local.json`
    - Tracks last usage in `.claude/ukit/permission-usage.json`
    - Skips risky binaries (`rm`, `sudo`, `dd`, etc.)
  - `.claude/hooks/auto-prune-bash.sh`
    - Runs on `SessionStart`
    - Prunes stale managed rules not seen within TTL (default 30 days, configurable by `CLAUDE_AUTO_ALLOW_TTL_DAYS`)
- Updated settings wiring:
  - `.claude/settings.json`
    - `PreToolUse/Bash`: `auto-allow-bash.sh` then `block-dangerous.sh`
    - `SessionStart`: `auto-prune-bash.sh`
  - `templates/.claude/settings.json` synced with same behavior
- Added template hook files for generated projects:
  - `templates/.claude/hooks/auto-allow-bash.sh`
  - `templates/.claude/hooks/auto-prune-bash.sh`
- Manifest updates:
  - `manifests/platform.full.yaml`
    - added `hook-auto-allow-bash`
    - added `hook-auto-prune-bash`
    - `claude-settings-json` now requires both new hooks
- Cleanup + ignore updates:
  - `src/core/ensureGitignore.js` includes `.claude/ukit/permission-usage.json`
  - `templates/.gitignore` includes `.claude/ukit/permission-usage.json`
  - `src/core/uninstall.js` fallback cleanup now includes `.claude/ukit/permission-usage.json`
- New hook scripts marked executable in project and templates.
- Updated tests:
  - `tests/core/ensureGitignore.test.js` expectations updated for new managed file

**Verification**:
- `jq -e '.' .claude/settings.json` and `jq -e '.' templates/.claude/settings.json` → valid JSON.
- `yarn test tests/core/ensureGitignore.test.js tests/core/uninstall.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js` → **95/95 passed**.

**Outcome**:
- Permissions can auto-learn frequent Bash binaries and automatically prune stale ones, reducing manual maintenance while keeping dangerous-command protections active.

## 2026-03-24 — Finalized auto-permission package stability

**Action**: Fixed hook JSON write bug that caused invalid `settings.local.json` / usage files in tests.

**Root cause**:
- Hook Node snippets wrote `"\\n"` (literal backslash+n) instead of a real newline, leaving trailing `\\n` in JSON files.

**Changes applied**:
- Updated newline writes in both runtime and template hooks:
  - `.claude/hooks/auto-allow-bash.sh`
  - `.claude/hooks/auto-prune-bash.sh`
  - `templates/.claude/hooks/auto-allow-bash.sh`
  - `templates/.claude/hooks/auto-prune-bash.sh`
- Kept test harness updates in `tests/hooks/autoPermissionHooks.test.js` (sync hook execution) and verified end-to-end behavior.

**Verification**:
- `yarn test tests/hooks/autoPermissionHooks.test.js tests/core/ensureGitignore.test.js tests/core/uninstall.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js`
- Result: **100/100 tests passed**.

**Outcome**:
- Auto-add, cap-based pruning, TTL pruning, audit logging, and reset flow are stable and fully validated.

---

## 2026-03-24 — Stale-cache guard final verification (query/triage/runtime-template)

**Action**: Performed a final verification pass to confirm 24h stale-cache gating remains stable across CLI, runtime scripts, and template scripts.

**Files changed**:
- `docs/WORKLOG.md` (this log entry only)

**Verification**:
- `yarn vitest --run tests/index/indexing.test.js tests/index/gitHooks.test.js tests/cli/index.test.js` → **22/22 passed**.
- `node scripts/index/refresh-index.mjs` → printed:
  - `[index:refresh] skipped (cache fresh)`
  - `lastRefresh: 2026-03-24T04:51:40.347Z`
- `node --check` passed for:
  - `.claude/ukit/index/{refresh-index,query-index,triage}.mjs`
  - `templates/.claude/ukit/index/{refresh-index,query-index,triage}.mjs`

**Outcome**:
- Confirmed behavior is correct: refresh runs only when cache is stale (>= 1 day) or forced, while query/triage paths remain syntax-valid and test-covered.

## 2026-03-25 — Enable auto mode + safe delete safeguards (project + templates)

**Action**: Switched Claude permissions to auto mode and refined delete protection so safe cleanup deletes can run automatically while risky deletes stay blocked.

**Changes applied**:
- Updated default permission mode:
  - `.claude/settings.json`: `permissions.defaultMode` set to `"auto"`
  - `templates/.claude/settings.json`: `permissions.defaultMode` set to `"auto"`
- Updated dangerous-command hook behavior:
  - `.claude/hooks/block-dangerous.sh`
  - `templates/.claude/hooks/block-dangerous.sh`
  - New behavior:
    - still blocks destructive delete targets (`/`, `~`, `.`, `..`) with `rm -rf`
    - allows `rm -rf` only for safe cleanup targets (`dist`, `build`, `coverage`, `.next`, `.nuxt`, `.turbo`, `tmp`, `.cache`, `node_modules`)
    - blocks `rm -rf` for non-whitelisted targets
- Updated install propagation behavior:
  - `manifests/platform.full.yaml`
  - `claude-settings-json.mergeStrategy`: `skip` → `overwrite_with_backup` so `ukit install` refreshes `.claude/settings.json` from template updates.

**Verification**:
- `jq -e '.' .claude/settings.json` and `jq -e '.' templates/.claude/settings.json` → valid JSON.
- `bash -n .claude/hooks/block-dangerous.sh` and `bash -n templates/.claude/hooks/block-dangerous.sh` → syntax OK.
- `yarn test tests/hooks/autoPermissionHooks.test.js` → **5/5 passed**.
- `yarn test tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js` → **52/52 passed**.

**Outcome**:
- UKit now defaults to Auto Mode for safer low-friction execution, with explicit guardrails around recursive deletes.
- `ukit install` now updates these Claude settings/hook improvements in existing projects (with backup behavior).

## 2026-04-15 — Add project-local docs-quality core skill

**Action**: Added a lighter default documentation workflow so installed projects route docs work to a project-local, source/index-first `docs-quality` skill instead of the heavier legacy `docs-manager`.

**Changes applied**:
- Added new core skill template:
  - `templates/.claude/skills/docs-quality/SKILL.md`
- Updated core manifest:
  - `manifests/platform.full.yaml`
  - `docs-quality` enabled by default in core
  - `docs-manager` moved to optional/legacy (`enabledByDefault: false`)
- Updated installed routers:
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.antigravity/rules/rules.md`
- Updated maintenance pairing guidance:
  - `templates/.claude/skills/repo-maintenance/SKILL.md`
- Extended install integration coverage:
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/integration/installPipeline.test.js` → **27/27 passed**.
- `yarn test` → **22/22 test files passed, 287/287 tests passed**.

**Outcome**:
- UKit keeps the teammate-facing rule simple: rerun `ukit install`; do not memorize extra commands.
- Documentation upkeep is now explicitly tied to source truth and index-backed code navigation, which helps AI find the right files faster and keeps docs from drifting.

## 2026-04-15 — Auto-activate matching skills from prompt + tool evidence

**Action**: Updated Claude/Codex-facing instructions so installed workspaces automatically trigger the right project-local skill from natural-language prompt signals and from early tool/file evidence, without requiring the user to name any skill.

**Changes applied**:
- Added mandatory auto skill activation guidance to:
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.codex/README.md`
  - `templates/.antigravity/rules/rules.md`
- Added Codex skill routing metadata:
  - `templates/.codex/settings.json`
- Updated human-facing docs so the product promise is explicit:
  - `README.md`
  - `QUICK_START.md`
  - `templates/docs/INSTALL.md`
- Extended install integration coverage:
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/integration/installPipeline.test.js` → **28/28 passed**.
- `yarn test` → **22/22 test files passed, 288/288 tests passed**.

**Outcome**:
- End users can stay in natural language after `ukit install`; they do not need to know skill names.
- Claude Code and Codex now get much stronger default instructions to select the right project-local skill immediately, including when the best signal appears only after tool usage.

## 2026-04-15 — Add runtime skill-router hook + post-compaction skill reminders

**Action**: Moved auto-skill activation one step deeper into runtime behavior by adding a Claude `skill-router` hook for prompt/tool events and teaching the compaction reinjection hook to carry recent skill-routing signals forward.

**Changes applied**:
- Added new hook:
  - `templates/.claude/hooks/skill-router.sh`
- Wired hook into Claude settings:
  - `templates/.claude/settings.json`
  - `UserPromptSubmit`
  - `PreToolUse` for Bash and Edit/Write
- Added manifest install entry:
  - `manifests/platform.full.yaml`
- Reinforced compaction/runtime context:
  - `templates/.claude/hooks/reinject-context.sh`
  - `templates/.claude/hooks/session-start.md`
- Strengthened cross-tool routing instructions:
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.antigravity/rules/rules.md`
  - `templates/.codex/README.md`
  - `templates/.codex/settings.json`
- Added tests:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/hooks/reinjectContextHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/hooks/reinjectContextHook.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **35/35 passed**.
- `yarn test` → **24/24 test files passed, 295/295 tests passed**.

**Outcome**:
- Claude-installed repos now have an actual routing hook, not just static instructions.
- Recent prompt/tool-derived skill signals survive compaction better, making it more likely that AI keeps using the right skill even after context compression.
- The teammate workflow still stays simple: rerun `ukit install`, then work in natural language.

## 2026-04-15 — Bridge skill routing into index context recommendations

**Action**: Extended the skill-router flow so it now stores a recommended `resolve-context` command plus a preview bundle from indexed source code, then surfaces that recommendation again during compaction/runtime guidance. Also aligned Codex config with the same index-context bridge.

**Changes applied**:
- Extended hook routing logic:
  - `templates/.claude/hooks/skill-router.sh`
  - stores `contextRecommendation.command`
  - stores `contextRecommendation.preview`
- Reinforced compaction hints:
  - `templates/.claude/hooks/reinject-context.sh`
- Kept session/runtime instructions aligned:
  - `templates/.claude/hooks/session-start.md`
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.antigravity/rules/rules.md`
  - `templates/.codex/README.md`
  - `templates/.codex/settings.json`
- Synced installed resolver output to include styles:
  - `templates/.claude/ukit/index/resolve-context.mjs`
- Made sure template hook source is tracked in repo:
  - `templates/.gitignore`
- Added tests:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/hooks/reinjectContextHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **38/38 passed**.
- `yarn test` → **24/24 test files passed, 298/298 tests passed**.

**Outcome**:
- UKit now pushes AI one step closer to true self-orchestration: choose the right skill, then immediately anchor to the smallest relevant indexed file bundle.
- This keeps the user-facing workflow unchanged (`ukit install` + natural language) while preserving the core product advantage that indexed source code drives fast, accurate file discovery.

## 2026-04-15 — Bridge routed state into verification recommendations

**Action**: Extended the skill-router flow again so it now derives a verification recommendation from the routed skill set and index context bundle, then surfaces that recommendation in compaction/runtime guidance and Codex config.

**Changes applied**:
- Extended routing hook:
  - `templates/.claude/hooks/skill-router.sh`
  - detects package manager / scripts
  - stores `verificationRecommendation`
  - prefers related-tests-first when available
  - widens to lint/typecheck/full test only when risk/scope justifies it
- Reinforced compaction guidance:
  - `templates/.claude/hooks/reinject-context.sh`
- Reinforced runtime/router docs:
  - `templates/.claude/hooks/session-start.md`
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.antigravity/rules/rules.md`
  - `templates/.codex/README.md`
  - `templates/.codex/settings.json`
- Added tests:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/hooks/reinjectContextHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **41/41 passed**.
- `yarn test` → **24/24 test files passed, 301/301 tests passed**.

**Outcome**:
- UKit now has a stronger self-orchestration chain:
  - prompt/tool evidence → skill
  - skill → indexed context bundle
  - context bundle + risk → verification recommendation
- This keeps the teammate-facing workflow unchanged (`ukit install`) while moving more operational judgment into AI/runtime logic where it belongs.

## 2026-04-15 — Add first-class verification helper / lane

**Action**: Added a real verification helper on top of the routed verification bridge so AI can call a concrete lane (`ukit index verify` in repo development or installed `verify-context.mjs`) rather than relying only on hook hints.

**Changes applied**:
- Added source verification planner:
  - `src/index/verificationPlan.js`
- Added CLI support:
  - `src/cli/commands/indexArgs.js`
  - `src/cli/commands/indexTools.js`
  - new subcommand: `ukit index verify "<intent>" [--target <file>] [--type ...]`
- Added installed helper:
  - `templates/.claude/ukit/index/verify-context.mjs`
- Wired template installation:
  - `manifests/platform.full.yaml`
  - `templates/.gitignore`
- Reinforced routed verification state/config:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/hooks/reinject-context.sh`
  - `templates/.codex/settings.json`
  - `templates/.codex/README.md`
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.antigravity/rules/rules.md`
- Added tests:
  - `tests/index/verificationPlan.test.js`
  - updated `tests/cli/indexTools.test.js`
  - updated `tests/hooks/skillRouterHook.test.js`
  - updated `tests/hooks/reinjectContextHook.test.js`
  - updated `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/cli/indexTools.test.js tests/index/verificationPlan.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **47/47 passed**.
- `yarn test` → **25/25 test files passed, 305/305 tests passed**.

**Outcome**:
- UKit now has a more executable self-orchestration stack:
  - prompt/tool evidence → skill
  - skill → index context
  - context → verification recommendation
  - verification recommendation → concrete helper lane
- The teammate experience still stays simple: rerun `ukit install`, then just work in natural language.

## 2026-04-15 — Add execution policy on top of routed verification

**Action**: Tightened the verification loop again so routed verification is no longer just “what commands are relevant,” but also “what should AI do next” — auto-run targeted checks when localized, widen for shared/risky scope, and ask before blanket broad runs when the index could not localize tests.

**Changes applied**:
- Extended source verification planner:
  - `src/index/verificationPlan.js`
  - now returns `executionPolicy`
- Extended repo CLI output:
  - `src/cli/commands/indexTools.js`
- Extended installed runtime helpers/hooks:
  - `templates/.claude/ukit/index/verify-context.mjs`
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/hooks/reinject-context.sh`
- Extended adapter/runtime guidance:
  - `templates/.codex/settings.json`
  - `templates/.codex/README.md`
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.antigravity/rules/rules.md`
  - `templates/.claude/hooks/session-start.md`
  - `README.md`
  - `templates/docs/INSTALL.md`
- Added/updated tests:
  - `tests/index/verificationPlan.test.js`
  - `tests/cli/indexTools.test.js`
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/hooks/reinjectContextHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/index/verificationPlan.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **50/50 passed**.

**Outcome**:
- UKit now tells Claude/Codex not just *which* verification lane fits indexed context, but also *how aggressively to execute it*.
- This keeps the human workflow unchanged:
  - teammates still remember only `ukit install`
  - AI still leans on indexed source code first
  - verification gets more automatic without defaulting to wasteful blanket runs

## 2026-04-15 — Turn verification policy into a real runtime guard

**Action**: Took the next step after execution policy by adding a real Claude PreToolUse guard that reads routed verification policy/state and blocks broad verification when AI tries to skip indexed targeted lanes or when a full-suite run lacks explicit user confirmation.

**Changes applied**:
- Added new runtime guard hook:
  - `templates/.claude/hooks/verification-guard.sh`
- Wired hook into installed Claude settings before skill-router for Bash:
  - `templates/.claude/settings.json`
  - `manifests/platform.full.yaml`
  - `templates/.gitignore`
- Preserved explicit broad-run user intent across later tool-only reroutes:
  - `templates/.claude/hooks/skill-router.sh`
- Reinforced aligned adapter/runtime docs:
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
  - `templates/.codex/README.md`
  - `templates/.codex/settings.json`
  - `templates/.antigravity/rules/rules.md`
  - `templates/.claude/hooks/session-start.md`
  - `templates/.claude/hooks/reinject-context.sh`
- Added/updated tests:
  - `tests/hooks/autoPermissionHooks.test.js`
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/hooks/reinjectContextHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/hooks/autoPermissionHooks.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **56/56 passed**.

**Outcome**:
- Claude now has a real guardrail that keeps verification index-first:
  - targeted tests first when localized
  - fallback checks only in routed order
  - explicit confirmation required for broad risky suites when the index could not localize tests
- The teammate workflow still does **not** change:
  - install/refresh with `ukit install`
  - open AI tool
  - ask naturally

## 2026-04-15 — Add first-class task-routing helper for Codex

**Action**: Added a real routing helper (`route-task`) so Codex can derive the same kind of concrete next-step plan Claude gets from hooks: matching skills, indexed context command, verification helper, execution policy, and immediate next action from one prompt/tool snapshot.

**Changes applied**:
- Added source routing planner:
  - `src/index/taskRouting.js`
- Added repo CLI support:
  - `src/cli/commands/indexArgs.js`
  - `src/cli/commands/indexTools.js`
  - new subcommand: `ukit index route "<prompt>" [--tool-command <cmd>] [--target <file>]`
- Added installed helper:
  - `templates/.claude/ukit/index/route-task.mjs`
  - reachable in Codex via `.codex/ukit/index/route-task.mjs`
- Wired install/config:
  - `manifests/platform.full.yaml`
  - `templates/.gitignore`
  - `templates/.codex/settings.json`
  - `templates/.codex/README.md`
- Added tests:
  - `tests/index/taskRouting.test.js`
  - updated `tests/cli/indexTools.test.js`
  - updated `tests/integration/installPipeline.test.js`
  - integration now executes the installed helper directly

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/integration/installPipeline.test.js` → **41/41 passed**.

**Outcome**:
- Codex now has a concrete AI-side helper that can say:
  - which skill(s) fit
  - which indexed context command to use
  - which verification helper/policy applies
  - what the immediate next action should be
- This strengthens the cross-adapter goal without changing the human workflow:
  - teammates still remember only `ukit install`
  - AI still works off indexed source code first

## 2026-04-15 — Share recent route memory across Claude + Codex

**Action**: Unified the route-state shape so Claude `skill-router` and Codex `route-task` now converge on the same shared workspace state file, including `source` and `nextAction`, and reinject/continuation guidance can resume from that shared memory.

**Changes applied**:
- Extended Claude hook state:
  - `templates/.claude/hooks/skill-router.sh`
  - now stores `source=skill-router`
  - now stores `nextAction`
- Extended Codex helper persistence:
  - `templates/.claude/ukit/index/route-task.mjs`
  - now writes `.claude/ukit/skill-router-state.json`
  - now preserves prior explicit user prompt from shared state when needed
- Extended reinject guidance:
  - `templates/.claude/hooks/reinject-context.sh`
  - now surfaces `Recent routed next step`
- Reinforced adapter/runtime docs/config:
  - `templates/.codex/settings.json`
  - `templates/.codex/README.md`
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
- Added/updated tests:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/hooks/reinjectContextHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **48/48 passed**.

**Outcome**:
- Claude and Codex now have a shared recent routing memory:
  - latest skill set
  - indexed context recommendation
  - verification plan/policy
  - immediate next step
- This reduces route drift across adapters while keeping the teammate workflow unchanged:
  - `ukit install`
  - open AI
  - speak naturally

## 2026-04-15 — Compact route memory to reduce token + runtime waste

**Action**: Compressed the routed shared state into a compact `routeSummary`, trimmed routed hook output down to lean summaries, and collapsed reinject route-state extraction into a single pass so adapters keep using indexed evidence without spraying extra tokens.

**Changes applied**:
- Added compact route summary generation:
  - `src/index/taskRouting.js`
  - `templates/.claude/ukit/index/route-task.mjs`
  - summary now captures the smallest useful lane:
    - task type
    - top routed targets/tests/styles
    - verification policy
    - immediate next action / helper hint
- Slimmed route consumers:
  - `src/cli/commands/indexTools.js`
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/hooks/reinject-context.sh`
  - route output now prefers one compact line instead of multiple verbose context/verify/next-step lines
- Reduced reinject overhead:
  - `templates/.claude/hooks/reinject-context.sh`
  - state is now parsed once per hook run instead of multiple separate Node invocations
- Updated tests:
  - `tests/index/taskRouting.test.js`
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/hooks/reinjectContextHook.test.js`
  - `tests/cli/indexTools.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/cli/indexTools.test.js tests/integration/installPipeline.test.js` → **54/54 passed**.
- `yarn test` → **320/320 passed**.

**Outcome**:
- Still index-first:
  - routing/context/verification are still derived from indexed source code
- Faster + less noisy:
  - fewer spawned helper processes
  - fewer repeated hook lines
  - smaller routed memory surfaces after compaction
- Human workflow stays unchanged:
  - teammates still only need `ukit install`
  - AI handles the routing details automatically

## 2026-04-15 — Make verification guard consume compact route lanes first

**Action**: Extended compact route memory so verification runtime can enforce order from `routeSummary` directly, and fixed a guard bug where the exact routed primary test command could be blocked before it was ever allowed to run.

**Changes applied**:
- Enriched compact route summaries with verification order:
  - `src/index/taskRouting.js`
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
  - `routeSummary` now carries:
    - `primaryCommands`
    - `fallbackCommands`
    - `preferredOrder`
- Optimized runtime verification enforcement:
  - `templates/.claude/hooks/verification-guard.sh`
  - guard now prefers compact `routeSummary` data before falling back to verbose verification payloads
  - helper text can use compact helper hints instead of longer command strings
  - fixed false-block behavior so `run-primary-verification` commands are allowed immediately
- Added/updated tests:
  - `tests/hooks/autoPermissionHooks.test.js`
  - `tests/index/taskRouting.test.js`
  - `tests/hooks/skillRouterHook.test.js`

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/autoPermissionHooks.test.js` → **23/23 passed**.
- `yarn test tests/hooks/reinjectContextHook.test.js tests/cli/indexTools.test.js tests/integration/installPipeline.test.js` → **44/44 passed**.
- `yarn test` → **322/322 passed**.

**Outcome**:
- Still index-first:
  - verification guard is enforcing the route selected from indexed context
- Faster + more compact:
  - runtime can rely on `routeSummary` without needing the full verbose verification payload
- Safer:
  - the AI no longer gets stuck because the guard blocks the exact targeted test the router asked it to run first

## 2026-04-15 — Reuse identical route snapshots instead of recomputing them

**Action**: Added request-key based route reuse so repeated identical route requests short-circuit expensive context/verification recomputation when the selected skills and indexed snapshot have not changed.

**Changes applied**:
- Added route request-key persistence/reuse:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
  - reuse now keys off:
    - prompt/tool/file snapshot
    - preserved explicit prompt
    - selected skill set
    - adapter namespace
    - index generated timestamp
- Extended compact route summaries/state:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
  - state now stores `requestKey` and `indexGeneratedAtMs`
- Added/updated tests:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies duplicate same-input reroutes do not re-run indexed context resolution

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **45/45 passed**.
- `yarn test` → **324/324 passed**.

**Outcome**:
- Faster:
  - duplicate same-lane routing skips repeated resolve/verify work
- Still index-first:
  - reuse is invalidated when the indexed snapshot changes
- Still teammate-friendly:
  - no new human workflow added beyond `ukit install`

## 2026-04-15 — Cache direct helper calls to avoid repeated resolve/verify recompute

**Action**: Added lightweight helper-layer caches for installed `resolve-context` and `verify-context` commands so repeated identical helper invocations can reuse the last result instead of recomputing the same indexed context or verification lane again.

**Changes applied**:
- Added direct helper caches:
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
  - helper caches now store:
    - request key
    - index generated timestamp
    - cached result
- Added verification-environment invalidation:
  - `templates/.claude/ukit/index/verify-context.mjs`
  - verification cache key also includes package/lockfile fingerprint so script/package-manager changes force recomputation
- Added integration coverage:
  - `tests/integration/installPipeline.test.js`
  - verifies:
    - `resolve-context` reuses repeated same-input results
    - `verify-context` reuses repeated same-input results
    - `verify-context` invalidates when package scripts/environment change

**Verification**:
- `yarn test tests/integration/installPipeline.test.js` → **39/39 passed**.
- `yarn test` → **327/327 passed**.

**Outcome**:
- Faster:
  - repeated direct helper calls stop recomputing the same lane
- Still index-first:
  - helper caches invalidate when the indexed snapshot changes
- Still safe:
  - verification helper also invalidates when package-manager/script context changes
- Still teammate-simple:
  - no workflow change beyond `ukit install`

## 2026-04-15 — Compact persisted shared route state to reduce IO + parse waste

**Action**: Trimmed the shared route snapshot written to `.claude/ukit/skill-router-state.json` so adapters and hooks keep reading the same routed lane, but from a smaller persisted payload.

**Changes applied**:
- Compacted persisted route state:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
  - state now keeps only the fields runtime consumers actually need:
    - `activeSkills`: `id`, `path`
    - `routingContext`: last explicit prompt + target/intent/task type
    - `contextRecommendation`: command + compact preview
    - `verificationRecommendation`: mode + helper + compact commands/policy order
    - `nextAction`: type/command/helper
    - `routeSummary`: compact lane fields only
- Removed bulky duplicated data from disk state:
  - no persisted skill reasons/scores
  - no persisted verbose next-action reason/follow-up payloads
  - no persisted full preview/verification extras that current consumers do not need
- Updated tests:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies the compact persisted shape still supports reinject, verification guard, and route reuse

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/autoPermissionHooks.test.js` → **66/66 passed**.
- `yarn test` → **327/327 passed**.

**Outcome**:
- Smaller shared-state file:
  - less disk IO
  - less JSON parse work
  - less duplicated routed data
- Same behavior:
  - Claude/Codex/hook consumers still continue from the same routed lane
- Still aligned with the core UX:
  - teammates still only need `ukit install`
  - AI still routes itself from indexed source code

## 2026-04-15 — Drop persisted verbose recommendation objects from shared route state

**Action**: Took the shared-state compaction one step further by removing full persisted `contextRecommendation` / `verificationRecommendation` objects from the cross-adapter route snapshot and replacing them with compact `helpers` plus `routeSummary`.

**Changes applied**:
- Slimmed shared route state shape further:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
  - persisted state now prefers:
    - `helpers.contextCommand`
    - `helpers.verificationHelperCommand`
    - compact `nextAction`
    - compact `routeSummary`
  - no longer persists the bulkier nested recommendation objects
- Kept runtime compatibility:
  - `templates/.claude/hooks/verification-guard.sh`
  - guard now falls back through compact helpers when needed
- Updated tests:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/autoPermissionHooks.test.js` → **66/66 passed**.
- `yarn test` → **327/327 passed**.

**Outcome**:
- Even smaller shared-state file
- Less duplicated route data persisted to disk
- Same runtime behavior for Claude/Codex/hook consumers
- Still aligned with the team UX rule:
  - remember only `ukit install`

## 2026-04-15 — Minify transient machine-only JSON artifacts

**Action**: Switched transient route/cache/progress files to minified JSON serialization so UKit writes fewer bytes for machine-only artifacts.

**Changes applied**:
- Minified transient writes:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/hooks/verification-guard.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
- Added assertions:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies shared state and helper cache files are persisted compactly, not pretty-printed

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/hooks/autoPermissionHooks.test.js` → **61/61 passed**.
- `yarn test` → **327/327 passed**.

**Outcome**:
- Smaller machine-only artifacts on disk
- Less JSON parse/serialize overhead for hot-path caches/state
- No user workflow change:
  - teammates still only remember `ukit install`

## 2026-04-15 — Add tiny recent-entry caches for alternating routed/helper lookups

**Action**: Extended hot-path caches from “last request only” to a tiny recent-entry set so Claude/Codex can bounce between nearby tasks/files without recomputing indexed context every time.

**Changes applied**:
- Added shared recent-cache utility:
  - `templates/.claude/ukit/index/cache-utils.mjs`
- Upgraded installed helper caches from single-entry to tiny recent-entry caches:
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
- Added routed snapshot cache for hook/helper reuse:
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
  - shared cache file: `.claude/ukit/route-cache.json`
- Kept cache reuse safe:
  - helper keys still include index timestamp
  - verify cache still includes verification-environment fingerprint
  - route cache still keys off routed request fingerprint
- Updated install manifest:
  - `manifests/platform.full.yaml`
  - installs `cache-utils.mjs` with the other index helpers
- Added regression coverage for alternating A → B → A reuse:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **52/52 passed**.
- `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/autoPermissionHooks.test.js` → **70/70 passed**.
- `yarn test` → **331/331 passed**.

**Outcome**:
- Faster hot path when AI alternates between a few nearby tasks/files
- Less wasted indexed recomputation and JSON churn
- Cross-adapter continuity remains shared through `.claude/ukit/*`
- No teammate UX change:
  - still remember only `ukit install`
  - source-code index remains the primary map for fast file discovery

## 2026-04-15 — Add direct-target fast path for context resolution

**Action**: Optimized indexed context resolution for the most common flow: user/AI already knows the target file and just needs the smallest surrounding bundle fast.

**Changes applied**:
- Updated source context resolver:
  - `src/index/resolveContext.js`
  - when `targetFile` is explicit and task is `trivial`/`simple`, skip broad `queryCodeIndex(...)` unless the prompt explicitly asks for pattern/analog/cross-file discovery
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies:
    - direct fix-on-file tasks do **not** call broad query-index
    - pattern/analog prompts still **do** call broad query-index

**Verification**:
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **34/34 passed**.
- `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/autoPermissionHooks.test.js` → **70/70 passed**.
- `yarn test` → **333/333 passed**.

**Outcome**:
- Faster common-path context lookup for direct file edits/reviews
- Less unnecessary query-index work when relations/tests/styles around the explicit file already give enough indexed evidence
- Still index-first:
  - relations/analogs/tests/styles still come from source-code index artifacts
  - broad search still happens when the prompt truly asks for analogous/cross-file discovery
- Still teammate-simple:
  - nobody needs to remember anything beyond `ukit install`

## 2026-04-15 — Cache related-test lookups across repeated source-side context resolutions

**Action**: Optimized the source-side resolver hot path so repeated `resolveContext(...)` calls in the same process stop rereading and rebuilding analog/relation lookup maps every time.

**Changes applied**:
- Added source-side related lookup caches:
  - `src/index/relatedTests.js`
  - caches:
    - artifact reads for `analogs.json` / `relations.json`
    - built lookup maps for repeated same-root calls
  - added explicit `clearRelatedTestArtifactCache(...)`
- Switched source resolver to reuse shared related-test loader:
  - `src/index/resolveContext.js`
- Ensured rebuild invalidates the new cache:
  - `src/index/buildIndex.js`
- Synced installed mirror behavior:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - installed runtime now also reuses related-test lookups and drops them on rebuild
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies:
    - repeated context resolutions read analogs/relations only once
    - cache is invalidated after rebuilding the index in the same process

**Verification**:
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **36/36 passed**.
- `yarn test tests/integration/installPipeline.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/autoPermissionHooks.test.js` → **70/70 passed**.
- `yarn test` → **335/335 passed**.

**Outcome**:
- Faster repeated source-side context resolution in the same process
- Less redundant disk IO and lookup-map rebuild cost
- Safe invalidation after rebuild preserves index correctness
- No workflow change for teammates:
  - still just `ukit install`
  - source-code index remains the main navigation engine for AI

## 2026-04-15 — Cache repeated query/analog results in-process

**Action**: Optimized the query hot path so identical `queryCodeIndex(...)` and `queryAnalog(...)` calls stop rescoring/re-slicing results when the same process asks the same question again.

**Changes applied**:
- Added in-process query result caches:
  - `src/index/queryIndex.js`
  - caches:
    - repeated identical `queryCodeIndex(root, query, limit)`
    - repeated identical `queryAnalog(root, filePath, limit)`
  - also dedupes concurrent identical requests by caching the in-flight promise
  - clears result caches in `clearIndexArtifactCache(...)`
- Synced installed mirror behavior:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
- Extended regression coverage:
  - `tests/index/indexing.test.js`
  - verifies:
    - repeated query/analog calls reuse the same cached result object
    - rebuilding the index invalidates cached query/analog results in the same process

**Verification**:
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **37/37 passed**.
- `yarn test tests/integration/installPipeline.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/autoPermissionHooks.test.js` → **70/70 passed**.
- `yarn test` → **336/336 passed**.

**Outcome**:
- Faster repeated query/index hot path
- Less wasted rescoring for identical lookups
- Better concurrent reuse inside the same process
- Still index-first and safe:
  - caches are invalidated on rebuild
  - no teammate workflow change beyond `ukit install`

## 2026-04-15 — Reuse tests-map on content-only index rebuilds

**Action**: Optimized index rebuilds so `tests-map.json` is reused when only file contents change but the indexed source/test file identity set stays the same.

**Changes applied**:
- Updated source index builder:
  - `src/index/buildIndex.js`
  - loads the previous `tests-map.json` artifact during rebuild
  - reuses it only when tracked file identities remain stable (`filePath` + `ext` in sorted index order)
  - still reparses changed code files normally, so symbols/imports/relations/analogs stay fresh
  - surfaces `summary.reusedTestsMap` for verification and future observability
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - keeps the shipped runtime from regressing after teammates run only `ukit install`
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies:
    - first build does **not** report tests-map reuse
    - second build after a content-only source edit **does** reuse tests-map
    - changed code files are still reparsed
    - persisted `tests-map.json` stays identical across the content-only edit

**Verification**:
- `yarn test tests/index/indexing.test.js` → **36/36 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **45/45 passed**.
- `yarn test` → **344/344 passed**.

**Outcome**:
- Faster hot-path rebuilds after normal code edits
- No loss of correctness for indexed source→test evidence
- Safe invalidation boundary remains strict:
  - content-only edits may reuse `tests-map`
  - rename/move/add/remove/extension changes must rebuild it
- Still aligned with project priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI
  - token/runtime is reduced without stale cached guidance

## 2026-04-15 — Skip wasted secondary artifact probes on fresh index startup

**Action**: Optimized cold index builds so UKit does not try to read `symbols/imports/tests-map/archetypes` artifacts until it has first confirmed that a reusable `files.json` cache actually exists on the current schema.

**Changes applied**:
- Updated source index builder:
  - `src/index/buildIndex.js`
  - now reads `files.json` first
  - only loads secondary artifacts when that primary cache artifact exists and matches the current schema version
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - ensures the shipped runtime after `ukit install` gets the same cold-start optimization
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies a fresh build with no previous `.cache/index` only probes `files.json` and does not waste reads on secondary artifacts

**Verification**:
- `yarn test tests/index/indexing.test.js -t "skips secondary artifact reads on a fresh index build with no previous cache"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **46/46 passed**.
- `yarn test` → **345/345 passed**.

**Outcome**:
- Faster cold-start indexing, especially the first `ukit install` flow
- Less wasted failed IO before the source-code index even exists
- No UX change for teammates:
  - still remember only `ukit install`
  - AI still relies on the source-code index as the primary map for file discovery

## 2026-04-15 — Defer secondary reuse-artifact reads until reuse is still possible

**Action**: Optimized rebuilds with an existing cache so UKit only reads secondary artifacts when the current file scan still leaves a valid reuse lane.

**Changes applied**:
- Updated source index builder:
  - `src/index/buildIndex.js`
  - now decides reuse in stages:
    - `symbols.json` / `imports.json` are read only if at least one code file is unchanged
    - `tests-map.json` is read only if tracked file identities are still stable
    - `archetypes.json` is read only if every indexed code file is unchanged
  - if a required secondary artifact is missing/invalid, UKit falls back to reparsing/rebuilding from source truth
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - ensures users who only run `ukit install` get the same rebuild optimization
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies that when a rebuild cannot reuse previous indexed code data, it reads only `files.json` plus any independently reusable artifact lanes and skips wasted reads of other code-cache artifacts

**Verification**:
- `yarn test tests/index/indexing.test.js -t "skips secondary code-reuse artifact reads when a rebuild cannot reuse previous indexed code data"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **47/47 passed**.
- `yarn test` → **346/346 passed**.

**Outcome**:
- Faster rebuilds after larger edits, renames, or broad invalidations
- Less wasted artifact IO before rebuilding from source truth anyway
- Still aligned with the core product direction:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Reuse hotspots when BUG_INDEX is unchanged

**Action**: Optimized index rebuilds so `hotspots.json` is reused when `docs/BUG_INDEX.md` has not changed.

**Changes applied**:
- Updated source index builder:
  - `src/index/buildIndex.js`
  - records a compact BUG_INDEX snapshot (`exists`, `mtimeMs`, `size`) inside the hotspots artifact
  - reuses `hotspots.json` when that snapshot still matches on the next build
  - exposes `summary.reusedHotspots` for verification/observability
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - ensures shipped installs keep the same bug-history reuse optimization after `ukit install`
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies:
    - first build does **not** report hotspot reuse
    - second unchanged build **does** reuse hotspots
    - `docs/BUG_INDEX.md` is not reread on the second build
    - persisted hotspot items stay identical across the unchanged rebuild

**Verification**:
- `yarn test tests/index/indexing.test.js -t "reuses hotspots when BUG_INDEX content is unchanged across rebuilds"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **48/48 passed**.
- `yarn test` → **347/347 passed**.

**Outcome**:
- Faster rebuilds during ordinary code edits where bug-history docs do not change
- Less wasted read + regex parse work on `docs/BUG_INDEX.md`
- Still index-first and teammate-simple:
  - team still remembers only `ukit install`
  - AI still relies on indexed bug-history evidence, just without recomputing it unnecessarily

## 2026-04-15 — Reuse relations and analogs on safe no-op rebuilds

**Action**: Optimized unchanged rebuilds so UKit can reuse `relations.json` and `analogs.json` instead of recomputing the graph when the indexed code inputs are still identical.

**Changes applied**:
- Updated source index builder:
  - `src/index/buildIndex.js`
  - adds safe graph-artifact reuse gates:
    - all code files remain unchanged (`parsedCodeFileCount === 0`)
    - code-file identities are stable
    - style-file paths are unchanged
    - import graph does **not** require alias-context resolution
  - stores a compact style snapshot alongside `relations.json` / `analogs.json`
  - exposes `summary.reusedRelations` and `summary.reusedAnalogs`
  - skips rebuilding resolved import graphs entirely when both graph artifacts are safely reusable
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - ensures users who only run `ukit install` get the same no-op rebuild optimization
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies:
    - first build does **not** report graph-artifact reuse
    - second unchanged build **does** reuse both `relations` and `analogs`
    - no code files are reparsed
    - persisted artifact items stay identical across the unchanged rebuild

**Verification**:
- `yarn test tests/index/indexing.test.js -t "reuses relations and analogs when indexed code inputs are unchanged across rebuilds"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **49/49 passed**.
- `yarn test` → **348/348 passed**.

**Outcome**:
- Faster no-op rebuilds after repeated `ukit install` / refresh flows on unchanged code
- Less wasted graph recomputation and fewer unnecessary import-resolution steps
- Still aligned with project priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI
  - alias-sensitive repos stay on the safe path by recomputing instead of reusing

## 2026-04-15 — Skip rewriting reused artifacts on no-op rebuilds

**Action**: Optimized true no-op rebuilds so UKit stops rewriting large reused artifact files and refreshes only a tiny freshness artifact.

**Changes applied**:
- Updated source index builder:
  - `src/index/buildIndex.js`
  - when a no-op rebuild safely reuses parsed/code-derived artifacts, UKit now keeps the existing artifact files on disk instead of serializing them again
  - added `.cache/index/meta.json` as the freshness artifact used by stale checks and helper caches
  - `files.json` is now rewritten only when the indexed file snapshot actually changes
  - applies to reused:
    - `symbols.json`
    - `imports.json`
    - `tests-map.json`
    - `hotspots.json`
    - `archetypes.json`
    - `relations.json`
    - `analogs.json`
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - ensures users who only run `ukit install` get the same disk-IO optimization
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies that on a true no-op rebuild the only rewritten index artifact is `meta.json`
  - verifies that generatedAt freshness reads use `meta.json` instead of parsing `files.json`

**Verification**:
- `yarn test tests/index/indexing.test.js -t "reads index freshness from meta.json without parsing files.json|skips rewriting reused artifacts on a no-op rebuild"` → **2/2 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **51/51 passed**.
- `yarn test` → **350/350 passed**.

**Outcome**:
- Lower disk IO and JSON serialization cost on repeated no-op rebuilds
- Faster repeated `ukit install` / index refresh flows even when the repo is unchanged
- Lower freshness-check cost because helpers now parse a tiny `meta.json` instead of large `files.json`
- Still consistent with product priorities:
  - teammates still remember only `ukit install`
  - source-code index remains the primary map for AI

## 2026-04-15 — Resolve direct trivial context from relations first

**Action**: Optimized direct trivial context resolution so UKit loads `relations.json` first and only touches `analogs.json` when the current context still needs expansion.

**Changes applied**:
- Updated source resolver:
  - `src/index/resolveContext.js`
  - now loads relations-only artifacts first for direct-target context assembly
  - derives direct tests/styles/shared abstractions before deciding whether analog evidence is still needed
  - skips loading `analogs.json` for trivial direct-file tasks that already have direct indexed test context and do not require broad query expansion
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - ensures the shipped runtime after `ukit install` gets the same relations-first behavior
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies a direct trivial target with a direct indexed test reads `relations.json` but does **not** read `analogs.json`

**Verification**:
- `yarn test tests/index/indexing.test.js -t "skips analog artifact reads for direct trivial tasks that already have direct test context"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **52/52 passed**.
- `yarn test` → **351/351 passed**.

**Outcome**:
- Lower artifact IO on common direct-file fix flows
- Tighter context for trivial edits without losing index-based direct test evidence
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Preserve in-process caches across true no-op rebuilds

**Action**: Optimized true no-op rebuilds so UKit no longer clears in-process query/analog/related-test caches when every indexed artifact was reused unchanged.

**Changes applied**:
- Updated source index builder:
  - `src/index/buildIndex.js`
  - computes `preservedRuntimeCaches` when the rebuild is a full semantic no-op:
    - file snapshot unchanged
    - parsed artifacts reused
    - tests-map reused
    - hotspots reused
    - archetypes reused
    - relations reused
    - analogs reused
  - skips `clearIndexArtifactCache(...)` and `clearRelatedTestArtifactCache(...)` in that case
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - applies the same no-op cache preservation to the shipped runtime after `ukit install`
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies that after a true no-op rebuild:
    - cached query and analog results are the exact same objects
    - no index artifacts are reread for the next query/analog lookup

**Verification**:
- `yarn test tests/index/indexing.test.js -t "preserves cached query and analog results after a true no-op rebuild in the same process"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **53/53 passed**.
- `yarn test` → **352/352 passed**.

**Outcome**:
- Faster post-refresh helper/query flows after repeated no-op `ukit install` / refresh runs
- Less redundant artifact IO and rescoring in the same process
- Still aligned with project priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Skip `fs.stat` for untracked non-style files during discovery

**Action**: Optimized index discovery so UKit no longer performs per-file `fs.stat` calls for files that can never enter the source-code index or style graph.

**Changes applied**:
- Updated source index builder:
  - `src/index/buildIndex.js`
  - introduced `DISCOVERED_EXTENSIONS` as the union of tracked source/doc extensions and style extensions
  - `collectFiles(...)` now filters file entries by extension before calling `fs.stat`
  - assets such as `.png` / `.svg` are skipped entirely during discovery, while style files like `.css` are still discovered for relation/style graph use
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - keeps the shipped runtime from `ukit install` on the same fast path
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies discovery does **not** stat untracked asset files
  - verifies tracked style files still get statted

**Verification**:
- `yarn test tests/index/indexing.test.js -t "skips stat calls for untracked non-style files during discovery"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **54/54 passed**.
- `yarn test` → **353/353 passed**.

**Outcome**:
- Lower filesystem IO during cold and warm index rebuilds, especially in repos with many asset files
- Faster index refresh without changing indexed truth, relation building, or style discovery
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Skip query enrichment artifact loads when nothing matches

**Action**: Optimized the source-code query hot path so UKit no longer loads enrichment artifacts when a query has no direct indexed match.

**Changes applied**:
- Updated source query engine:
  - `src/index/queryIndex.js`
  - split query loading into:
    - a **search bundle**: `files.json` + `symbols.json`
    - a **support/enrichment bundle**: `imports.json`, `tests-map.json`, `hotspots.json`, `archetypes.json`
  - `queryCodeIndex(...)` now:
    - builds the query descriptor first
    - scores direct matches using only file/symbol descriptors
    - returns early on no-match queries without loading import-graph or hotspot support
    - only loads enrichment artifacts after at least one direct indexed match exists
  - keeps result/cache invalidation semantics intact by tracking separate search/support bundle caches
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - ensures shipped UKit runtimes from `ukit install` get the same lazy enrichment behavior
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies a no-match query reads only:
    - `files.json`
    - `symbols.json`
  - and does **not** read:
    - `imports.json`
    - `tests-map.json`
    - `hotspots.json`
    - `archetypes.json`

**Verification**:
- `yarn test tests/index/indexing.test.js -t "skips enrichment artifact reads for queries with no direct indexed match"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **55/55 passed**.
- `yarn test` → **354/354 passed**.

**Outcome**:
- Lower JSON parse + artifact IO cost on no-match or dead-end queries
- Avoids building import-graph support unless the source-code index already proved a candidate exists
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Skip relation/analog artifact loads when context has no targets

**Action**: Optimized context resolution so UKit no longer reads graph artifacts when the indexed search step found no primary targets.

**Changes applied**:
- Updated source resolver:
  - `src/index/resolveContext.js`
  - after explicit target + query expansion, `resolveContext(...)` now returns immediately when `primaryTargets` is still empty
  - avoids unnecessary reads of:
    - `relations.json`
    - `analogs.json`
  - preserves the same empty result shape, just without touching the graph layer
- Synced installed mirror:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - ensures the shipped runtime from `ukit install` gets the same early-return behavior
- Added regression coverage:
  - `tests/index/indexing.test.js`
  - verifies a no-match context request reads only:
    - `files.json`
    - `symbols.json`
  - and does **not** read:
    - `relations.json`
    - `analogs.json`

**Verification**:
- `yarn test tests/index/indexing.test.js -t "skips relation artifact reads when context resolution finds no primary targets"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **56/56 passed**.
- `yarn test` → **355/355 passed**.

**Outcome**:
- Lower artifact IO on dead-end context requests
- Better pairing with the search-first query lane: if the source-code index cannot localize a target, UKit now stops cleanly instead of widening pointlessly
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Stop probing lower-ranked skill paths once routing already has enough winners

**Action**: Optimized the route/skill-selection hot path so UKit no longer checks every matched skill path when the top scored existing skills are already enough to fill the active selection.

**Changes applied**:
- Updated source routing:
  - `src/index/taskRouting.js`
  - added `MAX_ACTIVE_ROUTE_SKILLS`
  - `selectActiveSkills(...)` now:
    - scores and sorts routing candidates first
    - probes skill file existence in descending score order
    - stops immediately after enough existing skills are found
  - avoids lower-ranked `fs.access(...)` checks that cannot change the top active skill set
- Synced installed helper:
  - `templates/.claude/ukit/index/route-task.mjs`
  - keeps installed Claude/Codex route-task flows on the same fast path after `ukit install`
- Added regression coverage:
  - `tests/index/taskRouting.test.js`
  - verifies that when the top 2 scored skills already exist, UKit only checks those 2 skill paths and skips lower-ranked probes

**Verification**:
- `yarn test tests/index/taskRouting.test.js -t "checks only the top scored skill candidates once enough existing skills are found"` → **1/1 passed**.
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` → **57/57 passed**.
- `yarn test` → **356/356 passed**.

**Outcome**:
- Lower filesystem probe overhead during route-task / skill auto-activation
- Faster automatic skill pickup while preserving the same selected skills
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Remove redundant fresh-index checks from installed helper scripts

**Action**: Optimized installed helper scripts so fresh-path index readiness now uses one cached timestamp read instead of chaining multiple freshness helpers and rereads.

**Changes applied**:
- Updated installed helpers:
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
  - `templates/.claude/ukit/index/route-task.mjs`
- Each helper now:
  - reads `getIndexArtifactGeneratedAt(...)` once
  - computes staleness locally from `DEFAULT_INDEX_CACHE_MAX_AGE_MS`
  - rebuilds only when the timestamp is missing or too old
  - rereads `generatedAt` only after a real rebuild
- This removes the old fresh-path pattern of:
  - reading `generatedAt`
  - calling `isIndexStale(...)`
  - then reading `generatedAt` again
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - verifies the shipped `resolve-context.mjs` helper on a fresh index:
    - reads `generatedAt` once
    - does not call `isIndexStale(...)`
    - does not rebuild the index

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "checks fresh index state with a single generatedAt read in resolve-context helper"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **43/43 passed**.
- `yarn test` → **357/357 passed**.

**Outcome**:
- Lower helper startup overhead after `ukit install`, especially on frequent `resolve-context` / `verify-context` / `route-task` calls
- Same index freshness semantics, with less repeated helper indirection and fewer freshness reads
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Reuse verification fingerprint entries instead of probing lockfiles again

**Action**: Optimized the installed `verify-context` helper so package-manager detection now reuses the verification-environment snapshot it already computed, instead of probing the same lockfiles again.

**Changes applied**:
- Updated installed helper:
  - `templates/.claude/ukit/index/verify-context.mjs`
- `readProjectVerificationFingerprint(...)` now returns:
  - `entries`
  - `fingerprint`
- The helper now:
  - uses `fingerprint` for the cache request key
  - passes `entries` into `deriveVerificationPlan(...)`
  - infers package manager from the existing snapshot entries instead of running extra `fs.access(...)` checks on lockfiles
- This aligns the installed helper more closely with the source-side verification planner, which already treats the verification-file snapshot as the source of truth for package-manager inference
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - runs the shipped `verify-context.mjs` helper with a preload that counts lockfile `fs.access(...)` calls
  - verifies the helper performs **zero** extra lockfile probes once the verification fingerprint has already been collected

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "reuses verification fingerprint entries instead of probing lockfiles again in verify-context helper"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **44/44 passed**.
- `yarn test` → **358/358 passed**.

**Outcome**:
- Lower lockfile probe overhead in the shipped verification helper path after `ukit install`
- Keeps the same verification-plan answers while removing duplicated filesystem work in the same request
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Reuse verification snapshot entries inside route-task helper

**Action**: Optimized the installed `route-task` helper so routed verification planning now reuses verification snapshot entries instead of probing lockfiles again.

**Changes applied**:
- Updated installed helper:
  - `templates/.claude/ukit/index/route-task.mjs`
- Added a local verification snapshot pass inside route finalization:
  - collect `package.json` / lockfile presence + mtimes once
  - pass those entries into routed verification planning
- Updated routed `deriveVerificationPlan(...)` in the helper so package-manager detection now:
  - prefers declared `packageManager`
  - otherwise infers from the collected snapshot entries
  - never falls back to a second `fs.access(...)` lockfile scan in the same request
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - runs the shipped `.codex/ukit/index/route-task.mjs` helper with a preload counting lockfile `fs.access(...)` calls
  - verifies routed verification planning performs **zero** extra lockfile probes once the verification snapshot exists

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "reuses verification env snapshot instead of probing lockfiles again in route-task helper"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **45/45 passed**.
- `yarn test` → **359/359 passed**.

**Outcome**:
- Lower lockfile probe overhead during installed route-task execution after `ukit install`
- Keeps routed verification answers unchanged while removing duplicated verification-environment IO
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Invalidate route-task cache when verification environment changes

**Action**: Hardened the installed `route-task` reuse key so cached routed guidance is invalidated when `package.json` / lockfiles change, even if the source-code index timestamp stays the same.

**Changes applied**:
- Updated installed helper:
  - `templates/.claude/ukit/index/route-task.mjs`
- Added verification-environment fingerprint to the route request key:
  - main flow now reads the project verification snapshot immediately after checking index freshness
  - cache reuse compares prompt/skills/index freshness **and** verification-environment fingerprint
- Reused the same verification snapshot for route finalization:
  - `finalizeTaskRoute(...)` now accepts the already-collected snapshot
  - routed verification planning consumes the existing snapshot entries instead of rereading them
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - installs the shipped helper, pins index freshness to a constant timestamp, changes `package.json` scripts between two identical `route-task` calls
  - verifies the helper recomputes routed context/verification instead of reusing stale cached guidance
  - verifies the refreshed routed summary now includes the new `yarn typecheck` fallback

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "invalidates route-task reuse when verification environment changes under the same index timestamp"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **46/46 passed**.
- `yarn test` → **360/360 passed**.

**Outcome**:
- Correct route-cache invalidation for verification-related project changes after `ukit install`
- Prevents stale routed verification suggestions while keeping the source-code index as the primary navigation engine
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Keep shipped helper prompts clean by excluding flag values from positional text

**Action**: Fixed shipped helper arg parsing so structured flag values no longer get folded into the natural-language prompt/query/signature that drives indexed context, verification, search, and triage.

**Changes applied**:
- Updated installed helpers:
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
  - `templates/.claude/ukit/index/query-index.mjs`
  - `templates/.claude/ukit/index/triage.mjs`
- Added a shared parsing pattern inside each helper:
  - distinguish real positional text from values belonging to known flags
  - exclude values for flags such as `--target`, `--type`, `--root`, and `--limit`
- This keeps:
  - helper cache keys based on the real user intent
  - source-code index context resolution focused on the actual prompt
  - query/triage search text free of path/limit metadata noise
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - verifies shipped `resolve-context.mjs` and `verify-context.mjs` receive only the intended natural-language prompt, not appended `target/type` values
  - verifies shipped `query-index.mjs` and `triage.mjs` receive only the true query/signature, not appended `limit/root` values

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "keeps shipped resolve-context and verify-context intents free of flag values|keeps shipped query-index and triage positional text free of flag values"` → **2/2 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **48/48 passed**.
- `yarn test` → **362/362 passed**.

**Outcome**:
- Cleaner prompt/query/signature text on the installed helper hot path after `ukit install`
- Better helper-cache hit quality and less accidental noise feeding the source-code index
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Align query-index and triage helpers with the single-read freshness fast path

**Action**: Optimized the shipped `query-index` and `triage` helpers so fresh-index startup now uses the same single-`generatedAt` read strategy already used by the other installed helpers.

**Changes applied**:
- Updated installed helpers:
  - `templates/.claude/ukit/index/query-index.mjs`
  - `templates/.claude/ukit/index/triage.mjs`
- Replaced the old fresh-path sequence:
  - `getIndexArtifactGeneratedAt(...)`
  - `isIndexStale(...)`
  - maybe rebuild
- With the cheaper fast path:
  - read `generatedAt` once
  - compute staleness locally from `DEFAULT_INDEX_CACHE_MAX_AGE_MS`
  - rebuild only when the timestamp is missing or too old
  - reread `generatedAt` only after a real rebuild
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - stubs the shipped helper runtime so each helper records its own `generatedAt` / `stale` / `build` calls
  - verifies both `query-index.mjs` and `triage.mjs`:
    - read `generatedAt` once
    - do not call `isIndexStale(...)`
    - do not rebuild on a fresh index

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "checks fresh index state with a single generatedAt read in query-index and triage helpers"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **49/49 passed**.
- `yarn test` → **363/363 passed**.

**Outcome**:
- Lower helper startup overhead on the query/triage lanes after `ukit install`
- Same indexed answers, with less redundant freshness work on the fresh path
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Seed helper caches from fresh route-task computations

**Action**: Optimized the shipped `route-task` helper so a fresh route computation now pre-populates the shipped `resolve-context` and `verify-context` caches for the same request.

**Changes applied**:
- Updated installed helper:
  - `templates/.claude/ukit/index/route-task.mjs`
- Extended fresh route-task execution to retain:
  - the resolved indexed context result
  - the derived verification plan
- Added a helper-cache seeding pass after fresh route computation:
  - writes a matching `resolve-context-cache.json` entry using the same `indexGeneratedAtMs + intent + target + taskType` key as `resolve-context.mjs`
  - writes a matching `verify-context-cache.json` entry using the same `indexGeneratedAtMs + projectFingerprint + intent + target + taskType` key as `verify-context.mjs`
- This means the common follow-up flow:
  - run `route-task`
  - then immediately run routed context helper and/or verification helper
  - now reuses the same source-code index evidence instead of recomputing context again
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - installs the shipped helpers with a stubbed `resolveContext(...)` counter
  - runs `route-task`, then `resolve-context.mjs`, then `verify-context.mjs` for the same prompt/target
  - verifies the underlying indexed context resolution runs only once total

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "seeds resolve-context and verify-context helper caches from a fresh route-task computation"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **50/50 passed**.
- `yarn test` → **364/364 passed**.

**Outcome**:
- Lower post-route recompute cost on the main AI workflow after `ukit install`
- Same routed answer quality, but less repeated context/verification work for the immediately-following helper calls
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Skip redundant route-cache rewrites on immediate routed reuse

**Action**: Optimized the shipped `route-task` helper so exact routed reuses no longer rewrite `route-cache.json` when nothing changed.

**Changes applied**:
- Updated installed helper:
  - `templates/.claude/ukit/index/route-task.mjs`
- Tightened reuse behavior for two fast paths:
  - exact request reuse from current `skill-router-state.json`
  - reuse from a touched recent `route-cache.json` entry
- In both cases the helper now:
  - updates `skill-router-state.json`
  - prints the routed summary
  - skips the extra `writeRecentCacheEntry(routeCachePath, ...)` call because the route cache already has the needed entry
- This removes redundant machine-cache rewrites on the hottest repeat route-task paths without changing routed answers
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - instruments writes to `route-cache.json`
  - runs the same shipped `route-task` request twice in a row
  - verifies the route cache is written only once total

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "does not rewrite route-cache on an immediate same-request route-task reuse"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **51/51 passed**.
- `yarn test` → **365/365 passed**.

**Outcome**:
- Lower JSON write churn on repeated route-task calls after `ukit install`
- Same route reuse behavior, with less wasted machine-only IO
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Add recent cross-process caches to query-index and triage helpers

**Action**: Optimized the shipped `query-index` and `triage` helpers so repeated identical lookups can reuse recent cached results across separate helper invocations.

**Changes applied**:
- Updated installed helpers:
  - `templates/.claude/ukit/index/query-index.mjs`
  - `templates/.claude/ukit/index/triage.mjs`
- Added recent-entry caches using the shared cache utils:
  - `query-index-cache.json` keyed by `indexGeneratedAtMs + query + limit`
  - `triage-cache.json` keyed by `indexGeneratedAtMs + signature`
- On cache hit each helper now:
  - reuses the cached result
  - touches the recent entry for LRU ordering
  - skips recomputing the underlying indexed lookup / bug triage work
- On cache miss each helper:
  - computes the result once
  - writes a compact machine-only cache entry for reuse by later helper processes
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - verifies repeated identical `query-index.mjs` calls only execute the underlying `queryCodeIndex(...)` once
  - verifies repeated identical `triage.mjs` calls only execute the underlying `triageBug(...)` once
  - checks the new cache files stay compact/minified

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "reuses cached query-index helper results when the request and index are unchanged|reuses cached triage helper results when the request and index are unchanged"` → **2/2 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **53/53 passed**.
- `yarn test` → **367/367 passed**.

**Outcome**:
- Lower recompute cost for repeated index/debug helper usage after `ukit install`
- Same index-first answers, with less repeated work across separate helper processes
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Reuse resolve-context cache inside verify-context helper

**Action**: Optimized the shipped `verify-context` helper so it reuses the matching `resolve-context` cache entry before recomputing indexed context for the same request.

**Changes applied**:
- Updated installed helper:
  - `templates/.claude/ukit/index/verify-context.mjs`
- Added a cross-helper reuse step on verify-cache miss:
  - build the same request key used by `resolve-context.mjs`
  - read `.claude/ukit/resolve-context-cache.json`
  - if present, pass the cached context into verification planning
- Extended the installed verification planner entry point so it can accept a pre-resolved context result and skip calling `resolveContext(...)` again
- This improves the common flow:
  - AI pulls minimal indexed context first
  - then asks for verification guidance
  - verification now reuses the same indexed context instead of recomputing it
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - runs shipped `resolve-context.mjs` followed by shipped `verify-context.mjs` for the same request
  - verifies the underlying `resolveContext(...)` implementation runs only once total

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "reuses resolve-context helper cache before recomputing context in verify-context helper"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **54/54 passed**.
- `yarn test` → **368/368 passed**.

**Outcome**:
- Lower helper-to-helper recompute on the context → verification flow after `ukit install`
- Same verification answers, with less repeated indexed context work
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Reuse helper caches inside route-task before recomputing

**Action**: Optimized the shipped `route-task` helper so it now consults the existing helper caches before recomputing context and verification for the same routed request.

**Changes applied**:
- Updated installed helper:
  - `templates/.claude/ukit/index/route-task.mjs`
- Added a helper-cache snapshot pass before fresh route computation:
  - looks for a matching `resolve-context-cache.json` entry
  - looks for a matching `verify-context-cache.json` entry
  - keys them using the same request-key logic as the helper scripts themselves
- Fresh route computation now:
  - reuses cached context if present
  - reuses cached verification plan if present
  - computes only the missing pieces
- Helper-cache seeding was tightened too:
  - if route-task reused an existing helper cache, it does **not** rewrite that cache again
  - it only seeds helper caches that were missing
- This improves the flow where AI already pulled context/verification helpers and then routes the same request, or vice versa, without forcing extra source-code index work
- Added regression coverage:
  - `tests/integration/installPipeline.test.js`
  - runs shipped `resolve-context.mjs`, shipped `verify-context.mjs`, then shipped `route-task.mjs` for the same request
  - verifies the underlying `resolveContext(...)` implementation still runs only once total

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "reuses helper context caches before recomputing context in route-task"` → **1/1 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **55/55 passed**.
- `yarn test` → **369/369 passed**.

**Outcome**:
- Lower helper→route recompute cost after `ukit install`
- Same route answers, with more cross-helper reuse of the same indexed evidence
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Compact machine-only recent cache documents

**Action**: Reduced machine-only cache payload size by removing duplicated latest-entry payloads from the top-level recent-cache wrapper while keeping cache reads backward-compatible.

**Changes applied**:
- Updated shared installed helper utility:
  - `templates/.claude/ukit/index/cache-utils.mjs`
- Changed recent-cache serialization so documents now store:
  - top level: `requestKey`, `updatedAt`, `entries`
  - full cached payloads only inside `entries`
- Removed the old duplication where the latest cached entry — including heavy `result` payloads — was spread into the document root **and** repeated inside `entries[0]`
- Kept read compatibility:
  - old single-entry legacy cache documents still normalize correctly
  - old duplicated-wrapper documents with `entries` still normalize correctly
  - new compact documents still expose top-level `requestKey` for lightweight diagnostics/tests
- Added regression coverage via existing helper-cache integration tests:
  - verifies compact helper cache files still have a top-level `requestKey`
  - verifies the heavy `result` payload now exists only in `entries[0]`, not at the top level
  - covers shipped `resolve-context`, `verify-context`, `query-index`, and `triage` cache documents

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "reuses cached resolve-context helper results when the request and index are unchanged|reuses cached query-index helper results when the request and index are unchanged|reuses cached triage helper results when the request and index are unchanged|reuses cached verify-context helper results when the request and verification env are unchanged"` → **3/3 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **55/55 passed**.
- `yarn test` → **369/369 passed**.

**Outcome**:
- Smaller machine-only JSON cache files after `ukit install`
- Less duplicate payload to read/write across helper cache hits and misses
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Compact route shared-state machine keys

**Action**: Reduced routed shared-state / route-cache identifier payload by replacing verbose JSON `requestKey` and `fingerprint` strings with stable compact digests.

**Changes applied**:
- Updated installed route runtimes:
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
- Added deterministic compact machine-key helpers for routed state:
  - `route-v2:<sha256-base64url>`
  - `routefp-v2:<sha256-base64url>`
- Routed `requestKey` now hashes the canonical route inputs instead of persisting raw JSON that duplicated:
  - prompt text
  - last explicit prompt
  - target file
  - selected skill ids / paths
  - task type / command context
- Routed shared-state `fingerprint` now hashes the route identity instead of persisting a second verbose JSON blob carrying:
  - skill ids
  - summary text
  - next action metadata
- This keeps reuse correctness the same:
  - equality is still deterministic
  - route-cache hits still key off the exact same indexed inputs
  - verification progress tracking still resets when the routed fingerprint changes
- Added regression coverage:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies persisted route `requestKey` no longer leaks prompt JSON
  - verifies persisted route `fingerprint` no longer stores route summary / next-command text verbatim

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js` → **10/10 passed**.
- `yarn test tests/integration/installPipeline.test.js` → **55/55 passed**.
- `yarn test` → **369/369 passed**.

**Outcome**:
- Smaller machine-only route snapshots after `ukit install`
- Less duplicate prompt/summary text written into `skill-router-state.json` and `route-cache.json`
- Same index-first routing behavior, faster/lighter persistence
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Drop unused preview-only fields from persisted route shared state

**Action**: Further slimmed the persisted route shared state so it keeps only the routed fields that live Claude/Codex hooks actually read.

**Changes applied**:
- Updated routed persistence in:
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
- Removed standalone `indexGeneratedAtMs` from persisted route state:
  - route/shared-state reuse already keys off the compact `requestKey`
  - helper caches still keep their own freshness keys where they actually matter
- Trimmed persisted `routingContext` down to the pieces still consumed at runtime:
  - kept `lastExplicitUserPromptText`
  - kept `taskType`
  - dropped `targetFile`
  - dropped `contextIntent`
- Trimmed persisted `routeSummary` down to runtime-needed lanes:
  - kept `line`
  - kept verification-order fields (`primaryCommands`, `fallbackCommands`, `preferredOrder`, `policyMode`)
  - kept next-step fields (`nextActionType`, `nextActionCommand`, `helperHint`)
  - dropped preview-only duplicate file lists already represented elsewhere:
    - `skillPaths`
    - `primaryTargets`
    - `relatedTests`
    - `styleFiles`
- Safety check:
  - reinject-context already falls back to `activeSkills` when `routeSummary.skillPaths` is absent
  - verification guard only needs routed verification order/helper lanes, which remain persisted
  - route line still preserves the compact human/AI summary from indexed evidence
- Added regression coverage:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies the thinner shared state is actually written, not just computed in memory

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/autoPermissionHooks.test.js tests/integration/installPipeline.test.js` → **83/83 passed**.
- `yarn test` → **369/369 passed**.

**Outcome**:
- Smaller `skill-router-state.json` / routed cache entries after `ukit install`
- Less duplicate indexed preview data persisted to disk
- Same source-code-index-first routing and verification behavior
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Stop persisting duplicate `nextAction` objects in routed shared state

**Action**: Removed the separate persisted `nextAction` object from routed shared state because the same action lane was already represented in compact form by `routeSummary` and helper fields.

**Changes applied**:
- Updated routed persistence in:
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
- New persisted route snapshots no longer write:
  - `nextAction.type`
  - `nextAction.command`
  - `nextAction.helperCommand`
- Kept the action lane available through already-persisted compact fields:
  - `routeSummary.nextActionType`
  - `routeSummary.nextActionCommand`
  - `routeSummary.helperHint`
  - `helpers.verificationHelperCommand`
- Why this is safe:
  - verification guard already prefers `routeSummary` and helper fields
  - reinject context already surfaces the compact routed lane from `routeSummary.line`
  - backward compatibility remains fine because legacy state readers still tolerate old `nextAction` if it exists
- Added regression coverage:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies newly persisted routed snapshots omit `nextAction` while keeping the compact route-summary action lane intact

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/autoPermissionHooks.test.js tests/integration/installPipeline.test.js` → **83/83 passed**.
- `yarn test` → **369/369 passed**.

**Outcome**:
- Smaller routed machine-state after `ukit install`
- Less duplicate verification/action text persisted to disk
- Same index-first next-step guidance for Claude/Codex
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Compact context-helper route summaries instead of embedding full resolver commands

**Action**: Reduced routed summary verbosity for context-only lanes by replacing full embedded `resolve-context.mjs` commands with compact helper-style summaries.

**Changes applied**:
- Updated source + installed route builders:
  - `src/index/taskRouting.js`
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
- For `pull-indexed-context` lanes:
  - `routeSummary.line` now uses:
    - `next=pull-indexed-context`
    - `helper=resolve-context.mjs target=<file> type=<taskType>`
  - instead of embedding the full command:
    - `next=node .codex/ukit/index/resolve-context.mjs "<prompt>" --target ...`
- Persisted compact route summaries now also omit `routeSummary.nextActionCommand` for this helper lane:
  - the exact full command still exists in the live in-memory route result when needed
  - routed state no longer pays to store the same helper command again inside the summary lane
- This keeps behavior intact:
  - route engines still know the next action type
  - helper hints stay actionable for Claude/Codex
  - source-code index remains the thing selecting the target files
  - the only end-user workflow remains `ukit install`
- Added regression coverage:
  - `tests/index/taskRouting.test.js`
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies context-only routed lanes stay compact in source logic, Claude hook state, and installed route-task output

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **71/71 passed**.
- `yarn test` → **371/371 passed**.

**Outcome**:
- Less routed token bloat in summary lines shown back to AI
- Less duplicate helper-command text persisted to disk
- Same index-first context routing, but leaner and faster
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Remove full helper commands from persisted route state

**Action**: Further reduced routed shared-state payload by removing full prompt-bearing helper commands from persisted route snapshots.

**Changes applied**:
- Updated routed persistence + guard runtime:
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/hooks/verification-guard.sh`
- Dropped persisted `helpers.contextCommand`:
  - no live runtime consumer was using it
  - context-helper lanes already expose a compact `routeSummary.helperHint`
  - Codex shared config already provides the generic resolver command shape
- Replaced persisted `helpers.verificationHelperCommand` with compact `helpers.verificationHelperHint` only when needed:
  - example: `verify-context.mjs target=src/pages/AdminHome.js type=simple`
  - avoids storing prompt text + full command boilerplate in route state/cache
- Reduced duplication further by omitting `helpers` entirely when no compact helper hint is needed:
  - context-only lanes now rely on `routeSummary.helperHint`
  - confirmation-only verification lanes also rely on `routeSummary.helperHint`
  - targeted verification lanes keep only the compact verification helper hint for guard messages
- Kept backward compatibility in verification guard:
  - still tolerates legacy `nextAction.helperCommand`
  - still tolerates legacy full `verificationHelperCommand`
  - now compacts legacy helper commands before surfacing them in block messages
- Added regression coverage:
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/hooks/autoPermissionHooks.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies route state no longer persists full helper command strings for current snapshots

**Verification**:
- `yarn test tests/hooks/skillRouterHook.test.js tests/hooks/autoPermissionHooks.test.js tests/integration/installPipeline.test.js` → **79/79 passed**.
- `yarn test` → **371/371 passed**.

**Outcome**:
- Smaller `skill-router-state.json` and routed cache entries
- Less prompt-bearing helper text duplicated on disk
- Same index-first routing/guard behavior with less token/IO waste
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Keep DuraOne hidden but auto-load it when DuraOne signals appear

**Action**: Reintroduced DuraOne as a hidden conditional skill in the routing layer so it stays out of the default baseline but still activates automatically when the task clearly matches DuraOne.

**Changes applied**:
- Updated source routing and installed routing catalogs:
  - `src/index/taskRouting.js`
  - `templates/.claude/ukit/index/route-task.mjs`
  - `templates/.claude/hooks/skill-router.sh`
- Added strong DuraOne-specific activation signals:
  - prompt: `DuraOne`, `FE_DuraOne`, `BE_DuraOne`
  - prompt: `Nuxt 3`, `Sanic`, `Options API` (light supporting signals)
  - file/command: `FE_DuraOne/`, `BE_DuraOne/`, `SQL/duraone/`, other `duraone` path markers
- Important product decision:
  - DuraOne is **not** always-on
  - if `.claude/skills/duraone/SKILL.md` is present, the router may auto-load it when those strong domain signals appear
  - teammates still do **not** need to memorize a DuraOne-specific command; the intended workflow remains `ukit install`
- Also updated Codex guidance:
  - `templates/.codex/README.md`
  - documents that DuraOne/FE_DuraOne/BE_DuraOne/`SQL/duraone/` signals should map to the hidden DuraOne skill when installed
- Added regression coverage:
  - `tests/index/taskRouting.test.js`
  - `tests/hooks/skillRouterHook.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies source routing, Claude hook routing, and installed `route-task` all activate DuraOne when the hidden skill is present and DuraOne signals appear

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **74/74 passed**.
- `yarn test` → **374/374 passed**.

**Outcome**:
- DuraOne is no longer “lost” in practice when the project/task clearly matches it
- Hidden heavy skill stays dormant until needed, so baseline remains lighter
- Same product priorities preserved:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine for AI

## 2026-04-15 — Auto-install DuraOne from the normal `ukit install` flow

**Action**: Closed the last DuraOne product gap by making `ukit install` auto-detect DuraOne-shaped repositories and install the hidden DuraOne skill pack automatically, instead of relying on a separate pack command.

**Why this mattered**:
- The highest-priority product rule is still: the team remembers exactly one command — `ukit install`
- We had already restored hidden DuraOne routing **if the skill was present**
- But install-time behavior still required a manual DuraOne pack concept in the manifest, which broke the intended end-user UX
- That meant DuraOne repos could pass install without actually receiving `.claude/skills/duraone/SKILL.md`

**Changes applied**:
- Updated stack detection:
  - `src/stack/detectStack.js`
- Added strong install-time DuraOne markers:
  - top-level `FE_DuraOne`
  - top-level `BE_DuraOne`
  - top-level `SQL/duraone`
  - nested `*/FE_DuraOne`
  - nested `*/BE_DuraOne`
  - nested `*/SQL/duraone`
- Added surfaced stack metadata:
  - `flags.duraone`
  - `signals.duraone`
  - `detectedPacks` now includes `duraone` when those markers are present
- Updated manifest behavior + wording:
  - `manifests/platform.full.yaml`
  - removed wording that implied teammates should remember `--pack duraone`
  - changed DuraOne manifest items to install by default **when** the detected pack is `duraone`
  - kept non-DuraOne repos light because pack filtering still gates those items out
- Updated Codex-facing docs:
  - `templates/.codex/README.md`
  - now states that DuraOne skills are auto-installed by `ukit install` on DuraOne-shaped projects
- Added TDD coverage first, then implementation:
  - `tests/stack/detectStack.test.js`
  - `tests/integration/installPipeline.test.js`
  - verifies DuraOne pack detection from both top-level and nested repo markers
  - verifies one-command install creates `.claude/skills/duraone/SKILL.md`
  - verifies installed routing can immediately auto-load DuraOne after that same install

**Verification**:
- RED first:
  - `yarn test tests/stack/detectStack.test.js tests/integration/installPipeline.test.js -t "duraone|DuraOne"` → **failed as expected** before implementation because `detectedPacks` lacked `duraone`
- GREEN after implementation:
  - `yarn test tests/stack/detectStack.test.js tests/integration/installPipeline.test.js -t "duraone|DuraOne"` → **4 passed**
  - `yarn test` → **377/377 passed**
  - direct smoke: ran `node ./bin/ukit` inside a temp DuraOne-shaped fixture (`mainapp/FE_DuraOne/...`) and confirmed:
    - CLI printed `Detected packs: core, frontend, postgres, duraone`
    - `.claude/skills/duraone/SKILL.md` existed after install

**Outcome**:
- DuraOne now matches the product contract much better:
  - teammate runs `ukit install`
  - source-code index is built
  - hidden DuraOne skill is present automatically on matching repos
  - Claude/Codex can auto-route into that skill when prompt/file/tool evidence points there
- No extra command memory burden added to the team
- Index-first AI navigation remains unchanged and still central

## 2026-04-15 — Auto-route stack skills after install (frontend-vue / backend-api / postgres)

**Action**: Extended the skill router so Claude/Codex no longer auto-activate only the cross-cutting skills (debug/docs/tests/security/repo-maintenance/DuraOne). They now also auto-pick the installed stack skills for common frontend/API/SQL work after the same `ukit install`.

**Why this mattered**:
- The product promise is not only “skills are installed”; it is “the AI should recognize and use the right skill automatically”
- Before this batch, the router ignored major installed stack skills:
  - `.claude/skills/frontend-vue/SKILL.md`
  - `.claude/skills/backend-api/SKILL.md`
  - `.claude/skills/postgres/SKILL.md`
- That meant the team still benefited from `ukit install`, but AI could miss obvious stack guidance unless someone explicitly knew the skill names

**Changes applied**:
- Updated source router:
  - `src/index/taskRouting.js`
- Updated installed routers:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
- Added stack-specific routing lanes:
  - `frontend-vue`
    - prompt signals: `vue`, `nuxt`, `composable`, `pinia`, `script setup`, `options api`
    - file signals: `.vue`, `src/composables/`, `nuxt.config.*`, Vue page/layout/plugin locations
  - `backend-api`
    - prompt signals: `api`, `endpoint`, `controller`, `service`, `backend`, `express`, `fastify`, `sanic`, etc.
    - file signals: `src/api/`, `api/`, `routes/`, `controllers/`, `services/`, backend server entrypoints
  - `postgres`
    - prompt signals: `sql`, `postgres`, `postgresql`, `migration`, `schema`, `view`, `index`, `trigger`, `explain`, etc.
    - file signals: `.sql`, `SQL/`, `db/`, `migrations/`, `prisma/schema.prisma`
- Also tightened one small routing quality issue:
  - testing prompt matching now recognizes both `test` and `tests`
  - this helps combined stack + testing prompts route more naturally without the user wording having to be singular
- Updated Codex docs:
  - `templates/.codex/README.md`
  - added explicit common-trigger entries for `frontend-vue`, `backend-api`, and `postgres`

**Verification**:
- RED first:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js -t "frontend-vue|backend-api|postgres"` → **failed as expected** before implementation because those skills were not in the route catalogs
- GREEN after implementation:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js -t "frontend-vue|backend-api|postgres"` → **3 passed**
- Full regression:
  - `yarn test` → **380/380 passed**

**Outcome**:
- After `ukit install`, the AI now picks stack guidance much more naturally:
  - Vue/Nuxt/composable work → `frontend-vue`
  - API/endpoint/controller work → `backend-api`
  - SQL/PostgreSQL/migration/view work → `postgres`
- This reduces the gap between “skill installed” and “skill actually used”
- Still aligned with the product priorities:
  - teammates still remember only `ukit install`
  - source-code index remains the primary navigation engine
  - routing remains compact and evidence-driven instead of asking the user to memorize skill names

## 2026-04-15 — Auto-route the remaining high-value default skills (`frontend` + `delivery`)

**Action**: Closed two more install-vs-routing gaps by teaching the router to auto-activate:
- `frontend` for generic non-Vue UI/component/a11y work
- `delivery` as a low-score fallback for generic implementation prompts when no narrower stack/test/debug/docs skill dominates

**Why this mattered**:
- `ukit install` was already placing these skills into the repo:
  - `.claude/skills/frontend/SKILL.md`
  - `.claude/skills/delivery/SKILL.md`
- But without routing lanes, those installed defaults still depended on teammates knowing the skill names manually
- That conflicts with the top product rule: after `ukit install`, people should talk naturally and let the AI self-orchestrate

**Changes applied**:
- Updated source router:
  - `src/index/taskRouting.js`
- Updated installed routers:
  - `templates/.claude/hooks/skill-router.sh`
  - `templates/.claude/ukit/index/route-task.mjs`
- Added `frontend` routing signals:
  - prompt: `ui`, `ux`, `component`, `page`, `layout`, `responsive`, `accessibility`, `a11y`
  - file: `src/components/`, `ui/`, `pages/`, `screens/`, `layouts/`, `.jsx`, `.tsx`, and common style extensions
  - command: `storybook`, `vite`, `webpack`, `react`, `next`, `svelte`, `angular`
- Added `delivery` routing signals:
  - prompt: `implement`, `build`, `create`, `add`, `refactor`, `integrate`, `feature`, etc.
  - intentionally kept this score low so it behaves as a **fallback lane**, not a skill that steals routing from stronger stack/debug/test/docs/security matches
- Updated Codex docs:
  - `templates/.codex/README.md`
  - documented new common trigger hints for `frontend` and `delivery`
- Tightened regression test wording:
  - the “no skill signals” route test now uses a non-technical finance prompt to avoid accidental UI wording overlap

**Verification**:
- RED first:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js -t "frontend and delivery|generic frontend work|implementation work to delivery"` → **failed as expected** before the new catalogs/signals existed
- GREEN after implementation:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js -t "frontend and delivery|generic frontend work|implementation work to delivery"` → **3 passed**
- Full regression:
  - `yarn test` → **383/383 passed**

**Outcome**:
- After `ukit install`, the default install now covers more real-world natural prompts:
  - React/JSX/general UI work can pick `frontend`
  - generic “implement/build/add feature” prompts can still pick `delivery` when no narrower skill is a better fit
- This further reduces the chance that installed skills sit unused
- Still aligned with the product priorities:
  - teammates still remember only `ukit install`
  - source-code index remains the primary navigation engine
  - `delivery` remains low-noise to avoid token waste and avoid overshadowing narrower skills

## 2026-04-15 — Add route-catalog drift guards between manifest, source router, and installed router

**Action**: Added a dedicated drift-prevention layer so installed defaults and runtime routing cannot quietly fall out of sync again.

**Why this mattered**:
- We had already fixed several concrete routing gaps (`duraone`, `frontend-vue`, `backend-api`, `postgres`, `frontend`, `delivery`)
- But the underlying risk was still present:
  - source routing had one catalog
  - installed `route-task` had another copy
  - the Claude `skill-router` hook had another copy
  - the manifest kept deciding which skills get installed by default
- That made it too easy for future edits to:
  - add a default-installed skill that never auto-routes
  - update source routing but forget installed routing
  - update installed routing but forget source routing

**Changes applied**:
- Created a source route-catalog module:
  - `src/index/routeCatalog.js`
- Created an installed route-catalog module:
  - `templates/.claude/ukit/index/route-catalog.mjs`
- Updated source routing to consume the shared source catalog:
  - `src/index/taskRouting.js`
- Updated installed `route-task` to import the installed shared catalog:
  - `templates/.claude/ukit/index/route-task.mjs`
- Updated the Claude `skill-router` hook to load the installed shared catalog dynamically instead of embedding yet another independent copy:
  - `templates/.claude/hooks/skill-router.sh`
- Updated the manifest so the installed route-catalog file is actually shipped:
  - `manifests/platform.full.yaml`
  - added `ukit-index-route-catalog-script`
  - wired `route-task` + `hook-skill-router` to depend on it
- Updated hook tests to stage the installed route-catalog file in temp fixtures:
  - `tests/hooks/skillRouterHook.test.js`

**New regression guard**:
- Added:
  - `tests/index/routeCatalog.test.js`
- It now verifies two durable product rules:
  1. the installed template route catalog matches the source route catalog exactly
  2. every default-installed skill in the manifest is either:
     - auto-routed, or
     - explicitly listed as manual-only with a reason
- Manual-only skills now have an intentional documented allowlist in the test rather than “accidental silence”

**Verification**:
- RED first:
  - `yarn test tests/index/routeCatalog.test.js` → **failed as expected** before implementation because `src/index/routeCatalog.js` did not exist
- GREEN targeted:
  - `yarn test tests/index/routeCatalog.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js` → **102/102 passed**
- Full regression:
  - `yarn test` → **385/385 passed**

**Outcome**:
- Future drift is much harder now:
  - source router and installed router have a stronger shared contract
  - default-installed skills cannot silently disappear from the routing story
  - the one-command UX (`ukit install`) is better protected at the test level, not just by memory
- Still aligned with product priorities:
  - teammates still only need `ukit install`
  - source-code index remains the primary navigation engine
  - auto-routing stays deliberate and low-waste instead of broad/noisy

## 2026-04-15 — Promote `webapp-testing`, `root-cause-tracing`, and `research` into precise auto-routing lanes

**Action**: Reduced the manual-only default-skill list again by auto-routing three high-signal specialized skills when prompts explicitly ask for them:
- `webapp-testing`
- `root-cause-tracing`
- `research`

**Why this mattered**:
- These skills were already installed by default but still hidden behind skill-name knowledge
- Unlike broader niche skills, these three have very recognizable natural-language asks:
  - browser automation / Playwright / screenshot / local webapp
  - root cause / original trigger / trace backward / deep stack
  - research / compare / evaluate / latest docs / real-world examples
- That makes them good candidates for auto-routing **without** turning the router noisy

**Changes applied**:
- Updated shared source route catalog:
  - `src/index/routeCatalog.js`
- Updated installed route catalog:
  - `templates/.claude/ukit/index/route-catalog.mjs`
- Added routing lanes:
  - `webapp-testing`
    - prompt signals: `playwright`, `browser`, `screenshot`, `localhost`, `local webapp`, `networkidle`, `e2e`, `end-to-end`
    - command signals: Playwright / `with_server.py` / `page.goto` / common dev-server commands
    - file signals: `e2e/`, `playwright/`, `playwright.config.*`
  - `root-cause-tracing`
    - prompt signals: `root cause`, `original trigger`, `trace back`, `deep stack`, `find polluter`, etc.
    - command signal: `find-polluter.sh`
  - `research`
    - prompt signals: `research`, `compare`, `evaluate`, `trade-offs`, `look up`, `which library`, `latest docs`, `real-world examples`
    - command signals: `searchGitHub`, `web_search_exa`, `get_code_context_exa`
- Updated drift-guard allowlist:
  - `tests/index/routeCatalog.test.js`
  - removed those three skills from the manual-only list because they are now intentionally auto-routed
- Updated Codex-facing trigger docs:
  - `templates/.codex/README.md`

**Verification**:
- RED first:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js -t "webapp-testing|root-cause-tracing|research"` → **failed as expected** before the new lanes existed
- GREEN targeted:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "webapp-testing|root-cause-tracing|research|route catalog drift guard"` → **5 passed**
- Full regression:
  - `yarn test` → **388/388 passed**

**Outcome**:
- After `ukit install`, the AI can now self-orchestrate more specialized workflows from natural language:
  - Playwright/browser/e2e/screenshot requests → `webapp-testing`
  - deep backward bug-trace requests → `root-cause-tracing`
  - library/API comparison and latest-doc research requests → `research`
- This continues to improve the “installed skill → actually used skill” conversion rate
- Still aligned with the product priorities:
  - teammates still remember only `ukit install`
  - source-code index remains the primary navigation engine
  - routing remains precise enough to avoid token waste

## 2026-04-15 — Promote `sql-optimization-patterns`, `frontend-design`, and `canvas-design` into precise auto-routing lanes

**Action**: Reduced the manual-only default-skill list again by auto-routing three more high-signal skills when the prompt is explicit enough:
- `sql-optimization-patterns`
- `frontend-design`
- `canvas-design`

**Why this mattered**:
- These skills were already shipping by default after `ukit install`, but teammates still had to know the skill names mentally to benefit from them
- That violated the highest-priority UX rule:
  - teammates should remember only `ukit install`
  - then open Claude/Codex and ask naturally
- These three skills have strong enough natural-language signatures to auto-route precisely without turning the router noisy:
  - SQL performance work: `EXPLAIN ANALYZE`, `slow query`, `query plan`, `Seq Scan`, `index tuning`
  - premium frontend craft: `pixel-perfect`, `design system`, `strong visual direction`, `landing page hero`
  - static visual artifact work: `poster`, `artwork`, `static PNG/PDF`, `museum-quality`

**Changes applied**:
- Updated the shared source route catalog:
  - `src/index/routeCatalog.js`
- Updated the installed route catalog mirror:
  - `templates/.claude/ukit/index/route-catalog.mjs`
- Added precise routing lanes:
  - `sql-optimization-patterns`
    - explicit SQL-performance prompt signals
    - `EXPLAIN ANALYZE` / `pg_stat_statements` command signals
    - low-weight `.sql` reinforcement only, so ordinary SQL work still primarily routes to `postgres`
  - `frontend-design`
    - premium/high-design frontend prompt signals
    - landing-page / hero / design-system cues
    - lightweight UI-file reinforcement so it pairs with `frontend` instead of replacing it broadly
  - `canvas-design`
    - explicit poster/artwork/static-asset prompt signals only
    - no broad file-only trigger, to avoid stealing unrelated PNG/PDF flows
- Updated Codex-facing docs:
  - `templates/.codex/README.md`
  - reinforced the product rule that the team should only remember `ukit install`
  - reinforced that the source-code index remains the primary navigation engine
  - documented the new high-signal triggers
- Updated the route-catalog drift guard:
  - `tests/index/routeCatalog.test.js`
  - removed the three skills from the manual-only allowlist because they are now intentionally auto-routed

**Verification**:
- RED first:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "sql optimization|premium frontend design|static canvas design|default-installed skill"` → **failed as expected** before the new lanes existed
- GREEN targeted:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "sql optimization|premium frontend design|static canvas design|default-installed skill"` → **4 passed**

**Outcome**:
- After `ukit install`, the AI can now self-activate more of the already-installed skill surface area:
  - query tuning asks → `sql-optimization-patterns`
  - premium landing page / design-system asks → `frontend-design`
  - poster / artwork / static visual artifact asks → `canvas-design`
- This keeps the UX closer to the intended product shape:
  - one command for the team: `ukit install`
  - ask naturally after install
  - keep source-code indexing as the first file-discovery engine
  - keep routing precise enough to save time and tokens instead of wasting them

## 2026-04-15 — Promote `executing-plans`, `file-organizer`, `pdf`, and `pptx` into precise explicit-signal routing lanes

**Action**: Cleaned another chunk of the default-installed skill surface area by auto-routing four more skills only when the ask is explicit enough:
- `executing-plans`
- `file-organizer`
- `pdf`
- `pptx`

**Why this mattered**:
- These skills were already being installed by default after `ukit install`, but users still had to know the names to get the value
- That is exactly the kind of product friction we are trying to remove:
  - team remembers only `ukit install`
  - then asks naturally
  - AI should pick the skill when the request is obvious
- These four are safe to promote because their language is very distinct:
  - plan execution asks
  - file/folder cleanup asks
  - PDF manipulation asks
  - PowerPoint/presentation asks
- This keeps the auto-router useful without making it broad or noisy

**Changes applied**:
- Updated shared source route catalog:
  - `src/index/routeCatalog.js`
- Updated installed route catalog mirror:
  - `templates/.claude/ukit/index/route-catalog.mjs`
- Added precise signal lanes:
  - `executing-plans`
    - `execute this plan`
    - `implementation plan`
    - `controlled batches`
    - `checkpoints`
    - lightweight `plans/` / plan-file reinforcement
  - `file-organizer`
    - `organize this folder`
    - `dedupe duplicate files`
    - `clean up old files`
    - `folder structure`
  - `pdf`
    - `fill PDF`
    - `merge PDF`
    - `split PDF`
    - `extract tables from PDF`
    - `.pdf` file-path reinforcement
  - `pptx`
    - `PowerPoint`
    - `presentation deck`
    - `speaker notes`
    - `slide layout`
    - `.pptx` file-path reinforcement
- Updated route-catalog drift guard:
  - `tests/index/routeCatalog.test.js`
  - removed these four skills from the manual-only allowlist because they are now intentionally auto-routed
- Updated Codex-facing docs:
  - `templates/.codex/README.md`

**Verification**:
- RED first:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "executing-plans|file-organizer|pdf|pptx|default-installed skill"` → **failed as expected** before the new lanes existed
- GREEN targeted:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "executing-plans|file-organizer|pdf|pptx|default-installed skill"` → **4 passed**

**Outcome**:
- More of the “already installed” kit now becomes “actually usable without remembering names”
- Still aligned with the core priorities:
  - one command for the team: `ukit install`
  - ask naturally after install
  - keep the source-code index as the main engine for code navigation
  - only auto-route when the signal is specific enough to avoid token waste

## 2026-04-15 — Promote `pdf-processing-pro` and `sharing-skills` into narrow specialist auto-routing lanes

**Action**: Cleaned almost all remaining default-installed manual lanes by auto-routing two more skills, but only on extremely explicit prompts:
- `pdf-processing-pro`
- `sharing-skills`

**Why this mattered**:
- These two were still installed by default yet still required remembering the skill names
- Both have highly distinctive language, so they are safe to auto-route without contaminating ordinary coding flows:
  - production OCR / batch PDF / validation pipelines
  - share this skill upstream / open a PR for this skill
- This keeps serving the highest-priority UX:
  - teammates remember only `ukit install`
  - then ask naturally
  - the system chooses the specialist lane when the ask is unambiguous

**Changes applied**:
- Updated shared source route catalog:
  - `src/index/routeCatalog.js`
- Updated installed route catalog mirror:
  - `templates/.claude/ukit/index/route-catalog.mjs`
- Added precise signal lanes:
  - `pdf-processing-pro`
    - `production-ready PDF`
    - `batch OCR`
    - `scanned PDFs`
    - `validation`
    - `robust error handling`
    - script/tool reinforcement like `analyze_form.py`, `fill_form.py`, `extract_tables.py`, `validate_pdf.py`, `tesseract`
    - low-weight `.pdf` reinforcement so it can pair with the base `pdf` skill
  - `sharing-skills`
    - `contribute this skill upstream`
    - `share this skill`
    - `open a PR for this skill`
    - `create a branch, push it, and open a PR`
    - skill-file-path reinforcement on `.claude/skills/*/SKILL.md`
- Updated route-catalog drift guard:
  - `tests/index/routeCatalog.test.js`
  - removed these two from the manual-only allowlist because they are now intentionally auto-routed
- Updated Codex-facing docs:
  - `templates/.codex/README.md`

**Verification**:
- RED first:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "pdf-processing-pro|sharing-skills|default-installed skill"` → **failed as expected** before the new lanes existed
- GREEN targeted:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "pdf-processing-pro|sharing-skills|default-installed skill"` → **4 passed**

**Outcome**:
- After this batch, almost every default-installed skill that has a natural explicit prompt now actually self-activates
- Remaining manual-only lanes are now the intentional ones:
  - `subagent-driven-development`
  - `verification-before-completion`
- That means the next cleanup wins are more likely in speed / IO / token efficiency rather than broadening routing further

## 2026-04-15 — Stop non-code specialist lanes from wasting indexed context and verification work

**Action**: Tightened the routing hot path so clearly non-code specialist lanes no longer pull `resolve-context` / `verify-context` by default.

**Why this mattered**:
- After expanding auto-routing, more specialist skills were correctly being selected from natural prompts
- But some of those lanes were still inheriting code-first helper behavior that does not help for:
  - PDF workflows
  - PowerPoint workflows
  - file/folder cleanup
  - poster/static artifact creation
  - skill-sharing / upstream PR flows
  - “execute this plan” entry points
- That wasted:
  - source-code index reads
  - helper-cache probes
  - route summary space
  - tokens spent on irrelevant “pull indexed context” suggestions
- The fix had to preserve the core principle:
  - **index-first for code tasks**
  - **no pointless index drag for non-code specialist tasks**

**Changes applied**:
- Added `contextMode: standalone` metadata to the route catalog entries for:
  - `executing-plans`
  - `file-organizer`
  - `pdf`
  - `pdf-processing-pro`
  - `pptx`
  - `sharing-skills`
  - `canvas-design`
- Updated source router:
  - `src/index/taskRouting.js`
  - standalone-primary routes now skip `resolveContext(...)` and `deriveVerificationPlan(...)`
- Updated installed route-task helper:
  - `templates/.claude/ukit/index/route-task.mjs`
  - skips helper-cache reads and code-index/verification planning for standalone-primary routes
  - request keys now include skill context modes so old cached route state cannot be reused incorrectly after routing-policy changes
- Updated Claude skill-router hook:
  - `templates/.claude/hooks/skill-router.sh`
  - standalone-primary routes now skip index/helper generation and go directly to the skill
- Added one important safeguard:
  - if a supposedly standalone specialist prompt still targets a **real code file**, indexed context remains enabled
  - example: a PDF-related bug in `src/pdf/parser.js` should still use the source-code index
- Updated route-catalog drift normalization:
  - `tests/index/routeCatalog.test.js`
  - now includes `contextMode` so source/template metadata cannot drift silently
- Updated Codex-facing docs:
  - `templates/.codex/README.md`

**Verification**:
- RED first:
  - targeted specialist-routing tests failed before the optimization because those routes still produced indexed helper lanes
- GREEN targeted:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "read-skill-instructions|standalone specialist|executing-plans|file-organizer|pdf|pptx|pdf-processing-pro|sharing-skills|default-installed skill|indexed context enabled"` → **8 passed**

**Outcome**:
- Non-code specialist routes are now leaner:
  - they go straight to `read-skill-instructions`
  - they stop probing irrelevant code-context helpers
  - they emit shorter, less wasteful route summaries
- Code tasks still keep the original behavior:
  - source-code index remains the primary navigation engine
  - indexed context stays available when the target is actually code
- This is exactly the kind of cleanup that improves speed and token efficiency **without** hurting the one-command UX (`ukit install`)

## 2026-04-15 — Remove eager index refresh from installed `route-task` for standalone specialist lanes

**Action**: Tightened the installed `route-task` helper one step further so it no longer refreshes/builds the source-code index **before** deciding whether a standalone specialist route even needs index context.

**Why this mattered**:
- After the previous batch, standalone specialist lanes already skipped `resolve-context` / `verify-context`
- But installed `route-task` still did one expensive thing too early:
  - it refreshed/built the index first
  - then read verification fingerprints
  - only after that did it route to `read-skill-instructions`
- For requests like:
  - fill this PDF
  - update this deck
  - organize this folder
  - execute this plan
  - share this skill upstream
  that eager index work is pure waste

**Changes applied**:
- Updated installed route-task helper:
  - `templates/.claude/ukit/index/route-task.mjs`
- New flow:
  1. prepare route and detect matched skills
  2. decide whether indexed context is actually needed
  3. only then refresh/build index and load verification fingerprints **if required**
- For standalone specialist routes:
  - `indexGeneratedAtMs` stays `null`
  - verification fingerprint stays `null`
  - no eager `.cache/index/*` creation
  - no eager helper-cache creation
- Request keys still remain safe because:
  - standalone routes no longer depend on index freshness
  - code routes still include the same freshness/fingerprint data

**Verification**:
- RED first:
  - added integration test that routes a standalone PDF task without prebuilding the index
  - before the fix, `route-task` still created `.cache/index/files.json`
- GREEN targeted:
  - `yarn test tests/integration/installPipeline.test.js -t "standalone specialist prompts without forcing index build"` → **1 passed**
- Broader targeted regression:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/routeCatalog.test.js -t "standalone specialist|read-skill-instructions|indexed context enabled|forcing index build|executing-plans|file-organizer|pdf|pptx|pdf-processing-pro|sharing-skills"` → **8 passed**

**Outcome**:
- Installed routing is leaner on the exact workflows that should feel instant
- The source-code index is still preserved for code tasks
- The one-command product promise stays intact:
  - teammates remember only `ukit install`
  - AI routes appropriately
  - no unnecessary index drag for non-code specialist asks

## 2026-04-15 — Remove eager index-metadata reads from the Claude `skill-router` hook for standalone specialist lanes

**Action**: Applied the same “don’t do expensive work before you know you need it” rule to the Claude `skill-router` hook.

**Why this mattered**:
- After fixing installed `route-task`, Claude hook routing still had a smaller but real hot-path waste:
  - it read `.cache/index/files.json`
  - only then decided a standalone specialist lane did not need indexed context
- That is small compared to a full rebuild, but it still violates the same principle and adds avoidable file IO on repeated prompt/tool hooks

**Changes applied**:
- Updated:
  - `templates/.claude/hooks/skill-router.sh`
- New behavior:
  1. detect selected skills
  2. decide whether indexed context is needed
  3. only read `indexGeneratedAtMs` when the route genuinely depends on code-index context
- Standalone specialist lanes now skip that metadata read entirely

**Verification**:
- RED first:
  - added a hook test that turns `.cache/index/files.json` into a FIFO named pipe
  - if the hook reads the file, it hangs and times out
  - before the fix, the test timed out exactly as expected
- GREEN targeted:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "without reading index metadata first"` → **1 passed**
- Broader targeted regression:
  - `yarn test tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js -t "without reading index metadata first|forcing index build|standalone specialist|read-skill-instructions|indexed context enabled|executing-plans|file-organizer|pdf|pptx|pdf-processing-pro|sharing-skills"` → **9 passed**

**Outcome**:
- Both installed entry points are now aligned:
  - `route-task` does not eagerly refresh/build the index for standalone lanes
  - `skill-router` does not eagerly read index metadata for standalone lanes
- This further reduces wasted IO and keeps specialist non-code flows responsive without weakening index-first behavior for real code tasks

## 2026-04-15 — Remove duplicate route-cache rewrites on cached Claude hook route revival

**Action**: Trimmed an extra machine-cache write from the Claude `skill-router` hook when it revives a non-last route snapshot from `route-cache.json`.

**Why this mattered**:
- The hook already had a good LRU reuse path for returning to a previous routed task
- But that reuse path still did two writes to the same cache file:
  1. `readRecentCacheEntry(..., { touch: true })` moved the reused entry back to the front
  2. the hook then wrote the same route back into `route-cache.json` again
- That second write gave no meaningful routing benefit:
  - the LRU ordering was already updated
  - the reused route payload was already good enough
  - only the shared state file actually needed the fresh `ts/source` stamp

**Changes applied**:
- Updated:
  - `templates/.claude/hooks/skill-router.sh`
- New behavior on cached non-last route reuse:
  - still refreshes route-cache recency once
  - still writes fresh `skill-router-state.json` for the current hook turn
  - no longer rewrites `route-cache.json` a second time

**Verification**:
- RED first:
  - added a hook test that instruments `route-cache.json` writes through `NODE_OPTIONS --require=...`
  - scenario: route A → route B → route A again
  - before the fix, the cache write counter hit **4**
- GREEN targeted:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "touches route-cache only once when reviving a non-last cached route"` → **1 passed**
- Broader regression:
  - `yarn test tests/hooks/skillRouterHook.test.js` → **19 passed**

**Outcome**:
- Claude hook routing now wastes less disk IO on one of the hottest repeat-routing paths
- This keeps the “team only remembers `ukit install`” UX unchanged
- And it does **not** weaken the critical source-code-index-first behavior for real code tasks

## 2026-04-15 — Stop rewriting shared routed state on immediate same-request `route-task` reuse

**Action**: Removed an unnecessary `skill-router-state.json` rewrite from the installed `route-task` helper when the exact same routed request is repeated immediately.

**Why this mattered**:
- The installed `route-task` helper already had a fast reuse lane for:
  - same prompt/tool/target
  - same indexed freshness
  - same verification fingerprint
- But even on that hottest reuse path, it still rewrote `.claude/ukit/skill-router-state.json`
- For an immediate repeat route request, that write was pure waste because:
  - the shared routed state was already current
  - the printed route summary did not depend on a fresh write
  - the one-command `ukit install` product flow did not benefit from rewriting identical machine state

**Changes applied**:
- Updated:
  - `templates/.claude/ukit/index/route-task.mjs`
- New behavior:
  - if the existing shared state already matches the exact route request key
  - `route-task` now prints the already-available routed summary directly
  - and skips rewriting `skill-router-state.json`
- Important non-change:
  - real code tasks still stay **source-code-index-first**
  - this only removes redundant machine-state IO on identical repeat routing

**Verification**:
- RED first:
  - added an integration test that instruments writes to `skill-router-state.json`
  - before the fix, two identical `route-task` calls produced **2** state writes
- GREEN targeted:
  - `yarn test tests/integration/installPipeline.test.js -t "does not rewrite shared routed state on an immediate same-request route-task reuse"` → **1 passed**
- Broader route-task regression:
  - `yarn test tests/integration/installPipeline.test.js -t "reuses the same routed snapshot on repeated route-task calls without recomputing indexed context|does not rewrite route-cache on an immediate same-request route-task reuse|does not rewrite shared routed state on an immediate same-request route-task reuse"` → **3 passed**

**Outcome**:
- Repeated route-task calls are slightly cheaper on disk IO
- The system still routes from the same indexed evidence for code work
- And the end-user story stays the same:
  - run `ukit install`
  - open Claude/Codex
  - ask naturally

## 2026-04-15 — Keep `verify-context` cache reuse passive when borrowing `resolve-context` results

**Action**: Stopped the installed `verify-context` helper from touching/reordering `resolve-context-cache.json` when it only needs a cached context result as an internal dependency.

**Why this mattered**:
- `verify-context` already knew how to reuse `resolve-context` output instead of recomputing context
- But for a non-last cached context entry, that dependency read used `touch: true`
- So verification planning could silently rewrite `resolve-context-cache.json` even though:
  - the user did not explicitly run `resolve-context` again
  - no new context result was produced
  - the helper only wanted to read existing indexed context
- That is exactly the kind of hidden machine-only write amplification we want to shave off

**Changes applied**:
- Updated:
  - `templates/.claude/ukit/index/verify-context.mjs`
- New behavior:
  - `verify-context` still reuses the cached `resolve-context` result when available
  - but it now reads that dependency cache entry **passively**
  - so non-last cache hits no longer rewrite `resolve-context-cache.json`

**Verification**:
- RED first:
  - added an integration test that instruments writes to `resolve-context-cache.json`
  - scenario:
    1. cache context A
    2. cache context B
    3. run `verify-context` for A
  - before the fix, write count hit **3**
- GREEN targeted:
  - `yarn test tests/integration/installPipeline.test.js -t "does not rewrite resolve-context cache when verify-context reuses a non-last cached context entry|reuses resolve-context helper cache before recomputing context in verify-context helper|keeps multiple recent verify-context helper results so alternating plans reuse cached context"` → **3 passed**
- Broader verify regression:
  - `yarn test tests/integration/installPipeline.test.js -t "reuses cached verify-context helper results when the request and verification env are unchanged|reuses resolve-context helper cache before recomputing context in verify-context helper|does not rewrite resolve-context cache when verify-context reuses a non-last cached context entry|keeps multiple recent verify-context helper results so alternating plans reuse cached context|invalidates verify-context helper cache when verification environment changes"` → **5 passed**

**Outcome**:
- Helper-cache reuse is leaner and less noisy on disk
- Verification planning still stays tied to the same indexed code context
- And the main product promise stays unchanged:
  - one install command: `ukit install`
  - source-code index remains critical for real code tasks
  - speed improves by cutting hidden non-value writes

## 2026-04-15 — Compact helper-cache request keys so machine cache files stop carrying raw prompt text

**Action**: Replaced raw JSON helper-cache request keys with stable digest keys across the installed helper scripts:
- `resolve-context`
- `verify-context`
- `query-index`
- `triage`

Also aligned installed `route-task` to use the same compact helper-cache key builders so helper cache reuse/seeding still matches perfectly.

**Why this mattered**:
- We had already compacted routed shared-state request identifiers
- But helper caches still stored verbose requestKey JSON that embedded machine-only payloads like:
  - full intent text
  - query text
  - triage signature text
  - verification fingerprint JSON blobs
- That created unnecessary machine-state bloat on disk and carried more raw prompt content than needed
- The helper only needs a stable equality key, not the original raw payload

**Changes applied**:
- Updated:
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
  - `templates/.claude/ukit/index/query-index.mjs`
  - `templates/.claude/ukit/index/triage.mjs`
  - `templates/.claude/ukit/index/route-task.mjs`
- New behavior:
  - helper caches now store compact request keys like `resolve-v1:<digest>`
  - raw helper intents/queries/signatures no longer live inside `requestKey`
  - route-task still seeds and reuses those helper caches correctly because it now builds the same digest keys

**Verification**:
- RED first:
  - strengthened helper-cache integration tests to assert `requestKey` no longer contains raw intent/query/signature fields
  - before the fix, all four helper-cache assertions failed because the cache files still contained raw JSON keys
- GREEN targeted:
  - `yarn test tests/integration/installPipeline.test.js -t "reuses cached resolve-context helper results when the indexed snapshot and request are unchanged|reuses cached query-index helper results when the request and index are unchanged|reuses cached triage helper results when the request and index are unchanged|reuses cached verify-context helper results when the request and verification env are unchanged|seeds resolve-context and verify-context helper caches from a fresh route-task computation|reuses helper context caches before recomputing context in route-task"` → **6 passed**
- Broader helper/route regression:
  - `yarn test tests/integration/installPipeline.test.js -t "reuses cached resolve-context helper results when the indexed snapshot and request are unchanged|keeps multiple recent resolve-context helper results so alternating lookups do not thrash the cache|reuses cached query-index helper results when the request and index are unchanged|reuses cached triage helper results when the request and index are unchanged|reuses cached verify-context helper results when the request and verification env are unchanged|reuses resolve-context helper cache before recomputing context in verify-context helper|does not rewrite resolve-context cache when verify-context reuses a non-last cached context entry|keeps multiple recent verify-context helper results so alternating plans reuse cached context|invalidates verify-context helper cache when verification environment changes|seeds resolve-context and verify-context helper caches from a fresh route-task computation|reuses helper context caches before recomputing context in route-task"` → **11 passed**

**Outcome**:
- Installed helper caches are smaller and cleaner
- Less raw prompt text is persisted in machine-only helper state
- The critical product behavior is unchanged:
  - teammates still just run `ukit install`
  - code tasks still rely on the source-code index first
  - helper/route cache reuse still keys off the same indexed freshness and verification state

## 2026-04-15 — Remove redundant `projectFingerprint` payloads from persisted verify-context cache entries

**Action**: Dropped the extra persisted `projectFingerprint` field from installed `verify-context` cache entries and from the matching route-task verify-cache seeding path.

**Why this mattered**:
- After compacting helper-cache `requestKey`s, verify-context invalidation was already fully encoded in the digest key
- But the cache entry body still stored the raw `projectFingerprint` JSON string as a separate field
- That meant each verify-context cache entry still carried a large machine-only payload even though:
  - cache lookup no longer needed it directly
  - route-task seeding no longer needed it directly
  - invalidation still worked via the requestKey digest derived from the same fingerprint

**Changes applied**:
- Updated:
  - `templates/.claude/ukit/index/verify-context.mjs`
  - `templates/.claude/ukit/index/route-task.mjs`
- New behavior:
  - verify-context cache entries still include:
    - compact requestKey
    - indexGeneratedAtMs
    - updatedAt
    - result
  - but they no longer persist a redundant raw `projectFingerprint` field

**Verification**:
- RED first:
  - strengthened the verify-context cache integration assertion to require that the raw cache JSON no longer contains `"projectFingerprint"`
  - before the fix, that assertion failed because every verify-context entry still embedded the raw fingerprint blob
- GREEN targeted:
  - `yarn test tests/integration/installPipeline.test.js -t "reuses cached verify-context helper results when the request and verification env are unchanged|seeds resolve-context and verify-context helper caches from a fresh route-task computation|reuses helper context caches before recomputing context in route-task|invalidates verify-context helper cache when verification environment changes"` → **4 passed**
- Broader verify/route regression:
  - `yarn test tests/integration/installPipeline.test.js -t "reuses cached verify-context helper results when the request and verification env are unchanged|reuses resolve-context helper cache before recomputing context in verify-context helper|does not rewrite resolve-context cache when verify-context reuses a non-last cached context entry|keeps multiple recent verify-context helper results so alternating plans reuse cached context|invalidates verify-context helper cache when verification environment changes|seeds resolve-context and verify-context helper caches from a fresh route-task computation|reuses helper context caches before recomputing context in route-task"` → **7 passed**

**Outcome**:
- verify-context cache files are leaner again
- invalidation correctness is preserved because the fingerprint still participates in the compact request key
- and the product story stays the same:
  - teammates still only remember `ukit install`
  - source-code indexing remains the backbone for code-task routing and verification

## 2026-04-15 — Remove redundant `indexGeneratedAtMs` payloads from persisted helper-cache entries

**Action**: Dropped the extra persisted `indexGeneratedAtMs` field from installed helper-cache entries across:
- `resolve-context`
- `verify-context`
- `query-index`
- `triage`

Also removed the same redundant field from route-task helper-cache seeding.

**Why this mattered**:
- After compacting helper-cache request keys, indexed freshness was already encoded in the digest key
- But helper-cache entry bodies still stored another copy of the same freshness timestamp as `indexGeneratedAtMs`
- That made every helper-cache entry slightly larger without adding new lookup power, because current consumers only need:
  - `requestKey`
  - `updatedAt`
  - `result`

**Changes applied**:
- Updated:
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
  - `templates/.claude/ukit/index/query-index.mjs`
  - `templates/.claude/ukit/index/triage.mjs`
  - `templates/.claude/ukit/index/route-task.mjs`
- New behavior:
  - helper caches still invalidate correctly because indexed freshness remains part of the digest request key
  - entry bodies no longer persist a second copy of that timestamp

**Verification**:
- RED first:
  - tightened helper-cache integration assertions to require that raw helper cache JSON no longer contains `"indexGeneratedAtMs"`
  - before the fix, all four helper-cache assertions failed because each entry still carried the timestamp field
- GREEN targeted:
  - `yarn test tests/integration/installPipeline.test.js -t "reuses cached resolve-context helper results when the indexed snapshot and request are unchanged|reuses cached query-index helper results when the request and index are unchanged|reuses cached triage helper results when the request and index are unchanged|reuses cached verify-context helper results when the request and verification env are unchanged|seeds resolve-context and verify-context helper caches from a fresh route-task computation|reuses helper context caches before recomputing context in route-task"` → **6 passed**
- Broader helper/route regression:
  - `yarn test tests/integration/installPipeline.test.js -t "reuses cached resolve-context helper results when the indexed snapshot and request are unchanged|keeps multiple recent resolve-context helper results so alternating lookups do not thrash the cache|reuses cached query-index helper results when the request and index are unchanged|reuses cached triage helper results when the request and index are unchanged|reuses cached verify-context helper results when the request and verification env are unchanged|reuses resolve-context helper cache before recomputing context in verify-context helper|does not rewrite resolve-context cache when verify-context reuses a non-last cached context entry|keeps multiple recent verify-context helper results so alternating plans reuse cached context|invalidates verify-context helper cache when verification environment changes|seeds resolve-context and verify-context helper caches from a fresh route-task computation|reuses helper context caches before recomputing context in route-task"` → **11 passed**

**Outcome**:
- Helper caches are slightly leaner again
- Indexed freshness/invalidation behavior stays intact
- And the core product promise is unchanged:
  - one command for the team: `ukit install`
  - source-code index still drives code-task routing and fast file discovery

## 2026-04-15 — Keep shared routed state compact even when reviving from route-cache

**Action**: Removed `indexGeneratedAtMs` from the shared-state objects reconstructed during non-last route-cache revival in:
- `templates/.claude/hooks/skill-router.sh`
- `templates/.claude/ukit/index/route-task.mjs`

**Why this mattered**:
- Earlier cleanup intentionally removed `indexGeneratedAtMs` from persisted shared routed state
- But the route-cache revival branches were still rebuilding shared state like:
  - copy cached route
  - stamp new `source/ts/requestKey`
  - re-add `indexGeneratedAtMs`
- That meant one of the hottest reuse lanes could silently reintroduce a field the compact shared-state format no longer wanted
- This is exactly the kind of machine-state drift that slowly bloats artifacts again over time

**Changes applied**:
- Updated the cached-route revival branches so they no longer add `indexGeneratedAtMs` back into shared state
- Important non-change:
  - route reuse behavior is unchanged
  - route-cache LRU behavior is unchanged
  - code-task routing still remains source-code-index-first

**Verification**:
- RED first:
  - tightened the existing non-last route-cache reuse tests for both:
    - Claude `skill-router`
    - installed `route-task`
  - to require that revived `skill-router-state.json` still does **not** contain `indexGeneratedAtMs`
  - before the fix, the hook test failed because revive logic reintroduced the field as `null`
- GREEN targeted:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "reuses a recent non-last routed snapshot from cache when the same task returns later"` → **1 passed**
  - `yarn test tests/integration/installPipeline.test.js -t "reuses a recent non-last routed snapshot on route-task helper calls to avoid recomputing context"` → **1 passed**
- Broader hot-path regression:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "reuses a recent non-last routed snapshot from cache when the same task returns later|touches route-cache only once when reviving a non-last cached route|stores a resolve-context recommendation when index helpers are available"` → **3 passed**
  - `yarn test tests/integration/installPipeline.test.js -t "reuses a recent non-last routed snapshot on route-task helper calls to avoid recomputing context|does not rewrite route-cache on an immediate same-request route-task reuse|does not rewrite shared routed state on an immediate same-request route-task reuse|runs the installed route-task helper to suggest a concrete Codex next step from indexed context"` → **4 passed**

**Outcome**:
- Shared routed state stays compact consistently, not just on the fresh-compute path
- That keeps machine-state hygiene aligned with the “don’t waste anything” priority
- And the user-facing product remains the same:
  - teammates remember only `ukit install`
  - source-code index still powers fast code-task discovery and routing

## 2026-04-15 — Keep `route-cache` entries lean by dropping volatile per-turn fields

**Action**: Stopped persisting `source` and `ts` inside `route-cache` entries for both:
- `templates/.claude/hooks/skill-router.sh`
- `templates/.claude/ukit/index/route-task.mjs`

**Why this mattered**:
- `route-cache` exists to revive reusable routed payloads and maintain recent-LRU behavior
- But fresh writes were storing the full shared-state object, including:
  - `source`
  - `ts`
- Those fields are volatile per-turn metadata, not stable cache identity
- Revival paths already overwrite them on restore anyway, so persisting them in `route-cache` was just duplicate machine-state noise

**Changes applied**:
- Added a compact route-cache write shape that strips `source` and `ts` before persisting to `route-cache.json`
- Shared state written to `skill-router-state.json` is unchanged
- Revival behavior is unchanged because the restore path still stamps fresh `source`/`ts` when it materializes current shared state

**Verification**:
- RED first:
  - tightened the existing non-last route-cache reuse tests for both hook and installed route-task
  - required persisted `route-cache.entries[0]` to no longer contain `source` or `ts`
  - before the fix, the hook test failed because persisted route-cache entries still contained `source: "skill-router"`
- GREEN targeted:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "reuses a recent non-last routed snapshot from cache when the same task returns later|touches route-cache only once when reviving a non-last cached route"` → **2 passed**
  - `yarn test tests/integration/installPipeline.test.js -t "reuses a recent non-last routed snapshot on route-task helper calls to avoid recomputing context|does not rewrite route-cache on an immediate same-request route-task reuse"` → **2 passed**
- Broader route regression:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "reuses a recent non-last routed snapshot from cache when the same task returns later|touches route-cache only once when reviving a non-last cached route|stores a resolve-context recommendation when index helpers are available"` → **3 passed**
  - `yarn test tests/integration/installPipeline.test.js -t "reuses a recent non-last routed snapshot on route-task helper calls to avoid recomputing context|does not rewrite route-cache on an immediate same-request route-task reuse|does not rewrite shared routed state on an immediate same-request route-task reuse|runs the installed route-task helper to suggest a concrete Codex next step from indexed context|seeds resolve-context and verify-context helper caches from a fresh route-task computation"` → **5 passed**

**Outcome**:
- `route-cache.json` is now a cleaner reusable-route cache instead of a second copy of full per-turn shared state
- Machine-state drift risk is lower
- And the end-user experience remains unchanged:
  - teammates still only remember `ukit install`
  - source-code indexing remains central for real code tasks

## 2026-04-15 — Trim live route summaries to only the fields runtime actually uses

**Action**: Removed duplicate live-only metadata from route summaries across:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/index/taskRouting.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/route-task.mjs`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/skill-router.sh`

**Why this mattered**:
- We had already compacted persisted shared state, but the live route objects were still carrying extra fields that no runtime consumer used:
  - `taskType`
  - `skillIds` / `skillPaths`
  - `primaryTargets` / `relatedTests` / `styleFiles`
  - `verificationMode`
  - nested `nextAction`
- That metadata was redundant because the same information already existed in:
  - `activeSkills`
  - `routingContext.taskType`
  - top-level `nextAction`
  - `routeSummary.line`
  - compact verification fields (`primaryCommands`, `fallbackCommands`, `preferredOrder`, `helperHint`)
- Keeping both copies around increased machine-state churn without improving the only user-facing contract:
  - teammates still only need `ukit install`
  - source-code index still decides the real code path first

**Changes applied**:
- Compute `nextAction` once at the route level, then pass it into `buildRouteSummary(...)`
- Stop returning nested `routeSummary.nextAction`
- Stop returning unused preview/identity fields from live `routeSummary`
- Added regression assertions proving source `deriveTaskRoute(...)` no longer exposes those dead fields

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **110 passed**

**Outcome**:
- Smaller live route objects for source routing, installed route-task, and Claude hook paths
- Less object copying/serialization noise in the hot path
- No behavior change to the product contract:
  - only `ukit install` remains the teammate-facing entrypoint
  - source-code indexing remains priority #1 for code tasks

## 2026-04-15 — Make reinject/context delegation guidance structured-first, not line-first

**Action**: Tightened the post-compaction bridge so `reinject-context` reconstructs routed guidance from compact structured fields first, and only falls back to `routeSummary.line` for display/legacy compatibility.

**Files changed**:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/reinject-context.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.codex/settings.json`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/reinjectContextHook.test.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/integration/installPipeline.test.js`

**Why this mattered**:
- The previous reinject path still depended on `routeSummary.line` text for some semantics:
  - inferring `delegate=<lane>`
  - deciding whether delegation should happen only **after indexed context**
- That meant formatting changes in the human-readable summary string could subtly affect compaction guidance.
- It also kept the Codex bridge config conceptually anchored to `routeSummary.line`, even though the real runtime contract had already moved to structured fields.

**Changes applied**:
- Added structured helpers in `reinject-context.sh` to derive:
  - `policy=...`
  - `next=...`
  - `helper=...`
  - index-first delegation order
  - from compact route fields first:
    - `routeSummary.policyMode`
    - `routeSummary.nextActionType`
    - `routeSummary.nextActionCommand`
    - `routeSummary.helperHint`
    - `routeSummary.delegateHint`
- Kept `routeSummary.line` only as:
  - a human-readable routed-lane display source
  - a compatibility fallback for older shared-state payloads
- Clarified Codex settings:
  - replaced `summaryField = routeSummary.line`
  - with `displaySummaryField = routeSummary.line`
  - plus explicit `structuredLaneFields` for runtime-oriented consumers
- Added regression coverage proving reinject can rebuild routed guidance even when `routeSummary.line` is absent

**Verification**:
- RED first:
  - added a reinject regression that removed `routeSummary.line` and required the hook to still emit:
    - `policy=confirm-then-broad`
    - `next=pull-indexed-context`
    - `helper=resolve-context.mjs ...`
    - `Recent delegation hint: after indexed context ...`
  - before the fix, the hook only reconstructed `task=non-trivial`, so the test failed
  - added an install regression that required Codex settings to expose:
    - `displaySummaryField`
    - `structuredLaneFields`
  - before the fix, that test failed because only the old `summaryField` shape existed
- GREEN targeted:
  - `yarn test tests/hooks/reinjectContextHook.test.js` → **7 passed**
  - `yarn test tests/integration/installPipeline.test.js -t "task-routing helper so Codex"` → **1 passed**
- Broader affected bundle:
  - `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **111 passed**

**Outcome**:
- Post-compaction routing guidance is less fragile because semantics come from structured fields, not summary-string parsing
- `routeSummary.line` remains available for compact human display, but no longer carries as much semantic burden
- This keeps UKit aligned with the product contract:
  - teammates still only remember `ukit install`
  - source-code indexing still stays first for real code work

## 2026-04-15 — Slim test dependence on `routeSummary.line` so format churn stops blocking routing cleanup

**Action**: Reduced assertion pressure on `routeSummary.line` across source-routing, Claude hook-state, and installed shared-state tests, while keeping a smaller set of display-contract checks where the compact summary string is actually user-facing.

**Files changed**:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/index/taskRouting.test.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/skillRouterHook.test.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/integration/installPipeline.test.js`

**Why this mattered**:
- Runtime logic had already moved to structured fields:
  - `policyMode`
  - `delegateHint`
  - `nextActionType`
  - `nextActionCommand`
  - `helperHint`
- But many regressions still proved behavior indirectly through `routeSummary.line` substring matching.
- That made display-format changes look riskier than they really were, which slows future token/runtime cleanup around routed summaries.

**Changes applied**:
- Replaced logic-oriented `line` assertions with structured-field assertions in:
  - source `deriveTaskRoute(...)` tests
  - persisted Claude hook shared-state tests
  - installed `route-task` shared-state tests
- Kept `line` assertions only where they still represent a real contract:
  - compact display output
  - human-readable summary lines
  - “do not embed the full helper command” style guarantees

**Verification**:
- Targeted:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **100 passed**
- Broader affected bundle:
  - `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **111 passed**

**Outcome**:
- Future routing cleanup is less likely to get stuck on harmless summary formatting churn
- Display summaries remain covered, but behavior regressions now map more directly to the structured routing contract
- This still preserves the product priorities:
  - the team remembers only `ukit install`
  - the source-code index remains the primary engine for code-task routing

## 2026-04-15 — Remove duplicate target/test hints from helper-first reinject lanes

**Action**: Tightened `reinject-context` again so helper-first post-compaction reminders do not repeat `targets=` / `tests=` when the helper hint already contains the target and the next action is explicitly a helper-oriented lane.

**Files changed**:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/reinject-context.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/reinjectContextHook.test.js`

**Why this mattered**:
- After the structured-first reinject cleanup, helper-first reminders could still be a bit wasteful.
- Example pattern:
  - `targets=src/core/checkoutWorker.js`
  - `helper=resolve-context.mjs target=src/core/checkoutWorker.js type=non-trivial`
- That duplicates the same target in the compacted prompt budget.
- For helper-first lanes such as:
  - `next=pull-indexed-context`
  - `next=ask-user-confirmation`
- the helper hint already carries the target, so repeating separate `targets=` / `tests=` segments adds token cost without improving the next step.

**Changes applied**:
- In `reinject-context.sh`, helper-first lanes now suppress:
  - `targets=...`
  - `tests=...`
  - `styles=...`
- but only when:
  - the helper hint already includes `target=...`
  - and the next routed action is a helper-oriented step (`pull-indexed-context` or `ask-user-confirmation`)
- Non-helper or verification-first lanes still keep the richer routed summary where it remains useful.

**Verification**:
- Targeted:
  - `yarn test tests/hooks/reinjectContextHook.test.js` → **7 passed**
- Broader affected bundle:
  - `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **111 passed**

**Outcome**:
- Post-compaction helper-first reminders are shorter and less repetitive
- The AI still gets the exact next step:
  - index first when needed
  - helper target preserved
  - delegation hint preserved
- This continues to match the product priorities:
  - teammates still only remember `ukit install`
  - source-code indexing remains the core navigation engine for code tasks

## 2026-04-15 — Suppress redundant skill reminders when routed lane already exists

**Action**: Compacted `reinject-context` one step further so `Recent skill signals` only appears when it adds information beyond the routed lane.

**Files changed**:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/reinject-context.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/reinjectContextHook.test.js`

**Why this mattered**:
- After previous compaction passes, reinject output could still look like:
  - `Recent skill signals: .claude/skills/debugging-toolkit/SKILL.md`
  - `Recent routed lane: task=simple | ...`
- If there is already a concrete routed lane, repeating a single active skill path often adds little value while still consuming prompt budget.
- The only time skill reminders still materially help is when multiple active skills were involved and the routed lane alone does not reveal that multi-skill context.

**Changes applied**:
- When a routed lane exists:
  - suppress `Recent skill signals` entirely if there is only **one** active skill
  - if there are **multiple** active skills, keep the hint but compact it to:
    - the first skill path
    - plus `+N more`
- When no routed lane exists, keep the previous skill-signal behavior so compaction still preserves some routing evidence.

**Verification**:
- Targeted:
  - `yarn test tests/hooks/reinjectContextHook.test.js` → **8 passed**
- Broader affected bundle:
  - `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **112 passed**

**Outcome**:
- Post-compaction context gets slightly shorter again in the common “one clear routed lane” case
- Multi-skill context is still preserved when it may matter
- Product priorities remain unchanged:
  - teammates still remember only `ukit install`
  - source-code index still drives real code-task routing first

## 2026-04-15 — Split route display into compact `summary:` plus dedicated `next:` / `delegate:` / `helper:` lines

**Action**: Compacted the human/debug output of source CLI routing and installed `route-task` so `summary:` stops repeating everything. The display now keeps context/policy in `summary:` and prints `next:`, `delegate:`, and `helper:` as separate focused lines.

**Files changed**:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/cli/commands/indexTools.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/route-task.mjs`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/cli/indexTools.test.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/integration/installPipeline.test.js`

**Why this mattered**:
- Route display had become repetitive:
  - `summary:` often already contained `next=...`
  - then separate `delegate:` / `helper:` lines could repeat related information again
- That made output noisier to scan and encouraged tests/consumers to look inside one long summary string instead of the dedicated structured hints we already introduced.
- Since the product goal is speed + no token waste, even debug-facing output should avoid repeating the same route facts unnecessarily.

**Changes applied**:
- Added compact display formatting for CLI and installed `route-task`:
  - `summary:` now strips `next=...`, `delegate=...`, and `helper=...` segments from the printed summary line
  - `next:` prints from `nextActionCommand || nextActionType`
  - `delegate:` remains dedicated
  - `helper:` remains dedicated when relevant
- This changes only the printed display contract:
  - persisted `routeSummary.line` is unchanged
  - routing logic is unchanged
  - index-first behavior is unchanged

**Verification**:
- Targeted:
  - `yarn test tests/cli/indexTools.test.js tests/integration/installPipeline.test.js -t "task route|context-only route summaries compact"` → **2 passed**
- Broader affected bundle:
  - `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **112 passed**

**Outcome**:
- Route output is easier to read:
  - context/policy in one line
  - next action explicit
  - helper/delegation hints explicit
- Output is less redundant, which fits the “fast and not wasteful” priority
- User-facing product contract is still unchanged:
  - teammates only remember `ukit install`
  - source-code index still leads real code-task routing

## 2026-04-15 — Give `skill-router` hook logs the same compact split as CLI / route-task

**Action**: Aligned the Claude `skill-router` hook log format with the new compact route display style:
- `Route:` keeps only the compact context/policy lane
- `Next:` prints separately
- `Delegate:` prints separately
- `Helper:` prints separately when relevant

**Files changed**:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/skill-router.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/skillRouterHook.test.js`

**Why this mattered**:
- After compacting CLI and installed `route-task`, the Claude hook logs were still lagging behind:
  - `Route: ...` could still be the long all-in-one line
- That meant the same routed state was displayed differently across adapters, which adds noise and makes future cleanup harder.
- Since the routing contract is increasingly structured-first, the logs should reflect that too instead of encouraging consumers to keep parsing one long text lane.

**Changes applied**:
- Added display helpers in `skill-router.sh` mirroring the CLI / `route-task` formatting:
  - strip `next=...`, `delegate=...`, and `helper=...` from the printed `Route:` line
  - emit `Next:` from `nextActionCommand || nextActionType`
  - keep `Delegate:` and `Helper:` as focused lines
- Updated hook regressions to assert the new log shape for:
  - executing-plans delegation
  - PDF specialist routes
  - standalone specialist routes

**Verification**:
- Targeted:
  - `yarn test tests/hooks/skillRouterHook.test.js -t "executing-plans|pdf-processing-pro|standalone specialist|pdf and pptx"` → **3 passed**
- Broader affected bundle:
  - `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **112 passed**

**Outcome**:
- Claude hook logs now match the same low-noise route display philosophy as the other adapters
- The routing layer is easier to inspect without repeating helper/next data inside one bloated summary string
- Product priorities remain intact:
  - only `ukit install` for the team
  - source-code indexing remains the primary engine for code-task routing

## 2026-04-15 — Remove dead `routeSummary.taskType` fingerprint fallback

**Action**: Cleaned up one dead compatibility branch from the shipped route fingerprint builders:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/skill-router.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/route-task.mjs`

**Why this mattered**:
- Earlier cleanup rounds intentionally removed `taskType` from compact live/persisted `routeSummary`.
- But the shipped fingerprint builders still had a fallback like:
  - `routingContext.taskType || routeSummary.taskType || null`
- That branch was now dead:
  - current route summaries no longer carry `taskType`
  - so the fallback added compatibility complexity without providing real behavior
- Leaving dead branches around makes later audits harder and can mislead future maintainers into thinking `routeSummary.taskType` is still part of the supported shape.

**Changes applied**:
- Fingerprint payload builders now read task type only from:
  - `routingContext.taskType`
- No runtime behavior changed because that was already the active source of truth

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **112 passed**

**Outcome**:
- One less dead compatibility branch in the shipped routing surface
- Fingerprint logic now matches the actual compact route contract more honestly
- Still fully aligned with product priorities:
  - teammates only remember `ukit install`
  - source-code index remains the main engine for real code-task routing

## 2026-04-15 — Remove dead `routeSummary.skillPaths` fallback from reinject compaction

**Action**: Cleaned another dead compatibility branch from `reinject-context`:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/reinject-context.sh`

**Why this mattered**:
- Current shared route state no longer persists `routeSummary.skillPaths`.
- Skill reminders now come from:
  - `activeSkills`
- But `reinject-context` still carried a legacy read path that tried `routeSummary.skillPaths` first.
- That branch no longer matched the current shared-state contract and only added schema ambiguity.

**Changes applied**:
- Removed the `routeSummary.skillPaths` fallback branch
- `reinject-context` now derives skill reminders only from `activeSkills`
- Updated regression coverage to use the current shared-state shape instead of the legacy field

**Verification**:
- Targeted:
  - `yarn test tests/hooks/reinjectContextHook.test.js` → **8 passed**
- Broader affected bundle:
  - `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **112 passed**

**Outcome**:
- Compaction reminders now align more closely with the actual shared-state schema
- One less legacy field to keep in mind when evolving route memory
- Product priorities remain unchanged:
  - only `ukit install` for teammates
  - source-code indexing still drives code-task routing first

## 2026-04-15 — Respect explicit structured next-action nulls in reinject route memory

**Action**: Tightened structured-route precedence inside:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/reinject-context.sh`

and cleaned the matching dead fallback reads from shipped fingerprint builders:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/skill-router.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/route-task.mjs`

**Why this mattered**:
- `reinject-context` had already moved to structured-first routing guidance, but some helpers still used truthy checks like:
  - `routeSummary.nextActionCommand || state.nextAction.command`
  - `routeSummary.nextActionType || state.nextAction.type`
- That meant an **explicit structured `null`** could still be overridden by stale legacy `nextAction` data from older shared-state snapshots.
- In practice, a lane that should stay index-first:
  - `nextActionType: "pull-indexed-context"`
  - `nextActionCommand: null`
  could be incorrectly rendered as:
  - `next=yarn test ...`
- That breaks the product priority that source-code indexing must stay first for real code tasks.

**Changes applied**:
- Added explicit field-presence checks for compact `routeSummary` fields in `reinject-context`
- Structured `nextActionCommand: null` is now treated as authoritative instead of falling through to legacy `state.nextAction.command`
- Structured `nextActionType` is now preferred consistently when reconstructing:
  - `next=...`
  - helper-first lane ordering
  - index-first delegation hints
- Removed now-dead `route.nextAction` fallback reads from shipped route fingerprint builders, since current route summaries always persist:
  - `nextActionType`
  - `nextActionCommand`

**Regression coverage added**:
- New reinject regression proving that structured `nextActionCommand: null` wins over a stale legacy `nextAction.command`

**Verification**:
- Red:
  - `yarn test tests/hooks/reinjectContextHook.test.js` → **failed as expected** on the new stale-legacy override regression
- Green:
  - `yarn test tests/hooks/reinjectContextHook.test.js` → **9 passed**
- Broader affected bundle:
  - `yarn test tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **113 passed**

**Outcome**:
- Post-compaction guidance is now more honest about the current routed lane
- Older/stale `nextAction` payloads can no longer silently hide index-first helper steps
- Route fingerprints are slightly simpler and better aligned with the real compact shared-state contract
- Product priorities remain intact:
  - teammates still only need `ukit install`
  - source-code indexing stays the main engine for finding the right files fast

## 2026-04-15 — Stop verification-guard from echoing stale legacy helper targets

**Action**: Cleaned one more structured-vs-legacy precedence bug in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/verification-guard.sh`

and added a regression in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/autoPermissionHooks.test.js`

**Why this mattered**:
- `verification-guard` already prefers compact route memory when it exists, but its helper text fallback still did this:
  - `routeSummary.helperHint`
  - `helpers.verificationHelperHint`
  - `nextAction.helperCommand`
  - `verificationRecommendation.helperCommand`
- That meant a stale legacy `nextAction.helperCommand` could still override the *current* verification helper derived from the latest recommendation.
- In mixed old/new shared-state snapshots, the guard could block broad verification with the **wrong helper target** in the message, which is noisy and can push the model toward the wrong file.
- That is especially bad for UKit because the verification helper is supposed to reflect the latest **index-derived** source context, not an old carried-over action blob.

**Changes applied**:
- Added a red/green regression proving that a stale legacy helper path (`src/legacy/...`) should not appear when a current recommendation helper exists
- Removed the legacy `nextActionHelper(...)` fallback from `verification-guard`
- Removed the dead `helpers.verificationHelperCommand` fallback branch as well
- `verification-guard` now resolves helper text in this order:
  - `routeSummary.helperHint`
  - `helpers.verificationHelperHint`
  - compacted `verificationRecommendation.helperCommand`

**Verification**:
- Red:
  - `yarn test tests/hooks/autoPermissionHooks.test.js -t "prefers the current recommendation helper over stale legacy nextAction helper text"` → **failed as expected**
- Green:
  - `yarn test tests/hooks/autoPermissionHooks.test.js -t "prefers the current recommendation helper over stale legacy nextAction helper text"` → **passed**
- Broader affected bundle:
  - `yarn test tests/hooks/autoPermissionHooks.test.js tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **127 passed**

**Outcome**:
- Guard error messages now stay aligned with the latest routed verification helper
- Less legacy leakage from old `nextAction` payloads
- Slightly less fallback code in a hot runtime hook
- Product priorities stay intact:
  - teammates still only need `ukit install`
  - source-code indexing still drives the correct file/test lane first

## 2026-04-15 — Stop reinject-context from reviving stale structured fields out of `routeSummary.line`

**Action**: Tightened structured-field precedence in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/reinject-context.sh`

and added a regression in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/reinjectContextHook.test.js`

**Why this mattered**:
- `reinject-context` had already become structured-first, but some display assembly still did:
  - `policyMode ? ... : extractSegment(routeSummary.line, 'policy')`
  - `deriveNextActionSegment(...) || extractSegment(routeSummary.line, 'next')`
  - `helperHint ? ... : extractSegment(routeSummary.line, 'helper')`
  - and delegation fallback from `routeSummary.line` even when `delegateHint` was explicitly present as `null`
- That meant a mixed old/new route snapshot could still resurrect stale compact-summary text even after the current structured fields had explicitly cleared it.
- In practice the post-compaction reminder could show old values like:
  - `policy=auto-run-targeted`
  - `next=yarn test ...`
  - `helper=verify-context.mjs ...`
  - `Recent delegation hint: ...`
  even though the current compact route memory had intentionally cleared those fields.
- That is wasteful for tokens and can subtly pull Claude/Codex away from the latest index-first lane.

**Changes applied**:
- `derivePolicyMode(...)` now treats `routeSummary.policyMode` as authoritative when the field exists, even if its value is `null`
- `buildStructuredRouteLine(...)` now falls back to `routeSummary.line` only for segments whose structured field is truly absent:
  - suppress line fallback for `policy` when `policyMode` exists
  - suppress line fallback for `next` when `nextActionType` / `nextActionCommand` exist
  - suppress line fallback for `helper` when `helperHint` exists
- `extractDelegateHint(...)` now suppresses line parsing when `delegateHint` exists explicitly, even if it is `null`
- Kept `routeSummary.line` fallback for target/test/style display hints, because those remain compact-display-only data today

**Verification**:
- Red:
  - `yarn test tests/hooks/reinjectContextHook.test.js -t "does not resurrect stale routeSummary line policy/next/helper/delegate when structured fields explicitly clear them"` → **failed as expected**
- Green:
  - `yarn test tests/hooks/reinjectContextHook.test.js -t "does not resurrect stale routeSummary line policy/next/helper/delegate when structured fields explicitly clear them"` → **passed**
- Broader affected bundle:
  - `yarn test tests/hooks/autoPermissionHooks.test.js tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **128 passed**

**Outcome**:
- Post-compaction routed guidance is now more faithful to the latest compact route state
- Stale `routeSummary.line` text can no longer silently revive cleared policy/next/helper/delegation guidance
- Token usage stays tighter because reminders only carry active structured routing info
- Product priorities remain intact:
  - teammates still only need `ukit install`
  - source-code indexing stays first for finding the right file/test lane

## 2026-04-15 — Stop route display summaries from reviving stale `policy=` text

**Action**: Tightened the human-facing route display layer in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/cli/commands/indexTools.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/skill-router.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/route-task.mjs`

and added regressions in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/cli/indexTools.test.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/skillRouterHook.test.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/integration/installPipeline.test.js`

**Why this mattered**:
- Even after the earlier structured-first cleanup, the display helpers that print:
  - `summary: ...`
  - `[ukit-skill-router] Route: ...`
  still mostly trusted `routeSummary.line`.
- That meant stale line text like:
  - `policy=auto-run-targeted`
  could still show up in human-facing summaries/logs even when the current structured route state had explicitly cleared `policyMode`.
- The routing engine itself was already using compact structured fields, so this was “only display,” but display still matters:
  - it costs tokens in Claude/Codex hook output
  - it can mislead maintainers during debugging
  - it weakens the guarantee that the compact structured route state is the single source of truth

**Changes applied**:
- Route display summaries are now structured-first for:
  - `task`
  - `policy`
- Specifically:
  - prefer `routingContext.taskType` over stale `line` task text
  - prefer `routeSummary.policyMode`
  - if `policyMode` exists explicitly as `null`, do **not** fall back to `line` for `policy=...`
- Kept `routeSummary.line` fallback only for display-only compact segments that do not currently have their own persisted fields:
  - `targets`
  - `tests`
  - `styles`
- Also tightened `formatDisplayNextAction(...)` to use nullish checks instead of truthy checks for consistency

**Verification**:
- Targeted display suites:
  - `yarn test tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` → **93 passed**
- Broader affected bundle:
  - `yarn test tests/hooks/autoPermissionHooks.test.js tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **131 passed**

**Outcome**:
- Display/debug output now matches the structured route contract more honestly
- Stale `routeSummary.line` policy text no longer leaks back into summaries/logs
- Claude/Codex see slightly less noisy route output after `ukit install`
- Product priorities remain intact:
  - teammates still only need `ukit install`
  - source-code indexing still drives the actual file/test lane first

## 2026-04-15 — Remove dead live `nextAction.helperCommand` duplication

**Action**: Trimmed one more duplicate field from the live route payload in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/index/taskRouting.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/skill-router.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/route-task.mjs`

and updated regression coverage in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/index/taskRouting.test.js`

**Why this mattered**:
- The live `nextAction` object still carried `helperCommand` for:
  - `ask-user-confirmation`
  - `run-primary-verification`
  - `run-fallback-verification`
  - `pull-indexed-context`
- But that helper path was no longer the canonical runtime source:
  - compact shared state already uses `routeSummary.helperHint`
  - detailed verification guidance already lives in `verificationRecommendation.helperCommand`
- No current runtime consumer was reading `nextAction.helperCommand` anymore.
- So the field had become pure duplication inside the hottest route payload, which means extra bytes, extra schema surface, and one more stale path that future cleanup has to reason about.

**Changes applied**:
- Removed `helperCommand` from the live `nextAction` object in source routing
- Removed the same duplicate field from the shipped Claude `skill-router` and installed `route-task` mirrors
- Updated task-routing regressions to assert that `nextAction` no longer exposes `helperCommand`
- Kept all real helper behavior intact through:
  - `routeSummary.helperHint`
  - `verificationRecommendation.helperCommand`

**Verification**:
- Red:
  - `yarn test tests/index/taskRouting.test.js` → **failed as expected** after updating the regression to require no `nextAction.helperCommand`
- Green:
  - `yarn test tests/index/taskRouting.test.js` → **14 passed**
- Broader affected bundle:
  - `yarn test tests/hooks/autoPermissionHooks.test.js tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **131 passed**

**Outcome**:
- Live route objects are slightly smaller and less ambiguous
- Helper guidance now has a clearer single-source-of-truth split:
  - compact helper hint in `routeSummary`
  - full helper command in `verificationRecommendation`
- UKit keeps the same behavior for users while shaving another duplicate field off the internal routing surface
- Product priorities remain intact:
  - teammates still only need `ukit install`
  - source-code indexing still drives the right file/test lane first

## 2026-04-15 — Stop newly generated `routeSummary.line` from duplicating next/helper/delegate lanes

**Action**: Slimmed the generated route summary line in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/index/taskRouting.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/skill-router.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/route-task.mjs`

and updated regressions in:
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/index/taskRouting.test.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/tests/hooks/skillRouterHook.test.js`

**Why this mattered**:
- Earlier rounds had already:
  - split display output into separate `next:`, `delegate:`, and `helper:` lines
  - made consumers prefer structured fields like `nextActionType`, `nextActionCommand`, `helperHint`, and `delegateHint`
- But newly generated `routeSummary.line` still kept duplicating those same segments:
  - `next=...`
  - `helper=...`
  - `delegate=...`
- That duplication no longer carried unique semantics for current-state consumers.
- It only added more machine text to persist, copy, and inspect, which is the opposite of the “fast, not wasteful” goal.

**Changes applied**:
- `routeSummary.line` generated by current routing now carries only the compact display context lane:
  - `task`
  - `targets`
  - `tests`
  - `styles`
  - `policy`
- Removed `next`, `helper`, and `delegate` segments from newly generated summary lines
- Kept the structured fields untouched:
  - `routeSummary.nextActionType`
  - `routeSummary.nextActionCommand`
  - `routeSummary.helperHint`
  - `routeSummary.delegateHint`
- Older shared-state snapshots with legacy `line` content still work because reinject/display fallback logic already handles legacy text when needed

**Verification**:
- Red:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js` → **failed as expected** after updating regressions to require no `next=` / `helper=` in new route summary lines
- Green:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js` → **34 passed**
- Broader affected bundle:
  - `yarn test tests/hooks/autoPermissionHooks.test.js tests/index/taskRouting.test.js tests/cli/indexTools.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` → **131 passed**

**Outcome**:
- New route summaries are smaller and more honest about their role as display-only compact context
- `next/helper/delegate` now live only in the structured route fields and dedicated output lines where they belong
- UKit keeps index-first guidance intact while trimming another layer of duplicate route text
- Product priorities remain intact:
  - teammates still only need `ukit install`
  - source-code indexing stays the primary way AI finds the right files fast

## 2026-04-15 — Add hidden Docker packaging lane + close remaining installed index-mirror drift

Using skill-creator for the Docker lane because this change adds a new hidden project-local skill and updates routing around it.

**Action**: Added a dedicated hidden Docker/containerization skill and closed the last confirmed installed `index-core.mjs` drift:
- added `templates/.claude/skills/docker-packaging/SKILL.md`
- installed it by default through `manifests/platform.full.yaml`
- auto-routed it from prompt/command/file signals in:
  - `src/index/routeCatalog.js`
  - `templates/.claude/ukit/index/route-catalog.mjs`
- documented the new hidden lane in:
  - `templates/CLAUDE.md`
  - `templates/AGENTS.md`
- fixed the shipped mirror archetype reuse guard in:
  - `templates/.claude/ukit/index/lib/index-core.mjs`

**Why this mattered**:
- You explicitly said Docker / Docker Compose packaging is a common ask and should be optimized without teaching the team extra commands or skill names.
- The highest-priority UX still stands:
  - teammates only remember `ukit install`
  - AI should auto-detect the right skill/lane
  - source-code indexing must stay priority #1 for locating entrypoints/config fast
- There was also still one real source-vs-installed drift left in the shipped `index-core.mjs` mirror:
  - source had the reverse path-membership check that prevents stale `archetypes.json` reuse after same-count file moves
  - installed mirror still missed that check
  - that meant a target project could keep stale archetype entries until cache cleanup even though source tests were green

**Changes applied**:
- Added a concise hidden `docker-packaging` skill focused on:
  - Dockerfile
  - `.dockerignore`
  - Compose
  - multi-stage builds
  - healthchecks
  - env/dependency wiring
  - packaging repos to run in Docker
- Kept the Docker lane **indexed**, not standalone:
  - Claude/Codex should still use the source-code index first to discover actual app entrypoints, ports, env files, and dependency services before drafting Docker assets
- Routed Docker/containerization prompts/files automatically, so end users still do not need to know the skill exists
- Fixed the installed `index-core.mjs` reuse guard by restoring:
  - `currentCodePaths`
  - reverse membership validation on cached archetype entries

**Regression coverage added**:
- `tests/index/taskRouting.test.js`
  - verifies Docker packaging auto-routes internally without the user naming a skill
- `tests/hooks/skillRouterHook.test.js`
  - verifies hook-time Docker auto-routing from prompt + file signals
- `tests/integration/installPipeline.test.js`
  - verifies the Docker skill is installed in the core profile
  - verifies installed `route-task` auto-routes Docker packaging work
  - verifies installed `build-index.mjs` refreshes archetypes after a same-count file move

**Verification**:
- Targeted routing/install suite:
  - `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/index/routeCatalog.test.js tests/integration/installPipeline.test.js`
  - **108 passed**
- Full suite:
  - `yarn test`
  - **27 test files, 417 tests passed**
- Fresh install smoke:
  - temp project with React sample
  - `ukit install --tools=claude,codex`
  - `node .claude/ukit/index/build-index.mjs`
  - `node .codex/ukit/index/route-task.mjs "Package this React app into Docker with a Dockerfile and docker compose setup" --target src/components/App.jsx --adapter codex`
  - result routed to: `docker-packaging, frontend`

**Why this fits the product principles**:
- Human workflow remains one command: `ukit install`
- Docker help gets better without adding end-user cognitive load
- Index-first behavior remains intact for real code/containerization work
- The installed runtime is now closer to source truth, reducing release risk

## 2026-04-15 Pre-release Full Review Round

### Mirror sync completion (CRITICAL)
- **extractScriptContent**: Vue SFC multi-block parsing — `match()` → `matchAll()` to capture all `<script>` blocks (e.g., `<script setup>` + `<script>` in same file)
- **collectFiles**: Added symlink directory follow (`isSymbolicLink()` + `fs.stat()`) and FS race protection (try-catch + filter(Boolean) on fileStats)
- **Batch parse**: Added try-catch in `Promise.all` map to prevent individual file read failures from crashing entire batch

### Finding fixes
1. **Relations/analogs import resolution** — Already fixed: `buildResolvedImportMap` passes through `resolveImportSpecifier` which normalizes relative paths to indexed file paths
2. **Archetype cache stale after rename/move** — Added reverse path-exists check: `(previousArchetypesArtifact.items ?? []).every((item) => currentCodePaths.has(item.filePath))` prevents stale entries from surviving rename+rename scenarios
3. **Test file rule order** — Already fixed: `classifyArchetypes` checks `isLikelyTestFile()` first before iterating ARCHETYPE_RULES
4. **resolveContext budget** — Changed `queryCodeIndex({ ..., limit: 5 })` to `limit: budget.maxFiles` so query respects task budget (e.g., trivial tasks: max 2 primary targets)

### Additional improvements
- Added `.test.tsx`, `.test.jsx`, `.spec.tsx`, `.spec.jsx` patterns to `isLikelyTestFile` (buildIndex.js + mirror) and `isLikelyTestFilePath` (queryIndex.js + mirror)
- Added Docker signals to routeCatalog `backend-api` route (docker, docker-compose, containerize, Dockerfile, docker-image, multi-stage-build, docker-network) — both source and mirror synced
- Removed dead `SIMPLE_SIGNALS` from resolveContext.js
- Removed dead `pathExists` import from runInstallPipeline.js
- Removed unused `shellEscapeArg` from verificationPlan.js

### Test results
- `yarn test`: 27 test files, 413 tests passed, 0 failures

## 2026-04-15 — Production hardening pass: nested DuraOne detection, safer prune/reinstall cleanup, read-only hook routing, docs cleanup

Using `systematic-debugging` first (add regression tests before code fixes) and `verification-before-completion` before claiming stability.

**Why this round mattered**
- We still had a few pre-release gaps that could hurt the "best possible production-ready UKit" goal:
  - nested monorepo DuraOne layouts could miss hidden DuraOne activation
  - deselected adapters only removed symlinks, not regular managed files like `.codex/settings.json`
  - reinstall could keep stale hidden pack files alive after repo signals disappeared
  - Claude read-only tool evidence (`Read/Grep/Glob`) did not retrigger the skill router
  - repo/docs guidance still had stale workflow drift instead of centering the one-command UX
- These all cut directly against the product rules you kept repeating:
  - teammates should only remember `ukit install`
  - source-code indexing must stay priority #1
  - hidden skills should auto-load when helpful
  - speed/token usage should stay tight, not wasteful

**Regression tests added first (red step)**
- `tests/stack/detectStack.test.js`
  - added monorepo-nested `apps/web/FE_DuraOne` detection regression
- `tests/cli/install-prune.test.js`
  - added safe removal regression for deselected managed regular files
- `tests/integration/installPipeline.test.js`
  - added Claude `Read|Grep|Glob` hook wiring regression
  - added reinstall regression for stale DuraOne skill/reference pruning

**Initial failing evidence**
- `yarn test tests/stack/detectStack.test.js tests/cli/install-prune.test.js tests/integration/installPipeline.test.js -t "three levels deep|managed regular files|read-only tool evidence|prunes stale DuraOne"`
- Failures confirmed:
  - nested DuraOne markers were missed
  - regular adapter files were not pruned
  - read-only Claude tools were not hooked into routing
  - stale DuraOne runtime files survived reinstall

**Code changes applied**
- `src/stack/detectStack.js`
  - replaced shallow DuraOne detection with bounded recursive scan (depth 3)
  - still skips noisy roots like `.git`, `.cache`, `node_modules`, etc.
- `src/core/fileOps.js`
  - added `removeFileOrLinkOnly(...)` to safely delete regular files or symlinks without touching real directories
- `src/cli/commands/install.js`
  - switched deselected adapter cleanup to use safe file-or-link removal for managed regular files too
- `src/core/metadata.js`
  - taught install metadata retention to keep only paths still in the active install plan
- `src/core/runInstallPipeline.js`
  - added stale managed-path pruning for obsolete `.claude/skills/**` outputs during reinstall
  - added empty-parent cleanup after stale hidden skill removal
- `templates/.claude/settings.json`
  - added `Read|Grep|Glob` PreToolUse skill-router hook so tool/file evidence can upgrade hidden-skill routing earlier
- docs cleaned up:
  - `docs/INSTALL.md`
  - `docs/UKIT_USAGE_GUIDE.md`
  - `templates/docs/UKIT_USAGE_GUIDE.md`

**Behavioral outcome**
- DuraOne hidden skill now still appears when the project is shaped like a deeper monorepo, not just root or 1-level nested layouts
- deselected adapter regular files (for example `.codex/settings.json`) can be removed safely without deleting real directories
- reinstall no longer leaves ghost DuraOne hidden skills/references behind after signals disappear
- Claude hook routing now reacts to `Read/Grep/Glob` evidence too, which better matches the product goal of auto-detecting the right hidden skill from prompt + tools
- docs are back to the intended story:
  - one remembered command: `ukit install`
  - index-first code discovery
  - hidden skill activation for Docker/DuraOne/etc.
  - no stale slash-command/MCP-era day-to-day guidance

**Verification**
- Targeted regressions:
  - `yarn test tests/stack/detectStack.test.js tests/cli/install-prune.test.js tests/integration/installPipeline.test.js -t "three levels deep|managed regular files|read-only tool evidence|prunes stale DuraOne"`
  - result: **4 passed**
- Broader affected suite:
  - `yarn test tests/hooks/skillRouterHook.test.js tests/stack/detectStack.test.js tests/cli/install-prune.test.js tests/integration/installPipeline.test.js`
  - result: **126 passed**
- Full suite:
  - `yarn test`
  - result: **27 test files, 429 tests passed**

**Product-principle check**
- still centered on `ukit install`
- source-code index still remains the primary file/test localization engine
- hidden skills remain hidden but auto-loadable (including DuraOne/Docker lanes)
- no blanket token-saving gimmicks: the focus stays on not wasting tokens, not on artificially avoiding useful work

## 2026-04-16 — Release-artifact hardening: fix npm pack omissions that could break production installs

Using `verification-before-completion` mindset here because this was specifically about whether the shipped artifact is truly production-safe, not just whether repo-local tests are green.

**What triggered this pass**
- I moved from code-only verification to actual release-artifact smoke testing:
  - `npm pack --dry-run`
  - extract packed tarball
  - run `ukit install` from the extracted package against a temp project
- That surfaced a **real production blocker**:
  - packed tarballs were missing release-critical template sources such as:
    - `templates/CLAUDE.md`
    - `templates/AGENTS.md`
    - hidden adapter-local files like local settings / Antigravity presets
  - result: repo tests could still pass, but the published package could fail at runtime during `ukit install`

**Root cause**
- npm publish filtering was still interacting badly with hidden or ignored-looking template filenames/paths
- some template files were safe inside the repo but were not reliably present in the packed artifact
- this is exactly the kind of issue that only shows up when validating the publish artifact itself

**Fix applied**
- simplified and documented `.npmignore` to avoid over-filtering the release payload
- made `package.json` publish intent more explicit for release-critical root template files
- moved hidden adapter-local template sources to safer non-hidden source paths:
  - `templates/adapter-presets/claude/settings.local.json`
  - `templates/adapter-presets/antigravity/README.md`
  - `templates/adapter-presets/antigravity/rules.md`
  - `templates/adapter-presets/codex/settings.local.json`
- updated `manifests/platform.full.yaml` so install targets stay the same, but source templates come from publish-safe paths
- added `tests/integration/packageArtifact.test.js` with two release checks:
  1. `npm pack --dry-run` must include every file under the declared publish directories
  2. extracted packed artifact must be able to:
     - run `ukit install`
     - generate the shipped index helper files
     - build the index
     - route a Docker packaging task successfully

**Why this matters for the product goals**
- teammates still only need `ukit install`
- source-code index still remains the first-class navigation engine
- hidden skills still stay hidden, but the published package now actually contains the files needed to install them reliably
- this closes a gap between “repo looks healthy” and “real release is healthy”

**Verification**
- red phase:
  - `yarn test tests/integration/packageArtifact.test.js`
  - failed exactly as expected while artifact still missed release-critical template files
- green targeted:
  - `yarn test tests/integration/packageArtifact.test.js`
  - result: **2 passed**
- broader affected bundle:
  - `yarn test tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js tests/cli/installCommand.test.js tests/manifest/adapterSync.test.js`
  - result: **82 passed**
- full suite:
  - `yarn test`
  - result: **28 test files, 431 tests passed**

**State after this pass**
- UKit is now materially closer to a true production release candidate, not just a repo-green candidate
- packaging/install/runtime parity is stronger because release artifacts are now under automated test too

## 2026-04-16 — Expand packed-artifact smoke matrix and clean publish dry-run warning

After fixing the first release-only packaging blocker, I kept pushing on true production readiness instead of stopping at one green artifact smoke.

**Extra hardening done**
- expanded `tests/integration/packageArtifact.test.js` from one packed-install scenario into a broader matrix:
  - packed artifact includes all publish files
  - packed artifact can install a codex-only project and route Docker work
  - packed artifact supports the **default install path** with Antigravity + Codex intact
  - packed artifact supports **nested DuraOne monorepo activation** and routes the hidden DuraOne lane
- investigated the remaining `npm publish --dry-run` warning
- fixed `package.json` bin normalization issue by changing:
  - `"./bin/ukit"` → `"bin/ukit"`
- added maintainer-facing release checklist:
  - `docs/RELEASE_CHECKLIST.md`

**Why this mattered**
- A single artifact smoke path is good, but not enough for a production CLI that installs multiple adapters and hidden domain lanes.
- The default install path and DuraOne nested path are both high-value release surfaces.
- Cleaning the publish warning matters for confidence: dry-run should be boring and clean before the real publish button gets pressed.

**Verification**
- `yarn test tests/integration/packageArtifact.test.js`
  - result: **4 passed**
- `npm_config_cache=/tmp/ukit-npm-cache npm publish --dry-run`
  - result: **passed**
  - note: still warns about not being logged in, which is expected for dry-run without publish auth, but no packaging/runtime blocker remained

**Outcome**
- Release confidence is stronger now because the packed artifact is validated against the actual important install/routing paths, not just a single happy-path temp project.
- Maintainer docs now include a concrete production publish checklist, while the team-facing product rule still stays exactly the same: remember only `ukit install`.

**Final verification refresh**
- `yarn test`
  - result: **28 test files, 433 tests passed**
- `npm_config_cache=/tmp/ukit-npm-cache npm publish --dry-run`
  - result: **passed**

At this point the engineering state is no longer just "pre-release feels good" — it is a strongly verified production release candidate with artifact smoke coverage on the important install paths.

## 2026-04-16 — Final 1.0.0 release surface cleanup

This pass was about closing the last “looks good internally but still rough publicly” gaps before calling UKit **1.0.0**.

**What I changed**
- bumped `package.json` from `0.3.1` → `1.0.0`
- added public package/release metadata for npm + GitHub consumers:
  - `repository`
  - `homepage`
  - `bugs`
  - `publishConfig.access=public` (important for a first public scoped publish)
- added root release files:
  - `LICENSE`
  - `CHANGELOG.md`
- removed the stale legacy implementation doc `docs/IMPLEMENTATION_COMPLETE.md` from the main docs surface and replaced it with a current release overview doc
- fixed release-facing docs drift:
  - `README.md` now points to the real UKit state path: `.claude/ukit/.ukit/`
  - `QUICK_START.md` now uses the real repo URL instead of `your-org/ukit`
  - repo + template `PROJECT.md` baselines now say the workflow is natural-language / multi-adapter, and explicitly reinforce **index-first** localization instead of older Claude-first/docs-first language
  - repo + template install docs now clarify the same product rule again: inside projects, people still only need to remember `ukit install`
- tightened release smoke expectations so the packed artifact must also include:
  - `CHANGELOG.md`
  - `LICENSE`

**Why this mattered**
- The runtime/install surface was already very close to production-ready.
- The remaining risk had shifted to the **public release surface**:
  - wrong version number
  - missing release metadata
  - stale legacy “production ready” story
  - a few inaccurate/public-facing docs details
- Those are exactly the kinds of issues that do not always break tests, but do make a 1.0.0 release look unfinished or confusing.

**Product-principle check**
- still one remembered human command: `ukit install`
- still index-first for code/file/test localization
- still hidden-skill / hidden-lane oriented
- still no legacy delegation-centered product story
- still optimizing for fast resolution without wasting tokens

**Verification**
- targeted artifact smoke:
  - `yarn test tests/integration/packageArtifact.test.js`
- full suite:
  - `yarn test`
- publish dry-run:
  - `npm_config_cache=/tmp/ukit-npm-cache npm publish --dry-run`

If these stay green after the final metadata/docs cleanup, this is the first release state that actually looks and behaves like a true **UKit 1.0.0 production release**, not just an internal RC.

## 2026-04-16 — Add a single maintainer release verify command

After the 1.0.0 surface cleanup, one last polish gap remained:
- the release bar was clear
- the checklist was good
- but maintainers still had to manually remember/run 3 separate commands

That is acceptable, but a small helper is safer and makes repeat releases less error-prone.

**Action**
- added `yarn test:artifact`
- added `yarn release:verify`
- added `scripts/release/verify-release.mjs`
- updated `docs/RELEASE_CHECKLIST.md` to mention the one-command maintainer helper

**What `yarn release:verify` does**
1. runs packed-artifact smoke:
   - `yarn test:artifact`
2. runs the full suite:
   - `yarn test:release-core`
3. runs publish dry-run with a safe temp npm cache:
   - `npm publish --dry-run`

**Why this matters**
- no change to the product UX:
  - teammates still only remember `ukit install`
- lower maintainer error rate:
  - fewer chances to forget one release gate
- better release repeatability for future `1.0.x` / `1.x` publishes

**Verification**
- `yarn release:verify`

**Outcome**
- UKit now has a cleaner maintainer release path while preserving the same user-facing simplicity.

## 2026-04-16 — Remove duplicate artifact work from `release:verify`

After running the first `yarn release:verify`, one inefficiency was obvious:
- step 1 already ran `tests/integration/packageArtifact.test.js`
- step 2 then ran `yarn test`, which ran the same expensive packed-artifact suite again

That was correct but wasteful, and your high-priority rule is not “use fewer tokens/tools blindly” — it is **do not waste**.

**Action**
- added `yarn test:release-core`
  - `vitest run --exclude tests/integration/packageArtifact.test.js`
- changed `yarn release:verify` to run:
  1. `yarn test:artifact`
  2. `yarn test:release-core`
  3. `npm publish --dry-run`

**Why this matters**
- keeps the same release bar
- avoids rerunning the same slow artifact smoke twice
- makes future production-release verification faster and cheaper
- does not change the teammate-facing product rule at all:
  - teammates still only remember `ukit install`

**Verification**
- `yarn test:release-core`
- `yarn release:verify`

**Outcome**
- The maintainer release lane is now leaner and more consistent with UKit’s “fast, smart, no waste” principle.

## 2026-04-16 — Pin `release:verify` dry-run to the real npm registry

One more release-surface polish showed up after the speed optimization:
- direct `npm publish --dry-run` from the shell reported the expected npm registry
- but `yarn release:verify` could inherit Yarn-flavored env and show `registry.yarnpkg.com` in the dry-run output

The package checks still worked, but the output was noisier and less truthful than it should be for a public npm release helper.

**Action**
- pinned the dry-run env inside `scripts/release/verify-release.mjs`:
  - `npm_config_registry=https://registry.npmjs.org/`

**Why this matters**
- release output now matches the actual intended publish target
- less maintainer confusion at the last gate before a real publish
- no change to the end-user flow:
  - teammates still only remember `ukit install`

**Verification**
- `yarn release:verify`

**Outcome**
- The release helper is now both faster **and** more truthful about the real publish destination.

## 2026-04-16 — Hardening pass: publish modes, full skill bundles, and stale-route cleanup

Another production-focused review pass found several real issues that would hurt the “just run `ukit install` and prompt naturally” promise:
- some published files were landing in the npm tarball with restrictive `0600`/`0664`-style modes
- several hidden skills were installed with only `SKILL.md`, while their referenced companion files/scripts/assets were missing
- the Claude skill-router could leave stale route state behind when a later prompt matched no installed skill
- explicit “run the full suite” detection in verification guard was English-only

These are exactly the kind of problems that make a system feel flaky even if the main happy-path demos still work.

**Action**
- normalized shipped repo/template file modes:
  - regular published files → readable
  - actual executable entrypoints/hooks → executable
- extended install planning so selected manifest items can expand directory-based bundles safely
  - text assets still render template variables
  - binary assets (notably canvas fonts) copy as raw bytes instead of corrupting through UTF-8 rendering
- switched the relevant manifest entries from `SKILL.md`-only installs to full skill-directory installs for bundled skills such as:
  - `frontend-vue`
  - `canvas-design`
  - `pdf`
  - `pdf-processing-pro`
  - `pptx`
  - `research`
  - plus other bundled reference/example skills
- fixed adapter-deselection cleanup bookkeeping so skipped removals can remain tracked instead of silently falling out of install metadata
- updated the Claude `skill-router` hook so a no-match prompt writes a fresh neutral state instead of leaving stale routing/verification policy behind
- expanded broad-verification intent detection with Vietnamese phrases like:
  - `chạy full test suite`
  - `chạy hết test`
- synced the installed index mirror with the latest alias-safe graph reuse logic and task-budget query limit
- tightened release smoke to assert:
  - readable packed regular files
  - executable packed entrypoints
  - default packed installs include hidden-skill companion files

**Why this matters**
- keeps the highest-priority UX unchanged:
  - teammates still only remember **`ukit install`**
- keeps source-code indexing first-class
- makes hidden skills actually usable at runtime, not just discoverable by name
- avoids stale policy bleed that can slow people down with the wrong verification guardrails
- makes the published npm artifact more trustworthy on real machines

**Verification**
- `yarn test tests/cli/installCommand.test.js tests/cli/install-prune.test.js tests/hooks/skillRouterHook.test.js tests/hooks/autoPermissionHooks.test.js tests/index/routeCatalog.test.js`
- `yarn test tests/integration/installPipeline.test.js -t "companion bundles|extensionless jsx/tsx import resolution"`
- `yarn test tests/integration/packageArtifact.test.js -t "readable regular files|default packed install path"`

**Outcome**
- UKit is materially closer to a real 1.0.0 production release:
  - better published installability
  - better hidden-skill completeness
  - less stale routing behavior
  - same one-command team workflow

## 2026-04-16 — Fix JSX/TSX extensionless import resolution in the index graph

While doing another production-hardening sweep, I found one more index-first correctness gap that matters a lot for real teams:
- React-style internal imports like `../components/NavShell` only resolved when the target file was `.js`, `.ts`, or `.vue`
- `.jsx`, `.tsx`, and directory `index.jsx` / `index.tsx` targets were not normalized into indexed file paths
- that meant `relations.json` / `analogs.json` could silently miss real internal dependencies in JSX/TSX projects

That directly weakens UKit’s most important product promise:
- source-code indexing must help Claude/Codex find the right files fast
- teammates still only rerun `ukit install`; they should not need to debug index quirks manually

**Action**
- expanded import resolution suffix coverage in the main index runtime:
  - `.jsx`
  - `.tsx`
  - `/index.jsx`
  - `/index.tsx`
  - `/index.mjs`
  - `/index.cjs`
- bumped `INDEX_SCHEMA_VERSION` so existing cached graph artifacts are rebuilt on the next install/refresh instead of reusing stale pre-fix relations
- synced the shipped installed mirror in:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
- added coverage for both:
  - repo runtime indexing
  - installed mirror indexing after `ukit install`

**Why this matters**
- fixes real dependency graph loss in React/TSX codebases
- restores relation/analog quality for one of the most common frontend stacks
- keeps the human workflow unchanged:
  - teammates still remember only **`ukit install`**
- keeps the product aligned with the core principle:
  - index source code first, localize fast, do not waste reads/tokens later

**Verification**
- `yarn test tests/index/indexing.test.js -t \"extensionless jsx/tsx\"`
- `yarn test tests/integration/installPipeline.test.js -t \"extensionless jsx/tsx import resolution\"`

**Outcome**
- UKit now rebuilds a more correct source-code graph for JSX/TSX projects on the next refresh, without adding any new end-user commands.

## 2026-04-16 — Index symlinked source files + stop premature install success claims

Another production-hardening pass found two more issues that hit the product contract directly:

1. **Supported symlinked source files were invisible to the index**
   - directory symlink traversal had already been hardened
   - but a file like `src/fileOps.js -> ../shared/fileOps.js` was skipped entirely
   - if the real file lived outside the project root, the alias path never appeared in `files.json`
   - that weakens the most important UKit promise:
     - **index source code first**
     - localize the right file quickly
     - do not force Claude/Codex to guess or widen reads

2. **`ukit install` printed success too early**
   - install logs said `Install completed.` before `buildCodeIndex()` had finished
   - if index build then failed, the command had already told the maintainer the install was done
   - that is misleading because the source-code index is not optional in UKit’s normal workflow

**Action**
- taught source discovery to include supported symlinked files in:
  - `src/index/buildIndex.js`
  - `templates/.claude/ukit/index/lib/index-core.mjs`
- added regressions for:
  - repo-runtime symlinked-file indexing/search
  - installed-mirror symlinked-file indexing/search after `ukit install`
- moved the success claim in `src/cli/commands/install.js` so it only prints after:
  - install file sync
  - required source index build
  - hook setup attempt
- added a failure-path message telling maintainers to fix repo state and rerun **`ukit install`**

**Why this matters**
- preserves the user/team contract:
  - remember only **`ukit install`**
- keeps source-code indexing truly first-class instead of “best effort”
- prevents a false green signal when the repo is not yet AI-ready
- makes alias-heavy repos and symlink-based layouts more trustworthy in production

**Verification**
- `yarn vitest run tests/index/indexing.test.js tests/integration/installPipeline.test.js tests/cli/installCommand.test.js`
- `yarn test:release-core`

**Outcome**
- symlinked source-file aliases are now searchable in both source + installed runtimes
- `ukit install` no longer claims completion before the required index is ready
- the one-command UX remains unchanged for teams: **`ukit install`**

## 2026-04-16 — Slim the hidden canvas-design bundle without breaking first-use UX

After the symlink/index hardening pass, the biggest obvious remaining waste was the published package size:

- `npm publish --dry-run` still showed a tarball around **3.3 MB**
- the heaviest single lane was `templates/.claude/skills/canvas-design/canvas-fonts`
- that bundle carried a very large “just in case” font pile even though UKit’s product contract is:
  - teammates remember only **`ukit install`**
  - hidden skills should still work immediately after install
  - speed matters, but not at the expense of real usefulness

**Red test first**
- added a packed-artifact regression asserting:
  - tarball size stays under **3.0 MB**
  - the built-in `canvas-design` lane still ships `Outfit-Regular.ttf`
  - the bundled binary font count stays within a curated ceiling
- verified it failed first:
  - packed size was `3,260,037` bytes

**Action**
- pruned `canvas-design/canvas-fonts` down to a curated built-in set covering the practical lanes UKit actually needs out of the box:
  - sans
  - serif
  - mono
  - display
  - script
- kept the locally useful families/weights that preserve immediate post-install capability
- updated `templates/.claude/skills/canvas-design/SKILL.md` to explicitly prefer the bundled curated set first, only widening when truly needed

**Why this matters**
- faster publish/install path
- less bundled waste
- still preserves the end-user mental model:
  - run **`ukit install`**
  - open Claude/Codex
  - hidden skills are already there
- does **not** weaken the installed hidden skill lane:
  - `canvas-design` still ships local fonts immediately
  - no extra command learning is introduced

**Verification**
- `yarn vitest run tests/integration/packageArtifact.test.js -t "keeps the packed artifact lean enough"`
- `yarn vitest run tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js -t "canvas|default packed install path|companion bundles|packed artifact|lean enough"`
- `yarn release:verify`

**Measured outcome**
- published tarball size dropped from roughly **3.3 MB** to **1.5 MB**
- unpacked size dropped to about **5.5 MB**
- packed file count dropped to **356**
- all release checks still passed

## 2026-04-16 — Dedupe hidden OOXML support bundle across PPTX/DOCX

The next big “waste but still fixable safely” target was the duplicated OOXML support lane:

- `templates/.claude/skills/docx/ooxml` and `templates/.claude/skills/pptx/ooxml` were carrying the same schema/script bundle twice
- package-level duplication was expensive in raw bytes even if tar compression softened part of it
- the end-user contract still could not change:
  - remember only **`ukit install`**
  - hidden specialist lanes should still work immediately
  - installed skill-facing paths should stay intuitive/stable for Claude/Codex

**Red tests first**
- added install/runtime assertions that default installs now expose:
  - `.claude/skills/_shared/ooxml/scripts/validate.py`
  - `.claude/skills/pptx/ooxml` as a symlink
- added a reinstall migration regression:
  - an older managed real PPTX OOXML directory must migrate cleanly to the new shared symlink layout
- kept artifact smoke on the packed install path so the published tarball must still install and expose the same skill-facing PPTX lane

**Action**
- moved the duplicate OOXML payload into one shared package/install location:
  - `templates/.claude/skills/_shared/ooxml`
- updated the manifest so installs now:
  - write the shared OOXML bundle once
  - link `.claude/skills/pptx/ooxml` → `.claude/skills/_shared/ooxml`
  - keep a matching disabled-by-default DOCX link item ready for the optional DOCX lane
- added safe migration logic in `src/core/runInstallPipeline.js` so reinstalls can:
  - remove previously managed real directories when every descendant is UKit-managed
  - avoid pruning old managed descendant paths through the new live symlink
  - still refuse to delete non-managed user content

**Why this matters**
- less duplicated package payload
- less duplicated installed payload on fresh workspaces
- preserves stable skill-facing paths that existing hidden docs/tools expect
- keeps the product promise intact:
  - the team still only remembers **`ukit install`**
  - hidden document/presentation lanes still “just work”

**Verification**
- `yarn vitest run tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js -t "lean enough|default packed install path|companion bundles|migrates a previously managed pptx ooxml directory"`
- `yarn release:verify`

**Measured outcome**
- packed tarball now: **1,461,046 bytes**
- unpacked size now: **4,443,697 bytes**
- packed file count now: **309**
- full release verify still passed end-to-end

## 2026-04-17 — Uninstall safety hardening for shared OOXML symlink layout

After the shared OOXML dedupe landed, there was one remaining production-safety edge:

- install metadata from older/reinstalled workspaces could still contain stale tracked descendants under a now-managed link root
- concrete example:
  - tracked link root: `.claude/skills/pptx/ooxml`
  - stale tracked descendant: `.claude/skills/pptx/ooxml/scripts/validate.py`
- if uninstall treated that descendant like a normal file after removing the symlink root, it could follow the symlink into `.claude/skills/_shared/ooxml/...` and delete the real shared target

That is a **P0 uninstall safety issue**, so it had to be closed before calling the release path production-ready.

**Red test first**
- added a regression in `tests/core/uninstall.test.js` proving:
  - uninstall removes `.claude/skills/pptx/ooxml` when it is a tracked symlink
  - uninstall does **not** delete `.claude/skills/_shared/ooxml/scripts/validate.py` even if stale metadata still mentions the descendant path
- confirmed the new test failed before the fix

**Action**
- hardened `src/core/uninstall.js` to do a two-pass parse of tracked install metadata:
  - first collect valid tracked entries
  - derive tracked managed link roots
  - skip any non-link tracked path that is the same as, or a descendant of, a tracked link root
- kept the existing uninstall ownership guard intact:
  - only UKit-authored metadata is honored
  - only allowed managed prefixes can be deleted
  - shared target files like `.claude/skills/_shared/ooxml/...` still remain removable when they are tracked directly, not via stale descendant-through-link metadata

**Why this matters**
- prevents uninstall from deleting the real shared OOXML bundle through a symlink-following path
- protects the hidden PPTX/DOCX specialist lanes while preserving the same user contract:
  - teammates still remember only **`ukit install`**
  - source-code indexing remains first-class
  - hidden skill lanes still auto-work without users learning extra commands

**Verification**
- `yarn vitest run tests/core/uninstall.test.js`
- `yarn test:release-core`
- `yarn release:verify`

**Measured outcome**
- targeted uninstall suite: **30/30** passing
- release-core suite: **27 test files / 449 tests** passing
- release verify: artifact smoke + core suite + `npm publish --dry-run` all passed
- current packed artifact remains lean:
  - package size: about **1.5 MB**
  - unpacked size: about **4.4 MB**
  - packed files: **309**

## 2026-04-17 — Reinstall migration no longer deletes untracked empty subdirectories

One more subtle production-safety edge showed up in the shared OOXML migration lane:

- UKit can migrate an older real directory like `.claude/skills/pptx/ooxml` into the new shared symlink layout on reinstall
- the previous safety check only looked at **file descendants**
- that meant an untracked **empty subdirectory** inside the old real directory could be ignored accidentally
- result: UKit could remove the whole directory tree and silently delete that user-created empty lane while converting to the symlink

That breaks the product rule that `ukit install` must be safe even when teammates only remember one command and do not babysit migration details.

**Red test first**
- added a regression in `tests/integration/installPipeline.test.js` proving:
  - old tracked `pptx/ooxml/scripts/validate.py` can exist
  - a sibling untracked empty subdirectory like `pptx/ooxml/user-empty-lane/` must block auto-replacement
  - reinstall should keep the real directory and warn instead of replacing it with a symlink
- confirmed the new test failed before the fix

**Action**
- replaced the old “collect files only” migration check in `src/core/runInstallPipeline.js`
- new logic recursively validates the real directory tree before auto-removal:
  - every non-directory entry must be explicitly tracked in install metadata
  - every subdirectory must lead to at least one tracked descendant
  - any untracked empty subtree now blocks replacement
- when replacement is blocked, the existing safe link-update behavior takes over:
  - UKit keeps the real directory
  - warns the maintainer
  - still installs the shared OOXML bundle separately

**Why this matters**
- protects user-created empty lanes from silent deletion during reinstall
- keeps the one-command UX safe:
  - teammates still only remember **`ukit install`**
  - the system still self-heals/migrates when safe
  - but it refuses to bulldoze ambiguous local content
- preserves the index-first / hidden-skill product story without adding any extra command burden to end users

**Verification**
- `yarn vitest run tests/integration/installPipeline.test.js -t "does not replace a previously managed pptx ooxml directory when it also contains an untracked empty subdirectory"`
- `yarn vitest run tests/integration/installPipeline.test.js -t "migrates a previously managed pptx ooxml directory into the shared symlink on reinstall"`
- `yarn vitest run tests/integration/installPipeline.test.js`
- `yarn vitest run tests/core/uninstall.test.js`
- `yarn test:release-core`

**Measured outcome**
- install pipeline integration: **84/84** passing
- uninstall suite: **30/30** passing
- release-core suite now: **27 test files / 450 tests** passing

## 2026-04-17 — Empty real migration roots are now treated as ambiguous user content

After the previous fix for untracked empty **subdirectories**, there was still one more variant of the same safety hole:

- a reinstall target like `.claude/skills/pptx/ooxml` could exist as a **real directory**
- if that directory was completely empty, the recursive safety check still treated it as safe to replace
- that meant UKit could silently remove the empty real directory and replace it with the shared OOXML symlink during `ukit install`

Even though the directory is empty, ownership is still ambiguous:

- it might be a user-created placeholder
- it might be a teammate’s manually staged lane
- and the product rule is still that end users only remember **`ukit install`**, so migration must fail-safe, not “probably safe” safe

**Red test first**
- added a regression in `tests/integration/installPipeline.test.js` proving:
  - an empty real `.claude/skills/pptx/ooxml/` directory must **not** be auto-replaced
  - reinstall should keep the directory as-is
  - UKit should still install the shared OOXML bundle separately and warn about the ambiguous real directory
- confirmed the test failed before the fix

**Action**
- tightened `isTrackedManagedDirectoryTree(...)` in `src/core/runInstallPipeline.js`
- directories with **zero entries** now return `false` immediately
- combined with the previous recursive tracked-descendant check, auto-replacement now requires:
  - at least one concrete tracked descendant in the tree
  - no ambiguous empty directories
  - no untracked files

**Why this matters**
- protects user-created placeholders from silent deletion
- keeps the one-command workflow safe:
  - teammates still only remember **`ukit install`**
  - UKit still self-migrates when ownership is clearly safe
  - but it refuses to bulldoze ambiguous real directories, even empty ones

**Verification**
- `yarn vitest run tests/integration/installPipeline.test.js -t "does not replace an empty real pptx ooxml directory on reinstall when ownership is ambiguous"`
- `yarn vitest run tests/integration/installPipeline.test.js -t "migrates a previously managed pptx ooxml directory into the shared symlink on reinstall|does not replace a previously managed pptx ooxml directory when it also contains an untracked empty subdirectory"`
- `yarn vitest run tests/integration/installPipeline.test.js`
- `yarn vitest run tests/core/uninstall.test.js`
- `yarn test:release-core`

**Measured outcome**
- install pipeline integration: **85/85** passing
- uninstall suite: **30/30** passing
- release-core suite now: **27 test files / 451 tests** passing

## 2026-04-17 — Legacy `ukit/.ukit/` cleanup no longer deletes mixed user content

Another production-safety edge showed up in the legacy migration lane:

- `cleanupLegacyPaths()` is run on reinstall so older workspaces can move from legacy `ukit/` paths into the newer `.claude/ukit/` layout
- the code comments already said:
  - remove only known UKit-created paths
  - do **not** recursively delete directories that may contain user content
- but the implementation still listed `ukit/.ukit` itself in the recursive delete set
- result: if a teammate had old legacy `ukit/.ukit/install.json` **plus** any custom file like `ukit/.ukit/custom-state.json`, rerunning **`ukit install`** would wipe the whole directory

That is a real **P0 data-loss bug** in the exact workflow UKit is supposed to simplify.

**Red test first**
- added a regression in `tests/core/migrateLegacy.test.js` proving:
  - `ukit/.ukit/install.json` may be removed as a known legacy UKit file
  - `ukit/.ukit/custom-state.json` must survive
  - `ukit/.ukit/` must remain when it still contains user content
- confirmed the test failed before the fix

**Root cause**
- `src/core/migrateLegacy.js` was calling `removeLinkOrDir(...)` on:
  - `ukit/.ukit`
- that recursively deleted the entire directory tree, contradicting the safety comment right above it

**Action**
- changed legacy cleanup to remove only:
  - `ukit/.ukit/install.json`
- kept the existing “remove directory if empty” step afterward
- net effect:
  - purely legacy UKit state still gets cleaned up
  - mixed-content directories are preserved
  - user data is no longer collateral damage

**Why this matters**
- protects teammates who rerun **`ukit install`** on older workspaces without knowing legacy path details
- stays true to the one-command product rule:
  - users remember only **`ukit install`**
  - the system handles migration automatically
  - but only in a fail-safe way
- keeps the “index source code first” workflow intact without making migration destructive

**Verification**
- `yarn vitest run tests/core/migrateLegacy.test.js -t "does not remove user files inside legacy ukit/.ukit/"`
- `yarn vitest run tests/core/migrateLegacy.test.js`
- `yarn vitest run tests/core/uninstall.test.js tests/integration/installPipeline.test.js`
- `yarn test:release-core`

**Measured outcome**
- migrate legacy suite: **10/10** passing
- targeted uninstall + install pipeline suites: **115/115** passing
- release-core suite now: **27 test files / 452 tests** passing

## 2026-04-17 — Legacy flat-file skill cleanup no longer deletes real directories

One more legacy cleanup edge surfaced right after the `ukit/.ukit/` fix:

- UKit still cleans up old flat-file skill paths such as:
  - `.claude/skills/delivery.md`
  - `.claude/skills/frontend.md`
  - `.claude/skills/backend-api.md`
  - `.claude/skills/postgres.md`
- those names were originally meant to be **files**
- but the cleanup implementation used `removeLinkOrDir(...)`
- so if a user happened to have a **real directory** named `delivery.md/` with content inside, rerunning **`ukit install`** would recursively delete that whole directory tree

That is another real **P0 data-loss bug** because end users are not expected to understand which legacy names are “reserved”; they just rerun **`ukit install`** and trust UKit not to destroy local content.

**Red test first**
- added a regression in `tests/core/migrateLegacy.test.js` proving:
  - a real directory at `.claude/skills/delivery.md/` with `custom-notes.txt` inside must survive cleanup
  - only actual legacy flat files should be removed
- confirmed the test failed before the fix

**Root cause**
- `cleanupLegacyPaths()` was applying recursive deletion to paths that are semantically **legacy file names**, not legacy directories
- using a directory-capable remover on file-only legacy names violated the intended safety model

**Action**
- switched legacy cleanup in `src/core/migrateLegacy.js` from:
  - `removeLinkOrDir(...)`
- to:
  - `removeFileOrLinkOnly(...)`
- result:
  - real legacy files and symlinks still get cleaned up
  - real directories with the same names are preserved
  - reinstall remains safe for accidental/user-created path collisions

**Why this matters**
- protects user content even when it sits behind an unfortunate legacy name collision
- reinforces the product contract:
  - teammates remember only **`ukit install`**
  - UKit migrates old layouts automatically
  - but it does not recursively delete ambiguous local directories

**Verification**
- `yarn vitest run tests/core/migrateLegacy.test.js -t "does not remove a real directory that happens to use a legacy flat-file skill path name"`
- `yarn vitest run tests/core/migrateLegacy.test.js`
- `yarn vitest run tests/core/uninstall.test.js tests/integration/installPipeline.test.js tests/core/migrateLegacy.test.js`
- `yarn test:release-core`

**Measured outcome**
- migrate legacy suite: **11/11** passing
- targeted uninstall + install pipeline + migrate legacy suites: **126/126** passing
- release-core suite now: **27 test files / 453 tests** passing

## 2026-04-17 — Adapter deselection now prunes stale descendant metadata too

After the legacy-cleanup hardening passes, another metadata safety edge showed up in the adapter deselection lane:

- when a teammate changes adapter selection, UKit prunes deselected managed paths and updates install metadata
- for link-style adapter roots such as:
  - `.antigravity/skills`
  - `.codex/skills`
- the metadata helper previously removed only the **exact root path**
- any stale descendant entries like `.antigravity/skills/custom/SKILL.md` could remain in `install.json`

That stale metadata is dangerous because it can:

- misrepresent ownership after an adapter is deselected
- later confuse uninstall or future cleanup logic
- leave the workspace looking internally inconsistent even though teammates only ran the intended one command flow

**Red test first**
- added a regression in `tests/cli/install-prune.test.js` proving:
  - when a deselected adapter removes `.antigravity/skills`
  - stale tracked descendants under that path must also disappear from install metadata
- confirmed the new test failed before the fix

**Root cause**
- `removeTrackedPathsFromMetadata(...)` in `src/core/metadata.js` only removed exact path matches
- it had no awareness that removing a managed root path should also remove stale descendants under that root

**Action**
- updated `removeTrackedPathsFromMetadata(...)` so each removed relative path now clears:
  - the exact path
  - any descendant path under that same root
- this keeps metadata aligned with the real ownership model after adapter deselection

**Why this matters**
- prevents stale metadata drift after changing adapter selection
- keeps uninstall/cleanup behavior aligned with reality
- supports the core product promise:
  - teammates still remember only **`ukit install`**
  - the system handles hidden cleanup/orchestration itself
  - metadata should not require manual repair

**Verification**
- `yarn vitest run tests/cli/install-prune.test.js -t "removes stale tracked descendants under a deselected adapter link path from metadata too"`
- `yarn vitest run tests/cli/install-prune.test.js`
- `yarn vitest run tests/cli/install-prune.test.js tests/core/uninstall.test.js tests/integration/installPipeline.test.js`
- `yarn test:release-core`

**Measured outcome**
- install-prune suite: **5/5** passing
- targeted prune + uninstall + install-pipeline suites: **120/120** passing
- release-core suite now: **27 test files / 454 tests** passing

## 2026-04-17 — Dry-run previews are now truly non-destructive

Another production-safety edge surfaced in the reinstall migration lane:

- UKit can safely replace some **previously managed real directories** with symlinks during a real reinstall
- but that replacement helper was running **before** the `dryRun` branch check
- result: maintainer preview flows like `ukit diff` could delete a managed real directory *during preview* and then stop before recreating anything

That breaks the maintainer contract and, more importantly, violates the teammate trust model behind the one remembered command:

- teammates should remember only **`ukit install`**
- maintainers may use preview tools
- preview must never mutate the workspace

**Red test first**
- added a regression in `tests/integration/installPipeline.test.js` proving:
  - a previously managed real `pptx/ooxml` directory survives `dryRun: true`
  - the preview still reports pending work
  - the shared replacement target is not created during preview
- confirmed the new test failed before the fix because the directory disappeared

**Root cause**
- `runInstallPipeline()` called `removeManagedDirectoriesForLinkTargets(...)` unconditionally
- the helper ran before `diffInstallPlan(...)`
- so the safe replacement mutation happened even when the caller only wanted a preview

**Action**
- gated managed-directory replacement behind `!dryRun`
- real installs still keep the previous safe migration behavior
- previews now stay read-only

**Why this matters**
- protects workspaces from destructive previews
- keeps maintainer/debug commands aligned with the product promise
- avoids surprising mutations while the team still only needs to remember **`ukit install`**

**Verification**
- `yarn vitest run tests/integration/installPipeline.test.js -t "does not delete a previously managed pptx ooxml directory during dry-run preview"`
- `yarn vitest run tests/integration/installPipeline.test.js tests/cli/install-prune.test.js tests/core/migrateLegacy.test.js tests/core/uninstall.test.js`

## 2026-04-17 — Index now resolves single-segment baseUrl imports

While continuing the production audit on the index-first workflow, another real indexing gap showed up:

- UKit already resolved relative imports and alias imports
- and it resolved `baseUrl` imports when the specifier contained a slash, e.g. `services/userApi`
- but it skipped **single-segment** `baseUrl` imports like:
  - `import { loadUser } from 'userApi'`
  - with `tsconfig.json` containing `baseUrl: "./src/services"`

That is a real correctness issue because the source-code index is one of the top product priorities:

- relations become incomplete
- query ranking loses import-graph evidence
- AI file lookup becomes slower / noisier exactly where UKit is supposed to help most

**Red test first**
- added a regression in `tests/index/indexing.test.js` proving:
  - relations include `src/services/userApi.js`
  - query ranking for `loadUser` also boosts the importing page
- confirmed the test failed before the fix

**Root cause**
- `resolveImportSpecifier(...)` only tried `baseUrlDirs` when `specifier.includes('/')`
- single-segment specifiers were skipped entirely

**Action**
- removed the slash-only guard in:
  - `src/index/importResolution.js`
  - `templates/.claude/ukit/index/lib/index-core.mjs`
- source runtime and shipped installed mirror now share the same fix

**Verification**
- `yarn vitest run tests/index/indexing.test.js -t "resolves single-segment baseUrl imports for relations and query ranking"`
- `yarn vitest run tests/index/indexing.test.js tests/integration/installPipeline.test.js tests/cli/install-prune.test.js tests/core/uninstall.test.js tests/core/migrateLegacy.test.js`

## 2026-04-17 — Ownership hardening: deselected adapters and skip-owned files

The next audit pass found two related ownership bugs that could delete user content later even though teammates were still following the intended one-command flow.

### A) Deselected adapters could delete user-owned files on first install

- `pruneDeselectedAdapters()` only checked whether adapter paths existed on disk
- it did **not** verify UKit ownership from `install.json`
- on a fresh project, a teammate with an existing `.codex/settings.json` could lose that file just by deselecting Codex and answering “yes” to cleanup

### B) Skip-created docs/local settings stayed uninstall-owned forever

- files created through `mergeStrategy: skip` are meant to become user-managed baselines:
  - `docs/PROJECT.md`
  - `docs/MEMORY.md`
  - `docs/WORKLOG.md`
  - `CLAUDE.md`
  - `AGENTS.md`
  - `.claude/settings.local.json`
  - `.codex/settings.local.json`
- UKit was still tracking them in `install.json`
- later uninstall could remove those user-edited docs/settings

### Red tests first

- added/updated regressions proving:
  - pre-existing adapter files are preserved when there is no valid UKit install metadata
  - non-interactive/real-directory deselection drops stale ownership metadata instead of carrying it forward
  - skip-strategy docs/local settings are no longer tracked as uninstall-owned files
- confirmed those regressions failed before the fixes

### Actions

- in `src/cli/commands/install.js`:
  - deselection pruning now runs only for paths proven by UKit install metadata
  - non-interactive / declined / collision cleanup drops stale ownership metadata immediately instead of retaining it
- in `src/core/runInstallPipeline.js` + `src/core/metadata.js`:
  - metadata retention now uses a tracked-owned path set
  - new writes are only persisted when the current plan still owns those paths
  - skip-strategy bootstrap files are excluded from uninstall ownership

### Why this matters

- protects user-owned `.codex` / `.antigravity` files on first install
- prevents stale deselected-adapter ownership from reaching uninstall
- preserves team memory/worklog/local settings after bootstrap
- keeps the UX aligned with the product rule:
  - the team remembers only **`ukit install`**
  - UKit handles hidden cleanup/orchestration
  - but it must not surprise-delete human-authored workspace state

### Verification

- `yarn vitest run tests/cli/install-prune.test.js`
- `yarn vitest run tests/integration/installPipeline.test.js -t "does not track skip-strategy docs and local settings as uninstall-owned files"`
- `yarn vitest run tests/cli/installCommand.test.js`
- `yarn vitest run tests/cli/install-prune.test.js tests/integration/installPipeline.test.js tests/index/indexing.test.js tests/core/uninstall.test.js tests/core/migrateLegacy.test.js`
- `yarn release:verify`

**Measured outcome**
- targeted safety/index cluster: **193/193** passing
- release verify: **27 test files / 458 tests** green + packed-artifact smoke green
- current packed artifact snapshot: **1.5 MB** package, **4.5 MB** unpacked, **309** files

## 2026-04-17 — Helper mirror drift: direct test targets + target-only cache alignment

One more audit pass focused on the installed helper scripts themselves, not just the source runtime:

- shipped `resolve-context.mjs` / `verify-context.mjs` could under-handle a direct target like:
  - `tests/pages/LoginFlow.js`
  - where the file lives under `tests/` but the name does **not** end with `.test.*` / `.spec.*`
- source routing already had extra logic to keep those lanes targeted
- but the direct installed helpers could still show:
  - `relatedTests: none`
  - `mode: minimal`
  - no precise `yarn test tests/pages/LoginFlow.js` command

That is a real production drift because the product promise is:

- teammates remember only **`ukit install`**
- the system stays smart about verification automatically
- and the source-code index should keep file/test lookup fast and precise

There was also a smaller but real cache-efficiency drift:

- `route-task.mjs` seeds helper caches using a normalized context intent
- direct helper calls with only `--target ...` were keying caches off an empty raw prompt
- so route-task could seed a cache entry that direct helper invocations immediately missed and recomputed

### Red tests first

- added a source regression in `tests/index/verificationPlan.test.js` proving:
  - a direct target `tests/pages/LoginFlow.js` should still produce `mode=targeted-tests-first`
  - and the primary command should be `yarn test tests/pages/LoginFlow.js`
- added installed-helper regressions in `tests/integration/installPipeline.test.js` proving:
  - shipped `resolve-context.mjs` prints the test target under `relatedTests`
  - shipped `verify-context.mjs` emits a targeted test command for the same target
  - route-seeded helper caches are reused by later **target-only** helper invocations

All of those regressions failed before the fix.

### Actions

- in `src/index/resolveContext.js` and shipped mirror `templates/.claude/ukit/index/lib/index-core.mjs`:
  - after budget trimming, direct test-like primary targets are re-added into `relatedTests`
  - this preserves the same file in both groups without breaking the unique-file budget
- in shipped helper scripts:
  - `templates/.claude/ukit/index/resolve-context.mjs`
  - `templates/.claude/ukit/index/verify-context.mjs`
  - added helper-side context expansion for direct test-like targets, so even cached older/raw context snapshots still become targeted at runtime
  - canonicalized target-only helper intent to the same fallback form route-task uses (`work on <target>` / docs variant), so route-task cache seeding and direct helper reads align again

### Why this matters

- protects the **fastest** verification lane for real test files
- keeps shipped helper behavior closer to routed behavior
- reduces wasted recomputation in helper scripts
- reinforces the core UKit contract:
  - remember only **`ukit install`**
  - index source code first
  - helpers stay smart automatically

### Verification

- `yarn vitest run tests/index/verificationPlan.test.js -t "treats direct test-like targets as targeted verification even without .test/.spec suffix"`
- `yarn vitest run tests/integration/installPipeline.test.js -t "treats direct test targets as related tests in shipped helpers even without .test/.spec suffix|reuses route-seeded helper caches for target-only helper invocations"`
- `yarn vitest run tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js tests/integration/installPipeline.test.js`
- `yarn release:verify`

### Measured outcome

- targeted index + helper route cluster: **170/170** passing
- release verify: **27 test files / 461 tests** green
- packed artifact still: **1.5 MB** package, **4.5 MB** unpacked, **309** files

## 2026-04-17 — Source verification planner now normalizes raw/provided contextResult test targets

One more source-side robustness gap remained after the helper-side direct-test fixes:

- `deriveVerificationPlan(...)` behaved correctly when it resolved context itself
- and the shipped helpers were already patched to expand direct `tests/` / `specs/` targets
- but if a caller passed a raw/precomputed `contextResult` like:
  - `primaryTargets: ['tests/pages/LoginFlow.js']`
  - `relatedTests: []`
- the planner still trusted that empty `relatedTests` blindly
- result:
  - `mode: minimal`
  - no targeted `yarn test tests/pages/LoginFlow.js`

That is still a real product bug because UKit’s verification planner is part of the “index source code first, then stay fast and precise” contract. A caller should not need to remember an internal pre-expansion rule just to keep a direct test target targeted.

### Red test first

Added a regression in `tests/index/verificationPlan.test.js`:

- `expands direct test-like targets from a provided contextResult before planning verification`

It failed first with:

- expected `targeted-tests-first`
- received `minimal`

### Action

In `src/index/verificationPlan.js`:

- normalized summarized context through a direct-test-like expansion step
- treated both suffix-based test files and path-based `tests/` / `specs/` targets as test-like
- reused the same normalization when deciding whether a direct `targetFile` should be promoted into `relatedTests`

So now:

- source callers that pass their own `contextResult`
- source callers that only pass `targetFile`
- and helper/routed flows

all converge on the same targeted verification behavior.

### Why this matters

- closes the last known planner drift between raw source API calls and shipped helper behavior
- protects the fastest verification lane for direct test targets
- avoids wasted fallback/broader verification when a precise test file is already known
- keeps the UX aligned with the product rule:
  - teammates still remember only **`ukit install`**
  - the AI stays smart automatically
  - source-code indexing remains the fast path

### Verification

- `yarn vitest run tests/index/verificationPlan.test.js`
- `yarn vitest run tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js tests/integration/installPipeline.test.js tests/core/migrateLegacy.test.js tests/cli/install-prune.test.js`
- `yarn release:verify`

### Measured outcome

- targeted regression cluster: **188/188** passing
- release verify: **27 test files / 462 tests** green
- packed artifact still: **1.5 MB** package, **4.5 MB** unpacked, **309** files

## 2026-04-17 — Root specs/test lanes now participate in index-first test discovery

One more indexing inconsistency showed up during the production audit:

- some UKit lanes already treated `tests/` and `specs/` paths as direct test-like targets
- but the actual index build/query heuristics were still inconsistent for **root-level** test directories
- concrete failure case:
  - `src/pages/LoginFlow.js`
  - `specs/pages/LoginFlow.js`
- before the fix:
  - `build-index` did not even scan the `specs/` root when `src/` existed
  - `tests-map` stayed empty for `src/pages/LoginFlow.js`
  - relations lost the direct test link
  - normal query ranking could surface `specs/pages/LoginFlow.js` like a regular source file because the likely-test filter also missed that root

That breaks the product promise because **source-code indexing is supposed to be the fastest path to the right file/test**, and users still only remember **`ukit install`**.

### Red tests first

Added two regressions:

- source runtime:
  - `tests/index/indexing.test.js`
  - `treats specs/ roots as likely tests for mapping, relations, and query ranking`
- shipped installed mirror:
  - `tests/integration/installPipeline.test.js`
  - `ships specs-root test handling in the installed index mirror`

The source regression failed first with an empty `tests-map` entry where `specs/pages/LoginFlow.js` should have been linked.

### Root cause

Two separate mismatches stacked together:

1. `buildIndex` discovery roots only included:
   - `src`
   - `tests`
   - `manifests`

So a root-level `specs/` / `spec/` / `test/` / `__tests__/` directory was skipped entirely whenever `src/` existed.

2. likely-test heuristics in source query/build code only recognized:
   - `tests/`
   - nested `/test/`
   - suffix-based `.test.*` / `.spec.*`

So a path like `specs/pages/LoginFlow.js` could still be treated like ordinary source.

### Action

In source + shipped mirror:

- expanded scan roots to include:
  - `test`
  - `tests`
  - `spec`
  - `specs`
  - `__tests__`
- expanded likely-test path detection to include:
  - root `specs/`
  - nested `/spec/`
  - nested `/specs/`

Files changed:

- `src/index/buildIndex.js`
- `src/index/queryIndex.js`
- `templates/.claude/ukit/index/lib/index-core.mjs`
- regressions in:
  - `tests/index/indexing.test.js`
  - `tests/integration/installPipeline.test.js`

### Why this matters

- spec-root tests now feed `tests-map` and relations correctly
- query-index keeps hiding likely tests by default unless the prompt explicitly asks for tests/specs
- the shipped installed mirror behaves the same as the source runtime
- this reinforces the core UKit contract:
  - teammates still remember only **`ukit install`**
  - indexing stays first-class
  - AI reaches the right file/test faster without wasting tokens on noisy repo search

### Verification

- `yarn vitest run tests/index/indexing.test.js -t "treats specs/ roots as likely tests for mapping, relations, and query ranking"`
- `yarn vitest run tests/integration/installPipeline.test.js -t "ships specs-root test handling in the installed index mirror"`
- `yarn vitest run tests/index/indexing.test.js tests/integration/installPipeline.test.js`
- `yarn release:verify`

### Measured outcome

- targeted source + installed-mirror cluster: **150/150** passing
- release verify: **27 test files / 464 tests** green
- packed artifact still: **1.5 MB** package, **4.5 MB** unpacked, **309** files

## 2026-04-17 — Root test/spec/__tests__ lanes now stay consistent across indexing and routing

After the previous `specs/`-root hardening, one more family bug remained:

- the index discovery roots had been broadened
- but the **likely-test** heuristics were still incomplete for root-level:
  - `test/`
  - `spec/`
  - `__tests__/`
- so a file like:
  - `test/pages/LoginFlow.js`
could still be scanned but then treated inconsistently:
  - omitted from `tests-map`
  - omitted from source → test relations
  - and not filtered out of normal query ranking unless the prompt explicitly asked for tests

There was also a related routing/verification consistency gap:

- direct-target test detection already understood `tests/` and `specs/`
- but not `__tests__/`
- so helper/routing layers could still drift from the indexing layer for that path family

That still undermines the core UKit promise:

- team remembers only **`ukit install`**
- source-code indexing stays the fast path
- direct test targeting should stay precise
- and normal queries should not waste tokens on noisy likely-test files unless the user is actually asking for them

### Red tests first

Added/ran regressions for both source and shipped mirror:

- source:
  - `tests/index/indexing.test.js`
  - `treats root test/ lanes as likely tests for mapping, relations, and query ranking`
  - plus the earlier `specs/` root regression to keep the whole family guarded
- installed mirror:
  - `tests/integration/installPipeline.test.js`
  - `ships root test-lane handling in the installed index mirror`
  - plus the earlier `specs-root` regression

The new root-`test/` regression failed first with an empty `tests-map` result where `test/pages/LoginFlow.js` should have been linked.

### Root cause

The earlier fix closed only part of the family:

- `SOURCE_DIRS` had been broadened
- `specs/` root handling was added
- but matchers still missed:
  - `startsWith('test/')`
  - `startsWith('spec/')`
  - `startsWith('__tests__/')`
- and direct target regexes still omitted `__tests__`

So UKit could discover some of those files but still reason about them inconsistently.

### Action

Updated source + shipped mirror in:

- `src/index/buildIndex.js`
- `src/index/queryIndex.js`
- `src/index/resolveContext.js`
- `src/index/verificationPlan.js`
- `src/index/taskRouting.js`
- `templates/.claude/ukit/index/lib/index-core.mjs`
- `templates/.claude/ukit/index/resolve-context.mjs`
- `templates/.claude/ukit/index/verify-context.mjs`
- `templates/.claude/ukit/index/route-task.mjs`

Changes:

- likely-test matchers now recognize root:
  - `test/`
  - `tests/`
  - `spec/`
  - `specs/`
  - `__tests__/`
- direct-target test detection now also recognizes `__tests__/`

### Why this matters

- keeps `tests-map`, relations, query filtering, and direct verification aligned
- avoids noisy “test files shown as source files” results in normal lookup
- preserves fast direct verification when the target is clearly a test lane
- keeps source runtime and installed mirror behavior matched
- strengthens the UX contract:
  - rerun **`ukit install`**
  - AI stays smart automatically
  - indexed code/test lookup remains fast and low-waste

### Verification

- `yarn vitest run tests/index/indexing.test.js -t "treats root test/ lanes as likely tests for mapping, relations, and query ranking|treats specs/ roots as likely tests for mapping, relations, and query ranking"`
- `yarn vitest run tests/integration/installPipeline.test.js -t "ships root test-lane handling in the installed index mirror|ships specs-root test handling in the installed index mirror"`
- `yarn vitest run tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js tests/integration/installPipeline.test.js`
- `yarn release:verify`

### Measured outcome

- targeted index + route + installed-mirror cluster: **175/175** passing
- release verify: **27 test files / 466 tests** green
- packed artifact still: **1.5 MB** package, **4.5 MB** unpacked, **309** files

## 2026-04-21 — Add OpenCode adapter

- added first-class optional `opencode` adapter selection to the CLI while keeping the human workflow unchanged: teammates still only remember `ukit install`
- chose a single managed `opencode.json` project config instead of mirroring `.claude/skills` into `.opencode/skills`, because OpenCode already supports `AGENTS.md` and Claude-compatible skills natively
- tuned the generated OpenCode config for production: `default_agent=build`, sharing disabled, compaction enabled, noisy watcher paths ignored, safe bash auto-allow for index/test flows, destructive git/rm paths blocked or prompted
- updated gitignore/uninstall/install integration so the new adapter behaves like the existing optional adapters without changing UKit's routing/index logic
- refreshed repo docs/package metadata to advertise OpenCode support

Verification pending in this entry is captured by the fresh targeted test run recorded in the paired MEMORY milestone.

## 2026-04-21 — v1.1.0 runtime foundation: shared `ukit/` storage + status/memory CLI

- added a new **project-local `ukit/` runtime folder** during `ukit install` so v1.1.0 features can share file-based state across Claude Code, Codex, Antigravity, and OpenCode
- seeded the runtime with:
  - `ukit/storage/config.json`
  - `ukit/storage/cache/prompt-cache.json`
  - `ukit/storage/cache/compact-history.json`
  - `ukit/storage/memory/user.json`
  - `ukit/storage/memory/projects/.gitkeep`
  - `ukit/storage/memory/sessions/.gitkeep`
- kept the installer internals in `.claude/ukit/.ukit/`, but separated the new cross-agent runtime state into `ukit/` so the hidden installer metadata and the shared runtime no longer compete conceptually
- extended `.gitignore` management so `ukit/` stays local-only by default
- added maintainer-facing runtime commands:
  - `ukit status` — summarize adapters, memory counts, compaction history, and routed model defaults
  - `ukit memory list|search|forget|export` — inspect and manage shared memory files
- added runtime helpers in source for:
  - default v1.1.0 config loading/merging
  - shared runtime path resolution
  - file-based memory listing/search/export/forget
  - status report building/formatting

### Why this matters

This creates the storage and CLI foundation required by the PRD before wiring heavier runtime behaviors like automatic compact triggers, token compression hooks, advisor escalation, or output validation retries into every adapter. It also aligns better with the v1.1.0 requirement that memory be **shared and agent-agnostic**.

### Verification

- `yarn vitest run tests/cli/index.test.js tests/core/ensureGitignore.test.js tests/integration/installPipeline.test.js tests/cli/statusCommand.test.js tests/cli/memoryCommand.test.js`

### Next recommended slice

- implement pure core modules for compact / router / validation logic under `src/core/*`
- wire status output to real compact/token metrics as runtime events start being captured
- teach adapters to read/write the new `ukit/storage/` memory + cache files automatically during sessions


## 2026-04-21 — v1.1.0 lifecycle hardening + release bump

- bumped package version from `1.0.1` → `1.1.0` for the runtime-enabled production slice
- hardened `ukit doctor` so it validates the new `ukit/storage/` runtime files and flags invalid runtime config
- hardened uninstall so tracked runtime files under `ukit/` are removable like the rest of UKit-managed outputs
- updated installed Claude / AGENTS / Codex guidance to reference the shared runtime explicitly
- fixed npm packaging so `templates/adapter-presets/opencode/opencode.json` is shipped even though `opencode.json` is globally gitignored

### Verification

- `yarn vitest run tests/core/uninstall.test.js tests/cli/doctorCommand.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js`
- `yarn vitest run tests/cli/index.test.js tests/cli/installCommand.test.js tests/cli/statusCommand.test.js tests/cli/memoryCommand.test.js tests/core/ensureGitignore.test.js tests/core/uninstall.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js`

## 2026-04-21 — v1.1.0 production sign-off

- added `docs/RELEASE_1_1_0_SIGNOFF.md` to freeze the final ship position for UKit `1.1.0`
- documented what is production-ready now versus what is intentionally not auto-wired yet
- recorded the verified release gates that must stay green before shipping end-user artifacts
- kept the end-user promise explicit: teammates still remember only `ukit install`

### Why this matters

This gives the release a clean maintainer-facing stop point before git/publish:

- what can be shipped confidently is explicit
- what is deferred is explicit
- verification expectations are explicit
- end-user expectations are explicit

### Verification

- `yarn release:verify`
  - artifact smoke: pass
  - core suite: 34/34 test files, 508/508 tests pass
  - `npm publish --dry-run`: pass

## 2026-04-21 — Added public release notes for UKit 1.1.0

- added `docs/RELEASE_1_1_0.md` as the public-facing release note for UKit `1.1.0`
- kept the messaging safe for public use: stronger production/runtime foundations, better cross-session continuity, and lower repeated context overhead without overclaiming full optimization rollout
- separated the public release note from the maintainer-facing sign-off document

### Why this matters

This gives the repo a versioned release note that can be linked from GitHub or shared directly without exposing maintainer-only framing.

### Verification

- reviewed final release note content in `docs/RELEASE_1_1_0.md`
- confirmed repo status contains only the expected docs changes before git step
## 2026-05-09 — TASKS.md Batch 0 baseline

- Captured the pre-fix verification baseline before starting the queued security/correctness cleanup.
- All listed Batch 0 suites were already green; no source changes were made for this batch.

### Verification

- `yarn test tests/core/memoryRetrieval.test.js tests/core/tokenPipeline.test.js tests/core/outputCompression.test.js` — 3 files / 23 tests passed
- `yarn test tests/cli/install-prune.test.js tests/cli/installCommand.test.js tests/integration/installPipeline.test.js` — 3 files / 132 tests passed
- `yarn test tests/core/router.test.js tests/index/taskRouting.test.js tests/index/indexing.test.js tests/index/impactContext.test.js` — 4 files / 106 tests passed
- `yarn test tests/core/runtimeConfig.test.js tests/core/ensureGitignore.test.js tests/core/uninstall.test.js tests/cli/uninstall.test.js` — 4 files / 61 tests passed
## 2026-05-09 — TASKS.md Batch 1 P0 memory forget traversal fix

- Added regression coverage for `forgetMemoryItem` traversal IDs, encoded traversal-like IDs, valid session deletion, and colon-containing project IDs.
- Hardened `forgetMemoryItem` so memory IDs split only on the first colon, invalid IDs fail closed, and resolved targets must stay inside the selected memory directory.

### Verification

- RED: `yarn test tests/core/memoryRetrieval.test.js -t "memory forget"` — failed for traversal deletion and colon ID splitting before the fix
- GREEN: `yarn test tests/core/memoryRetrieval.test.js -t "memory forget"` — 4 targeted tests passed
- `yarn test tests/core/memoryRetrieval.test.js` — 1 file / 12 tests passed
- `yarn test tests/cli/memoryCommand.test.js` — 1 file / 9 tests passed
## 2026-05-09 — TASKS.md Batch 2 P1 correctness cleanup

- Added a token pipeline regression proving semicolons stay semicolons during whitespace normalization, then split colon and semicolon normalization into separate replacements.
- Confirmed the Batch 2 colon-containing memory ID parsing task was satisfied by the Batch 1 first-colon split and path-safety fix.
- Consolidated package-manager detection into `src/core/packageManager.js` and reused it from project context, bug triage, and verification planning; Bun declared package managers and `bun.lock` / `bun.lockb` are now handled consistently.

### Verification

- RED: `yarn test tests/core/tokenPipeline.test.js -t "preserves semicolons"` — failed before the token normalization fix
- RED: `yarn test tests/context/detectProjectContext.test.js tests/index/verificationPlan.test.js -t "P1: detects bun|detects bun from bun"` — project-context Bun detection failed before consolidation
- `yarn test tests/core/tokenPipeline.test.js tests/core/outputCompression.test.js` — 2 files / 16 tests passed
- `yarn test tests/core/memoryRetrieval.test.js tests/cli/memoryCommand.test.js` — 2 files / 21 tests passed
- `yarn test tests/context/detectProjectContext.test.js tests/index/verificationPlan.test.js` — 2 files / 34 tests passed
- `yarn test tests/stack/detectStack.test.js` — 1 file / 27 tests passed
## 2026-05-09 — TASKS.md Batch 3 P1 install metadata and routing

- Fixed deselected-adapter pruning so retained files stay tracked in install metadata when cleanup is skipped in non-interactive mode or declined interactively.
- Added router keyword matching that avoids substring false positives while preserving phrase, extension, review, and source-path routing.

### Verification

- RED: `yarn test tests/cli/install-prune.test.js -t "retained managed paths"` — failed before retained paths were populated
- GREEN: `yarn test tests/cli/install-prune.test.js -t "retained managed paths"` — 2 targeted tests passed
- RED: `yarn test tests/core/router.test.js -t "substring keyword|explicit review"` — failed before keyword matching used boundaries
- GREEN: `yarn test tests/core/router.test.js -t "substring keyword|explicit review"` — 2 targeted tests passed
- `yarn test tests/cli/install-prune.test.js tests/cli/installCommand.test.js tests/integration/installPipeline.test.js` — 3 files / 133 tests passed
- `yarn test tests/core/router.test.js tests/index/taskRouting.test.js` — 2 files / 41 tests passed
## 2026-05-09 — TASKS.md Batch 4 P1 indexing/parser correctness

- Replaced raw brace counting in function block slicing with a string/comment/template-aware scanner.
- Made import extraction comment stripping string-aware and tightened static import/export matching so import-looking string literals do not become false edges.
- Replaced Vue script extraction's lazy regex with a scanner that ignores `</script>` inside JS strings/comments/templates and still collects multiple script blocks.
- Replaced JSONC comment and trailing-comma cleanup with string-aware scanners for alias config parsing.

### Verification

- RED: `yarn test tests/index/indexing.test.js -t "parser edge cases"` — failed before parser fixes due to false import/string and Vue script extraction behavior
- GREEN: `yarn test tests/index/indexing.test.js -t "parses JSONC aliases|parser edge cases"` — 2 targeted tests passed
- `yarn test tests/index/indexing.test.js` — 1 file / 66 tests passed
## 2026-05-09 — Completed TASKS.md cleanup queue and prepared v1.4.1

- Finished Batch 7 P3 cleanup: removed dead memory search scoring, shared test-file detection, shared parent cleanup, shared output/compact line dedupe, reused `escapeRegExp`, confirmed `areSourceFingerprintsEqual` usage, and made `frontend-design` delegatable with coverage.
- Applied patch bump from 1.4.0 to 1.4.1 across package/runtime/template surfaces and changelog.
- Marked Batch 7 and Batch 8 tasks complete in `docs/TASKS.md`.

### Verification

- RED: `yarn test tests/index/taskRouting.test.js -t "delegates frontend-design implementation lanes"` — failed before `frontend-design` was delegatable.
- GREEN: `yarn test tests/index/taskRouting.test.js -t "delegates frontend-design implementation lanes"` — passed.
- `yarn test tests/core/memoryRetrieval.test.js tests/cli/memoryCommand.test.js tests/core/uninstall.test.js tests/cli/uninstall.test.js tests/index/gitHooks.test.js tests/index/indexing.test.js tests/index/taskRouting.test.js tests/core/outputCompression.test.js tests/core/compactThreshold.test.js` — passed: 9 files / 191 tests.
- `yarn test tests/core/memoryRetrieval.test.js tests/cli/memoryCommand.test.js tests/core/tokenPipeline.test.js tests/core/outputCompression.test.js tests/core/compactThreshold.test.js tests/cli/install-prune.test.js tests/cli/installCommand.test.js tests/integration/installPipeline.test.js tests/core/uninstall.test.js tests/cli/uninstall.test.js tests/core/router.test.js tests/index/taskRouting.test.js tests/index/indexing.test.js tests/index/impactContext.test.js tests/index/routeCatalog.test.js tests/core/runtimeConfig.test.js tests/core/ensureGitignore.test.js tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js` — passed: 19 files / 365 tests.
- `git diff --check && yarn test && yarn release:verify` — passed: full suite 43 files / 683 tests; release verify artifact smoke 6 tests, core suite 42 files / 677 tests, local package dry-run for `@ngockhoale/ukit@1.4.1`.

## 2026-05-10 — Wired the approach-selector sidecar through runtime + templates

- added an explicit `approachSelector` execution-contract object to source task routing, the installed `route-task` mirror, and persisted Claude hook route state
- kept the existing orchestrator as the only execution coordinator while the new sidecar now selects the 7-rung ladder (`tiny-fix` → `review-release`)
- preserved current lane continuity by surfacing the selected approach + completion debt inside reinjected runtime context
- updated route-state fingerprint expectations for Claude/Codex/OpenCode/Antigravity shared helpers so state reuse stays deterministic after the new sidecar fields
- moved review intent detection ahead of implement verbs so prompts like “review this auth token change” still keep the review lane instead of getting filtered as implementation-only
- refreshed package-artifact regression budgets to reflect the measured helper/runtime growth from the new sidecar surfaces while keeping release verification strict

### Verification

- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js`
- `yarn test tests/integration/packageArtifact.test.js`
- `git diff --check`
- `yarn test`
- `yarn release:verify`

## 2026-05-10 — Anti-stop-early hardening for routed continuation lanes

- strengthened reinjected runtime guidance so unresolved completion debt explicitly blocks “done/applied/fixed” language
- taught routed session guidance that `pull-indexed-context` is an internal continuation step, not a stopping point after read-only inspection
- updated installed Claude / Codex / AGENTS instruction surfaces so bounded context pulls are followed through into edit/verify work when safe
- added regression coverage for the new continuation guidance in reinject-context and install-pipeline instruction output

### Verification

- `yarn test tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js`
- `git diff --check`

## 2026-05-10 — Structured continuation enforcement for anti-stop-early lanes

- added machine-readable `continuationState` to source route summaries, installed route-task mirrors, and persisted Claude hook shared state
- fingerprints now include continuation requirements so cached/reused routed lanes cannot forget that work is still in progress
- reinjected runtime context now surfaces `Continuation required` lines with the next milestone when helper/read-only continuation is still pending
- covered the new continuation state through source routing, Claude hook persistence, reinject continuity, and install-pipeline mirror regressions

### Verification

- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js`
- `git diff --check`

## 2026-05-24 — Safe-patch advisory mode để fix stop-mid-task bug

- root cause: `.claude/hooks/stale-spec-guard.sh` (`stale-spec-check.mjs`) và `.claude/hooks/post-edit-verify.sh` (`post-edit-verify.mjs`) đang dùng `process.exit(2)` để hard-block tool call mỗi khi shared-risk file (`.claude/`, `templates/`, `scripts/`, `src/index/`, `AGENTS.md`, `CLAUDE.md`...) bị stale/ambiguous Edit hoặc post-edit vượt budget — Claude/Codex thấy "deny" thì dừng, user phải gõ "continue"
- thêm `safePatch.advisoryOnly` (default false) vào `safe-patch-core.mjs`, `runtimeConfig.js` defaults + validator, và `templates/ukit/storage/config.json` (kèm `_help` tiếng Việt)
- thêm helper `isSafePatchAdvisoryOnly(config)` đọc cả env `UKIT_SAFE_PATCH_ADVISORY=1` lẫn config flag; cả hai hook nay downgrade exit 2 → exit 0 + `ADVISORY:` stderr khi bật
- giữ nguyên các guard tránh corruption (shebang-bom, non-text, whole-file Write vào shared-risk) và 2 hook `protect-files.sh` / `block-dangerous.sh` (.env, dangerous bash) — vẫn hard-block
- bật `advisoryOnly: true` trong `.ukit/storage/config.json` của repo này
- bump 1.4.4 → 1.4.5 (package.json, runtimeConfig.js, templates/ukit/storage/config.json, templates/ukit/README.md)

### Verification

- 8 integration case manual qua hook thật (`stale-spec-guard.sh` + `post-edit-verify.mjs` trong tmp project): default block (A/E/H), env-advisory (B/F), config-advisory (C/G), exact spec vẫn pass (D) — tất cả PASS
- `node -e "... validateRuntimeConfig(buildDefaultRuntimeConfig())"` → valid=true với advisoryOnly=false
- `node -e "... validateRuntimeConfig với advisoryOnly:'yes'"` → bắt được `safePatch.advisoryOnly must be boolean.`
- Vitest full-suite + `yarn release:verify` chưa chạy được trong sandbox này (node_modules thuộc macOS, sandbox là linux-arm64); để user chạy trên máy Mac trước khi `npm publish`
