# C82 UKIT_PLAYBOOK_ARCHITECTURE_SPEC — unified playbook architecture (15 work groups)

Cycle: C83 wave 3 / TASK-004 · Base: `main` @ 3a46cbc0 · Written 2026-09-27 · Docs-only (SPEC §3: no product code, no flag flips).

**Evidence base (cited, not re-audited):**

- `GTA` = `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` (TASK-001) — call-path trace, Module Status enum (`running-real | coded-not-wired | config-only | docs-only | unverified`), per-engine findings, owner directives D-A/D-B.
- `TM` = `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` (TASK-002) — route↔outcome join 25.7% (9/35), observability join 1.4% (1/74), skill-accuracy join 0 (schema gap), `outcome.observed` = 1 record.
- `GAP` = `docs/pstack/c82/GAP_ANALYSIS.md` (TASK-003) — 13 mechanism rows M01–M13 with decisions (`reuse|fix|wire` only; no `drop`/`replace` this round).
- `CENSUS` = `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` (TASK-009) — 23 pstack playbooks; 9 adopt / 6 merge / 8 defer / 0 drop; work-group coverage map.

**Binding owner directives folded in:** default-ON everything shipped (no user-facing settings; a flag/shadow-only mechanism without an evidence-gated promotion plan is a defect); UKit is the decision-maker (rigor, verification depth, playbook, review, model-role decisions come from signals+policy — the user is never asked); fix-loop auto-escalation (repeated same-fingerprint fix failure → deeper unic-decision-backed debug/verify lane — "fast becoming sloppy" is the named failure mode); session-history-aware routing (a "fix X" after 3 failed rounds is a different route input than a fresh "fix X"); north star = speed + saved cost + good quality — every ceremony must state what it buys per unit of cost; small-feature fast path ≠ bug-fix fast path; the handoff pipeline is not the universal path; review decision policy with checkable signals, no self-declared confidence, deterministic safety bounds, calibration plan, random audit sampling; adaptive cross-check matrix risk×reliability×evidence, per-model×project config, 1-round default, INCONCLUSIVE cap.

---

## Stable IDs

Every routed unit of work carries a small set of opaque, append-only identifiers. IDs are minted by the routing/ledger layer, never by the model, and are the join keys the measurement floor (GAP M06) depends on.

| ID | Shape | Minted by | Anchors to |
|---|---|---|---|
| `sessionId` | host session token (engine-provided) | engine adapter / bridge payload | `sessionIdentity` in `execution-ledger.mjs:80-92` (GTA §4); `UKIT_HARNESS=omp` stamp (`ukit-bridge.js:37`) |
| `taskId` | `task-<yyyymmdd>-<slug8>` | router at intake | `route-task.mjs` ResolvedTaskRoute schema (:80-123, GTA §2) |
| `routeId` | `rt-<ulid>` | router; one per routing decision | route-audit entries `.ukit/storage/cache/route-audit.json` (`skill-router.sh:2810`, GTA §2) |
| `routeFingerprint` | hash of normalized intent+scope (existing field) | router | 71 distinct fingerprints observed (TM §3); carried on ledger records already |
| `playbookId` | `pb-<group>` = work-group name verbatim (`bug-fix`, `small-feature`, …) | playbook registry read at route time | `src/core/userPlaybooks.js` frontmatter `id:` (GTA §12) |
| `runId` | `run-<ulid>` | router/ledger when execution starts | `emitResumableRun` (`route-task.mjs:2212-2273`) resumable-run record |
| `attemptId` | `att-<runId>-<n>` | ledger per attempt/step pass | exec-ledger receipts (`record-execution.mjs`, GTA §4) |
| `stepId` | `pb-<group>-s<nn>` | playbook file (stable across edits) | playbook ordered steps (`template_user/playbooks/bug-fix.md` steps 1–5) |
| `evidenceId` | `ev-<ulid>` | ledger/verification writer | exec-ledger record fields (TM §3: 144/200 ledgers carry outcome fields) |
| `verificationId` | `vf-<ulid>` | verification recorder | verification map rows (`## Verification Map`) |
| `outcomeId` | `oc-<ulid>` | outcome writer at terminal state | the missing `outcome.observed` emitter (TM §2 — 1 record today; GAP M06 fix) |
| `ledgerKey` | existing per-session ledger file key | `execution-ledger.mjs` | episodes dedupe by `ledgerKey` (GTA §7) |

Rules: IDs are created exactly once and copied forward (a resumed run keeps `runId`, gains a new `attemptId` range and a `resumeOf` pointer). `decisions.tsv` receipts (`route-task.mjs appendDecisionReceipt` :2095-2107) carry `routeId`+`routeFingerprint` so decision-plane questions join to routes. No ID may embed prompt text or transcript content — features travel as bounded enums/counters only (GAP M10/M12 privacy boundary).

## Task Contract

The task contract is the record the router emits and every downstream module reads. It extends the existing `ResolvedTaskRoute` emission (`route-task.mjs:80-123`) — it is a schema extension, not a new surface.

Required fields:

| Field | Type | Notes |
|---|---|---|
| `taskId`, `routeId`, `sessionId` | stable IDs | per `## Stable IDs` |
| `workGroup` | enum — one of the 15 groups | drives `playbookId` + done predicate |
| `playbookId` | `pb-*` or `null` | `null` = unrouted/ambiguous; never blocks (GAP M01 failure mode) |
| `lane` | execution lane (`tiny-fix|local-fix|local-build|shared-edit|map-impact|find-cause|review-release`) | existing lane vocabulary (`src/index/taskRouting.js`, GTA §12) |
| `rigor` | `R0..R4` | already emitted by `route-task.mjs`; absent on hook path today (GTA KEY FINDING) |
| `fastPath` | `none|small-feature|bug-fix` | see `## Fast-Path Separation` |
| `riskFloor` | enum | existing field; hard floor that receipts can only raise, never lower (GAP M03) |
| `doneCriteria` | list of checkable predicates | per work group (`## Work-Group Taxonomy` column) |
| `evidenceRequired` | list of evidence classes | `## Evidence Schema` classes |
| `escalationTriggers` | list | multi-screen, public API, persistent data, auth, complex state, hard-to-reverse (SPEC §6 step 4) + fix-loop trigger |
| `historySignals` | bounded struct `{priorAttemptCount, sameSymptomReask, correctionEvents, fixLoopCount}` | session-history-aware routing directive; produced by the single bounded history extractor (GAP cross-cutting note 6); counters/enums only, never raw transcript |
| `verificationDepth` | `none|runnable|review-round|escalate` | output of `## Adaptive Cross-Check` |
| `decidedBy` | `hook-router|helper-router` | audit which router resolved it (split-brain, GTA §2) |

Contract invariants: the model reads this record; it may not edit it. Playbook body is loaded lazily — read only when `playbookId` is set (GAP M01 minimal sketch). Unknown fields must be tolerated (version-mismatch failure mode, `## Failure Modes`).

## Module Boundaries

Boundaries follow the audited module set (GTA `## Module Status`). Each module owns exactly one concern; the architecture wires seams, it does not rebuild them (SPEC §1 "reuse existing lanes/router/ledger/Agent-VM/hooks/decision-plane").

| Module | Owns | Must NOT | Status anchor |
|---|---|---|---|
| Router (hook path) | `skill-router.sh` — automatic route on UserPromptSubmit + PreToolUse Edit\|Write; writes router state + route-audit | must not reimplement playbook/rigor logic inline once the shared resolver lands (split-brain fix, GAP cross-cutting note 1) | `running-real` Claude+omp, `coded-not-wired` Codex (GTA) |
| Router (helper path) | `route-task.mjs` — richer schema: rigor, fastPath, resumable, decision shadow, ledger events | must not diverge from hook path after unification | `running-real` all engines, instruction-mediated (GTA §2) |
| Playbook registry | `src/core/userPlaybooks.js` + `template_user/playbooks/*.md` frontmatter (`id:`/`lanes:`) | must not execute anything — data only | `running-real` CLI; no router caller today (GTA gap #4) |
| Decision plane | `unic-decision.mjs` shadow, `review-verdict.mjs`, `review-panel-aggregate.mjs`, `decisionRuntime.*` | ranks within allowed sets only; never rewrites route fields or authorizes (`route-task.mjs:1875-1877`) | shadow `running-real` via route-task; runtime `coded-not-wired` (GTA §9-10) |
| Agent-VM | `src/core/agentRuntime/*` — supervised live orchestration | stays shadow until promotion evidence (GAP M07); `completionGate.js` is not the Stop gate | `coded-not-wired` live; shadow exercised via `vmShadow` (GTA §10) |
| Engine adapters | `src/cli/adapters.js`, `ukit-bridge.js`, `settings.json` hook chains, manifest items | must not embed routing policy | `running-real` all three (GTA §1) |
| Verification | `verification-guard.sh`, `stop-coordinator.mjs` + `evaluateCompletion`, handoff-cursor lane | single stop authority — no second gate may block Stop (GAP M07 failure mode) | `running-real` Claude+omp; none Codex (GTA §5) |
| Ledger | `execution-ledger.mjs`, `record-execution.mjs`, route-audit ring, `decisions.tsv` | append-only; never a decision authority | `running-real` Claude+omp, partial Codex (GTA §4) |
| Observability | `emit/lifecycle.js`, ingest (`ukit telemetry collect`), hook-latency | measurement only; join fixes are GAP M06 scope | ingest `running-real`; live emit `coded-not-wired` (GTA §6) |
| Memory | `memory/episodes.js`, `reinject-context.mjs`, memoryV2 stages | injects context; never routes | `running-real` Claude+omp; Codex partial (GTA §7) |
| Self-improve | `src/learning/selfImprove.js`, trigger | tunes config/proposals; never code commits | `running-real` (GTA §8) |

## State Machine

Run lifecycle states. Terminal-or-reportable states are uppercase per the task contract; a run's recorded outcome is exactly one of `VERIFIED | FAILED | BLOCKED | INCONCLUSIVE | INTERRUPTED`.

```text
ROUTED ──load playbook──> IN_PROGRESS ──steps──> VERIFYING ──all doneCriteria hold──> VERIFIED
                              │                    │
                              │                    ├── evidence contradicts ──> FAILED
                              │                    ├── blocker outside scope/auth ──> BLOCKED
                              │                    ├── evidence cannot be obtained ──> INCONCLUSIVE
                              │                    └── review action ──> REVIEWING ──> back to VERIFYING
                              └── interruption (session end / compaction / kill) ──> INTERRUPTED
INTERRUPTED ──resumable record + pickup verify──> IN_PROGRESS  (same runId, resumeOf set)
INCONCLUSIVE/BLOCKED ──fix-loop exhausted──> ESCALATED (deeper lane; new attemptId range)
```

Transition rules:

- `VERIFYING → VERIFIED` requires every `doneCriteria` predicate to have a matching evidence record — the completion gate (`stop-coordinator.mjs` + `evaluateCompletion`, GTA §5) checks receipts, not the model's say-so. A claimed pass with no output is not evidence (suspicion signal, `## Review Decision Policy`).
- `INCONCLUSIVE` is a first-class honest outcome: report verified-vs-not, name the missing evidence, never fabricate (GAP M02/M04 failure modes; the "no infinite blocking" rule).
- `BLOCKED` names the external blocker (missing credential, unreachable service, authorization boundary); it is not a soft-fail synonym for "hard".
- `INTERRUPTED → IN_PROGRESS` resume goes through the session-pickup contract: load resumable record (`resumable-run.mjs`, `emitResumableRun`), reconstruct state, **verify the record against the actual worktree before continuing** (CENSUS PB-U19 finish predicate), then continue from the confirmed cursor. `PreCompact`/`session.compacting` reinjection (`reinject-context.mjs:80-110`) is the live consumer on Claude Code + omp; Codex is instruction-mediated (GTA Module Status "Resumable run").
- Fix-loop escalation: when `historySignals.fixLoopCount` crosses threshold (`orchestration.escalation.debugLoopThreshold`, `src/core/runtimeConfig.js:377-382`) **on the same `routeFingerprint`** — not session-wide (GAP M12 failure mode) — the review policy emits `Escalate`, which fires a `unic-decision` `laneDeepening`/`verificationDepth` question toward a deeper debug/verify lane (runtime-forensics is the named destination group for unreproducible defects, CENSUS PB-U05/U06 escalation notes). Deterministic tier-bump remains the fallback when the decision endpoint is unavailable.

## Evidence Schema

Evidence records are append-only receipts keyed to `runId`. Schema (all fields required unless noted):

| Field | Content |
|---|---|
| `evidenceId`, `runId`, `attemptId` | stable IDs |
| `class` | `repro-before \| repro-after \| surface-check \| measured-delta \| render-observation \| behavioral-check \| review-round \| instrumentation \| artifact-analysis \| state-verify \| parity-probe` |
| `surface` | what produced it (`bash:<cmd>`, `ui:<route>`, `file:<path>`, `live:<pid>`, `artifact:<path>`) |
| `claim` | the predicate this evidence supports (a `doneCriteria` entry) |
| `result` | `pass \| fail \| inconclusive` |
| `outputRef` | path or inline excerpt of raw output — verbatim, redacted per `SECRET_SHAPE_PATTERNS` (GTA §3) |
| `status` | `observed \| inferred \| unverified` — mirrors GTA/audit honesty enum |
| `engine` | `claude-code \| codex \| omp` |
| `ts` | ISO-8601 |

Classes map to today's receipts: `record-execution.mjs` PostToolUse receipts carry `writeAttempted`/outcome fields (144/200 ledgers, TM §3); route-audit carries `routeFingerprint`; `decisions.tsv` carries decision receipts. The schema names what the playbook-level *verification map* must produce — the missing piece is the per-work-group recipe (`## Verification Map`), not the receipt machinery (GAP M04).

## Done Criteria

Done splits into **sync pre-reply** (must hold before the agent says done) and **background post-session** (must not delay the reply).

Sync pre-reply — per work group, conjunctive:

| Work group | Sync done predicate |
|---|---|
| small-feature | new behavior appears **and works on the real surface**; component wired into usage flow; surface-verified per `## Verification Map` |
| feature-implementation | stated done-predicate demonstrably holds on the real artifact; impact surface checked once (issue-implementation steps 1-6) |
| bug-fix | original failing repro now passes **on the same surface**; root-cause mechanism named; rejected hypotheses recorded |
| investigation | question answered with `observed` citations, or assumptions explicitly confirmed/falsified; `unverified` marked honestly; zero repo mutation |
| refactor | behavior pin green before AND after; zero legacy callers (clean cutover) |
| performance | post-change measurement on same harness beats baseline by stated margin |
| runtime-forensics | live/captured anomaly explained by named mechanism + instrumentation evidence |
| architecture-decision | decision recorded with alternatives + falsifiable rationale |
| prototype | design fork settled by observed evidence; artifact marked disposable or promoted |
| migration | data/schema moved + verified on target; rollback path demonstrated |
| verification | the named check ran and its verdict is recorded |
| skill-evaluation | scored comparison over named fixture set recorded (not a vibe check) |
| session-pickup | state verified against worktree; work resumed at correct cursor |
| autonomous-run | stated finish condition verified, or escape hatch fired with named blocker |
| release | three version probes equal (git tag / GitHub release / npm registry) — else "not shipped" (PROJECT_IMPORTANT §4) |

Background post-session — telemetry collect/flush, episode write, self-improve trigger, memory reinject prep, `decisions.tsv` flush. These run via SessionEnd/session_stop/self-improve lanes (GTA §6-8) and **never gate the reply**.

## Engine Parity

Honest parity: a playbook is "supported" on an engine only with a real execution path + live test (SPEC §1). Fallbacks are documented, not hidden.

| Capability | Claude Code | omp | Codex |
|---|---|---|---|
| Automatic intake route (hook) | `skill-router.sh` via UserPromptSubmit/PreToolUse (`running-real`) | same script via bridge `before_agent_start`/`tool_call` (`ukit-bridge.js:39-72`) | none — instruction-mediated only (`coded-not-wired`) |
| Rich route (rigor/fastPath/playbookId) | `route-task.mjs` instruction-mediated | same | same — the *only* rich route on Codex |
| Playbook load | router emits `playbookId` → model reads `template_user/playbooks/<id>.md` (TO BUILD: emission) | same | model reads file per `.codex/README.md` instruction — advisory |
| Verification enforcement | `verification-guard.sh` + Stop gate | same via bridge (`tool_call.Bash`, in-proc `runSessionStop`) | none — advisory text (`engineConformance.yaml:19,25`) |
| Ledger receipts | PostToolUse `record-execution.mjs` | `tool_result` chain | only when `route-task.mjs` runs (`recordLedgerEvent`) |
| Resume/reinject | PreCompact `reinject-context.mjs` | `session.compacting` bridge | instruction-mediated, no auto surface |
| Review lane | `review-verdict.mjs` + `review-panel-aggregate.mjs` via agent docs | real `.omp/agents/*.md` files | `unverified` — subagent consumption unknown (`hostCapabilities.yaml:22`) |

Fallback rule for missing-hook surfaces (Codex, or any engine gap): the route record, playbook file, and instruction layer still apply; enforcement degrades to advisory; verification depth degrades to runnable checks where possible; and the outcome record marks `enforcement: advisory` + `status: unverified` where a receipt class could not fire. Missing hooks are an `INCONCLUSIVE`-capable condition for evidence claims — never a fabricated pass (GAP M04: capability-negotiated fallback, no fabricated commands).

## Safety Boundary

Deterministic safety is already in source and stays non-negotiable:

- Decision-plane shadow receipts never rewrite route fields — "deterministic policy stays authoritative" (`route-task.mjs:1875-1877`, GTA D-B).
- `review-verdict.mjs` falls back to the deterministic verdict (`:29-31`).
- Fail-closed guards (`block-dangerous`, `protect-files`, sensitive-data) stay deterministic regardless of model output (`hook-chain-runner.mjs:24-36`, bridge `FAIL_CLOSED_SCRIPTS` :106-117).
- `unic-decision` (and any model) MAY **rank candidates within a code-allowed set** — route options, next-check actions, lane-deepening choices, model tiers — registered per question family with deterministic candidate sets + hard floors (GAP M10). It never authorizes.
- Authorization is deterministic: irreversible writes, destructive ops, land/publish actions keep the existing gates (block-dangerous deny patterns, install overwrite prompts, explicit user authorization for landing — CENSUS PB-U14). Playbook `Ask the human` lines (both shipped playbooks) stay.
- No user-facing settings for routing depth/rigor/review (owner D-A/D-B): UKit decides from signals+policy. Bounded config exists only at maintainer level (`crossCheck` matrix overrides, `## Adaptive Cross-Check`), shipped ON with measured defaults.
- History features entering routing/decisions are bounded enums/counters — raw transcript text is forbidden payload (GAP M10/M12; M07 roadmap privacy boundary :152-154).

## Anti-Bloat

- One physical file per work group; merges between groups only on same-trigger/sequence/finish-predicate evidence (`## Work-Group Taxonomy` merge table).
- Playbook bodies stay in the shipped style: frontmatter `id:`+`lanes:`, ownership line, ordered steps, `Reply:` contract — `bug-fix.md` is 18 lines; target ≤ ~800 words. Playbook text is behavior guidance, not prose documentation.
- Lazy load: router emits `playbookId`; the file is read only when routed (~1-3k tokens on matching routes only — GAP M01 cost).
- No new commands, no `/playbook` UI, no forced ceremony: natural-language routing only.
- No new runtime engines: everything in this spec consumes router/ledger/gate/decision-plane seams that already exist (GTA); new code is a shared route resolver, a verification-map table, a bounded history extractor, and policy evaluators — enumerated as `TO BUILD` in `## Runtime Wiring`.
- Ceremony suppression is the savings side: R0/R1 routes skip spec/design/review by policy (GAP M03/M11), and review rounds fire only on suspicion signals (`## Review Decision Policy`) — measured by `unnecessary-review` and `escaped-defect` rates, not adopted for capability alone (owner economics mandate).

## Work-Group Taxonomy

15 work groups → 15 playbook files under `template_user/playbooks/`. `no-source` groups (small-feature, architecture-decision, migration) get UKit-side designs per CENSUS coverage note. Only census `adopt`/`merge` rows and GAP `reuse|fix|wire` rows appear as adopted modules below; `defer`/`drop` sources are listed as deferred, never silently absorbed.

| # | Work group (`playbookId`) | File | Trigger summary | Done predicate (short) | Source (CENSUS) | Lanes |
|---|---|---|---|---|---|---|
| 1 | `small-feature` | `small-feature.md` | "create X doing Y", single-surface, no shared state | usable slice wired + surface-verified | `no-source` — owner-mandated (SPEC §6) | local-fix, local-build |
| 2 | `feature-implementation` | `feature-implementation.md` (evolves `issue-implementation.md`) | "add/implement X" with contract/data shape, multi-file | done-predicate holds on real artifact | PB-U07 `merge` into existing file | local-build, shared-edit, map-impact |
| 3 | `bug-fix` | `bug-fix.md` (exists) | defect report / observed wrong behavior, reproducible | failing repro passes same-surface + named root cause | PB-U02 `merge` | find-cause |
| 4 | `investigation` | `investigation.md` | "how does X work", "why", validate assumption | answered with citations or falsified; no mutation | PB-U01 `adopt` | find-cause, map-impact |
| 5 | `refactor` | `refactor.md` | "extract/rename/restructure", behavior must not change | pin green before+after; zero legacy callers | PB-U08 `adopt` | shared-edit, map-impact |
| 6 | `performance` | `performance.md` | measured slowness with concrete symptom | measured delta on same harness | PB-U03 `adopt` (PB-U04 hillclimb `defer` — noted, not absorbed) | local-build, find-cause |
| 7 | `runtime-forensics` | `runtime-forensics.md` | live symptom (hang/leak) or captured artifact (cpuprofile/heap) | anomaly → named mechanism + instrumentation evidence | PB-U05 `adopt` + PB-U06 `merge` (input-branch: live vs captured) | find-cause |
| 8 | `architecture-decision` | `architecture-decision.md` | "should we use A or B", design fork needing a recorded call | decision + alternatives + falsifiable rationale recorded | `no-source` (PB-U09 is the decision *tool*, not the group playbook) | map-impact, shared-edit |
| 9 | `prototype` | `prototype.md` | spike/throwaway to settle a fork empirically | fork settled; artifact marked disposable/promoted | PB-U09 `adopt` | local-build |
| 10 | `migration` | `migration.md` | move data/schema/system to new shape | moved + verified on target; rollback demonstrated | `no-source` (PB-U08 discipline adjacent, not a migration playbook) | shared-edit, map-impact |
| 11 | `verification` | `verification.md` | "check/verify/prove X" incl. visual parity | named check ran; verdict recorded | core owner-side (review policy + cross-check) + PB-U10 `merge` as visual channel | review-release, local-fix |
| 12 | `skill-evaluation` | `skill-evaluation.md` | author/update a skill; "did this change help?" | skill validates + discoverable; or scored fixture verdict | PB-U11 `adopt` (authoring half) + PB-U12 `adopt` (measurement half) | local-build, review-release |
| 13 | `session-pickup` | `session-pickup.md` | "làm tiếp", compact recovery, resume; also pause/checkpoint | state verified vs worktree; resumed at correct cursor | PB-U19 `adopt` + PB-U20 `merge` (suspend half) | local-fix, local-build |
| 14 | `autonomous-run` | `autonomous-run.md` | bounded long goal ("migrate all callers", "finish this backlog"), incl. phased runs | finish condition verified or escape hatch + named blocker | PB-U15 `adopt` + PB-U21 `merge` (phase = checkpointed segment) | shared-edit, map-impact |
| 15 | `release` | `release.md` | version bump / ship / publish chain | three version probes equal, else "not shipped" | maintainer lane `reuse` (GAP M08); PB-U13/14/17/18/23 `defer` — recorded as group backlog | review-release |

### Merge table (work-group pairs evaluated for shared files)

Two groups share one physical file ONLY with evidence of same trigger + sequence + finish-predicate (SPEC §1). Result: **no cross-group merges earned** — 15 groups → 15 files. Intra-file merges (multiple PB-U sources in one file) are listed in the Source column above.

| Candidate pair | Same trigger? | Same sequence? | Same finish predicate? | Verdict |
|---|---|---|---|---|
| small-feature × feature-implementation | overlapping ("create X") | no — fast path skips predicate-first + impact-widen steps | **no** — usable-slice vs stated-predicate+impact (SPEC FR-004b) | separate files |
| bug-fix × runtime-forensics | no — reproducible defect vs live/captured symptom | partially (isolate→mechanism) | no — fix proven vs mechanism named | separate; forensics is the fix-loop escalation *destination* |
| session-pickup × autonomous-run | no — resume existing vs start bounded goal | different | different | separate |
| prototype × architecture-decision | adjacent (design forks) | different — build-and-measure vs deliberate-and-record | no — artifact verdict vs recorded decision | separate (CENSUS: PB-U09 stays in prototype) |
| verification × skill-evaluation | no | different | no — check verdict vs scored comparison | separate |
| migration × refactor | no | pin discipline shared | **no** — behavior change intended vs preserved | separate |
| performance × bug-fix | both symptom-driven | different — measure→improve→remeasure | no — measured delta vs repro pass | separate |

Deferred sources (not adopted, captured for later cycles): PB-U04 hillclimb (performance extension), PB-U13 babysit / PB-U14 shipping / PB-U17 autopilot-full / PB-U18 autopilot-stack / PB-U23 open-PR (release cluster — gated on `gh`/forge-CLI fallback contract + land-authorization policy; one design unblocks five, per CENSUS), PB-U16 orchestrate, PB-U22 worktree-cleanup. No `drop` rows exist (CENSUS tally 9/6/8/0; GAP: no `drop`/`replace` this round).

## Fast-Path Separation

Two distinct fast paths — **small-feature** and **bug-fix** — both running direct-in-session (no handoff ceremony) but with *different done-criteria* (SPEC FR-004b):

| | small-feature fast path | bug-fix fast path |
|---|---|---|
| Route signal | intent = create/add + single-surface scope + no escalation trigger | intent = fix + reproducible defect |
| `fastPath` value | `small-feature` | `bug-fix` |
| Done criteria | **new behavior appears and works**: usable slice, wired into usage flow (the most likely cheat is an unwired component — GAP M11), surface-verified (render/interaction if UI; concrete IO cases if function; **build-pass proves nothing**) | **old failure gone**: identified + reviewed root cause (no symptom-patching) and failing-before→passing-after proof on the same surface |
| Ceremony suppressed | spec phase, architect lane, arena, multi-reviewer, handoff/task files | same — but the root-cause + fix-proof floor is never suppressible |
| Cross-check | ONE optional round per `## Adaptive Cross-Check` | same |
| Escalate off fast path when | multi-screen scope, public API, persistent data, authorization, complex state, hard-to-reverse (SPEC §6 step 4) | unreproducible after honest attempts (→ runtime-forensics lane) or fix-loop threshold hit (→ deeper lane) |

The floor that applies even on fast path (owner directive, SPEC FR-004e): bug fixes always carry root-cause + failing→passing fix-proof; features always carry working-slice evidence. Verification *depth* scales with risk — but the floor never drops.

## Review Decision Policy

The evaluator answers "is one more verification round needed?" at checkpoints (playbook step boundaries and the pre-Stop gate) — decided from checkable signals, never from self-declared confidence (owner directive; SPEC FR-004c). Execution reuses the existing review lane (`review-verdict.mjs` + `review-panel-aggregate.mjs`, GAP M05 `reuse`) — this policy is the *trigger*, not a new reviewer.

### Minimum inputs

Original request · inferred done-criteria · diff + file scope · tool/test output · behavioral evidence receipts · agent-stated assumptions · fix-retry history (`repeatCount`/`rescueMode`/feedback-events — `taskRouting.js:1576-1578`, `feedbackEvents.js:150-158`, TM §6) · session-history features (`priorAttemptCount`, `sameSymptomReask`, correction events — from the bounded history extractor, GAP cross-cutting note 6) · model×task-type track record once outcome joins exist (GAP M06/M13 dependency).

### Finite action outputs

Exactly five; every non-`Finish` action names the exact check or exactly what the reviewer must verify:

- `Finish` — stop; record outcome.
- `Run targeted check` — name the check: command/surface + the predicate it must satisfy.
- `Independent review` — name what the reviewer must verify; supply original request + diff + context files + run evidence (never just the agent's summary — SPEC FR-004d lean rules).
- `Escalate` — name the deeper lane/question (`unic-decision` `laneDeepening`/`verificationDepth` family) or the human authorization boundary reached.
- `Inconclusive` — cannot obtain the needed evidence: report verified-vs-not, name what's missing. Round cap + timeout bound all loops; `Inconclusive` is the honest stop, never infinite blocking.

### Suspicion-signal catalogue (fires a non-`Finish` action)

1. Request details never cross-checked in the diff.
2. Change wider than the stated goal.
3. Component created but not wired into a usage flow.
4. Verification claimed with no output captured.
5. Tests that check only implementation details (mock echoes, source text, wiring).
6. Many tool errors during the run.
7. Repeated fixes of the same bug (same `routeFingerprint` fix-loop — the "fast becoming sloppy" trigger; routes to `Escalate`, not another same-lane retry).
8. Important unconfirmed assumptions carried to done.

### Safety boundary (policy-scoped)

No self-declared confidence as sole basis for any action. A decision model MAY rank within the finite action set; the *conditions under which safety-relevant actions fire* and the *confirmation of evidence* stay deterministic. Endpoint down → typed failure → deterministic fallback (`route-task.mjs:1875-1877` semantics, GAP M10).

### Calibration plan

Log per decision: inputs snapshot (signals only), action emitted, named check, outcome (confirmed finding? escaped defect? useless review?), latency, cost. Start with explainable rules (the suspicion catalogue above). Learn per-model × project × task-type thresholds **only after** outcome joins produce samples (GAP M06 ordering — thresholds use raw rates, min-sample gates). Maintain a small random-sampling audit rate on passed tasks to measure escaped defects — the policy's own quality signal. Metrics: unnecessary-review rate, escaped-defect rate, review cost vs caught defects (EVAL_MATRIX FR-007).

### Scenarios

Each scenario names observed signals → decision → named next check → stop rationale. Distinct signal sets produce distinct decisions; a scenario that cannot differ from its neighbor is not a scenario.

#### Scenario 1 — clean small feature

Signals: "add a copy button to the toast" (single surface); diff = 1 component + 1 usage-site edit; render observation receipt present; trusted model track record; no suspicion signals. Decision: `Finish`. Next check: none. Stop rationale: done-criteria (wired + works) evidenced; cross-check matrix cell = none/runnable.

#### Scenario 2 — unwired component

Signals: "create a search-list component"; diff adds `SearchList.tsx` but no import/callsite edit (signal #3); render evidence absent. Decision: `Run targeted check` — verify the component is reachable in the usage flow and renders. Stop rationale: the single most likely fast-path cheat; one cheap check kills it.

#### Scenario 3 — bug fix with real proof

Signals: "fix Save button no-op"; repro-before output recorded (fail), fix diff minimal, repro-after passes on same surface, root cause named, 2 rejected hypotheses logged. Decision: `Finish`. Next check: none. Stop rationale: bug-fix floor fully evidenced; a review round here is waste.

#### Scenario 4 — claimed verification, no output

Signals: fix reported "tested and works"; no `repro-after` receipt; ledger shows edit events but no matching Bash verification event (signal #4). Decision: `Run targeted check` — re-run the original repro command; require verbatim output. Stop rationale: claimed-without-output is the cheapest defect to catch.

#### Scenario 5 — fix loop, same fingerprint

Signals: 3rd fix attempt on `routeFingerprint` `fp-…save-btn`; `fixLoopCount=3` ≥ `debugLoopThreshold`; prior two attempts' `repro-after` both failed; same-symptom re-ask in history features. Decision: `Escalate` — fire `unic-decision` `laneDeepening` question → deeper debug lane (runtime-forensics if live symptom; systematic-debugging depth otherwise) + deeper verification depth; deterministic tier-bump if endpoint unavailable. Stop rationale: repeating the shallow lane is the named "fast becomes sloppy" failure; escalation is cheaper than a 4th blind round.

#### Scenario 6 — diff wider than goal

Signals: "rename button label"; diff touches 9 files incl. unrelated utils refactor (signal #2). Decision: `Independent review` — reviewer verifies each out-of-scope hunk is either required for the rename or reverted. Stop rationale: scope drift is where silent regressions enter; one bounded round.

#### Scenario 7 — implementation-detail tests only

Signals: new validation util + tests asserting internal regex constants and function call counts (signal #5); no behavioral IO case. Decision: `Run targeted check` — add/run one concrete input→output case per public entry point. Stop rationale: implementation-mirroring tests cannot catch the user-visible failure class.

#### Scenario 8 — read-only investigation complete

Signals: "how does routing pick a lane"; all claims carry `path:symbol` anchors; one claim marked `unverified` with reason; zero mutations. Decision: `Finish`. Next check: none. Stop rationale: investigation done-criteria met; honesty enum used correctly — no evidence to deepen.

#### Scenario 9 — complex-looking work, sufficient evidence

Signals: migration of 40 callers across 12 files (looks heavy); behavior pin green before AND after receipts; caller-sweep output shows zero legacy references; rollback script dry-run receipt. Decision: `Finish`. Next check: none. Stop rationale: apparently-complex ≠ needs review — every done predicate already has an `observed` receipt; extra rounds buy nothing (the mandated "sufficient evidence to stop" case).

#### Scenario 10 — tool-error storm

Signals: 6 failed Bash calls in run (signal #6); final test run green but three earlier env errors never explained; diff touches env-dependent code. Decision: `Independent review` — reviewer checks whether the unexplained errors mask an environment-dependent defect. Stop rationale: error clusters correlate with partial verification; findings-only round bounded to the env-path hunks.

#### Scenario 11 — unreproducible defect

Signals: "app hangs sometimes"; 2 instrumentation attempts captured nothing anomalous; no deterministic repro exists; all attempts documented. Decision: `Inconclusive` — report verified-vs-not: hypotheses ruled out, evidence gaps named; recommend runtime-forensics capture window as the follow-on lane. Stop rationale: honest stop beats fabricated success; `INCONCLUSIVE` is a terminal reportable state.

#### Scenario 12 — high-risk surface, strong implementer

Signals: auth-token handling change; implementer model has top-tier measured reliability; all evidence present. Decision: `Independent review` — reviewer verifies token-path semantics + no secret logging. Stop rationale: high change-risk overrides reliability in the cross-check matrix (case (c)); safety-relevant surfaces are policy-fixed to review regardless of track record.

## Adaptive Cross-Check

The verification-*depth* dimension of the review policy — independent from implementation depth (SPEC FR-004d). Two decisions, not one: (1) implementation depth — fast path vs full workflow (`## Routing Taxonomy`); (2) verification depth — whether extra checking applies. A fast-path task can still earn one cross-check round; a handoff task can skip a redundant round.

### Depth matrix: change-risk × implementer-reliability × evidence-quality → depth

- **change-risk**: from `riskFloor`/`rigor` + diff stats (files touched, shared-state surfaces, auth/data paths).
- **implementer-reliability**: per-model × task-type joined outcome rate once M06 joins work; **default = project baseline neutral** — a signal, never a fixed verdict by model name.
- **evidence-quality**: receipt classes present — real-run/surface receipts vs build-only vs claimed-only.

| Risk | Reliability | Evidence | Depth |
|---|---|---|---|
| low | trusted model | strong (surface/run receipts) | `none` — runnable checks only if trivially cheap |
| low | needs oversight | thin (build-only/claimed) | `one review round` |
| low | unknown/baseline | strong | `runnable` checks |
| medium | trusted model | strong | `runnable` |
| medium | needs oversight | any | `one review round` |
| high | any — incl. trusted model | any | `escalate` → mandatory review round; safety surfaces fixed to review |
| any | any | missing hooks (engine cannot produce receipt class) | `runnable` where possible + honest stated limit; `INCONCLUSIVE` if nothing runnable |

### Illustrated cases (required three)

- **(a) trusted model + good checks**: small task, low risk, render+IO receipts present → depth `none`. Who checks: no one beyond the deterministic gate; end condition = done predicates evidenced. Added latency target <10%.
- **(b) needs oversight**: small task by a model with thin measured reliability on this task type, evidence build-only → `one review round`. Who checks: a reviewer of a **different model family** (same-model re-read is NOT independent review — SPEC FR-004d); gets original request + diff + context + run evidence; findings-only output (file/location, impact, reproduction — no vague aesthetics); end condition = findings resolved or round cap → `INCONCLUSIVE`. If no independent reviewer exists → runnable behavioral checks + honest stated limit.
- **(c) high-risk**: auth/data-migration class change even by a strong model → `escalate` = mandatory review round regardless of reliability. Who checks: independent reviewer + named safety checks; end condition = reviewer verdict + deterministic gate pass.

### Configuration + bounds

Per **role/model × project** bounded overrides: `crossCheck.{role|model}×{project}` may tighten/loosen depth within the enum — maintainer-level config, default-ON with the rules above (no user-facing settings). Lean small-task rules: reviewer input = request + diff + context files + run evidence, never agent summary alone; checklist = request satisfied / wired into flow / empty-error-interaction states / no convention break or regression; one round default-sufficient for small tasks — expand only on critical finding, failing check, or post-fix bugs remaining; hard round cap + timeout + `INCONCLUSIVE`; no infinite blocking. Track per implementer–reviewer pair: true-finding rate, escaped defects, latency, cost → feeds the calibration plan and decides when cross-check pays (owner economics).

## Routing Taxonomy

**The handoff pipeline is not universal — handoff is a routing decision, not a verification quality bar** (SPEC FR-004e). Two lanes exist and stay separate:

| Lane | Trigger boundary | Ceremony |
|---|---|---|
| `direct` (in-session) | everything not matching the handoff trigger: small asks, trivial edits, one-off actions, single bounded tasks — incl. both fast paths | none: no task files, no worktree, no INDEX/RUN cursor |
| `handoff` | multi-task cycles (multiple coordinated tasks/waves) OR gated changes (tasks the owner pipeline gates — e.g. this C83 run) | task files, worktree, milestone cursor, model-guard, reviewer handoff |

The handoff pipeline trigger is deliberately narrow: "multi-task cycle or gated change → handoff; everything else → direct" (planner directive, TASK-004 Discussion). Simple ops must measurably NOT receive handoff overhead — the unnecessary-ceremony metric is an eval gate (SPEC FR-007).

Floor independent of lane: bug fixes carry identified+reviewed root cause + failing-before→passing-after proof; features carry working-slice evidence. Verification depth then scales per `## Adaptive Cross-Check` on *both* lanes.

Session-history awareness (owner directive #4): history features (`priorAttemptCount`, `sameSymptomReask`, correction events, `fixLoopCount`) are route inputs — "fix the button" after 3 failed rounds resolves differently from a fresh "fix the button" (raises rigor floor, pre-loads the escalation trigger). Produced once by the bounded history extractor (GAP note 6): transcript tail → counters/enums into route state + `decisions.tsv` feature packets, never raw text.

## Data Contracts

Record schemas for `task / route / run / attempt / step / playbook / verification / evidence / outcome`. Required fields (all records): the IDs from `## Stable IDs` relevant to that record, `engine`, `ts`. Optional fields are marked. **Minimal fast-path record vs extended record**: a minimal record carries required fields + receipts the floor demands (fix-proof or working-slice evidence); an extended record adds decision-shadow receipts, history signals, review rounds, resume pointers — never required for a `VERIFIED` outcome.

Field inventory per record:

- `RouteRecord`: `routeId, taskId, sessionId, routeFingerprint, workGroup, playbookId, lane, rigor, fastPath, riskFloor, verificationDepth, decidedBy, historySignals, escalationTriggers, doneCriteria[], evidenceRequired[], decisionShadowReceiptId? , engine, ts`
- `RunRecord`: `runId, taskId, routeId, sessionId, playbookId, engine, state, startedAt, endedAt?, attempts[], steps[], resumeOf?, enforcement` (`enforced|advisory`)
- `AttemptRecord`: `attemptId, runId, summary, toolCallCount, errorCount, startedAt, endedAt`
- `StepRecord`: `stepId, runId, ordinal, name, status(pending|done|skipped), skipReason?, evidenceIds[]`
- `VerificationRecord`: `verificationId, runId, class, surface, predicate, result, outputRef, ts`
- `EvidenceRecord`: per `## Evidence Schema`
- `OutcomeRecord`: `outcomeId, runId, routeId, routeFingerprint, ledgerKey, verdict(VERIFIED|FAILED|BLOCKED|INCONCLUSIVE|INTERRUPTED), evidenceIds[], cost{latencyMs, rounds}, reviewActions[], ts`
- `PlaybookRecord` (registry): `playbookId, file, workGroup, lanes[], frontmatterValid, sourcePlaybooks[]`

### Worked record 1 — small-component pass (minimal fast-path record)

```json
{
  "task": { "taskId": "task-20260927-a1b2c3d4", "workGroup": "small-feature", "request": "add a copy button to the toast", "source": "direct" },
  "route": {
    "routeId": "rt-01JABCDE", "routeFingerprint": "fp-toast-copy", "sessionId": "sess-9f",
    "playbookId": "small-feature", "lane": "local-fix", "rigor": "R1", "fastPath": "small-feature",
    "riskFloor": "low", "verificationDepth": "none", "decidedBy": "hook-router",
    "historySignals": { "priorAttemptCount": 0, "sameSymptomReask": false, "correctionEvents": 0, "fixLoopCount": 0 },
    "doneCriteria": ["component rendered in toast", "wired into usage flow", "copy action works on surface"],
    "evidenceRequired": ["surface-check", "render-observation"], "engine": "claude-code", "ts": "2026-09-27T10:04:11+07:00"
  },
  "run": {
    "runId": "run-01JABCF0", "taskId": "task-20260927-a1b2c3d4", "routeId": "rt-01JABCDE",
    "playbookId": "small-feature", "state": "VERIFIED", "enforcement": "enforced",
    "startedAt": "2026-09-27T10:04:12+07:00", "endedAt": "2026-09-27T10:11:40+07:00",
    "attempts": [ { "attemptId": "att-run-01JABCF0-1", "summary": "added CopyButton, wired into Toast", "toolCallCount": 9, "errorCount": 0 } ],
    "steps": [
      { "stepId": "small-feature-s01", "name": "infer scope + done criteria", "status": "done", "evidenceIds": [] },
      { "stepId": "small-feature-s02", "name": "implement usable slice", "status": "done", "evidenceIds": [] },
      { "stepId": "small-feature-s03", "name": "wire into usage flow", "status": "done", "evidenceIds": ["ev-01JABCG9"] },
      { "stepId": "small-feature-s04", "name": "surface-verify", "status": "done", "evidenceIds": ["ev-01JABCH2"] }
    ]
  },
  "verifications": [
    { "verificationId": "vf-01JABCJ0", "runId": "run-01JABCF0", "class": "surface-check", "surface": "bash:yarn test ToastCopy", "predicate": "copy action works", "result": "pass", "outputRef": "exec-ledger/run-01JABCF0.json#vf1", "ts": "2026-09-27T10:11:20+07:00" },
    { "verificationId": "vf-01JABCJ8", "runId": "run-01JABCF0", "class": "render-observation", "surface": "ui:/demo/toast", "predicate": "button rendered in toast", "result": "pass", "outputRef": "artifacts/toast-copy.png", "ts": "2026-09-27T10:11:38+07:00" }
  ],
  "evidence": [
    { "evidenceId": "ev-01JABCG9", "runId": "run-01JABCF0", "class": "surface-check", "surface": "file:src/components/Toast.tsx", "claim": "wired into usage flow", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T10:09:55+07:00" },
    { "evidenceId": "ev-01JABCH2", "runId": "run-01JABCF0", "class": "render-observation", "surface": "ui:/demo/toast", "claim": "component rendered + copy works", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T10:11:38+07:00" }
  ],
  "outcome": { "outcomeId": "oc-01JABCK5", "routeId": "rt-01JABCDE", "runId": "run-01JABCF0", "routeFingerprint": "fp-toast-copy", "ledgerKey": "ledger-sess-9f", "verdict": "VERIFIED", "evidenceIds": ["ev-01JABCG9", "ev-01JABCH2"], "cost": { "latencyMs": 448000, "rounds": 0 }, "reviewActions": ["Finish"], "ts": "2026-09-27T10:11:41+07:00" }
}
```

### Worked record 2 — small-component review round (cross-check fired)

```json
{
  "task": { "taskId": "task-20260927-b7e8f9a0", "workGroup": "small-feature", "request": "create a search-list component", "source": "direct" },
  "route": {
    "routeId": "rt-01JABD10", "routeFingerprint": "fp-search-list", "sessionId": "sess-9f",
    "playbookId": "small-feature", "lane": "local-build", "rigor": "R1", "fastPath": "small-feature",
    "riskFloor": "low", "verificationDepth": "review-round", "decidedBy": "hook-router",
    "historySignals": { "priorAttemptCount": 0, "sameSymptomReask": false, "correctionEvents": 0, "fixLoopCount": 0 },
    "doneCriteria": ["list renders", "search filters", "wired into usage flow"],
    "evidenceRequired": ["surface-check", "render-observation"],
    "crossCheck": { "risk": "low", "implementerReliability": "needs-oversight", "evidenceQuality": "thin" },
    "engine": "omp", "ts": "2026-09-27T11:20:03+07:00"
  },
  "run": {
    "runId": "run-01JABD55", "taskId": "task-20260927-b7e8f9a0", "routeId": "rt-01JABD10",
    "playbookId": "small-feature", "state": "VERIFIED", "enforcement": "enforced",
    "startedAt": "2026-09-27T11:20:05+07:00", "endedAt": "2026-09-27T11:41:12+07:00",
    "attempts": [
      { "attemptId": "att-run-01JABD55-1", "summary": "SearchList.tsx created, no callsite", "toolCallCount": 7, "errorCount": 0 },
      { "attemptId": "att-run-01JABD55-2", "summary": "wired into ProductsPage after review finding", "toolCallCount": 4, "errorCount": 0 }
    ],
    "steps": [
      { "stepId": "small-feature-s01", "name": "infer scope + done criteria", "status": "done", "evidenceIds": [] },
      { "stepId": "small-feature-s02", "name": "implement usable slice", "status": "done", "evidenceIds": [] },
      { "stepId": "small-feature-s03", "name": "wire into usage flow", "status": "done", "evidenceIds": ["ev-01JABD90"] },
      { "stepId": "small-feature-s04", "name": "surface-verify", "status": "done", "evidenceIds": ["ev-01JABDA1"] },
      { "stepId": "small-feature-s05", "name": "cross-check round", "status": "done", "evidenceIds": ["ev-01JABDB7"] }
    ]
  },
  "verifications": [
    { "verificationId": "vf-01JABDC0", "runId": "run-01JABD55", "class": "review-round", "surface": "subagent:code-reviewer", "predicate": "wired into usage flow + states correct", "result": "fail", "outputRef": "decisions.tsv#rv-01JABDC0", "ts": "2026-09-27T11:33:44+07:00" },
    { "verificationId": "vf-01JABDC1", "runId": "run-01JABD55", "class": "review-round", "surface": "subagent:code-reviewer", "predicate": "wired into usage flow + states correct (post-fix recheck)", "result": "pass", "outputRef": "decisions.tsv#rv-01JABDC1", "ts": "2026-09-27T11:47:02+07:00" }
  ],
  "evidence": [
    { "evidenceId": "ev-01JABD90", "runId": "run-01JABD55", "class": "surface-check", "surface": "file:src/pages/ProductsPage.tsx", "claim": "SearchList imported and rendered", "result": "pass", "status": "observed", "engine": "omp", "ts": "2026-09-27T11:36:10+07:00" },
    { "evidenceId": "ev-01JABDA1", "runId": "run-01JABD55", "class": "render-observation", "surface": "ui:/products", "claim": "list renders; typing filters", "result": "pass", "status": "observed", "engine": "omp", "ts": "2026-09-27T11:40:52+07:00" },
    { "evidenceId": "ev-01JABDB7", "runId": "run-01JABD55", "class": "review-round", "surface": "reviewer:different-family", "claim": "finding F1 (unwired component) resolved", "result": "pass", "status": "observed", "engine": "omp", "ts": "2026-09-27T11:36:02+07:00" }
  ],
  "outcome": { "outcomeId": "oc-01JABDE3", "routeId": "rt-01JABD10", "runId": "run-01JABD55", "routeFingerprint": "fp-search-list", "ledgerKey": "ledger-sess-9f", "verdict": "VERIFIED", "evidenceIds": ["ev-01JABD90", "ev-01JABDA1", "ev-01JABDB7"], "cost": { "latencyMs": 1267000, "rounds": 1 }, "reviewActions": ["Independent review", "Finish"], "ts": "2026-09-27T11:41:13+07:00" }
}
```

### Worked record 3 — bug-fix repro before/after (extended record)

```json
{
  "task": { "taskId": "task-20260927-c2d4e6f8", "workGroup": "bug-fix", "request": "fix nút Save không hoạt động", "source": "direct" },
  "route": {
    "routeId": "rt-01JABE20", "routeFingerprint": "fp-save-btn", "sessionId": "sess-a1",
    "playbookId": "bug-fix", "lane": "find-cause", "rigor": "R2", "fastPath": "bug-fix",
    "riskFloor": "medium", "verificationDepth": "runnable", "decidedBy": "helper-router",
    "historySignals": { "priorAttemptCount": 1, "sameSymptomReask": true, "correctionEvents": 0, "fixLoopCount": 1 },
    "doneCriteria": ["root cause named", "original repro passes on same surface", "rejected hypotheses recorded"],
    "evidenceRequired": ["repro-before", "repro-after"],
    "decisionShadowReceiptId": "ds-01JABE2k", "engine": "claude-code", "ts": "2026-09-27T13:02:19+07:00"
  },
  "run": {
    "runId": "run-01JABE77", "taskId": "task-20260927-c2d4e6f8", "routeId": "rt-01JABE20",
    "playbookId": "bug-fix", "state": "VERIFIED", "enforcement": "enforced",
    "startedAt": "2026-09-27T13:02:21+07:00", "endedAt": "2026-09-27T13:34:05+07:00",
    "attempts": [ { "attemptId": "att-run-01JABE77-1", "summary": "reproduced; 3 hypotheses; onClick handler unbound after refactor", "toolCallCount": 21, "errorCount": 2 } ],
    "steps": [
      { "stepId": "bug-fix-s01", "name": "reproduce on matching surface", "status": "done", "evidenceIds": ["ev-01JABEA0"] },
      { "stepId": "bug-fix-s02", "name": "binary-search hypotheses", "status": "done", "evidenceIds": ["ev-01JABEB4"] },
      { "stepId": "bug-fix-s03", "name": "smallest fix killing the mechanism", "status": "done", "evidenceIds": [] },
      { "stepId": "bug-fix-s04", "name": "verify same surface", "status": "done", "evidenceIds": ["ev-01JABEC9"] },
      { "stepId": "bug-fix-s05", "name": "record rejected hypotheses", "status": "done", "evidenceIds": ["ev-01JABED2"] }
    ]
  },
  "verifications": [
    { "verificationId": "vf-01JABEE0", "runId": "run-01JABE77", "class": "repro-before", "surface": "ui:/settings → click Save", "predicate": "save persists", "result": "fail", "outputRef": "exec-ledger/run-01JABE77.json#repro-before", "ts": "2026-09-27T13:06:44+07:00" },
    { "verificationId": "vf-01JABEE9", "runId": "run-01JABE77", "class": "repro-after", "surface": "ui:/settings → click Save", "predicate": "save persists", "result": "pass", "outputRef": "exec-ledger/run-01JABE77.json#repro-after", "ts": "2026-09-27T13:33:51+07:00" }
  ],
  "evidence": [
    { "evidenceId": "ev-01JABEA0", "runId": "run-01JABE77", "class": "repro-before", "surface": "ui:/settings", "claim": "original failure observed", "result": "fail", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T13:06:44+07:00" },
    { "evidenceId": "ev-01JABEB4", "runId": "run-01JABE77", "class": "instrumentation", "surface": "file:src/settings/SaveBar.tsx", "claim": "mechanism: onClick dropped in HOC wrap", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T13:21:30+07:00" },
    { "evidenceId": "ev-01JABEC9", "runId": "run-01JABE77", "class": "repro-after", "surface": "ui:/settings", "claim": "original repro passes", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T13:33:51+07:00" },
    { "evidenceId": "ev-01JABED2", "runId": "run-01JABE77", "class": "behavioral-check", "surface": "notes", "claim": "rejected: (1) API 4xx — ruled out, request never fired; (2) disabled state — ruled out, button enabled", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T13:34:00+07:00" }
  ],
  "outcome": { "outcomeId": "oc-01JABEF7", "routeId": "rt-01JABE20", "runId": "run-01JABE77", "routeFingerprint": "fp-save-btn", "ledgerKey": "ledger-sess-a1", "verdict": "VERIFIED", "evidenceIds": ["ev-01JABEA0", "ev-01JABEB4", "ev-01JABEC9", "ev-01JABED2"], "cost": { "latencyMs": 1904000, "rounds": 0 }, "reviewActions": ["Finish"], "ts": "2026-09-27T13:34:06+07:00" }
}
```

### Worked record 4 — read-only investigation

```json
{
  "task": { "taskId": "task-20260927-d9e0f1a2", "workGroup": "investigation", "request": "how does the router pick a lane", "source": "direct" },
  "route": {
    "routeId": "rt-01JABF30", "routeFingerprint": "fp-lane-q", "sessionId": "sess-b2",
    "playbookId": "investigation", "lane": "find-cause", "rigor": "R1", "fastPath": "none",
    "riskFloor": "low", "verificationDepth": "none", "decidedBy": "hook-router",
    "historySignals": { "priorAttemptCount": 0, "sameSymptomReask": false, "correctionEvents": 0, "fixLoopCount": 0 },
    "doneCriteria": ["question answered with citations or falsified", "zero repo mutation"],
    "evidenceRequired": ["state-verify"], "engine": "claude-code", "ts": "2026-09-27T14:15:00+07:00"
  },
  "run": {
    "runId": "run-01JABF66", "taskId": "task-20260927-d9e0f1a2", "routeId": "rt-01JABF30",
    "playbookId": "investigation", "state": "VERIFIED", "enforcement": "enforced",
    "startedAt": "2026-09-27T14:15:02+07:00", "endedAt": "2026-09-27T14:22:47+07:00",
    "attempts": [ { "attemptId": "att-run-01JABF66-1", "summary": "traced skill-router.sh + route-task.mjs lane tables", "toolCallCount": 14, "errorCount": 0 } ],
    "steps": [
      { "stepId": "investigation-s01", "name": "frame question", "status": "done", "evidenceIds": [] },
      { "stepId": "investigation-s02", "name": "gather evidence read-only", "status": "done", "evidenceIds": ["ev-01JABF80"] },
      { "stepId": "investigation-s03", "name": "classify observed vs inferred", "status": "done", "evidenceIds": ["ev-01JABF80", "ev-01JABF91"] },
      { "stepId": "investigation-s04", "name": "answer or mark unresolved", "status": "done", "evidenceIds": ["ev-01JABF91"] }
    ]
  },
  "verifications": [
    { "verificationId": "vf-01JABFA4", "runId": "run-01JABF66", "class": "state-verify", "surface": "bash:git status --porcelain", "predicate": "zero repo mutation", "result": "pass", "outputRef": "exec-ledger/run-01JABF66.json#clean", "ts": "2026-09-27T14:22:40+07:00" }
  ],
  "evidence": [
    { "evidenceId": "ev-01JABF80", "runId": "run-01JABF66", "class": "state-verify", "surface": "file:template_project/.claude/hooks/skill-router.sh:300", "claim": "hook router resolves lane via loadRouteCatalog", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T14:19:12+07:00" },
    { "evidenceId": "ev-01JABF91", "runId": "run-01JABF66", "class": "state-verify", "surface": "file:.codex/README.md:59", "claim": "Codex lane choice is instruction-mediated — unverified whether host honors subagents", "result": "inconclusive", "status": "unverified", "engine": "claude-code", "ts": "2026-09-27T14:21:05+07:00" }
  ],
  "outcome": { "outcomeId": "oc-01JABFB2", "routeId": "rt-01JABF30", "runId": "run-01JABF66", "routeFingerprint": "fp-lane-q", "ledgerKey": "ledger-sess-b2", "verdict": "VERIFIED", "evidenceIds": ["ev-01JABF80", "ev-01JABF91"], "cost": { "latencyMs": 465000, "rounds": 0 }, "reviewActions": ["Finish"], "ts": "2026-09-27T14:22:48+07:00" }
}
```

### Worked record 5 — interrupted + resumed run

```json
{
  "task": { "taskId": "task-20260927-e5f6a7b8", "workGroup": "autonomous-run", "request": "migrate all callers to the new logging API", "source": "direct" },
  "route": {
    "routeId": "rt-01JAC040", "routeFingerprint": "fp-log-migrate", "sessionId": "sess-c3",
    "playbookId": "autonomous-run", "lane": "shared-edit", "rigor": "R3", "fastPath": "none",
    "riskFloor": "medium", "verificationDepth": "runnable", "decidedBy": "helper-router",
    "historySignals": { "priorAttemptCount": 0, "sameSymptomReask": false, "correctionEvents": 0, "fixLoopCount": 0 },
    "doneCriteria": ["all callers migrated", "pin suite green", "finish condition verified"],
    "evidenceRequired": ["behavioral-check", "repro-after"], "engine": "claude-code", "ts": "2026-09-27T15:00:00+07:00"
  },
  "run": {
    "runId": "run-01JAC088", "taskId": "task-20260927-e5f6a7b8", "routeId": "rt-01JAC040",
    "playbookId": "autonomous-run", "state": "IN_PROGRESS", "enforcement": "enforced",
    "startedAt": "2026-09-27T15:00:04+07:00",
    "attempts": [
      { "attemptId": "att-run-01JAC088-1", "summary": "migrated 11/34 callers; session compacted", "toolCallCount": 57, "errorCount": 1, "endedAt": "2026-09-27T15:31:20+07:00" },
      { "attemptId": "att-run-01JAC088-2", "summary": "resumed at caller 12 after state-verify", "toolCallCount": 0, "startedAt": "2026-09-27T15:40:02+07:00" }
    ],
    "steps": [
      { "stepId": "autonomous-run-s01", "name": "fix finish condition", "status": "done", "evidenceIds": [] },
      { "stepId": "autonomous-run-s02", "name": "work loop", "status": "done", "evidenceIds": ["ev-01JAC0A1"] },
      { "stepId": "session-pickup-s01", "name": "load resumable record", "status": "done", "evidenceIds": ["ev-01JAC0B6"] },
      { "stepId": "session-pickup-s02", "name": "verify record vs worktree", "status": "done", "evidenceIds": ["ev-01JAC0C0"] }
    ]
  },
  "verifications": [
    { "verificationId": "vf-01JAC0D1", "runId": "run-01JAC088", "class": "state-verify", "surface": "bash:git diff --name-only + grep old API", "predicate": "resumable record matches worktree: 11 callers migrated", "result": "pass", "outputRef": "exec-ledger/run-01JAC088.json#resume-check", "ts": "2026-09-27T15:40:01+07:00" }
  ],
  "evidence": [
    { "evidenceId": "ev-01JAC0A1", "runId": "run-01JAC088", "class": "state-verify", "surface": "file:.ukit/storage/resumable-run/run-01JAC088.json", "claim": "INTERRUPTED at attempt 1, cursor=caller 12", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T15:31:22+07:00" },
    { "evidenceId": "ev-01JAC0B6", "runId": "run-01JAC088", "class": "state-verify", "surface": "file:.ukit/storage/resumable-run/run-01JAC088.json", "claim": "resumable record loaded", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T15:39:55+07:00" },
    { "evidenceId": "ev-01JAC0C0", "runId": "run-01JAC088", "class": "state-verify", "surface": "bash:grep -rn 'oldLogger(' src/", "claim": "worktree confirms 11 done / 23 remaining — resume at 12", "result": "pass", "status": "observed", "engine": "claude-code", "ts": "2026-09-27T15:40:01+07:00" }
  ],
  "outcome": { "outcomeId": "oc-01JAC0E4", "runId": "run-01JAC088", "routeId": "rt-01JAC040", "routeFingerprint": "fp-log-migrate", "ledgerKey": "ledger-sess-c3", "verdict": "INTERRUPTED", "evidenceIds": ["ev-01JAC0A1"], "cost": { "latencyMs": 1876000, "rounds": 0 }, "reviewActions": [], "ts": "2026-09-27T15:31:22+07:00" }
}
```

Contrast: record 1 (minimal fast path) has no `decisionShadowReceiptId`, no `crossCheck` block, no `resumeOf`, empty `reviewActions` beyond `Finish` — and is still a complete `VERIFIED` record. Records 2/3/5 show the extended envelope; extended fields appear only when the mechanism actually ran.

## Routing Decision Table

Work-group → lane → playbook mapping, with **confusable pairs** disambiguated by a distinct discriminator column. No two rows share identical trigger text.

| Trigger signal (prompt shape) | Discriminator | Work group | Lane | Playbook | Path |
|---|---|---|---|---|---|
| "create/add X doing Y", one surface | no escalation trigger; single-surface scope | small-feature | local-fix | `small-feature.md` | direct, fastPath=small-feature |
| "implement/add X" with contract or multi-file scope | articulated data shape OR ≥1 escalation trigger | feature-implementation | local-build/shared-edit | `feature-implementation.md` | direct |
| "fix X" / observed wrong behavior | reproducible defect on reachable surface | bug-fix | find-cause | `bug-fix.md` | direct, fastPath=bug-fix |
| "why/how does X work" / validate assumption | asks explanation, no change requested | investigation | find-cause | `investigation.md` | direct |
| "app hangs/leaks" or dropped cpuprofile/heap artifact | live symptom OR captured artifact, no deterministic repro | runtime-forensics | find-cause | `runtime-forensics.md` | direct |
| "extract/rename/restructure X" | behavior must not change | refactor | shared-edit | `refactor.md` | direct |
| "X is slow" + measurable symptom | measured baseline exists or is step 1 | performance | local-build | `performance.md` | direct |
| "should we use A or B" / design fork | decision must be recorded, not prototyped | architecture-decision | map-impact | `architecture-decision.md` | direct |
| "try a spike" / cheapest way to pick | disposable artifact acceptable | prototype | local-build | `prototype.md` | direct |
| "move/migrate data/schema to Y" | behavior change + data/contract move, rollback needed | migration | shared-edit | `migration.md` | direct |
| "verify/check/prove X" incl. visual match | the ask IS a check | verification | local-fix/review-release | `verification.md` | direct |
| "make this a skill" / "did this change help" | meta-engineering on UKit surfaces | skill-evaluation | local-build | `skill-evaluation.md` | direct |
| "làm tiếp" / resume / compact recovery | a prior resumable record exists | session-pickup | local-fix | `session-pickup.md` | direct |
| "finish this backlog" / bounded long goal | fresh bounded goal, no prior record | autonomous-run | shared-edit | `autonomous-run.md` | direct (handoff only if multi-task cycle) |
| "bump version / ship / publish" | release chain for THIS repo | release | review-release | `release.md` | direct — must NOT trigger handoff-fullstack |
| multi-task cycle / gated change | >1 coordinated task or owner-gated pipeline | (any) | per task | per task | handoff pipeline |

Confusable pairs — each resolved by its discriminator value, not by trigger text:

1. **small-feature vs feature-implementation** — discriminator: escalation triggers + articulated contract. "create a login form" (single surface, conventions cover choices) → small-feature; "implement OAuth login flow" (public API + auth + persistent data) → feature-implementation.
2. **session-pickup vs autonomous-run** — discriminator: prior resumable record exists? "làm tiếp" after interruption → session-pickup (babysit-style resume of prior work); "finish this backlog" fresh → autonomous-run. A resume must never fabricate continuity (CENSUS PB-U19 when-not-to-use).
3. **bug-fix vs runtime-forensics** — discriminator: deterministic repro available? reproducible "Save button no-op" → bug-fix; "hangs after ~10 min" → runtime-forensics.
4. **investigation vs bug-fix** — discriminator: change requested? "why does Save fail" → investigation; "fix Save" → bug-fix.
5. **prototype vs feature-implementation** — discriminator: artifact disposable? spike to settle a fork → prototype; output must ship → feature.
6. **verification vs skill-evaluation** — discriminator: checking an artifact vs measuring a behavior change. "verify the fix holds" → verification; "did the new skill improve outcomes" → skill-evaluation.
7. **migration vs refactor** — discriminator: does behavior/data location change? rename with identical behavior → refactor; move schema/data to a new shape → migration.
8. **release vs feature-implementation** — discriminator: is the ask the ship chain itself? "publish 3.3.4" → release; "add changelog entry" → small-feature.

## Runtime Wiring

End-to-end path per engine: discovery → install → route → load → execute → verify → ledger → metrics. Every edge is anchored to a GTA-audited path or marked `TO BUILD`.

### Claude Code

| Edge | Path | Status |
|---|---|---|
| discovery | `src/core/userPlaybooks.js` resolve order project `.ukit/playbooks` > `~/.ukit/playbooks` > builtin `template_user/playbooks/*` (GTA §12) | audited; extend builtin set with 13 new files — TO BUILD (files) |
| install | `runInstallPipeline.js:483` + manifest items ship `template_user/playbooks` as builtin package data (GTA §1) | audited; new playbook files ride the same builtin path — TO BUILD (manifest entries only if playbooks become installed items) |
| route | `skill-router.sh` UserPromptSubmit+PreToolUse (`settings.json:77,130`) → router state + route-audit (:137,:2810) | audited `running-real`; **TO BUILD: `playbookId`/`rigor`/`fastPath` emission via shared resolver** (split-brain fix, GAP note 1) |
| route (helper) | `route-task.mjs:80-123` rich schema emission | audited `running-real`, instruction-mediated |
| load | model reads `template_user/playbooks/<id>.md` on routed `playbookId` | TO BUILD — instruction line in router output + playbook content |
| execute | lanes + skills + subagents (`.claude/agents/*.md`, `taskRouting.js` modes) | audited `running-real` |
| verify | `verification-guard.sh` (PreToolUse Bash :87) + `completion-gate.sh`→`stop-coordinator.mjs` + `evaluateCompletion` (:141) | audited `running-real`; TO BUILD: verification-map lookup consumer (GAP M04) |
| ledger | `record-execution.mjs` PostToolUse → `exec-ledger/*.json`; `decisions.tsv` | audited `running-real` |
| metrics | `ukit telemetry collect`→ingest; self-improve step 6 | audited ingest `running-real`; joins broken → GAP M06 fix entries; live emit `startLifecycle` TO BUILD (no production caller) |

### omp

| Edge | Path | Status |
|---|---|---|
| discovery / install | same `userPlaybooks.js` builtin; install via `adapters.js:23-57` + manifest `multi-omp-*` items | audited `running-real` |
| route | bridge `before_agent_start`/`tool_call` → `skill-router.sh` (`ukit-bridge.js:39-72,1151`) | audited; same TO BUILD emission fix |
| load | same file read; `.omp` discovery | TO BUILD (same) |
| execute | `.omp/agents/*.md` real agent files (`tested`, `hostCapabilities.yaml:32`) | audited `running-real` |
| verify | bridge `tool_call.Bash` → `verification-guard.sh`; in-proc `runSessionStop` reuses stop-coordinator evaluators (:994-1144) | audited `running-real` |
| ledger | `tool_result` → `record-execution.mjs`; `UKIT_HARNESS=omp` stamp (:37) | audited `running-real` |
| metrics | same collect lane; episode write inside released `session_stop` (:991,1122) | audited; same M06 caveats |

### Codex

| Edge | Path | Status |
|---|---|---|
| discovery / install | symlinks `.codex/{skills,ukit,agents}`→`.claude/*` (`manifests/platform.full.yaml:2031-2094`, `adapters.js:3-21`) | audited `running-real` at install layer |
| route | no hook surface (`hostCapabilities.yaml:23 hooks: unknown`); instruction-mediated `route-task.mjs` via `.codex/README.md:59` | `coded-not-wired` auto path; helper `running-real` |
| load | instruction-mediated file read — advisory | TO BUILD + degraded (advisory only) |
| execute | `.codex/agents` symlink; subagent consumption `unverified` (`hostCapabilities.yaml:22`) | `unverified` — honest cell, investigation entry not fix |
| verify | no PreToolUse/Stop (`engineConformance.yaml:19,25`) | none — advisory text; outcome records mark `enforcement: advisory` |
| ledger | only when `route-task.mjs` runs (`recordLedgerEvent` :2257) | partial |
| metrics | collect lane shared; no session-end hook → episodes via self-improve backfill gated on route-task | partial |

Cross-engine TO BUILD list (dedup): shared route resolver (one fix serves M01/M03/M10/M11 — GAP note 1); playbookId registry read + emission; 13 new playbook files; verification-map table + 2 consumers; bounded history extractor (M12/M13 shared producer); review-policy evaluator (deterministic rules over existing signals); `crossCheck` config schema; live `startLifecycle` caller (M06c); `skillIds`/`routeFingerprint` on audit entries + ring spill (M06a/b); session-pickup playbook for Codex resumable coverage (GAP M07a).

## Failure Modes

| Failure | Detection | Defined behavior |
|---|---|---|
| unknown `playbookId` routed | id not in registry | degrade to plain mode route + logged reason in route-audit; never block (GAP M01) |
| playbook file missing | resolver miss at load | same degrade; outcome record notes `playbookLoad: missing`; install/doctor flags it |
| invalid frontmatter (`id:`/`lanes:` absent/malformed) | frontmatter parse at registry read | file skipped + `ukit doctor` warning; route falls back to mode-only |
| missing lane | playbook `lanes:` entry not in lane vocabulary | fall back to session default lane + logged; playbook still loads |
| version/schema mismatch (router newer than playbook or vice versa) | unknown fields | tolerate unknown fields both directions; require only `id`+`lanes` (Task Contract invariant) |
| stale mirror (canonical `src/` vs shipped `template_project/` twin drift) | parity lock tests (`tests/consistency/*Sync.test.js`, GTA method note) | extend existing parity tests to new shared-resolver module; mirror scripts cannot import `src/` |
| route-to-no-caller playbook | `playbookId` emitted on engine with no load surface (Codex pre-instruction) | advisory fallback: instruction to read the file; outcome `enforcement: advisory`; never `PROVEN LIVE` in integration matrix |
| missing hooks (evidence class can't fire) | receipt absent at gate | `INCONCLUSIVE`-capable: report verified-vs-not + stated limit; runnable checks where possible; no fabricated pass |
| fix-loop escalation exhausted | `fixLoopCount` ≥ threshold and deeper lane also failed | `Escalate` → `BLOCKED` with named blocker + evidence of attempts; deterministic tier-bump fallback when decision endpoint down |
| verification recipe demands absent harness | doctor step checks recipe keys vs `package.json` scripts | capability-negotiated fallback receipt; never fabricated commands (GAP M04) |
| unreproducible defect | repro attempts recorded, none reproduce | `INCONCLUSIVE` + evidence of attempts + recommended follow-on lane (runtime-forensics) |
| stop-gate authority conflict | second component tries to block Stop | forbidden — `stop-coordinator.mjs` is the single stop authority (GAP M07) |

## Verification Map

Per-playbook recipe: launch / doctor / drive / expected / evidence / cleanup (SPEC FR-004j). This map is the contract TASK-011's integration-matrix `verification command` + `status` columns answer to — a cell is `PROVEN LIVE` only when the recipe below has been executed on that engine.

| Playbook | launch (route signal) | doctor (pre-flight) | drive (execute) | expected | evidence | cleanup |
|---|---|---|---|---|---|---|
| small-feature | "create X doing Y" single-surface | repo conventions identified; harness exists? | implement + wire + render/run | slice works on real surface | render-observation or IO-case receipt | remove throwaway scaffolds |
| feature-implementation | "implement X" w/ contract | done predicate stated; analog found | predicate → smallest change → verify → widen once | predicate holds on real artifact | predicate evidence + impact-sweep output | none |
| bug-fix | "fix X" reproducible | repro command/surface reachable | repro → hypothesis bisect → minimal fix → re-verify | original repro passes same-surface | repro-before + repro-after verbatim, root cause named | rejected-hypothesis notes kept |
| investigation | "how/why X" | read-only confirmed | frame → gather → classify → answer | cited answer or falsified assumption | `path:symbol`/command-output anchors | `git status` clean check |
| refactor | "restructure X" behavior-preserved | pin exists or characterization tests writable | pin → stepwise change → re-pin → migrate callers | pin green before+after; zero legacy callers | pin receipts + caller sweep | old surface deleted |
| performance | "X is slow" + symptom | harness identified; baseline measurable | baseline → trace → improve → re-measure | measured delta ≥ stated margin | before/after numbers + commands | harness left runnable |
| runtime-forensics | live symptom / dropped artifact | instrumentation tools present (`sample`, `node --inspect`, profilers) | attach/observe → capture → isolate → name mechanism | anomaly explained by captured evidence | heap/CPU/handle captures + derived readings | captures stored under artifacts; processes released |
| architecture-decision | "A or B" fork | alternatives enumerable | gather constraints → compare → record | decision recorded w/ falsifiable rationale | decision record + alternatives | none |
| prototype | "spike Y" | decision-to-settle stated | cheapest artifact → measure → verdict | fork settled; artifact dispositioned | experiment output + verdict + disposable/promoted flag | throwaway flagged or removed |
| migration | "move to new schema/API" | target shape defined; rollback path exists | pin → migrate → verify on target → rollback demo | target verified + rollback demonstrated | migration verify + rollback receipts | legacy path scheduled for removal |
| verification | "verify/check X" | the named check is runnable | run check → record verdict | verdict recorded (pass/fail/inconclusive) | check output verbatim | none |
| skill-evaluation | "skill X" / "did change help" | fixture set named | author→validate→ship OR arms→score→verdict | skill discoverable OR scored comparison recorded | audit output / fixture IDs + scores | fixtures versioned |
| session-pickup | resume signal | resumable record exists | load → reconstruct → **verify vs worktree** → continue | resumed at correct cursor, no re-done steps | state-verify receipt | stale records pruned |
| autonomous-run | bounded long goal | finish condition fixable | loop: work → verify → re-check finish | finish verified or escape hatch + named blocker | progress ledger + final verification | resumable record closed |
| release | "bump/ship/publish" | on UKit repo; scripts exist (`verify-release.mjs`) | version → test:release-core → push+tag → gh release → npm dry-run → publish → parity probes | 3 version probes equal | probe outputs (npm view / gh release list / git tag) | if parity fails: report "not shipped" (owner §4) |

Map ↔ matrix keying: each row's `verification command` cell in the TASK-011 integration matrix is the doctor+drive+evidence columns rendered per engine; `status` = PROVEN LIVE only post-execution on that engine.

## Adopted-Module Ledger

Acceptance trace (task file: only `reuse|fix|wire` gap rows and `adopt|merge` census rows appear as adopted modules):

- **GAP rows adopted into this spec:** M01 wire (playbookId emission + shared resolver), M02 wire (bug-fix contract binding), M03 wire (rigor on hook path), M04 wire (verification map), M05 reuse (review lane unchanged — triggered by the policy), M06 fix (join/schema/emit defects — prerequisite, not a spec module), M07 wire (Codex pickup playbook + evidence-gated VM promotion only), M08 reuse (release chain → `release.md`), M09 wire (measured tier selection post-join), M10 wire (shadow on hook path + new question families: playbook-select, review-trigger, cross-check-depth, laneDeepening/verificationDepth), M11 wire (fastPath emission + done-criteria), M12 wire (review-policy evaluator + history extractor), M13 wire (depth matrix + config schema). No `drop`/`replace` rows exist.
- **CENSUS rows adopted:** 9 adopt + 6 merge map into the taxonomy's Source column; 8 defer listed in the merge table's deferred note; 0 drop.
- Every `## Runtime Wiring` edge cites a GTA-audited path or carries `TO BUILD`; Codex/`unverified` cells are marked, not smoothed over.
