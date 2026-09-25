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
