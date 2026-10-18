# STATUS
## Freshness
- Last meaningful update: 2026-10-18
- Updated by: OMP Stall Forensic Collector continuation
- Status confidence: medium
- Stale after: 72h
## Archive pointer
Historical body archived verbatim at `docs/archive/status/STATUS-2026-09-19.md` (frozen history); sections below are live state.
## Current permission-mode result

- Bug remains open. Restored template bypass default: its removal in `84d0058f` had no demonstrated causal relation. Explicit choices survive merge; PLAN/host boundary instructions are prevention only. Corrective tests: 41 passed + renderer/whitespace checks.
- Authorized VS Code default User startup preference set to bypass with official allow-bypass toggle; startup configuration does not lock a running session.
- Actual transition/adoption unverified; investigation paused by request, bug OPEN pending actual observation. No replacement reminder/resume. Existing evidence: `docs/analysis/CLAUDE_PERMISSION_MODE.md`.
- Gate repair shipped in 3.4.44 (355 targeted tests, including in-flight contract reconciliation): Vietnamese no-publish negation, conditional cron absence, mixed-code obligations and task-scoped blocked stops. Cron canceled/list empty; no schedule created.
- 3.4.44 released 2026-10-14: main/tag `v3.4.44` release commit `ff3e63b1`, GitHub Release published, npm latest/parity verified. Registry fresh install and supported 3.4.43→3.4.44 update PASS; explicit user settings preserved. macOS/Node 22 only; no active handoff run or schedule.

## OMP stall capture — active 2026-10-18
- Goal: capture real mid-task pending operation; no release/production/routing changes. INSUFFICIENT_EVIDENCE. Existing /tmp/stall/REPORT.md reused; no full118MB scan.
- Development-only collector is implemented in `scripts/dev/capture-omp-stall.mjs` and `src/diagnostics/ompStallSnapshot.js`; targeted test `tests/liveness/ompStallSnapshot.test.js` now has 16 tests. No release, routing, OMP, or 90K compaction-threshold changes.
- Session is active only with transcript/UUID identity + unique owner-lock PID + live `omp` process + PID-matched OMP log. Bounded tail/discovery/process probes; unknowns stay `NOT_OBSERVABLE`; sanitized private output with eight fixed snapshot slots and a one-shot worker deadline. Newest transcript alone is never active.
- Current CLI fixtures return `CAPTURE_PARTIAL`: synthetic/available evidence does not establish a live lock→PID→process→log session. No live OMP freeze was captured; root cause remains `INSUFFICIENT_EVIDENCE`.
- macOS targeted run exercised; Linux/Windows process parsers are fixture-tested, not run on those OSes. Windows lock-holder discovery depends on Sysinternals `handle.exe`; if absent, association is `NOT_OBSERVABLE`.
- `WRONG_PROJECT_TASK_CONTEXT`: in BAGuide after soft compaction 69K→27K, an attachment asked to continue the UKit collector; agent searched BAGuide for UKit files and stopped. Available UKit hook-payload cache is empty and checkpoint logs contain no source attribution; sender/continuation/auto-recovery origin is unknown. This is not evidence of deadlock or cross-session context leak. No BAGuide or TASK-022/M2 change.
- Compaction remains 90K. No 118 MB BAGuide history rescan. No OMP freeze fix is claimed.

## Current P0 release
- 3.4.46 shipped: main/tag `1a72f3dd`, GitHub Release and npm latest verified; conditional named-preflight NO-GO and forensic/report/evidence corrections. OMP mid-task freeze OPEN; UNIC Decision unchanged/off.
- Consolidated local release gate PASS: core 598 files / 8851 passed, 3 skipped; artifact 28 passed; consistency 883 passed, 1 skipped. Version-only render/artifact recheck PASS. macOS/Node 22 only.
- Published 3.4.45→3.4.46 supported update and fresh install PASS; runtime bytes match and explicit permission/env/autonomy preserved. Post-publish verifier PASS. Historical release ledger replay remains PARTIAL.

## Active work

### 2026-10-07 — C97 core hook repair active (module 1 landed / not shipped)

- User requests urgent core repair through handoff-fullstack with complete RED/GREEN + independent review evidence, goal >=15 distinct real bugs; never inflate findings.
- Baseline v3.4.22; distinct confirmed count11 in `docs/AI_HANDOFF/benchmark/C97-evidence.json`. Tasks001–006,008,009,012 independently approved (minor findings recorded); executor worktrees retained. Modules4–6 plans reviewed; module4 round2 findings applied with same-model limitation disclosed. Not shipped.
- Native screenshots read: planning-only RUN Phase planning, Next STOP await separate implementation authorization, yet Stop enforces fullstack continuation. Investigate `stop-coordinator.mjs:959-1050` (Command ignored, unknown transcript intent blocks) and `handoff-intent.mjs` bounded scan/Skill names; source evidence is not yet regression proof.
- Actual Write to host plan path `/Users/lenk/.claude/plans/synthetic-splashing-scott.md` denied twice: `UKit hook chain broke before fail-closed gate(s) ran: handoff-model-guard.sh, context-hardcap-gate.sh`. Do not bypass deny via shell/agent. Read-only telemetry/source traced out-of-project resolveProjectFile throw -> stale-spec-check exit 1 -> chain skips gates and hides original stderr. Add regression tests before fixing.
- Next: collect007 auto-fix round1 (review caught false-negative safety-gate regressions) and013 concurrency repair; land/review, then010 cleanup and011 patch-hunk parsing as slots permit;016 integration and017 ship. Earlier full `yarn test` exit0:500/500 files,7446/7446 tests,478.39s (`C97-module1-wave-reverify.log`); later changes have targeted GREEN evidence, consolidated release gate still pending. No duplicate long run; worktrees retained.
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

Historical follow-up: v3.4.15–3.4.19 tail preserved verbatim in `docs/archive/status/STATUS-2026-10-07-legacy-tail.md`; later closures supersede TODOs. Do not pop historical stashes automatically.
