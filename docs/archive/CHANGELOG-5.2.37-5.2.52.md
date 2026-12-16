# CHANGELOG archive — 5.2.37–5.2.52

## 5.2.52 - 2026-12-14

### Batch 9: UVE verification contracts
- Add regression coverage for conservative selection, semantic additions, ranking, evidence reuse, worker responses, cleanup and resource scheduling. No production execution policy changes.
- Verify native installer selection, CPU, format and checksums across eight prebuilds alongside the existing packed-artifact checks. This is not execution on eight target hosts.
- Trace 28 additional UVE requirements (152 of 800 proven). The opt-in reuse gate checks thresholds between batches; worker replacement and counter reset remain unproven. Protocol-only checks and helper paths without production callers remain partial. No new benchmark or end-to-end platform readiness claim; UVE #500 and #800 remain open.

## 5.2.51 - 2026-12-12

### Batch 8: V5-06 / V5-08 (5 more requirements proven against their sentence)
- `resetVerificationPlanCache()` exported from the verification-plan engine so callers and tests can drop the module-level plan cache deterministically.
- Ledger: 5 claims accepted by independent review (V5-06 #152 managed-template merge trigger through `diffInstallPlan`; V5-08 #2 task identity, state, pending operations and evidence recovered across compaction/resume/clear with duplicate job start and replayed publish intent refused; V5-08 #219/#220 v4.0.0 predecessor state continued with evidence reused and requirement/scope refs retained; V5-08 #42 one capture traced through journal, event log, graph and session binding, same mission via hook and Codex CLI). 9 claims rejected (generic or circular tests, missing clauses, uncalled internal API) stay partial.
- Tests: w171CargoReuse, w171CargoEngineSingle, w171CargoWorkflowImpact, w171ManagedMergeContract, w171CargoEvidenceInvalidation, w172GraphScope, w172SessionRecovery, w172PredecessorUpgrade.

## 5.2.50 - 2026-12-12

### Batch 7: V5-09 / V5-20 / V5-05 (39 more requirements proven against their sentence)
- Stop gate: persisting the SUSPENDED state no longer re-arms two false plan-gate blocks; the exhausted counter is carried only while the plan is still the suspend's own state, so a real plan event re-arms the gate.
- `ukit mission restore`: the reconcile line names an active controller lease held by another session, with its generation.
- `ukit mission plan`: an external blocker that parks only one milestone is shown as a `waiting (external, parks only its milestone)` line with its prerequisite (not duplicated when the next step is itself blocked).
- `ukit status --vi`: Vietnamese routing report (hosts, presets, Director binding, route fallback, config errors, safe diagnosis); preset validity checks the seven canonical UKit presets only (custom agents are never flagged as invalid; a custom file that re-declares a canonical name is reported as a duplicate; quoted names accepted).
- Ledger: 39 claims accepted by independent review (V5-09 x6, V5-20 x15, V5-05 x18; one more was already done; V5-05 #229 withdrawn at final review — no performance-comparison scope test); 29 rejected claims stay partial with the reviewer's reason (inputs read back as provenance, in-process tests standing in for the installed path, untested clauses such as environment change, roles, review or host probes, static fields instead of observed QC runs).
- Tests: w161ReleaseScope, w161OperatorAuthority, w161FalseLoops, w161ParallelAssign, w161RestoreCompare, w161ExternalWait, w162FidelityAdmission, w162FailureReuse, w162SteeringReport, w162EnglishArtifacts, w162InstalledBilingualA/B/C, w163StatusVi, w163DeliveryReport, w163InstalledRouting, w163RouteSchemaDispatch, w163RoleFlowQc.

## 5.2.49 - 2026-12-12

### Batch 6: V5-14 / V5-10 / V5-04 (32 more requirements proven against their sentence)
- Playbook runs: `sanitizeHandback` keeps the explicit `[ukit-task ...]` marker (`markerTaskId`) when a handback is stored in the run, so the task reference survives.
- Mission dispatch: `dispatchStart` records `resources` only when the caller supplies them; the CLI hook path samples the controller host and labels it `source: 'controller-host'` (on Codex it never claims to describe the worker). `scheduleEvidence().peak.resources` reports the observed peak.
- Dispatch: write-capable dispatch records user-owned dirty files it would touch (`userOwnedDirty`); paths are normalised to repo-root-relative (absolute paths and a sub-directory project root match), rename entries in `git status -z` parse correctly.
- `nextDispatchable` orders ready tasks by critical path; dependency cycles no longer cache a cut-short depth.
- Bench: `compareLevels()` in `scripts/bench/parallel-agents.mjs` compares concurrency levels and refuses equivalence when a run recorded no trigger command.
- Ledger: 32 claims accepted by independent review (V5-14 x19, V5-10 x8, V5-04 x5); 29 rejected claims stay partial with the reviewer's reason (installed outcome checked by version only, self-written evidence, values read back as carried forward, static capability tables with no product caller, hand-made inputs instead of observed runs, missing clauses such as provider, policy/source or check scope).
- Tests: w151StagedDelivery, w151GuardDelivery, w151VerifierRecord, w151GoalPlanCarry, w151InstalledConsumer, w151InstalledConsent, w152ReleaseClosure, w152EfficiencyEquivalence, w152VerifierScope, w152ReceiptCurrent, w152HostIdentity, w152ReceiptProvenance, w152PlaybookScope, w153Admission, w153ReadyDirty, w153LaneOutput, w153LandVerify, w153BatchRam, w153ParallelLevels.

## 5.2.48 - 2026-12-11

### Batch 5: V5-16 / V5-03 (31 more requirements proven against their sentence)
- Native bench: `scripts/native/bench-e2e.mjs` resolves the shipped prebuild through `prebuildKeyFor()` (Linux keys carry `-gnu`/`-musl`), so the fallback finds the real binary on Linux instead of a non-existent `linux-x64` folder.
- Ledger: 31 claims accepted by independent review (V5-16 x6, V5-03 x25); 13 rejected claims stay partial with the reviewer's reason (an always-true speedup assertion, a test-only scheduling simulator standing in for the product, input values read back as "preserved", missing clauses such as managed retirement, Cargo workflow, observed counts or the platform boundary).
- Tests: w141NativeBench (asserts the reported speedup equals the measured JS/native median ratio), w141NativeCaller, w141CandidateScope, w142GoalIdentityParallel, w142DecisionSeamInputReady, w142TestPlanDuplication, w142ScopeUserWork, w142PrecedenceInvocationValidation, w143IntakePlaybook, w143RouteAdapters, w143LaneDependency, w143AcceptPromptPermission, w143StaleDecisionRecovery, w143VerificationProof, w143DeliveryProvenance.

## 5.2.47 - 2026-12-11

### Batch 4: V5-07 / V5-15 (29 more requirements proven against their sentence)
- Sol review: a final/plan review result rejected as stale (candidate changed mid-run) now returns the exact recovery ("rerun the same phase on the current candidate"); `sol-review.mjs status` reports per-adapter capabilities (advisor on every engine; plan/final review, task binding and timing scope only on Claude Code, with the reason on Codex/omp). An unidentified host (no `UKIT_HARNESS`, no host session id, no Claude Code marker) is reported as undetermined instead of being assumed to be Claude Code; so is an ambiguous host (two host session ids and no `UKIT_HARNESS`), even when `CLAUDECODE=1` is inherited.
- Sol timing: `computeSolTiming.missing[]` lists each unobserved round or remediation with the exact prerequisite to observe it; totals sum only observed values, never a gap as 0.
- Sol advisor: findings keep the model-cited `evidence` and `fix` (clipped to 300 bytes, secret-scrubbed).
- Ledger: 29 claims accepted by independent review (V5-07 x12, V5-15 x17); 30 rejected claims stay partial with the reviewer's reason (local pack integrity presented as registry integrity, hand-written evidence, generic job/decision attribution reused across sentences, values read back, missing clauses; one blocker test or one free-form Next trace cited for several unrelated subjects).
- Tests: w134SolRecoveryStatus, w135PlanAuthority, w135PlanCarry, w135StagedCli, w136ScorecardCost, w136SpeedBottleneck, w136EvidenceBinding, w136OwnerReport, w136PlanHandoff, w136ScopeProvenance, w136SafePatchSemantics.

## 5.2.46 - 2026-12-11

### Batch 3: V5-01 / V5-12 / V5-13 (47 more requirements proven against their sentence)
- Mission efficiency compare: `continuationEfficiency` records a workload identity (`workload: {requirements, hash}` of the mission's non-cancelled requirement texts). `compareEfficiency` / `ukit mission metrics --compare` call a delta like-for-like only when both runs recorded the same workload and reached the same acceptance (closed vs not); otherwise it lists `workload-unrecorded` / `workload-differs` / `acceptance-differs`. Turn count is an outcome, never the workload.
- Hook stdin boundary: `readHookInput` returns an `observed` report (received/delivered bytes, completeness, UKit's own byte truncation) and states `hostTransformations: 'not-observable'` instead of claiming the host changed nothing; `completePayloadPath` is only a real temp file holding every received byte. The CLI JSON line now includes it.
- Bench record: `scripts/bench/parallel-agents.mjs` writes the run environment (commit, package, host/OS/node, config, CPU/RAM/storage, allowed compute) and the exact workload; `--test-scope` / `--input-fixture` / `--provider` / `--quota` are taken from the invocation, undeclared ones are recorded as `UNKNOWN` (listed in `undeclared`), a declared-but-blank scope is refused before any agent starts.
- Worktree snapshot carries the branch (null for a detached HEAD).
- Ledger: 47 claims accepted by independent review (V5-01 x34, V5-12 x8, V5-13 x5); 26 rejected claims stay partial with the reviewer's reason (fixed labels, turns used as workload, test-injected quality values, no-op update path, generic closure checks).
- Tests: w131HostPayloadBoundary, w131SolPacketObligations, w131SolRecoveryRefs, w131AdmissionAttribution, w131ClosureInventory, w132SolCandidateBinding, w132ClosureCli, w132DispatchStatus, w132EfficiencyCompare, w132EvidenceAudit, w132Reevaluation, w132ResumeRecovery, w132WorktreeIdentity, w132DeliveryClosure, w132RunRecord, w133LeanDeletionProof, w133TestPortfolio, w133BenchRunRecord, w133ComparatorDecisions, w133ConcurrencyLevels, w133CompilerFreeConsumer.

## 5.2.45 - 2026-12-11

### Batch 2: V5-17 / V5-18 / V5-19 (24 more requirements proven against their sentence)
- Memory access limits: `expand` never hands a record across a project binding (aliases honoured) or to another task's scope, and never serves a forgotten record; superseded history stays readable. `ukit memory expand <id> --task <id>` applies the task limit from the CLI.
- `forget` now marks records with reason `forgotten` (new record reason), so forgetting an already-superseded record also closes `expand`; forgetting an already-forgotten record stays a no-op.
- Ledger: 24 claims accepted by independent review (V5-17 x19, V5-18 x4, V5-19 x1); 15 rejected claims stay partial with the reviewer's reason (circular identity checks, values set by the test and read back, unproven dependency gating).
- Known limits: a superseded record forgotten before 5.2.45 has no `forgotten` marker - run `ukit memory forget <id>` again to close it (now re-marks it); a downgrade to 5.2.44 reads `forgotten` as `manual`; the task limit applies when a task id is given (`--task`); with memory v2 disabled the legacy `expand` path keeps its old behaviour.
- Tests: `w121MemoryAccess`, `w121MemoryUpgrade`, `w122ParallelIndependent`, `w122HostIdentity`, `w122RoutineDefaults`, `w122RestoreIdentityAxes`, `w122VerifierProvenance`, `w123PlanOutcomes`, `w123MemoryControl`, `w123InterruptedUpdate`, `w123InstalledConsumer`.

## 5.2.44 - 2026-12-11

### V3.9 working behaviour restored (owner direction)
- Stop completion gate is back "full như V3.9": `.claude/settings.json` registers Stop again (`hook-chain-runner.mjs` -> `completion-gate.sh` -> `stop-coordinator.mjs --evaluate-stop`). A turn that claims or implies completion of an implementation/mutating/operational task without its required evidence (write, verification, repro, release publication, playbook evidence) is sent back to continue; it releases on owner STOP, read-only/question/trivial tasks, real external blockers, genuine owner-only needs, the continuation cap with a state-fingerprint hand-back, and on any gate crash (bounded breakers). New in v5: a final message that hands doable steps back to the owner ("bạn chạy…", "gửi tôi kết quả") is also sent back. omp coordinates through its bridge `session_stop`; Codex (no hooks) keeps the instruction rule plus `ukit mission close-check`. `ukit update` keeps/re-adds the gate and only retires the old `task-watchdog.sh` Stop entry.
- Clone / exact copy: "y chang", "giống hệt", "identical/exact copy", "replicate the <schema|module|page>", schema/data/env parity and env moves (QAS->PRD; dev/test->prod only with a migrate/deploy/sync/copy verb) are recognised as clone asks; bare "không sót", "identical to", "replicate function", "exact copy constructor", "docs in parity with", "dev to live" or a question about an env move without a change verb are not (a plain "làm giống trang X" stays a reference ask). They route non-trivial (project docs + code map load) and the router/playbook require a full source inventory (all files incl. migrations; DB tables, columns, indexes, functions, views, live when reachable), building all of it, diffing target vs source and closing every gap before replying.
- No translation step for Vietnamese prompts: the original is always read directly as the source of truth for requirements, project terms and names; internal work (thinking, plan, code, worker briefs) stays English; the owner report stays Vietnamese. A stored English note may only be used next to the original. Restore lines, worker briefs and Sol packets no longer demand `mission normalize` first.
- No hand-back: the final-report instruction forbids handing back steps the agent can run, read or check itself and stopping after one sub-step; the file-guard refusal now points at a safe alternative instead of telling the owner to make the change.
- Package ceilings raised for the restored gate code (packed 3.7 MB, unpacked 12.5 MB).
- Tests: `stopGateMatrix`, `stopHandbackDetect`, `parityCloneRouting`; Stop-retirement/contract/omp/journey tests rewritten to the restored semantics; language tests updated to the no-translation policy.

## 5.2.43 - 2026-12-11

### Opus is the default main model again (owner direction)
- The main session defaults to Opus (Tier 3): `.claude/settings.json` ships `model: "opus"`, and `orchestration.orchestratorModel` (runtime config, Codex adapter hint) is `claude-opus-5`. The main orchestrates and decides (plan, root cause, review verdict, acceptance); working models are chosen per lane automatically - coding lanes go to Tier 2 workers, lite chores to lite, small edits stay inline - and the main verifies each worker's diff and tests itself. omp already starts fresh sessions on the `slow` role; Codex cannot bind a model (unchanged).
- Instructions: the main also spots in-scope follow-up the task needs (missed callers/mirrors, docs, tests, an exposed regression) and does it in the same cycle, without asking and without growing scope.
- Update migration `orchestrator-opus-v3`: a UKit-managed `settings.json` still on the shipped v2 pair (`sonnet` + effort `medium`) moves to `opus`; any other value (changed effort, custom model) and anything in `settings.local.json` is left alone. To keep Sonnet, pin it in `.claude/settings.local.json`.
- Tests: `opusDefaultMain` (shipped defaults on every surface, Opus main resolves to smart, owner pin wins, coding lanes delegated with main verification, escalation keeps analysis on the main); migration tests rewritten for v3.

## 5.2.42 - 2026-12-11

### Gap-closing wave 11 (8 more V5 requirements proven against their sentence)
- Product fixes (mission goal): the goal activation event records the host's goal support level (`ukit-continuation` today; a native goal probe is a documented seam that no caller uses yet, and the continuation still runs through UKit) with the adapter version and lifecycle limits that follow the fallback reason; the `goalStatus()` API returns it (not yet printed by `ukit mission status`).
- Product fixes (mission schedule): dispatch rows carry their task id and task revision.
- Product fixes (release): the staged release update path fails closed when no candidate fingerprint is known (never verified from upgrade evidence alone).
- Tests: wave-11 suites for release evidence, prebuilt clean installs, staged updates, journal checkpoints, goal support, schedule binding and exact dirty paths with spaces.
- Ledger: 4592 done, 7139 partial, 48 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.41 - 2026-12-11

### Gap-closing wave 10 (189 more V5 requirements proven against their sentence)
- Product fixes (memory identity): resolving a project identity with minting stamps `.ukit/storage/project-identity.json` in that root; a moved repo recovers its memory by alias only when the stamp matches, every recorded root is gone and exactly one alias matches - otherwise it fails closed (a repo moved before this update has no stamp yet and is not recovered).
- Product fixes (mission): `plan next` respects `after` dependencies; worktree allocation records dirty paths (capped at 200, `dirtyTruncated`); schedule evidence names its host (UNKNOWN when missing); dispatch can carry an opt-in `packet` (anchors, playbook, proof) - no engine emits it by default; `mission cleanup` help states that nothing is removed today and every claimed worktree is reported as kept.
- Product fixes (acceptance evidence): proof is stamped with its platform and arch and goes stale with `environment-changed` when they differ (a runner-reported Node major is compared only when both sides carry one; the CLI's own Node is not stamped); re-recording the same check after an environment-only change records fresh proof; close-check reports every stale reason.
- Product fixes (release): the staged release report names the candidate fingerprint and a verified update path (labelled unverified without upgrade evidence for this exact candidate fingerprint); release verification records OS release, CPUs, memory and git HEAD.
- Tests: wave-10 suites for staged reports, stop provenance, plan readiness, closure acceptance, dispatch binding, recovery identity and memory provenance.
- Ledger: 4584 done, 7147 partial, 48 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.40 - 2026-12-11

### Gap-closing wave 9 (432 more V5 requirements proven against their sentence)
- Product fixes (mission/release safety): the Codex publish guard resolves the npm dist-tag a publish targets (literal `--tag`, else `publishConfig.tag`, else `npm config get tag`) and refuses with `channel-unverified` when the command cannot settle it - shell expansion, inline `npm_config_*` or `--userconfig/--globalconfig` overrides, conflicting or non-literal tags, or an untagged publish aimed at another package or folder (positional dir/tarball, workspace, prefix, `cd`); mutation intent/receipt is keyed by attempt with candidate and producer provenance; release recording no longer attributes an unrelated checkout HEAD; worktree cleanup removes nothing without proof the session created the worktree; `mission restore` shows every predecessor session goal with open work.
- Product fixes (language/advisor): `ukit mission raw <P-n>` (promised by the restore Recall line); English prompts take zero normalization calls on the CLI path; stored fidelity losses (literals, force) are surfaced to workers and Sol; the advisor packet carries the English working view; short Vietnamese prompts keep the direct-read policy; the owner report check reads "Can lam them" from its first heading; sol-review uses the canonical sensitive-path filter (`build.npmrc`-style suffixes withheld in review bundles too).
- Product fixes (memory/routing): with a v2 store, PreCompact recall and the router serve active migrated records and drop archived/forgotten ones in off/shadow modes, and PreCompact rebuilds context instead of replaying a cached line; `playbook show` names the routing file and skipped same-id files; test-batches exports the fastest-eligible reuse rule.
- Tests: installed-consumer journeys for owner STOP, Sol intake, memory, native prebuild, Rust skill route and index workload; budget headers for hook-spawning suites.
- Known open: moved-repo memory recovery (V5-17 #261) and the source resolver's name-only alias recovery are tracked as a separate identity task.
- Ledger: 4395 done, 7334 partial, 50 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.39 - 2026-12-11

### Gap-closing wave 8 (more V5 requirements proven against their sentence)
- Product fixes (mission/orchestration): dispatch slots carry an identity and respect per-host `hostSubagentLimits`, and the dispatch record keeps host, worktree, parent agent and the bound cap; decisions bind to task, requirement and candidate; a refused dispatch is not counted as duplicate work and a background job counts as running; a job end is matched across resumed sessions; `verify all` re-verifies stale acceptance criteria; prompt ids continue from the journal's highest `P-n`; `mission capture` reports that it recorded nothing when missions are disabled.
- Product fixes (routing/advisor): a blocked route records its next condition and `retryAt`, as does a Sol cooldown; `sol-review status` shows an advisor summary; Director routing leaves a trace; model tiers are validated and omp `@role` names classify to tiers; route-task caches are keyed on playbook tiers.
- Product fixes (language/reports): language records carry their producer and `normalize --release` exists; the owner report check flags "nothing left" sentences and accepts the English "Remaining" heading; worker excerpts include steering requirements; the journal falls back to the stored prefix when the full-text file is missing; the mission store resolves the repository root for moved trees; Cargo doc-test names with spaces are parsed.
- Tests: the installed-consumer e2e journey is split into five budgeted files; long fixed sleeps replaced by event-based waits (short ordering delays remain where only timestamp order matters).
- Ledger: 3963 done, 7765 partial, 51 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.38 - 2026-12-11

### Gap-closing wave 7 (66 more V5 requirements proven against their sentence)
- Product fixes: concurrent native prebuild installs each use a unique temp file, so two installs no longer race on the same path, and on Windows a rename refused while another install replaces the same file is retried (an identical verified file already in place counts as installed); the closure report and `mission restore` surface missing master-prompt material instead of passing over it; workers get the English view of a prompt next to the scoped original, and a replayed prompt no longer counts its normalization calls twice.
- Release tooling: a staged-release summary separates packaged, published and usable states, with a Vietnamese delivery report; a `twin-trace` audit tool; bench scripts record delegation traces, speed-evidence rules and independent CPU/RAM limits for heavy work.
- Evidence: V5-12 packed-artifact identity (every packed runtime file is byte-identical to source and the tarball matches its reported integrity), DAG gate equivalence, native old/new parity and fallback; V5-02 goal-first dispatch, races and job replay; V5-06 playbook refresh, rule-action proof and registry provenance; V5-15 slot concurrency, landing scope guard, user-owned work and English operating language.
- Ledger: 2868 done, 8857 partial, 54 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.37 - 2026-12-10

### Gap-closing waves 5-6 (about 680 more V5 requirements proven against their sentence)
- Product fixes: on Windows the UVE npx fallback runs `npx-cli.js` through node (spawning `npx.cmd` failed with EINVAL); the Cargo version probe is bounded to 30 s so a stuck rustup shim cannot stall test discovery; worker slots also respect free disk space (256 MB per worker); a dispatch records the observed and effective model tier and whether the route was transformed; a repeated STOP is one effect (`duplicate: true`); an assignment whose text says it is ambiguous or asks for an architecture decision routes to the smart tier, and a cross-module defect raises effort to high.
- Memory: forgotten records are pruned from the persisted BM25 index. Index: cached Cargo plans are keyed on nested crate manifests. Mission: worker task excerpts and resolver on bound dispatch, plan-less job.start replay dedupe, closure report links each requirement to its current verified results, steering revisions record predecessor, source prompt and new requirements.
- Fixes found during release gating: imperative "Defer/Postpone …" requirements are no longer classified as deferred (only explicit status labels such as `Deferred:` are); release:verify no longer leaks an inherited core queue dir into non-core phases; the impact checkpoint (JS and native) retries transient Windows rename failures and accepts an identical content-addressed segment placed by a concurrent writer instead of reporting `error`.
- Windows/Linux evidence: 27 UVE and V5-16 items proven by tests that ran on GitHub-hosted windows-latest, windows-11-arm, ubuntu-latest and ubuntu-24.04-arm (run 48568088771).
- Ledger: 2802 done, 8923 partial, 54 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

