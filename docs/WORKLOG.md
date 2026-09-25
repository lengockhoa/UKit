# Worklog
## 2026-09-24 — handoff C54: data-foundation activation + unic-decision emphasis (release 3.0.8)

- Activated queued `data-foundation` blueprint as C54: 15 tasks, 8 waves, all approved (13 approved_minor + TASK-003/006 fixed in 1 fix round). Shipped `src/core/observability/` pipeline behind `observability.stage` (default off): schema registry + privacy redaction (df-redact-3), segment store, bounded recorder, analytics/digest, provenance adapters, support bundle, fingerprints/opportunities, optimization KB, golden-corpus evaluation, rollout gates.
- unic-decision first-class: `docs/pstack/UNIC_DECISION_GUIDE.md` + `modelRoles.decision` binding in `.omp/config.yml` (capability lane, not a cost tier).
- Review findings fixed: privacy-floor enforcement (records may raise, never lower `privacy_class`), ISO-8601 parity, cursor-missed segment reads, symlinked `active.jsonl` append rejection (O_NOFOLLOW).
- Release: 3.0.7 hit npm staged-publish limbo (E409) — re-published as **3.0.8**; tags v3.0.7/v3.0.8 + GitHub Releases created; parity verified via `verify-release.mjs --post-publish`.
- Note: `unic-smart` upstream began returning 400 mid-review (Codex account rejects `gpt-6-terra`); remaining reviews ran on default tier under the human-approved Model-Tier Guard Override.


## 2026-09-24 — `unic-decision` owner identity and usage documentation

- Recorded owner confirmation that `unic-decision` is a local, near-zero-cost Lava/JEV model in UNIC Provider, not an LLM; `/v1/chat/completions` is its OpenAI-compatible transport only. Added the distinction to `PROJECT_IMPORTANT.md`, PROJECT/MEMORY, the technical spec, and both UKIT_INTERNALS copies.
- Clarified package-side client/config and installed adapter comments: prefer bounded typed decisions when staged on; do not infer a running decision from an available model or let model output bypass deterministic gates. No runtime behavior changed.
- Verification: decision/runtime-config/release-truthfulness targets 30/30, first decision/consistency batch 220/225 with 5 doc-contract 5s timeouts, doc-contract rerun 23/24 plus isolated final case 1/1 with a longer timeout; package artifact 18/18 and `npm publish --dry-run --json` succeeded. `yarn release:verify` stopped on the same five default-timeout doc cases; a broader run found three unrelated skill-router hook failures (two `spawnSync ... ETIMEDOUT`, one `ENOENT` on route state) on the slow mount and was stopped without claiming full-suite green. GitHub/npm publication is tracked separately by release verification.

## 2026-09-24 — handoff C53: full source audit + release 3.0.4/3.0.5

- Cycle C53 (15 tasks, 2 waves in 8 batches, 2 fix rounds) audited the whole repo: bin/cli, src/** (core, codeintel, memory, decision, index, manifest, diagnostics, render, learning, skill, bug, stack), scripts/**, template hooks, shipped payload/mirrors, docs, and test health.
- ~95 real defects fixed incl.: uninstall data-loss (rm -rf of user dirs), memory store lost-update race + unlocked `--user forget` RMW, circuit-breaker single-flight + `__proto__` pollution, sensitive-data-guard wrapper/basename bypasses (`docker exec`, `/bin/cat`), hook fail-open deadlines, audit-perf unbounded spawnSync hang, mirror index-core missing `currentCodePaths` decl, stale shipped runtime state, stale-prose/doc drift.
- Review: 15/15 approved_minor after 2 fix rounds; model-tier guard override human-approved (single-model host devin/swe-2 — reviewer==executor flagged unverified).
- Release: npm @ngockhoale/ukit 3.0.4 then 3.0.5 (fix-round hardening); pushed to main (05f70bbb). Git tags v3.0.4/v3.0.5 + GitHub Releases still pending.

## 2026-09-24 — handoff C52: remaining pstack backlog shipped (M04/M05.2/M06 + M07 Laya)

- Cycle C52 (12 tasks, 6 waves, 1 fix round) shipped every deferred pstack item per user decision overriding the keep-deferred program-gate verdict, plus M07 reinstated as a real implementation against the UNIC Laya typed-decision API (`unic-decision/laya-multilingual` via OpenAI-compatible `/v1/chat/completions` on the configured UNIC gateway; env-indirection credentials, no literal keys).
- M07: `src/decision/` protocol + state packet + typed client (TASK-002), registry + atomic preflight + lease/cache-epoch (TASK-003), shadow evaluator + route wiring + `scripts/audit/decision-coverage.mjs` CI guard with keyed allowlist (TASK-004), installed mirror `unic-decision.mjs` CLI + route-task shadow hook + ledger decision receipts (TASK-005).
- M04.1: `resumable-run.mjs` C10 record + validation/freshness (TASK-006), wired through ledger journal event + route-task emit + reinject-context resume (TASK-007).
- M04.2: learning candidates observation→scoped candidate (TASK-008), delta overlays validate/apply/conflict/rollback (TASK-009).
- M05.2-rescope: engine conformance matrix extension + promotion evidence rows (TASK-010). M06: deliberation experiments Arena/Swarm/smart-judge (TASK-011) + bounded dynamic workflow experiment (TASK-012), both disabled-by-default.
- Mid-flight fix: `handoff-model-guard.sh` `tierOf` now maps omp aliases `@slow→smart`, `@default→code`, `@smol→lite` (installed + template copies identical); human-approved Model-Tier Guard Override recorded for the single-model harness.
- Review: 11×approved_minor + 1×approved after 1 fix round (TASK-005: shadowBaselineFor rigor read + probabilityBands score-key mismatch). Coverage guard green: 18 decision points. Pushed ac16e842.


## 2026-09-23 — release 3.0.3 shipped to npm

- C49–C51 code (decision table v2, limits= route segment, mechanical validators, exit-predicate loop, docs verify-and-close) released. 3.0.2 hit npm staged-publish limbo (same failure mode as 2.7.12); re-published as 3.0.3. Parity verified: package.json = npm = git tag = GitHub Release = 3.0.3.

## 2026-09-23 — handoff C51: DOC-201..206 verify-and-close

- Cycle C51 (2 tasks, 1 wave, 0 fix rounds): planner audit proved DOC-201..206 already shipped in C28 (HISTORY row 028 — docContracts.js, HOST_CAPABILITY_MATRIX.md, context_layers, doctor --docs, BUG stubs, PROMPT_CACHING split all on disk); cycle reframed to verify-and-close.
- TASK-001: acceptance-evidence verification — 165/165 tests, `doctor --docs` 9/9 checks, `docs:render:check` clean. One spec defect fixed: `bug:triage --help` assumed exit 0; real signature `yarn bug:triage "<signature>"` verified exit 0.
- TASK-002: stale queue pointer cleanup — STATUS.md "Next queued: DOC-201..206" corrected (shipped 2.6.8, C28/C29); 11 roadmap rows marked shipped.
- Both approved; model-tier override per standing precedent. Pushed 476867ba.

## 2026-09-23 — handoff C50: v3 reshape leftovers shipped

- Cycle C50 (5 tasks, 1 wave × 3 batches, 1 fix round) closed the remaining v3 reshape work: mechanics #6/#7/#10, decision table v2, and a stale STATUS.md queue entry.
- TASK-001: decision table v2 — `MODEL_TIER_BY_CONTRACT` extended with `(riskFloor, hostCapabilities) → tier/effort` resolution in `src/core/executionContracts.js` + `src/index/taskRouting.js` + shipped mirror; `resolveModelTier` exported; 11-case suite + parity matrix (10 modes × 4 floors × 4 caps).
- TASK-002: mechanic #6 multi-model diversity review contract — panel rubric + consensus≥2 + lead-judgment buckets + Agreement Map landed in code-reviewer agent (claude+omp templates) and handoff-review command; 13/13 contract tests, 31/31 ompAgentParity.
- TASK-003: mechanic #7 exit-predicate-first autonomous loop — checkable predicate before iteration 1, commit-if-advanced/discard-if-not, plateau-is-not-a-stop; stop-coordinator + handoff-fullstack/planner docs; 42/42 stopCoordinator.
- TASK-004: mechanic #10 mechanical validators — `handoffDocValidator.js` + `reviewPanelAggregate.js` cores, `.claude/ukit/index/` CLIs (exit 1 on violation), manifest entries added in fix round 1 after reviewer caught the settingsHookCoverage gap.
- TASK-005: stale queue cleanup — STATUS.md Next candidates no longer claims DOC-101..107 queued (shipped 2.6.7/C25); trimmed to 150-line budget in fix round 1.
- Reviews: 3 approved_minor + 2 critical_block → both fixed and re-approved in fix round 1. Model-tier override per C46/C49 precedent. Pushed e317ecf7.

## 2026-09-23 — handoff C49: v3 reshape leftovers shipped

- Cycle C49 (2 tasks, 2 waves, 0 fix rounds) closed the remaining v3 reshape work after a scope audit showed C47/C48 had already shipped the four named milestones (M01.2'/M01.3'/M01.4'/M05.1').
- TASK-001: `limits=` route-text segment wired after `riskSegment` in `src/index/taskRouting.js` + shipped mirror `route-task.mjs`, gated on `routing.rigor.stage != off`; stage-off byte-identical asserted. New `tests/index/routeTaskLimits.test.js` (10 cases); `executionContractSync` 32/32; release-core 3628/3628. Drift fix: registered orphan `docs/ENGINE_CONFORMANCE.md` in `manifests/documentation.yaml`.
- TASK-002: M05.1' program-gate verdict recorded (suppressed 0→12, eligible 3; keep-deferred decision for M04.1/M04.2/M06) plus superseded banners across `docs/pstack/{STATUS,V3_RESHAPE,ROADMAP,TASK_BREAKDOWN,IMPLEMENTATION_MAP,DEPENDENCY_GRAPH}.md`; release-core 3664/3664.
- Model-tier guard override reused per C46 precedent (gateway binds all tiers to devin/swe-2); override sections appended to both task files so the push-time guard honors it.
- Reviews: TASK-001 approved_minor (latent Number.isFinite vs typeof divergence noted), TASK-002 approved. Pushed to main as 3a7f57c1.

## 2026-09-23 — pstack docs recovered after SMB zeroing incident

- Twelve `docs/pstack/` files were zeroed at 09:29 on the SMB share (README, STATUS, MIGRATION_ROLLBACK, ROADMAP, CONTRACTS, TRACEABILITY, ADOPTION_MATRIX, DEPENDENCY_GRAPH, IMPLEMENTATION_MAP, TEST_MATRIX, and stream roadmaps M01/M03/M04) after tombstone (`.smbdelete*`) cleanup triggered server-side deferred-delete processing. Rule going forward: never delete or truncate `.smbdelete*` entries from the mounted session; share cleanup belongs on the host.
- Recovery was evidence-based: three files restored from verbatim in-context reads taken minutes before the zeroing; ten from `git checkout HEAD` plus post-HEAD deltas replayed from session transcripts. Fidelity proofs: TEST_MATRIX blob `9f0f5e2e` byte-identical to the pre-incident working tree; TRACEABILITY staged to `e4406f91` (matches the transcript's diff post-image) plus the six attested external-edit lines; IMPLEMENTATION_MAP and DEPENDENCY_GRAPH recovered from review-agent diff hunks and cross-checked against final reads.
- Applied the pending review fixes during recovery: DEPENDENCY_GRAPH M07.1 output contract now reads `C13–C16 plus a C17 catalog schema stub`, and IMPLEMENTATION_MAP orders M06 before M07.
- Redacted the literal provider key block in the repo-local gitignored `.claude/config/providers.md` with the same environment-guidance text used for the shipped template; a split-pattern repo-wide scan now returns zero matches.
- Accepted the on-disk TRACEABILITY reclassification (Adapt 97 / Merge 67; F002, F003, PB-U08 → Adapt) as consistent with ADOPTION_MATRIX timing decisions.
- Committed the recovered documentation immediately as a protective snapshot before re-running the full consistency suite.
- Release-payload verification after recovery: `npm pack --dry-run` completed successfully for `@ngockhoale/ukit@2.7.13` with 532 files and no `.smbdelete*` path after explicit `package.json` exclusion rules. This packaging fix is committed as `5fe393dd` and intentionally leaves SMB tombstones untouched on the share.
- Fresh targeted Vitest execution remains an environment blocker, not an assertion failure: the local installation cannot load Rollup's native optional dependency from `node_modules/rollup/dist/native.js` (`MODULE_NOT_FOUND`), and subsequent host-side test attempts were denied by the configured shell-execution policy. Prior targeted green evidence remains recorded in `docs/pstack/STATUS.md`; do not represent it as a fresh rerun until the dependency and policy constraints are resolved.

## 2026-09-23 — pstack M07 UNIC Decision Agent roadmap integrated

- Extended the controlled pstack program to seven streams and twenty milestones while preserving M01–M05 as the deterministic core and M06 as optional experiments.
- Added the post-core M07 project-wide Decision Agent specification: atomic pre-lane preflight, owner-bounded typed choices, execution model and portable reasoning effort, leases, cache epochs, native application acknowledgement, deterministic fallback, and per-family rollout/rollback.
- Studied Astra-Ares as a design reference and adopted its portable pre-generation checkpoint, effort/lease, invalidation, bounded-context, fresh-context acknowledgement, and single-owner patterns; rejected its patched-Codex/socket/provider architecture as a UKit dependency.
- Propagated M07 through architecture, C13–C17 contracts, roadmap, dependency graph, implementation map, test matrix, migration/rollback, implementation tasks, status, adoption, and separate post-master traceability without altering the 202 master-derived totals.
- Removed a committed literal provider credential from the shipped provider document and deleted a credential-bearing staging copy that would have shipped via `npm pack`; the key value remains in git history (since the first commit) and inside already-published npm tarballs, so rotation at the provider is still required (pending user action). Repaired the malformed master index to one valid inventory plus one final maintenance section, and retained deterministic safety, verification, completion, permission, write-ownership, and release authority in existing owners.

## 2026-09-22 — UKit no longer overwrites user permission mode (2.7.11)

- Root cause of "mode flips from Bypass Permissions to Plan": `ukit install`/`update` rewrote `.claude/settings.json` wholesale via `merge_env_overwrite_with_backup`, so the template's `permissions.defaultMode: "bypassPermissions"` clobbered a user-chosen mode on every install. (The older culprit — VSCode ext `tjcg.auto-accept-claude-code` deleting `defaultMode` — is already uninstalled on this machine.)
- Fix in `src/core/diffPlan.js`: `permissions.defaultMode` is user-owned — excluded from the drift comparison and merged back into the written content (`mergeSettingsJson`). Template default still applies on fresh install or when the user never set a mode.
- Also fixed `~/.claude/settings.local.json` on this machine: `defaultMode` sat at top level (inert) — moved into `permissions`.
- Tests: +4 cases in `tests/core/diffPlan.test.js` (28/28 green); full suite 3407 pass / 11 pre-existing baseline failures (doc drift, template parity — unrelated).
- Published `@ngockhoale/ukit@2.7.11` (npm staged-publish delayed 2.7.9/2.7.10; `latest` tag set manually).
## 2026-09-22 — pstack roadmap controlled expansion completed

- Expanded `docs/pstack/` without adding another runtime subsystem: six merge-first streams now contain sixteen incremental milestones with explicit ownership and dependency gates.
- Indexed all 621 level-1 master headings across sections 0–614 and mapped all 202 stable named intake items (F001–F130, PB-U01–23, SK-U01–24, SA-U01–02, PR-U01–23) to merge/adapt/defer/experiment decisions.
- Added twelve additive route/state/evaluation contracts, the milestone DAG, file-by-file implementation map, scenario and fault test matrix, staged migration/rollback, and implementation-sized task breakdown.
- Kept M01.1 as the only next runtime slice; all later rigor, workflow, learning, rollout, and experiment work remains gated by earlier exit evidence.
- Verification included exact catalog and milestone coverage, local-link and code-fence checks, stale-reference sweeps, Markdown table checks, and `git diff --check`.

## 2026-09-22 — pstack capability roadmap consolidated

- Analyzed `docs/pstack/uKit_pstack_Master_v6.md` against current execution contracts, task routing, context/impact, verification, model tiers, evidence/continuation, and memory/learning.
- Created `docs/pstack/` as the sole roadmap/tracking location.
- Reduced the broad intake to five existing ownership areas and six merge-first implementation streams with sixteen incremental milestones.
- Locked Adaptive Rigor R0-R4, Ceremony Budget, Fast Path, evidence-driven monotonic escalation, and the rule “No ceremony without evidence of need.”
- Rejected parallel router/playbook/verification/evidence/learning systems and one-to-one cloning of pstack commands.
- Fresh upstream fetch was unavailable during this pass; every implementation stream includes an upstream-revalidation entry gate.

## 2026-09-22 — C44 handoff-fullstack: transient-fs EAGAIN + omp socket-freeze + stale handoff writes (TASK-001..003)

- Root cause: transient macOS `open()` EAGAIN on external APFS under metadata churn — reproduced live during planning (SPEC/PLAN/ACTIVE writes each failed once, succeeded on retry). UKit surfaces: stale-spec-check crash→fail-closed block showed raw errno; no retries in UKit write paths; sync fs on omp host loop froze the socket; no write verification let stale INDEX.md bytes persist.
- TASK-001: shared transient-fs retry helper applied to async-lock.mjs, src/core/fileOps.js, stale-spec-check.mjs (probeExists swallows transient codes without degrading to "new-file").
- TASK-002: omp bridge resilience — transient-infra fail-open (OMP-4), de-synced host loop incl. cleanupAsync (fsp.rm) in hook-payload-store.mjs; awk-grep de-sync verification extended to async fns.
- TASK-003: handoff write-verification rule — read-back after state-file writes in handoff-fullstack.md + handoff-clear.md (6 reference sites).
- Review: 001/002 approved_minor round 1; 003 changes_requested (bookkeeping: lost Executor Report — the very bug being fixed — + wrong verify runner) → fixed → approved_minor.
- Verification: transientFsRetry 8/8, asyncLock 17/17, fileOpsTransientRetry 2/2, ompHookBridge 118+, writeVerificationDocs 4/4 (node --test); hooks suite green.

## 2026-09-22 — C43 handoff-fullstack: stall/hang fixes from AI_REPORT 2026-09-21-NORMAL_CHAT_STALL (TASK-001..008)

- All 8 tasks implemented across 4 waves, reviewed, and approved (001/003/004 approved; 002/005/006/007/008 approved_minor; fix rounds for 001/002, 003/004, 008).
- TASK-001 (CX-8): atomic+locked route-state writes.
- TASK-002 (OMP-3/F-2): omp receipt dedupe + harness.
- TASK-003 (RC-4+OMP-1+F-3+F-4): breaker-freeze family — budgeted reclaim, pstart stamps, fail-open streaks; fix round added merge-gate stamp + missing-ledger sidecar state materialization.
- TASK-004 (F-5/F-5b): withFileLock policy + reclaim; fix round added recycled-pid regression tests.
- TASK-005 (F-15): verifier-classification.
- TASK-006 (F-RC-2): hook-chain-runner exits promptly after verdict via flushAndExit (bounded stdout flush → process.exit); abandoned in-proc step handles can no longer pin the event loop.
- TASK-007 (F-10/OMP-2): omp Stop parity.
- TASK-008 (OMP-6+F-8+CX-10): createPayloadReference staging deadline with fail-open (never throws, inline fallback); omp SessionStart carries session_id (reset-compact-pressure no longer wipes all sessions); codex requiredBeforeCompletion renders only runnable commands.
- Housekeeping: stale "Kilo" tool labels scrubbed from handoff docs/templates/agents/config help text (functional support was already removed; regression tests + gateway comments intentionally kept).
- Verification: tests/hooks/ 1014/1014; targeted suites green per task; full suite 3383 pass / 7 environmental fails (installed-mirror parity drift, docRegistry, codex settings parse — none on task surfaces).
## 2026-09-21 — C42 handoff-fullstack: AI_REPORT findings remediation (TASK-001..011)

- All 12 findings from the three 2026-09-20 audit reports fixed across 4 waves, one worktree per task, copied back and committed at wave boundaries.
- B1 (TASK-001): `hook-chain-runner` decision short-circuit — no duplicate execution on ambiguous runner outcomes; C8 (same task): invalid `:N` timeout suffix now warns instead of silently parsing.
- B2 (TASK-002): `yarn test <files>` alias recognized by the verification-minutes estimator (budget no longer inflated).
- B3 (TASK-003): doctor strips `{{...}}` placeholders before parsing the omp config template YAML.
- C5 (TASK-005): new scoped `scripts/install/sync-installed-mirror.mjs` sync/check tool + wider template-parity coverage (`tests/consistency/installedMirrorSync.test.js`).
- C7 (TASK-004): hook-chain failure surfaces pinned (`tests/hooks/hookChainFailureSurface.test.js`); stderr-drop decision documented in `UKIT_INTERNALS.md`.
- O1 (TASK-008/009): no-staging telemetry arm path in `hook-telemetry` engine + telemetry wired into the four unmeasured hooks (`reinject-context`, `auto-prune-bash`, `reset-compact-pressure`, `session-episode`).
- O2/O5 (TASK-006): audit snapshot provenance (`generatedAt` + row counts) + new `scripts/perf/diff-perf-findings.mjs` + measured append-overhead bench in `perf-measure.md`.
- O3 (TASK-010): stdin-stage time split from execution time in telemetry rows (`hookStageTiming` suite); `audit-perf` + findings schema updated.
- O4/O6 (TASK-007): telemetry consumer audit + doctor fail-closed escalation (`inspectHookChainHealth` collapsed, row-shape suite).
- TASK-011: the three remediated reports archived byte-identical under `docs/AI_REPORT/archive/` per FR-013.
- Model-tier note: no smart tier resolves on this provider; sanctioned override block (OVERRIDE_APPROVED_BY: human) recorded in PLAN.md + all task files; reviewer≠executor held on every task.
- Fixed `tests/consistency/ompDocsSync.test.js` case 4: the frozen-history guard counted the RULES §Clear Handoff step-2 archive rotation as tampering, so the case was red at HEAD and at the `v2.7.2`/`v2.7.5` tags. The guard now exempts a cycle-dir deletion only when a matching `HISTORY.md` row exists and the post-rotation archive is back within the 3-dir cap.
- Release: `package.json` 2.7.6→2.7.7 + CHANGELOG; `npm publish` same cycle per Release Policy.
## 2026-09-20 — C41 handoff-fullstack: omp permission posture → Claude parity (TASK-001..004)

- Root cause (planner finding): approval surface was already `yolo`+allow (C34/C35); remaining over-gating was (a) `rm -rf *` static catch-all outranking the hook's safe-cleanup allowlist on both hosts, (b) `ompConfigMerge` coercing preserved `prompt` patterns to `deny` (broad `*` could brick bash), (c) doctor never checked the `approvalMode` pin itself.
- TASK-001: `rm -rf *` catch-all removed from `templates/.omp/config.yml`, `templates/.claude/settings.json`, `CANONICAL_DENY` (16→15); `block-dangerous.mjs` hook stays authority for generic `rm -rf <dir>` (fail-closed). New `tests/manifest/c41RmDenyScope.test.js` 12/12; stale expectations updated in c33/c34/c38 matrix + `blockDangerousModule` corpus.
- TASK-002: `ompConfigMerge` coerces preserved `prompt`/`ask` bash.patterns → `allow` (was `deny`); preserved `deny` untouched. `tests/core/ompConfigMerge.test.js` 18/18.
- TASK-003: `permissionDoctor` FAIL `omp-approval-mode-not-pinned` under unattended + advisory preserved-pattern audit; `applicable:false` when `.omp/config.yml` absent/non-unattended. New `tests/core/permissionDoctor.test.js` 7/7.
- TASK-004: `tests/manifest/c41OmpPosture.test.js` (59 tests) — routine commands asserted NOT prompted vs rendered template + real `runHook`; 16 destructive cmds still denied; gate inventory covers stale-spec-guard (Edit|Write), sensitive-data-guard (now in `CANONICAL_PROTECTED`), bridge, FAIL_CLOSED.
- Reviews: opus P4 — all four approved first round (verdicts appended, statuses `done`); P2.5 plan review approved round 1.
- Verification: C41 suites 105/105; hooks 241/241; installed-overlay drift fixed via `ukit install` re-run (autoCompactWindow green); release-core + publish at finalize.
- Release: `package.json` 2.7.5→2.7.6 + CHANGELOG; `npm publish` same cycle per Release Policy.
## 2026-09-20 — C40 handoff-fullstack: hook module steps + budget guard (TASK-001..007)

- Foundation (TASK-001): `hook-chain-runner` learned `.mjs[:N]` module steps — imported in-proc, `runHook(ctx)` invoked with `{payload, payloadText, projectRoot, env, deadlineMs, signal}`; throw→`error`, deadline/abort→`timeout`+`killed`, infra exit 2 iff fail-closed; per-step `recordHookTiming` row under the `.mjs` name; `UKIT_HOOK_DEADLINE_MS` scrubbed around import. `FAIL_CLOSED_SCRIPTS` += `sensitive-data-guard.mjs`, `block-dangerous.mjs`. New `tests/hooks/hookChainModuleSteps.test.js` (6 tests).
- Ports (TASK-002/003/004): `sensitive-data-guard`, `block-dangerous`, `record-execution` became dual-mode modules — `runHook(ctx)` for chains + `isDirectRun()` CLI for direct invocation, `hookFailClosed` exported (`true`/`true`/`false`). `.sh` files slimmed to thin wrappers (staging + salvage glue + telemetry + one `node` call); verdict parity verified byte-identical on the full dangerous/safe and secret corpora, both direct-host and chain-marker modes. `hook-field-salvage.mjs` added (`salvageField`); `execution-ledger.mjs` gained `setLedgerMessageEmitter`. Manifest gained `hook-sensitive-data-guard-module` so `ukit install` ships the `.mjs`.
- Wiring (TASK-005): `settings.json` chains + omp bridge `HOOK_EVENT_MAP` swapped to `.mjs` steps; bridge `TIMEOUT_STAYS_CLOSED` / payload-stays-closed checks extended to `block-dangerous.mjs`; pre/post-swap parity proven end-to-end via real `--emit-verdict` runner on an sk- payload (identical exit 2/stdout/stderr).
- Budget guard (TASK-006): `tests/hooks/hookChainBudget.test.js` (6 tests) — ≤8 steps/group, mandatory `:N > 0` on every arg, outer ≥ Σ:N + 10s, plus settings↔bridge 1:1 mirror assertion across all 9 event/matcher lanes. Contract documented in `UKIT_INTERNALS.md → Hook budget` (incl. why `UKIT_HOOK_*_MS` env knobs can't violate the invariant on all-declared chains).
- Release (TASK-007): `package.json` 2.7.4→2.7.5, CHANGELOG/STATUS updated, archive note maps every report item to a done task; report staged for `docs/AI_HANDOFF/archive/cycle-40/` at Phase F. Real `npm publish` deferred to orchestrator post-merge per Release Policy.
- Verification: module-step + wiring + budget suites green (6/6, 215/215, 130/130 per task); full suite + `yarn test:artifact` + `verify-release.mjs` + `npm publish --dry-run` run at finalize.
## 2026-09-20 — C39 handoff-fullstack: deferred hook findings + residual risks (TASK-001..005)

- Deferred-findings closure: telemetry re-aggregation recorded — `reinject-context.sh` n=3 p50=49ms max=49ms, `auto-prune-bash.sh` n=31 p50=25ms p95=54ms max=75ms, `reset-compact-pressure.sh` n=31 p50=26ms p95=50ms max=58ms → all under the ≤100ms close threshold, marked closed — evidence recorded.
- `session-episode.sh` real stall confirmed (n=1, 2020ms ≈ the 2s stdin-staging watchdog): producers that hold stdin open burned the full watchdog even when the `learning.episodes.autoWrite` gate was off and the payload was never inspected — same held-stdin root cause TASK-235 fixed in `project-important.sh`.
- Fix: gate-first ordering in `templates/.claude/hooks/session-episode.sh` (+ `.claude/hooks/` mirror via `node bin/ukit install`) — a pre-staging node probe evaluates `autoWrite === true`; gate off / missing / corrupt config or absent node → `exit 0` immediately without touching stdin; gate on keeps the staged-read + `ukit memory episode` flow unchanged (SPEC §7b / TASK-231 dedupe contract preserved).
- Held-stdin gate-off elapsed ~2084ms → <500ms (measured ~14–40ms); gate-on path verified end-to-end via stub `ukit` recording `memory episode|sess-42` argv + `UKIT_SESSION_ID`.
- Tests: new `tests/hooks/sessionEpisodeHook.test.js` (4 cases: gate-off held-stdin fast exit, missing-config fast exit + no `ukit` spawn, corrupt config exit 0, gate-on stdin staging + UKIT_SESSION_ID propagation).
- TASK-002 (chain-sessionend-all residual): the ~2050ms SessionEnd residual was NOT runner+node floor (~26ms) — `session-episode.sh`'s background watchdog subshell inherited the child's stdout/stderr pipes, so captured-stdio callers blocked ~2s after script exit. Trim: watchdog now runs `>/dev/null 2>&1 &` (same semantics, detached stdio). Residual 2050ms → ~40ms median (n=10), under the ≤150ms accept bar; telemetry, `:8` child budget, fail-open posture and installed/rendered settings parity all preserved + test-pinned (`tests/hooks/chainSessionEnd.test.js`).
- TASK-003 (budget-suffix regression guard): new `tests/hooks/chainTimeoutSuffixes.test.js` pins every `"<path>.sh":N` suffix in template + installed settings against the script's original standalone timeout — proven RED on mutated fixtures (`skill-router.sh :12 vs :20`, missing `:8` on `completion-gate.sh`), zero mismatches on real files.
- TASK-004 (hook-chain doctor): new `src/core/hookChainDoctor.js` (`inspectHookChainHealth`) + `[UKit] Hook-chain checks:` section in `ukit doctor` — bounded scan (24h window, newest 32 `.jsonl`, ≤512KB tails, ≤5000 rows), fail-closed outcomes → warning + remedy, advisory-only (exit code untouched); `tests/cli/hookChainDoctor.test.js` 5 cases.
- Release (TASK-005): `package.json` 2.7.3→2.7.4 (templates changed → Release Policy bump), CHANGELOG 2.7.4 entry, report file moves to `docs/AI_HANDOFF/archive/cycle-39/` at Phase F with live docs updated to the archive path; real `npm publish` deferred to orchestrator post-merge.
- Verification: `tests/hooks/` 39 files / 764 tests green; scoped `tests/cli/` + consistency/manifest suites green at finalize.
## 2026-09-20 — C38 handoff-fullstack: AI freeze audit remediation (TASK-001..008)

- Wave 1 (TASK-001/002): opencode residual inventory + sweep (keeper allowlist vs residuals→fail) and unresolved-`{{token}}` detection/repair in `mergeOmpConfig` + `diffPlan` (`unresolvedTokens` report field; unknown tokens reported, never fabricated).
- Wave 2 (TASK-003): `orchestration.allowUnsafeEval` knob — default false, optional-present, validated boolean; only explicit `true` renders `tools.approval.eval: allow` via `omp.evalApproval`, everything else renders `deny` (fail-closed, never prompt); migrations never enable it.
- Wave 3 (TASK-004/005): approval invariants (no `prompt`/`ask` reachable, canonical deny coverage, approvalMode pinned — semantic assertions not byte-diff) + `src/core/permissionPolicy.js` pure compiler (`compilePermissionPolicy`, precedence tiers hard-deny > protected-guard > host-deny > explicit-allow > mode-fallback, three modes × three hosts, `UKIT_EPOLICY` on unknown mode).
- Wave 4 (TASK-006/007): `src/core/permissionDoctor.js` — `ukit doctor --permissions [--json]` with FAIL classes (unattended-prompt, deny-loss, unsafe-eval-mismatch, unrendered-token), INFO for reachable prompts under interactive/safe-auto, SKIP for absent surfaces; `c38NoFreezeMatrix` locks safe→allow / destructive→deny+recovery / unknown-in-unattended-never-asks / truncated-fail-closed.
- Release (TASK-008): `package.json` 2.7.2→2.7.3, CHANGELOG 2.7.3 entry, CODE_MAP entries for `permissionPolicy.js`/`permissionDoctor.js`, UKIT_INTERNALS Permission Modes + Unsafe Eval section; `npm publish --dry-run` verified — real publish deferred to orchestrator post-merge.
## 2026-09-20 — C37 handoff-fullstack: OpenCode adapter removal (TASK-001..004)

- Removal sweep: adapter registry key/aliases, `templates/adapter-presets/opencode/`, host-capability entry, doc-benchmark `opencode.yaml` + BMK-09, manifest wiring, `--tools` help, root `opencode.json`, plus docs surfaces (PROJECT.md/CODE_MAP/etc.) cleaned across TASK-001..003.
- Steer-not-break: `src/core/opencodeSteer.js` emits one canonical warning; install pipeline, `status`, and `doctor` detect leftover `opencode.json` and advise manual `rm` — never write/merge/prune/auto-delete; stale runtime-config `opencode` entries normalized with a warning; `--tools=opencode` warns + exits 0; uninstall cleanup kept for explicit user request.
- Release (TASK-004): `package.json` 2.7.1→2.7.2 with opencode scrubbed from description/keywords/`files`; `.npmignore` dead un-ignore lines removed; `packageArtifact.test.js` gained a zero-`adapter-presets/opencode` tarball assertion; CHANGELOG 2.7.2 entry; `npm publish --dry-run` verified — real publish deferred to orchestrator.
- Verification: `yarn test tests/integration/packageArtifact.test.js` green; opencode grep gate clean outside intentional keepers (steer surfaces, gitignore entries, c37 test).
## 2026-09-20 — C36 handoff-fullstack: omp native 3-tier model roles (TASK-001..005)

- `templates/.omp/config.yml` modelRoles pins omp's native cost tiers `smol`/`default`/`slow` → `unic-lite`/`unic-code`/`unic-smart` (TASK-001/002), with `vision: unic-vision` kept as the capability lane; `lite`/`code`/`smart` preserved as independent back-compat alias keys (not references — overrides must edit the alias too).
- Agents rebound: `.omp/agents/*.md` frontmatter now uses `@smol`/`@default`/`@slow`/`@vision` so bindings follow the modelRoles map; omp-rules overlay + UKIT_INTERNALS + core.md wording updated (TASK-003/004).
- Migration: `mergeOmpConfig` merges `modelRoles` per key — user-pinned keys preserved, newly added template keys tracked via `addedModelRoleKeys`; `orchestration.modelTiers.*.ompRole` added to the runtime config template + `runtimeConfig.js` (lite→smol, code→default, smart→slow, vision→vision).
- Release (TASK-005): `package.json` 2.7.0→2.7.1, CHANGELOG 2.7.1 entry, `npm publish --dry-run` verified; real publish deferred to R5.
- Verification: cycle36 omp-native-tiers 81-line suite + ompConfigMerge + ompAgentParity/ompCommandParity/ompContextLayer + config-orchestration all green; full `yarn test` green.

## 2026-09-20 — C35 handoff-fullstack: OMP fully autonomous / unattended mode (TASK-008..014)

- Product knob (TASK-008): `orchestration.permissionMode: "unattended"` declared in the config template + validated (`interactive`/`safe-auto` reserved). omp surface (TASK-009): `templates/.omp/config.yml` pins `approvalMode: yolo` + all ten `tools.approval.*: allow`; comment documents the C34→C35 supersession — omission was correct for user-choice-wins, now wrong for a declared product mode.
- Migration (TASK-010): `mergeOmpConfig` + diffPlan — template wins the approval surface, user `modelRoles`/keys/`bash.patterns` preserved, legacy `prompt` stripped, idempotent, `.bak` backup, unparseable → overwrite + `parseError`. Doctor (TASK-011): `src/core/unattendedDoctor.js` section checks permissionMode/map/prompt-residual/deny-set. Completion loop (TASK-012): `## Unattended Completion Loop` (UNATTENDED-01..04) in core.md, rendered to CLAUDE/AGENTS.md. Canonical path (TASK-013): block-dangerous.sh requires realpath containment on allowlisted `rm` targets, fail-closed without realpath.
- Audit + docs (TASK-014): `AI_FREEZE_AUDIT.md` §8 C35 rows (reversal rationale, eval residual risk "dangerously autonomous, user-chosen" + eval-sandbox roadmap note, opencode `"ask"` deferral re-recorded); stale C34 rows marked superseded; CHANGELOG 2.6.12 entry.
- Residuals: eval subprocess payloads bypass the text-level deny chain (accepted, roadmap eval-sandbox); opencode `bash."*":"ask"` flip still needs deny-set expansion (user P0).

## 2026-09-20 — C33 lane-B handoff-fullstack: UKit perf review + speed fixes (TASK-233..236)
- Perf audit (TASK-233): 31 findings in `docs/AI_REPORT/perf-findings.json` — 24 confirmed, 5 deferred, 2 not-a-bug. Root cause: every `settings.json` hook row = one `bash <script>` spawn + node boot; N hooks → N×(bash+node) ≈36ms shared floor each.
- Hook chain consolidation (TASK-234): all `settings.json` hook groups now invoke `hook-chain-runner.mjs --emit-verdict -` once per group with `"<path>.sh":<timeout>` args. New runner capabilities: per-script `:N` budget suffix (skill-router keeps 20s), stdin via `-`, verdict replay honoring first `hookSpecificOutput` deny JSON. Edit chain 420ms→135ms (-68%), spawns 6→1 per group.
- project-important fast path (TASK-235): held-stdin hook lifetime 2090ms→14ms; envelope 320B vs degraded 164B. Root cause was producers holding stdin, not renderer cost (0/69 ≥1s telemetry rows were real sessions).
- Report (TASK-236): `docs/AI_HANDOFF/archive/cycle-39/2026-09-20-AI_REVIEW_BUGS_REPORT.md` — 7 sections, before/after measured, deferred findings + reproduction fixtures. Reviewer (unic-smart) round 1: changes_requested → auto-fix round applied (full-suite claim corrected, deferred findings listed, p95 caveat, telemetry count reconciled, F4 verdict fixed, packageArtifact caps raised, mirror re-sync, parity test fixed to compare rendered template).

## 2026-09-20 — C34 handoff-fullstack: omp approvalMode override blocks user yolo (TASK-006, TASK-007)

- Root cause: repo `.omp/config.yml` pinned `tools.approvalMode: write`; omp precedence defaults < global < project < runtime meant the project key overrode the user's global/runtime bypass/yolo — every write/edit tool call and every compound bash command still prompted (evidence: STATUS-2026-09-19:1040).
- Shipped 2 tasks (both approved, 0 fix rounds): TASK-006 — installed `.omp/config.yml` → `approvalMode: yolo` + comment; `templates/.omp/config.yml` removes the key entirely so the end-user's own approvalMode wins post-install; new `tests/manifest/c34ApprovalMode.test.js` (7 cases: yolo pin, parsed-key absence + comment-token presence, no-prompt sweep, deny-set regression). TASK-007 — `AI_FREEZE_AUDIT.md` C34 residual-surface rows + stale config row fix; `c33FreezeAudit.test.js` citation regex `/TASK-00[1-4]/` → `/TASK-\d+/`.
- Plan review found a real spec error: absent `approvalMode` defaults to `yolo` in the omp binary (schema default), NOT a "safe floor" — Round-2 corrected claims across SPEC/PLAN/tasks; residual risk (unconfigured installs also get yolo, gated only by deny set + tools.approval + bridge) documented in SPEC §1.3/FR-004 + audit rows.
- Verification: c34ApprovalMode 7/7, c33ApprovalSurface 35/35, c33FreezeAudit 6/6, ompHookBridge 98/98 — all green; 15 deny patterns + `tools.approval.{bash,eval}: allow` intact.
- Follow-up deferred (recorded in TASK-007): opencode `bash."*":"ask"`→`allow` needs deny-set expansion — future P0.

## 2026-09-20 — C33 lane-A handoff-fullstack: AI freeze/stall root-cause fixes (TASK-001..005)

- Shipped 5 tasks, 2 waves (all approved/approved_minor, 0 fix rounds): TASK-001 approval surface — `templates/.omp/config.yml` `eval: allow` + widened opencode allowlist (git add/commit/push/checkout/mv/node/npx/npm test/yarn build) so YOLO/bypass modes stop firing prompts; TASK-002 omp bridge `ask` dead-end — verdicts now carry cause-class + recovery hint + `sendContext` user-visible note; TASK-003 truncated-stdin salvage — `ukit_salvage_tool_field` (3s bounded) in hook-input.sh + 4 fail-closed gates (block-dangerous, protect-files, sensitive-data-guard, context-hardcap-gate) now emit `deny` never `ask` on unrecoverable payloads (closes bypassPermissions auto-approve hole); TASK-004 "Stall & Wait Reporting" guidance in templates/instructions/core.md (+STALL-01/02/03 rules, rendered CLAUDE/AGENTS.md); TASK-005 failure-surface audit `docs/AI_REPORT/AI_FREEZE_AUDIT.md` (~30 surfaces, verdicts + evidence).
- Root causes confirmed: omp `ask`→`{block:true}` dead-end with no user-visible reason; `eval: prompt` + `approvalMode: write` firing under every approvalMode incl. YOLO; opencode bash `"*":"ask"` catch-all; `ask` on truncated stdin auto-approving under bypassPermissions / hard-blocking under omp; host-side multi-tool-call serialization bug + silent API waits (guidance shipped — announce waits, verbatim errors, never blame UKit).
- Audit caught a real regression mid-run: wave-2 commit reverted TASK-001/002 template fixes → restored byte-identical from a00f0c44 (25a2b62e).
- Verification: c33ApprovalSurface 35/35, ompHookBridge 98/98, hooks suite 172/172, c33Guidance 2/2, c33FreezeAudit 6/6; installed↔template parity byte-identical.
- Reviewer follow-up noted (not blocking): consider force-push/dot-checkout deny entries in opencode template for parity with .omp/config.yml.

## 2026-09-20 — C32 handoff-fullstack: self-improvement roadmap phases 2–4 (TASK-227..232)

- Shipped 6 tasks, 3 waves (all approved/approved_minor, 0 fix rounds): TASK-227 feedback capture — `src/diagnostics/ledgerFiles.js` shared ledger helper + `feedbackEvents.js` collector (labeled wrong-route/manual-correction events) + `ukit feedback` CLI; TASK-228 telemetry emitters — `skillIds` in route-audit entries + retriever lane JSONL (`.ukit/storage/cache/retriever-lanes.jsonl`); TASK-229 `skillAccuracy.js` + `laneStats.js` collectors + `ukit metrics` `feedback`/`skills`/`retriever-lanes` sections (lazy-import n/a degrade); TASK-230 `ukit memory learn` — failure-pattern → pending `ukit memory propose` candidates (src/learning/patternProposals.js); TASK-231 `ukit memory promote` (approved project_rule/procedure → MEMORY.md `## ukit-learned`, `created_by='migration'` filter) + `ukit memory episode` (ledger → episode record, `--session`/`UKIT_SESSION_ID`/latest resolution) + SessionEnd hook `session-episode.sh`; TASK-232 `learning.*` config namespace + `src/learning/tuning.js` advisory suggestions + `ukit metrics` `learning` section.
- Tier remediation: TASK-228's first reviewer self-declared code-tier → smart-tier (opus) round-2 verdict appended, supersedes.
- Verification: all per-task suites green on rerun (21/21, 16/16, 44/44, 49/49+34/34 parity, 45/45); `.claude`↔`templates/.claude` parity diff-clean.
- Released 2.6.11 to npm.

## 2026-09-20 — C31 handoff-fullstack: self-improvement roadmap + phase-1 (HK-401, SI-101..103)

- Derived the self-improvement spec in-repo (consultant file docs/UKIT_PROJECT_LEARNING_SELF_IMPROVEMENT_ROADMAP_SPEC.md absent — user chose derive): `docs/research/2026-09-20_self-improvement-surface-audit.md` + `docs/AI_HANDOFF/SPEC.md` roadmap (phases 2-4 documented, out of scope this cycle).
- Shipped 4 tasks, 2 waves: TASK-223 fixed dead PreToolUse `ask` contract (centralized `ukit_emit_permission_decision` in hook-input.sh keyed on UKIT_HOOK_CHAIN_RUNNER; bypassPermissions probe → locked fallback deny+exit 0); TASK-224 router v2-memory lane (`listMemoryItems` reads records.json + `record` branch in buildMemorySegments); TASK-225 `ukit metrics` (routeOutcomes.js joins route-audit × exec-ledger on requestKey); TASK-226 failurePatterns.js mines exec-ledger → failure-patterns.json (advisory, never-throws).
- Tier remediation: agents' self-declared models violated the model-tier guard → code-tier verification pass on TASK-224 (sonnet) + smart-tier review addenda on 223/224/226 (opus-4-5); all final verdicts approved/approved_minor. TASK-225 reviewer-executor same-model-ID deviation logged in task Discussion.
- Verification: new tests green on main (metrics 3/3, routeOutcomes+failurePatterns 17/17, route-memory-v2 7/7 node --test, hooks suite 694/694); templates↔.claude parity diff-clean.

## 2026-09-19 — C30 handoff-fullstack: code intelligence scale (CI-301..305)

- Shipped 5 tasks across 2 waves (reviewer: APPROVED-WITH-FINDINGS → findings 1-3 landed same cycle): NEW modules `src/core/codeintel/vectorProvider.js` (dep-free FNV-1a hashed embeddings + cosine, injectable loader seam), `analogy.js` (procedure-record fingerprints + Jaccard analogy lane), `cochange.js` (`git log` co-change mining → `cochange.json`, spawnSync discipline), `summaries.js` (extractive L3 file/symbol summaries), `graph.js` (`codegraph.json` JsonGraphStore + contract-only scip/pdg/lsp stubs); retriever gains `vector` lane (w=0.6, RRF k=60, w<=0 skip); compiler gains analogy mode + L3 summaries; impact gains co-change lane with preserved provenance; `codeIntel.{embedding,analogy,cochange,summaries,graph}` + `retriever.weights.vector` validated in runtimeConfig + template parity.
- R4 follow-ups: `buildDerivedIndexArtifacts` exported from buildIndex and wired into `ukit index build|refresh`, stale-refresh, install, and index scripts (kept OUT of buildCodeIndex to preserve atomic-rename/read instrumentation contracts); compiler impact re-map now preserves provider/evidence/confidence/snapshot; analogy+graph `enabled:false` honored; content-gated codegraph write (no mtime bump when identical); path-containment guard in summaries; `core.quotePath=false` in mining.
- Verification: full suite 2720/2720 green; unpacked ceiling bumped to 6.9MB (measured 6,808,652).
- All queued cycles complete — INDEX.md shows no remaining queue; released 2.6.9.

## 2026-09-19 — C29 handoff-fullstack: docs quality P3 (DOC-301..305)

- Shipped 5 tasks across 2 waves (reviewer: all approved): `scripts/bench/runGold.mjs` scorecard (pooled precision/recall totals + `--json <path>` export — the baseline gate for CI-3xx); path-scoped rules (`manifests/instructionRules.yaml` `paths` globs + `matchPathScope`/`rulesForPath` local matcher, no deps); `docContracts.js` gains `dead-docs` (orphan docs: no inbound refs + not registry-covered) and `archive-suggestions` (≥2-signal staleness scoring, injectable `now`) checks — both warning-severity advisory, surfaced automatically by `ukit doctor --docs`; `templates/instructions/core.md` shrunk 210→157 lines (≤158 budget) with all `##` sections, RULE markers, and load-bearing strings preserved (verified via installPipeline asserts); registry budgets recalibrated with notes.
- Resolved carried follow-up: `core.md` 210-vs-160 overage (deferred from C28) now closed by shrink.
- Verification: full suite 2664/2664 green; packed/unpacked ceilings bumped once each with measured deltas.
- Remaining queued: CI-301..305 only (gated on 2 stable release cycles post-C27) — INDEX.md.

## 2026-09-19 — C28 handoff-fullstack: docs quality P2 (DOC-201..206)

- Shipped 6 tasks across 3 waves (reviewer: 5 approved, 1 approved_minor): `context_layers` in `manifests/documentation.yaml` + `docs=[...]` segment in route summary (`taskRouting.js` + byte-synced `route-task.mjs` template/live mirrors); `manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md` (tested cells evidence-gated on real `tests/` files); NEW `src/core/docContracts.js` `runDocContractChecks` (links/stale-version/render-vars/commands/budgets/registry/template-header, never-throws, error|warning severity) + `ruleCoverageReport` fail-closed `missingTargets`; `ukit doctor --docs` + `Doc contracts` step in `verify-release.mjs`; BUG docs consolidated into `docs/BUG_INDEX.md` (SOP/intake/metrics sections, 3 stub files, hotspot parser shape preserved); `docs/PROMPT_CACHING.md` split — canonical 190 lines, vendor evidence → `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`; `_TEMPLATE.md` Executor Report header contract.
- Follow-ups folded: `core.md` 210-line overage deferred to DOC-305; `queued-task` layer dropped (no `docs/TASKS.md`).
- Verification: full suite 2638/2638 green at each boundary; `doctor --docs` live-verified (7 checks, advisory warnings only).
- Queued next: DOC-301..305, CI-301..305 (gated on 2 stable release cycles post-C27) — INDEX.md.

## 2026-09-19 — C27 handoff-fullstack: Code Intelligence Plane P1 depth (CI-201..206)

- Shipped 6 tasks across 3 waves (reviewer: 4 approved, 2 approved_minor, zero changes_requested): `semanticProvider.js` (TypeScriptSemanticProvider via optional dynamic `import('typescript')`, degrade-safe, injectable loader — zero new deps), RRF hybrid rerank in `retriever.js` (k=60, `merge:'rrf'` default + `'concat'` escape = bit-for-bit C26 order, lane weights from `codeIntel.retriever.weights`), `impact.js` (BFS over import/call edges, depth default 2 cap 4, dependents/dependencies/both, ranked nodes + edge provenance), `freshness.js` incremental overlay (dirty-gated stored-entry reuse; live `fs.stat` invariant preserved) + per-branch `freshness-<branch>.json` snapshots, `invalidation.js` (`notifyEdit`/`readDirty`/`drainDirty` atomic file-lock merge over `.cache/index/dirty.json`), `diagnostics.js` + compiler `next_actions` (`{kind:'diagnostic'|'stale'}`) + CLI `ukit code impact --depth N` / `code context --diagnostics`.
- Fixed en route: pre-existing `getArtifactPath('files')` dead-code bug in freshness (non-git manifest never loaded); artifact-ref allowlist for `TASK-001.md` placeholder refs in shipped command docs.
- Verification: full suite 2601/2601 green at each wave boundary; CLI smokes clean; `package.json` deps unchanged.
- Queued next: CI-301..305 (P2/P3 scale), DOC-201..206, DOC-301..305 — INDEX.md.

## 2026-09-19 — C26 handoff-fullstack: memory v2 + Code Intelligence Plane

- Shipped 11 tasks across 3 waves (all PASS, reviewed APPROVED-WITH-MINOR + R4.5 fixes applied): memory v2 record schema/store/migration (`src/core/memory/{records,storeV2,storeV2Loader,migrate}.js`), legacy store facade + `ukit memory v2 list|show|promote|stale|migrate`, retrieval/injection v2 upgrade, code-intel plane (`src/core/codeintel/{packet,freshness,providers,router,manifest,retriever,compiler}.js`), CLI `ukit code peek|search|context|impact` + `ukit index status|doctor`, gold-task bench (`scripts/bench/runGold.mjs` — 5/5 PASS), config namespaces `codeIntel.*`/`memoryV2.*`.
- Migration is backup-first + idempotent (marker `v2/migrated-from-v1.json`, `v1-backup-<ts>/`); lazy `ensureMigrated` in all storeV2 read ops; legacy files never mutated.
- Fixes during review: live-mtime overlay hash (non-git freshness), memoryV2.enabled gate on pending-candidate scan, `skipped` count in migration, legacy id (`session:<id>`)/scope mapping in retrieval expand/search.
- Verification: full suite 2547/2547 green; `docs/PROJECT_DESCRIPTION.md` added + registered in manifests/documentation.yaml; packed/unpacked artifact ceilings raised once with measured headroom.
- Queued for later cycles: CI-201..206 (P1 depth lanes), CI-301..305 (P2/P3), DOC-2xx/3xx — see docs/AI_HANDOFF/INDEX.md.

## 2026-09-19 — repository architecture description and Git-tracked baseline

- Added `docs/PROJECT_DESCRIPTION.md`: source-grounded description for customer/AI Advisor covering installer flow, manifest, adapters, skills, agents, hooks, runtime, index, memory, tests, release, current C26 state, gaps, and Git refresh protocol.
- Analysis baseline: package `2.6.7`, commit `f45eab2`; working tree was already non-clean with active C26 handoff/code-intelligence and memory-v2 changes.
- Verification: targeted reads and indexed multi-lane source survey; no test suite run because this was a documentation analysis task.


Track session-level execution details.

## 2026-09-19 — cycle C25: canonical instructions slice (DOC-101..107) → 2.6.7

- **Scope.** Second roadmap slice via handoff-fullstack (TASK-001..007, waves
  W1×4 → W2 → W3 → W4): rule-ID manifest + markers (48 IDs), deterministic
  core/overlay renderer (`templates/instructions/` + `yarn docs:render` /
  `docs:render:check`), parity→semantic test migration with mutation tests,
  root-contract shrink ≥25% (CLAUDE 288→214, AGENTS 305→229, markers+anchors
  intact; internals extracted to shipped `templates/docs/UKIT_INTERNALS.md`),
  WORKLOG rotation ≤500 + MEMORY ≤200, PROJECT_IMPORTANT_SPEC archived to
  `docs/archive/specs/`, user-first README (115 lines).
- **Review.** Independent reviewer per task (unic-smart vs unic-code executor):
  6 approved / 1 approved_minor after TASK-001 fix round (rotated archive
  entries recovered from git + regression test) and TASK-007 report-metadata
  amendment. All fixes committed on main.
- **Release.** `package.json` → 2.6.7; CHANGELOG `## 2.6.7 - 2026-09-19`;
  rendered roots carry `v2.6.7` (templates keep `{{ukit.version}}` for
  install-time interpolation); `npm publish` same cycle per Release Policy.

## 2026-09-19 — cycle C24: documentation roadmap first slice (DOC-001..006) → 2.6.6

- **Scope.** First slice of DOCUMENTATION_IMPROVEMENT_ROADMAP (TASK-001..007,
  handoff-fullstack): doc ownership registry (`manifests/documentation.yaml` +
  schema test), benchmark corpus spec+fixtures, artifact reference-integrity
  test wired into `test:artifact`, owner-file preservation lifecycle tests,
  STATUS.md live snapshot + verbatim archive, adapter stale-version cleanup.
- **Release.** `package.json` → 2.6.6; CHANGELOG `## 2.6.6 - 2026-09-19`
  enumerates DOC-001..006. `npm publish` + `.ukit/storage/config.json` bump run
  by the orchestrator from the main tree after copy-back (worktree has no
  `.ukit` runtime — split recorded in TASK-007 report).
- **Worktree fixes.** `ukit install` inside the worktree wiped the Release
  Policy mirror in root CLAUDE.md/AGENTS.md → restored; registry entry
  `docs/WORKLOG_ARCHIVE.md` created (gitignored); `packageArtifact.test.js`
  size ceiling raised once to measured 6,528,239 + ~1% headroom (C24 wave).

## 2026-09-19 — cycle-22 re-audit: 25 hang/freeze/silent-idle fixes → 2.6.4

- **Second audit pass (handoff-fullstack C22).** 4 audit lanes on the 2.6.3 base
  confirmed 25 bugs with root causes (BUGS-2.6.4.md), incl. the two carried C21
  residuals — R1 (sync fs in compact-threshold/execution-ledger inside the
  hardcap deadline) and R2 (sync fs inside handoff-resume deadline).
- **Headline fixes.** Full async-`fsp` conversion of the compact-threshold chain
  with every caller awaited (hooks + src/core); completion-gate crash-streak
  breaker + omp parity so a persistent coordinator crash can no longer
  block-forever; §8 announcements on the missing-script and deadline-expiry
  silent-exit clusters; self-deadlines for `compact-threshold.mjs` CLI,
  `verify-release.mjs` and `parallel-agents.mjs` children; `withFileLock`
  stat-error busy-spin bounded in both twins; four sweep count caps made actually
  reachable; vision `analyzed-*` receipt lifecycle fixed both directions; every
  registered timeout now exceeds its internal worst case + margin.
- **Gate.** TASK-069 green: yarn test 134 files / 2329 tests, liveness 9/101,
  release-core 133/2318, artifact 11/11, cycle22 node checks 4/4; all 25 register
  rows `verified`.

Budget rules: keep this file under the doctor's 600-line budget. Oldest-dated complete
entries move to `docs/WORKLOG_ARCHIVE.md` (gitignored, machine-local; newest-first, matching
this file's order) as contiguous blocks — entries are moved, never copied. Overlap check
after each move, stated concretely: every moved entry title is grepped verbatim
(`grep -Fc "<entry title>"`) and must show exactly 1 hit in the archive and 0 in this file,
so no non-header line of a moved entry exists in both files.

## 2026-09-19 — cycle C23 third audit pass: 15 NEW bugs fixed, gate green, 2.6.5 in flight

- **Scope.** Third consecutive full-repo audit on the 2.6.4 base (TASK-071..082,
  register `docs/AI_HANDOFF/BUGS-2.6.5.md`): 17 raw confirmed → 15 register rows
  post-dedup (A=5 hooks, B=8 runtime, C=2 CLI/core, D=0 → TASK-080
  cancelled_superseded). All 25 C22 fixes re-verified holding.
- **Headline fixes.** BUG-C23-08 stall-breaker dedupe write erased the `handoff`
  streak slot every Stop → wedged RUN.md blocked forever (the live lockout this
  session hit); BUG-C23-02 same-tick `stdout.write`+`exit(0)` lost the announce on
  pipes → `writeSync(1)`; BUG-C23-13 unguarded `main()` ran on `import()`; sweep
  `.catch(() => {})` non-convergence now announces bounded (BUG-C23-10);
  route-audit append-only sidecar + locked/exit fold ends silent entry drops
  (BUG-C23-15); unguarded CLI runCli deadline (BUG-C23-14).
- **Gate fallout repaired (3).** skill-router exit-fold sync fs aliased `fsSync`
  (C21-04 guard holds on normal path); post-edit-verify §8 line suppressed under
  `--json` (verdict JSON is the announcement); watchdog coverage test accepts
  announce-then-exit arm shapes. Also restored root CLAUDE.md/AGENTS.md
  `## Release Policy` mirror (gitignored dev copies wiped by ukit update).
- **Gate.** `yarn test` 2360/2360, liveness 120/120, artifact 11/11, §8 sweep
  clean, template↔installed parity byte-identical, async census clean. All 15
  rows `verified`. R-phase reviews + 2.6.5 publish pending at log time.

## 2026-09-19 — documentation improvement feasibility and roadmap

- Added `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` after auditing docs, templates, manifest
  ownership, adapters, routing, doctor, and tests. It defines the feasibility verdict,
  five-layer architecture, four-host compatibility contract, seven phases, opportunities,
  metrics, governance, backlog, anti-goals, and Definition of Done.
- Evidence-first order: ownership registry and cross-host benchmarks precede canonical-core
  generation or root reduction; `mergeStrategy: skip` content stays owner-controlled.
- Validated paths/claims and confirmed drift (`README.md` v1.3.1, Codex README v1.5.0,
  `MEMORY.md` v2.0.1), `STATUS.md` at 1,231 lines, and the pre-existing worklog overage.
  Moved the oldest 2.3.16 entry to the archive (title count archive=1/live=0). Independent
  review was attempted but the agent safety classifier returned a temporary server error.

## 2026-09-18 — 2.6.3: informational side-questions no longer self-block the Stop gate

- **Root cause.** skill-router's no-route branch carries the previous prompt's
  `routeSummary`+`executionContract` forward by design; for an informational question the
  prompt re-key also empties the effective ledger → unconditional "missing
  write-evidence, verification-evidence" block on a text-answer turn.
- **Fix.** `evaluateCompletion` (execution-ledger.mjs, covers Claude Code + omp) releases
  silently when the turn is informational (`routeSummary.executionMode` or
  `routingContext.executionMode` marker). Carried contract survives for the next work
  prompt. 3 regression tests; hooks+liveness 731/731.
- **Docs tidy (this entry's session).** ACTIVE.md closed to "no active cycle"; HISTORY
  gained C18–C21 rows; WORKLOG re-budgeted 634→580 (3 oldest entries → archive, overlap
  check 1/0); stale TASK-001..048 archived to legacy/ + cycle-20/.

## 2026-09-18 — cycle-21 stability audit: 17 hang/silent-idle fixes → 2.6.2

- **Audit + fix (handoff-fullstack cycle-21).** 4 parallel audit lanes confirmed 17 bugs with
  root causes (BUGS-2.6.2.md); all fixed and reviewed (4 reviewers, CHANGES_REQUESTED on 3 →
  R4.5 two-round auto-fix). Headline: §8 degraded-input announcements on all 18 hooks
  (fail-closed ask-JSON+stderr+exit 2 / advisory systemMessage+exit 0 — the old bounded-cut
  truncated silently); sync-fs removed from deadline-guarded node blocks (stalled `.ukit`
  mount defeated self-kill); every registered hook timeout now ≥ stage+deadline+margin
  (4 raised to 12s, test iterates all registered hooks); spawnSync timeouts use
  killSignal SIGKILL (SIGTERM keeps waiting on signal-resistant children); promptYesNo
  resolves on EOF/ERR_USE_AFTER_CLOSE; tee/hook-errors/hook-latency/exec-ledger growth
  bounded with receipt-file eviction protection; RUN.md `Phase: blocked` terminal in all
  4 consumers; task-budget-validator manifest-covered; verification-guard actually
  registered; shipped config parity guarded for all subagents arrays.
- **Residuals deferred:** BUG-C21-R1 (sync readFileSync via buildCompactThresholds inside
  gate deadline — needs sync→async API change) and BUG-C21-R2 (handoff-resume sync fs)
  recorded in BUGS-2.6.2.md for the next cycle.
- **Incidents:** PROJECT_IMPORTANT.md deleted mid-run by a lane agent and restored;
  two agents vanished from the task registry (SMB drive) — verdicts recovered from JSONL
  transcripts; installed settings mirror briefly held raw {{compact.autoCompactWindow}}
  placeholder after a resync — re-rendered.
- **Release:** 2.6.2 — version bump + CHANGELOG + npm publish in this cycle.
- Verification: full `yarn test` 2265/2265 green post-fix; §8 announce sweep green.

## 2026-09-18 — handoff-fullstack v2: autonomous loop, spec gate, never-stall Stop gate

- **Root cause of the post-recap stall found + fixed.** `execution-ledger.mjs` (the fail-closed completion evaluator the Stop coordinator spawns) had no awareness of `docs/AI_HANDOFF/RUN.md` — a mid-run stop after a recap was released and the session went idle. Added a third lane to `stop-coordinator.mjs` (source + templates mirror): `evaluateHandoffCursor` reads the run cursor and emits `decision: block` carrying the cursor's `Next:` step while `Phase:` is not `done`/`blocked`. Merge order is now fail-closed completion failure > completion block > handoff-cursor block > watchdog block > merged advisory > silent. Liveness breaker: an un-advancing cursor releases after `handoff.fullstack.stopGateMaxStalledBlocks` (default 12) consecutive blocks — same shape as the ledger's noProgressCount breaker; the lane is advisory-on-failure and `stopGateEnabled` can disable it.
- **SPEC gate.** `handoff-create` (both trees) now writes `docs/AI_HANDOFF/SPEC.md` — a 15-section template (FRs with Given/When/Then, fullstack scope, data model, API contract, test matrix, acceptance, migration, chosen defaults) — before task files; tasks carry `Spec references`; the P2.5 independent review checks SPEC+PLAN against the spec quality gate.
- **Autonomous loop in `handoff-fullstack`.** New §0 completion contract (only `HANDOFF FULLSTACK COMPLETE` / `HANDOFF FULLSTACK BLOCKED` may end a run; `CHECKPOINT — WORK CONTINUING` replaces bare recaps), Phase 0 sweep & inventory (INDEX + task files + HISTORY/archive + `docs/TASKS.md` Ready-for-AI + uncommitted WIP), recovery rule (`cancelled_superseded` + `TASK-xxx-R<n>` replacement tasks), watchdog section (Stop gate on Claude Code; `idleWatchdogMin` scheduled wakeup elsewhere), quiet-period close (`quietScansRequired`, default 2), and Phase F (docs sync → archive `archive/cycle-NN/` → `Phase: done` → marker report).
- **Supporting updates.** `handoff-clear` now archives SPEC.md and must close RUN.md (`Phase: done`/delete — a live cursor would hold the next session); `handoff-status` reports Run phase + Spec presence; `RULES.md` (both trees) documents SPEC.md, `cancelled_superseded`, the fullstack loop, and the mandatory RUN.md close; `_TEMPLATE.md` gains the new status + Supersedes/Superseded-by fields; `templates/.omp/RULES.md` gains §8 "Handoff runs never park mid-cycle"; `templates/CLAUDE.md`/`AGENTS.md` (+ rendered mirrors) gain "Handoff Fullstack Rules" + "Compact Instructions"; config `handoff.fullstack.*` keys seeded with `_help` notes in both config trees.
- **Pre-existing drift repaired.** Root CLAUDE.md/AGENTS.md had lost the repo-local Release Policy mirror (`configDocsSync` guard failing); restored from `docs/PROJECT.md` per the policy's own restore rule. Pinned expectations updated deliberately: `ompCommandParity` Do-NOT count 9→10 (a new "Do NOT set Phase: done yet" strengthening), `ompContextLayer` heading list +§9, `packageArtifact` unpacked cap 6,370,000→6,420,000 (measured 6,392,526).
- **Verification.** New `stopCoordinator` lane tests: 10 unit + 1 sandbox e2e (31/31 file green); full suite 2203/2203 green.

## 2026-09-18 — handoff-fullstack v2 phase 3: SPEC enforced across agents, hooks, and task lifecycle

- **SPEC became a hard gate, not a doc.** `handoff-model-guard.sh` (both trees) now hard-blocks fresh handoff task creation until `docs/AI_HANDOFF/SPEC.md` exists, is >500 chars, and differs from the shipped template; `handoff.fullstack.specRequired=false` disables per project. `model-guard-tier.test.mjs` gained tests 19–20 (block without SPEC; bypass when disabled) and test 4 seeds a filled SPEC.md fixture — 20/20 green. Pre-existing test-13 assertion fixed: the hook deliberately emits a single-key `{"systemMessage": …}` JSON line on blocks, so stdout-empty was a stale expectation.
- **Agents wired to the spec.** `handoff-planner` gained Phase 0 (legacy sweep: pending/interrupted/previous-cycle tasks incl. `docs/TASKS.md` Ready-for-AI, uncommitted WIP) and Phase 0.5 (write SPEC.md before PLAN/tasks), plus task-field `Spec references`, ACTIVE.md `Spec:` line, and self-audit items for spec traceability + sweep leftovers. `code-reviewer` SPEC/PLAN inputs now include the handoff pair and a 7-point spec quality gate (testable FRs, layer coverage, FR→plan traceability, explicit deps, legacy sweep, rollback, no vague instructions). `feature-implementer` ambiguity order is now task file → `Spec references` sections of SPEC.md → PLAN.md → patterns — spec wins over task-file wording. All three synced byte-identically across `.claude/agents/` ↔ `templates/.claude/agents/`; `.omp/` twins received the same bodies via post-frontmatter transplant (omp frontmatter preserved).
- **Commands reference the spec.** `handoff-implement` instructs agents to read the task's `Spec references` sections ("spec is the contract; task file is the slice") and codifies stuck-task recovery (`cancelled_superseded` + `TASK-xxx-R<n>`). `handoff-review` reviewers cross-reference task intent AND Spec references — spec compliance is the primary correctness bar.
- **Verification.** `model-guard-tier` 20/20; consistency suites 309/309; full vitest 2203/2203; all `tests/handoff/**/*.test.mjs` green except two confirmed pre-existing HEAD failures (`worktree-hook-bypass` stale-spec-guard count, `taskWatchdog` case 5 — both fail identically on stashed HEAD) and one environmental spawn-timeout flake (`provision-worktree` case 8, all substantive checks pass).

## 2026-09-18 — TASK-042 live omp steer smoke

- Added the identifying marker `Dấu hiệu test steer: con số bí mật là 847291. (OMP-STEER-TEST)` to the root `PROJECT_IMPORTANT.md` and verified a real omp v18.1.15 session returned `847291` without reading the file: `session_start steer PASS`.
- Attempted live compaction in interactive omp sessions. A large filler turn triggered `Auto-handoff completed` but omp reported `Compaction freed too little context ... The most recent turn alone is too large`; explicit `/compact` then reported `Compaction failed: Nothing to compact (session too small)`. No clean post-compaction model turn was produced in-session.
- **Resolved via transcript forensics (same day).** Inspecting the real omp session transcripts under `~/.omp/agent/sessions/` showed the long-running session `2026-09-18T07-39-12-609Z_...` produced two genuine `compaction` events (07:59:24Z, 08:02:35Z) — and each is immediately followed by a `ukit-hook-context` custom_message containing the marker `847291`. `session_compact steer` is therefore **PASS**; the exact-once `sendContext(pi, merged.context, 'steer')` path in `.omp/hooks/pre/ukit-bridge.js` is confirmed live on omp v18. No `'steer'`→`'nextTurn'` fallback needed.
- Temporarily lowered `.omp/config.yml` `compaction.thresholdTokens` to 2500 for the smoke attempt, then restored the source value to 350000.

## 2026-09-18 — C20 closeout: PROJECT_IMPORTANT.md shipped in 2.5.0; reviewer advisory fixes in 2.5.1

- **C20 (TASK-036–048).** `PROJECT_IMPORTANT.md` feature landed per `docs/PROJECT_IMPORTANT_SPEC.md`: seed-once owner file (never rewritten, byte-fidelity), SessionStart hook (first position), omp bridge mapping, AGENTS.md fallback, status/doctor diagnostics, uninstall backup+preserve, sensitive-value gate integration. Published `@ngockhoale/ukit@2.5.0`.
- **Post-release advisory fixes (2.5.1).**
  - `src/core/projectImportant.js` + both `project-important.mjs` mirrors: `import { stat as lstat }` followed symlinks — the odd-open-error fallback mislabeled broken symlinks `missing` and symlink-to-file `unreadable` instead of `unsafe-type` (spec §6.1). Now imports real `lstat`; parity-locked across all three copies.
  - `inspectProjectImportant`: `path.join(projectRoot, …)` ran before the try block — a non-string `projectRoot` threw TypeError instead of degrading to `unreadable`, overstating the "no documented entry point throws" header guarantee. Guard added in src + both mirrors.
  - `src/core/uninstall.js`: `plan.exhausted` (101 backup-name collisions) was set but never surfaced — silent skip with no backup. Now emits a `backupWarnings` line telling the user to free a slot and rerun.
  - `tests/integration/packageArtifact.test.js`: headroom comment corrected (real ~0.22%, not "~5%"); packed-install smoke now asserts `project-important.sh` is SessionStart index 0 (spec "must be first"), not merely present.
- **Verification.** `projectImportant` + parity + hook + uninstall suites 124/124 green; `packageArtifact` 11/11 green (packed-install smoke confirms index-0 wiring).
- **Deferred.** TASK-042 advisory: live omp smoke on the 'steer' path needs a real omp session — environmental, not repo-fixable here.


## 2026-09-22 — Cycle C45: token & latency diet + advisor/diff-review removal

- Removed dead/hint-only advisor config surface (`router.advisor*`, `orchestration.advisorEnabled`, `advisorField`) and the sidecar diff-review feature (`postEditReviewPolicy`, `subagents.diffReview*`, `REVIEW_TARGET_TYPE=diff` in code-reviewer ×3 copies, `review=code-reviewer(diff)` route segment, SUBAG-02 rule, UKIT_INTERNALS section). Decision logged in docs/MEMORY.md — omp's native `advisor.enabled`/`modelRoles.advisor` is the lane if a second opinion is ever needed again.
- TASK-001: `tokenPipeline.outputMaxTokens` (600) / `outputMaxLines` (40) config; compression skipped entirely when output already fits (no tee write, no forced re-read); request keys now include exitCode + budget.
- TASK-002: omp `session_stop` → `session-episode.sh` wired in ukit-bridge (advisory, released-stop paths only) — memory v2 episodes now accumulate under omp.
- TASK-003: hook deadline audit — all 23 .sh + 3 .mjs hooks already deadline-armed or bounded; extended hookWatchdogCoverage.test.js (WRAPPER_SPAWN pattern closed the reinject-context.sh blind spot).
- TASK-004: dead `memory.autoCapture` removed; `maxInjectionTokens` clamp widened to [160,640] honoring config.
- TASK-005: system prompt diet — AGENTS.md 17055→13113B (~23%); all RULE markers + manifest anchors intact; UNATTENDED-02 now 2 attempts / 2 strategies.
- Reviews: T001+T005 needed one fix round (cache keys; missing Executor Report + size); all 5 approved/approved_minor.
- Pre-existing failures exempt (verified on clean tree): docContracts dead-docs (docs/pstack orphans), docRegistry coverage, ompDocsSync HISTORY.md.

## 2026-09-23 — C46: User-Level .ukit layer

- Added `~/.ukit/` user layer (os.homedir — Windows/Linux/macOS correct), immutable on `ukit update` (mergeStrategy: skip), canonical API: `src/core/userPaths.js`, `src/core/memory/userMemory.js`, `src/core/userPlaybooks.js`.
- Merge-per-key precedence: project config wins keys, user wins personal data; `loadRuntimeConfig(projectRoot, {homeDir})` deep-merges defaults←user←project; invalid user-only config warns + falls back (errors.length>0 gate).
- Install seeds user layer (`platform.user.yaml` + `templates/user/`); router + route-task.mjs mirror are user-layer aware; `ukit playbook` CLI; `ukit memory --user`; doctor user-layer section.
- 10 tasks, 3 waves, 1 fix round; all approved. Model-tier guard overridden (single-model gateway devin/swe-2).

## 2026-09-23 — C47: v3 reshape remainder

- `riskFloor` + reason codes on routes (FR-002/003): `deriveRiskFloor` in taskRouting.js + route-task.mjs mirror; `risk=high-risk(<codes>)` route-line segment; stage key `routing.rigor.stage`.
- Fast Path (FR-004): `deriveFastPath` eligibility + `suppress:` segment; stage key `routing.fastPath.stage`.
- Monotonic escalation lite (FR-005): `computeRiskEscalation` + `escalate=` segment; stage key `routing.escalation.stage`; ledger risk gate (TASK-005).
- Fixture corpus (FR-007): `tests/fixtures/v3RouteCorpus.js` — 28 cases EN+VI, per-code coverage via real `deriveRiskFloor`.
- Ceremony measurement (FR-008): `scripts/bench/v3-ceremony.mjs` + `tests/benchmarks/v3Ceremony.test.js`; measured delta modest (suppressed=12).
- All stage keys default `off` — byte-identical legacy routes. 7/7 tasks approved after 1 fix round; model-tier guard overridden (single-model gateway).
- Release: 3.0.0 published to npm (2.8.0 deprecated — re-versioned as major for UserLayer/ProjectLayer).

## 2026-09-23 — Template root split (templates/ → template_project/ + template_user/)

- `templates/` renamed to `template_project/`; `templates/user/` moved out to `template_user/` — two clearly-separated template roots, per user request.
- `buildPathConfig` gains `userTemplatesRoot` (`<packageRoot>/template_user`); user-layer install plan resolves `sourceTemplate` against it; `platform.user.yaml` sourceTemplates are now relative to `template_user/` (no `user/` prefix).
- `package.json` `files` ships both roots; `.npmignore` un-ignores updated; packed/unpacked budgets bumped (2,325,000 / 7,475,000) since `template_user/` now ships.
- Dev mirrors (`.claude/ukit/`, `.claude/hooks/`) re-synced from `template_project/` — they had drifted (missing C47 riskFloor/fastPath/escalation code).
- Fixed pre-existing failures surfaced along the way: `packageVersion` major-2 pin (now plain semver), runtime config version 2.7.11→3.0.0, `routeCatalog` manual map for 15 principle skills, `packageArtifact` files-loop skipping `!` negations, `artifactReferenceIntegrity` allowlist for runtime `.ukit/` paths.

## 2026-09-23 — C48: v3 reshape remainder (M05.2 + shadow rollout + rename sweep)

- **M05.2 conformance rescope**: `manifests/engineConformance.yaml` (3 classes × 3 hosts, support/evidence/note cells) + `docs/ENGINE_CONFORMANCE.md` + `docs/HOST_CAPABILITY_MATRIX.md` (omp stop-gate → tested) + `tests/consistency/engineConformance.test.js`. `ukit doctor --conformance` prints the 9-cell matrix.
- **Shadow stage semantics**: `riskEscalation.stage` stamped on routes; execution-ledger suppresses `verification-evidence` demand when `stage === 'shadow'` (fail-closed on absent/malformed stage).
- **Stage-key rollout**: shipped `template_project/ukit/storage/config.json` + repo `.ukit/storage/config.json` flipped `routing.{rigor,fastPath,escalation}.stage` off → shadow; `docs/pstack/MIGRATION_ROLLBACK.md` updated; `tests/manifest/stageRollout.test.js` pins rollout state.
- **Rename sweep**: 17 live docs swept of stale `templates/` refs; `tests/consistency/templatePathStaleness.test.js` guards against regression (LIVE_DIRS/LIVE_FILES allowlist, historical trees excluded).
- 5/5 tasks approved after 1 fix round (T005 dead-code LIVE_DIRS). Model-tier guard overridden (single-model gateway).
- Release: 3.0.1 published to npm (template split shipped as patch per owner decision — breaking-scale changes stay on 3.0.x until the wave completes).

## 2026-09-24 — Cycle C55: ukit-memory W0 baseline (queued roadmap activation)

- **Inventory** (`docs/AI_HANDOFF/inventory/memory-io-inventory.md`): 26-row reader/writer call graph — 15 required + 11 discovered consumers across src/core/memory/*, CLI, route-task.mjs, reinject-context.mjs, session-episode.sh.
- **Fixtures** (`tests/fixtures/memory-baseline/`): 14-category synthetic corpus (same-name repos, rename, worktree, user-only, stale, superseded, conflicting, prompt-injection, secret-synthetic, corrupt/invalid JSON, legacy-v1, candidate/overlay, purge+restore) + manifest; no real secrets.
- **Baseline harness** (`scripts/bench/memory-baseline.mjs` + `inventory/baseline-report.{json,md}`): 40 commands — tests, npm pack dry-run, CLI/route/PreCompact latency, multi-process write burst (lost-update NOT reproduced 40/40), corrupt-store byte-preservation verified.
- **Policy lock** (`inventory/policy-definitions.md`): current-recall, missing/corrupt fallback, user/repo precedence, TTL, episode opt-in, privacy budget — G0 proposed gates recorded.
- 4/4 tasks approved_minor, 0 fix rounds; pushed b848d459. W1–W6 remain queued for next cycles; queue remainder: decision-first-runtime, data-foundation.

## 2026-09-24 — Cycle C56: decision-first-runtime G0 feasibility/baseline

- **Owners inventory + reconciliation** (`inventory/owners-inventory.md`, `baseline-reconciliation.md`): existing routing/contracts/decision-client/ledger/resumable-run/memory-v2/diagnostics mapped; baseline 3.0.8.
- **Host capability matrix** (`inventory/operation-capabilities.yaml` + `operation-capability-matrix.md`): omp cells live-probed (spawn/handle/cancel/event via proc://); claude-code capped `observed`; codex completion-event unsupported per ENGINE_CONFORMANCE.
- **Metrics + corpus + runner** (`benchmark/metric-spec.md`, `benchmark/corpus.yaml`, `scripts/bench/decision-runtime-{metrics,baseline}.mjs`): external_wake_rate, quality rubric, forbidden failures, 9-run default, schema-valid reports.
- **G0 verdict** (`inventory/g0-verdict.md`): supported_path_found scoped to **omp only** — GO for G1 on omp; claude-code/codex lack proven handle+event+resume.
- 5/5 tasks approved_minor, 1 fix round (spawn/execSync timeouts → scriptsToolchain baseline parity); pushed 563b0d36. G1–G7 remain queued; queue remainder: data-foundation, ukit-memory W1–W6.

## 2026-09-24 — Cycle C57: ukit-memory W1 (identity/eligibility/authority read path)

- **Project identity** (`src/core/memory/projectIdentity.js` + detectProjectContext/runtimePaths): host-owned registry at `~/.ukit/storage/projects/registry.json`; realpath→git-commondir→alias(deny)→mint under `withFileLock`; corrupt→`unverified` never overwritten; rename keeps ID; `package.json.name` display-only.
- **Eligibility policy** (`src/core/memory/policy.js`): pure `resolveEffectiveScope` + `eligible()` deny-by-default (status→expired→unverified-provenance→user-scope→repo-binding); `project_id=null` denied unless explicit `legacyNullProjectId:'compat'`; `projectAliases` for registry-attested legacy-name binding.
- **Typed loader** (`loadRecordsDetailed`/`loadUserRecordsDetailed`): `ok/empty/missing/corrupt/disabled/migrating` states across recordStore/storeV2/storeV2Loader/userMemory/analogy; corrupt never falls back to legacy or blind injection.
- **Policy wiring** (`retrieval.js` + `runtime/memory-policy.mjs` mirror): `eligible()` replaces recordWithinScope; `policyVersion` in cache key; mirror is read-only resolver (no minting); parity tests pin identical verdicts.
- **Callsites** (memory.js CLI, route-task.mjs, reinject-context.mjs): effective project ID bound to search/recall/expand/getContextInjection; no v2/legacy dup; null-ID no cross-repo; stale PreCompact snapshot filtered. Bonus fix: pre-existing D2b in-flight migration race in storeV2.js.
- 5/5 tasks approved (0 fix rounds); pushed a432eab0. W2–W6 remain queued.

## 2026-09-24 — Cycle C58: ukit-memory W2 (safe writes, schema, governance)

- **Schema** (`records.js`): versioned extension — evidence refs bounded, valid_from, revision, supersedes lineage, trust_tier (incl. legacy-unverified), reason codes; unknown status/schema_version>2 → archived + reason, never auto-active.
- **Write guard** (`writeGuard.js` + scanner ext): redact/reject engine; private-key-block, multiline, generic-credential patterns; matched values never in errors/telemetry. Twin .mjs intentionally unchanged (hook PASS pins).
- **Durability** (`recordStore.js`/`fileOps.js`): generation counter, tombstones in-doc, quarantine-copy mode 0600 on corrupt (never auto-overwrite), fsync option, StoreCorruptError.
- **mutateMemory** (`mutateMemory.js`): single guarded write entry — ops add/update/forget/promote/episode/migration/learningCandidates/deltaOverlays/restore; optimistic expectedRevision + idempotency journal; storeV2/userMemory rewired; saveRecords→op:'restore' only.
- **Lifecycle** (`store.js`/`migrate.js`/`token/index.js`): forget→archive, purge→tombstone + deletePromptCacheEntries sweep; migrate merge via op:'restore' skips tombstoned fingerprints, trust_tier legacy-unverified; purge non-resurrection across v1 re-migration/restore/import/cache/mirror.
- **Classification** (`writeClassification.js`): deterministic ADD/ENRICH/SUPERSEDE/NOOP/REVIEW; REVIEW=archived+meta.review_status, bounded queue 64; user-edit-conflict guards.
- **CLI** (`memory.js`): all writes via mutateMemory; export redacted at store level (both lanes) + CLI layer; purge cmd; --user lanes guarded.
- 8/8 approved (1 fix round: TASK-007 store-level export redaction); pushed 3dfa2c66. W3–W6 remain queued.

## 2026-09-24 — Cycle C59: ukit-memory W3 (storage/retrieval benchmark, gate G3)

- **Corpus** (`scripts/bench/memory-corpus.mjs`): synthetic generator, seeded deterministic, tiers small/medium/large, planted relevant/stale/foreign records; no real user data.
- **Metrics** (`memory-metrics.mjs`): precisionAtK, scopeLeakRate, falseAuthorityRate, staleHitRate, summarizeRuns p50/p95/p99, footprintBytes.
- **Runner** (`memory-bench.mjs`): cold/warm, write burst (40/40 persisted, 0 lost), inproc+cli surfaces, report.json+md.
- **Ablation** (`memory-ablation.mjs`): lexical vs inverted-index vs sqlite-fts5 variants + compare report.
- **SQLite spike** (`sqlite-spike.mjs`): node:sqlite unflagged on v22.22.1; WAL ok; busy_timeout ok; 2×25 burst 0 lost; **backup() unsupported**; footprint 1.30× JSON; CREATE TABLE race noted.
- **Gate G3 verdict: `json`** — correctness breaches identical across variants (shared eligible()/corpus issue, recorded in ADR) + backup unsupported → inconclusive gap resolves to json per FR-011. CLI p95 70ms ≤150ms budget. Artifacts: inventory/c59-*.{json,md}, g3-verdict.{md,json}.
- 6/6 approved (0 fix rounds); pushed 06a08400. W4 = JSON-hardening branch (G3 chose JSON); W5–W6 remain.

## 2026-09-24 — Cycle C60: ukit-memory W4 (JSON hardening + migration separation)

- **Migration mapping** (`migrateMapping.js`): v1→v2 separated from store migration; deterministic `v1-<sha1>` ids; dry-run full plan; tombstone precedence; alias collision→conflict; pending candidates→trust_tier candidate+stale; legacy-unverified backfill; corrupt files counted never empty.
- **RMW hardening** (`recordStore.js`/`fileOps.js`): generation = max(supplied,on-disk)+1 monotonic; crash hooks pre-rename/post-doc-write; bypass audit clean (all writes via mutateMemory).
- **Inverted index** (`recordIndex.js`): bounded in-process, generation-keyed invalidation, scan fallback; retrieval p95 0.54ms vs lexical 2.64ms, identical p@5.
- **Backup/restore** (`storeBackup.js`): createBackup/restoreBackup via mutateMemory op:'restore' (tombstone precedence); diagnoseStore read-only; copies 0600; dry-run zero-write.
- **Policy floor fix** (`policy.js` + mirror): trust_tier now narrows eligibility (candidate/observation not admitted as authority); POLICY_VERSION w1-2; corpus labeling fixed → bench medium p@5=1.0, scopeLeak=0, falseAuth=0, stale=0.
- **CLI** (`memory.js`): backup/restore/doctor/v2 migrate --dry-run; doctor never mutates; medium CLI p95 82ms ≤150ms G3 budget.
- 6/6 approved (0 fix rounds); pushed 2028fdd2. W5–W6 remain queued.

## 2026-09-24 — Cycle C61: ukit-memory W5 (provenance recall, freshness, dual-score)

- **Freshness** (`memoryFreshness.js`): fs:<mtime>:<size> fingerprints + sha1 + watermarks (string vs locator, numeric vs observed_at/revision); ≤8 stats, escapes never followed, never rejects; label not verdict.
- **MemoryHit** (`memoryHit.js`): schema (id/type/scope/citation/observedAt/freshness/reasons); rankHits = eligible() gate + scope narrowing (shared LEGACY_SCOPE_MATCH/RECORD_TYPE_WEIGHTS exports) + composite lexical+type+evidence+recency; confidence never read; dedup by id.
- **Retrieval integration** (`retrieval.js`): rankHits owns ranking both paths; scan pre-filters score>0 for index≡scan parity; freshness post-limit; command watermark lazy getHeadSha; bench p@5=1.0, p95 0.04ms inverted.
- **Surfaces** (`memory-freshness.mjs` mirror + reinject/route labels + CLI): [stale] tags on rendered items; new `expand` op; mirror watermark-free (non-file→unknown); parity tests.
- M05-04/05 EXP deferred (need own canary/ablation gates). 4/4 approved (0 fix rounds); pushed 007c7f05. W6 remains.

## 2026-09-24 — Cycle C62: ukit-memory W6 (rollout, e2e, security, canary, release prep) — FINAL WAVE

- **Rollout flags** (`memoryFlags.js` + `memory-flags.mjs` mirror): per-plane stages off/shadow/canary/default on resolveConfigStage; killSwitch absolute; canaryProjects exact-id opt-in; shadow receipts bounded JSONL counts/codes/bands only; eligibility off→legacy lane, shadow→measure-only; decision plane off. Fix round: writer canary projectId threading (was dead lane).
- **E2E matrix** (`memoryE2e.test.js` + install/uninstall/artifact/hook ext): install/update/uninstall, corrupt DB, concurrent write, invalidation, offline, hook budget; artifact ceilings raised ~1% (memory/decision growth).
- **Security review** (`memorySecurity.test.js` + w6-security-review.md): 11 tests; fixed 2 real vulns — symlink locator followed (→lstat+realpath containment), restore manifest traversal (→boundary check); recordIndexes ReferenceError. 0 high-severity open.
- **Canary + G6** (`memory-canary.mjs` + g6-verdict.md + c62-canary.json): delta tracking counts/latency/codes only; kill-switch drill pass; storage downgrade = config revert documented.
- **Release prep** (CHANGELOG 3.0.9 draft + c62-release-readiness.md): evidence-only, NOT shipped — verify-release doc-contracts + render-check drift are pre-existing; pack 618 files OK.
- 5/5 approved (1 fix round); pushed 65cc0db2. ukit-memory roadmap COMPLETE (W0-W6). Remaining queued: decision-first-runtime G1-G7.

## 2026-09-24 — Cycle C63: decision-first-runtime G1 (event/operation contract, omp-scoped)

- **Contract** (`src/core/agentRuntime/contract.js`): CONTRACT_VERSION=1, OPERATION_STATES/TERMINAL_STATES, validateTransition (invalid_transition/terminal_reentry/unknown_state/stale_owner via ctx.fencingEpoch), validateSemanticEvent (bounded safePayload, never throws), validateRetry (unsafe classes + unknown → retry_unsafe), validateEventOrder (dup/out-of-order seq), isTerminal. 33 tests.
- **Event store** (`eventStore.js`): JSONL journal + guarded state; register-before-start structural; all 5 crash windows tested (orphaned continuation, truncated tail, state-write gap replay, idempotent re-delivery, atomic fail-closed migration); migration 3× byte-identical.
- **Flag** (`runtimeConfig.js`): `decisionRuntime.contract` pinned, off default, malformed→off; absent → zero agent-runtime dir writes (parity asserted).
- Storage ADR: JSONL+guarded-files prototype chosen; SQLite deferred. omp-scoped per G0 verdict.
- 4/4 approved (0 fix rounds); pushed f4080242. G2–G7 remain queued.

## 2026-09-24 — Cycle C64: decision-first-runtime G2 (owned supervisor, omp-scoped)

- **Artifacts** (`artifacts.js`): bounded output writer — caps, sha256 digests, lifecycle, ENOSPC typed ArtifactError, close fsyncs partial.
- **Liveness** (`liveness.js`): pure classifier — silent_live vs stall vs timeout vs exited; timeout dominates; malformed→conservative silent_live.
- **Supervisor** (`supervisor.js`, 508 lines): createSupervisor — owned-only spawn, (pid,startTime) fence, serialized transition chain per op, cancel via -pgid group kill, wall timeout → cancel_pending→cancelled, disableLaunches/enableLaunches kill switch (typed refuse, zero writes, evidence preserved), reconcile() delegates to recovery.js. Fix round: real impl recovered after copy-back race overwrote it with stub.
- **Recovery** (`recovery.js` + `decisionRuntime.supervisor` flag): reconcileOwnedOperations — start_unconfirmed/orphan_possible/live_mismatch/exited_unconfirmed/launch_disabled/stale_owner + idempotent terminal backfill; flag off default; zero spawn/kill proven by spies.
- 4/4 approved (1 fix round: TASK-003 impl restored); pushed d646eb5e. G3–G7 remain queued.

## 2026-09-24 — Cycle C65: decision-first-runtime G3 (decision scheduling, omp-scoped)

- **Filter** (`src/decision/runtimeFilter.js`): deterministic pre-filter — terminal→local_transition/critical, progress coalesced by opId+class, stalled/timeout→policy or runtime.stall_action.v1, ambiguities→runtime.wake_needed.v1, permission/input→escalate, malformed→ignore.
- **Scheduler** (`src/decision/runtimeScheduler.js`): 3-tier queue — critical bypasses bound/coalescing; progress latest-wins coalescing; typed queue_full/fallback; throw→invalid, timeout→timeout; close() clears timers, DrainReport.
- **Decide** (`src/decision/runtimeDecide.js` + registry runtime family): model called only for registered model_decision keys (spy-verified); all failure modes → frozen conservative fallback; DECISION_KEY_PATTERN allows snake_case; `decisionRuntime.scheduler` flag off-default.
- **Measurement** (`scripts/measure-decision-gateway.mjs` + inventory/g3-gateway-measurement.{json,md}): live probe — gateway reachable but rejected all 20 tool-batch calls (endpoint-rejected) → availability=unavailable, cost=unknown, latencies null; honest no-fabrication verdict.
- 4/4 approved (0 fix rounds); pushed 57fa2eae. G4–G7 remain queued.

## 2026-09-24 — Cycle C66: decision-first-runtime G4 (VM vertical slice, omp-scoped)

- **planCompiler** (`planCompiler.js`): 5 frozen opcodes (RUN/WAIT_EVENT/BRANCH/COMPLETE/ESCALATE), maxNodes=8, deep-frozen ValidatedPlan, sha256 planVersion, typed error codes; pure module.
- **vmEngine** (`vmEngine.js`): register-before-start structural; journal-replay truth + plan-state cache; consumptionKey idempotent consume (dup/OOO typed no-ops); zero classifyFn on routine transitions; ambiguous side-effect → recovery_required never replay; injected startFn/classifyFn seams.
- **Fault injection** (`vmFaultInjection.test.js`, 9 tests): full SPEC §5 matrix on composed path — crash before/after continuation registration, post-append/pre-consume re-consume (1 transition), post-consume/pre-state-write journal-derived, truncated tail fail-closed, journal_corrupt; found+fixed real rehydration gap (plan seed persisted, ensureInst rebuild).
- **Flag** (`decisionRuntime.vm`): off default, validated, parity test.
- 4/4 approved (0 fix rounds); pushed 495d79b2. G5–G7 remain queued.

## 2026-09-24 — Cycle C67: decision-first-runtime G5 (adapters/context/quality, omp-scoped)

- **Adapters** (`adapters.js`): generic + Vitest selected parser; raw bytes only via artifactRefs; secret lines redacted; indeterminate never passed.
- **Context** (`context.js`): frozen BoundedContext; byte budget incl. framing; eligible() gate per record; stale→omitted, unverified labeled+quoted; omissions always recorded.
- **Completion gate** (`completionGate.js`): precedence FAILED>FIX_REQUIRED>MORE_EVIDENCE>PASS; modelJudgment 'pass' never overrides failed checks, non-pass downgrades; vmStatus failed→FAILED, recovery_required→FIX_REQUIRED; frozen verdict.
- **Quality shadow** (`qualityComparison.js`): pure replay vs recorded ledger — agree/stricter/looser/unverifiable kinds; stricter counted in falsePassBlocks; 4 pinned flags decisionRuntime.{adapters,context,completion,quality} off default.
- 4/4 approved (0 fix rounds); pushed 00da5f04. G6–G7 remain queued.

## 2026-09-24 — Cycle C68: decision-first-runtime G6 (selective optimization, omp-scoped)

- **Promotion** (`promotion.js`): caller-wait policy — frozen typed foreground reasons; handle only for long-class non-critical ops; pure deterministic.
- **Resource policy** (`resourcePolicy.js`): critical always emit; progress coalesce/defer with bounded maxDeferMs; unknown/malformed→emit (no drop); frozen result.
- **Flag wiring** (runtimeConfig `decisionRuntime.promotion|resourcePolicy` + supervisor/scheduler consults): shadow = evaluate + bounded in-memory receipts (128 FIFO, never fs); throw/malformed → deterministic fallback; stage resolved per call; off-path byte-identical.
- **Evaluation gate** (`evaluation.js` + `decision-runtime-variant.mjs` + g6-preregistration.md + g6-variant-report.json): paired A/B, pre-registered non-inferiority floor (forbiddenFailures=0 hard gate, score≥baseline−0.05, p95≤baseline) signed before variant run; --runs 9 verdict=non-inferior = rollback-standing (flags stay off); no chars/4 estimates, tokens UNKNOWN.
- 4/4 approved (0 fix rounds); pushed a9a96ce5. G7 remains queued (final).

## 2026-09-24 — Cycle C69: decision-first-runtime G7 (replay/operational delivery, FINAL)

- **Diagnostics** (`diagnostics.js`): journal→explainable timeline + read-only replay (proven via fs/write spies + dir hash); whitelisted code fields only; gap kinds recovery_boundary/external_input/replay_boundary.
- **Support bundle** (`runtimeSupport.js`): privacy-sanitized — counts/codes/timings/sha256 digests only; salted-sha256 pseudonyms; drop-and-count rejects+caps; artifact paths never emitted; double sanitize gate.
- **Flag + limits** (`decisionRuntime.diagnostics` 10th pinned key off default; docs/decision-runtime-replay.md): all 6 SPEC §7 cannot-reconstruct items verbatim + bundle exclusions.
- **Release readiness** (`agentRuntimePackParity.test.js` + g7-install-verify.md + g7-release-readiness.md): pack dry-run 640 files, all 17 agentRuntime modules present; ceilings raised measured+~1%; npm/pkg/tag 3.0.8 parity; NOT shipped — missing push/release/npm; pre-existing failures recorded verbatim.
- 4/4 approved (0 fix rounds); pushed 93ade749. **decision-first-runtime roadmap COMPLETE (G0-G7).** All queued backlogs drained.

## 2026-09-25 — Cycle C70: data-foundation W0 G0 (inventory/baseline)

- 6 inventory artifacts `inventory/w0-*`: capability map (3 engines, closed vocab tested|observed|unknown|unsupported — model-token-usage-events + prompt-cache-signal unknown on all 3), threat model (memory 22 + agentRuntime 17 modules, owner rows), ADRs, provenance/coverage glossary.
- `benchmark/w0-metric-definitions.md` + `inventory/w0-baseline-report.{md,json}`: baseline pinned sha 4e5dcdef, coverage 96/4, all 4 bench flags exit 0 (variance recorded).
- `golden/cases.json` refresh: additive failure/dropped/UNKNOWN gap cases.
- `tests/consistency/w0Inventory.test.js` 7/7 green; evidence-only, zero source/config edits.
- 2/2 approved (0 fix rounds); pushed 68eae685.

## 2026-09-25 — Cycle C71: data-foundation W1 G1 (semantics + privacy)

- **Compatibility validator** (`compatibility.js` + tests): closed violation codes, golden round-trip w/ privacy-floor default.
- **Registry/validate hardening**: additive-only unit/deprecated/privacy_class metadata, `duration_ms` unit check, reason-codes `$defs`; replay.js privacy-floor sanctioned gap fix.
- **Golden fixtures**: corrections UNKNOWN→null, MODEL_TIMEOUT→TOOL_TIMEOUT, +golden-gap-orphan-01; unknown never 0.
- **Privacy boundary proof**: leak-corpus +4 shapes (memory-record/journal-line/ledger-receipt/provider-usage covering w0-threat-model G1–G4 rows), two-gate byte-scan + reason-echo; non-vacuity probed (corpus secret → [REDACTED:*]).
- **Taxonomy honesty map**: w1-field-taxonomy.md + w1Taxonomy.test.js — 11 envelope fields + 18 registry producers mapped to w0 capability cells, verbatim parse, zero fabricated `tested` for claude-code/codex.
- 3/3 approved (0 fix rounds); pushed 9cb5387f.

## 2026-09-25 — Cycle C72: data-foundation W2 G2 (recorder + durability)

- **Observer seam** (`adapters/hookTelemetryAdapter.js`): read-only, allowlist+version gate, UNKNOWN never 0, malformed → null, deadline flush non-blocking.
- **Overhead benchmark** (`scripts/bench/recorder-overhead.mjs` + w2-overhead-benchmark.md): real measured darwin/arm64 M4 — emit p50 0.060ms/p99 0.149ms, flush p50 0.273ms/p99 0.509ms, 593B/record, 720/720 written 0 drops.
- **Real fault injection** (`faults.test.js` + fault-child.mjs): SIGKILL mid-write, chmod-0 EACCES, backpressure, orphan-seg quarantine; torn tail marked, prefix preserved, queue bounded. Fix round 1: case-4 40% flake = lazy `once('exit')` race → eager 'close' promise at spawn.
- **Durability contract** (`w2-durability-contract.md` + w2Durability.test.js): explicit gaps, verbatim cell citations.
- 3/3 approved (1 fix round); pushed ddda3090.

## 2026-09-25 — Cycle C73: data-foundation W3 G3 (measurement/analytics)

- **Store digest** (`analytics/storeDigest.js`): canonical sha256, byte-identical rebuild proof; cohorts.js — UNKNOWN buckets with real denominators (never 0), denominators+aggregates+coverage.
- **Rollout seam** (`rollout.js`): analytics first-class seam @shadow, restrictive-only, malformed→off, killSwitch; chain tests prove receipt `selected≠applied`, causal path max-branch not sum.
- **Measurement contract** (`w3-measurement-contract.md` + w3Measurement.test.js): digest caps, cohort keys+UNKNOWN rule, rollback = derived only, facts untouched (sha256 walk byte-identical).
- Serialized waves (001→002→003) per mid-wave dep. 3/3 approved (0 fix rounds); pushed 2c6d8632.

## 2026-09-25 — Cycle C74: data-foundation W4 G4 (support)

- **Paths + ownership** (`support/paths.js`, `projector.js`): win32/posix joins; proj-<sha256(key).slice(0,12)> per-project dirs + project_id_source; invalidateSupportView (owned-names only, lstat no symlink follow, typed refusal); stage-off invalidates prior proj dir.
- **Import hardening** (`import.js`): single-prefix unwrap for OS-zipped folders (root/leading-slash member disables → unsafe_entry_name); symlink_entry via CD external attrs S_IFLNK pre-extraction; nested zip → unsupported_file_type; leading junk → corrupt_central_directory; no symlink follow.
- **Contract** (`w4-support-contract.md` + w4Support.test.js): 65 verbatim citations, 33 reason literals match source, no-network source scan (13 patterns × 6 files).
- 3/3 approved (0 fix rounds); pushed 6ec83ad4.

## 2026-09-25 — Cycle C75: data-foundation W5 G5 (improvement evidence)

- **Stratification** (`cohorts.js` task_type 5th key; `scorecard.js` task_type pairing; cases.json task_type×14 + 4 golden-negative-*): Simpson's-paradox guard; UNKNOWN cohort never dropped/coerced; `--evaluate` exits 1 honestly on negative strata (by design, documented).
- **Perturbation harness** (`evaluation/perturbation.js` + `--perturb` flag): labeled manifest, eligibility-filtered mutations, seeded (seed=42); measured injected:5 detected:5 missed:[] — sabotage surfaces in missed[], not hidden.
- **Evidence contract** (`w5-evaluation-evidence.md` + w5Evidence.test.js): REPLAY_LIMITATIONS + MUTATION_KINDS mapped verbatim; exit-1-by-design documented; evidence-only pinned.
- 3/3 approved (0 fix rounds); pushed 799e490f.

## 2026-09-25 — Cycle C76: data-foundation W6 G6 (closed-loop + rollout, FINAL)

- **KB guard** (`optimizationKnowledge.js`): promoted/applied requires controlled_rollout.evidence_refs AND non-empty alternative_explanations (distinct TypeError); append-only + root-only intact.
- **Advisory validator** (`findings.js`): decision 'unsupported', applied:false, frozen — promotion impossible by construction; indexed rejection reasons.
- **Experiment planner** (`experimentPlan.js`): pure emission-only planControlledRollout({optimization, gate, abort}) — promote ordered by SEAM_MIN_STAGE rank across 4 seams, kill prepended on forbiddenFailures>0/abort, hold otherwise; no fs/config/killSwitch.
- **Evidence doc** (`w6-closed-loop-evidence.md` + w6Evidence.test.js): verbatim citations, purity pins, prepare-only version pin vs HEAD; npm pack --dry-run OK.
- 4/4 approved (0 fix rounds); pushed e52d156a. **data-foundation roadmap COMPLETE (DF-00..13, W0–W6).** All queued backlogs drained.

## 2026-09-25 — Cycle C77: C18 proposal queue — offline slice (benchmark fixtures + host probing)

- **8 fixtures** (F01 schema, bidirectional acceptance): F10-already-minimal (negative control, load-bearing — bad fails on rename/dep/scope not breakage), F05-shared-helper-root-cause, F12-branch-regression (edge-count gate), F07-config-migration (user keys preserved), F08-concurrent-writers (no torn JSON), F02-stdlib-url, F03-command-option, F04-installed-formatter. Corpus now 12 fixtures.
- **Real-host adapters** (`drivers.mjs`): claude 2.1.261 + omp v18.3.0 --help probed verbatim, `realCliVerified:'help-probed'`; codex absent → honest-unprobed throw; contamination sentinel (fakeHome≠realHome asserted).
- **Gated items** (`inventory/c18-gated-items.md`): L01–L04 lifecycle scenarios, live RED→GREEN pressure validation, PT-06/PT-09 pilot — recorded blocked-with-evidence (need spending cap / billable model / pilot GO), NOT dropped.
- Packaging: pack --dry-run 648 files, zero test/doc entries; package.json untouched.
- 4/4 approved (0 fix rounds); pushed 1b199066.
