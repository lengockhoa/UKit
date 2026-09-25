# TASK-003 — Field taxonomy → W0 capability-cell mapping + honesty test

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G1-FR05, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Map the frozen W1 semantic field taxonomy (envelope fields + registry
producers) onto the W0 capability cells so every field declares which
engines can actually produce it — `unknown` and `unsupported` cells
carried verbatim, never upgraded.

## Target Files

- `docs/AI_HANDOFF/inventory/w1-field-taxonomy.md` — NEW: table `field | producer | claude-code | codex | omp | evidence-ref`; cell values verbatim from `w0-df-capabilities.yaml`; covers ≥ all required envelope fields + resource/token/cache/context/decision fields
- `tests/consistency/w1Taxonomy.test.js` — NEW

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | taxonomy file exists, parses, covers required envelope fields | every `REQUIRED_ENVELOPE_FIELDS` entry appears; every row has 3 engine cells | `w1-field-taxonomy.md` + `constants.js` |
| 2 | edge | closed vocabulary | every cell value ∈ `{tested, observed, unsupported, unknown}`; no other strings | parsed taxonomy |
| 3 | edge | yaml-verbatim + honesty | every mapped capability row's cells equal the yaml row's cells (no drift); claude-code/codex have **zero** `tested` cells; `model-token-usage-events`/`prompt-cache-signal` rows are `unknown` on all 3 engines | `w0-df-capabilities.yaml` |
| 4 | regression | unknown-never-0 | no cell rendered as `0`, `N/A`, `n/a`, or empty; `unsupported` rows preserved for codex hook-surface/tool-span/completion | parsed taxonomy |

## Test Files

- `tests/consistency/w1Taxonomy.test.js`

## Verification Commands

```bash
yarn vitest run tests/consistency/w1Taxonomy.test.js
yarn vitest run tests/consistency/w0Inventory.test.js
```

Lint/typecheck: N/A (no project scripts).

## Acceptance Criteria

- [ ] Taxonomy covers every required envelope field + all fields whose producer maps to a capability row; cells verbatim from yaml.
- [ ] Consistency test green; ≥1 `unknown` cell per engine row-set where yaml says unknown.
- [ ] No diff outside Target Files; no edits to `w0-*` artifacts.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (frozen field/registry taxonomy surface)

## Interfaces

- Consumes: `REQUIRED_ENVELOPE_FIELDS` (src/core/observability/schema/constants.js:552) after TASK-001 freeze; `docs/AI_HANDOFF/inventory/w0-df-capabilities.yaml` cell values; `SEMANTIC_REGISTRY` keys for producer naming
- Produces: `w1-field-taxonomy.md` as the G1 artifact consumed by W2 recorder planning (which fields each engine can actually emit)

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Machine-check honesty, not prose: the test should parse the yaml directly
and compare cells, not hardcode expected values. Field→capability mapping:
model/token/cache fields → `model-token-usage-events`/`prompt-cache-signal`
(unknown); span/event fields → `tool-span-events`; completion/outcome →
`completion-event`; hook-provenance fields → `hook-surface`; persistence
fields → `filesystem-guarantees`.

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: done
DATE: 2026-09-25

### RED (before implementation)

```
✗ w1-field-taxonomy.md contract (G1-FR05) — 8/8 tests failed
  ENOENT: no such file or directory ... docs/AI_HANDOFF/inventory/w1-field-taxonomy.md
  Test Files  1 failed (1) | Tests 8 failed (8)
```

### GREEN

```
yarn vitest run tests/consistency/w1Taxonomy.test.js tests/consistency/w0Inventory.test.js
✓ w0Inventory.test.js (7)  ✓ w1Taxonomy.test.js (8) — 15 passed
```

### Notes

- `w1-field-taxonomy.md` maps all 11 REQUIRED_ENVELOPE_FIELDS + all 18
  SEMANTIC_REGISTRY producers + 20 payload/origin field rows; every cell
  copied verbatim from `w0-df-capabilities.yaml`, asserted by parsing the
  yaml (no hardcoded expectations).
- `model-token-usage-events`/`prompt-cache-signal` rows stay `unknown` on
  all 3 engines; codex `unsupported` preserved; zero fabricated `tested`
  for claude-code/codex; no `0`/`N/A`/empty cells.

## Reviewer Verdict

- Verdict: `APPROVED`
- Date: 2026-09-25
- REVIEWER_MODEL: devin/swe-2
- Override: EXECUTOR_MODEL == REVIEWER_MODEL (devin/swe-2) — standing Override recorded per PLAN.md Model-Tier Guard Override.
- Verification: `yarn vitest run tests/consistency/w1Taxonomy.test.js tests/consistency/w0Inventory.test.js` → 15/15 passed.
- Honesty check: test parses `w0-df-capabilities.yaml` at runtime and compares cells verbatim — no hardcoded expectations; claude-code/codex have zero `tested` cells; `model-token-usage-events`/`prompt-cache-signal` rows stay `unknown` on all 3 engines; codex `unsupported` preserved; no `0`/`N/A`/empty cells.
- Notes: `filesystem-guarantees` cell (observed|observed|tested) used for envelope fields is a defensible reading — UKit-side file writes, not host events; evidence-refs resolve to yaml evidence keys.
- Worktree had no node_modules/.ukit — symlinked from main repo.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C70 precedent). Reviewer independently re-ran Verification Commands.
