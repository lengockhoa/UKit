# TASK-004 — Unified architecture spec

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004 (a)–(d), §6 Frontend/Security, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write the unified architecture spec binding adopted mechanisms together: stable IDs, task contract,
module boundaries, state machine (INCONCLUSIVE/BLOCKED/FAILED/VERIFIED/INTERRUPTED + resume),
evidence schema, done criteria, rigor by risk, honest 3-engine parity, safety boundary, anti-bloat —
plus the four mandated sections: fast-path separation, review decision policy, adaptive
cross-check matrix, routing taxonomy.

## Target Files

- `docs/pstack/c82/UNIFIED_ARCH_SPEC.md` (new) — the architecture deliverable.
- Read-only inputs: `docs/pstack/c82/GAP_ANALYSIS.md`, `docs/pstack/c82/GROUND_TRUTH_AUDIT.md`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; all core + mandated sections present | `test -f` + `grep -q` for: `## Stable IDs`, `## Task Contract`, `## Module Boundaries`, `## State Machine`, `## Evidence Schema`, `## Done Criteria`, `## Engine Parity`, `## Safety Boundary`, `## Anti-Bloat`, fast-path section, `review decision policy`, `adaptive cross-check`, routing-taxonomy section | TASK-003 output on disk |
| 2 | doc-contract-edge | state machine + actions complete | `grep -cE 'INCONCLUSIVE\|BLOCKED\|FAILED\|VERIFIED\|INTERRUPTED'` ≥ 5 AND `grep -cE 'Finish\|Run targeted check\|Independent review\|Escalate\|Inconclusive'` ≥ 5 | doc written |
| 3 | doc-anti-pattern | no self-review, no self-confidence | `grep -inE 'self-declared confidence'` absent as allowed basis; `INCONCLUSIVE` fallback stated for missing hooks; scenario count `grep -c '^#### Scenario'` ≥ 10 | doc written |
| 4 | doc-contract-edge | cross-check matrix cases | `grep -cE 'trusted model|needs oversight|high-risk'` ≥ 3 inside cross-check section (≥3 illustrated cases) | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/UNIFIED_ARCH_SPEC.md && for s in 'Stable IDs' 'Task Contract' 'Module Boundaries' 'State Machine' 'Evidence Schema' 'Done Criteria' 'Engine Parity' 'Safety Boundary' 'Anti-Bloat'; do grep -q "$s" docs/pstack/c82/UNIFIED_ARCH_SPEC.md || echo "MISSING: $s"; done
grep -qiE 'fast.?path' docs/pstack/c82/UNIFIED_ARCH_SPEC.md && grep -qiE 'review decision policy' docs/pstack/c82/UNIFIED_ARCH_SPEC.md && grep -qiE 'adaptive cross.?check' docs/pstack/c82/UNIFIED_ARCH_SPEC.md && grep -qiE 'handoff.{0,40}(not universal|pipeline|trigger)' docs/pstack/c82/UNIFIED_ARCH_SPEC.md
grep -cE 'INCONCLUSIVE|BLOCKED|FAILED|VERIFIED|INTERRUPTED' docs/pstack/c82/UNIFIED_ARCH_SPEC.md   # >= 5
grep -cE 'Finish|Run targeted check|Independent review|Escalate|Inconclusive' docs/pstack/c82/UNIFIED_ARCH_SPEC.md  # >= 5
grep -c '^#### Scenario' docs/pstack/c82/UNIFIED_ARCH_SPEC.md                                      # >= 10
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] All 4 mandated sections present and complete per SPEC FR-004(a)–(d): fast-path separation;
      review policy with finite actions + signal catalogue + calibration plan + ≥10 scenarios;
      cross-check matrix with ≥3 cases; routing taxonomy with direct-vs-handoff triggers +
      bug-fix root-cause/fix-proof floor.
- [ ] Only gap rows decided `reuse|fix|wire` appear as adopted modules; `drop`/`replace` rows noted.
- [ ] Safety boundary keeps authorization + evidence confirmation deterministic.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-003

## Interfaces

- Consumes: `docs/pstack/c82/GAP_ANALYSIS.md` `## Mechanism Rows` (13 `### M<nn>` blocks, `Decision:` lines).
- Produces: `docs/pstack/c82/UNIFIED_ARCH_SPEC.md` — normative section headings listed in
  Verification Commands; consumed by TASK-005 (backlog derives entries from adopted modules +
  policy sections), TASK-006 (eval cases bind to state machine + review actions), TASK-007
  (roadmap maps modules to phases).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Scenarios must be concrete — each `#### Scenario N` needs observed signals, decision, named next
check, stop rationale. A scenario that cannot produce a different decision than its neighbor is
not a distinct scenario. The routing-taxonomy section must name the *trigger boundary*
(e.g. "multi-task cycle or gated change → handoff; everything else → direct") not just assert that
handoff isn't universal.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->
