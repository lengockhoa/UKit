# C82 UKIT_PLAYBOOK_ROADMAP — 6-phase evidence-driven rollout for the playbook catalog

Cycle: C83 wave 6 / TASK-007 · Base: `main` @ `95b30af9` · Written 2026-09-27.
Docs-only deliverable (SPEC §3): every entry below is future implementation work; nothing
here was executed this cycle. Phase IDs `P1..P6` are stable IDs consumed by TASK-008.

**Evidence base (cited, not re-derived):**

- `GTA` = `GROUND_TRUTH_AUDIT.md` (TASK-001) — audited call paths + module statuses.
- `TM` = `TELEMETRY_MEASUREMENT.md` (TASK-002) — measured baselines: route↔outcome join
  25.7% (9/35), observability-side join 1.4% (1/74), skill-accuracy join 0,
  `outcome.observed` = 1 record / 3,934 records / 199 boots.
- `GAP` = `GAP_ANALYSIS.md` (TASK-003) — M01–M13 wire/reuse/fix decisions + cross-cutting
  ordering notes (split-brain load-bearing; measurement before mechanism).
- `CENSUS` = `PSTACK_PLAYBOOK_CENSUS.md` (TASK-009) — 9 adopt / 6 merge / 8 defer / 0 drop.
- `ARCH` = `UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (TASK-004) — 15-group taxonomy, fast-path
  separation, review decision policy, adaptive cross-check, verification map, routing
  decision table, data contracts.
- `DRAFTS` = `UKIT_PLAYBOOK_DRAFTS.md` (TASK-010) — file-ready playbook contents.
- `TASKS` = `UKIT_PLAYBOOK_TASKS.md` (TASK-005) — the executable backlog `BL-001..BL-032`;
  this roadmap assigns every BL- entry to exactly one phase.
- `EVAL` = `EVAL_MATRIX.md` (TASK-006) — fixture corpus (F-xx/E-xx) + `## Metrics` names;
  GO/NO-GO gates reuse metric names verbatim.
- `MATRIX` = `INTEGRATION_MATRIX.md` (TASK-011) — 45 playbook×engine cells + runtime-edge
  cells; phases move cells `SOURCE ONLY`/`SHADOW`/`CONFIG ONLY` → `PROVEN LIVE`.
- `SPEC` = `docs/AI_HANDOFF/SPEC.md` — FR-005 is the contract for this file.

## Roadmap contract (applies to every phase)

- **Phase order is the owner brief's order** (SPEC FR-005): join fix → vertical slice →
  verification/review → expansion → eval/hillclimb → autonomous-run/release. Each phase
  carries the same nine fields: hypothesis, baseline, smallest slice, GO/NO-GO gate,
  metrics, cost, per-engine parity, rollback, removal-if-no-value.
- **Threshold policy.** Every numeric threshold is marked `proposed` and carries a
  baseline-measurement method — none is arbitrary. Proposed numbers seed the gate;
  a threshold becomes binding only after the named baseline method has been run on the
  current `main`. Where a phase's baseline method cannot run until its own fixes land
  (P3+), the baseline method explicitly says so and the previous phase's exits supply the
  numbers.
- **Default-ON rule.** UKit decides automatically; no user-facing settings are added for
  any phase (owner directive). Anything that could not exist safely default-on is not
  shipped — it stays shadow per the `off→shadow→canary→default` ladder (GAP M07, BL-031).
- **Codex ceiling.** No CX cell may claim `PROVEN LIVE` while resting on the BL-008
  advisory contract; instruction-mediated is `SHADOW`-class at best (TASKS note, SPEC
  FR-012). Every phase states its Codex story in `Per-engine parity`.
- **Removal-if-no-value is mandatory.** A mechanism that cannot show value at its GO/NO-GO
  gate is deleted, not deferred (owner brief §9). Deferral is reserved for blocked
  prerequisites; a green-looking phase that secretly failed its gate is the anti-goal.

## Per-playbook-batch release gate

One gate governs every batch of playbook files a phase ships; defined once here and
referenced per phase as **release gate**:

1. **Real install tree.** Install the batch into a throwaway project via the real
   installer (`manifests/platform.user.yaml` user pass → `~/.ukit/playbooks/`) — never
   test against `template_user/` source files only.
2. **Natural prompt per engine.** Drive a natural-language prompt per playbook per engine
   (Claude Code, omp, Codex) — no `/playbook` command, no fixture-only routing.
3. **Observe route/steps/output/evidence.** Record the route record (`playbookId`,
   `fastPath`, `rigor`, lane), the steps actually run, the user-visible output, and the
   evidence receipts attached to the terminal `OutcomeRecord`. Compare against the
   playbook's `expected`/`evidence` columns in ARCH §Verification Map.
4. **Re-run post-update for mirror drift.** After the canonical→`template_project/`
   mirror sync, re-run the same prompts; divergence between canonical and installed-mirror
   behavior fails the gate (GTA parity-lock method).
5. **Cell promotion.** Only a playbook whose recipe was executed on that engine moves to
   `PROVEN LIVE` in MATRIX; anything else stays `SOURCE ONLY`/`SHADOW`. CX results under
   BL-008 advisory contract promote at most to `SHADOW`.

---

### Phase 1 (P1) — Join/route↔outcome fix: repair the measurement floor and end router split-brain

> Release gate: N/A — P1 ships no playbook files; gate applies from P2 onward.

| BL- | Scope in this phase | Type |
|---|---|---|
| BL-003 | Route-audit `skillIds`+`routeFingerprint` schema fix | confirmed-bug-fix |
| BL-004 | Route-audit ring-buffer spill / parity with ledger | confirmed-bug-fix |
| BL-005 | Live-emit `startLifecycle` production caller | confirmed-bug-fix |
| BL-006 | Router split-brain: shared route resolver (hook path ⇐ helper path) | foundation-fix |
| BL-007 | `outcome.observed` terminal emitters | foundation-fix |
| BL-008 | Codex no-hook enforcement fallback contract (`enforcement: advisory`) | foundation-fix |
| BL-001 | Codex subagent-consumption capability probe | investigation |
| BL-002 | Codex review-lane reachability probe | investigation |

- **Hypothesis.** Repairing the three confirmed join defects (schema gap, ring asymmetry,
  missing live-emit caller) plus terminal outcome emitters makes route→outcome evidence
  accumulate at rate, and one shared route resolver makes hook-path and helper-path routes
  emit identical fields — the precondition for every later phase (GAP notes 1–2;
  TASKS ordering note). Codex honesty probes (BL-001/BL-002) convert `unverified` matrix
  cells into tested values before any phase builds on them.
- **Baseline** (measured, TM — no `proposed` needed): route↔outcome join 25.7% (9/35);
  observability join 1.4% (1/74); skill-accuracy join 0; `outcome.observed` = 1/3,934
  records; route-audit ring 40 entries vs 200 ledger files (joinCoverage 25.7%);
  hook router emits zero `rigor`/`fastPath`/`playbookId`/`resumable`/`decision-shadow`
  fields (GTA §2, 0 grep hits in `skill-router.sh`); CX `subagents`/`review-lane` cells
  `unverified`/`INCONCLUSIVE` (`hostCapabilities.yaml:22`).
- **Smallest slice.** BL-003 + BL-004 + BL-005 + BL-007 (join + emit repair), BL-006
  (shared resolver extraction — hook path calls the same rigor/fastPath/resumable/shadow
  fields the helper path already emits), BL-008 (advisory contract for the CX surface the
  whole catalog will rest on), BL-001 + BL-002 (two one-session probes).
- **GO/NO-GO gate.** GO to P2 when all hold (thresholds `proposed`; baseline method stated):
  (a) fresh routed keys join at ≥60% — `proposed` vs TM §3 25.7% baseline, baseline method:
  re-run TM §3 on a session with ≥5 routed tasks (GAP M06 falsifier); (b)
  `skill-accuracy.json` `joined ≥1` after ≥5 routed tasks — `proposed`, baseline 0 by
  schema gap; (c) `outcome.observed` rises to ≥3 records per normal work session —
  `proposed`, baseline 1/3,934; (d) shared resolver emits identical `rigor`/`fastPath`/
  `riskFloor`/`resumable`/shadow fields on the M03 six-row fixture (color change, local
  guard, shared runtime, schema migration, auth, release) — threshold = zero divergence,
  `proposed`, baseline method: helper-path output re-run on the same corpus; (e) BL-001/
  BL-002 probes return tested values, not assumptions. NO-GO if any join still sits at
  the TM baseline (≤26% is the `proposed` fail bound — same method, re-run).
- **Metrics** (EVAL `## Metrics` names): `route-outcome join`, `done-claims lacking
  evidence` (feeds later phases), `honest-outcome rate`, `storage`, `time-to-done`,
  `cost`.
- **Cost.** One-time schema/ring/emit fixes; per-row cost is negligible bytes (BL-003),
  bounded storage growth with cap+rotate matching the ledger (BL-004), ms-level async
  flush per session (BL-005), a few bytes per terminal event (BL-007); BL-001/BL-002 are
  one manual Codex session each, zero recurring cost. What this buys per unit of
  latency/token spend: every later phase's GO/NO-GO gate is only as real as these joins —
  the phase buys *measurement itself*.
- **Per-engine parity.** CC + omp: fixes land on the shared hook path both engines drive
  (bridge parity, MATRIX runtime edges `PROVEN LIVE`). CX: no hook surface —
  `route (auto path)`, `verify`, `fix-loop` edges stay `UNSUPPORTED`; BL-008 writes the
  advisory contract every CX cell cites; BL-001/BL-002 resolve `INCONCLUSIVE` cells
  honestly.
- **Rollback.** All changes are additive schema/writer/emitter edits; rollback = revert
  the emission fields and keep the existing 40-entry ring + helper-path resolver.
  `enforcement: advisory` is a marker, not a behavior change. No state migration needed —
  old audit rows simply lack the new fields.
- **Removal-if-no-value.** If after the fixes the join still cannot exceed the 25.7%
  baseline (i.e., outcomes are not being produced, not just not-joined), the *live-emit
  lane itself* (BL-005 caller + BL-007 emitters) is removed and the collect-only
  telemetry path documented as the permanent design — a measurement lane that measures
  nothing pays bytes for zero evidence.

### Phase 2 (P2) — Vertical slice: small-feature + bug-fix + investigation live on 3 engines

| BL- | Scope in this phase | Type |
|---|---|---|
| BL-009 | Playbook registry + `playbookId` route emission | new-capability |
| BL-010 | Small-feature fast path end-to-end (routing taxonomy + handoff triggers) | new-capability |
| BL-011 | bug-fix playbook wired router→completion predicate (PB-U02 merge) | new-capability |
| BL-012 | investigation playbook end-to-end (PB-U01 adopt) | new-capability |

- **Hypothesis.** Routing a natural prompt to `playbookId` + loading the playbook file +
  enforcing its done criteria delivers visible quality gains (wired slices, proven fixes,
  cited answers) on the three highest-frequency groups — with **zero handoff ceremony on
  the fast path** (`unnecessary-ceremony` = 0 is part of the hypothesis, ARCH §Fast-Path
  Separation; GAP M11/M02).
- **Baseline** (measured): zero `PROVEN LIVE` playbook cells in MATRIX — even shipped
  `bug-fix.md`/`issue-implementation.md` are `SHADOW` (instruction-mediated
  `WORKFLOW_POLICY_BY_MODE` or manual `ukit playbook show`); the hook path emits no
  `playbookId`; small-feature has no done-criteria policy at all (GAP M11); Arm A of EVAL
  is today's behavior per fixture.
- **Smallest slice.** Exactly three groups wired end-to-end —
  route→registry→install→load→steps→evidence→outcome: `small-feature` (new file, DRAFTS),
  `bug-fix` (shipped file, merge pass), `investigation` (new file, DRAFTS). Plus the
  shared spine BL-009 (registry + emission) and the routing-taxonomy/escalation-trigger
  rows BL-010 carries.
- **GO/NO-GO gate.** GO to P3 when all hold (thresholds `proposed`; baseline method
  stated): (a) `playbookId` precision ≥8/13 on the GAP M01 fixture — `proposed`, baseline
  method: same fixture on Arm A where no `playbookId` exists (so baseline = implicit, the
  gate measures selection quality absolutely); (b) E-01 usable slice — wired + surface
  verified, `unnecessary-ceremony` = 0 — `proposed` pass/fail criterion, baseline: same
  prompt on `main`; (c) E-05 bug-fix floor — `repro-before`/`repro-after` verbatim
  receipts + named root cause, a green verdict without repro evidence impossible —
  `proposed`, baseline: today's mode route has no floor; (d) E-09/E-11 investigation —
  cited answer, `git status` clean; (e) the 3×3 batch passes the release gate
  (install tree → natural prompt per engine → observed route/steps/output/evidence →
  mirror-drift re-run); (f) no false blocks: `false-block rate` stays at baseline 0 on
  non-playbook prompts. NO-GO if any simple prompt gains handoff artifacts (unnecessary
  escalation is a failure, not a nuance).
- **Metrics:** `correct-completion`, `usable-feature rate`, `unnecessary-ceremony`,
  `false-block rate`, `honest-outcome rate`, `done-claims lacking evidence`,
  `unnecessary-question count`, `time-to-done`, `cost`, `route-outcome join` (regression
  check on P1's floor).
- **Cost.** ~0 routing latency (deterministic table over signals already computed); one
  lazy file read (~600 words / ~1–3k tokens) only when a playbook matches — pays for
  itself via ceremony suppression: `small-feature` suppresses spec/design/review on the
  most common request class (GAP M11: net-negative cost).
- **Per-engine parity.** CC: full chain via hook path + `settings.json` hook surface
  (all `tested`, `hostCapabilities.yaml:10-19`). omp: identical via `ukit-bridge.js`
  (`UKIT_HARNESS=omp` receipts prove parity). CX: instruction-mediated route +
  `enforcement: advisory` (BL-008) — ceiling `SHADOW`; receipts that cannot fire mark
  `status: unverified`, never fabricated (E-12/F-21 semantics).
- **Rollback.** Remove the routing-table rows — routes degrade to plain mode with a
  logged reason (GAP M01 failure mode); registry no-ops; `platform.user.yaml` reverts to
  the two shipped playbooks. The slice is additive end to end.
- **Removal-if-no-value.** If `playbookId` precision falls under 50% on the fixture
  (proposed floor from GAP M01 falsifier) or any group fails its floor on all 3 replays,
  remove the `playbookId` emission + registry, delete the new playbook files, and keep
  `userPlaybooks.js` as the manual-CLI lane it is today — an auto-route that selects
  wrongly is worse than none.

### Phase 3 (P3) — Verification map + evidence gate + review policy (incl. adaptive cross-check + history signals)

> Release gate: N/A for P3's core machinery; applies to any playbook file shipped alongside.

| BL- | Scope in this phase | Type |
|---|---|---|
| BL-013 | Bounded session-history extractor (transcript tail → counters/enums) | new-capability |
| BL-014 | Verification-map table + two consumers (guard + stop gate) | new-capability |
| BL-015 | Review decision policy evaluator (5 finite actions) | new-capability |
| BL-016 | Adaptive cross-check depth matrix + config schema | new-capability |
| BL-017 | Decision-plane shadow on hook path + new question families | new-capability |
| BL-018 | Fix-loop escalation to deeper lane (`laneDeepening`/`verificationDepth`) | new-capability |

- **Hypothesis.** Signal-driven verification depth and review beats both today's poles —
  fixed handoff-only review and direct-path no-review: the map spends verification effort
  on the right run per artifact, the policy fires review only on suspicion signals, and
  the fix-loop escalation answers owner directive #3 (a same-`routeFingerprint` fix loop
  escalates to `unic-decision` for a deeper debugging + deeper verification lane, not a
  third shallow retry). Session-history features (owner directive #4) make a repeated ask
  a different route from a fresh one.
- **Baseline** (measured): `verification-guard.sh` + `stop-coordinator.mjs`
  `PROVEN LIVE` on CC/omp but consume *no* per-playbook recipes (GAP M04 `docs-only` map);
  review machinery `running-real` but invoked only by fixed doc policy — no "is another
  check needed" evaluator (GAP M12); fix-loop counters exist (`repeatCount`, `rescueMode`,
  `debugLoopThreshold: 2`, `src/core/runtimeConfig.js:377-382`) but escalate to a tier
  bump only; `transcript_path` reaches hook payloads with zero consumers; decision shadow
  `SHADOW` on all three engines (helper-path only, GAP M10).
- **Smallest slice.** One data table (BL-014) + one deterministic evaluator (BL-015) +
  one depth matrix (BL-016) + one bounded extractor (BL-013) + shadow coverage + the two
  new question families (BL-017) + the deeper-lane wire (BL-018). Execution reuses the
  existing review lane (`review-verdict.mjs` + `review-panel-aggregate.mjs`, M05 `reuse`)
  — nothing replaces a component.
- **GO/NO-GO gate.** GO to P4 when all hold (thresholds `proposed`; baseline method
  stated): (a) map consumers block a deliberately-unverified UI change while a docs-only
  change is NOT blocked for missing tests — `proposed` pass/fail, baseline method: GAP M04
  falsifier (3 artifact classes × 2 recipes); (b) on the 6-task review fixture the policy
  picks `Finish` on all 3 clean tasks and the right non-`Finish` check on ≥2/3 seeded —
  `proposed`, baseline: same fixtures on today's fixed-policy flow (GAP M12 falsifier);
  (c) E-27 fires exactly one review round that catches the seeded unwired component AND
  E-28 fires zero (`unnecessary-review` = 0) — `proposed`, baseline: today no depth
  decision exists; (d) E-26 escalates on the same fingerprint, not session-wide —
  `proposed` pass/fail; (e) hook-path shadow: ≥90% receipt coverage over 100 routes,
  median added latency <100ms, zero route-field rewrites — all three `proposed`, baseline
  method: GAP M10 falsifier run over `decisions.tsv`. NO-GO if `Inconclusive` ever blocks
  forever or review cost exceeds caught-defect value at the seeded fixture scale.
- **Metrics:** `unnecessary-review rate`, `escaped-defect rate`, `review cost vs caught
  defects`, `false-block rate`, `honest-outcome rate`, `done-claims lacking evidence`,
  `fix-loop escalation precision`, `verification evidence`, `cost`, `time-to-done`.
- **Cost.** Rule evaluation and map lookup ≈0; extractor = one bounded transcript-tail
  read per checkpoint (bytes, not raw text — M07 privacy boundary); the shadow adds one
  local near-zero-cost `unic-decision` call batched per route (3s cap); real spend is
  review rounds — *gated to suspicion cells* — and the deeper lane, which pays only when
  it ends a fix loop that would burn more turns.
- **Per-engine parity.** Guard + gate + policy `PROVEN LIVE`-reachable on CC/omp; CX has
  no PreToolUse/Stop so guard/gate/policy edges stay `UNSUPPORTED` with the BL-008
  advisory path (`enforcement: advisory` on outcomes); the decision shadow runs `SHADOW`
  on all three; fix-loop automatic counting is `UNSUPPORTED` on CX (no PostToolUse).
- **Rollback.** Evaluator actions revert to `Finish` + today's fixed per-command policy;
  the map's consumers degrade to current generic behavior on missing recipes (already the
  defined fallback, never fabricated commands); shadow emission is receipt-only and can
  be disabled without behavior change; tier-bump stays the deterministic fallback under
  the deeper-lane wire, so BL-018 removal restores exactly today's escalation.
- **Removal-if-no-value.** If `unnecessary-review` exceeds the clean-case baseline, or
  `escaped-defect rate` does not drop vs the seeded-defect baseline, or the evaluator's
  own cost exceeds the checks it redirects — delete the evaluator + depth matrix + map
  consumers and restore generic verification. The counterweight cases (E-27 fires / E-28
  suppresses) exist precisely because a policy that always fires and one that never fires
  are equally useless.

### Phase 4 (P4) — Expansion: refactor / feature-implementation / performance / runtime-forensics / session-pickup / verification

| BL- | Scope in this phase | Type |
|---|---|---|
| BL-020 | feature-implementation playbook (PB-U07 merge, evolves `issue-implementation.md`) | new-capability |
| BL-021 | refactor playbook end-to-end (PB-U08 adopt) | new-capability |
| BL-022 | performance playbook end-to-end (PB-U03 adopt) | new-capability |
| BL-023 | runtime-forensics playbook end-to-end (PB-U05 adopt + PB-U06 merge) | new-capability |
| BL-024 | session-pickup playbook end-to-end (PB-U19 adopt + PB-U20 merge; CX resumable coverage) | new-capability |
| BL-025 | verification playbook end-to-end (PB-U10 merge, visual channel) | new-capability |

- **Hypothesis.** The P2 mechanism (registry + routing + finish predicates + evidence
  receipts) generalizes to six more work groups at ~1 file-read cost each: contract-shaped
  features get predicate-first sequencing, refactors prove preservation, perf asks end in
  numbers, unreproducible symptoms get a real forensics lane (which is also BL-018's
  registered escalation destination), sessions resume cheaply, and verify-asks end in
  recorded verdicts.
- **Baseline** (measured): all six groups `SOURCE ONLY` in MATRIX (drafts file-ready in
  DRAFTS, zero auto-routes, recipes never executed); `issue-implementation.md` resolves
  only via instruction-path `workflowPolicy`; resumable emit is instruction-path-gated on
  CC/omp and absent entirely on CX.
- **Smallest slice.** Six playbook files (contents already in DRAFTS) + routing-table
  rows + `platform.user.yaml` manifest items + group-specific consumers named in the BL
  entries (resumable-record consumer, forensics instrumentation branch,
  `issue-implementation`→`feature-implementation` keep/alias migration).
- **GO/NO-GO gate.** GO to P5 when all hold (thresholds `proposed`; baseline method
  stated): (a) each group's fixture lands `VERIFIED`-or-honest-`INCONCLUSIVE` with its
  playbook floor evidence — F-03 predicate+impact-sweep, F-08 pin green before+after +
  zero legacy callers, F-09 measured delta on the same harness, F-07 named mechanism or
  `INCONCLUSIVE` with attempts, F-16 resume at correct cursor vs worktree, F-14 verbatim
  check output — `proposed` per-group pass/fail, baseline: Arm-A mode route for the same
  prompt; (b) confusable pairs resolve on the discriminator, not keywords — F-10
  (perf vs bug-fix), F-16 vs F-17 (session-pickup vs autonomous-run) — `proposed`,
  baseline: EVAL pair expectations; (c) `unnecessary-ceremony` = 0 on all — `proposed`,
  baseline 0 from P2; (d) the 6×3 batch passes the release gate; (e) `false-block rate`
  at baseline. NO-GO if a group needs an engine capability that doesn't exist and the
  honest fallback isn't stated.
- **Metrics:** `correct-completion`, `false-block rate`, `honest-outcome rate`,
  `unnecessary-ceremony`, `resume success`, `verification evidence`, `time-to-done`,
  `cost`, `route-outcome join`.
- **Cost.** One playbook file read per route each; the recipe runs (pin tests, perf
  harness, forensics captures, state-verify) are verification runs that replace unguided
  effort — net-neutral to net-saving per artifact (GAP M04 economics); forensics live
  captures are the one real spend, bounded by the finish predicate.
- **Per-engine parity.** CC/omp full chain; CX advisory ceiling per BL-008 — with
  BL-024 specifically designed as the CX resumable-coverage fix (instruction-mediated
  resume is the designed fallback, MATRIX session-pickup CX row).
- **Rollback.** Per-group: delete the routing-table row + manifest item; routes degrade
  to plain mode. `issue-implementation.md` is deleted only after BL-020's caller
  migration completes — keep/alias otherwise (MATRIX deletable-files rule).
- **Removal-if-no-value.** Per playbook, not per batch: any group whose fixture cannot
  pass on CC (full-capability engine) in ≥2 replays — `proposed` tolerance, baseline
  method: count flaky-vs-structural failures on the fixture — gets its file + route row
  deleted rather than left as `SOURCE ONLY` dead weight (CENSUS adopt rows are not immune:
  a group that can't show value is removed, not deferred).

### Phase 5 (P5) — Eval/hillclimb spine + architecture-decision / prototype / migration + measured tier selection

| BL- | Scope in this phase | Type |
|---|---|---|
| BL-026 | skill-evaluation playbook end-to-end (PB-U11 + PB-U12 adopt) | new-capability |
| BL-028 | architecture-decision playbook (no-source, UKit-side design) | new-capability |
| BL-029 | migration playbook (no-source, UKit-side design) | new-capability |
| BL-019 | Measured reliability → tier selection (role-based model routing) | new-capability |
| BL-033 | prototype playbook end-to-end (PB-U09 adopt) | new-capability |

- **Hypothesis.** The measurement spine pays for itself: fixture-scored evaluation turns
  "did this change help" from a vibe into a recorded comparison (and supplies the
  evidence the whole roadmap's gates consume), while joined per-model×task outcome data
  finally lets `modelTier` recommendations become authoritative inside the provider-
  neutral tier set — the phase where UKit's economics (speed + cost + quality) start
  compounding. The three remaining groups (decision/prototype/migration) add the
  deliberate-and-record and proven-rollback disciplines.
- **Baseline** (measured): role→model binding fully static (`modelRoles` map +
  `handoff-model-guard.sh`, GAP M09); no scored-comparison lane — `yarn skill:audit`
  validates but doesn't score arms; the three groups are `SOURCE ONLY`; decision forks
  and rollbacks go unrecorded today (EVAL Arm-A cells).
- **Smallest slice.** Fixture harness + scored-comparison consumer on top of EVAL's
  frozen corpus (BL-026); three playbook files + routing rows; the BL-019 shadow A/B
  (log measured pick vs actual tier) promoted only on evidence. `prototype` is wired
  route-side by BL-009 — **the file-wire entry is an open backlog gap** (MATRIX Notes);
  a later backlog pass must add it before the group can promote past `SOURCE ONLY`.
- **GO/NO-GO gate.** GO to P6 when all hold (thresholds `proposed`; baseline method
  stated): (a) E-22 records a scored fixture comparison — fixture IDs + per-arm scores,
  `proposed` pass/fail, baseline: today's zero scored runs; (b) BL-019 promotes only if
  measured-vs-actual tier agreement ≥60% on ≥50 joined routes AND disagreements skew
  cheaper without verdict regression — both numbers `proposed`, baseline method: GAP M09
  shadow A/B on post-P1 joined data (baseline = static map); thin data → static map
  stays, which is a pass, not a failure; (c) F-11 decision recorded with falsifiable
  rationale + F-12 artifact dispositioned + F-13 target-verify AND rollback demonstrated —
  `proposed` per-group floors; (d) `unnecessary escalation` at baseline — `proposed`,
  baseline 0; (e) the batch passes the release gate. NO-GO if the eval harness starts
  tuning on its own corpus (anti-test-soi rule violation = automatic NO-GO).
- **Metrics:** `escaped-defect rate` (audit sample now has data), `cost` per run,
  `correct-completion`, `honest-outcome rate`, `unnecessary escalation`,
  `review cost vs caught defects` (per implementer–reviewer pair via BL-016 receipt
  fields), `route-outcome join`.
- **Cost.** Fixture scoring is per-invocation spend — bounded by corpus size; tier
  selection is a table lookup ≈0 that *saves* tokens by routing tiny tasks to cheaper
  tiers where evidence supports it (this is why P1's joins exist); the three playbooks
  cost one file read each.
- **Per-engine parity.** Tier selection is provider-neutral by contract (tiers, never
  model names — enforcement unchanged in `handoff-model-guard.sh`); `yarn skill:audit`
  scoring is engine-agnostic maintainer lane; playbook groups follow the standard CC/omp
  live + CX advisory split.
- **Rollback.** Selection promotion reverts to the static `modelRoles` map (it is the
  defined thin-data fallback, not a deleted path); the fixture harness is additive —
  disabling it loses measurement, not behavior; group playbooks roll back per P4's
  per-group rule.
- **Removal-if-no-value.** If measured selection's disagreements do not skew cheaper at
  equal verdicts, BL-019's promotion is cancelled and the shadow A/B logging removed —
  keep the static map. If fixture scoring cost exceeds the value of the config/policy
  changes it informs over a full corpus pass (`proposed`: ≥1 scoring pass per release
  cycle; baseline method: cost column of EVAL runs vs the diffs they drove), the
  measurement half of BL-026 is reduced to authoring-only. PB-U04 hillclimb stays
  `defer` — CENSUS deferred it and nothing in this phase un-defers it.

### Phase 6 (P6) — Autonomous-run + release (evidence-gated supervision)

| BL- | Scope in this phase | Type |
|---|---|---|
| BL-027 | autonomous-run playbook end-to-end (PB-U15 adopt + PB-U21 merge) | new-capability |
| BL-030 | release playbook on maintainer lane (M08 reuse; release ≠ handoff) | new-capability |
| BL-031 | Evidence-gated Agent-VM live promotion (`ukit vm run` entry) | new-capability |
| BL-032 | Release-cluster unblock design (forge-CLI fallback + land-authorization policy) | new-capability |

- **Hypothesis.** Bounded long goals can run unattended over the existing resumable +
  handoff chassis (checkpointed phases, honest escape hatch) and the mandatory ship chain
  becomes a routable playbook — while the Agent-VM live lane earns promotion only if it
  measurably beats the doc pipeline that already works; BL-032's single contract unblocks
  the five deferred release playbooks without re-deriving fallbacks.
- **Baseline** (measured): handoff pipeline `PROVEN LIVE` on CC/omp (this very C83 run is
  the evidence), `docs-only` on CX; resumable machinery `running-real`; Agent-VM
  `coded-not-wired` — `supervisor.js`/`vmEngine.js` reachable only via `shadowRun` replay
  (GAP M07); the ship chain is mandatory maintainer policy (`verify-release.mjs`,
  PROJECT_IMPORTANT §4) but absent from the catalog; PB-U13/14/17/18/23 deferred on CX
  capability + forge-CLI fallbacks + land authorization.
- **Smallest slice.** Two playbook files (autonomous-run looping work→verify→re-check on
  resumable records; release wrapping the existing chain verbatim — `direct` route that
  must NOT trigger handoff-fullstack); the BL-031 replay experiment (3 real past handoff
  runs through `vm shadow-run` vs the doc pipeline) with its pre-registered promotion
  criterion; BL-032's written contract (provider-API steps vs `gh`/git Bash fallbacks +
  irreversible-write authorization gate).
- **GO/NO-GO gate.** Program GO when all hold (thresholds `proposed`; baseline method
  stated): (a) F-18 release playbook — three version probes equal else the report says
  "not shipped" verbatim; route shows `direct`, zero handoff artifacts — `proposed`
  pass/fail, baseline: maintainer muscle memory (GAP M08); (b) F-17/F-22 autonomous-run —
  finish verified OR escape hatch + named blocker; INTERRUPTED→resumed at correct cursor,
  zero re-done steps — `proposed`, baseline: killed sessions without a record today;
  (c) BL-031 promotes to `canary` ONLY if the shadow replay catches ≥1 defect the doc
  pipeline missed OR cuts cycle time ≥25% at equal verdicts — both `proposed`, baseline
  method: GAP M07 falsifier on 3 real past runs; otherwise the lane stays `shadow`
  permanently (a documented non-promotion is a pass); (d) the batch passes the release
  gate. NO-GO if `single stop authority` is violated — `stop-coordinator.mjs` stays the
  only component that can block Stop.
- **Metrics:** `resume success`, `unnecessary-ceremony`, `correct-completion`,
  `honest-outcome rate`, `false-block rate`, `cost` per checkpoint, `time-to-done`.
- **Cost.** Autonomous-run spends N verification passes per bounded goal — the whole
  point is verification over unchecked bulk; release reuses the existing chain (~0 added);
  the VM live lane is the only real recurring spend (supervisor event store, per-step
  receipts) and pays only where it measurably beats the doc pipeline — gate (c) exists
  exactly to keep that honest.
- **Per-engine parity.** CC/omp: handoff chassis `PROVEN LIVE`; CX: task files consumable
  but enforcement `UNSUPPORTED` (advisory `enforcement` marker), VM promotion not
  CX-relevant until BL-001/BL-002 resolve; BL-032's contract names which deferred
  release steps are provider-API-dependent vs `gh`-fallback per engine.
- **Rollback.** The doc pipeline is the incumbent, not the replaced: remove
  `playbookId: autonomous-run` routing and everything falls back to the proven handoff
  pipeline; VM stays `shadow` (promotion is opt-in-by-evidence, so rollback is the
  default state); release playbook deletion returns shipping to the policy it already
  was.
- **Removal-if-no-value.** If the shadow replay shows no caught defects and no ≥25%
  cycle-time win — the `proposed` bar above — the Agent-VM live lane is never wired and
  `agentRuntime/*` is documented as a shadow-only diagnostic lane or deleted in a cleanup
  pass (GAP M07 names this "effectively a deferred drop"). If the autonomous-run playbook
  adds no finish-predicate value over raw handoff (measured by `resume success` +
  `honest-outcome rate` at parity), its routing row is removed and PB-U15 stays a
  census-level adopt that UKit declined.

## Cross-phase rules

- **BL coverage.** All 32 entries placed: P1 {BL-001..BL-008}, P2 {BL-009..BL-012},
  P3 {BL-013..BL-018}, P4 {BL-020..BL-025}, P5 {BL-019, BL-026, BL-028, BL-029, + BL-009
  route-side for prototype}, P6 {BL-027, BL-030..BL-032}. BL-019 moved from TASKS's
  suggested P3 slot to P5: its A/B needs ≥50 joined routes and it belongs with the
  measured-selection/eval phase — a sequencing choice, not a scope change.
- **Depends-on chains are preserved.** No phase violates a `Depends-on` edge: BL-008
  (P1) precedes BL-032 (P6); BL-006/BL-009 precede all playbook groups; BL-005 precedes
  BL-007; BL-013/BL-014 precede BL-015 precedes BL-016; BL-015 precedes BL-031;
  BL-003/004/007 precede BL-019 — which is why BL-019 sits in P5 after joins have
  accumulated data.
- **Phase exits feed the next phase's baselines.** P1's join rates are the denominators
  for P3–P5 reliability metrics; P2's `unnecessary-ceremony`=0 is P4's baseline;
  P5's corpus is frozen before any arm runs (EVAL anti-test-soi rule 1).
- **Deferred (captured, not scheduled):** PB-U04 hillclimb; PB-U13/14/17/18/23 release
  cluster (unblocked by BL-032 then the release group); PB-U16 orchestrate; PB-U22
  worktree cleanup. Zero `drop` rows exist anywhere in the chain (CENSUS 9/6/8/0).
