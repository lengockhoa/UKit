# TASK-002 — Live telemetry / storage measurement re-run

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Re-measure — do NOT re-cite — the historical baselines (1 telemetry record, 0 memory records, 22.2%
route↔outcome join) from the live `.ukit/storage/` tree on this machine, pasting exact commands and
outputs. Empty/absent dirs ARE the honest measurement — report them, never substitute baselines.

## Target Files

- `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` (new) — measurement report.
- Read-only measurement targets (do NOT modify): `.ukit/storage/observability/`,
  `.ukit/storage/cache/exec-ledger/`, `.ukit/storage/memory/`, `.ukit/storage/learning/`,
  `.ukit/storage/config.json`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Commands Run` + `## Results` + `## Historical Baselines` sections present | `test -f` + 3×`grep -q` pass | storage tree as-is |
| 2 | doc-contract-edge | fresh measurement present | `grep -cE '^\$ |^```' ` fenced command blocks ≥ 3 — join stats, telemetry count, memory count each have a pasted command+output | doc written |
| 3 | doc-anti-pattern | baselines never presented as current | `grep -in 'baseline'` hits ONLY inside `## Historical Baselines`; the word `historical` appears next to each baseline number | doc written |
| 4 | doc-contract-edge | honest-empty handling | if a measured dir is empty/absent, Results state that verbatim with the command shown — check `grep -cE '0 records|empty|not found|absent'` ≥ 0 allowed but forbidden pattern `as before` absent | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -q '## Commands Run' docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -q '## Results' docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -q '## Historical Baselines' docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -q '22.2' docs/pstack/c82/TELEMETRY_MEASUREMENT.md
grep -cE '\.ukit/storage' docs/pstack/c82/TELEMETRY_MEASUREMENT.md   # >= 3 (commands reference real paths)
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Join stats, telemetry record count, memory record count each re-measured with pasted command+output.
- [ ] Historical baselines (1 / 0 / 22.2%) quoted only inside `## Historical Baselines`, labelled historical.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified; `.ukit/storage/` never written.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — reads `.ukit/storage/` directly.
- Produces: `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` `## Results` table (columns:
  `Metric | Measured | Method/Command | vs Historical`) — consumed by TASK-003 (gap rows on
  observability/memory mechanisms) and TASK-007 (roadmap baseline methods).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
If `.ukit/storage/` subdirs hold machine-local noise, scope measurement to *this* repo's storage and
say so. Do not scan `$HOME` or other projects — the brief's numbers were measured on this tree.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->
