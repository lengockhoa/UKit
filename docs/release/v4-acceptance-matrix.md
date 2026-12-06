# UKit v4 — Stable Acceptance Matrix

Audit date 2026-12-06 · re-audited against source at HEAD `d3de8377` (branch `fix/uiux-3.9.2`) · `package.json` = `4.0.0` (shipped, tag `v4.0.0` at `cf3a5654`).
Inputs: `.ukit/storage/mission/plan-input/v4-plan.json` (M0–M7, CONT, PI, TRC), `docs/release/v4-stop-replacement.md`,
`docs/release/v4-native-prebuilds.md`, `CHANGELOG.md` 4.0.0-rc.1..rc.3, `docs/STATUS.md`, `docs/WORKLOG.md` lines 2-4, and source grep.

**Rules used.** COMPLETE = canonical code + a runtime consumer reached from a host hook, CLI or install pipeline (checked by grep, not by test imports) + tests + recorded evidence.
Any one missing → PARTIAL. No implementation → NOT_STARTED. Not verifiable from repo → UNKNOWN. Needs owner/external action → BLOCKED.
Rows that worktree agents are working on right now are marked **PARTIAL — in progress (agent)**. File existence alone never counts.
Paths: `T/` = `template_project/.claude/`, `OMP` = `template_project/.omp/hooks/pre/ukit-bridge.js`.

## 0. Release state

| Source | Value observed 2026-12-06 (re-audit) |
|---|---|
| `package.json` | `4.0.0` |
| `npm view @ngockhoale/ukit dist-tags` | `latest: 4.0.0`, `next: 4.0.0` |
| git tags | `v4.0.0-rc.1`, `v4.0.0-rc.2`, `v4.0.0-rc.3`, `v4.0.0` (at `cf3a5654`) |
| `gh release list` | `4.0.0 Stable` = Latest; rc.1/rc.2 prereleases |
| `node scripts/release/verify-release.mjs --post-publish` | PASS (package.json = npm registry = 4.0.0), re-run during this audit |

Everything merged up to `cf3a5654` shipped in 4.0.0 via the staged release (§10 M7). Earlier "not shipped (rc.3 unpublished)" notes are obsolete.
Commits after `cf3a5654` are docs-only (`d3de8377`).

**Open-row classes** (used in the Remaining-gap column): **[owner-only]** needs an owner decision · **[live host/hardware]** needs a live Claude Code/OMP/Codex session, live gateway, or real non-container Linux / Intel Mac · **[engineering gap]** needs code in this repo.

## 1. Canonical ExecutionPlan

| Capability | Canonical impl | Runtime consumer (grep-verified) | Tests | Evidence | Platforms | Superseded code still present | STATUS | Remaining gap |
|---|---|---|---|---|---|---|---|---|
| ExecutionPlan schema + `planVersion` | `T/ukit/index/execution-contracts.mjs:15,158,162`; `buildExecutionPlan` `T/ukit/index/route-resolver.mjs:541` | `route-task.mjs:4535` (CLI/helper), `execution-ledger.mjs:4175`, `reinject-context.mjs:147` | `tests/consistency/executionPlan.test.js`, `executionContractSingleSource.test.js`, `executionContractSync.test.js`, `tests/hooks/reinjectPlanEvidence.test.js` | WORKLOG 2026-12-06 rc.3 M1; commits `925af825`, `49c60954`, `266f1ccb` | Node, all OS (pure JS) | (fixed e3a9e0da) The hook path previously built no plan. `skill-router.sh:3242` builds `applyTaskSemantics(buildExecutionContract())` without `planVersion`. `EXECUTION_PLAN_VERSION` is declared at `:1408` and never used. The generated block covers contracts only, not `buildExecutionPlan` | COMPLETE | Hook path now persists the canonical `buildExecutionPlan` output (`skill-router.sh` buildRouteSummary → route-resolver; inline fallback still stamped with planVersion), so reinject uses the plan. Tests: `skillRouterAcceptPlanVersion.test.js`, `reinjectPlanEvidence.test.js` (real hook → reinject), pre-M1 state fallback kept. Commit e3a9e0da |
| Goal interpretation / classification | `classifyTaskSemantics` + `applyTaskSemantics` (route-resolver.mjs, skill-router.sh:1230 generated engine) | `skill-router.sh` (UserPromptSubmit, PreToolUse) · OMP `before_agent_start` | `tests/hooks/skillRouterHook.test.js`, `tests/core/skillAccuracy.test.js` | 3.5.x routing fixes (STATUS history) | Claude Code: hook. OMP: bridge. Codex: helper only (no hooks) | 3 copies of the classifier (`taskRouting.js`, `route-task.mjs`, `skill-router.sh`), kept in sync by parity tests | COMPLETE | One implementation in `publication-intent.mjs` (hook imports it, src/route-resolver re-export); result stored as `plan.goal` in planVersion 2 (`executionPlanV2.test.js` asserts a single `function classifyTaskSemantics(`) — 4.0.1 |
| Tier selection | `T/ukit/index/tier-selection.mjs:95`, `tier-lane.mjs:27,160` | `skill-router.sh:1625`, `route-task.mjs` | `tests/orchestration/mainTierLane.test.js`, `tierRiskIndependence.test.js`, `tierSelectionParity.test.js`, `tierSelection.test.js` | 3.10.0 shipped (Opus executor 11/25→0/25) | all | `src/index/tierSelection.js` is now a re-export (`a87b2df2`) | COMPLETE | — (requested side only; observed side is row M2) |
| UNIC Decision in plan | `src/decision/*`, `T/ukit/index/unic-decision.mjs` | `route-task.mjs --decision-shadow` child; `skill-router.sh:1771`, gated by `decisionPlane.routeShadow.enabled` (default off) | `tests/decision/*` (observedModel, decisionPlane, failure matrix) | rc.3 M3 S1/S2 | gateway only | twin `src/decision/protocol.js` ≡ `unic-decision.mjs` | COMPLETE | `plan.decision` (planVersion 2) mirrors `decisionPlane.accept` via `stampPlanRouting` (route-task.mjs + skill-router.sh); null when the default-off plane is not engaged (`executionPlanV2.test.js`) — 4.0.1 |
| Lanes / playbooks / skills in plan | `playbook-registry.mjs:187` (`PLAYBOOK_ROUTING_TABLE`), `playbook-execution.mjs` | `skill-router.sh`, `route-resolver.mjs`, `execution-ledger.mjs` | `tests/*/playbook*.test.js` (8), `featurePlaybookTierLane.test.js` | 3.10.0 merges; rc.3 M4 | all | — | COMPLETE | `plan.routing = {skills, lane, playbook}` inside the versioned plan (planVersion 2); `routeSummary` keeps its fields for older readers; readers accept v1+v2 (`SUPPORTED_PLAN_VERSIONS`) — 4.0.1 |
| Native ops in plan | `describeNativeCapability` `T/ukit/index/lib/native.mjs` (from cached `resolveNativeBackend` + handshake cache, no new probing); `buildExecutionPlan` adds `plan.native = {backend: native\|js-fallback, reason, ops, handshake}` | `route-task.mjs` `buildRouteSummary` (via `buildExecutionPlan`); hook path persists the same plan (e3a9e0da) | `tests/consistency/executionPlanNative.test.js` (4), `executionPlan.test.js` | shipped in 4.0.0 | all (pure JS) | — | PARTIAL | **[engineering gap]** Plan declares host capability per plan, not per step. `ops` is the full op list when resolved without a handshake (`handshake:false`). Hook path now carries `plan.native` (e3a9e0da) |
| Parallel dispatch | `T/ukit/runtime/plan-dispatch.mjs:49,78`, `worktree-allocation.mjs`; dispatch record `T/ukit/runtime/dispatch-record.mjs:19,36,59` (M2 S2) | `record-execution.mjs`, `handoff-model-guard.sh` (PreToolUse Agent/Task); dispatch rows written from `skill-router.sh:4643` (hook) and `route-task.mjs:7145` (helper) | `tests/hooks/adaptiveDecompositionWiring.test.js`, `tests/scripts/parallelAgentsTimeout.test.js`, `tests/orchestration/dispatchRecord.test.js` (5, pass 2026-12-06) | `6ef794fa`, shipped in 4.0.0 | Claude Code. OMP via bridge (runs `skill-router.sh`) | — | PARTIAL | **[engineering gap]** Requested tier/lane/effort is recorded per dispatch, but 4.0.1: `recordWorkerObservedModel` writes each worker's own model from `<session>/subagents/agent-<id>.jsonl` via `buildObservedRecord` on the Agent/Task PostToolUse handback, `UNKNOWN` when unobservable (`workerObservedModel.test.js`). **[engineering gap]** concurrent dispatches in one turn share the router request key (last row wins); OMP async results carry no agent id (UNKNOWN). No OMP replay test. **[live host]** real parallel workers not run |
| Verification in plan | `planRequiredEvidence` `execution-contracts.mjs:162`, `verification-map.mjs` | `execution-ledger.mjs:4175`, `verification-guard-core.mjs` | `executionPlan.test.js`, `verificationGuardPlaybook.test.js` | rc.3 (`local-build` now requires verification) | all | — | COMPLETE | Hook-path plan is versioned and carries verification evidence (e3a9e0da; `reinjectPlanEvidence.test.js`) |
| Mission continuation (executor) | `T/ukit/runtime/mission/plan.mjs:263` (`nextStep`), `:296` (`publishDecision`), `:311` (`reconcile`), `:157` (`standingOwnerStop`) | `restore.mjs:63` → `renderPlan` (`plan.mjs:353`, calls `nextStep`). Reached by `mission-capture.mjs` and `reinject-context.mjs` (hooks). CLI `src/cli/commands/mission.js:55-122` | `tests/mission/plan.test.js`, `plan-boundaries.test.js`, `continuity-restore.test.js`, `hooks.test.js` | rc.1 contract; live mission `M-mwpx7exq4f69` | Claude Code: hooks. Codex: CLI `mission capture/restore`. OMP: via the reinject runner | — | PARTIAL | **[live host]** No E2E proof (Journey D). `CONT` milestone still `in_progress` in the plan |

## 2. AI autonomy policy

| Capability | Canonical impl | Runtime consumer | Tests | Evidence | Platforms | Superseded | STATUS | Remaining gap |
|---|---|---|---|---|---|---|---|---|
| Observed-model telemetry (route) | `src/index/sessionHistoryExtractor.js:262` ≡ `T/ukit/index/session-history-extractor.mjs:265` | `skill-router.sh:4520`, `route-task.mjs:6761` (`effectiveModel`, else `UNKNOWN`) | `tests/orchestration/observedModel.test.js` (4) | rc.3 M2 S1, `4312275f` | Claude Code transcript. **OMP/Codex transcript shapes unverified** | extractor twin | PARTIAL | **[live host]** Not tested on real OMP/Codex transcripts. **[engineering gap]** No per-worker observed model (see Parallel dispatch) |
| Observed model in decisions | `src/decision/protocol.js:98-100` ≡ `unic-decision.mjs:121-124,1089` | `client.js:580` on the shadow path | `tests/decision/observedModel.test.js` | rc.3 M3, `ddc28b43` | gateway | twin | PARTIAL | **[live host]** Only reached when the shadow is enabled. Luna alias re-verify is recorded only in m0-notes (not found in repo) |
| Bounded escalation lease | `T/ukit/index/fix-loop-escalation.mjs:93-119` (`grantEscalationLease`/`consumeEscalationLease`/`expireEscalationLease`, on shipped `decision-lease.mjs`); config `src/core/runtimeConfig.js:497-498` (`leaseAttempts: 3`, `leaseTtlMs: 30 min`), seeded in `template_project/ukit/storage/config.json` | `applyFixLoopEscalation` (`fix-loop-escalation.mjs:323,468`) called from `route-task.mjs:1637,3024` | `tests/orchestration/escalationLease.test.js` (8), `tests/core/runtimeConfigEscalationLease.test.js` (3) — 11 pass 2026-12-06 | `6ef794fa`, `a4e41728`, shipped in 4.0.0 | all (pure JS) | `src/decision/lease.js` is a re-export | COMPLETE | Caveat: fix-loop escalation (and so the lease) runs on the `route-task.mjs` helper path; `skill-router.sh` has no fix-loop escalation of its own |
| Decision accept path | `T/ukit/index/decision-accept.mjs:17,48` (pure policy), `decision-accept-route.mjs`; `src/decision/accept.js` re-export | `route-task.mjs:12-13`, `skill-router.sh:1602-1610`; default off (`decisionPlane.accept.enabled` + canary/default stage required) | `tests/decision/acceptPath.test.js` (22, pass 2026-12-06), `tests/scripts/decisionPromptEvalHoldout3.test.js` (eval) | `aeb32bd3`, shipped in 4.0.0; eval `.ukit/storage/sol-review/decision-eval-3541-reviewed.json` | gateway | — | PARTIAL | **[owner-only]** Mechanism shipped default-off. Held-out labels need owner review before a final receipt / enabling accept → receipt **BLOCKED** on the owner |
| Requested-tier routing | `MODEL_TIER_BY_CONTRACT` `execution-contracts.mjs:73` | agents' `model:` field, `tier-lane.mjs` | `agentTierMirrorParity.test.js`, `ompOrchestratorModel.test.js` | 3.10.0 shipped | Claude Code, OMP (`modelRoles`) | — | COMPLETE | — |

## 3. Stop replacement

| Capability | Canonical impl | Runtime consumer | Tests | Evidence | Platforms | Superseded still present | STATUS | Remaining gap |
|---|---|---|---|---|---|---|---|---|
| No blocking Stop gate | `T/settings.json`: hook events contain no Stop, SubagentStop, TaskCompleted or TeammateIdle | host settings | `tests/contract/v4StopReplacement.test.js` (42 cases per WORKLOG) | rc.1 shipped (npm + tag + GH release) | Claude Code: verified via installed paths. OMP: contract test only. Codex: no hooks | `completion-gate.sh` shim (`exit 0`), `task-watchdog.sh` Stop branch (exit 0) | COMPLETE | Remove the shim one minor version after stable |
| Legacy hook removed from installs | `mergeHooks` `src/core/diffPlan.js:243`; `retireLegacyStopHooks` `src/core/retireLegacyStopHooks.js:55` | `runInstallPipeline.js:654`; `AUTO_PRUNE_OBSOLETE_PATHS` `:40` | `tests/core/stopRetirementMigration.test.js` (fixtures v3.0.12, v3.5.3, v3.10.4) | rc.1. Real npm 3.10.4 upgraded in place (stop-replacement doc §Hosts) | macOS. **Windows unverified** | — | COMPLETE | Windows migration run |
| Observer-only `session_stop` | OMP `:1390-1399` | OMP host | contract test | rc.1 | **live OMP binary not tested** | — | PARTIAL | **[live host]** Live OMP smoke |
| Owner STOP at operation boundary | `T/hooks/owner-stop-gate.mjs` (catch-all PreToolUse, settings.json:68); OMP `ownerStopBlocksStart` `:294,982` | Claude Code PreToolUse `.*`; OMP `tool_call` | `tests/hooks/ownerStopPreToolGate.test.js` (12), `ownerStopControl.test.js`, mission plan tests | rc.1 | Claude Code verified. OMP unit-level only | — | PARTIAL | **[live host/hardware]** Decision taken (37122451): not in FAIL_CLOSED_SCRIPTS (would wedge sessions with no STOP); the gate itself fails closed when a STOP state exists or is unreadable on a slow/throwing read, and allows when no state exists. Tests: `ownerStopPreToolGate.test.js` (+5 slow/erroring-read cases). Remaining: no live-host E2E (Journey D) |
| Dangerous ops guarded (file guard) | `T/hooks/protect-files.mjs:39,118,153` (FG-* rules) | settings.json:88,108,118 (Edit/Write/Agent/Bash chains); OMP list `:47,57,61` | `tests/hooks/protectFiles.test.js`, `protectFilesModuleStep.test.js` | rc.1, 3.10.4 in-proc (51→26 ms) | Claude Code. OMP via bridge. Codex: none (host sandbox) | — (`protect-files.sh` removed; OMP bridge runs `protect-files.mjs` `:47,57,61`) | PARTIAL | **[live host]** Journey F not run on a live host. Opaque interpreters uncovered (by design) |

## 4. Rust native core

| Capability | Canonical impl | Runtime consumer | Tests | Evidence | Platforms | Superseded | STATUS | Remaining gap |
|---|---|---|---|---|---|---|---|---|
| `discover` | `native/crates/ukit-core`; loader `T/ukit/index/lib/native.mjs:61,115` | `index-core.mjs:5778,5800` (installed `refresh-index`), `src/index/buildIndex.js:2658` | `tests/native/nativeAdoptionParity.test.js` | rc.2 bench 95→60 ms | see Platforms row | JS reference kept on purpose | COMPLETE (darwin-arm64) | Full consumer-path measurement (below) |
| `hash` | `native.mjs` `nativeHashFiles` | `index-core.mjs:963,1101,5784`; `buildIndex.js:849` | `tests/native/nativeHash.test.js` | rc.2 bench 56→39 ms | ″ | — | COMPLETE (darwin-arm64) | ″ |
| `grep` | `native.mjs` `nativeGrepFiles` | `index-core.mjs` (`scanContentLane`), `src/index/queryIndex.js` (re-export) | `tests/native/nativeGrep.test.js` | e2e query 267–310 → 208–228 ms, 0 output mismatches (v4-native-prebuilds "Measured end-to-end") | ″ | — | COMPLETE | darwin-arm64 measurement only |
| `strip` | `native.mjs:282` `nativeStripFiles` | installed `index-core.mjs` (`prepareNativeStrips`, `85c4de11`); `src/index/buildIndex.js` re-exports index-core | `tests/native/nativeStrip.test.js` | `a6bb69c4` (11.6x strip); e2e build 260→185 ms (§ v4-native-prebuilds "Measured end-to-end") | ″ | — | COMPLETE | darwin-arm64 measurement only |
| Measured full consumer path | `scripts/native/bench-e2e.mjs`, `scripts/native/bench-output.mjs` | build-index + query-index; `compressHookPayload` | — | Recorded in `docs/release/v4-native-prebuilds.md` (native ~25–30% faster on build/query, 0 mismatches; output compaction = measured exception, fixed in JS) | — | — | COMPLETE | RSS not measured for index bench; darwin-arm64 only |
| 8-target prebuilds, no compile for users | `prebuilds/` (8 dirs + manifest + SHA256SUMS); `installNativePrebuild` `src/native/prebuilds.js:72` | `runInstallPipeline.js:553` | `tests/native/prebuildsInstall/Packaging/Pipeline.test.js` | CI run 47597807615 (build), 47598875928 (win32-x64 parity), 47624021432 (win32-arm64 parity on windows-11-arm); linux in containers; darwin-x64 under Rosetta | verified: darwin-arm64 (real host), linux ×4 (containers), darwin-x64 (Rosetta), win32-x64 (CI), win32-arm64 (CI). **Unverified: real non-container Linux, real Intel Mac** | — | COMPLETE | All 8 targets executed; real non-container Linux / Intel Mac hosts not run (containers/Rosetta only) |
| Superseded code removed | — | — | — | `85c4de11` (index-core single impl), `f84b7ee4` (routeResolver.js, decision protocol/checkpoint, 43 taskRouting duplicates → re-exports of shipped .mjs, −1.4k lines), `80251dc4` (7 superseded `.sh` hooks retired; OMP bridge runs `.mjs` steps; update prunes them hash-gated) | — | −8.2k duplicate lines total | COMPLETE | Remaining `taskRouting.js` functions are real behavior divergences (src-only CLI features), not copies |

## 5. Project Intelligence

Helper: `T/ukit/index/project-intel.mjs`. Skill: `T/skills/project-intelligence/SKILL.md`. Runtime consumer = the skill instructs the model to run the helper. There is no `ukit` CLI subcommand (`src/cli/commands/intel.js` is technical-intelligence, a different feature). Tests: `tests/index/projectIntel.test.js` (34), `tests/*/projectIntelligenceRouting.test.js`. Evidence: 3.10.0 shipped, 3.10.3 out-dir containment.

| Capability | Impl (file:line) | STATUS | Remaining gap |
|---|---|---|---|
| Discovery (`collect`) | `:241`, `listFiles :102` | COMPLETE | — |
| Snapshots (immutable, exclusive create) | `snapshot :378` | COMPLETE | — |
| Incremental update | `planUpdate` (plans affected sections; the model rewrites them) + `collect({previous})` / `refresh <facts.json>`: unchanged components (same evidenceHash) reused, not recomputed | COMPLETE | Tests `projectIntelIdentity.test.js` (reuse marker survives, result equals full rebuild). Caveat: file hashing still re-reads every file (stat-level skip not implemented); reuse is at component level. Prose sections remain model-rewritten |
| Stable component identity | `withEvidence` adds `contentFingerprint` / `structureFingerprint` (path-independent); `matchComponents` matches by id, path, then unique content, then unique structure fingerprint | COMPLETE | Tests: moved dir keeps identity (`method: content`), moved+edited via `structure`, ambiguous copies not force-matched. Caveat: new ids are still path slugs for components never matched; single-file components and renames that change both layout and content fall back to token similarity |
| Semantic diff | `semanticDiff` (exported; also `compareDocs` step `.semantic`): components added/removed/moved/changed, dependency add/remove/version change, entry-point (public surface) add/remove; sorted, deterministic | PARTIAL | **[engineering gap]** Tested (determinism, empty diff, moved/changed). Gap: public symbols are entry points only, not per-function exports; behavior-level meaning is still model-judged |
| Evidence refs | `extractRefs :332`, `validate :456`, `:509` | COMPLETE | — |
| UNKNOWN markers | `EVIDENCE_STATUSES :29` (`unknown`, `hypothesis`…) | PARTIAL | **[owner-only]** Status vocabulary is not finalized by the owner (STATUS rc.3: "PI state vocabulary (owner)") → BLOCKED on owner for v4 states |
| Redaction | `:388-400` fail-closed, `--redact` | COMPLETE | — |
| AI handoff export | `--mode export` + `--redact` (SKILL.md:17,44) | COMPLETE | `projectIntelExport.test.js`: fixture with .env, token config, PEM key; fail-closed without `--redact` (code 4); export contains none of the literal fake values; written under `docs/project-intelligence/`, which `npm pack --dry-run` does not list (`package.json` `files` has no such path). Fixed in this change: the template `sensitive-value-scanner.mjs` lacked the whole-PEM-block pattern, so redaction left the key body (now matches `src/core/sensitiveValueScanner.js`). Caveat: redaction is pattern-based (vendor-format tokens, PEM, assignments), not a guarantee for arbitrary secrets in prose |
| Versioned status model | `schema_version` `:411`, `COMPAT_SCHEMAS = {'1.0'}` `:30`; snapshot status complete/partial/inconsistent `:407` | BLOCKED | **[owner-only]** v4 PI states need the owner's vocabulary decision |

## 6. Skills, lanes, playbooks, UI/UX, managed vs user

| Capability | Impl | Runtime consumer | Tests | Evidence | STATUS | Remaining gap |
|---|---|---|---|---|---|---|
| Managed playbook defaults vs owner overrides | `src/core/userPlaybookRefresh.js:19` (sha256 vs recorded hash or shipped-hash manifest `src/core/data/userPlaybookShippedHashes.json`), `userPlaybooks.js` | `runInstallPipeline.js:429` | `tests/core/userLayerPlaybookRefresh.test.js` (6, pass 2026-12-06), `userPlaybooks.test.js` | `a63c68ef`, shipped in 4.0.0 | COMPLETE | By design: only unedited seeds refresh; owner-edited playbooks are kept and reported as overrides |
| Executable playbooks | `T/ukit/runtime/playbook-execution.mjs:107-151` | `execution-ledger.mjs` | `playbookEvidence/Completeness/JournalReplay/StepMapDrift.test.js` | 3.10.0 | PARTIAL | **[engineering gap]** Only feature steps are executable (`activeFeatureSteps`). Other playbooks are text |
| Skill audit + tombstones | release gate `scripts/release/audit-template-skills.mjs`; tombstones `T/ukit/index/lib/skill-tombstones.{json,mjs}` (one table shared by router + install) + `src/core/skillTombstones.js` (4 retired skills → replacement), wired in `pruneObsoleteManagedPaths` (hash-gated prune; owner-modified retired skill kept + reported) | `verify-release.mjs`, install/update pipeline | `tests/scripts/releaseSkillAudit.test.js`, `tests/core/skillTombstones.test.js` (5) | `17e59906`, `d4dfb13f` | COMPLETE | Router alias wired (527cae0c): route memory/sidecar normalize retired names to the replacement on read and write; catalog emits no retired id (`skillTombstones.test.js` +7) |
| Lanes (subagent tiers) | `tier-lane.mjs`, agents `T/agents/*.md` | `skill-router.sh` | `agentTierMirrorParity.test.js`, `delegationOrderRouting.test.js` | 3.10.0 | COMPLETE | — |
| UI/UX audit | `T/ukit/uiux/*.mjs` (`audit-script.mjs`, `verify.mjs`, CDP) | `/ukit:uiux` skill → helper | `tests/uiux/*` (11 files) | 3.9.0 shipped, `docs/research/UIUX_EVAL.md` | COMPLETE | — |
| Managed vs user file separation (sha256) | `pruneObsoleteManagedPaths` `runInstallPipeline.js:218,734`; managed hashes in `install.json` | install/update pipeline | `tests/core/pruneHashGate.test.js` (4, pass 2026-12-06), `installManagedHashes.test.js` | `602ec61c`, shipped in 4.0.0 | COMPLETE | Older installs without recorded hashes keep obsolete files (warn only, by design: never delete unproven files) |

## 7. v3 → v4 migration via `ukit update`

| Capability | Impl | Tests | Evidence | STATUS | Remaining gap |
|---|---|---|---|---|---|
| Upgrade from real published v3 via old CLI updater | `src/core/update.js`, `runInstallPipeline.js`; v3 updater runs `npm install -g @ngockhoale/ukit`, redirected with `npm_config_@ngockhoale:registry` to a local static registry serving the `npm pack` candidate | `scripts/e2e/real-v3-upgrade.mjs`, `tests/e2e/realV3Upgrade.test.js` (opt-in `UKIT_E2E_NETWORK=1`) | 2026-12-06: real npm 3.10.4 installed in isolated HOME/prefix/cache, old `ukit install`, owner edits, old `ukit update` -> candidate: PASS (rc.3: 19 checks; 4.0.0 at cf3a5654: 18/18 in the independent release review) (candidate version, custom skill + config toggle preserved, no legacy Stop hook, `ukit doctor` clean, 2nd update no-op, real HOME untouched) | COMPLETE (darwin-arm64 only) | Root CLAUDE.md/AGENTS.md are now `managed_template` (section merge, `tests/integration/rootInstructionMerge.test.js`, 12): owner-added sections stay in place, UKit sections refresh, replaced file is backed up; the e2e script now hard-asserts in-place retention (re-run 2026-12-06 after the fix: PASS incl. in-place retention, darwin-arm64). Owner edits inside a UKit-managed section are kept (not overwritten); a v3 file with no baseline gets UKit-keyed sections refreshed (backup kept). No Windows/Linux. Local-registry redirect, not the public registry |
| Provenance | `install.json` sha256 per managed file | `installManagedHashes.test.js` | shipped in 4.0.0 | COMPLETE | 4.0.1: `verifyInstalledPackage` checks the installed global package name/version against the registry (same registry env npm used) and compares `dist.integrity` with npm's global lock when one exists; mismatch aborts before new code runs, offline only warns (`updateProvenanceRollback.test.js`). Tarball sha512 is also verified by npm itself on download |
| Staging / journal / rollback | Journal `src/core/installJournal.js:11,38` (consumer `runInstallPipeline.js:592`); install schema v2 + tombstones `src/core/metadata.js:62-76,148`; project snapshot/restore `src/core/updateSafety.js:102,144` (consumer `src/cli/commands/update.js:51,114-131`) | `tests/core/installTombstonesSchema.test.js`, `installJournalPrune.test.js`, `tests/integration/interruptedUpdate.test.js` (23 pass), `tests/core/updateSafety.test.js` (9 pass, incl. byte-exact restore) — run 2026-12-06 | shipped in 4.0.0 | PARTIAL | **[engineering gap]** No staging area: files are written in place, guarded by the journal and the pre-update snapshot. 4.0.1: a failed refresh now also rolls the global CLI back to the previous published version (skipped for linked/dev installs), recorded as `globalRollback` in the install journal (`updateProvenanceRollback.test.js`). Remaining: no separate staging area (design choice, in-place writes guarded by journal + snapshot) |
| Interrupted update | `installJournal.js` fault seam `UKIT_TEST_FAULT_AT=<checkpoint>` | `tests/integration/interruptedUpdate.test.js` (8: kill at intent/apply/prune/pruneIntent/pruneDone/complete + triple kill; resume equals uninterrupted run, user files/hooks untouched, journal cleared) | shipped in 4.0.0; fixed: resumed run dropped already-written files from install.json | COMPLETE (pipeline level) | Kill is an injected throw, not a real SIGKILL of the CLI process; no Windows |
| Idempotent | `mergeHooks`, `retireLegacyStopHooks` re-run | `stopRetirementMigration.test.js`, `tests/core/update.test.js` | rc.1 | COMPLETE | — |
| Windows | `scripts/e2e/real-v3-upgrade.mjs` (npm via shell on win32), doctor exec-bit check skipped on win32 (`src/core/projectImportant.js`) | cross-platform-ci step "Real v3 -> candidate upgrade via old updater" | CI run 47624021432 (windows-latest + windows-11-arm green) | `44686a6f` | COMPLETE | — |
| Mixed v3/v4 | `runInstallPipeline.js`, `mergeSettingsJson`, `retireLegacyStopHooks` | `tests/integration/mixedV3V4Update.test.js` (3: v4 install.json + v3 Stop settings/hook file; v3 install.json + v4 files; idempotent re-update) | shipped in 4.0.0 | COMPLETE (fixtures) | Synthetic mixed states, not real published tarballs |

## 8. Test / performance engineering

| Capability | Impl | Consumer | Tests | Evidence | STATUS | Gap |
|---|---|---|---|---|---|---|
| Test resource controller | `T/ukit/index/test-batches.mjs:25-52,171` (plan/run/audit/detect-leaks) | CLAUDE.md rules, `release:verify` (`scripts/release/release-steps.mjs:33-38`) | `tests/scripts/testBatches*.test.js` (7) | `test-batches.mjs audit` 2026-12-06: PASS, 1045 files, 0 enforced, 207 advisory | PARTIAL | **[engineering gap]** Legacy tests still exceed budgets (advisory only), e.g. `tests/consistency/configDocsSync.test.js` 170 cases, `tests/cli/doctorCommand.test.js` 63, `tests/audit/templateHooks.test.js` 62; plus timer-leak / real-path warnings. Plan milestone TRC still says `unknown` |
| Release test-design audit | `yarn test:audit-cycle` (`package.json:131`); step `scripts/release/release-steps.mjs:33-38` | `verify-release.mjs:8`, `publish-guard-core.mjs:48` | `tests/scripts/releaseTestAuditStep.test.js` + `testBatchesAudit.test.js` (13 pass 2026-12-06) | `130ea675`, shipped in 4.0.0; ran in the 4.0.0 `release:verify` | COMPLETE | — |
| Hook perf in-proc | `hooks/*.mjs` in-proc steps | `hook-chain-runner.mjs` | parity tests per hook | 3.10.2–3.10.4 shipped (p50 numbers) | COMPLETE | `.sh` twins still shipped for OMP/CLI (see §10) |
| Cross-platform CI | `.github/workflows/cross-platform-ci.yml` (manual only, by policy) | — | — | run 47624021432: 5/5 green (windows-latest, windows-11-arm, macos-latest, ubuntu-latest, ubuntu-24.04-arm) incl. real v3 upgrade | COMPLETE | Manual trigger is the owner policy |

## 9. E2E journeys A–K

Harness: `tests/e2e/journeys/` (`_harness.js` + `journeysAtoD/EtoH/ItoK.test.js`, 19 cases). Each case runs the real `bin/ukit` and the installed hook commands (read from the installed `settings.json`) in a temp project with an isolated HOME, cleaned in `afterEach`. Offline only; host-live and published-artifact runs remain open (per-row notes). `tests/security/e2e*.test.js` covers `/ukit:security` separately.

| Journey | Existing partial evidence | STATUS |
|---|---|---|
| A fresh install + routing | `journeysAtoD.test.js` (install, idempotent re-install, installed router answers NL prompt) + `installPipeline.test.js` | PARTIAL [live host] (automated on Claude Code layout; Codex/OMP installs not driven) |
| B advisor + parallel workers | `journeysAtoD.test.js` (advisor CLI, Agent/Task hook chain installed) + `solReview*.test.js`, `parallelAgentsTimeout.test.js` | PARTIAL [live host] (no live advisor / real parallel workers; M2 S2 dispatch record shipped in 4.0.0) |
| C background job reconciliation | `journeysAtoD.test.js` (CLI plan set, job start, reconcile mismatch, job end) | PARTIAL [live host] (CLI-level; no real host background job) |
| D owner STOP / resume | `journeysAtoD.test.js` (installed PreToolUse gate blocks/lifts, mission restore) + `ownerStopPreToolGate.test.js` | PARTIAL [live host] (installed hook chain, no live host) |
| E turn end not gated | `journeysEtoH.test.js` (installed settings, legacy gate neutral) + `v4StopReplacement.test.js` | PARTIAL [live host] (OMP live missing) |
| F protected-file op rejected | `journeysEtoH.test.js` (installed Edit/Write + Bash chains deny `.env`, `rm -rf`) + `protectFiles.test.js` | PARTIAL [live host] (installed hook chain, no live host) |
| G Rust op in installed runtime | `journeysEtoH.test.js`: installed project resolves the binary and runs `hash` through the installed loader; `UKIT_NATIVE=off` index still answers | COMPLETE (4.0.1 `journeyGNativeOps.test.js`: installed `native.mjs` resolves the copied binary; discover/hash/grep/strip each run and match JS references; hosts without a prebuild skip with reason; darwin-arm64 run here) |
| H PI generate/snapshot/update/diff | `journeysEtoH.test.js` (installed helper collect + refresh, error exits) + `projectIntel.test.js` | COMPLETE (4.0.1 `journeyHProjectIntelDiff.test.js`: installed helper collect → snapshot → edit → snapshot → compare reports the changed component; unchanged rerun gives an empty diff) |
| I v3 → v4 upgrade | `journeysItoK.test.js` (reinstall over legacy Stop) + automated: real 3.10.4 -> rc.3, and -> 4.0.0 at `cf3a5654` (18/18 in release review) via old updater (`scripts/e2e/real-v3-upgrade.mjs`, 2026-12-06) | COMPLETE (darwin-arm64; CLAUDE.md in-place retention fixed via managed_template, §7) |
| J native smoke per platform | `journeysItoK.test.js` (host-platform manifest + loader resolve) + §4 qualification | PARTIAL [hardware] (host platform + CI parity on all 8 targets; no per-platform installed-CLI journey; real non-container Linux / Intel Mac not run) |
| K release + post-publish | `journeysItoK.test.js` drives `verify-release.mjs --post-publish` against a stub `npm` (parity pass, lag fail; pass 2026-12-06). Real: 4.0.0 published via `yarn release:staged` (next → isolated install → latest); `verify-release.mjs --post-publish` against the real registry re-run 2026-12-06: PASS (4.0.0 = 4.0.0); tag `v4.0.0` + GitHub Release `4.0.0 Stable` = Latest | COMPLETE |

## 10. Consolidation (M0/M1) and release (M7)

| Capability | Evidence | STATUS | Gap |
|---|---|---|---|
| src twins → re-exports | `routeResolver.js`, `decision/protocol.js`, `resolveCheckpoint`, 43 `taskRouting.js` functions re-export the shipped `.mjs` (`f84b7ee4`) | COMPLETE | 19 `taskRouting.js` functions diverge in behavior (src CLI-only); src-only decision modules have no shipped twin |
| lane-signals single source | `lane-signals.mjs` used by `taskRouting.js`, `route-task.mjs`, `skill-router.sh` | COMPLETE | — |
| Superseded `.sh` hooks | 7 hooks deleted from template + manifest, OMP bridge `.mjs`-only, `AUTO_PRUNE_OBSOLETE_PATHS` (`80251dc4`); `tests/hooks/ompBridgeMjsGates.test.js` | COMPLETE | — |
| M0 Rust capability built + packaged + installed + invoked | `package.json` `files` includes `prebuilds/` (8 targets); `installNativePrebuild` at `runInstallPipeline.js:615`; invoked by installed `index-core.mjs` (§4). `tests/native/prebuildsInstall.test.js` pass 2026-12-06; 4.0.0 shipped all 8 prebuilds | COMPLETE | Real non-container Linux / Intel Mac not run (containers/Rosetta only, §4) |
| M7 multi-package release (platform pkgs → next → isolated updater test → latest → verify) | Decision: keep embedded single package (`v4-native-prebuilds.md` "Distribution decision"). `scripts/release/staged-release{,-core}.mjs` (`yarn release:staged`), `tests/release/stagedRelease.test.js` (10 stubbed-npm tests) | COMPLETE | 4.0.0 shipped through it on 2026-12-06: publish to next, isolated install from next, promote to latest, verify + `verify-release --post-publish` registry parity PASS. Real-v3 updater e2e stays a separate pre-publish step |

## Status counts (capability rows in §1–§10, journeys counted individually)

| STATUS | Count |
|---|---|
| COMPLETE | 47 |
| PARTIAL | 21 |
| UNKNOWN | 0 (the earlier "1" counted the row named "UNKNOWN markers", whose status is PARTIAL) |
| BLOCKED | 1 (PI versioned status model; also the M3 receipt sub-item on owner label review) |
| NOT_STARTED | 0 |

## Remaining work to Stable (prioritized waves)

**Wave 0 — Restore release truth.** Done: rc.3 tagged, then 4.0.0 shipped (tag + GitHub Release + npm latest/next, post-publish parity PASS).
1. ~~Ship rc.3 or correct STATUS.~~ Steps: tag `v4.0.0-rc.3` → GitHub Release → `npm publish` (gates: `yarn release:verify` PASS + independent review APPROVED). Files: `docs/STATUS.md:3`, the release scripts.
   Acceptance: `node scripts/release/verify-release.mjs --post-publish` PASS; npm `latest` = tag = `package.json`.

**Wave 1 — Finish in-flight agent work and integrate it.**
2. M2 S2/S3: dispatch record + escalation lease. **Shipped in 4.0.0**; open: per-worker observed model writer and OMP replay test. Files: `T/ukit/runtime/plan-dispatch.mjs`, `tier-lane.mjs`, `record-execution.mjs`, OMP bridge.
   Acceptance: per-worker requested vs observed model (UNKNOWN when absent); lease expiry test; OMP replay test.
3. M3 S3 accept path. **Mechanism shipped default-off in 4.0.0**; open: owner label review. Files: `src/decision/runtimeDecide.js` ≡ `unic-decision.mjs`, `route-task.mjs`.
   Acceptance: deterministic-first; never overrides STOP or safety; held-out receipt with observed model + `contractVersion`. **Owner must review the held-out labels.**
4. M5 S3–S5: tombstones, journal + rollback, install schema. **Shipped in 4.0.0** (journal, schema v2 + tombstones, project snapshot restore); open: staging area / global CLI rollback. Files: `src/core/runInstallPipeline.js`, `update.js`, `applyPlan.js`.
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
12. ~~Execute win32-arm64; run the update/migration suite on Windows~~ — done in CI 47624021432. Run a real non-container Linux host and a live OMP binary.
    Acceptance: recorded run IDs in `docs/release/v4-native-prebuilds.md` and `v4-stop-replacement.md`.
13. E2E harness for journeys A–K: a new `tests/e2e/` with isolated temp projects. Covers installed CLI + hooks, Journey I from a real published v3 tarball, Journey G with the installed binary, Journey K post-publish.
    Acceptance: one script per journey, run through `test-batches.mjs run`; PASS recorded in WORKLOG.

**Wave 5 — M7 multi-package release → Stable.**
14. Platform packages (optionalDependencies) or a justified decision to keep embedded prebuilds. Publish to the `next` dist-tag, run an isolated updater test from a real v3, promote to `latest`, then post-publish verify.
    Files: `package.json`, `scripts/release/*`, `.github/workflows/native-prebuilds.yml`. Acceptance: Journey K PASS on the 4.0.0 candidate; three-way version parity.
