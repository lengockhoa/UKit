# UKit v4 — Stable Acceptance Matrix

Audit date 2026-12-06 · repo HEAD `f37798a2` (branch `fix/uiux-3.9.2`) · `package.json` = `4.0.0-rc.3`.
Inputs: `.ukit/storage/mission/plan-input/v4-plan.json` (M0–M7, CONT, PI, TRC), `docs/release/v4-stop-replacement.md`,
`docs/release/v4-native-prebuilds.md`, `CHANGELOG.md` 4.0.0-rc.1..rc.3, `docs/STATUS.md`, `docs/WORKLOG.md` lines 2-4, and source grep.

**Rules used.** COMPLETE = canonical code + a runtime consumer reached from a host hook, CLI or install pipeline (checked by grep, not by test imports) + tests + recorded evidence.
Any one missing → PARTIAL. No implementation → NOT_STARTED. Not verifiable from repo → UNKNOWN. Needs owner/external action → BLOCKED.
Rows that worktree agents are working on right now are marked **PARTIAL — in progress (agent)**. File existence alone never counts.
Paths: `T/` = `template_project/.claude/`, `OMP` = `template_project/.omp/hooks/pre/ukit-bridge.js`.

## 0. Release-state finding (blocks every "shipped in rc.3" claim)

| Source | Value observed 2026-12-06 |
|---|---|
| `package.json` | `4.0.0-rc.3` |
| `npm view @ngockhoale/ukit dist-tags` | `latest: 4.0.0-rc.2` |
| git tags (local + origin) | `v4.0.0-rc.1`, `v4.0.0-rc.2`. **No `v4.0.0-rc.3`** |
| `gh release list` | rc.2 and rc.1 prereleases. **No rc.3** |
| release commit `81c64754` | pushed to `origin/fix/uiux-3.9.2` only |

`docs/STATUS.md` line 3 lists rc.3 as a shipped release. It is **not shipped**: no tag, no GitHub Release, not on npm.
Every rc.3 item below therefore has evidence in source and tests only. Consumers running `ukit update` today get rc.2.

## 1. Canonical ExecutionPlan

| Capability | Canonical impl | Runtime consumer (grep-verified) | Tests | Evidence | Platforms | Superseded code still present | STATUS | Remaining gap |
|---|---|---|---|---|---|---|---|---|
| ExecutionPlan schema + `planVersion` | `T/ukit/index/execution-contracts.mjs:15,158,162`; `buildExecutionPlan` `T/ukit/index/route-resolver.mjs:541` | `route-task.mjs:4535` (CLI/helper), `execution-ledger.mjs:4175`, `reinject-context.mjs:147` | `tests/consistency/executionPlan.test.js`, `executionContractSingleSource.test.js`, `executionContractSync.test.js`, `tests/hooks/reinjectPlanEvidence.test.js` | WORKLOG 2026-12-06 rc.3 M1; commits `925af825`, `49c60954`, `266f1ccb` | Node, all OS (pure JS) | **The hook path builds no plan.** `skill-router.sh:3242` builds `applyTaskSemantics(buildExecutionContract())` without `planVersion`. `EXECUTION_PLAN_VERSION` is declared at `:1408` and never used. The generated block covers contracts only, not `buildExecutionPlan` | PARTIAL | Make the hook's persisted `routeSummary.executionContract` carry `planVersion`. `reinject-context.mjs:147` gates on it, so today it falls back for hook-created routes. Add a hook-path test |
| Goal interpretation / classification | `classifyTaskSemantics` + `applyTaskSemantics` (route-resolver.mjs, skill-router.sh:1230 generated engine) | `skill-router.sh` (UserPromptSubmit, PreToolUse) · OMP `before_agent_start` | `tests/hooks/skillRouterHook.test.js`, `tests/core/skillAccuracy.test.js` | 3.5.x routing fixes (STATUS history) | Claude Code: hook. OMP: bridge. Codex: helper only (no hooks) | 3 copies of the classifier (`taskRouting.js`, `route-task.mjs`, `skill-router.sh`), kept in sync by parity tests | PARTIAL | Not part of a versioned plan object; triple copy remains |
| Tier selection | `T/ukit/index/tier-selection.mjs:95`, `tier-lane.mjs:27,160` | `skill-router.sh:1625`, `route-task.mjs` | `tests/orchestration/mainTierLane.test.js`, `tierRiskIndependence.test.js`, `tierSelectionParity.test.js`, `tierSelection.test.js` | 3.10.0 shipped (Opus executor 11/25→0/25) | all | `src/index/tierSelection.js` is now a re-export (`a87b2df2`) | COMPLETE | — (requested side only; observed side is row M2) |
| UNIC Decision in plan | `src/decision/*`, `T/ukit/index/unic-decision.mjs` | `route-task.mjs --decision-shadow` child; `skill-router.sh:1771`, gated by `decisionPlane.routeShadow.enabled` (default off) | `tests/decision/*` (observedModel, decisionPlane, failure matrix) | rc.3 M3 S1/S2 | gateway only | twin `src/decision/protocol.js` ≡ `unic-decision.mjs` | PARTIAL | Shadow/advisory only. No accept path into the plan → see M3 |
| Lanes / playbooks / skills in plan | `playbook-registry.mjs:187` (`PLAYBOOK_ROUTING_TABLE`), `playbook-execution.mjs` | `skill-router.sh`, `route-resolver.mjs`, `execution-ledger.mjs` | `tests/*/playbook*.test.js` (8), `featurePlaybookTierLane.test.js` | 3.10.0 merges; rc.3 M4 | all | — | PARTIAL | Skills, lane and playbook ride on `routeSummary` beside the plan, not inside the versioned ExecutionPlan |
| Native ops in plan | `describeNativeCapability` `T/ukit/index/lib/native.mjs` (from cached `resolveNativeBackend` + handshake cache, no new probing); `buildExecutionPlan` adds `plan.native = {backend: native\|js-fallback, reason, ops, handshake}` | `route-task.mjs` `buildRouteSummary` (via `buildExecutionPlan`); hook path still builds no plan (see first row) | `tests/consistency/executionPlanNative.test.js` (4), `executionPlan.test.js` | this change (not published) | all (pure JS) | — | PARTIAL | Plan declares host capability per plan, not per step. `ops` is the full op list when resolved without a handshake (`handshake:false`); the hook path does not carry it |
| Parallel dispatch | `T/ukit/runtime/plan-dispatch.mjs:49,78`, `worktree-allocation.mjs` | `record-execution.mjs`, `handoff-model-guard.sh` (PreToolUse Agent/Task) | `tests/hooks/adaptiveDecompositionWiring.test.js`, `tests/scripts/parallelAgentsTimeout.test.js` | — | Claude Code. OMP via bridge | — | PARTIAL — in progress (agent) | M2 S2/S3: dispatch record (requested vs observed per worker) + escalation lease |
| Verification in plan | `planRequiredEvidence` `execution-contracts.mjs:162`, `verification-map.mjs` | `execution-ledger.mjs:4175`, `verification-guard-core.mjs` | `executionPlan.test.js`, `verificationGuardPlaybook.test.js` | rc.3 (`local-build` now requires verification) | all | — | PARTIAL | Hook-path plan has no version (see first row) |
| Mission continuation (executor) | `T/ukit/runtime/mission/plan.mjs:263` (`nextStep`), `:296` (`publishDecision`), `:311` (`reconcile`), `:157` (`standingOwnerStop`) | `restore.mjs:63` → `renderPlan` (`plan.mjs:353`, calls `nextStep`). Reached by `mission-capture.mjs` and `reinject-context.mjs` (hooks). CLI `src/cli/commands/mission.js:55-122` | `tests/mission/plan.test.js`, `plan-boundaries.test.js`, `continuity-restore.test.js`, `hooks.test.js` | rc.1 contract; live mission `M-mwpx7exq4f69` | Claude Code: hooks. Codex: CLI `mission capture/restore`. OMP: via the reinject runner | — | PARTIAL | No E2E proof (Journey D). `CONT` milestone still `in_progress` in the plan |

## 2. AI autonomy policy

| Capability | Canonical impl | Runtime consumer | Tests | Evidence | Platforms | Superseded | STATUS | Remaining gap |
|---|---|---|---|---|---|---|---|---|
| Observed-model telemetry (route) | `src/index/sessionHistoryExtractor.js:262` ≡ `T/ukit/index/session-history-extractor.mjs:265` | `skill-router.sh:4520`, `route-task.mjs:6761` (`effectiveModel`, else `UNKNOWN`) | `tests/orchestration/observedModel.test.js` (4) | rc.3 M2 S1, `4312275f` | Claude Code transcript. **OMP/Codex transcript shapes unverified** | extractor twin | PARTIAL | Not tested on OMP/Codex transcripts. No per-worker observed model (M2 S2) |
| Observed model in decisions | `src/decision/protocol.js:98-100` ≡ `unic-decision.mjs:121-124,1089` | `client.js:580` on the shadow path | `tests/decision/observedModel.test.js` | rc.3 M3, `ddc28b43` | gateway | twin | PARTIAL | Only reached when the shadow is enabled. Luna alias re-verify is recorded only in m0-notes (not found in repo) |
| Bounded escalation lease | `src/decision/lease.js` (decision lease only) | — | — | — | — | — | PARTIAL — in progress (agent) | M2 S3 model-escalation lease does not exist yet |
| Decision accept path | — | — | `tests/scripts/decisionPromptEvalHoldout3.test.js` (eval only) | eval files `.ukit/storage/sol-review/decision-eval-3541-reviewed.json` | — | — | PARTIAL — in progress (agent) | M3 S3. The held-out labels need owner review → the final receipt is **BLOCKED** on the owner |
| Requested-tier routing | `MODEL_TIER_BY_CONTRACT` `execution-contracts.mjs:73` | agents' `model:` field, `tier-lane.mjs` | `agentTierMirrorParity.test.js`, `ompOrchestratorModel.test.js` | 3.10.0 shipped | Claude Code, OMP (`modelRoles`) | — | COMPLETE | — |

## 3. Stop replacement

| Capability | Canonical impl | Runtime consumer | Tests | Evidence | Platforms | Superseded still present | STATUS | Remaining gap |
|---|---|---|---|---|---|---|---|---|
| No blocking Stop gate | `T/settings.json`: hook events contain no Stop, SubagentStop, TaskCompleted or TeammateIdle | host settings | `tests/contract/v4StopReplacement.test.js` (42 cases per WORKLOG) | rc.1 shipped (npm + tag + GH release) | Claude Code: verified via installed paths. OMP: contract test only. Codex: no hooks | `completion-gate.sh` shim (`exit 0`), `task-watchdog.sh` Stop branch (exit 0) | COMPLETE | Remove the shim one minor version after stable |
| Legacy hook removed from installs | `mergeHooks` `src/core/diffPlan.js:243`; `retireLegacyStopHooks` `src/core/retireLegacyStopHooks.js:55` | `runInstallPipeline.js:654`; `AUTO_PRUNE_OBSOLETE_PATHS` `:40` | `tests/core/stopRetirementMigration.test.js` (fixtures v3.0.12, v3.5.3, v3.10.4) | rc.1. Real npm 3.10.4 upgraded in place (stop-replacement doc §Hosts) | macOS. **Windows unverified** | — | COMPLETE | Windows migration run |
| Observer-only `session_stop` | OMP `:1390-1399` | OMP host | contract test | rc.1 | **live OMP binary not tested** | — | PARTIAL | Live OMP smoke |
| Owner STOP at operation boundary | `T/hooks/owner-stop-gate.mjs` (catch-all PreToolUse, settings.json:68); OMP `ownerStopBlocksStart` `:294,982` | Claude Code PreToolUse `.*`; OMP `tool_call` | `tests/hooks/ownerStopPreToolGate.test.js` (12), `ownerStopControl.test.js`, mission plan tests | rc.1 | Claude Code verified. OMP unit-level only | — | PARTIAL | `hookFailClosed=false`, and a slow read fails **open** (`owner-stop-gate.mjs:18,29`). Needs a decision or a test-backed rationale. No E2E (Journey D) |
| Dangerous ops guarded (file guard) | `T/hooks/protect-files.mjs:39,118,153` (FG-* rules) | settings.json:88,108,118 (Edit/Write/Agent/Bash chains); OMP list `:47,57,61` | `tests/hooks/protectFiles.test.js`, `protectFilesModuleStep.test.js` | rc.1, 3.10.4 in-proc (51→26 ms) | Claude Code. OMP via bridge. Codex: none (host sandbox) | `protect-files.sh` still shipped and still in OMP `FAIL_CLOSED_SCRIPTS` `:151` | PARTIAL | Journey F not run on a live host. Opaque interpreters uncovered (by design) |

## 4. Rust native core

| Capability | Canonical impl | Runtime consumer | Tests | Evidence | Platforms | Superseded | STATUS | Remaining gap |
|---|---|---|---|---|---|---|---|---|
| `discover` | `native/crates/ukit-core`; loader `T/ukit/index/lib/native.mjs:61,115` | `index-core.mjs:5778,5800` (installed `refresh-index`), `src/index/buildIndex.js:2658` | `tests/native/nativeAdoptionParity.test.js` | rc.2 bench 95→60 ms | see Platforms row | JS reference kept on purpose | COMPLETE (darwin-arm64) | Full consumer-path measurement (below) |
| `hash` | `native.mjs` `nativeHashFiles` | `index-core.mjs:963,1101,5784`; `buildIndex.js:849` | `tests/native/nativeHash.test.js` | rc.2 bench 56→39 ms | ″ | — | COMPLETE (darwin-arm64) | ″ |
| `grep` | `native.mjs` `nativeGrepFiles` | `index-core.mjs` (`scanContentLane`), `src/index/queryIndex.js` (re-export) | `tests/native/nativeGrep.test.js` | e2e query 267–310 → 208–228 ms, 0 output mismatches (v4-native-prebuilds "Measured end-to-end") | ″ | — | COMPLETE | darwin-arm64 measurement only |
| `strip` | `native.mjs:282` `nativeStripFiles` | installed `index-core.mjs` (`prepareNativeStrips`, `85c4de11`); `src/index/buildIndex.js` re-exports index-core | `tests/native/nativeStrip.test.js` | `a6bb69c4` (11.6x strip); e2e build 260→185 ms (§ v4-native-prebuilds "Measured end-to-end") | ″ | — | COMPLETE | darwin-arm64 measurement only |
| Measured full consumer path | `scripts/native/bench-e2e.mjs`, `scripts/native/bench-output.mjs` | build-index + query-index; `compressHookPayload` | — | Recorded in `docs/release/v4-native-prebuilds.md` (native ~25–30% faster on build/query, 0 mismatches; output compaction = measured exception, fixed in JS) | — | — | COMPLETE | RSS not measured for index bench; darwin-arm64 only |
| 8-target prebuilds, no compile for users | `prebuilds/` (8 dirs + manifest + SHA256SUMS); `installNativePrebuild` `src/native/prebuilds.js:72` | `runInstallPipeline.js:553` | `tests/native/prebuildsInstall/Packaging/Pipeline.test.js` | CI run 47597807615 (build), 47598875928 (win32-x64 parity); linux in containers; darwin-x64 under Rosetta | verified: darwin-arm64 (real host), linux ×4 (containers), darwin-x64 (Rosetta), win32-x64 (CI). **Unverified: win32-arm64 (never executed), real non-container Linux, real Intel Mac** | — | PARTIAL | rc.3 not published, so no user has the 7 new binaries. Execute win32-arm64. Journey J |
| Superseded code removed | — | — | — | `85c4de11`: `buildIndex.js` (67 lines) / `queryIndex.js` (12) re-export `index-core.mjs`; `routeResolver.js` (4) re-exports `route-resolver.mjs` | — | −5.4k duplicate lines | PARTIAL | Superseded `.sh` hooks still referenced by OMP bridge (§10) |

## 5. Project Intelligence

Helper: `T/ukit/index/project-intel.mjs`. Skill: `T/skills/project-intelligence/SKILL.md`. Runtime consumer = the skill instructs the model to run the helper. There is no `ukit` CLI subcommand (`src/cli/commands/intel.js` is technical-intelligence, a different feature). Tests: `tests/index/projectIntel.test.js` (34), `tests/*/projectIntelligenceRouting.test.js`. Evidence: 3.10.0 shipped, 3.10.3 out-dir containment.

| Capability | Impl (file:line) | STATUS | Remaining gap |
|---|---|---|---|
| Discovery (`collect`) | `:241`, `listFiles :102` | COMPLETE | — |
| Snapshots (immutable, exclusive create) | `snapshot :378` | COMPLETE | — |
| Incremental update | `planUpdate` (plans affected sections; the model rewrites them) + `collect({previous})` / `refresh <facts.json>`: unchanged components (same evidenceHash) reused, not recomputed | COMPLETE | Tests `projectIntelIdentity.test.js` (reuse marker survives, result equals full rebuild). Caveat: file hashing still re-reads every file (stat-level skip not implemented); reuse is at component level. Prose sections remain model-rewritten |
| Stable component identity | `withEvidence` adds `contentFingerprint` / `structureFingerprint` (path-independent); `matchComponents` matches by id, path, then unique content, then unique structure fingerprint | COMPLETE | Tests: moved dir keeps identity (`method: content`), moved+edited via `structure`, ambiguous copies not force-matched. Caveat: new ids are still path slugs for components never matched; single-file components and renames that change both layout and content fall back to token similarity |
| Semantic diff | `semanticDiff` (exported; also `compareDocs` step `.semantic`): components added/removed/moved/changed, dependency add/remove/version change, entry-point (public surface) add/remove; sorted, deterministic | PARTIAL | Tested (determinism, empty diff, moved/changed). Gap: public symbols are entry points only, not per-function exports; behavior-level meaning is still model-judged |
| Evidence refs | `extractRefs :332`, `validate :456`, `:509` | COMPLETE | — |
| UNKNOWN markers | `EVIDENCE_STATUSES :29` (`unknown`, `hypothesis`…) | PARTIAL | Status vocabulary is not finalized by the owner (STATUS rc.3: "PI state vocabulary (owner)") → BLOCKED on owner for v4 states |
| Redaction | `:388-400` fail-closed, `--redact` | COMPLETE | — |
| AI handoff export | `--mode export` + `--redact` (SKILL.md:17,44) | COMPLETE | `projectIntelExport.test.js`: fixture with .env, token config, PEM key; fail-closed without `--redact` (code 4); export contains none of the literal fake values; written under `docs/project-intelligence/`, which `npm pack --dry-run` does not list (`package.json` `files` has no such path). Fixed in this change: the template `sensitive-value-scanner.mjs` lacked the whole-PEM-block pattern, so redaction left the key body (now matches `src/core/sensitiveValueScanner.js`). Caveat: redaction is pattern-based (vendor-format tokens, PEM, assignments), not a guarantee for arbitrary secrets in prose |
| Versioned status model | `schema_version` `:411`, `COMPAT_SCHEMAS = {'1.0'}` `:30`; snapshot status complete/partial/inconsistent `:407` | BLOCKED | v4 PI states need the owner's vocabulary decision |

## 6. Skills, lanes, playbooks, UI/UX, managed vs user

| Capability | Impl | Runtime consumer | Tests | Evidence | STATUS | Remaining gap |
|---|---|---|---|---|---|---|
| Managed playbook defaults vs owner overrides | `src/core/userPlaybookRefresh.js:19`, `userPlaybooks.js` | `runInstallPipeline.js:392` | `tests/core/userLayerPlaybookRefresh.test.js` (6), `userPlaybooks.test.js` | rc.3 M4, `a63c68ef` (not published) | PARTIAL | Not shipped. Seed-once masking fixed only for unedited files. No versioned defaults manifest |
| Executable playbooks | `T/ukit/runtime/playbook-execution.mjs:107-151` | `execution-ledger.mjs` | `playbookEvidence/Completeness/JournalReplay/StepMapDrift.test.js` | 3.10.0 | PARTIAL | Only feature steps are executable (`activeFeatureSteps`). Other playbooks are text |
| Skill audit + tombstones | `src/skill/auditSkill.js`, `scripts/skill/audit-skill.mjs` (pressure-test scaffolding); release gate: `scripts/release/audit-template-skills.mjs` (phase "Skill audit" in `release-steps.mjs`: frontmatter, name=dir, unique names, non-empty trigger, referenced files exist) | `verify-release.mjs` via `release-steps.mjs` | `tests/scripts/skill/auditSkill.test.js`, `tests/scripts/releaseSkillAudit.test.js` | 3.10.0 (3 skill merges) | PARTIAL | Release-gate skill audit DONE. Still: no skill tombstone mechanism (tombstones exist only for memory, `src/core/memory/*`). Merged/removed skills are not tracked on update |
| Lanes (subagent tiers) | `tier-lane.mjs`, agents `T/agents/*.md` | `skill-router.sh` | `agentTierMirrorParity.test.js`, `delegationOrderRouting.test.js` | 3.10.0 | COMPLETE | — |
| UI/UX audit | `T/ukit/uiux/*.mjs` (`audit-script.mjs`, `verify.mjs`, CDP) | `/ukit:uiux` skill → helper | `tests/uiux/*` (11 files) | 3.9.0 shipped, `docs/research/UIUX_EVAL.md` | COMPLETE | — |
| Managed vs user file separation (sha256) | `pruneObsoleteManagedPaths` `runInstallPipeline.js:206,671`; managed hashes | install/update pipeline | `tests/core/pruneHashGate.test.js` (4), `installManagedHashes.test.js` | rc.3 M5 S1/S2, `602ec61c` (not published) | PARTIAL | Not shipped. Older installs without hashes keep obsolete files (warn only) |

## 7. v3 → v4 migration via `ukit update`

| Capability | Impl | Tests | Evidence | STATUS | Remaining gap |
|---|---|---|---|---|---|
| Upgrade from real published v3 via old CLI updater | `src/core/update.js`, `runInstallPipeline.js`; v3 updater runs `npm install -g @ngockhoale/ukit`, redirected with `npm_config_@ngockhoale:registry` to a local static registry serving the `npm pack` candidate | `scripts/e2e/real-v3-upgrade.mjs`, `tests/e2e/realV3Upgrade.test.js` (opt-in `UKIT_E2E_NETWORK=1`) | 2026-12-06: real npm 3.10.4 installed in isolated HOME/prefix/cache, old `ukit install`, owner edits, old `ukit update` -> 4.0.0-rc.3: 19 checks PASS (candidate version, custom skill + config toggle preserved, no legacy Stop hook, `ukit doctor` clean, 2nd update no-op, real HOME untouched) | COMPLETE (darwin-arm64 only) | Root CLAUDE.md/AGENTS.md are now `managed_template` (section merge, `tests/integration/rootInstructionMerge.test.js`, 12): owner-added sections stay in place, UKit sections refresh, replaced file is backed up; the e2e script now hard-asserts in-place retention (re-run 2026-12-06 after the fix: 20/20 PASS incl. in-place retention, darwin-arm64). Owner edits inside a UKit-managed section are kept (not overwritten); a v3 file with no baseline gets UKit-keyed sections refreshed (backup kept). No Windows/Linux. Local-registry redirect, not the public registry |
| Provenance | `install.json` sha256 per managed file | `installManagedHashes.test.js` | rc.3 | PARTIAL | Package provenance/integrity of the updater source is not checked (`updateSafety.js:20` pins only) |
| Staging / journal / rollback | — (only `.ukit-v4-backup` and pre-prune backups; `updateSafety.js` prints a pin command, "never claims a full rollback") | — | — | PARTIAL — in progress (agent) | M5 S3–S5: tombstones, journal, schema |
| Interrupted update | `installJournal.js` fault seam `UKIT_TEST_FAULT_AT=<checkpoint>` | `tests/integration/interruptedUpdate.test.js` (8: kill at intent/apply/prune/pruneIntent/pruneDone/complete + triple kill; resume equals uninterrupted run, user files/hooks untouched, journal cleared) | worktree commit (not published); fixed: resumed run dropped already-written files from install.json | COMPLETE (pipeline level) | Kill is an injected throw, not a real SIGKILL of the CLI process; no Windows |
| Idempotent | `mergeHooks`, `retireLegacyStopHooks` re-run | `stopRetirementMigration.test.js`, `tests/core/update.test.js` | rc.1 | COMPLETE | — |
| Windows | `scripts/e2e/real-v3-upgrade.mjs` (npm via shell on win32), doctor exec-bit check skipped on win32 (`src/core/projectImportant.js`) | cross-platform-ci step "Real v3 -> candidate upgrade via old updater" | CI run 47624021432 (windows-latest + windows-11-arm green) | `44686a6f` | COMPLETE | — |
| Mixed v3/v4 | `runInstallPipeline.js`, `mergeSettingsJson`, `retireLegacyStopHooks` | `tests/integration/mixedV3V4Update.test.js` (3: v4 install.json + v3 Stop settings/hook file; v3 install.json + v4 files; idempotent re-update) | worktree commit (not published) | COMPLETE (fixtures) | Synthetic mixed states, not real published tarballs |

## 8. Test / performance engineering

| Capability | Impl | Consumer | Tests | Evidence | STATUS | Gap |
|---|---|---|---|---|---|---|
| Test resource controller | `T/ukit/index/test-batches.mjs:25-52` | CLAUDE.md rules, `release:verify` | `tests/scripts/testBatches*.test.js` (7) | 3.x | PARTIAL | TRC is `unknown` in the plan. Oversized files remain (plan note) |
| Release test-design audit | `yarn test:audit-cycle` | `verify-release.mjs` | `tests/scripts/releaseTestAuditStep.test.js` | rc.3, `130ea675` | PARTIAL | Not shipped (rc.3 unpublished) |
| Hook perf in-proc | `hooks/*.mjs` in-proc steps | `hook-chain-runner.mjs` | parity tests per hook | 3.10.2–3.10.4 shipped (p50 numbers) | COMPLETE | `.sh` twins still shipped for OMP/CLI (see §10) |
| Cross-platform CI | `.github/workflows/cross-platform-ci.yml` (manual only, by policy) | — | — | run 47624021432: 5/5 green (windows-latest, windows-11-arm, macos-latest, ubuntu-latest, ubuntu-24.04-arm) incl. real v3 upgrade | COMPLETE | Manual trigger is the owner policy |

## 9. E2E journeys A–K

Harness: `tests/e2e/journeys/` (`_harness.js` + `journeysAtoD/EtoH/ItoK.test.js`, 19 cases). Each case runs the real `bin/ukit` and the installed hook commands (read from the installed `settings.json`) in a temp project with an isolated HOME, cleaned in `afterEach`. Offline only; host-live and published-artifact runs remain open (per-row notes). `tests/security/e2e*.test.js` covers `/ukit:security` separately.

| Journey | Existing partial evidence | STATUS |
|---|---|---|
| A fresh install + routing | `journeysAtoD.test.js` (install, idempotent re-install, installed router answers NL prompt) + `installPipeline.test.js` | PARTIAL (automated on Claude Code layout; Codex/OMP installs not driven) |
| B advisor + parallel workers | `journeysAtoD.test.js` (advisor CLI, Agent/Task hook chain installed) + `solReview*.test.js`, `parallelAgentsTimeout.test.js` | PARTIAL (no live advisor / real parallel workers; M2 S2 in progress) |
| C background job reconciliation | `journeysAtoD.test.js` (CLI plan set, job start, reconcile mismatch, job end) | PARTIAL (CLI-level; no real host background job) |
| D owner STOP / resume | `journeysAtoD.test.js` (installed PreToolUse gate blocks/lifts, mission restore) + `ownerStopPreToolGate.test.js` | PARTIAL (installed hook chain, no live host) |
| E turn end not gated | `journeysEtoH.test.js` (installed settings, legacy gate neutral) + `v4StopReplacement.test.js` | PARTIAL (OMP live missing) |
| F protected-file op rejected | `journeysEtoH.test.js` (installed Edit/Write + Bash chains deny `.env`, `rm -rf`) + `protectFiles.test.js` | PARTIAL (installed hook chain, no live host) |
| G Rust op in installed runtime | `journeysEtoH.test.js`: installed project resolves the binary and runs `hash` through the installed loader; `UKIT_NATIVE=off` index still answers | PARTIAL (darwin-arm64 run here; discover/grep/strip not each driven) |
| H PI generate/snapshot/update/diff | `journeysEtoH.test.js` (installed helper collect + refresh, error exits) + `projectIntel.test.js` | PARTIAL (snapshot/compare not in the journey) |
| I v3 → v4 upgrade | `journeysItoK.test.js` (reinstall over legacy Stop) + automated: real 3.10.4 -> rc.3 via old updater (`scripts/e2e/real-v3-upgrade.mjs`, 2026-12-06) | COMPLETE (darwin-arm64; CLAUDE.md in-place retention fixed via managed_template, §7) |
| J native smoke per platform | `journeysItoK.test.js` (host-platform manifest + loader resolve) + §4 qualification | PARTIAL (host platform only; win32-arm64 never run) |
| K release + post-publish | `journeysItoK.test.js` drives `verify-release.mjs --post-publish` against a stub `npm` (parity pass, lag fail). **rc.3 never published** | PARTIAL (mechanism proven offline; NOT_STARTED for the real rc.3/stable publish) |

## 10. Consolidation (M0/M1) and release (M7)

| Capability | Evidence | STATUS | Gap |
|---|---|---|---|
| src twins → re-exports | `src/index/{tierSelection,crossCheckMatrix,reviewPolicy,fixLoopEscalation}.js`, `src/core/executionContracts.js` re-export (`a87b2df2`) | PARTIAL | `routeResolver.js` (935 lines) vs `route-resolver.mjs` (961) is still a hand-kept twin → **in progress (agent)**. Also `taskRouting.js`/`route-task.mjs`, `buildIndex.js`/`index-core.mjs`, `queryIndex.js`, the decision twins |
| lane-signals single source | `lane-signals.mjs` used by `taskRouting.js`, `route-task.mjs`, `skill-router.sh` | COMPLETE | — |
| Superseded `.sh` hooks | `protect-files.sh`, `pre-edit-backup.sh`, `stale-spec-guard.sh`, `verification-guard.sh`, `auto-allow-bash.sh`, `context-hardcap-gate.sh`, `block-dangerous.sh`: not in `settings.json`, but still referenced by OMP bridge `:151-185` and by the CLI | PARTIAL | Move OMP to the `.mjs` steps, then retire the `.sh` files |
| M0 Rust capability built + packaged + installed + invoked | rc.2/rc.3 pipeline | PARTIAL | Packaged/installed in rc.2 for darwin-arm64 only. rc.3 unpublished |
| M7 multi-package release (platform pkgs → next → isolated updater test → latest → verify) | Decision: keep embedded single package (`v4-native-prebuilds.md` "Distribution decision"). `scripts/release/staged-release{,-core}.mjs` (`yarn release:staged`), `tests/release/stagedRelease.test.js` (10 stubbed-npm tests) | PARTIAL | Never run against the real registry (next publish, isolated install from next, promote, post-publish). Real-v3 updater e2e is a separate pre-publish step, not chained to the registry |

## Status counts (capability rows in §1–§10, journeys counted individually)

| STATUS | Count |
|---|---|
| COMPLETE | 15 |
| PARTIAL | 47 (5 of them "in progress (agent)") |
| UNKNOWN | 1 |
| BLOCKED | 1 (PI versioned status model; also the M3 receipt sub-item on owner label review) |
| NOT_STARTED | 5 |

## Remaining work to Stable (prioritized waves)

**Wave 0 — Restore release truth (now).**
1. Ship rc.3 or correct STATUS. Steps: tag `v4.0.0-rc.3` → GitHub Release → `npm publish` (gates: `yarn release:verify` PASS + independent review APPROVED). Files: `docs/STATUS.md:3`, the release scripts.
   Acceptance: `node scripts/release/verify-release.mjs --post-publish` PASS; npm `latest` = tag = `package.json`.

**Wave 1 — Finish in-flight agent work and integrate it.**
2. M2 S2/S3: dispatch record + escalation lease. Files: `T/ukit/runtime/plan-dispatch.mjs`, `tier-lane.mjs`, `record-execution.mjs`, OMP bridge.
   Acceptance: per-worker requested vs observed model (UNKNOWN when absent); lease expiry test; OMP replay test.
3. M3 S3 accept path. Files: `src/decision/runtimeDecide.js` ≡ `unic-decision.mjs`, `route-task.mjs`.
   Acceptance: deterministic-first; never overrides STOP or safety; held-out receipt with observed model + `contractVersion`. **Owner must review the held-out labels.**
4. M5 S3–S5: tombstones, journal + rollback, install schema. Files: `src/core/runInstallPipeline.js`, `update.js`, `applyPlan.js`.
   Acceptance: interrupted-update kill/resume test; rollback restores byte-identical files; mixed v3/v4 fixture; re-run is a no-op.
5. M0: make `src/index/routeResolver.js` a re-export. Acceptance: `executionContractSingleSource`-style drift test passes; src/template diff is empty.

**Wave 2 — Close plan and runtime integration gaps.**
6. Hook-path ExecutionPlan. File: `T/hooks/skill-router.sh:3242`; generate `buildExecutionPlan` into the generated block.
   Acceptance: a hook-created route persists `planVersion: 1`; the `reinject-context.mjs:147` path is taken; a test drives the real hook.
7. Owner STOP fail-open decision. File: `T/hooks/owner-stop-gate.mjs:18,29`.
   Acceptance: either fail-closed on timeout, or a documented rationale plus a test for the slow-store case. OMP parity.
8. Native `strip` in the installed runtime. File: `T/ukit/index/lib/index-core.mjs` (mirror of `buildIndex.js:364`).
   Acceptance: parity vs `UKIT_NATIVE=0`; run `bench-e2e.mjs` and record the full consumer path in `docs/release/v4-native-prebuilds.md`.
9. Skill tombstones + skill audit in the release gate. Files: `src/core/runInstallPipeline.js` (retired-skill prune), `scripts/release/verify-release.mjs`.
   Acceptance: a merged skill is removed on update only if unmodified; the audit runs in `release:verify`.
10. Retire superseded `.sh` hooks. Files: OMP bridge `:151-185`, `T/hooks/*.sh`.
    Acceptance: the OMP chain uses the `.mjs` steps; `hookChainConsolidation.test.js` passes; packed artifact shrinks.

**Wave 3 — Project Intelligence v4 (needs owner input).**
11. Owner decides the PI state vocabulary. Then: a versioned status model (`COMPAT_SCHEMAS` 1.1), stable component IDs that survive a rename (content/anchor-based), and a portable export test.
    Files: `T/ukit/index/project-intel.mjs`, `tests/index/projectIntel.test.js`. Acceptance: rename keeps the ID; export is redacted, self-contained and validates.

**Wave 4 — Platform and E2E proof.**
12. Execute win32-arm64 (real or emulated runner). Run the update/migration suite on Windows. Run a real non-container Linux host and a live OMP binary.
    Acceptance: recorded run IDs in `docs/release/v4-native-prebuilds.md` and `v4-stop-replacement.md`.
13. E2E harness for journeys A–K: a new `tests/e2e/` with isolated temp projects. Covers installed CLI + hooks, Journey I from a real published v3 tarball, Journey G with the installed binary, Journey K post-publish.
    Acceptance: one script per journey, run through `test-batches.mjs run`; PASS recorded in WORKLOG.

**Wave 5 — M7 multi-package release → Stable.**
14. Platform packages (optionalDependencies) or a justified decision to keep embedded prebuilds. Publish to the `next` dist-tag, run an isolated updater test from a real v3, promote to `latest`, then post-publish verify.
    Files: `package.json`, `scripts/release/*`, `.github/workflows/native-prebuilds.yml`. Acceptance: Journey K PASS on the 4.0.0 candidate; three-way version parity.
