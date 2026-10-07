# STATUS

## Freshness
- Last meaningful update: 2026-10-04
- Updated by: v3.4.14 prepared — advisor-plan skill + create-scope guard; v3.4.13 — handoff-create planning-only + intent separation; v3.4.12 — session-scoped handoff Stop gate (planning sessions no longer hijacked by RUN.md); v3.4.11 answer-first gate posture
- Status confidence: high
- Stale after: 72h

## Archive pointer

The full historical body of this file (previous work, shipped-version debug
threads, autonomy preferences, handoff notes) was moved **verbatim** — not
summarized — to `docs/archive/status/STATUS-2026-09-19.md` on 2026-09-19.
That archive is frozen history; the sections below are the only live state.

## Active work

### 2026-10-07 — Core hook reliability fullstack audit requested (not implemented / not shipped)

- User requests urgent core repair through handoff-fullstack with complete RED/GREEN + independent review evidence, goal >=15 distinct real bugs; never inflate findings.
- Baseline: v3.4.22, main clean before this note, previous RUN C96 Phase done, no unfinished canonical tasks. P1 lite inventory agent `p1-inventory` completed read-only: C96 done/idle, no new task/spec yet; next is Opus handoff-planner. Existing exploration agents completed read-only. Plan-mode exit permitted by harness; no product edits/tests/releases yet.
- Native screenshots read: planning-only RUN Phase planning, Next STOP await separate implementation authorization, yet Stop enforces fullstack continuation. Investigate `stop-coordinator.mjs:959-1050` (Command ignored, unknown transcript intent blocks) and `handoff-intent.mjs` bounded scan/Skill names; source evidence is not yet regression proof.
- Actual Write to host plan path `/Users/lenk/.claude/plans/synthetic-splashing-scott.md` denied twice: `UKit hook chain broke before fail-closed gate(s) ran: handoff-model-guard.sh, context-hardcap-gate.sh`. Do not bypass deny via shell/agent. Read-only telemetry/source traced out-of-project resolveProjectFile throw -> stale-spec-check exit 1 -> chain skips gates and hides original stderr. Add regression tests before fixing.
- Next: finish required lite P1 summary, invoke Opus handoff-planner to create scoped C97 SPEC/PLAN/tasks/evidence ledger and RUN with immutable ExitPredicate; independent plan review, then Sonnet TDD executors in max-2 task worktrees and Opus reviewers, bounded fix rounds.
- Audit lanes: Stop/intent/resume; chain failure diagnostics + stale-spec external paths; context/vision/router hot-path noise and latency; handoff model guard false positives; Windows paths and Claude/Codex/omp adapters; install/update; fullstack committed/deleted-file copy-back safety.
- Each confirmed bug requires source/fixture/expected-actual/actual RED log/minimal fix/actual GREEN log/reviewer rerun. Measure matched hook elapsed time and output bytes before/after, not invented token savings. Reject duplicates/unproven candidates explicitly.
- Verification: targeted existing tests first (`tests/hooks`, `tests/consistency/handoffIntentSeparation.test.js`, installed mirror/adapter tests), then one consolidated `yarn release:verify`; real installed-project smoke and all three engine-shaped fixtures. Keep full logs on disk, short chat summaries.
- Ship only after reviewed verification: version/changelog/docs -> Git push/tag -> GitHub Release -> npm dry-run/publish -> post-publish verifier plus explicit GitHub/tag/npm parity. No release done now.
- Preserve exploration worktrees; never force-remove unrelated/pre-existing work. Copy-back must use immutable base-relative changes including milestone commits, additions/deletions/renames and verify landing before cleanup.


### 2026-10-04 — v3.4.14: advisor-plan skill + create-scope guard (prepared, ship pending)

- New `advisor-plan` skill (planning-only; ledger + bounded tasks + queue), `createScopeVerdict` create-scope guard in `handoff-model-guard.sh` (Claude Code + omp enforced, Codex advisory; kill switch `handoff.createScopeGuard`), `classifyAdvisorRequest` routing (`advisorIntent`), deliberate-future queue contract (`QueueIntent`/`QueueOrder`/`QueueDrain`/`QueueSource`).
- 3.4.14 shipped 2026-10-04: git tag + GitHub Release `v3.4.14` + npm `@ngockhoale/ukit@3.4.14` (post-publish parity verified).
- Queued follow-up (create-scope guard, from review): `handoff-model-guard.sh` blocks `/dev/null` redirects followed directly by a shell metachar (`x=$(ls 2>/dev/null)`, `ls 2>/dev/null||true`) and reads a docs-patch hunk line `--- x` as a file header; `sed --in-place`, `unlink`, `find -delete` are uncovered writers. Fix in the next guard patch.
- Still queued, unchanged: SO-008, SO-009 (evidence-gated on C89-007), GO criteria measurement.
- Queued follow-up: wire `unic-decision` into advisor recognition (e.g. a `route.advisor-intent.v1` decision key, stage off, deterministic classifier as fallback). Today recognition is the deterministic `classifyAdvisorRequest` + route catalog only.

### 2026-10-04 — v3.4.13: handoff-create planning-only (shipped)

- `/ukit:handoff-create` = plan/queue only; Stop gate + resume hook follow the session's latest structured handoff intent (`handoff-intent.mjs`); fullstack completion gate unchanged. Details: CHANGELOG 3.4.13.
- Final review APPROVED; 250 focused tests + full verifier passed (480 core files, 7098 tests; artifact 19/19; docs 24/24). Worktrees secured/removed. Git main/tag `v3.4.13` pushed; GitHub Release published; npm latest = `3.4.13`, post-publish verifier passed after registry propagation.
- Release complete; no pending work for this patch. Actual Codex-host command expansion not live-tested; native fixtures pass. Session fallback cancelled at completion.

**2026-09-30 — v3.4.6 published.** `stop-coordinator.mjs` block decisions now
carry `systemMessage` (`[UKit] Stop blocked — <policyOwner>: <reason first
line>`) so a refused stop shows its reason in the transcript instead of
looking like a silent stall. npm staged-E409 burned 3.4.4/3.4.5 → settled on
3.4.6 (parity verified). Mirror copies (`.claude/` + `template_project/`)
identical; 20/20 liveness tests pass.

**2026-09-29 — v3.4.3 shipped; C91–C93 bug-sweep complete (42 fixes).**
C91 (26) + C92 (13) + C93 (3) closed the confirmed-bug backlog: deny-gate
bypasses (quote/splice/IFS, compact operands), install/uninstall data-loss
paths (typed InstallMetadataError, corrupt-ledger refusal), agentRuntime
supervision (pgid kill, cancel_pending, dead recovery branch), index/codeintel
integrity+freshness, telemetry durability, routing floors, model-tier guard
override anchor. npm staged-E409 burned 3.4.2/3.4.4 → settled on 3.4.3
(parity verified). Follow-up fix `8e63f9bf`: recovery hint renamed
`Full output:` → `Tee log:` (omp artifact:// misread). Open only:
SO-008/SO-009 (evidence-gated on C89-007), GO criteria measurement.

**2026-09-28 — Playbook backlog BL-013..BL-033 CLOSED (C85+C86+C87).**
All three handoff-fullstack cycles shipped same-day: C85 6/6 (bounded
session-history extractor, verification-map table + consumers, review policy,
cross-check depth, verification-depth lanes, fix-loop escalation); C86 8/8
(measured-reliability tier selection + 7 playbook adopters, 1 fix round:
routefp-v3 test-replica sync, manifest seed, skill-ask routing guard,
SessionStart budget 50→60); C87 7/7 (autonomous-run, architecture-decision,
migration, release, prototype + wiredShipAsk, RCC-01 release-cluster contract,
evidence-gated `ukit vm run` live promotion; 0 fix rounds). 16 builtin
playbooks + 19 manifest seeds on main; INDEX all-done; tip `919e9977`.
Archives: `archive/cycle-85/`, `cycle-86/`, `cycle-87/`. Open only:
measure P5/P6 GO criteria on live usage; PB-U release cluster unblocks via
RCC-01 once `ukit install` seeds everywhere.

**2026-09-26 (v3.2.0) — Agent VM / Language-Compiled Runtime phase 2
complete.** All six blueprint items (V-01..V-06) executed, reviewed
(APPROVED-WITH-MINOR ×2), shipped, archived `archive/cycle-82-agent-vm-phase2/`:
- V-01: IR v2 flag gate — `PARALLEL`/`TIMEOUT` parse only behind explicit
  opt-in (`planVersion:'v2'`/`irVersion:'v2'`/`allowedOps`/non-off `vm` stage);
  RETRY = bounded per-node retry policy (side-effect-class aware); v1 plans
  compile byte-identical.
- V-02: `HOST_ADAPTERS` registry (omp/claude-code/codex) + `detectHost` +
  `probeHostAdapter` — honest `unsupported-probe`/`unsupported`, never faked;
  supervisor lane selection with typed refusals; 23 tests incl. real
  subprocess spawn/kill parity. Live in-host E2E still open.
- V-03: `promote(config, evidence)` stage machine off→shadow→canary→default
  with frozen `PROMOTION_CRITERIA` (minSampledRuns=9, quality floor,
  wall/cost ratio) + instant rollback-to-off; `resolveDecisionRuntimeStage`.
- V-04: `planLibrary` `PLAN_PINS` (plan_version_mismatch typed rejection),
  specText per plan, 4th plan `flag-promotion`, replay determinism via
  vmEngine ×2 per plan.
- V-05: `runtime.node_route.v1` + `runtime.node_classify.v1` in
  `runtimeDecide.js`; `createVmClassifyFn` adapter stage-gated on
  `decisionRuntime.vm`; question blocks compile-validated + deep-frozen;
  tool_calls never dispatched; every failure → escalate + fallbackCode.
- V-06: `exportSupportBundle` — sanitized trace+journal into support folder,
  redactDeep + post-assemble scanText re-scan blocks all writes on residual
  secrets, sha256 manifest, 256 KiB deterministic cap; `ukit telemetry
  export-run` CLI (stage-gated, exit 2 on off).

**2026-09-26 — PT-06 pilot 3 arms measured** (report:
`docs/AI_HANDOFF/benchmark/pt06-ab-pilot-report.md`): A bare 53/54, B wording
51/54, C wording+verification-gate 54/54. Finding: leverage is the runtime
fix loop, not guidance text; both prior misses self-corrected in-agent.

**2026-09-26 — decision plane default + migration done.** `decisionPlane.stage`
ships `'default'`; `unic-decision` sole checkpoint all language classes
(`unic-decision-multilingual` refs removed). S1–S4 landed earlier; S5 live
measurement recorded in plan: model runs ~1 severity notch more conservative
than the deterministic floor on review verdicts (disagreement concentrated
on empty/low-severity evidence) — directionally safe.

**2026-09-26 — omp effort defaults:** `task.enableEffort=true`,
`task.maxEffort=high`, `defaultThinkingLevel=high` — lite-tier calls can no
longer fall to `minimal` (gpt-6-luna 400 class fixed).

## Next candidates

1. **`decisionRuntime` shadow → promotion** — dev config at `shadow`; promote
   vm/context/completion/quality to `default` only when
   `PROMOTION_CRITERIA` evidence accumulates (≥9 sampled shadow runs).
2. **V-02 live in-host E2E** — run the owned runner inside real Claude Code /
   Codex sessions to flip lanes `supported` (G-V2).
3. **C17 context-runtime** — still externally gated on UNIC cache/usage
   contract (`archive/PROPOSAL-C17-context-runtime.md`).

## Notes

- **Persist-before-compact discipline:** whenever a context-cap hook fires
  mid-task, write remaining/in-flight work into Active work / Next *before*
  doing anything else, so `/compact` or a fresh session can resume without
  re-deriving state. Read this file first at the start of any continuation.
- Priority: quality first; speed via parallel agents, never by cutting
  rigor. `unic-decision` (local Lava/JEV) is the ONLY model in bounded
  decision steps; deterministic fallback stays authoritative on failure.
- Active/template file pairs must stay byte-identical after edits.
- Budget: this file is capped at 150 lines (`enforcement: error` in
  `manifests/documentation.yaml`) — rotate oldest live body into
  `docs/archive/status/STATUS-<date>.md` when the cap is next exceeded.

## 2026-10-05 — 3.4.15 (hook-chain masking fix) + OPEN: token-burn loop guards
- DONE 3.4.15: `hook-chain-runner.mjs` no longer replaces a real exit-2 gate block with "chain broke before fail-closed gate(s) ran". Root cause of handoff-planner blind retries (Write blocked by handoff-model-guard: no PLANNER_MODEL in PLAN.md → reason hidden).
- TODO (not started): circuit breaker for repeated identical blocks/spawns — same agent type respawned >N times after a block/"stopped by Claude" should halt and surface the block reason to the user instead of continuing; Handoff Stop gate ("Next:" auto-continue) should stop after K consecutive no-progress turns (no Edit/Write landed, same block). Check handoff-planner prompt: write PLAN.md with PLANNER_MODEL first.

## 2026-10-06 — 3.4.18 shipped (loop breaker + shell mask); worktree audit closed
- DONE 3.4.18: block-breaker.mjs (3rd identical PreToolUse refusal → stop/report-verbatim directive), read-only `node -e`/`python3 -c`/jq no longer a "shell write" in create-scope guard, planner/handoff-create no-retry + no-worktree contract. Parity npm/git/GitHub verified.
- CLOSED TODO A: real `git worktree add` repro against every Edit|Write and Bash PreToolUse hook (protect-files, stale-spec-guard, pre-edit-backup, skill-router, auto-allow-bash, block-dangerous, verification-guard, handoff-model-guard, context-hardcap-gate): none block worktree paths or `git worktree add/remove/prune/list`; the only worktree bug was the create-scope guard (3.4.16).
- CLOSED TODO B: Stop-gate no-progress release already exists (stop-coordinator `maxStalledBlocks` + crash-streak cap); breaker + planner prompt shipped in 3.4.18.
- DONE 3.4.19: 4vn transcript audit (last 3 days): top block reasons = shell-write false positives (50), worktree (39), EXECUTOR_MODEL skeleton (38), chain-broke (114 mentions) — all fixed 3.4.15-3.4.19; replayed real blocked commands, found+fixed `2>/dev/null;` and `for..; do jq` false positives.

## 2026-10-06 — 3.4.17 shipped (skeleton task amendment)
- DONE 3.4.17: model gate no longer blocks planner edits to existing TASK files with a skeleton Executor Report/Reviewer Verdict; blocks only when the phase section gains real content without a valid model. Test: tests/hooks/taskSkeletonAmendment.test.js. npm/git/GitHub parity verified.
- PARKED: `git stash` "agent-partial-3.4.17" holds an unverified stopped-agent draft (shellWriteHit interpreter masking so `node -e`/`python3 -c` read-only analysis isn't flagged as a shell write, block-breaker.mjs circuit breaker, planner prompt). Pop, test, then ship as 3.4.18 (TODO B).

## 2026-10-05 — 3.4.16 (worktree create-scope fix) shipped; OPEN list for fresh session
- DONE 3.4.16: handoff-model-guard classifyTarget scopes to the worktree root (inner `.claude/worktrees|.worktrees/<n>` + sibling git worktrees).
- TODO A (user asked): audit ALL PreToolUse/PostToolUse hooks (protect-files, stale-spec-guard, pre-edit-backup, auto-allow-bash, block-dangerous, sensitive-data-guard, context-hardcap-gate, handoff-model-guard tier checks reading PLAN.md/TASK via PROJECT_ROOT) for worktree path handling: CLAUDE_PROJECT_DIR=main vs file under worktree. Repro each with a real `git worktree add`; fix by resolving the worktree root, add tests.
- TODO B: circuit breaker for repeated identical block / same-agent respawn (>2) + Stop-gate no-progress release (K=3, emit `WAITING ON YOU`) + handoff-planner prompt (PLAN.md with PLANNER_MODEL first; on blocked Write report verbatim, never retry same write). Earlier subagent for this was stopped by user before finishing; nothing of it landed.
