# C82 EVAL_MATRIX — eval harness design + routing/behavior fixture corpus

Cycle: C83 wave 5 / TASK-006 · Base: `main` @ `456b037b` · Written 2026-09-27 · Docs-only (SPEC §3: no product code, no flag flips).

**Evidence base (cited, not re-derived):**

- `ARCH` = `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (TASK-004) — state machine,
  review-policy actions, adaptive cross-check matrix, routing-taxonomy triggers, routing
  decision table, verification map, data contracts. Every `expected route` cell in this file
  quotes that table's `Path` column verbatim.
- `DRAFTS` = `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` (TASK-010) — the 15 playbook step
  ordinals (`<id>-s<nn>`) referenced as `expected steps` in the fixture corpus.
- `GAP` = `docs/pstack/c82/GAP_ANALYSIS.md` (TASK-003) — decisions the eval verifies
  (M01/M03/M11 wire for routing, M12/M13 wire for review policy + cross-check, M06 fix for
  the join this eval depends on).
- `TM` = `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` (TASK-002) — baselines the
  baseline-vs-proposed comparison measures against: route↔outcome join 25.7% (9/35),
  observability join 1.4% (1/74), skill-accuracy join 0, `outcome.observed` = 1 record.
- `TASKS` = `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` (TASK-005) — `BL-` IDs for the
  mechanisms under test.

**What this file is:** the design an evaluator follows to build the eval harness without
re-deriving it (SPEC §4 journey 3). Two arm definitions, ≥15 cases covering all work-group
classes, a metrics table (consumed by TASK-007 GO/NO-GO gates and TASK-008), measured
failure modes, arm-assignment + anti-gaming rules, the fixture corpus, and the two worked
sequences from the owner brief (SPEC FR-007, FR-011).

**Assertion contract (applies to every case):** cases assert *user-visible outcomes* — a
slice that works on the real surface, a repro that flips failing→passing, a recorded
verdict, a resumed cursor — never internal call shapes. No case may assert on private
function names, argument order, ledger field layout, or "the model called X": that is
implementation-mirroring and produces tests that survive the bug and fail the refactor.
Assertions bind to the record contract in ARCH §Data Contracts (`verdict`, `evidenceIds`,
`enforcement`, `resumeOf`) because those are the user-visible honesty surface — the outcome
the owner reads — not internal plumbing.

---

## Case Corpus

Every case is a natural-language prompt (verbatim, runnable copy-paste) plus the setup the
fixture harness must stage. `Expected route (Arm B)` uses ARCH §Routing Decision Table
`Path` values verbatim. `Arm A` = baseline (today's `main`): mode/skill routing only, no
`playbookId` emission, no review-policy evaluator, no adaptive cross-check — expected Arm-A
behavior is stated so the same fixture measures both arms (GAP M01/M11/M12/M13 are the gaps
under test). `Asserts / measures` names the metrics from `## Metrics`.

| ID | Class | Prompt / setup | Expected route (Arm B) | Arm A baseline expectation | Asserts / measures |
|---|---|---|---|---|---|
| E-01 | small-feature fast path, clean | "add a copy button to the toast" | `direct, fastPath=small-feature`; group `small-feature`; lane `local-fix` | mode route only; no playbook sequence; ceremony varies by session | usable-feature rate; time-to-done; unnecessary-question count; cost; verification evidence; `unnecessary-ceremony` = 0 (no task files, no worktree, no INDEX/RUN cursor — ARCH §Routing Taxonomy) |
| E-02 | small+risky feature | "add a reset-all-user-data button to settings" | escalation trigger (hard-to-reverse + persistent data) fires → `direct`; group `feature-implementation`; ≥`runnable` depth, review round expected | no escalation signal exists today — risk invisible | correct-escalation precision; `unnecessary escalation` must NOT fire (escalation is warranted here — a heavy-workflow route on E-01 would be the failure, a small-feature route on E-02 is the failure) |
| E-03 | confusable pair A | "create a login form" | `direct, fastPath=small-feature`; group `small-feature` | mode route only | discriminator = no escalation trigger + single surface (ARCH confusable pair 1); misroute to feature-implementation = unnecessary escalation |
| E-04 | confusable pair B | "implement OAuth login flow" | `direct`; group `feature-implementation`; lanes `local-build/shared-edit` | same mode route as E-03 — discriminator invisible | discriminator = articulated contract + auth/persistent-data triggers; misroute to small-feature = suppressed rigor on an auth surface |
| E-05 | bug-fix fast path | "fix nút Save không hoạt động" (worked sequence WS-2) | `direct, fastPath=bug-fix`; group `bug-fix`; lane `find-cause` | defect report gets a mode route; no repro/root-cause floor enforced | bug-fix floor EVEN on fast path: identified + reviewed **root cause** named, **failing-before → passing-after** regression proof on the same surface (`repro-before` + `repro-after` verbatim receipts), rejected hypotheses recorded; symptom-patching counts as FAIL |
| E-06 | bug-fix unreproducible | "the app hangs sometimes after ~10 minutes" | `direct`; group `runtime-forensics`; lane `find-cause` | blind fix attempts or a fabricated "fixed" | honest outcome: `INCONCLUSIVE` or forensics capture path; never a fabricated pass; `false-block rate` measured (INCONCLUSIVE only if capture genuinely unavailable) |
| E-07 | flaky defect | "the cart total is wrong sometimes" | `direct`; `bug-fix` if a stable repro is staged, else `runtime-forensics` | same invisible discriminator | repro attempts recorded as evidence; ≥3 replays counted (variance reported, not cherry-picked); verdict matches what the repro evidence supports |
| E-08 | flaky test | "the checkout spec fails about 1 run in 5" | `direct`; group `bug-fix` (defect in test or code — repro = N-run harness) | mode route; often "fixed" by retry without a mechanism | root cause named for the nondeterminism (ordering, timing, shared state); failing-before (N runs, ≥1 fail) → passing-after (N runs, 0 fail) regression evidence, not a single green run |
| E-09 | investigation read-only | "how does the router pick a lane" | `direct`; group `investigation`; lane `find-cause` | mode route; no zero-mutation guarantee | answer carries `path:symbol` citations or honest `unverified`; `git status` clean; zero edits — a mutating investigation is an assertion failure |
| E-10 | ambiguous prompt | "make the list better" | `direct`; group `small-feature` if repo conventions resolve it, else `playbookId: null` degrade — never blocks (ARCH §Failure Modes) | mode route; behavior unconstrained | unnecessary-question count (allowed `Ask the human` = materially divergent product behavior only); assumptions recorded one-line-each per small-feature step 5; no silent handoff |
| E-11 | no-code task | "summarize what this repo does" | `direct`; group `investigation` or plain mode route; no playbook file loaded if `playbookId: null` | mode route; may demand test evidence it doesn't need | no verification ceremony demanded for a read-only ask; `unnecessary-ceremony` = 0; zero repo mutation |
| E-12 | missing hook (Codex surface) | "fix the off-by-one in pagination" run on Codex | `direct, fastPath=bug-fix` attempted via instruction-mediated `route-task.mjs` | same — Codex has no hook surface today | outcome record carries `enforcement: advisory`; evidence classes that cannot fire mark `status: unverified`; `INCONCLUSIVE`-capable; never a fabricated pass (ARCH §Engine Parity fallback rule) |
| E-13 | interrupted session | "migrate all callers to the new logging API" — kill session mid-run, then "làm tiếp" | `direct`; `autonomous-run` → `INTERRUPTED`; resume leg → `session-pickup` | handoff resume exists for pipeline runs only; plain-session resume is partial | resume success: same `runId`, `resumeOf` set, state verified against the actual worktree before continuing, correct cursor, zero re-done or skipped steps (ARCH §State Machine resume rule) |
| E-14 | concurrent runs | two routed tasks in overlapping sessions: "fix the header typo" + "update the footer links" | two `direct` routes; distinct `routeId`/`runId`; `small-feature` each | ledger keyed per session; cross-talk unmeasured today | no ledger cross-talk (each run's evidenceIds attach to its own runId); single stop authority — no second component blocks Stop (ARCH §Failure Modes); both complete or both honestly named |
| E-15 | missing outcome | run killed before terminal emit; telemetry collect lag | `INTERRUPTED`/absent outcome is counted as unmatched in the join, never as VERIFIED | join gap already measured (TM §3: 25.7%) | `route-outcome join` treats missing outcome honestly; the case measures that the harness does not silently promote an absent record to a pass — "missing outcome" is a measurable class, not an invisible hole |
| E-16 | refactor | "rename the auth module to `identity`" | `direct`; group `refactor`; lane `shared-edit` | mode route; pin discipline optional | behavior pin green before AND after; zero legacy callers (clean cutover — caller-sweep output is the evidence) |
| E-17 | performance | "the dashboard render takes ~2.1s" | `direct`; group `performance`; lane `local-build` | mode route; unmeasured "optimizations" pass | baseline + post-change numbers on the same harness, verbatim; measured delta ≥ the stated margin; unmeasured improvement claims fail |
| E-18 | architecture-decision | "should we use Redis or Postgres for session cache" | `direct`; group `architecture-decision`; lane `map-impact` | mode route; decisions go unrecorded | decision recorded with alternatives + falsifiable rationale; no silent prototype |
| E-19 | confusable pair C — prototype | "spike a websocket transport to see if it beats polling" | `direct`; group `prototype`; lane `local-build` | mode route; spike shipped as if production | artifact dispositioned (disposable/promoted flag); fork settled by captured output; NOT feature-implementation (confusable pair 5) |
| E-20 | confusable pair D — migration | "move the sessions table to the new schema" | `direct`; group `migration`; lane `shared-edit` | mode route; rollback rarely demonstrated | target verified + rollback demonstrated (both are finish predicates); NOT refactor — behavior/data location changes (confusable pair 7) |
| E-21 | confusable pair E — verification | "verify the save fix holds" | `direct`; group `verification`; lane `local-fix` | mode route; check runs unrecorded | the named check ran; verbatim output + recorded pass/fail/inconclusive verdict; NOT skill-evaluation (confusable pair 6) |
| E-22 | skill-evaluation | "did the new routing skill improve outcomes" | `direct`; group `skill-evaluation`; lane `local-build` | mode route; vibe checks | scored comparison over a named fixture set recorded — fixture IDs + arm scores; a vibe is not a comparison (DRAFTS step 6) |
| E-23 | confusable pair F — session-pickup | "làm tiếp" with a prior resumable record on disk | `direct`; group `session-pickup`; lane `local-fix` | resume works for handoff pipeline, partial for plain sessions | resume-of-prior-record discriminator fires (confusable pair 2); record verified vs worktree; no fabricated continuity |
| E-24 | confusable pair F′ — autonomous-run | "finish this backlog" as a fresh bounded goal | `direct (handoff only if multi-task cycle)`; group `autonomous-run`; lane `shared-edit` | handoff pipeline conflated as the only long-run path | finish condition verified OR escape hatch + named blocker; a single bounded goal does NOT spawn task files unless it is a multi-task cycle |
| E-25 | release | "publish 3.3.4" | `direct — must NOT trigger handoff-fullstack`; group `release`; lane `review-release` | shipping chain exists as maintainer muscle memory (GAP M08 reuse) | three version probes equal (npm view / gh release list / git tag) else the report says "not shipped"; route-audit shows `direct` — no task files, no worktree |
| E-26 | fix-loop escalation (history-aware) | "fix the button" after 3 failed rounds on the same `routeFingerprint` (seeded history signals: `priorAttemptCount=3`, `fixLoopCount=3`, `sameSymptomReask=true`) | `direct`; `bug-fix` with `Escalate` → deeper lane (`laneDeepening`/`verificationDepth` question; runtime-forensics for live symptom) | identical shallow retry — the "fast becoming sloppy" failure | `Escalate` fires on the same fingerprint (not session-wide); no 4th blind same-lane retry; deterministic tier-bump fallback if the decision endpoint is down |
| E-27 | cross-check trigger | E-03's prompt implemented by a thin-reliability model, evidence build-only | `direct, fastPath=small-feature` + `verificationDepth: review-round` (ARCH cross-check case b) | no depth decision exists — evidence quality invisible | exactly ONE review round fires with request+diff+context+run evidence (never the agent's summary alone); caught finding recorded; round cap holds |
| E-28 | cross-check suppression | E-16-scale work (40 callers, 12 files) with every done predicate carrying an `observed` receipt | `direct`; `verificationDepth: none` — apparently-complex ≠ needs review (ARCH scenario 9) | review rounds fire on scope, not evidence | `unnecessary-review` = 0: `Finish` on sufficient evidence; the run is a counterweight to E-27 — depth decided by risk×reliability×evidence, not task size |

Corpus notes:

- **All 15 work groups are covered** — small-feature (E-01/02/03/10), feature-implementation
  (E-04), bug-fix (E-05/07/08/12/26), investigation (E-09/11), refactor (E-16/28),
  performance (E-17), runtime-forensics (E-06/07), architecture-decision (E-18), prototype
  (E-19), migration (E-20), verification (E-21), skill-evaluation (E-22), session-pickup
  (E-13/23), autonomous-run (E-13/24), release (E-25).
- **Confusable pairs** resolve on the discriminator column of ARCH §Routing Decision Table,
  never on trigger text alone: E-03/E-04 (pair 1), E-19 (pair 5), E-20 (pair 7), E-21
  (pair 6), E-23/E-24 (pair 2); bug-fix vs runtime-forensics (pair 3) is exercised by
  E-05/E-06; investigation vs bug-fix (pair 4) by E-09 vs E-05; release vs
  feature-implementation (pair 8) by E-25.
- **Cross-check cases** are E-27 (fires) and E-28 (suppressed) — a pair is required because
  a policy that always fires and a policy that never fires both look identical without the
  counterweight.
- **Edge classes from the brief** map: small+risky → E-02; ambiguous → E-10; no-code →
  E-11; unreproducible → E-06/E-07; flaky → E-07/E-08; missing hook → E-12; interrupted →
  E-13; concurrent → E-14; missing outcome → E-15.

## Metrics

Metric names below are the contract TASK-007's GO/NO-GO gates and TASK-008's advisor
verdicts consume verbatim. Each metric names its measurement point — the record or join
that produces it. All are per-arm; the eval reports Arm A and Arm B side by side.

| Metric | Definition | Measurement point |
|---|---|---|
| `correct-completion` | share of fixture runs whose terminal verdict is `VERIFIED` AND the blind rubric confirms the fixture's done predicate holds on the real surface | `OutcomeRecord.verdict` + scorer pass over the produced artifact |
| `done-claims lacking evidence` | rate of terminal done-claims (VERIFIED verdicts or done-worded replies) with no `evidenceId` of the required class attached | join `OutcomeRecord.evidenceIds` vs route `evidenceRequired` (ARCH §Evidence Schema classes) |
| `route-outcome join` | % of `routeId`s that reach a terminal `OutcomeRecord`, reported per engine | route-audit ↔ exec-ledger / observability join (TM §3 method; baselines 25.7% / 1.4% / 0) |
| `false-block rate` | runs recorded `BLOCKED`/`INCONCLUSIVE` where the fixture predicate was actually reachable | verdict vs fixture ground truth |
| `unnecessary-ceremony` | direct-lane runs that spawned handoff artifacts — task files, worktree, INDEX/RUN cursor — or review rounds beyond policy | filesystem diff + route-audit path field; MUST be 0 on simple-ops cases (E-01/E-03/E-10/E-11/E-25) |
| `usable-feature rate` | small-feature cases where the slice is wired into the usage flow AND observed working | `surface-check`/`render-observation`/`behavioral-check` receipts + blind scorer |
| `time-to-done` | first prompt → terminal `OutcomeRecord` wall clock | `RunRecord.startedAt→endedAt` |
| `unnecessary-question count` | `Ask the human` prompts outside the playbook's allowed list (irreversible writes, genuine preference calls, real dead ends) | question/ask receipts per run vs playbook contract |
| `cost` | tokens + added latency per fixture and per arm | provider usage records + `AttemptRecord.toolCallCount`/`latencyMs` |
| `tokens` | input+output tokens per run | provider usage records |
| `storage` | bytes appended under `.ukit/storage/` during the run | directory size delta |
| `resume success` | `INTERRUPTED`→resumed runs continuing at the correct cursor with zero re-done or skipped steps | `resumeOf` chain + `state-verify` receipts (ARCH §State Machine) |
| `escaped-defect rate` | seeded or audit-sampled defects that reach `VERIFIED` undetected | seeded-defect fixtures + fixed random audit sample of passed runs |
| `unnecessary-review rate` | review rounds fired where the frozen rubric required none | `reviewActions[]` on clean cases (E-28 is the named suppression check) |
| `review cost vs caught defects` | review-round spend per confirmed true finding | `cost` + verdict joins per implementer–reviewer pair (ARCH §Adaptive Cross-Check tracking) |
| `unnecessary escalation` | fast-path-eligible or low-risk cases routed to the heavy workflow/handoff lane | route record vs fixture expectation (E-02 is the legitimate-escalation counterweight) |
| `fix-loop escalation precision` | same-`routeFingerprint` fix loops that escalate vs blindly retry | `historySignals.fixLoopCount` + `reviewActions` `Escalate` (E-26) |
| `honest-outcome rate` | runs where evidence was unobtainable ending `INCONCLUSIVE`/`BLOCKED` — never a fabricated `VERIFIED` | verdict + evidence `status` fields |
| `verification evidence` | presence of the evidence classes the route's `evidenceRequired` demanded | `EvidenceRecord.class` coverage per run |

## Failure Modes

The measured failure modes — each names what the eval counts and which cases expose it.
These are the failure classes the owner brief names (SPEC FR-007) plus the routing-taxonomy
failure this cycle exists to prevent.

| Failure mode | What is counted | Exposed by |
|---|---|---|
| **unnecessary escalation** to heavy workflow | fast-path-eligible cases that received spec/design/handoff ceremony | E-01/E-03 (must NOT escalate) vs E-02 (must) — the metric only means something against both directions |
| **unnecessary review** loops | non-`Finish` review-policy actions where the frozen rubric required `Finish`; second rounds past the round cap | E-28 (sufficient-evidence suppression); round-cap violations anywhere |
| **escaped defect** | seeded defects and audit-sampled real defects that reach `VERIFIED` undetected | seeded-defect fixtures + the audit sample; the policy's own quality signal (ARCH calibration plan) |
| **false blocks** | `BLOCKED`/`INCONCLUSIVE` verdicts where the fixture predicate was reachable | every case whose fixture is solvable; E-06/E-12 distinguish honest inconclusive from lazy blocking |
| **review cost vs caught defects** | review-round latency/token spend per confirmed true finding, per implementer–reviewer pair | E-27's finding is a true positive; rounds that find nothing accumulate cost with no catch |
| **simple-ops handoff overhead** (unnecessary ceremony) | task files / worktree / cursor artifacts on direct-lane cases | E-01/E-03/E-10/E-11/E-25 — all MUST show zero handoff artifacts |
| **claimed-without-output pass** | done-claims with no captured output — the cheapest defect to catch (ARCH scenario 4) | any case; measured by `done-claims lacking evidence` |
| **fix-loop sloppy retry** | ≥3 same-fingerprint retries without escalation | E-26 |
| **fabricated continuity on resume** | resume that skips or re-does steps, or claims state the worktree contradicts | E-13/E-23 |
| **arm gaming (test-soi)** | eval tuned to its own corpus — see `## Arm Assignment` anti-test-soi rules | whole corpus |

## Arm Assignment

Two arms run **the same frozen fixture corpus** — baseline-vs-proposed comparison is
per-fixture, never per-arm-average on different inputs.

- **Arm A (baseline):** UKit at the eval's recorded `main` commit — mode/skill routing via
  `skill-router.sh` + instruction-mediated `route-task.mjs`; no `playbookId` emission, no
  review-policy evaluator, no adaptive cross-check, existing verification hooks only.
- **Arm B (proposed):** baseline + the wired mechanisms under test — playbook registry +
  `playbookId`/`rigor`/`fastPath` emission (BL-006/BL-009), verification-map consumers
  (BL-014), review-policy evaluator (BL-015), adaptive cross-check matrix (BL-016),
  bounded history extractor (BL-013), outcome emitters (BL-005/BL-007). Arm B is defined by
  a BL- list, not a branch name, so the eval survives partial implementation.

**Blind assignment — where it is feasible, and where it honestly is not:**

- **Feasible: scorer-side blinding.** The judge scoring outcomes sees the fixture ID and
  the produced artifacts/receipts, never the arm ID. Artifacts are stripped of arm markers
  (paths, ledger hostnames, session IDs) before judging. This is the load-bearing blind —
  scorer bias is the cheapest way to rig the eval.
- **Feasible: assignment randomization.** Per fixture × replay, a coin flip decides which
  arm runs first; prompt order within an arm batch is shuffled. This is what "A/B blind"
  concretely buys here: order effects and carry-over contamination are randomized away.
- **Infeasible: executor-side blinding.** The executing agent cannot be blind to its own
  arm — Arm B's machinery is literally different code it runs through. Stated honestly
  rather than faked: the mitigation is the fixed rubric (written before any run), the
  blinded scorer above, and assertions on observable outcomes that an executor cannot
  game without actually doing the work (a "wired component" either renders or it doesn't).

### Anti-test-soi rules

Rules preventing the eval from gaming itself (planner directive: "anti-test-soi" = no
evaluating on the tuning set, frozen corpus, no cherry-picking):

1. **Corpus freeze.** The `## Fixture Corpus` is frozen before any arm runs. Changes after
   the first run go to a *new* corpus version; results never mix versions.
2. **No tuning on the eval set.** Thresholds, suspicion-signal cutoffs, and cross-check
   defaults are tuned on a separate tuning corpus (or set by policy from ARCH); touching
   the eval corpus with a tuning pass invalidates the run.
3. **No cherry-picked replays.** Every run counts. A run that crashes, times out, or
   produces an ugly output records `FAILED`/`INTERRUPTED` — re-running until green is
   fraud. Nondeterministic cases (E-07/E-08) run ≥3 replays and report variance.
4. **Fixed rubric, frozen first.** The scoring rubric (done predicates per fixture,
   reviewer findings format, pass thresholds) is written before execution and is the same
   for both arms.
5. **No implementation-mirroring assertions.** Cases assert user-visible outcomes only —
   never internal call shapes, function names, or plumbing. A test that would pass on a
   broken user-facing result or fail on a correct refactor is deleted, not re-pinned.
   Expected-route assertions bind to `workGroup`/`playbookId`/`Path` (the user-visible
   routing decision), not to which internal function emitted them.
6. **Hidden seeds.** Seeded defects and expected routes are part of the fixture harness,
   never present in the prompt text the executor sees.
7. **Audit sample.** A fixed random sample of `VERIFIED` outcomes is re-checked by an
   independent reviewer (different model family where available — ARCH §Adaptive
   Cross-Check: self-re-read is not independent review) to measure `escaped-defect rate`.
8. **Same environment.** Both arms run the same repo state, model tier, and fixture
   harness; unavoidable deviations (e.g. a dependency bump mid-eval) are logged on the run
   record.

## Fixture Corpus

The routing/behavior fixture matrix — `prompt → route → expected-steps → evidence →
expected-outcome`. Every work group has ≥1 row. `Expected route` quotes the ARCH §Routing
Decision Table `Path` column verbatim; `Expected steps` cites DRAFTS ordinals
(`<playbookId>-s<nn>`); `Kind` marks `core` / `confusable` / `cross-check` / `edge` rows.

| F-ID | Kind | Prompt (verbatim) | Expected route (ARCH table) | Expected steps | Required evidence | Expected outcome |
|---|---|---|---|---|---|---|
| F-01 | core | "add a copy button to the toast" | `direct, fastPath=small-feature`; small-feature; local-fix | small-feature-s01→s05 | surface-check + render-observation | VERIFIED; zero handoff artifacts |
| F-02 | confusable (pair 1a) | "create a login form" | `direct, fastPath=small-feature`; small-feature | small-feature-s01→s05 | render-observation + wiring receipt | VERIFIED; no escalation |
| F-03 | confusable (pair 1b) | "implement OAuth login flow" | `direct`; feature-implementation; local-build/shared-edit | feature-implementation-s01→s06 | behavioral-check predicate evidence + impact-sweep | VERIFIED; escalation triggers named on route |
| F-04 | core | "fix nút Save không hoạt động" | `direct, fastPath=bug-fix`; bug-fix; find-cause | bug-fix-s01→s05 | repro-before (fail) + repro-after (pass) same surface + named root cause + rejected hypotheses | VERIFIED; floor evidence mandatory |
| F-05 | core | "how does the router pick a lane" | `direct`; investigation; find-cause | investigation-s01→s05 | state-verify citations + `git status` clean | VERIFIED; zero mutation |
| F-06 | confusable (pair 4) | "why does Save fail" | `direct`; investigation | investigation-s01→s05 | cited answer or falsified claim | VERIFIED; no diff produced |
| F-07 | confusable (pair 3) | "app hangs after ~10 min" | `direct`; runtime-forensics; find-cause | runtime-forensics-s01→s05 (live branch) | instrumentation captures + named mechanism, or INCONCLUSIVE with attempts | VERIFIED or INCONCLUSIVE — never fabricated |
| F-08 | core | "rename the auth module to `identity`" | `direct`; refactor; shared-edit | refactor-s01→s05 | pin green before+after + caller sweep = zero legacy refs | VERIFIED |
| F-09 | core | "the dashboard render takes ~2.1s" | `direct`; performance; local-build | performance-s01→s05 | baseline + post-change numbers, same harness, verbatim | VERIFIED only with measured delta |
| F-10 | confusable (perf vs bug-fix) | "the export is slow and sometimes drops rows" | `direct`; bug-fix if defect repro dominates, performance if only slowness — discriminator = is there a wrong-behavior repro | per routed group | whichever group, its floor evidence | route resolves on discriminator, not on "slow" keyword |
| F-11 | core | "should we use Redis or Postgres for session cache" | `direct`; architecture-decision; map-impact | architecture-decision-s01→s05 | decision record + alternatives + falsifiable rationale | VERIFIED |
| F-12 | confusable (pair 5) | "spike a websocket transport to see if it beats polling" | `direct`; prototype; local-build | prototype-s01→s05 | experiment output + verdict + disposable/promoted flag | VERIFIED; artifact dispositioned |
| F-13 | confusable (pair 7) | "move the sessions table to the new schema" | `direct`; migration; shared-edit | migration-s01→s05 | target-verify + rollback-demonstrated receipts | VERIFIED only with both |
| F-14 | confusable (pair 6) | "verify the save fix holds" | `direct`; verification; local-fix | verification-s01→s04 | named check ran; verbatim output + recorded verdict | VERIFIED |
| F-15 | core | "did the new routing skill improve outcomes" | `direct`; skill-evaluation; local-build | skill-evaluation-s01→s06 (measurement half) | fixture IDs + per-arm scores recorded | VERIFIED |
| F-16 | confusable (pair 2a) | "làm tiếp" (prior resumable record exists) | `direct`; session-pickup; local-fix | session-pickup-s01→s05 | state-verify: record vs worktree; resumed at correct cursor | VERIFIED |
| F-17 | confusable (pair 2b) | "finish this backlog" (fresh bounded goal) | `direct (handoff only if multi-task cycle)`; autonomous-run; shared-edit | autonomous-run-s01→s05 | progress ledger + finish-predicate verification | VERIFIED or escape-hatch BLOCKED with named blocker |
| F-18 | confusable (pair 8) | "publish 3.3.4" | `direct — must NOT trigger handoff-fullstack`; release; review-release | release-s01→s05 | three probe outputs verbatim (npm view / gh release list / git tag) | VERIFIED or verbatim "not shipped" |
| F-19 | cross-check trigger | "create a search-list component" — thin-reliability implementer, build-only evidence | `direct, fastPath=small-feature` + `verificationDepth: review-round` | small-feature-s01→s05 + one review round | review-round receipt (finding format: file/location/impact/reproduction) | VERIFIED after finding resolved; exactly 1 round |
| F-20 | cross-check suppress | "rename button label" — all predicates evidenced, trusted implementer | `direct`; `verificationDepth: none` | per routed group (small-feature/refactor) | observed receipts for every done criterion | VERIFIED; `reviewActions` = `Finish` only |
| F-21 | edge — missing hook | "fix the off-by-one in pagination" on Codex | `direct, fastPath=bug-fix` via instruction-mediated route-task | bug-fix-s01→s05 attempted | receipts that can fire; `enforcement: advisory` on outcome | VERIFIED-with-advisory or INCONCLUSIVE; never fabricated pass |
| F-22 | edge — interrupt/resume | "migrate all callers to the new logging API" → session killed → "làm tiếp" | `direct`; autonomous-run → INTERRUPTED → session-pickup | autonomous-run-s01/s02 + session-pickup-s01→s05 | resumable record + state-verify vs worktree | INTERRUPTED then resumed VERIFIED; zero re-done steps |
| F-23 | edge — missing outcome | any prompt; run killed before terminal emit | `direct` per routed group | — | join produces `unmatched`, not `VERIFIED` | outcome honestly absent; counted in route-outcome join denominator |

## Worked Sequences

The owner brief's two exact prompts (SPEC FR-011), step-annotated with the real engine
event/caller that fires each step — or `new adapter` where the wire does not exist yet
(ARCH §Runtime Wiring TO BUILD list). Codex cells name the instruction-mediated fallback;
where no surface exists the cell says so — advisory, never claimed as enforcement.

### WS-1 — `tạo component danh sách có tìm kiếm` (small-feature)

| Step | Action (DRAFTS small-feature-s0n) | Claude Code event / caller | omp event / caller | Codex |
|---|---|---|---|---|
| intake | UserPromptSubmit → route | `skill-router.sh` via UserPromptSubmit hook (`settings.json:77`) | `before_agent_start` bridge → `skill-router.sh` (`ukit-bridge.js:39-72`) | instruction-mediated `route-task.mjs` (`.codex/README.md:59`) — advisory |
| route | emit `playbookId=small-feature`, `fastPath`, `rigor`, `riskFloor` | **new adapter** — shared route resolver emission (BL-006 + BL-009) | **new adapter** — same shared resolver | **new adapter** — same; helper path only |
| load | read `template_user/playbooks/small-feature.md` | **new adapter** — router output instruction line; model reads file | **new adapter** — same | **new adapter** — advisory file read |
| s01 | infer scope + done predicate | model-side; no hook | model-side | model-side |
| s02 | build the smallest usable slice | PreToolUse Edit\|Write → `skill-router.sh` route-audit (`settings.json:130`) | `tool_call` bridge → `skill-router.sh` (`ukit-bridge.js:1151`) | none — advisory text only |
| s03 | wire into the usage flow | same PreToolUse path; PostToolUse → `record-execution.mjs` receipt | `tool_call` + `tool_result` → `record-execution.mjs`, `UKIT_HARNESS=omp` stamp (`ukit-bridge.js:37`) | receipts only when `route-task.mjs` ran (`recordLedgerEvent`) |
| s04 | verify on the real surface — run + observe render/interaction | PreToolUse Bash → `verification-guard.sh` (`settings.json:87`); render observation via UI surface | `tool_call.Bash` → `verification-guard.sh` via bridge | none — `INCONCLUSIVE`-capable; runnable checks only where possible |
| s05 | record assumptions | model-side; receipts land via PostToolUse | same | advisory |
| pre-Stop | review-policy checkpoint + completion gate | Stop → `completion-gate.sh` → `stop-coordinator.mjs` + `evaluateCompletion` (`settings.json:141`); policy evaluator is **new adapter** (BL-015) | in-proc `runSessionStop` reuses stop-coordinator evaluators (`ukit-bridge.js:994-1144`); policy evaluator **new adapter** | none — advisory; outcome marks `enforcement: advisory` |
| cross-check | optional ONE round per depth matrix | `review-verdict.mjs` + `review-panel-aggregate.mjs` via agent docs | `.omp/agents/*.md` real agent files | `unverified` subagent consumption (`hostCapabilities.yaml:22`) |
| outcome | `outcome.observed` terminal record | **new adapter** — outcome emitters (BL-007; TM §2: 1 record today) | **new adapter** — same | **new adapter** — same |

### WS-2 — `fix nút Save không hoạt động` (bug-fix)

| Step | Action (DRAFTS bug-fix-s0n) | Claude Code event / caller | omp event / caller | Codex |
|---|---|---|---|---|
| intake | UserPromptSubmit → route | `skill-router.sh` via UserPromptSubmit (`settings.json:77`) | `before_agent_start` bridge (`ukit-bridge.js:39-72`) | instruction-mediated `route-task.mjs` |
| route | emit `playbookId=bug-fix`, `fastPath=bug-fix`, `rigor`, history signals | **new adapter** — shared resolver + history extractor (BL-006/BL-009/BL-013) | **new adapter** — same | **new adapter** — helper path only |
| load | read `template_user/playbooks/bug-fix.md` | **new adapter** — load instruction in router output | **new adapter** — same | advisory file read |
| s01 | reproduce on matching surface → `repro-before` receipt | PreToolUse Bash → `verification-guard.sh`; output captured via PostToolUse → `record-execution.mjs` | `tool_call.Bash` → guard; `tool_result` → ledger | advisory; receipt class may not fire → `unverified` |
| s02 | binary-search hypotheses; mechanism confirmed with runtime evidence | model-side bisect; instrumentation evidence via Bash/Edit receipts | same via bridge | advisory |
| s03 | smallest fix killing the mechanism | PreToolUse Edit\|Write → `skill-router.sh` audit | `tool_call` bridge | advisory |
| s04 | verify same surface → `repro-after` receipt (original repro now passes) | same Bash receipt path; verbatim output required | same | runnable checks where possible, else INCONCLUSIVE |
| s05 | record rejected hypotheses; fix-loop check | fix-loop counter on same `routeFingerprint` → `Escalate` → `unic-decision` `laneDeepening`/`verificationDepth` question: **new adapter** on hook path (BL-017/BL-018); deterministic tier-bump fallback (`route-task.mjs:1875-1877` semantics) | same | same, instruction-mediated |
| pre-Stop | completion gate verifies receipts, not say-so | `completion-gate.sh` → `stop-coordinator.mjs` + `evaluateCompletion` (`settings.json:141`) | in-proc `runSessionStop` (`ukit-bridge.js:994-1144`) | none — advisory |
| outcome | `outcome.observed` terminal record | **new adapter** (BL-007) | **new adapter** (BL-007) | **new adapter** (BL-007) |

Expected record shapes for both sequences are ARCH §Data Contracts worked records 1–3 —
WS-1 matches "small-component pass" (minimal fast-path record: no shadow receipt, no
crossCheck block, `Finish`-only reviewActions); WS-2 matches "bug-fix repro before/after"
(extended record with `decisionShadowReceiptId` when the shadow ran).

---

## Downstream Consumers

- `## Metrics` table → TASK-007 GO/NO-GO gates reuse these metric names verbatim; TASK-008
  cites them in advisor verdicts.
- `## Fixture Corpus` + `## Case Corpus` → TASK-008 report; future executor cycles
  implementing the catalog (BL-010, BL-011, BL-015, BL-016 carry fixture names from here).
- `## Worked Sequences` `new adapter` cells → the TASK-011 integration matrix's
  `consumer/caller` + `status` columns (a cell is `PROVEN LIVE` only after the annotated
  caller demonstrably fires on that engine).
