# Post-3.4.72 Git operation verification — 3.4.73 released

## Scope and status

**RELEASED_AND_REGISTRY_CONSUMER_VERIFIED — 3.4.73**, release commit `7190c996060b280abcab09b430847cb9a73a1619`, npm latest/tag/GitHub Release parity confirmed 2026-10-28. Baseline `691df982`; accepted 3.4.72 is not reopened. Historical checkpoints below retain their original failures and pending states; this section supersedes them.

Final official run `/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-release-run-nsN8Xe/result.json`: all8 phases native0/null signal/native-exit, exact unchanged candidate `f1459b17dafcc1a99ff98b2ffaa6003ae3f683c65e09387a25d5090b1f3c36ec`; Core698files/11472PASS/3skip, handoff351PASS. Explicit existing900000ms phase allowance used; Core actually582940ms. No phase skipped. Artifact3464577 compressed/11199608 unpacked bytes,745entries, strict budgets unchanged.

Independent snapshot review: native session `c9f12228-66f0-4d83-b788-f57fc5a082d7`, message `12c046ac-30ee-48ec-823a-961da76c627b`, timestamp2026-10-28T13:37:44.592Z, exact candidate APPROVED/zero unresolved required findings. Requested configured `unic-smart`, native observed `glm-5.3-flash`, executor `unic-opus`; serving weights unverifiable. No tools/MCP/Agent/worktree. Four optional notes retained in native review (strictness trace visibility, loopback port reuse, engine negative-control symmetry, stale historical doc header); no source change before publish. Earlier oversized snapshot and unavailable `claude-opus-5-5` calls failed without review and were retained. Genuine owner source UUID `3d3e967a-ba09-4c0b-975e-d6be2402260a` bound by unchanged publish guard, PASS before guarded npm dry-run and stable publish, both native0. Review/receipt/decision/logs under `.ukit/storage/release-3473/` and `.ukit/storage/release-guard/`.

Git main/tag `v3.4.73`, published GitHub Release and npm stable/latest all3.4.73. First postpublish registry check still3.4.72 (FAIL retained); propagation reached3.4.73, no republish. Postpublish verifier PASS. Registry SHA512 integrity plus all745file inventories/bytes/executable modes match local source and release commit: `/private/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-3473-registry-parity-bkao9u/result.json`.

Exact registry fresh3.4.73 install and actual normal `ukit update`3.4.72→3.4.73 in separate confined npm prefixes/home/projects PASS (18 native0 phases), project refreshed; owner-file hashes/modes preserved. CLI/status/index and installed three-engine native attribution controls PASS, not live-host certification or a new installed full-Git integration matrix. Consumer evidence: `/private/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-3473-consumers-2PgWPb/result.json`. Owner global remains3.4.71, recursive digest `ebca1ea1166ba49c5cf71bec80f5cdd52fa43becae4ff93f261c95e706792936` and bin identity unchanged. AUTO-006 retained untracked with original hash; original worktree registrations unchanged, quarantine/previous evidence untouched. No historical backlog closure claimed. This outcome update is repo-only after publication; it does not alter/reapprove/republish tagged bytes.

## Root cause and first regressions

`operationEvidenceStatus` required whole-tree `gitAuthority.clean` for commit/push remote-parity proof. `gitAuthority` obtained this from all `git status --porcelain` entries, conflating untracked files with tracked/staged drift. Separately, the adapter converted a later untracked-only porcelain status into a failed state receipt, replacing earlier remote parity.

First pre-product-edit RED: `yarn test tests/hooks/gitSyncPostcondition.test.js`, native exit 1, 1 failed/40 passed. Valid native commit/push and matching remote parity with `clean:false, trackedClean:true` returned incomplete. First GREEN: 41/41.

Second RED after adding later-untracked-status regression: same command exit 1, 1 failed/45 passed. Adapter then limited the untracked-only allowance to exact whole-tree `git status --porcelain` for history-only commit/push/tag goals. Latest GREEN: 46/46, native exit 0.

Intermediate adjacent run (before the second adapter edit): Git sync/private/carryover/classification/release evidence, 5 files/128 tests PASS, native exit 0. This is NOT final verification for the latest adapter edit.

## Semantics of provisional patch

- Gate-time authority adds `trackedClean`; unknown or failed status reads fail closed.
- Remote-parity commit/push history proof may use tracked-clean authority without whole-tree cleanliness; explicit `clean` still requires the whole tree clean.
- Adapter permits untracked-only exact porcelain observations only for history-only goals, without hardcoding any filename.
- Existing native exit, task/session correlation, sequence ordering, remote/ref/SHA and visibility checks are not removed.
- Candidate fingerprint, release verifier, artifact identity/inventory and publication logic are not edited.

## Outstanding work / do not approve or publish

- Inspect the reference task receipts read-only and finish ownership/correlation trace.
- Expand actual Git integration tests, repeated Stop, missing native exit, explicit clean positive controls and three-engine parity.
- Review tracked/staged and candidate-affecting untracked coverage; current unit tests are not certification.
- Sync installed mirrors using supported narrow process; currently template only.
- Recover package headroom legitimately (baseline only 70 unpacked bytes), no budget increase.
- Independent final review, official verifier, candidate-bound authorization/fingerprint, version bump, Git push/tag, GitHub Release, npm dry-run/publish, parity, fresh registry install and isolated normal update remain UNMET.
- Owner global has not intentionally been changed; no consumer verification for a new version performed.

## Original-checkout continuation — 2026-10-28

Status: REVIEW_PENDING / NOT SHIPPED. HEAD remains `691df982`, package version remains 3.4.72; no new release commit/tag/push/GitHub Release/npm publish attempted. This continuation did not dispatch an agent or allocate a worktree.

### Applied and verified in this continuation

- Preserved provisional runtime semantics and existing source diff. Added five real-Git integration cases to `completionClosure.test.js`: native process status/stdout/stderr → recordExecutionReceipt → adapter → operation bank → real completion-gate hook. Claude Code, Codex and omp harness inputs accept unrelated untracked-only history state; tracked and staged changes remain blocked. Repeated Stop on accepted history state remains accepted. These are shared-runtime harness fixtures, not live Codex/omp host certification.
- Retained the MIXED implementation-task negative control: an untracked file after source verification still invalidates completion. History-only permission is not a release-candidate exemption.
- Added explicit-clean positive control (successful clean mutation + whole-tree authority) and a release regression proving an untracked shipped runtime file invalidates publication even with history parity.
- First new release regression run failed on fixture setup: `ENOENT: no such file or directory, open '…/src/new-runtime.js'`; created the fixture directory and reran. This was not a behavioral RED and is not claimed as one. Original behavioral RED/GREEN evidence above remains historical, not rerun evidence.
- Final targeted command: `yarn test tests/hooks/completionClosure.test.js tests/hooks/releaseCompletionEvidence.test.js tests/hooks/gitSyncPostcondition.test.js tests/hooks/gitPrivatePostcondition.test.js tests/hooks/gitPrivateCarryover.test.js tests/hooks/operationReceiptHostExit.test.js tests/hooks/releaseEvidenceDiagnostics.test.js tests/consistency/templateParity.test.js` — 8 files / 188 tests PASS, native exit 0. Covers malformed/missing/masked/failed exits, task/session mismatch, stale observations, remote/ref/SHA mismatch, tracked/staged drift and strict publication identity.
- Canonical `node scripts/install/sync-installed-mirror.mjs` synchronized exactly the three runtime modules; `--check` clean over 303 scoped targets, zero mirror-only drift (four protected runtime-state files ignored). `yarn docs:render:check` and `git diff --check` passed.
- Initial package dry-run inventory: compressed 3,465,306 / unpacked 11,200,585 bytes (unpacked FAIL). Shortened redundant explanatory comments only in the two evidence modules; removed no files, exports, or executable behavior. Final `npm pack --dry-run --json --ignore-scripts`: compressed 3,464,958 < 3,470,000; unpacked 11,199,817 < 11,200,000; 745 files. Only 183 unpacked bytes headroom: this is the current 3.4.72-version patch inventory, NOT certification of a future 3.4.73/changelog candidate and NOT npm publish dry-run.

### Exact unresolved release prerequisites

1. Independent review capability unavailable with an explicit no-isolation guarantee: exposed Agent schema offers optional `worktree` or `remote`, not `none`/read-only original-checkout enforcement. Reviewer definition contains no filesystem-isolation setting, but absence is not a guarantee; per owner instruction no probe dispatch was made. Verdict: REVIEW_PENDING; reviewer/session/model: none. Main-agent checks are not independent approval.
2. Official verifier NOT RUN. Its mandatory `Handoff isolated lane` and `Core test suite` execute fixture tests that allocate worktrees, e.g. `tests/handoff/cycle97/cleanup.test.mjs:150`, `tests/handoff/cycle97/landing.test.mjs:142`, `tests/hooks/worktreeEvidence.test.js:29`, and `tests/hooks/stopHookWorktreeIsolation.test.js:69`. Even disposable fixture worktrees conflict with this task's literal prohibition on any new worktree. No suites were skipped to manufacture an official PASS; no verifier contract was weakened. Resolving this requirement conflict belongs to the owner.
3. Stable release candidate/version selection against registry, exact candidate fingerprint and candidate-bound independent approval/authorization, official phases/artifact install smoke, version/changelog, ship chain, registry integrity, fresh consumer install and isolated-prefix normal update remain OPEN/UNVERIFIED. Owner global was not intentionally modified. Do not claim new consumer certification.

AUTO-006 stays untracked and untouched, SHA-256 `92b0234feb3bf8e34389e9c2e69912a31123cb5921c157acd7afd03d27b53019` before/after. Existing quarantine and prior release evidence were not edited. All pre-existing worktree registrations were inspected read-only and retained untouched, including stale/prunable registrations; no reset/prune/remove/copy-back. No old task IDs or historical Stop receipts were revived. No real completion receipts were manufactured.

## Owner unblock and final-candidate preparation — 2026-10-28

The owner superseded the fixture prohibition above with a narrow exception for independently initialized temporary Git repositories; agent worktree dispatch remains forbidden. Static isolation trace: `tests/fixtures/gitRepo.js` uses real temporary roots and `git init`; worktree hook/index/safe-patch/preflight fixtures initialize their own repositories. Handoff cycle7 operates on repoRoot only under `run-handoff-isolated.mjs`, which excludes the original `.git` and independently initializes its temporary copy. No Git environment override was set. Original worktree registrations/status must be compared before/after the official run; no existing registrations may be cleaned.

Prepared candidate version 3.4.73 with a narrow changelog. Further comment-only reductions in the adapter recover packaging headroom without removing executable code or files. Recalculate final artifact sizes; earlier inventory is historical. Official verifier and independent review remain pending until actual evidence exists.

First official candidate run `ukit-release-run-7zqezQ`, fingerprint `abdce30c374ef6c498938bf2f42020a3d0f6c0fed239caba017783a19e09a312`, failed phase2/native1: WORKLOG602 exceeds600. Later phases did not run; failure retained. Merged only the two newly added worklog checkpoint lines into existing history (no content deletion); repaired candidate needs a fresh full verifier.

Second official run `ukit-release-run-oC46MS`, fingerprint `76ffa93750ea7d93d727b97bde480178d791849db92e48b46030bff0b1557664`, failed consistency/native1: this new evidence document lacked a documentation-registry entry (1189 passed/one skipped/one failed). Added only its normal canonical registry classification; no test weakening. Further adapter comment reduction offsets the shipped manifest entry. Final pack and fresh official verification required.

Third official run `ukit-release-run-ei9ovO` on `7a9b06c02d3c89cd927d2b25f67f990b5b9ff132f047567af25a0aaa4c7e404a` passed first six phases (consistency1190/1skip, artifact41, docs35, handoff351) but Core failed native1 after571140ms:11471 passed/one failed/three skipped. `reviewVerdictCli` no-gateway expected unavailable, received timeout; isolated unchanged rerun16/16 passed. Ambient decision credential hypothesis disproved (variables unset). Source trace shows missing credentials still contacts the default public endpoint, so this offline fixture depended on network latency. Pinned only this fixture endpoint to a freshly closed loopback port, preserving unavailable/fail-closed assertions and all runtime/gateway code/timeouts. Fresh full verifier required; historical result remains FAIL.

Fourth official run `ukit-release-run-cMuZQj`, candidate `771301c7522a8ac7620584db89717c950b2a8d1e4c4ae7b03d0c525ad69f351e`, passed six phases but Core hit600156ms, SIGKILL/phase-deadline (not native success). D3 also failed1707ms<1600ms wall-clock assertion. Unchanged isolated four-suite replay181/181 passed; historical metamorphic112 cases took81655ms, and deadline progress showed that suite still active with another suite and one pending. No hung-process cause established. Test-only D3 now records the argument of the real delegated `/bin/sleep`, asserting exact0.300 rather than total startup/telemetry time; held-stdin helper clears its60s producer timer on close/error/deadline. Production hook and budgets unchanged. Targeted audit+offline CLI80/80 PASS/native0. Next official run uses the existing verifier's explicit900000ms phase allowance to accommodate observed workload, not test timeouts or omitted phases; historical FAIL remains FAIL. Original worktree registrations compare identical.

Reviewer capability: local CLI documents `--bare`, `--safe-mode`, `--restricted`, `--tools ""`, `--strict-mcp-config`, `--disable-slash-commands` and explicit session persistence. Use an immutable stdin snapshot, no worktree flag and no Agent dispatch. Native review must be in a distinct session bound to the original cwd, observed model different from executor, after official verification, with exact candidate/version and one final verdict. Capability is not an approval.

## Execution deviation

Coordinator repeatedly supplied `isolation` despite the no-new-worktrees boundary, including review dispatches. Workers were stopped; none provided implementation or review approval, no copy-back was used. Allocated worktrees were left untouched, not removed/reset. This is coordinator error, not evidence of a UKit root cause or provider insertion. Do not re-dispatch the same invalid strategy or claim an independent review occurred.

`docs/AI_HANDOFF/tasks/AUTO-006.md` remains untracked and has not been edited, staged, ignored, moved, deleted or committed by this patch. Old quarantine/evidence was not edited. No real completion receipts were forged; receipt constructions in tests are isolated fixture/unit data.
