# STATUS

## Freshness
- Last meaningful update: 2026-10-02
- Updated by: v3.4.12 — session-scoped handoff Stop gate (planning sessions no longer hijacked by RUN.md); v3.4.11 answer-first gate posture
- Status confidence: high
- Stale after: 72h

## Archive pointer

The full historical body of this file (previous work, shipped-version debug
threads, autonomy preferences, handoff notes) was moved **verbatim** — not
summarized — to `docs/archive/status/STATUS-2026-09-19.md` on 2026-09-19.
That archive is frozen history; the sections below are the only live state.

## Active work

### Pending — handoff-create must be strictly planning-only (2026-10-03)

- Owner requirement: `/ukit:handoff-create` only produces detailed SPEC/PLAN and decomposed task files under `docs/AI_HANDOFF/`; NEVER edit product code, implement tasks, launch executors, or automatically transition to fullstack execution. Long plans may be queued for later explicit implementation.
- Resume step 1: inspect the indexed handoff-create command, planner contract, routing, Stop/session-resume hooks and Claude Code/Codex/omp adapters; identify every automatic escalation into implementation.
- Resume step 2: prepare a detailed plan with precise target paths, dependencies, acceptance criteria, runnable verification commands, happy-path and distinct edge/regression cases; preserve existing active runs and queue the plan if necessary.
- Resume step 3: define regression coverage proving create stops after planning even with a live/unfinished RUN.md, after compact/resume, and with queued tasks; explicit fullstack execution remains a separate user action.
- User subsequently authorized implementation AND full release; strict separation required: create=planning-only, fullstack=unattended plan→implement→review→complete (must preserve its completion gate).
- In flight: `planning-only-fix` agent (ID aa9a02de89857903b), isolated worktree `.claude/worktrees/agent-aa9a02de89857903b`, implements bounded patch + regression tests; no commit/publish. Independent opus `release-finisher` (ID a7bc5ccec1bea9efc), isolated worktree `.claude/worktrees/agent-a7bc5ccec1bea9efc`, reviews/fixes/tests patch ONLY; isolation prevents root release ops, so parent must copy back and ship. Agents coordinate directly. Await their completion notifications; never duplicate investigation or edit outside agent isolation. Secure patches before cleanup. Parent owns release metadata/docs and all git/npm release steps.
- Parent prep: candidate version is 3.4.13, NOT shipped. Early package bump was reverted to 3.4.12 before compact because stale completed RUN.md rejects dirty trees; bump to 3.4.13 again ONLY after applying reviewed patch. Regenerate instructions with `yarn docs:render` and preserve root release policy. Last SHIPPED version remains 3.4.12.
- Verification so far: artifact smoke 19/19 pass; baseline release verifier failed Doc contracts ONLY because its recursive render-variable scanner entered the agent worktree clone. Rerun after copying back and cleaning isolated worktree; do not weaken the doc checker.
- Next: apply agent patch preserving parent version/docs changes → independent code review (fullstack enforcement and three-engine compatibility) → fix verified findings → sync live mirrors → targeted tests + full release verifier (`UKIT_ROLLOUT_NESTED=1 yarn release:verify`) → finish CHANGELOG/WORKLOG/STATUS → commit/tag/push → GitHub Release → npm publish --dry-run → npm publish → registry/tag/release parity + post-publish verifier. Complete all steps; no further user permission needed for authorized ship.
- Do not resume the obsolete completed fullstack cursor/backlog merely because the session transcript contains the slash-command; current authorized task is this planning-only contract fix + release.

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
