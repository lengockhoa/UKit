# PLAN — Cycle C29 · DOC-301..305 (P3)

Date: 2026-09-19 · Cycle: C29 · Spec: `docs/AI_HANDOFF/SPEC.md` · Prior: C28 archived (`archive/cycle-28/`)

## 1. Intent

Execute the queued DOC-301..305 group from INDEX.md: benchmark scorecard aggregation, path-scoped instruction rules, dead-doc detection, archive suggestions, and the deferred `core.md` 210-vs-160 budget resolution.

User answers (locked at cycle kickoff — single ask window per RULES.md §Autonomy): run all queued cycles autonomously · no new runtime deps · quality first. `core.md` overage → shrink under 160 (not raise), preserving every `##` section, `<!-- RULE -->` marker, and critical anchor.

## 2. Scope

In: `scripts/bench/runGold.mjs` scorecard + `--json`; `manifests/instructionRules.yaml` `paths` field + `semanticParity.js` matcher; `src/core/docContracts.js` `dead-docs` + `archive-suggestions` checks; `templates/instructions/core.md` shrink + render regeneration; `manifests/documentation.yaml` budget recalibration.

Out: router wiring for `paths` (metadata only this cycle); new `ukit` subcommands; new deps; CI-3xx (embeddings/fingerprints/co-change); actual doc removal.

## 3. Approach

- **TASK-213 (DOC-301)** — extend `runGoldCase` with `anchorHits`/`anchorMisses`, add exported `summarizeResults(results)` (passRate, modeAccuracy, anchorPrecision/Recall, meanBudgetUsedPct), `--json <path>` output. Pure aggregation, injected-fns tests already exist in `benchSkeleton.test.js`.
- **TASK-214 (DOC-302)** — add optional `paths: [glob]` to the rules manifest schema (validated in `instructionRules.test.js`), export `matchPathScope`/`rulesForPath` from `semanticParity.js`, seed `paths` on HAND-01/HAND-02 (`docs/AI_HANDOFF/**`). Local glob matcher — no minimatch.
- **TASK-215 (DOC-303)** — `dead-docs` warning check in `docContracts.js`: scan docs dirs + root `*.md`, flag files that are not registry entries / source_of_truth targets and have zero inbound md links. Export `collectScannableDocs`/`computeInboundLinkIndex` helpers.
- **TASK-216 (DOC-304)** — `archive-suggestions` warning check reusing TASK-215's link index: registered canonical/owner docs with ≥2 of {unreferenced, over-budget, stale-mtime (180d, injected `now`)} → ranked suggestion. Adds `now` param to `runDocContractChecks`.
- **TASK-217 (DOC-305)** — compress `core.md` to ≤158 lines (all 29 `##` sections + all rule markers/anchors kept verbatim); `yarn docs:render`; audit the 6 budgeted registry entries; revise clearly-wrong budgets with `notes` justification.

## 4. Test Plan (TDD)

Per-task tables live in `tasks/TASK-21x.md`. Shared approach: tmpdir fixtures (`docContracts.test.js` pattern), injected `now` for staleness, stub `compileContext`/`routeTask` for bench, anchor/marker assertions from the real manifest for the core.md shrink. Every task has happy + ≥2 distinct edge kinds.

## 5. Verification Commands

```bash
yarn test tests/scripts/benchSkeleton.test.js                                            # TASK-213
yarn test tests/consistency/instructionRules.test.js tests/consistency/contextDocsParity.test.js  # TASK-214
yarn test tests/consistency/docContracts.test.js                                         # TASK-215/216
yarn test tests/consistency/instructionRender.test.js tests/consistency/docRegistry.test.js tests/consistency/staleVersionProse.test.js  # TASK-217
yarn docs:render:check                                                                   # TASK-217
yarn test                                                                                # wave-boundary + cycle end
node bin/ukit doctor --docs                                                              # smoke
```

## 6. Acceptance Criteria

See SPEC §13. Highlights: `runGold --json` works; `paths` schema + matcher live; `doctor --docs` shows two new advisory checks; `core.md` ≤160 with zero marker/anchor loss; full suite green.

## 7. Task split → `tasks/` (waves; no same-wave Target File overlap)

- **Wave 0** — TASK-213 (runGold scorecard), TASK-214 (path-scoped rules), TASK-217 (core.md shrink + budgets). Disjoint file sets.
- **Wave 1** — TASK-215 → TASK-216, sequential: both own `src/core/docContracts.js` + `docContracts.test.js`; TASK-216 declares `Dependencies: TASK-215` and consumes its exported link-index helpers.

## 8. Plan Review Log

Self-audit (planner, 2026-09-19):
- Same-wave overlap: W0 sets verified disjoint (213: `scripts/bench/*` + `tests/scripts/benchSkeleton.test.js`; 214: `manifests/instructionRules.yaml`, `instructionRules.test.js`, `semanticParity.js`; 217: `templates/instructions/core.md`, `manifests/documentation.yaml`, rendered outputs + render-parity tests). W1: sequential by declared dependency — same-file sharing is serial, not parallel.
- Registry ownership: `documentation.yaml` solely TASK-217 (wave 0); wave-1 checks need no new registry entries → no write conflict.
- `paths` field intentionally does NOT change `ruleCoverageReport` (marker_in still authoritative) — SPEC §14.
- Bench tests-map entry for `runGold.mjs` resolves to `tests/scripts/benchSkeleton.test.js` region (tests-map `[]` → existing covering file named explicitly, per RULES test-selection intent).
- No `git status` surprises required: all targets are tracked, non-generated-except-rendered outputs regenerated by `yarn docs:render`.

## Planner Report

- PLANNER_MODEL: claude-opus-4-8 (main session, handoff-planner lane)
- Date: 2026-09-19
- Deviations: none — follows RULES.md Phase 1+2; SPEC uses the 15-section shape consistent with C28.
