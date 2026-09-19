# SPEC — Cycle C29 · DOC-301..305 (P3 docs/tooling group)

Date: 2026-09-19 · Cycle: C29 · Source queue: `docs/AI_HANDOFF/INDEX.md` → DOC-301..305 · Prior cycle: C28 (`archive/cycle-28/` — doc contracts, host capabilities, context-layer routing, BUG* consolidation, PROMPT_CACHING split all shipped)

## 0. Locked decisions (user-provided, do not re-ask)

1. Run all queued cycles autonomously — `handoff-fullstack` loop, no human gate after planning.
2. No new runtime deps — `yaml` + `node:*` only.
3. Quality first, then speed, then token discipline.
4. `templates/instructions/core.md` 210-vs-160 overage resolution was explicitly deferred to DOC-305 (C28 SPEC §14) — this cycle resolves it.

## 1. Problem and context

C28 shipped the doc-contract validator (`src/core/docContracts.js` `runDocContractChecks` — 7 checks: links, stale-version, render-vars, commands, budgets, registry, templates), `manifests/documentation.yaml` (registry + `context_layers`), `manifests/hostCapabilities.yaml`, and `ukit doctor --docs`. Remaining P3 gaps in the queued DOC-3xx group:

1. **DOC-301** — `scripts/bench/runGold.mjs` already runs a gold corpus and prints a per-case scorecard, but there is no aggregated score artifact: no JSON output, no precision/recall for anchors, no failure-mode roll-up. "CI-3xx adds score aggregation" comment in runGold still holds; the CI group needs a scorecard baseline to gate on.
2. **DOC-302** — `manifests/instructionRules.yaml` rules are file-scoped only (`marker_in` ⊆ 4 contract files). Nothing expresses "this rule applies to work under path X" (e.g. handoff rules apply to `docs/AI_HANDOFF/**`, security rules to auth paths). Rules catalog is consumed by tests only (`tests/consistency/instructionRules.test.js` + `helpers/semanticParity.js`); v1 adds the metadata + a matcher, no router wiring.
3. **DOC-303** — No check for orphan docs: `.md` files under doc dirs that are neither registry entries nor linked from any canonical doc drift silently (e.g. stale C18-PROPOSAL files lived until found by hand).
4. **DOC-304** — No archive-suggestion signal: the registry has `archive_policy` + `budget` fields but nothing computes "this doc is stale + unreferenced + over budget → archive candidate".
5. **DOC-305** — Registry budget values are stale/uncalibrated, and `templates/instructions/core.md` sits at 210 lines vs `budget.max_lines: 160` (warning enforcement). C28 deferred the resolution; quality + per-turn token tax favor shrinking over raising the cap.

## 2. Goals

- `runGold.mjs` gains aggregated scorecard output: per-case table (existing) + totals (pass rate, anchor precision/recall, mode accuracy, budget headroom) + `--json <path>` machine output for CI-3xx gating. Exit-code contract unchanged.
- `instructionRules.yaml` gains optional `paths: [glob]` per rule + schema validation; a pure `rulesForPath(rules, relPath)` matcher lands in `semanticParity.js` for router consumption later (DOC-302 is metadata + matcher only).
- `docContracts.js` gains check `dead-docs` (DOC-303): repo `.md` docs not registered in `documentation.yaml` and not inbound-linked from any scanned doc → warning finding (advisory, never blocks).
- `docContracts.js` gains check `archive-suggestions` (DOC-304): registered docs scored on staleness signals (over budget + no inbound links + old mtime) → warning with ranked suggestion list.
- `core.md` shrinks under its 160-line budget (target ≤158) with zero rule/anchor/section loss; all 5 rendered outputs regenerated via `yarn docs:render`; registry budget values recalibrated where clearly wrong.

## 3. Non-goals

- No router/taskRouting changes (DOC-302 is metadata + pure matcher; `docs=` routing already shipped in C28).
- No new `ukit` subcommand; doctor picks up the two new checks automatically (it iterates `report.checks` generically).
- No new npm deps (glob matching implemented as a small local matcher supporting `**`, `*`, `?` — no minimatch).
- No changes to `platform.full.yaml` shipped items; no removal/archival of any actual doc (suggestions are advisory).
- No CI-3xx work (embeddings, fingerprints, co-change) — scorecard is the baseline it gates on.
- No edit to gold corpus semantics; `goldTasks.json` may grow ≤3 cases only if needed to cover new aggregation edge cases — preferred: keep corpus unchanged.

## 4. User journeys

- Maintainer runs `node scripts/bench/runGold.mjs --json .cache/bench/scorecard.json` → gets per-case table + aggregate score file for cycle-over-cycle comparison.
- Maintainer adds `paths: [docs/AI_HANDOFF/**]` to a rule → `instructionRules.test.js` validates the glob syntax; `rulesForPath(rules, 'docs/AI_HANDOFF/tasks/TASK-1.md')` returns the rule.
- Maintainer runs `ukit doctor --docs` → sees `dead-docs` + `archive-suggestions` advisory warnings listing orphan/stale docs with remedies; exit code stays 0 (warning severity).
- `yarn docs:render` regenerates CLAUDE.md/AGENTS.md/templates from a ≤158-line `core.md`; `docs:render:check` stays green; all `<!-- RULE -->` markers + critical anchors preserved.

## 5. Functional requirements

- FR-001 (DOC-301): `runGoldCase` additionally reports `anchorHits`/`anchorMisses` (expected anchors found/missed); `printScorecard` adds a totals block: `passed/total`, mode-accuracy %, anchor precision (found∩expected/found), anchor recall (found∩expected/expected), mean budget utilization. New `summarizeResults(results) → {total, passed, passRate, modeAccuracy, anchorPrecision, anchorRecall, meanBudgetUsedPct}` exported pure function.
- FR-002 (DOC-301): `--json <path>` CLI flag writes `{ generatedAt, results, summary }` JSON (pretty-printed) and still prints the table; write failure → stderr + exitCode 1. `--corpus`/`--project` unchanged.
- FR-003 (DOC-302): `instructionRules.yaml` rule schema gains optional `paths` field: array of non-empty glob strings over repo-relative paths (`/`-separated; `**` = any depth, `*` = one segment, `?` = one char; no leading `/`, no `..`). `validateRules` rejects: non-array `paths`, empty strings, patterns with `..`/leading `/`/backslash, and non-string items.
- FR-004 (DOC-302): `semanticParity.js` exports `matchPathScope(pattern, relPath) → boolean` and `rulesForPath(rules, relPath) → rule[]` (rules whose `paths` list has ≥1 matching pattern; rules without `paths` are never returned — they are file-scoped not path-scoped). Seed the catalog: add `paths` to the rules where scope is real — HAND-01/HAND-02 → `docs/AI_HANDOFF/**`; any others only if genuinely scoped (executor audits; catalog additions are optional beyond the two handoff rules).
- FR-005 (DOC-303): `docContracts.js` check `dead-docs` (severity `warning`): candidate set = `.md` files under registered dir entries + `docs/`, `docs/AI_HANDOFF/` (excluding `tasks/` file-level entries covered individually), plus root `*.md`. A file is **dead** when (a) not a registry `entry.path` (file or inside a dir entry), AND (b) not any entry's `source_of_truth` target, AND (c) zero inbound `[..](rel)` links from any other scanned `.md`. Passes clean when none found; warning lists up to 10 dead paths. Never `error`.
- FR-006 (DOC-303): exclusions hardcoded: `CHANGELOG.md`, `README.md`, docs under `archive/` dirs, `node_modules`, dot-dirs; `source_of_truth` pointing to non-md dirs doesn't mark files dead.
- FR-007 (DOC-304): `docContracts.js` check `archive-suggestions` (severity `warning`): for each registered doc entry (`class ∈ {canonical, owner}` only), compute signals: `unreferenced` (no inbound link — reuse DOC-303's inbound-link index), `over-budget` (file lines > `budget.max_lines` when declared), `stale` (`mtime` older than `ARCHIVE_STALE_DAYS = 180` relative to injected `now`, default `Date.now()`). Suggestion = ≥2 signals; output ranked by signal count, top 10. Detail names the signals per doc.
- FR-008 (DOC-304): `runDocContractChecks({rootDir, scope, now?})` accepts optional `now` (ms epoch or Date) for deterministic staleness tests; default `Date.now()`. No behavior change when absent.
- FR-009 (DOC-305): `templates/instructions/core.md` ≤ 158 lines (`wc -l`), under budget 160. Preservation invariants: every `##` heading in `templates/instructions/layout.yaml` still present in core.md; every rule ID in `manifests/instructionRules.yaml` still has its `<!-- RULE -->` marker exactly once in each `marker_in` artifact; every `anchor` string of a `critical` rule still present verbatim in each `marker_in` artifact. Then `yarn docs:render` regenerates all 5 outputs; `yarn docs:render:check` = 0 drift.
- FR-010 (DOC-305): registry `budget` audit — every entry with `budget` gets re-measured (`wc -l`); budgets whose headroom is <10% or >3× actual get a note/revised value. `core.md` budget stays `160 warning` (now obeyed). Any budget change records a one-line justification in `notes`.

## 6. Fullstack scope

### Backend (src/)
- `scripts/bench/runGold.mjs` — FR-001/002 (target is under `scripts/`, not `src/`).
- `tests/consistency/helpers/semanticParity.js` — `matchPathScope` + `rulesForPath` (FR-004).
- `src/core/docContracts.js` — `dead-docs` + `archive-suggestions` checks + `now` option (FR-005..008).

### Manifests/templates
- `manifests/instructionRules.yaml` — `paths` field (schema doc comment + ≥2 seeded rules) (FR-003/004).
- `manifests/documentation.yaml` — budget recalibration (FR-010).
- `templates/instructions/core.md` — shrink (FR-009); regenerated: `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md` (only if affected), `CLAUDE.md`, `AGENTS.md`.

### Tests
- `tests/scripts/benchSkeleton.test.js` — extend (FR-001/002).
- `tests/consistency/instructionRules.test.js` — `paths` schema cases + `rulesForPath`/`matchPathScope` (FR-003/004).
- `tests/consistency/docContracts.test.js` — `dead-docs` + `archive-suggestions` cases (FR-005..008).
- `tests/consistency/instructionRender.test.js` — may need no edit (shrunk sections still render); verify.

## 7. Data model / schema deltas

- `instructionRules.yaml` rule: `+ paths?: string[]` — glob list; absent = file-scoped only (current behavior).
- `docContracts.js` report: `checks` array gains ids `dead-docs`, `archive-suggestions` (both `severity: 'warning'`). `runDocContractChecks` signature gains optional `now`.
- `runGold` result item gains `anchorHits: string[]`, `anchorMisses: string[]`. New `summarizeResults` shape per FR-001.

## 8. Interfaces (cross-task contracts)

- TASK-215 Produces (consumed by TASK-216): `computeInboundLinkIndex(rootDir, mdFiles) → Map<relPath, Set<referrerRelPath>>` and `collectScannableDocs(rootDir, registry) → string[]` — internal helpers in `docContracts.js` (exported for tests); TASK-216's `archive-suggestions` consumes the same inbound-link index builder so "unreferenced" means identical things in both checks.
- TASK-216 Consumes: FR-008 `now` param shape; DOC-303 link-index helpers.
- TASK-214 Produces: `matchPathScope(pattern, relPath)`, `rulesForPath(rules, relPath)` in `tests/consistency/helpers/semanticParity.js` — no other task consumes them this cycle.
- TASK-217 Produces: regenerated CLAUDE.md/AGENTS.md — consumed by nothing in-code; rule-marker tests must stay green.

## 9. Wave plan (no same-wave Target File overlap)

- **Wave 0**: TASK-213 (bench scorecard: `runGold.mjs`, `benchSkeleton.test.js`), TASK-214 (path-scoped rules: `instructionRules.yaml`, `instructionRules.test.js`, `semanticParity.js`), TASK-217 (budget revisit: `core.md`, `documentation.yaml`, rendered outputs).
- **Wave 1**: TASK-215 then TASK-216 — both own `src/core/docContracts.js` + `tests/consistency/docContracts.test.js`, so they run sequentially in the same wave (TASK-216 declared dependency on TASK-215), not in parallel.
- Verification at wave boundaries: per-task narrowed commands + full `yarn test` before wave 1 → wave boundary and at cycle end (RULES.md §wave-boundary regression net).

## 10. Test strategy

- TDD RED→GREEN mandatory per task file. New checks are pure functions on tmpdir fixtures (`makeTmpDir`/`writeRegistry` pattern already in `docContracts.test.js`).
- `archive-suggestions` staleness uses injected `now` — fixtures set mtimes via `fs.utimesSync`.
- `core.md` shrink verified by: `instructionRules.test.js` (markers + anchors), `instructionRender.test.js` + `contextDocsParity.test.js` (layout sections present, parity), `docs:render:check` (no drift), `wc -l` bound.
- Bench: `runGoldCase` unit cases on stub `compileContext`/`routeTask` (existing pattern in `benchSkeleton.test.js` uses injected fns — verify) + `summarizeResults` pure tests.

## 11. Risks

- **core.md shrink breaks a critical anchor** → mitigation: executor extracts `anchor` list from the manifest first, keeps each verbatim; test catches it anyway.
- **dead-docs false-positives on intentionally-unlinked docs** (e.g. `PROJECT_IMPORTANT.md` owner file) → registry membership + source_of_truth + allowlist exclusions cover; warning severity only, never blocks.
- **rulesForPath glob edge cases** (`**` at start/end, `?`) → ≥2 distinct edge kinds in task test table.
- **mtime flakiness in tmp dirs** → injected `now`; test sets explicit mtimes.
- **Registry budget edits mid-cycle** could collide with doc edits — assigned to single owner TASK-217 in wave 0; wave-1 tasks add no registry entries.

## 12. Verification commands (cycle level)

```bash
yarn test tests/scripts/benchSkeleton.test.js
yarn test tests/consistency/instructionRules.test.js tests/consistency/contextDocsParity.test.js
yarn test tests/consistency/docContracts.test.js
yarn test tests/consistency/instructionRender.test.js tests/consistency/docRegistry.test.js tests/consistency/staleVersionProse.test.js
yarn docs:render:check
yarn test            # wave-boundary + cycle-end regression net
node bin/ukit doctor --docs   # smoke: new checks appear as advisories
```

## 13. Acceptance criteria (cycle)

- [ ] All 5 tasks `done` (reviewer approved); INDEX updated.
- [ ] `runGold --json` emits aggregate scorecard; `summarizeResults` exported + tested.
- [ ] `paths` field live in instructionRules schema; `rulesForPath` returns scoped rules.
- [ ] `doctor --docs` shows `dead-docs` + `archive-suggestions` warnings without changing exit code on warnings.
- [ ] `core.md` ≤160 budget obeyed; `docs:render:check` clean; marker/anchor suite green.
- [ ] Full `yarn test` green at cycle end; WORKLOG updated; cycle archived.

## 14. Open questions and chosen defaults

- **core.md overage → shrink, not raise.** Budget 160 is the per-turn token-tax contract for every installed project; the file is dense prose with compressible sections (Execution Contract ¶3, Handoff gate, tier table notes). Chosen: shrink to ≤158 keeping every `##` section + marker + anchor; budget value unchanged. Fallback if quality loss is real: raise to 220 with written justification — executor must prefer shrink.
- **dead-docs scope** → warning-only, docs dirs + root `*.md` only. `templates/` docs excluded (registry covers shipped surfaces; scanning them duplicates registry check).
- **archive-suggestions stays inside `docContracts.js`** (not a separate module): the check needs the registry + link index already built there; exported helpers keep it testable.
- **scorecard JSON path default** → none; `--json` is opt-in so bare `runGold` output stays identical.
- **`paths` globs do not affect marker coverage**: `ruleCoverageReport` semantics unchanged (marker_in still governs rendered coverage).

## 15. Review checklist

- [x] Same-wave target-file check: W0 {213,214,217} disjoint; W1 {215→216} sequential on shared `docContracts.js` (declared dependency, not parallel).
- [x] Registry edits isolated to TASK-217 (wave 0); wave-1 tasks add no `documentation.yaml` entries (new checks need none; helper tests live in existing files).
- [x] No new deps; no router/manifest-ship changes.
- [x] Executor self-report contract untouched; PLANNER_MODEL recorded in PLAN.md §Planner Report.
