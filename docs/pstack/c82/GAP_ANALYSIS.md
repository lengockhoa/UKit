# C82 GAP_ANALYSIS — 13 pstack mechanisms vs audited UKit state

Cycle: C83 wave 2 / TASK-003 · Base: `main` @ f158c829 · Written 2026-09-27.

**Method.** Every UKit-status claim traces to TASK-001
(`docs/pstack/c82/GROUND_TRUTH_AUDIT.md` — cited as `GTA`, sections `## Call-Path Trace`,
`## Module Status`, `## Per-Engine Findings`, `## Engine-neutral gaps`, `## Owner directives`)
and TASK-002 (`docs/pstack/c82/TELEMETRY_MEASUREMENT.md` — cited as `TM`, section `## Results`).
pstack-side evidence cites `docs/pstack/uKit_pstack_Master_v6.md` (`master-v6`, corpus in-tree,
~18.4k lines) by section heading and line anchor, and `docs/pstack/roadmaps/M0*.md` by file +
section. Row M11–M13 are owner-mandated additions — `none — owner-mandated` replaces pstack
source evidence there (SPEC §5 FR-003). `drop` is a legitimate outcome (SPEC §10); no row earned it — every mechanism
maps to a real gap, and three rows earned `fix` / `reuse` rather than net-new work.

**Reading rules.** `UKit status` uses the GTA enum (`running-real | coded-not-wired |
config-only | docs-only | unverified`) per engine where relevant. `Cost` names latency/token
overhead per the owner economics mandate (speed + saved cost + good quality), not just build
effort. `Conflation check` answers SPEC FR-003's routing question: **does UKit today conflate
the direct/fast path with the handoff pipeline?** — required on the intake/playbook row and the
three owner rows; present on every row where routing intersects.

## Summary

| Row | Mechanism | UKit status (short) | Decision | Primary gap |
|-----|-----------|--------------------|----------|-------------|
| M01 | Intake + playbook routing | hook router `running-real` (2 engines); playbook selection `docs-only` | **wire** | Router never selects a playbook; router split-brain |
| M02 | Evidence-based investigation | `running-real` via skills/lanes | **wire** | `find-cause` lane exists; shipped bug-fix playbook not selected automatically |
| M03 | Rigor-tiered design | rigor field `coded-not-wired` (helper path only) | **wire** | `rigor`/`fastPath` emissions absent from hook router |
| M04 | Verification maps | verifier `running-real`; maps `docs-only` | **wire** | No per-playbook launch/verify/evidence recipes |
| M05 | Independent review | `running-real` instruction-mediated | **reuse** | Review machinery real; only trigger is fixed — see M12 |
| M06 | Eval harnesses / hillclimb tuning | self-improve `running-real`; joins broken | **fix** | Route↔outcome join 25.7%; skill-accuracy join 0 by schema gap; no route-eval fixtures consumed |
| M07 | Autonomous runs | handoff pipeline `running-real`; Agent-VM live lane `coded-not-wired` | **wire** | Live-path supervisor/vmEngine unreachable except shadow replay |
| M08 | Release verification | `running-real` maintainer lane | **reuse** | Already mandatory in owner shipping policy; no adoption work |
| M09 | Role-based model routing | static roles `running-real`; measured selection absent | **wire** | Role→model binding static; no reliability-driven choice |
| M10 | unic-decision decision plane | `running-real` when route-task runs | **wire** | Decision shadow unreachable on the automatic hook path |
| M11 | Small-feature fast path | partial — `fastPath` field helper-only | **wire** | Fast path is implicit; done-criteria (new behavior works) not routable |
| M12 | Review decision policy | `docs-only` trigger logic; fix-loop→tier-bump only | **wire** | No "is another check/round needed" evaluator; no fix-loop→deeper-lane escalation; no session-history input |
| M13 | Adaptive cross-check | `docs-only` depth policy | **wire** | No risk×reliability×evidence depth matrix; no per-pair outcome tracking |

**Phase placement** (for TASK-007): M06's join/schema fixes and M01's playbook-wiring are
phase 1–2 prerequisites; M11/M12/M13 land with the verification/review phase; M07 wiring and
M09 measured selection depend on joined outcome data and belong late; M05/M08 are pure reuse.

## Mechanism Rows

### M01: Intake + playbook routing

- **pstack source evidence** — master-v6 §4 "Mode → Playbook → Skill Architecture" (:218),
  §30 "Router chọn loại Playbook" (:1184, `if task matches known stable workflow`),
  §31 "Primary Intent + Modifiers" (:1215); roadmaps `M01-unified-route-rigor-fast-path.md`
  (route contract + Fast Path, :15) and `M02-bug-fix-issue-workflows.md` (:5 "no playbook
  command knowledge is required"); playbook catalog PB-U01..U23 at master-v6 :14937+.
- **UKit status** — Two routers: `skill-router.sh` on the hook path is `running-real` on
  Claude Code + omp, `coded-not-wired` on Codex (GTA `## Module Status` "Prompt router (hook
  path)"); `route-task.mjs` is `running-real` but instruction-mediated on all three engines
  (GTA "Helper router"). Playbooks: `ukit playbook list|show` → `src/core/userPlaybooks.js`
  resolves `template_user/playbooks/{bug-fix,issue-implementation}.md` but has **no router or
  hook caller** — intake never consumes playbooks (GTA `## Module Status` "Playbooks",
  `## Engine-neutral gaps` #4). Router split-brain: `grep -c route-task skill-router.sh` → 0;
  `rigor|resumable|fastPath|decisionPlane` all 0 hits in `skill-router.sh` (GTA §2 KEY FINDING).
- **Real user gap** — A user saying "fix the Save button" gets a mode+skill route today, but
  no ordered playbook sequence, no playbook-level finish predicate, and no enforcement that
  the richer route schema ran. Natural-language intake already works; the missing piece is
  *selection* of a playbook record by the router, not a new UI.
- Decision: `wire`. Reuse both existing routers and `userPlaybooks.js`; do not build a
  new intake surface. The work is (a) resolve the split-brain so one routing decision emits
  mode + rigor + playbook id, and (b) add playbook-id selection to the route contract.
- **Minimal design sketch** — Extend the resolved-route schema (already emitted by
  `route-task.mjs:80-123`) with `playbookId` drawn from a registry over
  `template_user/playbooks/*.md` frontmatter (`id:` + `lanes:`); hook-path router
  (`skill-router.sh`) gains the same selection via the shared route catalog — or the emission
  fields move into the hook path (see M03). Playbook loading stays lazy: the model reads the
  file only when routed. No `/playbook` command — routing stays natural-language.
- **Cost estimate** — Router-side classification: ~0 added latency (deterministic table over
  signals already computed); one extra file read (~1–3k tokens) only when a playbook matches.
  No mandatory model call. Build cost: small — one contract field + registry read + catalog
  entries; mirror parity tests already exist to extend.
- **Failure modes** — Playbook id routed but file missing/invalid frontmatter → degrade to
  plain mode route with a logged reason, never block. Router selects playbook on Codex where
  the file exists (symlinked `.codex/ukit`) but enforcement surface is advisory → honest
  fallback = instruction to read the file. Over-eager playbook matching on ambiguous prompts
  → `unclassified` route stays playbook-less.
- **Falsifying experiment** — Ship `playbookId` in route output; run 10 natural prompts
  covering the 2 shipped playbooks + 3 non-playbook tasks on Claude Code; pass = correct
  playbook id on ≥8/13 with zero blocks on non-playbook tasks; fail (→ redesign selection
  signals) if precision <50% or any simple prompt gains handoff-style ceremony.
- **Conflation check (direct/fast path vs handoff pipeline)** — **Not conflated today: the
  two lanes are genuinely separate** (`skill-router.sh`/`route-task.mjs` direct routing vs
  `docs/AI_HANDOFF/` + `handoff-*` commands). The defect is weaker but real: the *richer*
  route (rigor/fastPath/playbook) exists only on the instruction-mediated helper path, so a
  direct request handled purely by the hook router can silently get less routing than a
  request where the model chose to run `route-task.mjs`. No handoff ceremony is imposed on
  direct asks — the risk runs the other way (under-ceremony), which M11/M12 bounds.

### M02: Evidence-based investigation

- **pstack source evidence** — master-v6 §34 "'Why' Investigation" (:3686), §36 "Context
  Recall" (:3727), §39 "Evidence Ledger" (:1434), §97 "Static Playbook Example — Bug Fix"
  (:2781: FRAME → reproduce → isolate → fix → verify); PB-U01 Investigation (:14937),
  PB-U05/PB-U06 runtime/trace forensics (:15058,:15091); roadmap `M02-bug-fix-issue-workflows.md`
  §"Bug-Fix Workflow Contract" (:42) — hypothesis-driven root cause over `find-cause` lanes.
- **UKit status** — `running-real` on the lane side: `find-cause` mode exists in
  `src/index/taskRouting.js` (GTA §12 "Playbooks / misc helpers"; M02 roadmap baseline :9),
  debugging skills ship (`debugging-toolkit`, `systematic-debugging`, `root-cause-tracing` in
  `template_project/.claude/skills/`), and the ledger records receipts (`record-execution.mjs`,
  GTA §4). The shipped `template_user/playbooks/bug-fix.md` encodes exactly this discipline
  (reproduce → binary-search hypotheses → smallest fix → same-surface verify) but is only
  reachable via manual `ukit playbook` (GTA "Playbooks" row). Per-engine: full on Claude
  Code/omp; Codex = instruction-mediated only.
- **Real user gap** — The discipline exists as a document; nothing guarantees a bug report
  actually flows reproduce→root-cause→fix-proof instead of pattern-matching a patch. On Codex
  even the advisory hook enforcement is absent.
- Decision: `wire`. Content quality is already good (the shipped bug-fix playbook is the
  right sequence); the gap is routing integration plus the M01 playbook selection.
- **Minimal design sketch** — Once M01 emits `playbookId: bug-fix` for bug intents, the
  playbook's step predicates bind to existing lanes: reproduce = agent tool calls;
  root-cause = `find-cause` lane + `root-cause-tracing` skill; fix-proof = completion gate
  requires `writeAttempted` + verification receipt (already in `exec-ledger` fields, TM §3:
  144/200 ledgers carry outcome fields). No new runtime module; contract = route field +
  completion-predicate check.
- **Cost estimate** — Adds ~1 file read on bug routes only; verification receipts already
  written today (no new hook). Token cost ≈ playbook body (~600 words). Risk of over-trigger:
  bound by routing only clear bug intents.
- **Failure modes** — Unreproducible bug → playbook must allow `INCONCLUSIVE` + evidence of
  attempts (SPEC §10), not fabricated success. Symptom-patch temptation → completion
  predicate requires root-cause line; weak enforcement on Codex (advisory only).
- **Falsifying experiment** — 5 seeded bugs of known root cause: pass = routed runs produce
  `find-cause` + repro-before/after ledger evidence in ≥4/5; fail if symptom-patches ship
  (verdict green without repro evidence) — detectable via `exec-ledger` fields already
  collected.
- **Conflation check** — Bug fix runs on the direct path today (no handoff required) and must
  stay there; the owner floor (root cause + failing→passing proof) applies on the fast path,
  not just in handoff. Not conflated.

### M03: Rigor-tiered design

- **pstack source evidence** — master-v6 F004 "Rigor Detection" (:3422 "Không phải task nào
  cũng cần workflow nặng"), §38-41 design-depth sections (F038 "Architect Before Commit"
  :3762, F040 Arena :3791); roadmap `M01` §Scope (:15 "rigor R0-R4, ceremony budgets,
  Fast Path enforcement, monotonic evidence-driven escalation") and `M03` §"Conditional
  Design Contract" (:66 "design depth is part of the resolved route", D0-D4).
- **UKit status** — `route-task.mjs` already emits `rigor`, `fastPath`, `riskFloor`
  (:80-123, GTA §2) at `routing.rigor.stage: "default"` (GTA Config snapshot :86-99). But the
  hook-path router carries 0 hits for `rigor`/`fastPath` (GTA KEY FINDING) — status:
  `running-real` when route-task runs, `coded-not-wired` on the automatic path for the rigor
  field specifically; executionMode/verificationPolicy hints in `skill-router.sh` are a
  partial static substitute. Design work itself is `docs-only` (skills `frontend-design`,
  no depth ladder).
- **Real user gap** — Rigor exists in the schema but silently absent on the default path, so
  ceremony suppression/escalation the schema promises only happens when the model opts into
  the helper. Tiny edits mostly work anyway (because there is little ceremony), but
  risk-driven *escalation* has no enforcement surface on the hook path.
- Decision: `wire`. The schema and stages ship `default` already; the fix is emission
  coverage, not new design.
- **Minimal design sketch** — Emit `rigor` (+ `fastPath`, `riskFloor`) from the hook router:
  either `skill-router.sh` calls into the route catalog's rigor function, or the inline
  routing logic is replaced by a call to a shared rigor-resolver extracted from
  `route-task.mjs` (single source → consistency tests extend naturally). Escalation =
  monotonic: receipts raise rigor (e.g. write-fail events → `repeat-stall` feedback already
  counted in `feedback-events.json`, TM §6: 8 repeat-stall events).
- **Cost estimate** — Rigor resolution is deterministic signal evaluation; ~0 model cost,
  <10ms budgeted inside existing hook latency envelope (hooks already telemetry-armed, GTA
  §6). The real cost is *ceremony saved*: R0/R1 suppression of review/arena/design is where
  rigor pays.
- **Failure modes** — Under-rigor on a risky route (false negative): mitigate per M01 roadmap
  :163 with hard floors + escalation triggers. Split-brain persisting if rigor lands in
  `skill-router.sh` but receipts stay helper-only. Mirror drift: canonical/mirror parity
  lock-tested (GTA §13 method note) — extend those tests.
- **Falsifying experiment** — Fixture table (M01 roadmap :138 already lists the cases: color
  change, local guard, shared runtime, schema migration, auth, release): pass = hook-path
  route output carries identical rigor to helper-path output on all rows; fail if any row
  diverges or hook latency p95 grows >20%.
- **Conflation check** — Same answer as M01: no conflation (direct ≠ handoff); the gap is
  parity between the two *direct* routers, not direct-vs-handoff blur.

### M04: Verification maps

- **pstack source evidence** — master-v6 §40 "Completion Predicate" (:1457 — per-type
  conjunctive predicates: bug-fix `original_failure_resolved + root_cause_documented +
  required_tests_pass + regression_check_complete`), §39 Evidence Ledger (:1434), F053-F058
  verification/evidence feature family (:3977-4084, e.g. F054 "Real Artifact Verification",
  F056 "Before/After Verification"); roadmap `M03` §"Verification Contract" (:23-45) +
  §"Completion Predicate" (:46-50).
- **UKit status** — Verifier machinery `running-real`: `verification-guard.sh` on PreToolUse
  Bash (Claude+omp), completion gate `stop-coordinator.mjs` merging ledger evaluation +
  handoff cursor (GTA §5), `verificationPlan.js` derives docs-only/targeted/impact modes
  (M03 roadmap baseline :9). But **per-playbook verification recipes don't exist** — there is
  no launch/doctor/drive/expected/evidence/cleanup map keyed to work types (`docs-only`).
  Codex: verification enforcement `coded-not-wired` (no PreToolUse/Stop; advisory text only,
  GTA Per-Engine).
- **Real user gap** — Verification depth is generic ("run related tests") rather than
  per-artifact (UI needs rendered-evidence, migration needs rollback proof, hook needs event
  trace). On Codex nothing enforces verification at all.
- Decision: `wire` — a verification map is a lookup the existing guard/gate consumes;
  not a new engine, not a `fix` (current verifier isn't broken — it just lacks input data).
- **Minimal design sketch** — Table `workType → {launch, doctor, drive, expected, evidence,
  cleanup}` (FR-004j shape) stored beside playbooks; `verification-guard.sh` + stop evaluator
  consult it to derive required receipt classes; missing recipe → current behavior (no
  fabricated commands, M03 roadmap :88).
- **Cost estimate** — Map lookup ~0; enforcement cost is the verification runs themselves,
  which already happen — the map redirects effort toward the *right* run, net-neutral or
  net-saving by killing irrelevant suites. Build: one data table + two consumers.
- **Failure modes** — Recipe demands a harness the project lacks → capability-negotiated
  fallback receipt (M03 risks :133), never fabricated pass. Map drift vs real scripts →
  doctor step verifies recipe keys against `package.json` scripts at load.
- **Falsifying experiment** — 3 artifact classes (UI component, CLI script, docs-only) × 2
  recipes each: pass = map selects correct receipt class in all cases and stop-gate blocks a
  deliberately-unverified UI change; fail if the gate blocks a docs change for missing tests.

### M05: Independent review

- **pstack source evidence** — master-v6 §74 "Multi-Agent Deliberation" (:2282), F050
  "Reviewer / Judge Separation" (:3931 "worker viết code không nên tự là final judge"),
  F051 Cross-Model Deliberation (:3945); roadmap `M03` §"Review Policy" (:82-84 —
  evidence-driven activation, findings need evidence+applicability, non-blocking sidecar
  default, blocking only R4/constraint); `M06` deliberation experiments (:23-44).
- **UKit status** — `running-real` but instruction-mediated: `review-verdict.mjs` (mirror of
  `src/decision/reviewVerdict.js`) + `review-panel-aggregate.mjs` (deterministic consensus)
  invoked by `code-reviewer.md`/`handoff-review.md`/`handoff-fullstack.md` docs (GTA §9/§11,
  Module Status "Decision plane — review verdict" + "Review panel aggregate"). omp parity via
  real agent files; Codex `unverified` (subagent consumption unknown,
  `hostCapabilities.yaml:22`). Deterministic verdict is the authoritative fallback
  (`review-verdict.mjs:29-31`, GTA D-B safety note).
- **Real user gap** — Review executes correctly when invoked; the gap is entirely in *when*
  (doc-prescribed, not signal-driven) → covered by M12, not here. No user-facing defect in
  the machinery itself.
- Decision: `reuse`. Wire nothing new; M12's policy becomes the trigger that calls the
  existing lane. Any "replace the reviewer" idea fails the economics mandate — the aggregate
  is already deterministic and cheap.
- **Minimal design sketch** — None needed for the mechanism. M12 emits `Independent review`
  as a finite action → routes to `review-panel-aggregate.mjs`/`review-verdict.mjs` as today.
- **Cost estimate** — One reviewer subagent ≈ one extra context (diff + request); justified
  only where suspicion signals fire (M12 keeps the rate bounded). Zero cost when not
  triggered.
- **Failure modes** — Self-review masquerading as independence (SPEC §10: re-read is not
  independent) → policy prefers different model family; none available → runnable checks +
  stated limit. Codex `unverified` cell must stay honest in the integration matrix.
- **Falsifying experiment** — Feed one clean diff and one diff with a seeded unwired
  component through the review lane: pass = aggregate flags the seeded defect, clean diff
  exits with one round, total added latency <30% of task time.
- **Conflation check** — Review trigger today exists in both lanes (handoff docs + ad-hoc
  `code-reviewer`); no conflation — but M12 must ensure fast-path tasks can get ONE
  cross-check round without handoff ceremony.

### M06: Eval harnesses + hillclimb tuning

- **pstack source evidence** — master-v6 §46 "Eval Playbook" (:1592), PB-U04 Hillclimb
  (:15019), PB-U12 Eval (:15262), §88 "Learning Loop" (:2575); roadmap
  `M05-evaluation-rollout.md` (behavioral corpus :37-53, baseline-vs-shadow :55-57,
  off→shadow→canary→default promotion :67-69).
- **UKit status** — Tuning loop `running-real` end-to-end (self-improve produced a real
  `debugLoopThreshold` 2→1 apply, TM Results row + §6; `learning.tuning.applyMode:"auto"`).
  But the measurement floor is broken: route↔outcome join = **9/35 = 25.7%** bounded by the
  40-entry `route-audit.json` ring buffer vs 200 ledger files (TM §3); observability-side
  join = **1/74 = 1.4%** (TM §4); skill-accuracy reports **joined:0** because audit entries
  carry no skill-id field — a wiring gap, not data starvation (TM Results row;
  `src/diagnostics/skillAccuracy.js:123-142`); `outcome.observed` records = **1** across 3,934
  records/199 boots (TM §2). Live emit lane: `startLifecycle` has zero production callers
  (GTA Module Status "Observability emit/ingest").
- **Real user gap** — UKit cannot currently prove a route produced a good outcome at scale:
  three of four joins are structurally starved. Any hillclimb on top is tuning blind.
  Skill-level feedback literally can never fire today.
- Decision: `fix`. These are confirmed defects (schema gap + buffer asymmetry + missing
  live-emit caller), not capability choices — fix precedes any eval expansion.
- **Minimal design sketch** — (a) Emit `skillIds`/`routeFingerprint` into route-audit entries
  (the ledger already carries `routeFingerprint` — TM §3 shows 71 distinct); (b) raise or
  spill the route-audit ring (40) to ledger parity or ship audit→segment spill before
  eviction; (c) wire one production caller for `emit/lifecycle.js startLifecycle` (session
  start hook or CLI boot) so live emit flushes. Eval corpus work (M05 roadmap) rides on the
  fixed joins.
- **Cost estimate** — Schema field: negligible bytes per audit row. Live-emit caller: bounded
  flush interval, ~ms-level per session. Hillclimb compute is the *existing* self-improve
  pass — no new recurring cost; the fixes are one-time.
- **Failure modes** — Emit caller adds hook latency → keep async/bounded per existing hook
  telemetry conventions. Larger audit buffer = storage growth — cap+rotate as ledger does.
  Fixing join % without `outcome.observed` emissions still leaves blind tuning (1 record) —
  outcome emitters are a separate follow-up entry.
- **Falsifying experiment** — After fixes, one session with ≥5 routed tasks: pass = join
  coverage ≥60% on those keys and `skill-accuracy.json` shows `joined ≥1`; fail criterion
  concrete — join still ≤26% means the ring/schema fix did not take.

### M07: Autonomous runs

- **pstack source evidence** — master-v6 §82 "Autonomous Run" (:2461), §80 "Session Pickup"
  (:2428), §37 "Resume / Session Pickup" (:1383), PB-U15 Autonomous Run (:15357), PB-U16
  Orchestrate (:15383), PB-U17/PB-U18 Autopilot (:15420,:15445); roadmap
  `M06-advanced-experiments.md` §6.2 "Dynamic Workflow and Program Orchestration" (:45-58)
  and `M04` resumable-run contract (:23-55).
- **UKit status** — Handoff pipeline `running-real` on Claude Code + omp, `docs-only` on
  Codex (GTA "Handoff pipeline" row — this very run is evidence; stop-coordinator blocks Stop
  while RUN.md phase ≠ done). Resumable runs `running-real` (emit via route-task only;
  consume via reinject-context live on 2 engines, GTA "Resumable run / continuity").
  Agent-VM live lane `coded-not-wired` on all engines — `supervisor.js`/`vmEngine.js`/
  `completionGate.js` reachable only via `shadowRun` replay + self-improve `vmShadow` step
  (GTA §10 + Engine-neutral gaps #1); `decisionRuntime.*` stages `shadow` except diagnostics.
- **Real user gap** — Multi-task unattended runs work today *through the handoff doc
  pipeline* (milestone commits, cursor resume, model guard). What pstack-style autonomy adds
  (VM-supervised live orchestration) is coded but has no production entry point — current
  coverage is adequate for doc-heavy cycles but lacks program-level orchestration.
- Decision: `wire` for the resumable/autonomous coverage gap on Codex + a production
  entry point to the shadow lane only after evidence; do NOT `replace` the handoff pipeline
  with agentRuntime — it works and is cheaper. `drop` considered for the live-VM lane: kept
  as `wire` because the code exists and vmShadow already exercises it, but promotion requires
  a measured gap the doc-pipeline can't cover.
- **Minimal design sketch** — (a) Codex: resumable-run record + handoff docs already
  reachable instructionally; wire a `session-pickup` playbook (census PB-U19→UKit) instead of
  hook parity that Codex lacks. (b) Agent-VM: add `vm evidence`-gated promotion path — wire a
  live entry point (`ukit vm run`) behind the existing `off→shadow→canary→default` ladder,
  only after vmShadow receipts show advantage over the doc pipeline on handoff-style tasks.
- **Cost estimate** — Codex session-pickup playbook: ~0 (instruction file). Live VM lane:
  real recurring cost (supervisor event store, per-step receipts) — justified only for
  multi-task autonomous runs; keep shadow until evidence.
- **Failure modes** — Autonomous loop without a cursor → RUN.md/INDEX.md discipline already
  bounds this on the doc path; a VM lane must reuse `stop-coordinator` evaluators, never a
  second authority (GTA M04 roadmap: "stop coordinator remains the single owner"). Promotion
  without evidence violates owner default-on directive (D-A: evidence gate before default).
- **Falsifying experiment** — Replay 3 real past handoff runs through `vm shadow-run` vs doc
  pipeline: wire-for-live only if the VM lane catches ≥1 defect the doc pipeline missed or
  cuts cycle time ≥25% with equal verdicts; otherwise stays shadow (effectively a deferred
  drop).

### M08: Release verification

- **pstack source evidence** — PB-U14 Shipping (:15327), PB-U23 Opening a PR (:15577),
  PB-U19 Session Pickup release adjacency; static set PB19 Release/PB20 Rollback
  (master-v6 :495-502); roadmap `M05` rollout/rollback (:113-115 "npm dry-run, publish,
  registry-version equality policy in the same cycle" — already UKit-aware).
- **UKit status** — `running-real` as a maintainer lane: `scripts/release/verify-release.mjs`
  (`yarn release:verify`, package.json:63), mandatory git→GitHub→npm parity chain is
  project-owner policy (PROJECT_IMPORTANT §4), `review-release` route mode exists (TM §3
  byMode shows 4 routes, 2 joined). Not an agent-session playbook — the release *chain* is
  enforced by process + script, and `delivery` skill ships in the catalog.
- **Real user gap** — Small: end-user projects don't ship UKit-style npm releases; the
  mechanism matters mainly for UKit itself, where it is already mandatory and scripted. The
  genuinely missing piece is a *release playbook* in the catalog for parity with the 15 work
  groups (TASK-009/010 covers).
- Decision: `reuse`. Verify-release.mjs + parity policy is exactly the mechanism;
  adoption = a thin `release` playbook draft pointing at the real commands.
- **Minimal design sketch** — Playbook draft `id: release` (TASK-010): steps = version bump →
  test:release-core → git push+tag → gh release → npm publish --dry-run → publish →
  `release:verify --post-publish` parity check. Evidence = the three version probes.
- **Cost estimate** — Reuses existing script; the playbook adds ~1 file read on release
  routes only. No new recurring cost.
- **Failure modes** — Playbook says "published" without parity → evidence fields require the
  three probes' output; partial publish (git-only) must report "not shipped" per owner §4.2.
- **Falsifying experiment** — Dry-run the release playbook steps against this repo's real
  scripts: pass = every step maps to an existing command with a checkable receipt; fail =
  any step requires a command that doesn't exist (then the playbook is fiction).
- **Conflation check** — Release is a distinct route; no direct/handoff ambiguity worth more
  than this note — a release request must NOT auto-trigger handoff-fullstack.

### M09: Role-based model routing

- **pstack source evidence** — master-v6 §1 "Engine Mapping" (:101-146: lite/code/smart
  abstract tiers, OMP mapping), §35 "Model Role Routing" (:1324 "workflow chỉ nói role"),
  F051 Cross-Model Deliberation (:3945); roadmap `M07-unic-decision-plane.md` §"Lane, Model,
  Reasoning Effort, Lease" (:122-124 — `executionModelRole` + `reasoningEffort` shortlisted
  from host-declared capabilities).
- **UKit status** — `running-real` but **static**: `.omp/config.yml modelRoles` fixed map +
  `orchestration.orchestratorModel: "claude-sonnet-5"` static default (GTA D-B table :203);
  `handoff-model-guard.sh` enforces the tier contract once chosen (`running-real`, GTA Guard
  hooks row). `route-task.mjs` emits `modelTier` *recommendations* (:86) but assignment
  remains static — no per-task measured-reliability selection exists.
- **Real user gap** — A stronger/weaker model pairing is a fixed config choice, not a
  measured one; cost optimization (smol for tiny tasks) depends on the user pre-picking a
  tier. UKit cannot yet answer "which model should implement vs review" from evidence.
- Decision: `wire` — the tier vocabulary + enforcement + recommendation field all
  exist; wire the decision plane + outcome data into actual selection.
- **Minimal design sketch** — Once M06 joins produce per-model×task-type outcome rates,
  `route-task`'s `modelTier` recommendation becomes authoritative within a bounded allowed
  set (tiers, not model names — provider-neutral per M01 roadmap :108); handoff-model-guard
  keeps enforcement deterministic; `unic-decision` can rank within the allowed set (M10).
- **Cost estimate** — Selection itself ≈0 (table lookup over joined stats). Savings: routing
  tiny-fixes to smol tier where reliability data supports it is a direct token-cost win —
  this mechanism *pays for itself* once joins exist.
- **Failure modes** — Reliability signal too thin → default stays the static map (honest
  fallback); overfitting to few outcomes → require minimum sample + confidence per M07
  probability policy (:132-134); model identity bias → roles only, never provider names.
- **Falsifying experiment** — After outcome joins cover ≥50 routes: A/B shadow — log what
  measured selection would have picked vs actual tier; promote only if the measured pick
  agrees with actual on ≥60% AND disagreements skew toward cheaper tiers without verdict
  regressions.

### M10: unic-decision decision plane

- **pstack source evidence** — `docs/pstack/UNIC_DECISION_SPEC.md` + `UNIC_DECISION_GUIDE.md`
  (in-corpus specs); roadmap `M07-unic-decision-plane.md` (typed request/response contract
  :60-98, decision catalog :104, probability policy :132, milestones M07.1-M07.4).
- **UKit status** — `running-real` with the invocation caveat on all three engines:
  `decisionPlane.enabled:true, stage:"default"` shipped (GTA Config snapshot);
  `route-task.mjs runRouteDecisionShadow` (:2019-2112) spawns `unic-decision.mjs` (3s cap)
  and writes `decisions.tsv` receipts; review family via `review-verdict.mjs` — but **the
  shadow is reachable only when route-task runs** (instruction-mediated; GTA "Decision plane
  — route shadow" row). `src/decision/{runtimeDecide,runtimeScheduler,runtimeFilter,lease}`
  = `coded-not-wired` (shadow/fixture consumers only). Owner treats unic-decision as a local
  UNIC model for bounded typed decisions, near-zero cost (PROJECT_IMPORTANT §2.4).
- **Real user gap** — The decision plane exists and is ON, but its coverage is bounded by the
  same helper-invocation gap as M03: automatic hook-path routes get no shadow comparison, so
  calibration evidence accumulates only on opted-in routes.
- Decision: `wire` — same fix as M01/M03: move/broadcast decision-shadow emission onto
  the hook path (or unify routers), plus register the new decision points M11-M13 create.
- **Minimal design sketch** — `skill-router.sh` (or a shared resolver it calls) emits the
  same batched shadow preflight route-task does; receipts → `decisions.tsv` as today.
  New question families (review-trigger, cross-check-depth, playbook-select,
  **fix-loop lane-deepening / verification-depth** per owner directive #3) register in the
  catalog with deterministic candidate sets + hard floors; session-context features enter the
  decision state only as bounded enums/counters (transcript text is forbidden payload per M07
  roadmap §"Security and Privacy" :152-154); authorization stays deterministic
  (existing invariant, GTA safety note :210).
- **Cost estimate** — One local-model call batched per route (~3s cap, near-zero $ per owner)
  only where a decision family is registered; shadow mode = no behavior change. Economically
  favorable if it replaces even occasional generative-model rerouting.
- **Failure modes** — Endpoint down/slow → existing typed failure outcomes + deterministic
  fallback (route-task :1875-1877 "deterministic policy stays authoritative"); batch adds
  hook latency → keep 3s cap + async. Calibration unproven → `confidence` diagnostic only,
  thresholds use raw label probabilities (M07 :132-134).
- **Falsifying experiment** — Enable shadow on hook path for 100 routes: pass = ≥90% receipt
  coverage, median added latency <100ms, zero route-field rewrites (authority check); fail if
  coverage <50% (then the shadow adds cost without evidence value → keep helper-only).

### M11: Small-feature fast path

- **pstack source evidence** — `none — owner-mandated` (SPEC §6 Frontend steps 1-6;
  FR-004(b) fast-path separation: feature done-criteria = new behavior appears and works vs
  bug-fix's old failure gone). Adjacent pstack support: M01 roadmap Fast Path (:15, R0/R1
  suppression), master-v6 §98 "Static Playbook Example — Feature" (:2807).
- **UKit status** — Partial, helper-path only: `fastPath` emitted by `route-task.mjs`
  (:80-123) at `routing.fastPath.stage:"default"`, **absent from `skill-router.sh`** (0 hits,
  GTA KEY FINDING). `tiny-fix`/`local-fix` execution modes exist and produce low ceremony
  naturally. There is no small-feature *done-criteria* policy — nothing distinguishes "file
  created" from "component wired into usage flow and observed working" (owner step 2-3).
- **Real user gap** — "Create a search-list component" today either gets ad-hoc direct work
  (fine, but no wired-into-flow guarantee) or occasionally gets pulled toward heavier flow.
  The gap is a *guarantee*: usable slice + surface verification + one optional cross-check —
  without spec/design ceremony.
- Decision: `wire`. The fast-path field exists; wire it onto the hook path and attach
  the feature-specific done-criteria + escalation triggers from SPEC §6 step 4.
- **Minimal design sketch** — Route field `fastPath: small-feature` emitted when intent =
  create + scope is single-surface; route emits done-criteria hints (usable slice, wired into
  usage flow, surface-verified) into `skill-router-state.json` so `stop-coordinator`/
  `verification-guard` see them. Escalate to design flow only on listed triggers
  (multi-screen, public API, persistent data, auth, complex state, hard-to-reverse).
  ONE optional cross-check round allowed per M13 matrix — model reliability is a signal.
- **Cost estimate** — This mechanism is the *savings* side of the mandate: suppresses
  spec/architect/arena/multi-reviewer ceremony on the most common request class. Added cost
  = ~0 routing + optional 1 review round (bounded). Net: negative cost (saves tokens).
- **Failure modes** — Under-scope (feature is really multi-screen) → escalation triggers list
  + rigor raise on discovered impact (M03). Unwired deliverable (component exists but not in
  flow) → done-criteria includes "wired into usage flow"; the single most likely cheat.
  Cross-check abuse → one round default, expand only on critical finding (SPEC FR-004d).
- **Falsifying experiment** — 10 real "create X doing Y" prompts: pass = ≥8 produce
  wired+surface-verified slices with no spec-phase artifacts; measure unnecessary-question
  count and time-to-done vs baseline (same prompts on current main); fail if any prompt
  auto-spawned handoff/task files (that's unnecessary escalation — EVAL_MATRIX metric).
- **Conflation check (direct/fast path vs handoff pipeline)** — **No conflation today — and
  this row is where the property must be preserved.** Current risk is inverse: the fast path
  is *implicit* (absence of ceremony), not a routed decision, so nothing records that
  "direct fast path" was deliberately chosen vs "handoff triggers not met". The wiring above
  makes the fast path an explicit route outcome (recorded, evaluable) while keeping it
  ceremony-free — the direct path stays direct.

### M12: Review decision policy

- **pstack source evidence** — `none — owner-mandated` (SPEC FR-004(c): finite actions
  `Finish | Run targeted check | Independent review | Escalate | Inconclusive`, minimum
  inputs, suspicion-signal catalogue, calibration plan). Adjacent: M03 roadmap "Review
  Policy" (:82-84, evidence-driven activation).
- **UKit status** — `docs-only` for the trigger logic: review execution exists (M05 row:
  `review-panel-aggregate.mjs` + `review-verdict.mjs`, `running-real` when invoked) but is
  invoked per fixed policy in command docs — `handoff-review.md`, `code-reviewer.md`,
  `handoff-fullstack.md:579` (GTA §11 + D-B "Review/cross-check invocation" row: "no 'is
  another round needed' evaluator exists"). Completion gate decides *may stop* but not
  *should we check once more*. **Fix-loop detection exists but escalates only the model
  tier**: repeat-fix signals are real — `repeat-stall` derived from audit `repeatCount` with
  no matching `writeSucceeded` ledger (`src/diagnostics/feedbackEvents.js:155-158`),
  `rescueMode` on audit entries (`src/index/taskRouting.js:1578`), in-session
  `riskEscalation` + `applyRescueBiasToRouteSummary` + `applyEscalationToRouteSummary` on
  cached route state (`route-task.mjs:1614-1643`), threshold `orchestration.escalation.
  debugLoopThreshold: 2` with `tierOrder [lite,code,smart]` (`src/core/runtimeConfig.js:
  377-382`) — but the escalation target is tier-bump only; **nothing routes a repeated
  fix-loop to `unic-decision` for deeper-lane/deeper-verification selection** (the decision
  shadow has no fix-loop question family, `route-task.mjs:2019-2112`). **Session context:
  the router sees only the current prompt** — `skill-router.sh` reads `payload.prompt`/
  `user_prompt`/equivalents (`skill-router.sh:77,624-625,2421`); `transcript_path` is mapped
  into hook payloads (`ukit-bridge.js:210-236`) but no consumer reads transcript content
  (0 `transcript` hits in `skill-router.sh`/`completion-gate.sh`); `user-correction` events
  exist only via manual `ukit feedback` (`src/cli/commands/feedback.js:72`). Structural
  history signals (repeatCount, rescue, continuationState) are consumed; *semantic* history
  (prior prompts, same-symptom re-ask, frustration) is not.
- **Real user gap** — A run declares done either after self-verification (no independent
  signal) or after fixed review (sometimes wasted). Neither is signal-driven: nothing weighs
  fix-retry history, diff-width-vs-request, or verification-evidence quality to choose among
  the five actions. Owner directive #3 sharpens this: a bug that keeps failing fix-verify
  rounds ("fast becomes sloppy") should **auto-escalate into `unic-decision` for a more
  rigorous lane** — deeper debugging + deeper verification — not merely a stronger model on
  the same shallow route. Owner directive #4 sharpens the input side: "fix the button" after
  3 failed rounds in history is a *different problem* than a fresh "fix the button" — today
  that difference reaches the route only through coarse counters, never through context.
- Decision: `wire` — the evaluator is new but consumes only existing signals (ledger
  receipts, route state, feedback-events kinds already counted: rescue/repeat-stall — TM §6)
  and emits into the existing review lane.
- **Minimal design sketch** — Deterministic rule evaluator at checkpoints (pre-Stop gate and
  playbook step boundaries): inputs = request, done-criteria, diff stats, tool/test outputs,
  retry history, **session-context features** (prior-attempt count, same-symptom re-ask,
  manual user-correction events — today only counters exist; a bounded history extractor
  over `transcript_path` is the new input seam), (later) model×task outcome rates; outputs =
  the 5 finite actions with named next check. **`Escalate` is a real lane change, not just a
  tier bump**: repeated-failure-count × same-symptom fires a `unic-decision` question
  (`laneDeepening`/`verificationDepth` family — deeper debugging lane, deeper verification
  depth) within the code-allowed action set; the existing tier escalation
  (`runtimeConfig.js:377-382`) remains the deterministic fallback. `unic-decision` MAY rank
  within the allowed action set (M10); safety stays deterministic. Calibration: log
  decision+outcome; thresholds start rule-based, tune from joined data only
  (SPEC §FR-004c calibration plan).
- **Cost estimate** — Rule eval ~0; history features ≈ transcript tail read (bounded bytes,
  once per checkpoint — cheaper than a wasted review round). The expensive action is
  `Independent review` (one subagent ≈ one context) and `Escalate` (one local-model call +
  a deeper lane — pays only when it ends a fix loop that would otherwise burn more turns).
  The policy exists to *spend* those only on suspicion-signal hits — measured tradeoff:
  review cost vs caught defects + escaped-defect rate (EVAL_MATRIX `unnecessary-review` /
  `escaped-defect` metrics).
- **Failure modes** — Over-review (every task gets a round) → suspicion-signal-gated, cap
  per run; under-review on subtle defects → random-sampling audit on passed tasks
  (SPEC §FR-004c); `Inconclusive` must report verified-vs-not honestly, never block forever
  (round cap + timeout). **Fix-loop specifics**: same-symptom detection can false-positive
  on genuinely different bugs in one session → require repeated failure *on the same
  requestKey/route fingerprint*, not session-wide counters; deeper-lane escalation must
  still degrade to deterministic tier-bump when the decision endpoint is unavailable
  (existing typed-failure semantics, M07 roadmap :138-140); history features can leak
  frustration noise into rigor → keep signals bounded enums/counters, never raw transcript
  text into policy (privacy boundary per M07 §"Security and Privacy" :152-154).
- **Falsifying experiment** — Fixture set: 3 clean tasks + 3 seeded-suspicion tasks (unwired
  component, impl-detail-only tests, repeated-fix history). Pass = policy picks `Finish` on
  all clean tasks and a non-Finish action naming the right check on ≥2/3 seeded; measure
  unnecessary-review rate — target provisional, baseline method: same fixtures on current
  fixed-policy flow. Fix-loop arm: a task whose first two fix attempts fail on the same
  fingerprint must trigger `Escalate` → deeper-lane question, not a third same-lane retry.
- **Conflation check (direct/fast path vs handoff pipeline)** — **No conflation today**, and
  this evaluator is what keeps it that way: today handoff tasks get mandated review rounds
  while direct tasks get none — the policy makes review a *signal* decision, so a fast-path
  task can earn one targeted cross-check (and a handoff task can skip a redundant round)
  without either inheriting the other's ceremony.

### M13: Adaptive cross-check

- **pstack source evidence** — `none — owner-mandated` (SPEC FR-004(d): verification-depth
  dimension; matrix = change-risk × implementer-reliability × evidence-quality; per
  role/model × project configurability; ≥3 illustrated cases). Adjacent: M03 roadmap review
  activation (:84), M06 Arena/Swarm only for rare complex tasks (:5 "without adding default
  ceremony").
- **UKit status** — `docs-only` as a policy: the inputs partially exist — ledger carries
  outcome fields (144/200, TM §3), feedback-events count `repeat-stall`/`rescue` (TM §6),
  model tiers + guard exist (M09 row), and fix-retry history is derivable from
  `repeatCount`/rescue audit fields (`taskRouting.js:1576-1578`,
  `feedbackEvents.js:150-158`) — but **no mechanism combines them into a depth
  decision**, implementer-reliability cannot be computed until M06's joins work
  (skill-accuracy join=0 today), and session-context features (directive #4: prior-attempt /
  same-symptom history) have no producer — `transcript_path` reaches hook payloads
  (`ukit-bridge.js:210-236`) with no content reader downstream.
- **Real user gap** — Verification depth is uniform: a trusted model's trivial change and a
  struggling model's subtle state fix face the same evidence bar. Users pay either in
  escaped defects (too shallow) or wasted review rounds (too deep).
- Decision: `wire` — new policy component, but built entirely on existing signals and
  the M12 action set; no new runtime engine.
- **Minimal design sketch** — Depth matrix `risk (route rigor + diff stats) × reliability
  (per-model×task outcome rate once joined; default = project baseline) × evidence-quality
  (receipt classes present: real-run vs build-only)` → cross-check depth ∈ {none, runnable
  checks, one review round, escalate}. Config schema `crossCheck.{role|model}×{project}`
  bounded overrides; default-on with the lean rules (request+diff+context+run-evidence to
  reviewer, findings-only output, different-model-family preference, round cap,
  `INCONCLUSIVE` honesty). No independent reviewer → runnable behavioral checks + stated
  limit.
- **Cost estimate** — Cheapest tier (runnable checks) ≈ test-run cost already paid; the
  review round is the only real spend and is gated to the matrix cells where defect risk
  outweighs it. Tracking adds ~3 fields to receipts (who-implemented, who-reviewed, verdict).
- **Failure modes** — Reliability signal gamed/thin → minimum-sample gate, default neutral;
  cross-check loop → hard round cap + timeout + INCONCLUSIVE (SPEC §10); false "independence"
  via same-model re-read → family check enforced, else runnable-checks downgrade.
- **Falsifying experiment** — 3 named cases from SPEC: (a) trusted model + good checks →
  depth `none/runnable`; (b) weak-reliability model on small task → one review round catches
  a seeded unwired-component defect; (c) high-risk change by strong model → escalate to
  review regardless of reliability. Pass = all three pick the specified depth and total
  added latency on (a) is <10%.
- **Conflation check (direct/fast path vs handoff pipeline)** — **No conflation today**;
  this policy decouples the axes entirely: implementation depth (fast path vs full workflow)
  and verification depth (0–2 rounds) become independent decisions — so the fast path is no
  longer implicitly "low-assurance" and handoff is no longer implicitly "high-assurance".
  That separation is precisely the owner requirement.

## Cross-cutting notes for downstream tasks

1. **Split-brain is the load-bearing fix.** M01, M03, M10, M11 all reduce to one root cause:
   `skill-router.sh` reimplements routing and never calls `route-task.mjs` (GTA §2). TASK-005
   should carry a single foundation-fix entry for route-parity (shared resolver or emission
   port) that four mechanism rows depend on — do not create four competing fixes.
2. **Measurement before mechanism.** M06's three join defects (ring buffer, missing skill-id
   field, missing `startLifecycle` caller) are confirmed bugs that gate M09's reliability
   signal and M13's matrix. Order: M06 fix → evidence accumulation → M09/M13 promotion.
3. **`unverified` cells stay honest.** Codex subagent consumption (`hostCapabilities.yaml:22`)
   and Codex review-panel aggregate are `unverified` — backlog entries for those are
   *investigation* tasks, not fix tasks (SPEC §4 unhappy path).
4. **No `drop` verdicts this round.** Each mechanism showed either existing UKit machinery to
   reuse/wire (M01-M05, M08-M10), confirmed defects to fix (M06), coded-but-unwired capability
   with a cheaper incumbent worth keeping (M07), or owner-mandated scope (M11-M13). The
   census-level `drop` candidates (e.g. Cursor-dependent playbooks) live in TASK-009's
   per-playbook decisions, not here.
5. **Codex is the recurring weak surface.** Hook-dependent mechanisms are `coded-not-wired` or
   `docs-only` there; every wired design above specifies an instruction-mediated fallback —
   the integration matrix (TASK-011) must not mark those cells `PROVEN LIVE`.
6. **Owner directives #3/#4 share one producer.** Fix-loop→deeper-lane escalation (M12) and
   session-context routing inputs (M12/M13) both need a single bounded history extractor:
   transcript tail → {prior-attempt count, same-symptom flag, re-ask events, correction
   events} — emitted as counters/enums into route state and `decisions.tsv` feature packets,
   never raw text. Build it once (backlog entry in TASK-005) rather than per mechanism; the
   current counters (`repeatCount`, `rescueMode`, `continuationState`) prove the detection
   layer works — the gap is (a) the escalation *target* (unic-decision deeper-lane question,
   not just tier-bump) and (b) semantic history beyond counters.
