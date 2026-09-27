# TASK-003 — Gap analysis: 13 mechanisms vs audited UKit state

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, §6 Frontend, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

For each of the 10 candidate pstack mechanisms plus the 3 owner-mandated additions (small-feature
fast path, review decision policy, adaptive cross-check — 13 rows), produce a decision row with:
pstack source evidence, UKit equivalent status (from TASK-001/002 findings only), real user gap,
`reuse | fix | wire | replace | drop` decision, minimal design sketch, cost estimate, failure modes,
falsifying experiment — plus the routing conflation check on routing-relevant rows.

## Target Files

- `docs/pstack/c82/GAP_ANALYSIS.md` (new) — the gap analysis deliverable.
- Read-only inputs: `docs/pstack/c82/GROUND_TRUTH_AUDIT.md`, `docs/pstack/c82/TELEMETRY_MEASUREMENT.md`,
  `docs/pstack/uKit_pstack_Master_v6.md`, `docs/pstack/roadmaps/M0*.md`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Mechanism Rows` + `## Summary` sections; all 13 rows headed `### M` | `test -f` pass; `grep -c '^### M'` ≥ 13 | TASK-001/002 outputs on disk |
| 2 | doc-contract-edge | every row decided + falsifiable | `grep -ciE 'falsifying experiment'` ≥ 13 AND `grep -cE '\b(reuse\|fix\|wire\|replace\|drop)\b'` ≥ 13 | doc written |
| 3 | doc-anti-pattern | no unsupported-status propagation | no row marks a mechanism `running-real` whose audit status was `unverified`/`coded-not-wired` — check by cross-reading, PLUS `grep -qi 'conflat'` present in fast-path/cross-check/intake rows | doc written |
| 4 | doc-contract-edge | owner rows carry `none — owner-mandated` or real pstack evidence | rows 11–13 each contain either `owner-mandated` or a `docs/pstack/` source ref | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/GAP_ANALYSIS.md
grep -c '^### M' docs/pstack/c82/GAP_ANALYSIS.md                            # >= 13
grep -ciE 'falsifying experiment' docs/pstack/c82/GAP_ANALYSIS.md           # >= 13
grep -cE '\b(reuse|fix|wire|replace|drop)\b' docs/pstack/c82/GAP_ANALYSIS.md # >= 13
grep -qiE 'conflat|direct.fast path.{0,30}handoff' docs/pstack/c82/GAP_ANALYSIS.md
grep -cE 'owner-mandated' docs/pstack/c82/GAP_ANALYSIS.md                   # >= 3
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] 13 mechanism rows each carry all 8 required fields; routing conflation answered on fast-path, review-policy, cross-check, and intake/playbook rows.
- [ ] UKit status claims trace to TASK-001/002 anchors (never to the stale corpus alone).
- [ ] `drop` is a legitimate outcome where no honest adoption case exists.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001
- TASK-002

## Interfaces

- Consumes: `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` `## Module Status` + `## Per-Engine Findings`;
  `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` `## Results` — exact section names from TASK-001/002.
- Produces: `docs/pstack/c82/GAP_ANALYSIS.md` `## Mechanism Rows` — 13 `### M<nn>: <name>` blocks,
  each with `Decision: reuse|fix|wire|replace|drop` line — consumed verbatim by TASK-004 (arch
  spec), TASK-005 (backlog), TASK-007 (roadmap), TASK-011 (integration matrix).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Row numbering: M01–M10 = the 10 brief mechanisms in brief order; M11 = small-feature fast path;
M12 = review decision policy; M13 = adaptive cross-check. Keep `### M` heading prefix so the
contract check `grep -c '^### M'` is stable.

Round-2 note: the mechanism-level rows here stay 13 (M01–M13); the *playbook-level* 23-row
inventory lives in TASK-009's `PSTACK_PLAYBOOK_CENSUS.md`, which runs in the same wave — do not
consume it here, and do not duplicate its per-playbook adopt/merge/defer/drop decisions. Owner
economics mandate applies: each row's cost estimate must name the latency/token overhead the
mechanism would add, not just implementation effort.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->
