# AI Orchestration Ladder Implementation Plan

> **For Codex:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace UKit’s LITE/FULL-centered orchestration behavior with an `approach-selector` sidecar that chooses a 7-layer execution-contract ladder before the existing orchestrator executes the task.

**Architecture:** Keep the existing route/context/verification pipeline and keep the existing orchestrator as the single execution coordinator. Add a new `approach-selector` sidecar decision layer inside routing that computes execution scores, selects one ladder layer, binds a machine-readable execution contract, and hands that result to the existing orchestrator. Roll this out additively first: source routing → installed route mirror → hook persistence → reinject continuity → config/docs/tests, while keeping legacy fields for compatibility.

**Tech Stack:** Node.js ESM, yarn, Vitest, source route logic in `src/index/taskRouting.js`, installed mirrors under `templates/.claude/ukit/index/`, Claude hook under `templates/.claude/hooks/skill-router.sh`, runtime config in `src/core/runtimeConfig.js` + `templates/ukit/storage/config.json`.

---

## Core Product Rule

Normal teammates should still only need:

```bash
ukit install
```

All `approach-selector` and ladder logic is internal. Do not turn ladder names or helper flows into required user-facing commands.

---

## Architecture rule to preserve

Do **not** build a second full orchestrator.

Implementation target:

```text
User request
  ↓
[approach-selector sidecar]
  ↓
[existing orchestrator]
  ↓
[worker lanes]
```

The sidecar chooses:

- execution ladder rung
- risk band
- verification policy
- completion rule

The existing orchestrator still owns:

- context pulls
- sequencing
- worker/subagent coordination
- exact next actions

This distinction is non-negotiable during implementation.

---

## Current Files You Must Understand Before Editing

- `src/index/taskRouting.js` — source route classification, next action, route summary
- `templates/.claude/ukit/index/route-task.mjs` — installed route mirror
- `templates/.claude/hooks/skill-router.sh` — persisted routed state + skill output
- `templates/.claude/ukit/runtime/reinject-context.mjs` — compact/reinject continuity
- `src/core/runtimeConfig.js` — runtime defaults + validation
- `templates/ukit/storage/config.json` — installed runtime config template
- `templates/.codex/settings.json` — exposed Codex runtime hints/settings
- `templates/CLAUDE.md` and `templates/.codex/README.md` — adapter instructions

Primary tests:

- `tests/index/taskRouting.test.js`
- `tests/hooks/skillRouterHook.test.js`
- `tests/hooks/reinjectContextHook.test.js`
- `tests/core/runtimeConfig.test.js`
- `tests/integration/installPipeline.test.js`

Reference design:

- `docs/plans/2026-05-10-ai-orchestration-execution-contract-design.md`

---

## Naming to use everywhere

Use these exact ladder names consistently across source, mirrors, config, and tests:

1. `tiny-fix`
2. `local-fix`
3. `local-build`
4. `find-cause`
5. `shared-edit`
6. `map-impact`
7. `review-release`

Do not introduce synonyms during implementation.

---

## Task 1: Add runtime config for the sidecar ladder

**Files:**
- Modify: `src/core/runtimeConfig.js`
- Modify: `templates/ukit/storage/config.json`
- Modify: `templates/.codex/settings.json`
- Test: `tests/core/runtimeConfig.test.js`

### Step 1: Write failing runtime-config tests

In `tests/core/runtimeConfig.test.js`, add assertions that:

- `config.orchestration.enabled === true`
- `config.orchestration.orchestratorModel === 'claude-sonnet-4-6'`
- each ladder rung exists under `config.orchestration.contracts`
- invalid orchestration config fails validation

Use the exact assertions that are already prepared in the current branch if they exist. Do not duplicate nearly identical tests.

### Step 2: Run test to verify failure

Run:

```bash
yarn test tests/core/runtimeConfig.test.js
```

Expected: FAIL before source defaults/validation are added.

### Step 3: Implement defaults and validation

In `src/core/runtimeConfig.js`:

- add top-level `orchestration` defaults
- validate `orchestration.enabled`
- validate `orchestration.orchestratorModel`
- validate `orchestration.advisorEnabled`
- validate `orchestration.contracts`

Keep schema validation shallow in this patch. Do not validate every nested contract property yet.

### Step 4: Mirror to templates

Update:

- `templates/ukit/storage/config.json`
- `templates/.codex/settings.json`

Explain clearly that:

- `orchestration.orchestratorModel` is quality-critical
- `subagents.smallTaskModel` remains sidecar-only for cheap reversible chores
- when uncertain, UKit may choose a higher rung to preserve quality

### Step 5: Re-run focused tests

Run:

```bash
yarn test tests/core/runtimeConfig.test.js
```

Expected: PASS.

---

## Task 2: Add `approach-selector` sidecar output in source routing

**Files:**
- Modify: `src/index/taskRouting.js`
- Test: `tests/index/taskRouting.test.js`

### Step 1: Write failing route-selection tests

Add or preserve tests that assert:

- tiny direct edit → `executionMode=tiny-fix`
- small local edit → `executionMode=local-fix`
- bounded implementation → `executionMode=local-build`
- debug/root-cause → `executionMode=find-cause`
- shared runtime/template edit → `executionMode=shared-edit`
- review/release prompt → `executionMode=review-release`

Also include at least one adjacency test proving uncertain cases bias upward safely.

### Step 2: Run test to verify failure

Run:

```bash
yarn test tests/index/taskRouting.test.js
```

Expected: FAIL before sidecar output exists.

### Step 3: Add deterministic sidecar helpers

In `src/index/taskRouting.js`, add:

- `deriveExecutionScores(...)`
- `deriveExecutionMode(...)`
- `buildExecutionContract(...)`
- `buildCompletionState(...)`
- `buildApproachSelectorResult(...)`

`buildApproachSelectorResult(...)` should return a compact object like:

```js
{
  executionMode,
  executionScores,
  riskLevel,
  contextPolicy,
  verificationPolicy,
  completionRule,
}
```

Keep this deterministic in Patch 1. Do not call a model.

### Step 4: Wire the sidecar output into route state

Inside `deriveTaskRoute(...)`:

- compute `executionScores`
- compute `executionMode`
- compute `executionContract`
- compute `completionState`
- compute `approachSelector`

Then expose all of them through `routeSummary`.

### Step 5: Preserve the architectural boundary

Important implementation rule:

- `approach-selector` chooses the contract
- existing `deriveNextAction(...)` still decides concrete next step sequencing

Do not let the new sidecar logic swallow orchestration concerns that belong to the existing orchestrator.

### Step 6: Re-run focused tests

Run:

```bash
yarn test tests/index/taskRouting.test.js
```

Expected: PASS.

---

## Task 3: Add completion gating to source route state

**Files:**
- Modify: `src/index/taskRouting.js`
- Test: `tests/index/taskRouting.test.js`

### Step 1: Add failing completion-state assertions

Add or preserve tests that prove:

- implementation layers require `write-evidence`
- `shared-edit` requires `verification-evidence`
- review/release requires evidence and does not claim implementation completion

### Step 2: Run test to verify failure

Run:

```bash
yarn test tests/index/taskRouting.test.js
```

Expected: FAIL before `completionState` is populated meaningfully.

### Step 3: Implement the minimal completion gate

`buildCompletionState(...)` should at minimum express:

- `claimAllowed: false`
- `missingEvidence: [...]`
- `reason: ...`

For Patch 1, do not try to infer actual tool-level write evidence. Establish the contract only.

### Step 4: Re-run tests

Run:

```bash
yarn test tests/index/taskRouting.test.js
```

Expected: PASS.

---

## Task 4: Mirror `approach-selector` output into installed `route-task`

**Files:**
- Modify: `templates/.claude/ukit/index/route-task.mjs`
- Test: `tests/integration/installPipeline.test.js`

### Step 1: Add failing integration assertions

Assert installed route state includes:

- `approachSelector`
- `executionMode`
- `executionScores`
- `executionContract`
- `completionState`

Keep stdout expectations compact. This is about state fidelity, not verbose user-facing output.

### Step 2: Run test to verify failure

Run:

```bash
yarn test tests/integration/installPipeline.test.js
```

Expected: FAIL before the mirror is updated.

### Step 3: Port source sidecar logic into installed mirror

Mirror the same helper functions into `templates/.claude/ukit/index/route-task.mjs`.

Keep behavior aligned with source. Do not make “almost the same” logic.

### Step 4: Re-run integration test

Run:

```bash
yarn test tests/integration/installPipeline.test.js
```

Expected: PASS.

---

## Task 5: Persist sidecar ladder state in Claude skill-router hook

**Files:**
- Modify: `templates/.claude/hooks/skill-router.sh`
- Test: `tests/hooks/skillRouterHook.test.js`

### Step 1: Add failing hook-state assertions

Assert that routed hook state includes:

- `approachSelector`
- `executionMode`
- `executionScores`
- `executionContract`
- `completionState`

Add one explicit review-route assertion too.

### Step 2: Run test to verify failure

Run:

```bash
yarn test tests/hooks/skillRouterHook.test.js
```

Expected: FAIL before hook persistence is updated.

### Step 3: Port sidecar helpers into the hook script

Inside the embedded JavaScript in `templates/.claude/hooks/skill-router.sh`:

- add the same scoring helper
- add the same ladder selection helper
- add the same contract builder
- add the same completion-state helper
- add `approachSelector`

### Step 4: Preserve compact stdout

Do **not** print new noisy lines like:

- `Execution mode: ...`
- `Completion rule: ...`
- `Approach selector: ...`

Persist rich state, keep stdout compact.

### Step 5: Re-run hook tests

Run:

```bash
yarn test tests/hooks/skillRouterHook.test.js
```

Expected: PASS.

---

## Task 6: Preserve sidecar continuity across compact/reinject

**Files:**
- Modify: `templates/.claude/ukit/runtime/reinject-context.mjs`
- Test: `tests/hooks/reinjectContextHook.test.js`

### Step 1: Add failing reinject tests

Assert reinjected context can preserve compact hints for:

- current execution layer
- missing completion evidence
- remaining verification debt

### Step 2: Run test to verify failure

Run:

```bash
yarn test tests/hooks/reinjectContextHook.test.js
```

Expected: FAIL before reinject continuity is updated.

### Step 3: Update reinject logic

Reinject should preserve and display compact continuity hints from sidecar output, for example:

```text
Current execution layer: local-build
Completion still owed: write-evidence
```

Keep this concise. Do not inject a whole policy manual.

### Step 4: Re-run reinject tests

Run:

```bash
yarn test tests/hooks/reinjectContextHook.test.js
```

Expected: PASS.

---

## Task 7: Align adapter instructions with sidecar semantics

**Files:**
- Modify: `templates/CLAUDE.md`
- Modify: `templates/.codex/README.md`
- Modify: `templates/AGENTS.md` if needed

### Step 1: Update wording

Instruction theme:

- UKit may choose an internal approach layer before execution begins
- higher layers mean more context/verification, not weaker completion quality
- if uncertain, UKit may choose a safer higher layer
- implement/fix/apply requests should continue until write or real blocker

Do not teach end users all seven names as mandatory knowledge.

### Step 2: Run impacted install tests if needed

Run:

```bash
yarn test tests/integration/installPipeline.test.js
```

Expected: PASS.

---

## Task 8: Full verification and release-ready regression pass

### Step 1: Run focused changed-area suite

Run:

```bash
yarn test tests/core/runtimeConfig.test.js tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js
```

Expected: PASS.

### Step 2: Run package smoke if shipped template surfaces changed materially

Run:

```bash
yarn test tests/integration/packageArtifact.test.js
```

Expected: PASS.

If package thresholds fail because docs/settings grew slightly, adjust thresholds narrowly. Do not cut quality guidance.

### Step 3: Run full verification

Run:

```bash
git diff --check
yarn test
yarn release:verify
```

Expected: PASS.

---

## Final Acceptance Checklist

Implementation is acceptable only if all are true:

- route state contains `approachSelector`, `executionScores`, `executionMode`, `executionContract`, and `completionState`
- source route logic and installed route mirror agree on ladder selection
- hook state persists the sidecar output
- reinject preserves compact continuity for ladder/completion debt
- runtime config exposes ladder defaults and keeps `subagents.smallTaskModel` separate
- LITE/FULL remains compatibility metadata only; it is no longer the main orchestration concept
- a tiny explicit edit prompt routes to `tiny-fix`
- a shared runtime edit routes to `shared-edit` or `map-impact`, never `tiny-fix`
- verification remains quality-first
- full test suite and `yarn release:verify` pass

---

## Suggested commit order

1. `feat: add orchestration ladder runtime config`
2. `feat: add approach-selector sidecar output to task routing`
3. `feat: add execution completion gate state`
4. `feat: mirror approach-selector ladder into installed route-task`
5. `feat: persist approach-selector ladder in skill-router state`
6. `feat: preserve approach-selector ladder through reinject`
7. `docs: align adapters with execution ladder semantics`
8. `test: verify execution ladder release readiness` (only if needed)

