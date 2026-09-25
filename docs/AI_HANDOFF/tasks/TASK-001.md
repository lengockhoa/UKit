# TASK-001 — W0 G0: owner/reader/writer inventory + host capability map + threat model + ADRs

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G0-FR01/02/03/04, §4, §5, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Produce the W0 evidence inventory at main @ `4e5dcdef`: a
reader/writer/owner map of every evidence stream (incl. the newly landed
memory W0–W6 and agentRuntime G0–G7 surfaces), a 3-engine DF-axis capability
map with honest `unknown` cells, a privacy threat model, and architecture
ADRs + provenance/coverage glossary. Documentation/inventory only — no
source edits.

## Target Files

- `docs/AI_HANDOFF/inventory/w0-owners-inventory.md` — new; rows for every
  producer/consumer with `path:line` evidence refs, role, privacy class,
  retention, host visibility.
- `docs/AI_HANDOFF/inventory/w0-df-capabilities.yaml` — new; SPEC §4 shape.
- `docs/AI_HANDOFF/inventory/w0-df-capability-matrix.md` — new; authored
  mirror of the yaml (same convention as `operation-capability-matrix.md`).
- `docs/AI_HANDOFF/inventory/w0-threat-model.md` — new; data-flow +
  residual-risk table through `sanitizeForSupport`, covering memory records
  (user layer), agentRuntime journals/`safePayload`, runtimeSupport records.
- `docs/AI_HANDOFF/inventory/w0-adr-evidence-boundaries.md` — new; ADRs:
  project-local canon vs user-global; evidence-only G0; new `w0-` lineage vs
  overwriting C54 artifacts.
- `docs/AI_HANDOFF/inventory/w0-glossary.md` — new; provenance layers,
  coverage vs completeness, UNKNOWN semantics.

## Progress

<!-- Executor appends milestone entries here per _TEMPLATE contract. -->

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: DONE
DATE: 2026-09-25

### RED (test-first)

`tests/consistency/w0Inventory.test.js` is owned by TASK-002 (same wave) and
did not exist at executor start — run recorded as RED:

```text
$ yarn vitest run tests/consistency/w0Inventory.test.js
filter:  tests/consistency/w0Inventory.test.js
include: **/*.{test,spec}.?(c|m)[jt]s?(x)
exclude: **/node_modules/**, **/dist/**, **/build/**, **/.cache/**,
  **/.claude/worktrees/**, **/.worktrees/**, **/tests/handoff/**,
  **/tests/fixtures/**/acceptance/**
No test files found, exiting with code 1
error Command failed with exit code 1.
```

### Self-checks (task-level audit cases)

- Case 1 (path:line refs): all evidence refs spot-verified against the
  working tree — `token/index.js:24`, `supervisor.js:173`,
  `token/index.js:239`, `diagnostics.js:11`, `projector.js:290`,
  `classifyHang.js:43`, `runtimeSupport.js:158/169`; all `export` line refs
  extracted programmatically.
- Case 2 (unprobed engines): `model-token-usage-events` and
  `prompt-cache-signal` are `unknown` verbatim on all 3 engines;
  claude-code has 2 `unknown` cells, codex 2 `unknown` + 3 `unsupported`
  (ENGINE_CONFORMANCE-grounded). No fabricated `0`/`supported`.
- Case 3 (post-C54 surfaces): memory (records/storeV2/recordStore/
  userMemory/retrieval/token) and all 17 `src/core/agentRuntime/*` modules
  each have an owner row and a threat-model data-flow entry (F3/F4/F5/F6).
- YAML parses clean (js-yaml): `baseline_sha: 4e5dcdef`, 6 capabilities, all
  cells ∈ `tested|observed|unknown|unsupported`.

### Verification Commands

- `yarn vitest run tests/consistency/w0Inventory.test.js` — file owned by
  TASK-002, not yet landed in this worktree (parallel wave); RED recorded
  above, expected GREEN once both tasks land per task file §Test Files.
- `git diff --check` — clean (no whitespace errors).

### Files produced (uncommitted)

- `docs/AI_HANDOFF/inventory/w0-owners-inventory.md`
- `docs/AI_HANDOFF/inventory/w0-df-capabilities.yaml`
- `docs/AI_HANDOFF/inventory/w0-df-capability-matrix.md`
- `docs/AI_HANDOFF/inventory/w0-threat-model.md`
- `docs/AI_HANDOFF/inventory/w0-adr-evidence-boundaries.md`
- `docs/AI_HANDOFF/inventory/w0-glossary.md`

No source/config/fixture file modified.

## Test Cases (REQUIRED — TDD)

Docs/inventory slice: contract checked by `tests/consistency/
w0Inventory.test.js` (owned by TASK-002, same wave). Task-level audit
cases the executor self-checks before reporting DONE:

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | every listed producer resolves to a real file + line | all `path:line` refs verified against working tree at write time | `git ls-files` + spot `read` |
| 2 | edge | engine without probeable surface | cell = `unknown`/`not-probed`, never `0`/`supported` fabricated | claude-code, codex rows |
| 3 | edge | new surfaces landed after C54 (memory, agentRuntime) | each has an owner row AND a threat-model data-flow entry | `src/core/memory/*`, `src/core/agentRuntime/*` |

## Test Files

- `tests/consistency/w0Inventory.test.js` — shipped by TASK-002; this task
  must make it pass (artifact existence, links, cell vocabulary, sha).

## Verification Commands

```bash
yarn vitest run tests/consistency/w0Inventory.test.js
git diff --check
```

## Acceptance Criteria

- [ ] Every evidence producer/consumer has a row: hook-telemetry,
  execution-ledger, resumable-run, routeOutcomes, diagnostics/*,
  learning/*, memory/*, agentRuntime/* (17 modules), observability/*,
  output/token, decision/*.
- [ ] Capability map covers claude-code + codex + omp; ≥1 honest
  `unknown` cell per non-omp engine unless evidence exists.
- [ ] Threat model names which surfaces pass `sanitizeForSupport` and
  lists residual risks + missing leak-corpus coverage as explicit gaps.
- [ ] ADRs record alternatives + reversal triggers; glossary defines
  observed/derived/evaluated/decision layers and UNKNOWN ≠ 0.
- [ ] No source/config/fixture file modified.

## Dependencies

- (none) — parallel with TASK-002; cross-refs its
  `benchmark/w0-metric-definitions.md` by filename only (landing-order
  tolerant).

## Interfaces

- Consumes: prior inventory conventions (`inventory/owners-inventory.md`,
  `inventory/operation-capabilities.yaml` cell vocabulary); SPEC §4 yaml
  shape.
- Produces: `w0-` artifact filenames listed in §Target Files — TASK-002's
  consistency test enumerates exactly these paths.

---

## Discussion

(chưa có comment)

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation
structurally unavailable; standing human-approved override per PLAN.md
(C52–C69 precedent). Reviewer independently re-ran Verification Commands.

---

## Reviewer Verdict

VERDICT: approved
REVIEWER_MODEL: devin/swe-2 (standing Model-Tier Guard Override per PLAN.md; human-approved, C52–C69 precedent)
DATE: 2026-09-25
DIFF_RANGE: git diff 07af637a

- Verification re-run: `yarn vitest run tests/consistency/w0Inventory.test.js` → 7/7 pass; `git diff --check` → clean.
- Honest cells confirmed: `model-token-usage-events` and `prompt-cache-signal` are `unknown` verbatim on all 3 engines; codex `unsupported` cells grounded in ENGINE_CONFORMANCE "no hook surface"/"no Stop hook" rows (docs/ENGINE_CONFORMANCE.md:11,44,50,56). No fabricated `supported`/`0`.
- Evidence refs spot-verified against working tree: `token/index.js:24,239`, `supervisor.js:173`, `projector.js:290`, `runtimeSupport.js:158,169`, `hook-telemetry.mjs:39`, `constants.js:51`, `execution-ledger.mjs:143`, `routeOutcomes.js:61`, `classifyHang.js:43`, `sanitizeForSupport.js:89`, `allowlist.js:14` — all resolve.
- Completeness vs DF-00/01: all 6 target artifacts present; owner rows cover hook-telemetry, ledger, resumable-run, diagnostics/*, learning/*, memory (4 rows), agentRuntime (5 rows covering 17 modules), observability/*, token, decision; threat model F1–F10 + gaps G1–G4; ADRs 1–4 with alternatives + reversal triggers; glossary defines provenance layers + UNKNOWN≠0. No source/config files modified — inventory-only contract held.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C70 precedent). Reviewer independently re-ran Verification Commands.
