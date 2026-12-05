# Comparing snapshots and evolution analysis

Input: two or more project-intelligence documents, oldest first (sort by `generated_at` if the user gives them unordered). The repository is optional.

## Deterministic layer (`project-intel.mjs compare a.md b.md [c.md ...]`)

Per consecutive pair:
- `schemaCompatible`, `sameProject`, `scopeChanged`, `methodologyChanged`, `linked` (b.previous_snapshot = a.snapshot_id).
- `sections`: unchanged / changed / added / removed by whitespace-normalised hash of each `## PI-xx` section.
- `components` (from pi-facts): matched pairs with `method` id → declared-rename (`renamedFrom`/`aliases`) → path → similarity (token Jaccard ≥ 0.6) and `confidence`; `uncertain` candidates (0.3–0.6); `removed`; `added`.
- `dependencies`: added / removed / version-changed per ecosystem+scope.
- `metrics`: files, tests, components, dependencies — `comparable:false` when either side lacks it.
- `caveats` and a multi-snapshot `trend` series.

## Interpretation (your layer)

1. Classify each difference: **software change** (code/config/dependency/contract changed — corroborate with refs or commits) vs **documentation change** (newly described, re-worded, better analysed) vs **scope/methodology effect**. A capability that appears in B but was simply undocumented in A is not "added".
2. Identity: never report a matched pair as removed + added. For `uncertain`, read both component subsections (responsibility, key symbols, key files) and decide merge/split/rename/migration explicitly, stating confidence. One A component overlapping several B components = split; the reverse = merge.
3. Changed behaviour: compare PI-05 interfaces, PI-06 flows, PI-08 security/config/data contracts between versions; call out contract breaks.
4. Debt: new vs resolved items in PI-11; duplicated implementations added/removed; test coverage trend vs source growth.
5. Refactor verdict ("did it improve?"): judge on boundaries (fewer cross-component edges, clearer ownership), duplication, test coverage, complexity/size, resolved debt, regressions (lost capability, weaker validation, new coupling). Give improved / mixed / regressed with the evidence; do not reward line-count reduction alone.
6. Multiple snapshots: trends and turning points (the step where a metric or boundary changed most), carried-forward debt.
7. Incomparable data stays labelled incomparable (different scope, schema, or missing facts).

## Report shape

Summary verdict · per-step table (software changes / doc-only changes / identity decisions / dependency changes / metric deltas) · new and resolved debt · regressions · risks · open questions. Cite snapshot ids and section ids for every statement.
