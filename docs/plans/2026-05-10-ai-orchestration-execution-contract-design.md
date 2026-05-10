# UKit AI Orchestration Redesign — Execution Contract Ladder Design

> Status: design only
> Date: 2026-05-10
> Scope: replace LITE/FULL-centered orchestration with AI-selected execution contracts that reduce premature stopping, misrouting, and weak completion behavior

## 1. Problem Statement

UKit currently has useful routing primitives, but the orchestration center is still too indirect:

- `taskType` (`trivial` / `simple` / `non-trivial`) mainly describes scope.
- `contextMode` (`LITE` / `FULL`) mainly describes context width.
- `nextActionType` describes the immediate helper lane.
- delegation and verification are derived, but completion behavior is still too dependent on the main model improvising correctly.

This creates a product gap:

- a tiny request can still stop after a read-only step
- a localized implementation request can still over-read or stall
- a risky/shared edit and an ordinary local edit can still look too similar at the orchestration layer
- LITE/FULL is not expressive enough to decide when the AI must continue, when it may stop, and what evidence is required before claiming completion

The specific user pain to eliminate is:

> one tiny change should not require 3-4 follow-up prompts because the AI stopped after a partial intermediate step.

---

## 2. Design Goal

Make UKit orchestrate by **an approach-selector sidecar that chooses an execution contract ladder**, not by context label alone.

The orchestration system should answer these questions explicitly for each task:

1. What kind of work is this?
2. How far must the AI continue before it may stop?
3. How many read-only passes are allowed before action is required?
4. What verification standard applies?
5. What evidence is required before saying “done / fixed / applied”?
6. If the orchestrator is slightly wrong, does the task still remain safe and still likely complete?

This should stay internal to UKit. End users should still only remember:

```bash
ukit install
```

---

## 3. Non-Negotiable Product Rules

This design must preserve `docs/UKIT_CODEV_PRINCIPLES.md`:

- quality > speed > token savings
- helper/orchestration complexity stays internal
- end users should not need to understand modes, ladders, or subagents
- do not trade correctness for a cheap model or a short route summary

Additional orchestration-specific rules:

- no completion claim after read-only work for implement/fix/apply requests
- no review routing for explicit implementation requests unless the prompt truly asks for review
- localized work should finish through to an edit when safe
- risky/shared work must tighten verification, not just expand context
- when uncertain, UKit may spend more tokens, but must not lower completion quality

---

## 4. Core Design Choice

### Recommendation

Replace the current “LITE/FULL as orchestration signal” idea with a **sidecar `approach-selector` that chooses one rung from a 7-layer execution contract ladder**.

### Architectural placement

Do **not** introduce a second full orchestrator.

UKit should keep its existing orchestrator, but feed it a better decision artifact first:

```text
User request
  ↓
[Sidecar: approach-selector]
  - classify intent/risk/scope
  - choose skill set
  - choose execution ladder rung
  - choose verification policy
  - choose completion rule
  ↓
[Existing orchestrator]
  - follow chosen contract
  - pull context
  - sequence next actions
  - coordinate worker lanes
  ↓
[coder/debugger/reviewer/docs/...]
```

This is the key refinement:

- the sidecar chooses **how to approach** the task
- the existing orchestrator decides **how to execute** that chosen approach

This avoids “orchestrator vs orchestrator” conflict while still fixing stop-too-early behavior.

### Why the original binary model is wrong for this job

A binary label (`LITE` / `FULL`) is too weak for orchestration because it says little about:

- stop conditions
- completion evidence
- verification threshold
- whether read-only work is acceptable
- whether the AI should directly edit or first investigate

### Why a 5-mode model is still not ideal

A 5-mode design is already better than LITE/FULL, but still has a drawback:

- if the AI chooses the wrong mode, the miss can still be relatively large
- some real tasks sit between “tiny direct edit” and “localized implementation”
- some tasks sit between “shared-risk edit” and “wide impact investigation”

### Revised principle

The orchestration model should behave like a **safe ladder**, not a hard fork.

That means:

- adjacent layers differ only a little
- moving up one or two layers should mostly cost extra reads / extra verification / extra tokens
- moving up one or two layers must **not** reduce safety
- when uncertain, UKit should bias one layer higher rather than one layer lower

This makes misclassification more forgiving:

> if the AI lands one layer off, work still tends to complete safely; the main penalty is cost/latency, not wrongness.

### The 7 layers

1. `tiny-fix`
2. `local-fix`
3. `local-build`
4. `find-cause`
5. `shared-edit`
6. `map-impact`
7. `review-release`

---

## 5. Ladder Design Rule

This ladder must be **monotonic in safety**:

- higher layers may read more
- higher layers may verify more
- higher layers may escalate more
- higher layers may be slower/more expensive

But higher layers must **never** loosen completion quality.

The allowed completion claim should become equal or stricter as the layer rises.

The ladder exists specifically so that:

- misclassifying upward by 1-2 layers is acceptable
- misclassifying upward costs tokens/time, but usually still completes correctly
- quality remains the top priority

The ladder is an **approach taxonomy**, not a worker taxonomy.

It is mainly for choosing:

- execution style
- context width
- verification burden
- completion gate

It is **not** mainly for choosing application architecture (REST vs event-driven, Python vs Go, etc.).

---

## 6. Proposed Execution Ladder

## 6.1 `tiny-fix`

### Use for

- tiny explicit transformations
- “change A to B”
- one-line text/config/label/operator replacement
- obvious low-risk patch with near-zero ambiguity

### Behavior contract

- at most one tiny confirmation read
- patch immediately once target is confirmed
- no helper chatter
- no “done/applied/fixed” wording without concrete write evidence

### Stop conditions

Allowed stop only when one of these is true:

- edit was written
- minimal verification was run or skipped by explicit safe rule
- a real blocker exists (missing file, ambiguous target, conflicting source state)

### Why it matters

This is the layer that directly addresses the user complaint “`0 -> -` but I had to prompt 4 times”.

---

## 6.2 `local-fix`

### Use for

- very small implementation work
- local bugfix with clear target
- 1 file, maybe 2, where one small context pass is useful

### Behavior contract

- allow one bounded context pull
- allow one quick related-file glance if needed
- then move to patch
- verification should be targeted first

### Stop conditions

Allowed stop only when:

- patch is written and localized verification is complete
- or a real blocker exists

### Difference from `tiny-fix`

`tiny-fix` is nearly mechanical. `local-fix` still finishes fast, but tolerates one small context check before writing.

---

## 6.3 `local-build`

### Use for

- ordinary implementation tasks
- 1-3 file change sets
- cases where a little indexed context genuinely improves accuracy

### Behavior contract

- allow one bounded context resolution
- allow one related-file/test pass
- do not keep reading after the bounded context is already enough
- patch once the likely edit set is clear
- run targeted verification

### Stop conditions

Allowed stop only when:

- patch is written and targeted verification is complete
- or a real blocker exists

### Why this layer exists

This layer smooths the ladder. It absorbs tasks that are bigger than `local-fix` but not yet true investigation work.

---

## 6.4 `find-cause`

### Use for

- unclear root-cause bugs
- flaky failures
- deep runtime behavior problems
- situations where immediate patching would be guesswork but scope still looks local/bounded

### Behavior contract

This layer is explicitly phased:

1. intake + symptom confirmation
2. root-cause investigation
3. fix only after sufficient evidence
4. verification

### Stop conditions

Allowed stop only when:

- root cause is identified clearly enough for the next action
- or fix + verification are complete
- or further progress needs external information

### Completion rule

This layer may legitimately pause before editing, but it must not claim the issue is fixed until code and verification exist.

---

## 6.5 `shared-edit`

### Use for

- routing logic
- runtime behavior
- install pipeline
- templates / hooks / manifests
- any shared surface with broad regression risk

### Behavior contract

- expand context more than `local-build`, but still in bounded layers
- keep edits as narrow as possible
- require targeted verification
- widen verification when impact confidence or risk requires it
- preserve source ↔ installed mirror consistency

### Stop conditions

Allowed stop only when:

- patch is written
- targeted verification is complete
- mirror/template implications are addressed
- or a real blocker exists

### Why it matters

This is the correct layer for patches like 1.4.2. It is not “FULL”; it is “shared-risk implementation with stricter completion and verification requirements”.

---

## 6.6 `map-impact`

### Use for

- shared-risk work where blast radius is unclear
- cross-runtime or source↔template↔hook interactions
- cases where impact mapping matters before editing
- bugs that may cross multiple shared surfaces

### Behavior contract

- inspect broader impact before patching
- resolve mirrors, importers, related tests, and runtime surfaces first
- permit investigation-first behavior even when eventual outcome is implementation
- require stronger verification evidence than `shared-edit`

### Stop conditions

Allowed stop only when:

- impact is mapped clearly enough to edit safely
- or patch + verification are complete
- or a real blocker exists

### Why this layer exists

This layer reduces the jump between `shared-edit` and release/review governance. It is the “I’m not sure how wide this goes, so be more careful” band.

---

## 6.7 `review-release`

### Use for

- code review
- audit
- release verification
- packaging / readiness checks
- “check / verify / review” prompts

### Behavior contract

- implementation is not the default outcome
- the output should be findings, verdicts, and evidence
- if a fix is needed, the AI should explicitly hand off into an implementation layer rather than mixing review and code changes carelessly

### Stop conditions

Allowed stop only when:

- findings are clearly reported with evidence
- or readiness/blockers are clearly reported

---

## 7. Proposed Orchestration Pipeline

The full UKit flow should be split into two internal layers:

1. `approach-selector` sidecar
2. existing orchestrator

The point is to improve the orchestrator’s starting contract, not replace the orchestrator itself.

## Phase 1 — Intake

Inputs:

- raw user prompt
- explicit target file if available
- first tool/file evidence
- recent routed state (only if still valid)

Outputs:

- normalized prompt signal bundle
- target confidence
- initial scope/risk guess

## Phase 2 — Sidecar scoring

Do **not** jump directly to one exact layer.

First compute small bounded scores such as:

1. `editCertainty` — how explicit is the requested edit?
2. `investigationNeed` — how likely is root-cause work needed before editing?
3. `blastRadius` — how risky or shared is the target?
4. `verificationBurden` — how much evidence is needed before completion claim?
5. `ambiguity` — how unclear is target/scope/intent?

These should be bounded small integers (for example 0-3 or 0-4), not free-form prose.

## Phase 3 — Sidecar classification

The `approach-selector` sidecar chooses:

- `intentMode` (implement / review / debug / docs / status / etc.)
- `riskLevel` (low / medium / shared / risky)
- `scopeShape` (single-file / localized / multi-file / cross-runtime)
- `executionMode` (one of the 7 ladder layers)

## Phase 4 — Sidecar contract binding

The sidecar binds a machine-readable execution contract, including:

- allowed read passes
- continue-until conditions
- verification policy
- delegation policy
- completion evidence policy

## Phase 5 — Existing orchestrator executes

The existing orchestrator consumes the sidecar output and executes under that contract.

At this stage it may still:

- pull indexed context
- activate skills
- route to workers/subagents
- decide exact command ordering

But it should not ignore the chosen contract unless a stronger safety rule overrides it.

## Phase 6 — Completion Gate

Before claiming completion, UKit checks whether the contract’s required evidence exists.

If evidence is insufficient, the AI should continue or report a real blocker — not say “done”.

---

## 8. Classification Rules

The new orchestrator needs deterministic rules before model advice is used.

Important design rule:

- do **not** treat band selection as a brittle winner-take-all category
- compute scores first
- then choose the nearest safe band
- on uncertainty, bias upward one band

This makes the system error-tolerant by design.

## 8.1 Deterministic first-pass mapping

### Map to `tiny-fix` when all are true

- explicit implementation wording (`change`, `replace`, `set`, `rename`, `convert`, `swap`, `update`) is present
- explicit target file exists or target is obvious
- low shared-risk confidence
- scope looks single-file and localized
- no review/debug/risky signals dominate

### Map to `local-fix` when all are true

- implementation wording dominates
- bounded file scope
- some tiny indexed context is useful
- not shared-risk

### Map to `local-build` when all are true

- implementation wording dominates
- bounded file scope
- one minimal context bundle improves quality
- not shared-risk

### Map to `find-cause` when any are true

- prompt contains bug/debug/triage/flaky/root-cause language
- target is missing and symptoms dominate over explicit change wording
- existing verification signals indicate failure diagnosis is needed

### Map to `shared-edit` when any are true

- target is classified by `isSharedImpactFile(...)`
- templates / hooks / runtime / install / route logic are touched
- mirror consistency risk exists

### Map to `map-impact` when any are true

- shared-risk is true and impact breadth is still unclear
- more than one shared runtime/template/hook surface is likely involved
- the system should understand impact before editing

### Map to `review-release` when all are true

- review/audit/verify/release wording dominates
- no explicit implementation request is stronger

## 8.2 Model-advised tie-breaker

Only if deterministic signals are ambiguous, allow the orchestrator model to choose between candidate layers.

Important:

- the model may choose among bounded options
- it should not invent new layers
- it should not override strong deterministic risk signals
- if two layers are close, choose the safer higher layer unless latency cost would clearly be wasteful and quality-neutral

---

## 9. Data Model Changes

## 9.1 Keep existing fields

Keep these existing concepts because they still provide value:

- `taskType`
- `intentMode`
- `nextActionType`
- `verificationRecommendation`
- `delegateHint`
- `contextRecommendation`

These remain useful inputs and observability fields.

## 9.2 Demote `contextMode`

`contextMode` (`LITE` / `FULL`) should no longer be a primary orchestration concept.

Recommended treatment:

- keep temporarily as compatibility metadata if needed
- stop using it as a decision driver for behavior
- eventually deprecate it from route summaries and settings help once downstream consumers are migrated

## 9.3 Add `approachSelector`

Add a structured object for the sidecar output:

```json
{
  "approachSelector": {
    "skills": ["debugging-toolkit", "testing-quality"],
    "executionMode": "find-cause",
    "riskLevel": "shared",
    "contextPolicy": "bounded-with-related-tests",
    "verificationPolicy": "targeted-then-widen-on-risk",
    "completionRule": "no-fix-claim-without-write-and-verification"
  }
}
```

This object is the bridge between the sidecar and the orchestrator.

## 9.4 Add `executionScores`

Add a structured field like:

```json
{
  "executionScores": {
    "editCertainty": 3,
    "investigationNeed": 0,
    "blastRadius": 0,
    "verificationBurden": 1,
    "ambiguity": 0
  }
}
```

This gives an explanation path for why a nearby layer was chosen.

## 9.5 Add `executionMode`

Add a new structured field:

```json
{
  "executionMode": "tiny-fix"
}
```

Allowed values:

- `tiny-fix`
- `local-fix`
- `local-build`
- `find-cause`
- `shared-edit`
- `map-impact`
- `review-release`

## 9.6 Add `executionContract`

Add a machine-readable structure like:

```json
{
  "executionContract": {
    "continueUntil": [
      "edit-written",
      "verification-complete",
      "real-blocker"
    ],
    "maxReadPasses": 1,
    "maxContextPulls": 0,
    "completionRule": "never-claim-done-without-write",
    "verificationPolicy": "minimal-or-targeted",
    "delegationPolicy": "disallow",
    "completionEvidence": [
      "write-evidence"
    ]
  }
}
```

For shared-risk work:

```json
{
  "executionContract": {
    "continueUntil": [
      "edit-written",
      "targeted-verification-complete",
      "real-blocker"
    ],
    "maxReadPasses": 2,
    "maxContextPulls": 2,
    "completionRule": "require-write-and-verification",
    "verificationPolicy": "targeted-then-widen-on-risk",
    "delegationPolicy": "allow-qualified-sidecar",
    "completionEvidence": [
      "write-evidence",
      "verification-evidence"
    ],
    "mirrorConsistencyRequired": true
  }
}
```

## 9.7 Add `completionState`

To avoid ambiguous “done” behavior, add a structured completion status generated by orchestration logic:

```json
{
  "completionState": {
    "claimAllowed": false,
    "missingEvidence": ["write-evidence"],
    "reason": "implement request has not produced an edit yet"
  }
}
```

This does not need to be shown to the end user, but it should be available to hooks/helpers and for tests.

---

## 10. New Runtime Config Design

## 10.1 Replace `stepBudgets` as primary behavior driver

Current `subagents.decisionPolicy.stepBudgets` is too tightly tied to the old LITE/FULL mental model.

Replace its primary role with `executionContracts`.

### Proposed config shape

```json
{
  "orchestration": {
    "enabled": true,
    "orchestratorModel": "<main-safe-mid-or-strong-model>",
    "advisorEnabled": true,
    "contracts": {
      "tiny-fix": {
        "maxReadPasses": 0,
        "maxContextPulls": 0,
        "verificationPolicy": "minimal-or-targeted",
        "completionRule": "never-claim-done-without-write",
        "delegationPolicy": "disallow"
      },
      "local-fix": {
        "maxReadPasses": 1,
        "maxContextPulls": 1,
        "verificationPolicy": "targeted-if-covered",
        "completionRule": "require-write",
        "delegationPolicy": "disallow"
      },
      "local-build": {
        "maxReadPasses": 2,
        "maxContextPulls": 1,
        "verificationPolicy": "targeted-if-covered",
        "completionRule": "require-write",
        "delegationPolicy": "disallow-by-default"
      },
      "find-cause": {
        "maxReadPassesBeforeReassess": 3,
        "verificationPolicy": "root-cause-then-targeted",
        "completionRule": "never-claim-fixed-without-write-and-verification",
        "delegationPolicy": "allow-specialized-debug-lane"
      },
      "shared-edit": {
        "maxReadPasses": 2,
        "maxContextPulls": 2,
        "verificationPolicy": "targeted-then-widen-on-risk",
        "completionRule": "require-write-and-verification",
        "delegationPolicy": "allow-qualified-sidecar"
      },
      "map-impact": {
        "maxReadPasses": 3,
        "maxContextPulls": 3,
        "verificationPolicy": "impact-first-then-targeted-then-widen-on-risk",
        "completionRule": "require-impact-evidence-before-edit-claim",
        "delegationPolicy": "allow-impact-sidecar"
      },
      "review-release": {
        "verificationPolicy": "evidence-first",
        "completionRule": "report-findings-not-implementation",
        "delegationPolicy": "allow-review-sidecar"
      }
    }
  }
}
```

## 10.2 Keep `smallTaskModel` separate

`subagents.smallTaskModel=unic-lite` should remain for:

- docs cleanup
- summarization
- queue maintenance
- compact decisions
- other low-risk reversible sidecar decisions

It should **not** become the main execution orchestrator for user task completion behavior.

### Recommendation

Add a new field for the `approach-selector` sidecar if UKit wants a configurable model there:

```json
"orchestration": {
  "approachSelectorModel": "claude-sonnet-4-6"
}
```

or equivalent provider-specific name.

Rationale:

- approach selection is quality-critical
- a weak sidecar can reintroduce “stop too early” behavior
- cheap sidecar cleanup and quality-critical execution control are different jobs

---

## 11. Completion Gate Design

This is the most important behavior change.

Before the AI can claim completion in implement/fix/apply layers, UKit should internally evaluate:

## 11.1 Write evidence gate

For `tiny-fix`, `local-fix`, `local-build`, and `shared-edit`:

- if no edit/write evidence exists in the current turn/sequence, completion claim is blocked

## 11.2 Verification gate

For `shared-edit`, `map-impact`, and `review-release`:

- if verification evidence required by contract is missing, completion claim is blocked

## 11.3 Investigation gate

For `find-cause` and `map-impact`:

- root cause or impact may be reported without a fix
- fix may not be claimed without write + verification evidence

## 11.4 Real blocker gate

All layers may stop if a real blocker exists, but the reason must be explicit, e.g.:

- ambiguous target
- file absent
- tests unavailable
- required environment missing
- conflicting repo state

“Need your confirmation” should not be the default blocker for straightforward implementation work.

---

## 12. Integration Points in UKit

## 12.1 `src/index/taskRouting.js`

Primary source of change.

### Add

- `buildApproachSelectorResult(...)`
- `deriveExecutionScores(...)`
- `deriveExecutionMode(...)`
- `buildExecutionContract(...)`
- `buildCompletionState(...)`

### Update

- `buildRouteSummary(...)` should include sidecar output (`approachSelector`, `executionMode`) and compact contract fields
- `deriveDelegationRecommendation(...)` should consult execution mode, not just task type / skills
- `deriveNextAction(...)` remains, but should no longer carry the burden of deciding completion expectations

## 12.2 `templates/.claude/ukit/index/route-task.mjs`

Keep installed mirror aligned with source behavior.

### Add

- same sidecar-style execution-score derivation
- same sidecar-style execution-mode derivation
- same execution-contract structure in shared route state
- compact human-facing route summary, but no noisy prose

## 12.3 `templates/.claude/hooks/skill-router.sh`

### Responsibilities

- persist the sidecar decision, execution scores, mode, and contract into routed state
- suppress internal helper noise as today
- optionally emit compact debug-safe hints internally for maintainers
- do not expose noisy contract prose to end users

## 12.4 `templates/.claude/ukit/runtime/reinject-context.mjs`

Update reinject logic so compact handoffs preserve:

- active execution mode
- required completion evidence
- unresolved blocker if any
- verification still owed

This prevents compaction from downgrading a task back into “read a bit and stop”.

## 12.5 `src/core/runtimeConfig.js` and `templates/ukit/storage/config.json`

Add the new `orchestration` config section and deprecate `stepBudgets` as the primary orchestration mechanism.

## 12.6 Template instructions

Update:

- `templates/CLAUDE.md`
- `templates/.codex/README.md`
- `templates/AGENTS.md` if needed

Instruction theme:

- follow the execution contract selected by UKit
- do not claim done before the contract evidence exists
- for implement/fix/apply requests, continue until edit/write or real blocker

---

## 13. Compatibility and Migration Strategy

## Phase A — Additive rollout

Add the new fields while keeping legacy fields:

- keep `taskType`
- keep `nextActionType`
- keep `contextMode` as compatibility metadata only
- add `executionScores`
- add `executionMode`
- add `executionContract`
- add `completionState`

This lets hooks/tests migrate without breaking everything at once.

## Phase B — Shift logic ownership

Change downstream logic so it consults `executionMode` / `executionContract` first.

Examples:

- delegation logic
- completion gating logic
- route summary interpretation
- compaction reinjection hints

## Phase C — Deprecate LITE/FULL behavior coupling

Once downstream consumers are migrated:

- stop using `deriveContextMode(taskType)` as orchestration logic
- keep or remove `contextMode` depending on observability value
- remove `stepBudgets.*.label` dependence from completion reasoning

---

## 14. Test Plan

## 14.1 Unit tests — routing

Primary file:

- `tests/index/taskRouting.test.js`

Add coverage for:

1. explicit tiny implementation prompt → `executionMode=tiny-fix`
2. small explicit local edit → `executionMode=local-fix`
3. bounded feature prompt → `executionMode=local-build`
4. debug/root-cause prompt → `executionMode=find-cause`
5. shared runtime/template edit → `executionMode=shared-edit`
6. ambiguous shared-impact prompt → `executionMode=map-impact`
7. review/audit/release prompt → `executionMode=review-release`

Add adjacency tests:

- a prompt near the boundary between two layers may choose either adjacent layer, but never a far-away unsafe layer
- ambiguity should bias upward by one layer, not downward
- choosing one layer higher should still preserve completion correctness, only with higher token/verification cost

Add completion-state tests:

- implement request without edit evidence → claim blocked
- shared-risk request without verification evidence → claim blocked
- investigate layer can report root cause without fix claim

## 14.2 Hook tests

Primary file:

- `tests/hooks/skillRouterHook.test.js`

Add coverage that:

- execution scores/mode are persisted in route state
- helper leakage remains hidden
- implement-oriented routes do not emit a stop-friendly intermediate recommendation as if the task were complete

## 14.3 Integration tests

Primary file:

- `tests/integration/installPipeline.test.js`

Add coverage that installed helpers:

- ship the new orchestration config
- persist `executionMode` and contract fields
- preserve contract semantics across routed state reuse

## 14.4 Runtime config tests

Primary file:

- `tests/core/runtimeConfig.test.js`

Add coverage that:

- `orchestration.contracts` defaults exist
- invalid contract fields fail validation cleanly
- `subagents.smallTaskModel` remains separate from the execution orchestrator config

## 14.5 Reinject / compaction tests

Primary file:

- `tests/hooks/reinjectContextHook.test.js`

Add coverage that compacted/reinjected state preserves:

- execution mode
- required completion evidence
- unresolved verification debt

---

## 15. Proposed File-Level Change List

## Source

- `src/index/taskRouting.js`
- `src/core/runtimeConfig.js`
- possibly `src/cli/commands/indexTools.js` if route summary display or debug output needs updating

## Installed mirrors / runtime

- `templates/.claude/ukit/index/route-task.mjs`
- `templates/.claude/hooks/skill-router.sh`
- `templates/.claude/ukit/runtime/reinject-context.mjs`
- `templates/ukit/storage/config.json`
- `templates/.codex/settings.json`
- `templates/CLAUDE.md`
- `templates/.codex/README.md`
- `templates/AGENTS.md` if orchestration wording needs shared-adapter alignment

## Tests

- `tests/index/taskRouting.test.js`
- `tests/hooks/skillRouterHook.test.js`
- `tests/hooks/reinjectContextHook.test.js`
- `tests/integration/installPipeline.test.js`
- `tests/core/runtimeConfig.test.js`

---

## 16. Rollout Recommendation

## Patch 1 — `approach-selector` sidecar output introduction

Goal:

- add `approachSelector`, `executionScores`, `executionMode`, `executionContract`, `completionState`
- keep legacy fields intact
- no large UI/output changes yet

Success criteria:

- route state now expresses stop/continue rules explicitly
- no regression in installed helpers
- adjacent-layer tests prove the ladder is error-tolerant

## Patch 2 — Completion gate enforcement

Goal:

- enforce no “done” claim without required evidence for implement/fix layers
- ensure compact/reinject preserves execution contract

Success criteria:

- regression tests prove straightforward implementation requests continue through to edit or a real blocker

## Patch 3 — LITE/FULL de-emphasis

Goal:

- remove orchestration dependence on `contextMode` / step-budget labels
- keep any remaining metadata only if observability still benefits

Success criteria:

- no downstream behavior depends on LITE/FULL as a central routing concept

---

## 17. Risks and Mitigations

## Risk 1 — Over-designing the ladder

If the ladder becomes too complex, UKit will become hard to maintain.

### Mitigation

- fixed 7 layers, not arbitrary free-form modes
- small set of fixed contract keys
- deterministic first-pass routing before model advice

## Risk 2 — Too many layers create confusion inside the implementation

### Mitigation

- layers must differ gradually and predictably
- each layer should mostly add context or verification, not change product philosophy
- maintain a monotonic safety table in tests

## Risk 3 — Orchestrator becomes too expensive

If every prompt triggers a heavy model decision, latency/cost may rise.

### Mitigation

- deterministic rules first
- model tie-breaker only on ambiguity
- cache recent identical routing decisions where safe

## Risk 4 — Weak orchestrator reintroduces premature stopping

If this is delegated to a weak model, it can still classify badly.

### Mitigation

- keep `smallTaskModel` for cheap reversible chores only
- separate `orchestratorModel` config for quality-critical contract selection

## Risk 5 — Legacy consumers still rely on LITE/FULL

Some tests/helpers may still read old fields.

### Mitigation

- additive rollout
- compatibility phase before deprecation

---

## 18. Recommended Final Position

UKit should move from:

> context-width orchestration (`LITE` / `FULL`)

to:

> sidecar-selected execution-contract ladder orchestration (`tiny-fix`, `local-fix`, `local-build`, `find-cause`, `shared-edit`, `map-impact`, `review-release`)

This is the right abstraction because it directly controls:

- stop behavior
- completion behavior
- verification behavior
- delegation behavior
- compaction continuity

And it is safer than the first draft because:

- being wrong by one layer is usually tolerable
- the likely penalty is extra tokens / extra verification
- quality and safety are not weakened by a small upward miss
- the existing orchestrator remains the single execution coordinator, so UKit avoids dual-orchestrator conflict

That is exactly the layer needed to fix the real UX complaint:

> the AI should finish a small obvious task in one pass instead of stopping after partial progress.

---

## 19. Implementation Recommendation

If this design is accepted, the next implementation plan should begin with:

1. source `taskRouting.js` contract fields
2. installed `route-task.mjs` mirror
3. hook persistence + reinject continuity
4. runtime config migration
5. targeted + integration tests

Do not begin with broad config refactors first. Start at the orchestration core and expand outward.
