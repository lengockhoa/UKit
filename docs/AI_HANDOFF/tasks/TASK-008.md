# TASK-008 — Audit: decision plane

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,b,c), FR-003; §6 row TASK-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the decision plane — `src/decision/{client,lease,preflight,protocol,registry,
shadow,statePacket}.js` (7 files, ~2.2k lines, all C52 surface) — for protocol
violations, lease/race bugs, probability/bounds errors, shadow-evaluator divergence,
and registry consistency; fix real defects with regression tests.

## Target Files

- `src/decision/*.js` — audit scope; edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `protocol` round-trip: a valid decision request produces a well-formed response accepted by `client` | response validates against protocol schema | canonical request fixture |
| 2 | edge (boundary) | probabilities/confidence/actProbability outside [0,1] are clamped/rejected per the C52 fix — verify no sibling field escapes bounding | out-of-range input → bounded output or explicit error | packet with `confidence: 1.7` |
| 3 | edge (concurrency) | two `lease` acquisitions for the same resource → exactly one wins; loser gets a defined contention result, not a hang | single winner; loser resolves with contention status | parallel lease calls |
| 4 | edge (malformed input) | `preflight`/`registry` on a malformed state packet (missing required keys) → validation error naming the missing key, not a crash | error lists missing key(s) | packet minus `leaseChoices` |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/decisionPlane.test.js` — new file for cases 1–5.
- Existing coverage: `tests/decision/{client,lease,preflight,protocol,registry,shadow,statePacket}.test.js`, `tests/consistency/releaseTruthfulness.test.js`, `tests/core/releaseDocs.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/decisionPlane.test.js tests/decision/client.test.js tests/decision/lease.test.js tests/decision/preflight.test.js tests/decision/protocol.test.js tests/decision/registry.test.js tests/decision/shadow.test.js tests/decision/statePacket.test.js tests/consistency/releaseTruthfulness.test.js tests/core/releaseDocs.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: decision protocol/client/lease APIs consumed by `.claude/ukit/index/unic-decision.mjs` + `route-task.mjs` mirror (TASK-012 owns the mirror — coordinate via Discussion if a shared contract changes; do not edit mirror files here).

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Newest subsystem (C52) — highest prior defect density: HEAD commit fixed breaker
counting, probability bounds, receipt bands, shadow checkpoint classification, and
leaseChoices validation. Audit for *sibling* instances of each fixed class — the fix
pattern suggests the same assumptions were made elsewhere.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
