# STATUS
## Freshness
- Last meaningful update: 2026-10-22
- Updated by: v3.4.51 RELEASED_AND_CONSUMER_VERIFIED (handoff orchestration fixes); prior v3.4.50 RELEASED_AND_CONSUMER_VERIFIED — release aaa9c570, npm/tag/GitHub3.4.50 parity + fresh registry consumer CLI/install/three-host-assets/runtime/six simulated receipt cases PASS; macOS/Node22 only; live hosts/OMP attribution UNVERIFIED
- Status confidence: high for offline source integration; commit 76e284b4 contains all 108 scoped paths including critical runtime/scaffolds. Independent clean clone: 54 files, 1,210 passed / 2 skipped, exit 0; packed imports/install across Claude/Codex/omp PASS; 292 mirror targets clean; 3,300,147 packed bytes. [Exact inventory + evidence + limits](analysis/COMPLETION-TASK-OWNERSHIP.md). READY_FOR_SINGLE_OMP_LIVE_SMOKE only; live OMP correctness/worker attribution UNVERIFIED; no publication.
- Stale after: 72h
## Archive pointer
Historical body archived verbatim at `docs/archive/status/STATUS-2026-09-19.md` and `docs/archive/status/STATUS-2026-10-04-v3.4.13.md` (frozen history); sections below are live state.
## P0 delegation enforcement + one E2E pilot — 2026-10-18 (not shipped)
- Claude-only `delegation-gate.mjs` (PreToolUse; host `agent_id` identity; bounded 3 violations → sticky `delegation-required` BLOCKED; Bash parser boundary documented, not absolute) + same-task Playbook/obligation carry + omp `before_subagent_spawn` worker pin (`@default` inherited the slow parent model; unverified live; omp identity stays UNVERIFIED). Live pilot: Opus 5.5 → 1 native Sonnet 5.5 worker, handback + root `npm test` verified, but live Stop = `NOT_PASS` (`review-targeted-check-pending`, coordinator defect, fixed in `stop-coordinator.mjs`; offline replay of the real ledger = PASS, NOT a live PASS). Pilot 2 (fresh project, current UKit, $0.32, 52s): Opus 5.5 → native Sonnet 5.5 worker `a49c10ac2abea39fb`, 0 inline writes, root `npm test` 7/7, live Stop = `PASS` full-playbook (READY_FOR_CLAUDE_PILOT; Claude Code only — omp identity still UNVERIFIED). Closure 2026-10-19: verification-only requests no longer demand an implementation write (structural `verificationOnly` contract; real prompt fixture). OMP offline closure: child initialization skips main promotion/state writes; main-model readers require native session ownership, and switches are observation-only. Exact request/per-tool routing retains feature-implementation + Tier 2 delegation (23 tests). Async ACKs are not handbacks; unsupported handbacks cannot excuse inline edits (57 acceptance regressions, preserved Claude-native PASS). Historical scope-guard cause remains unproven; deadline sensitivity has a separate control. OMP = NOT_PASS/UNVERIFIED, not live PASS. No paid re-run or shipping authorized. Evidence/limits: [closure record](analysis/OMP-RUNTIME-CLOSURE.md).
## Current permission-mode result
- Bug remains open. Restored template bypass default: its removal in `84d0058f` had no demonstrated causal relation. Explicit choices survive merge; PLAN/host boundary instructions are prevention only. Corrective tests: 41 passed + renderer/whitespace checks.
- Authorized VS Code default User startup preference set to bypass with official allow-bypass toggle; startup configuration does not lock a running session.
- Actual transition/adoption unverified; investigation paused by request, bug OPEN pending actual observation. No replacement reminder/resume. Existing evidence: `docs/analysis/CLAUDE_PERMISSION_MODE.md`.
- Gate repair shipped in 3.4.44 (355 targeted tests, including in-flight contract reconciliation): Vietnamese no-publish negation, conditional cron absence, mixed-code obligations and task-scoped blocked stops. Cron canceled/list empty; no schedule created.
- 3.4.44 released 2026-10-14: main/tag `v3.4.44` release commit `ff3e63b1`, GitHub Release published, npm latest/parity verified. Registry fresh install and supported 3.4.43→3.4.44 update PASS; explicit user settings preserved. macOS/Node 22 only; no active handoff run or schedule.
## OMP stall capture — evidence outcome 2026-10-18
- Goal: capture real mid-task pending operation; no release/production/routing changes. INSUFFICIENT_EVIDENCE. Existing /tmp/stall/REPORT.md reused; no full118MB scan.
- Development-only collector is implemented in `scripts/dev/capture-omp-stall.mjs` and `src/diagnostics/ompStallSnapshot.js`; targeted test `tests/liveness/ompStallSnapshot.test.js` now has 16 tests. No release, routing, OMP, or 90K compaction-threshold changes.
- Session is active only with transcript/UUID identity + unique owner-lock PID + live `omp` process + PID-matched OMP log. Bounded tail/discovery/process probes; unknowns stay `NOT_OBSERVABLE`; sanitized private output with eight fixed snapshot slots and a one-shot worker deadline. Newest transcript alone is never active.
- Current CLI fixtures return `CAPTURE_PARTIAL`: synthetic/available evidence does not establish a live lock→PID→process→log session. No live OMP freeze was captured; root cause remains `INSUFFICIENT_EVIDENCE`.
- macOS targeted run exercised; Linux/Windows process parsers are fixture-tested, not run on those OSes. Windows lock-holder discovery depends on Sysinternals `handle.exe`; if absent, association is `NOT_OBSERVABLE`.
- `WRONG_PROJECT_TASK_CONTEXT`: in BAGuide after soft compaction 69K→27K, an attachment asked to continue the UKit collector; agent searched BAGuide for UKit files and stopped. Available UKit hook-payload cache is empty and checkpoint logs contain no source attribution; sender/continuation/auto-recovery origin is unknown. This is not evidence of deadlock or cross-session context leak. No BAGuide or TASK-022/M2 change.
- Compaction remains 90K. No 118 MB BAGuide history rescan. No OMP freeze fix is claimed.

## Current release — v3.4.54 (2026-10-22)
- Shipped: commit `efe5bd74` on `main`, tag `v3.4.54`, GitHub Release Latest, npm `@ngockhoale/ukit` 3.4.54. `verify-release --post-publish` PASS once the registry propagated (a first run right after `npm publish` saw 3.4.53; publish ran once, not repeated). Fresh npm consumer install of 3.4.54 loaded; classifier replay on the installed `route-resolver.mjs`: "Production deploy/restart vẫn bị cấm…" and "Deploy and restart are banned" -> CODE_IMPLEMENTATION; "Restart api service - deploy is prohibited" and "Please restart the api service and verify" -> OPERATIONAL.
- Scope: a prohibition statement or bare production-operation list noun no longer creates an operational obligation (MIXED + `operation-verification`). That a pure prohibition prompt classifies as CODE_IMPLEMENTATION is NOT treated as solved intent classification; only the false operational obligation is fixed.
- Verification: bare `yarn release:verify` exit 0 twice via host background task (before release, and again at head `efe5bd74`, 364.74s); wider suites 482 files / 7468 passed / 1 skipped. The ledger holds a seal for the task at head `efe5bd74` (opSeq 3), but the receipt, invocation ID and verdict of the last verifier run could not be read from disk: UNKNOWN. Not claimed as a ledger-accepted receipt.
- Limits: macOS/Node 22 only; classifier replay, not a live OMP/Claude Code/Codex session; Windows/Linux not run. Open: "Forbidden: deploy, restart the api service" is read as a pure prohibition list (real order missed, minor). 62h BAGuide items (authorization loss, false global blocker) remain INSUFFICIENT EVIDENCE; failure retention is reproduced at ledger level with a synthetic payload only. Report: `UKIT_62H_FIELD_REGRESSION_CROSSCHECK.md`.
- Untouched: `.omp/config.yml` (owner edit), `docs/AI_HANDOFF/tasks/AUTO-002.md` (untracked), `stash@{0}`.

## Current release — v3.4.50
- Release commit `aaa9c570` pushed to `main`; annotated tag `v3.4.50`; GitHub Release published; npm publish ran once and registry serves 3.4.50 (verify-release --post-publish PASS). Fresh npm consumer: CLI 3.4.50 + install + assets/runtime imports + six simulated receipt cases PASS; final evidence below.
- Fresh consumer fetched npm tarball (not a dev symlink), CLI 3.4.49 + `ukit install` PASS; Claude/Codex/OMP assets, critical runtime imports and corrected diff-check receipt PASS. macOS/Node 22 only; isolated HOME; no paid OMP smoke. Stash unchanged.
- C101 targeted checks passed: supervisor/flag-off 30/30, parity 6/6, usage/stop 70/70, mirror 4/4, docs render check and `PARITY OK 2 files`. Release gate: consistency 889 passed/1 skipped; artifact 28/28; doc contracts 35/35; core suite and package dry-run passed.
- OMP mid-task freeze remains OPEN; no root-cause or fix claim. Q-C98-1/Q-C98-3 remain blocked on provider-authenticated data/privacy approval.

## Active work
- No active handoff cursor: C101 archived at `docs/AI_HANDOFF/archive/cycle-101/`; `RUN.md` is closed.
- v3.4.51 RELEASED_AND_CONSUMER_VERIFIED: commit 3ac1e5a4 on main, tag v3.4.51, GitHub Release, npm 3.4.51 (verify-release --post-publish PASS), fresh registry consumer smoke PASS (integrity, CLI, install --tools=all, three-engine assets, dispatch/provenance replays). Full verifier exit 0 (consistency 947/1 skip, docs 37, artifact/doc contracts 35). macOS/Node22 replay only; live OMP/CKit attribution UNVERIFIED. Owner .omp/config.yml and AUTO-002.md byte-preserved, uncommitted. [Evidence](analysis/HANDOFF-INTENT-DISPATCH-AUDIT.md).

- v3.4.52 PUBLISHED (087d9f7e, tag, GH Release, npm parity PASS); consumer smoke covered integrity/CLI/install/dispatch only — ledger BEHAVIOR on the npm copy was 7/9: stale-`unproven` recovery text and coordinator `verify:pass` still said stale/failed. v3.4.53 RELEASED_AND_CONSUMER_VERIFIED (bf0e6512, tag, GH Release, npm 3.4.53, post-publish PASS; npm-installed behavior harness 9/9 runner_exit=0) closes both + Stop-level regressions (executionLedgerStopLifecycle, GC-03e via `node --test`; tests/handoff is excluded from vitest). The earlier `Exit code 4` was `gh release list` under an isolated HOME (no auth), not a ledger failure. Original task-2334811c blocker came from running goalCompletion under vitest ("No test files found", exit 1) twice; ledger since re-keyed (blocker null), not edited. Hook runtime: Stop = spawned `node` (fresh code); OMP bridge = host-imported module (reload needed). macOS/Node22 replay only.
### 2026-10-04 — v3.4.14: advisor-plan skill + create-scope guard (prepared, ship pending)

- New `advisor-plan` skill (planning-only; ledger + bounded tasks + queue), `createScopeVerdict` create-scope guard in `handoff-model-guard.sh` (Claude Code + omp enforced, Codex advisory; kill switch `handoff.createScopeGuard`), `classifyAdvisorRequest` routing (`advisorIntent`), deliberate-future queue contract (`QueueIntent`/`QueueOrder`/`QueueDrain`/`QueueSource`).
- 3.4.14 shipped 2026-10-04: git tag + GitHub Release `v3.4.14` + npm `@ngockhoale/ukit@3.4.14` (post-publish parity verified).
- Queued follow-up (create-scope guard, from review): `handoff-model-guard.sh` blocks `/dev/null` redirects followed directly by a shell metachar (`x=$(ls 2>/dev/null)`, `ls 2>/dev/null||true`) and reads a docs-patch hunk line `--- x` as a file header; `sed --in-place`, `unlink`, `find -delete` are uncovered writers. Fix in the next guard patch.
- Still queued, unchanged: SO-008, SO-009 (evidence-gated on C89-007), GO criteria measurement.
- Queued follow-up: wire `unic-decision` into advisor recognition (e.g. a `route.advisor-intent.v1` decision key, stage off, deterministic classifier as fallback). Today recognition is the deterministic `classifyAdvisorRequest` + route catalog only.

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
## v3.4.50 — RELEASED_AND_CONSUMER_VERIFIED (2026-10-21)
- Fix: exit-proof in template_project/.claude/ukit/runtime/execution-ledger.mjs (V-01/V-02, interrupted:true=failure); mirror synced; tests/hooks/verificationExitProof.test.js; independent review APPROVED-WITH-MINOR (minors fixed). Targeted tests green earlier (179/179).
- Release commit aaa9c570ee500313765c3b18ceff0aa98d452050 pushed main + annotated v3.4.50; GitHub Release published; npm publish once, exact verified728-entry tarball. Registry3.4.50 + official --post-publish PASS after processing delay. Owner .omp/config.yml and AUTO-002.md excluded and byte-preserved.
- Final verification: run15 native exit0,712.62s; core626files/9319pass/3skip, consistency918/1skip, artifact36/36, docs35/35; final focused148/148 and independent review APPROVED. Run12 PASS predates final false-PASS fix; only run15 proves final source/tests. No receipts edited/gates disabled.
- RUN14 native exit1:9318 pass/3skip/1 timeout (26-target replay at5040ms). Diagnosed fixed78receipt writes: candidate1721ms/baseline1776ms isolated native0, no observed slowdown; owner-authorized per-test15s only, all assertions/targets unchanged. Focused148/148 PASS (replay2727ms), independent final-delta review APPROVED. Run13 masked-echo fixtures corrected+negative gates. RUN15 PASS native exit0 task b58wsvl9f, `/tmp/release-verify15.out`,712.62s; core626files/9319pass/3skip, consistency918/1skip, artifact36/36, docs35/35; frozen source/tests unchanged.
- Fresh isolated registry consumer PASS: matching verified integrity, resolved CLI3.4.50, ukit install --tools=all, three-host assets/runtime imports and six simulated receipt cases. No global writes/BAGuide/CI dispatch/unsafe eval. macOS/Node22 only; live host ordering/OMP attribution unverified. Known missing-exit launcher limitation documented, not used as proof. Release complete; evidence docs sync only; preserve owner files/stash.
